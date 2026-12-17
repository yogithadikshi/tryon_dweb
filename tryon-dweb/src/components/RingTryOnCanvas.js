import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { analyzeRingProductAsset } from '../services/ringAssetAnalyzer';

/**
 * Generates a studio HDR-like reflection environment texture so gold/silver
 * rings render with realistic specular streaks and metallic depth.
 */
function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x161920);

  const addPanel = (color, intensity, pos, rot, scale) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    mesh.scale.set(...scale);
    envScene.add(mesh);
  };

  // Overhead softbox + warm/cool studio bounce strips for authentic jewelry glint
  addPanel(0xffffff, 2.8, [0, 8, 2], [Math.PI / 2, 0, 0], [10, 8, 1]);
  addPanel(0xfff1d6, 2.2, [6, 3, 5], [0, -Math.PI / 3, 0], [5, 7, 1]);
  addPanel(0xdce8ff, 1.9, [-6, 2, 5], [0, Math.PI / 3, 0], [5, 7, 1]);
  addPanel(0xffe6b8, 1.4, [0, -7, 3], [-Math.PI / 2, 0, 0], [9, 6, 1]);
  addPanel(0xffffff, 3.2, [1.5, 4.5, 7], [0.4, -0.2, 0], [2.2, 4.5, 1]);

  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT;
}

/**
 * Creates a soft skin-contact ambient occlusion gradient texture for beneath the band.
 */
function createBandShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(18, 10, 4, 0)');
  grad.addColorStop(0.28, 'rgba(18, 10, 4, 0.14)');
  grad.addColorStop(0.5, 'rgba(14, 7, 2, 0.42)');
  grad.addColorStop(0.72, 'rgba(18, 10, 4, 0.14)');
  grad.addColorStop(1.0, 'rgba(18, 10, 4, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createGemShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(15, 8, 3, 0.36)');
  grad.addColorStop(0.55, 'rgba(15, 8, 3, 0.14)');
  grad.addColorStop(1, 'rgba(15, 8, 3, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export default function RingTryOnCanvas({
  piece,
  ringPose,
  manualOffset = { x: 0, y: 0 },
  scaleMultiplier = 1,
  rotationOffset = 0,
  fallbackPos = { x: 50, y: 66, scale: 1 },
  onPointerDown,
  canvasRefExternal,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const threeStateRef = useRef(null);
  const latestPropsRef = useRef({
    ringPose,
    manualOffset,
    scaleMultiplier,
    rotationOffset,
    fallbackPos,
  });

  latestPropsRef.current = {
    ringPose,
    manualOffset,
    scaleMultiplier,
    rotationOffset,
    fallbackPos,
  };

  // Expose canvas ref to parent for snapshot capture compositing
  useEffect(() => {
    if (canvasRefExternal) {
      canvasRefExternal.current = canvasRef.current;
    }
    return () => {
      if (canvasRefExternal) {
        canvasRefExternal.current = null;
      }
    };
  }, [canvasRefExternal]);

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return undefined;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      return undefined;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    const scene = new THREE.Scene();
    const envRT = createStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(34, 16 / 10, 10, 5000);

    // Camera-matched lighting
    const hemiLight = new THREE.HemisphereLight(0xfff8ee, 0x55483c, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.65);
    keyLight.position.set(160, 240, 320);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbe8ff, 0.9);
    rimLight.position.set(-220, -140, 180);
    scene.add(rimLight);

    // Anchor aligned to 3D finger coordinate system
    const fingerAnchor = new THREE.Group();
    scene.add(fingerAnchor);

    // 1. Invisible 3D Finger Occluder (writes depth buffer ONLY -> back of ring hides behind finger)
    const occluderMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
    });
    const fingerOccluder = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1.02, 4.5, 42, 1, false),
      occluderMat
    );
    fingerOccluder.renderOrder = 0;
    fingerOccluder.scale.set(0.98, 1.0, 0.81); // Elliptical finger cross-section
    fingerAnchor.add(fingerOccluder);

    // 2. Skin Contact Shadow Band & Gemstone Drop Shadow
    const bandShadowTex = createBandShadowTexture();
    const bandShadowMat = new THREE.MeshBasicMaterial({
      map: bandShadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      depthTest: true,
    });
    const bandShadowMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.006, 1.006, 0.65, 42, 1, true),
      bandShadowMat
    );
    bandShadowMesh.renderOrder = 1;
    bandShadowMesh.scale.set(0.985, 1.0, 0.818);
    fingerAnchor.add(bandShadowMesh);

    const gemShadowTex = createGemShadowTexture();
    const gemShadowMat = new THREE.MeshBasicMaterial({
      map: gemShadowTex,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      depthTest: true,
    });
    const gemShadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      gemShadowMat
    );
    gemShadowMesh.renderOrder = 1;
    gemShadowMesh.position.set(0, 0, 0.824);
    fingerAnchor.add(gemShadowMesh);

    // 3. 3D Ring Group (band + bezel/crown + faceted gemstone + extracted SQL crown texture)
    const ringGroup = new THREE.Group();
    ringGroup.renderOrder = 2;
    fingerAnchor.add(ringGroup);

    const metalMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#E2B455'),
      metalness: 0.96,
      roughness: 0.14,
      clearcoat: 0.38,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.5,
    });

    const gemMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#F5F9FF'),
      metalness: 0.08,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      ior: 2.417,
      envMapIntensity: 2.4,
    });

    // Sleek wrapped band (coaxial around finger Y axis)
    const shankGeo = new THREE.TorusGeometry(1.05, 0.098, 28, 72);
    const shankMesh = new THREE.Mesh(shankGeo, metalMat);
    shankMesh.rotation.x = Math.PI / 2;
    shankMesh.scale.set(1.0, 0.88, 1.0); // Hug elliptical finger contour cleanly outside occluder
    shankMesh.renderOrder = 2;
    ringGroup.add(shankMesh);

    // Crown/Bezel assembly seated flush at dorsal surface
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 0, 0.95);
    ringGroup.add(crownGroup);

    const bezelMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.19, 0.12, 32),
      metalMat
    );
    bezelMesh.rotation.x = Math.PI / 2;
    bezelMesh.renderOrder = 3;
    crownGroup.add(bezelMesh);

    // 4 delicate prongs around gemstone
    const prongGeo = new THREE.SphereGeometry(0.042, 12, 12);
    [
      [0.18, 0.18],
      [-0.18, 0.18],
      [0.18, -0.18],
      [-0.18, -0.18],
    ].forEach(([px, py]) => {
      const prong = new THREE.Mesh(prongGeo, metalMat);
      prong.position.set(px, py, 0.055);
      prong.renderOrder = 4;
      crownGroup.add(prong);
    });

    // Faceted 3D solitaire diamond
    const gemMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 1), gemMat);
    gemMesh.position.set(0, 0, 0.065);
    gemMesh.scale.set(1.0, 1.0, 0.62);
    gemMesh.renderOrder = 4;
    crownGroup.add(gemMesh);

    // Extracted SQL Server product crown texture plane (subtle blend for product identity)
    const crownTexMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      depthTest: true,
    });
    const crownTexMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.46),
      crownTexMat
    );
    crownTexMesh.position.set(0, 0, 0.16);
    crownTexMesh.renderOrder = 5;
    crownGroup.add(crownTexMesh);

    const syncViewport = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      camera.position.set(0, 0, (h / 2) / Math.tan(fovRad / 2));
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
    };

    syncViewport();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(syncViewport)
        : null;
    ro?.observe(container);

    threeStateRef.current = {
      renderer,
      scene,
      camera,
      hemiLight,
      keyLight,
      fingerAnchor,
      fingerOccluder,
      bandShadowMesh,
      gemShadowMesh,
      ringGroup,
      shankMesh,
      crownGroup,
      bezelMesh,
      gemMesh,
      crownTexMesh,
      crownTexMat,
      metalMat,
      gemMat,
    };

    let rafId = null;
    const tmpRight = new THREE.Vector3();
    const tmpUp = new THREE.Vector3();
    const tmpFwd = new THREE.Vector3();
    const basisMat = new THREE.Matrix4();

    const renderFrame = () => {
      const st = threeStateRef.current;
      if (!st) return;

      const {
        ringPose: pose,
        manualOffset: mOff,
        scaleMultiplier: sMult,
        rotationOffset: rotDeg,
        fallbackPos: fbPos,
      } = latestPropsRef.current;

      const rect = container.getBoundingClientRect();
      const boxW = Math.max(1, rect.width);
      const boxH = Math.max(1, rect.height);

      if (pose) {
        const offsetPxX = (mOff.x / 100) * boxW;
        const offsetPxY = -(mOff.y / 100) * boxH;
        st.fingerAnchor.position.set(
          pose.centerTx + offsetPxX,
          pose.centerTy + offsetPxY,
          pose.centerTz
        );

        const r = Math.max(8, pose.fingerRadiusPx);
        st.fingerAnchor.scale.set(r, r, r);

        // Build orthonormal finger basis: +Y = finger axis, +Z = dorsal normal
        tmpUp.set(pose.axis3D.x, pose.axis3D.y, pose.axis3D.z).normalize();
        tmpFwd
          .set(pose.dorsalNormal.x, pose.dorsalNormal.y, pose.dorsalNormal.z)
          .normalize();
        tmpRight.crossVectors(tmpUp, tmpFwd).normalize();
        tmpFwd.crossVectors(tmpRight, tmpUp).normalize();

        basisMat.makeBasis(tmpRight, tmpUp, tmpFwd);
        st.fingerAnchor.quaternion.setFromRotationMatrix(basisMat);

        // Apply user's size & rotation adjustments to the ring around the finger
        const clampedScale = Math.max(0.65, Math.min(1.6, sMult));
        st.ringGroup.scale.setScalar(clampedScale);
        st.ringGroup.rotation.y = THREE.MathUtils.degToRad(rotDeg);

        // Match scene lighting to camera skin/ambient luminance
        const amb = pose.ambient || { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
        st.hemiLight.color.setRGB(
          0.65 + amb.r * 0.35,
          0.65 + amb.g * 0.35,
          0.65 + amb.b * 0.35
        );
        st.hemiLight.intensity = 0.75 + amb.luminance * 0.65;
        st.keyLight.intensity = 1.1 + amb.luminance * 0.95;
      } else {
        // Clean studio preview fallback before hand enters frame
        const px = ((fbPos.x - 50) / 100) * boxW;
        const py = -((fbPos.y - 50) / 100) * boxH;
        st.fingerAnchor.position.set(px, py, 0);
        const r = 24 * (fbPos.scale || 1) * sMult;
        st.fingerAnchor.scale.set(r, r, r);
        st.fingerAnchor.rotation.set(0.32, 0.28, THREE.MathUtils.degToRad(-14 + rotDeg));
        st.ringGroup.scale.setScalar(1);
        st.ringGroup.rotation.set(0, 0, 0);
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      envRT.dispose();
      bandShadowTex.dispose();
      gemShadowTex.dispose();
      occluderMat.dispose();
      bandShadowMat.dispose();
      gemShadowMat.dispose();
      metalMat.dispose();
      gemMat.dispose();
      crownTexMat.dispose();
      shankGeo.dispose();
      prongGeo.dispose();
      renderer.dispose();
      threeStateRef.current = null;
    };
  }, []);

  // Update 3D ring metal color, band proportions, and SQL Server crown texture when piece changes
  useEffect(() => {
    let cancelled = false;

    async function applyProductAppearance() {
      const st = threeStateRef.current;
      if (!st || !piece) return;

      const appearance = await analyzeRingProductAsset(piece);
      if (cancelled || !threeStateRef.current) return;

      st.metalMat.color.set(appearance.metalHex);
      st.gemMat.color.set(appearance.gemHex);

      // Adjust ring head style by product design (solitaire / infinity-pave / signet / band)
      if (appearance.style === 'band') {
        st.crownGroup.visible = false;
        st.gemShadowMesh.visible = false;
        st.shankMesh.scale.set(1.0, 0.865, 1.35);
      } else if (appearance.style === 'signet') {
        st.crownGroup.visible = true;
        st.gemShadowMesh.visible = true;
        st.bezelMesh.scale.set(1.35, 1.0, 1.35);
        st.gemMesh.scale.set(1.2, 0.9, 0.45);
        st.shankMesh.scale.set(1.0, 0.865, 1.45);
      } else if (appearance.style === 'infinity-pave') {
        st.crownGroup.visible = true;
        st.gemShadowMesh.visible = true;
        st.bezelMesh.scale.set(1.35, 0.85, 0.9);
        st.gemMesh.scale.set(1.15, 0.72, 0.42);
        st.shankMesh.scale.set(1.0, 0.865, 0.92);
      } else {
        // Classic delicate solitaire (matches "Wanted" reference proportions)
        st.crownGroup.visible = true;
        st.gemShadowMesh.visible = true;
        st.bezelMesh.scale.set(1.0, 1.0, 1.0);
        st.gemMesh.scale.set(1.0, 1.0, 0.62);
        st.shankMesh.scale.set(1.0, 0.865, 0.88);
      }

      if (st.crownTexMat.map) {
        st.crownTexMat.map.dispose();
        st.crownTexMat.map = null;
      }

      if (appearance.crownCanvas && appearance.style !== 'band') {
        const tex = new THREE.CanvasTexture(appearance.crownCanvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        st.crownTexMat.map = tex;
        st.crownTexMat.opacity = 0.55;
        st.crownTexMat.needsUpdate = true;
      } else {
        st.crownTexMat.opacity = 0;
        st.crownTexMat.needsUpdate = true;
      }
    }

    applyProductAppearance();

    return () => {
      cancelled = true;
    };
  }, [piece]);

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      className="absolute inset-0 pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
      title="3D Ring Try-On · Drag to fine-tune position"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
