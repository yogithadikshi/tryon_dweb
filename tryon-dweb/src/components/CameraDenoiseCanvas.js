import React, { useEffect, useRef, useState } from 'react';

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// Fast 5x5 edge-preserving bilateral denoiser: removes low-light CMOS sensor grain
// on flat skin/wall regions while keeping eyes, eyebrows, lips, and hair strands sharp.
const FRAG_SRC = `#version 300 es
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_texel;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 center = texture(u_tex, v_uv).rgb;
  float centerLuma = dot(center, vec3(0.299, 0.587, 0.114));

  // Slightly stronger spatial/range smoothing in darker shadow areas where CMOS grain concentrates
  float shadowBoost = mix(1.35, 0.85, smoothstep(0.12, 0.55, centerLuma));
  float invTwoSigmaColorSq = 1.0 / (2.0 * (0.048 * shadowBoost) * (0.048 * shadowBoost));
  float invTwoSigmaSpaceSq = 1.0 / (2.0 * 1.65 * 1.65);

  vec3 sum = vec3(0.0);
  float wSum = 0.0;

  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      vec2 offset = vec2(float(dx), float(dy)) * u_texel;
      vec3 sampleCol = texture(u_tex, v_uv + offset).rgb;
      vec3 diff = sampleCol - center;
      float colorDistSq = dot(diff, diff);
      float spaceDistSq = float(dx * dx + dy * dy);
      float w = exp(-spaceDistSq * invTwoSigmaSpaceSq - colorDistSq * invTwoSigmaColorSq);
      sum += sampleCol * w;
      wSum += w;
    }
  }

  vec3 denoised = sum / max(wSum, 0.0001);

  // Subtle shadow-only lift for indoor webcams without washing out highlights or skin tone
  float luma = dot(denoised, vec3(0.299, 0.587, 0.114));
  float lift = 1.0 + 0.14 * (1.0 - smoothstep(0.08, 0.52, luma));
  vec3 balanced = clamp(denoised * lift, 0.0, 1.0);

  outColor = vec4(balanced, 1.0);
}`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/**
 * GPU-accelerated bilateral denoiser canvas that renders a clean, grain-free live camera feed
 * from `videoRef` while leaving the underlying <video> element untouched for MediaPipe.
 */
export default function CameraDenoiseCanvas({ videoRef, active, className = '', canvasRefExternal }) {
  const localCanvasRef = useRef(null);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    if (!active) return undefined;
    const canvas = localCanvasRef.current;
    if (!canvas) return undefined;

    let gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      setSupported(false);
      return undefined;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      setSupported(false);
      return undefined;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      setSupported(false);
      return undefined;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    const texLoc = gl.getUniformLocation(prog, 'u_tex');
    const texelLoc = gl.getUniformLocation(prog, 'u_texel');

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    let cancelled = false;
    let rafId = null;
    let lastTime = -1;

    const renderFrame = () => {
      if (cancelled) return;
      rafId = requestAnimationFrame(renderFrame);
      const video = videoRef?.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      if (video.currentTime === lastTime) return;
      lastTime = video.currentTime;

      const w = video.videoWidth;
      const h = video.videoHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      gl.viewport(0, 0, w, h);
      gl.useProgram(prog);

      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.uniform1i(texLoc, 0);
      gl.uniform2f(texelLoc, 1 / w, 1 / h);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    setSupported(true);
    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      gl.deleteTexture(tex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [active, videoRef]);

  if (!active || !supported) return null;

  return (
    <canvas
      ref={(el) => {
        localCanvasRef.current = el;
        if (canvasRefExternal) canvasRefExternal.current = el;
      }}
      aria-hidden="true"
      className={className}
    />
  );
}
