import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  analyzeRingProductAsset,
  prepareRingTextureSet,
} from '../services/ringAssetAnalyzer';

/**
 * Generates an equirectangular studio + warm-skin reflection map so gold and silver
 * rings display realistic dark-to-bright mirror specular bands rather than flat color.
 */
function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Deep charcoal base for crisp metallic contrast
  ctx.fillStyle = '#0c0e13';
  ctx.fillRect(0, 0, 512, 256);

  // Upper hemisphere luminous studio ceiling with dark architectural contrast strips
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 145);
  skyGrad.addColorStop(0.0, '#6a7485');
  skyGrad.addColorStop(0.55, '#303744');
  skyGrad.addColorStop(1.0, '#14171f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 512, 145);

  // Lower hemisphere warm skin bounce reflection (reflects hand skin on undersides)
  const skinGrad = ctx.createLinearGradient(0, 138, 0, 256);
  skinGrad.addColorStop(0.0, '#462b1c');
  skinGrad.addColorStop(0.32, '#ba8460');
  skinGrad.addColorStop(0.7, '#8c5a3c');
  skinGrad.addColorStop(1.0, '#3a2216');
  ctx.fillStyle = skinGrad;
  ctx.fillRect(0, 138, 512, 118);

  // High-contrast studio softboxes for crisp jewellery specular gleams
  const drawSoftbox = (x, y, w, h, color, blur = 10) => {
    ctx.save();
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  };

  // High-contrast studio softboxes + pinpoint diamond-fire sparkles on deep charcoal
  drawSoftbox(210, 14, 96, 32, '#ffffff', 4);
  drawSoftbox(340, 38, 42, 78, '#fff2db', 4);
  drawSoftbox(95, 42, 38, 76, '#dcebff', 4);
  drawSoftbox(148, 70, 14, 52, '#ffffff', 2);
  drawSoftbox(282, 82, 12, 44, '#fff8ea', 2);
  drawSoftbox(428, 60, 20, 56, '#dce8ff', 3);
  drawSoftbox(24, 65, 18, 50, '#fff0d6', 3);

  const sparkles = [
    [180, 28, 8, '#ffffff'],
    [255, 58, 7, '#e4f1ff'],
    [310, 22, 9, '#fff9eb'],
    [125, 108, 6, '#ffffff'],
    [388, 96, 7, '#dceeff'],
    [232, 118, 6, '#ffffff'],
  ];
  sparkles.forEach(([sx, sy, sr, col]) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  });

  const envTex = new THREE.CanvasTexture(canvas);
  envTex.colorSpace = THREE.SRGBColorSpace;
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.needsUpdate = true;

  const envRT = pmrem.fromEquirectangular(envTex);
  envTex.dispose();
  pmrem.dispose();
  return envRT;
}

/**
 * Creates a soft warm skin-contact ambient occlusion band beneath the ring.
 */
function createBandShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(24, 12, 4, 0)');
  grad.addColorStop(0.28, 'rgba(24, 12, 4, 0.16)');
  grad.addColorStop(0.5, 'rgba(18, 8, 2, 0.44)');
  grad.addColorStop(0.72, 'rgba(24, 12, 4, 0.16)');
  grad.addColorStop(1.0, 'rgba(24, 12, 4, 0)');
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
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 58);
  grad.addColorStop(0, 'rgba(20, 10, 3, 0.34)');
  grad.addColorStop(0.55, 'rgba(20, 10, 3, 0.12)');
  grad.addColorStop(1, 'rgba(20, 10, 3, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a real multi-faceted 16-fold brilliant cut gemstone BufferGeometry
 * oriented with table facing +Z (dorsal direction).
 */
function createBrilliantGemGeometry(segments = 16) {
  const vertices = [];
  const pushTri = (a, b, c) => {
    vertices.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  const tableR = 0.56;
  const crownMidR = 0.82;
  const girdleR = 1.0;

  const tableZ = 0.36;
  const crownMidZ = 0.21;
  const girdleTopZ = 0.04;
  const girdleBotZ = -0.05;
  const culetZ = -0.68;

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const aMid = (a0 + a1) * 0.5;

    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const cm = Math.cos(aMid);
    const sm = Math.sin(aMid);

    // Flat top table fan
    pushTri(
      [0, 0, tableZ],
      [tableR * c0, tableR * s0, tableZ],
      [tableR * c1, tableR * s1, tableZ]
    );

    // Upper crown star/kite facets
    pushTri(
      [tableR * c0, tableR * s0, tableZ],
      [crownMidR * cm, crownMidR * sm, crownMidZ],
      [tableR * c1, tableR * s1, tableZ]
    );
    pushTri(
      [tableR * c0, tableR * s0, tableZ],
      [girdleR * c0, girdleR * s0, girdleTopZ],
      [crownMidR * cm, crownMidR * sm, crownMidZ]
    );
    pushTri(
      [crownMidR * cm, crownMidR * sm, crownMidZ],
      [girdleR * c1, girdleR * s1, girdleTopZ],
      [tableR * c1, tableR * s1, tableZ]
    );

    // Lower crown facets above girdle
    pushTri(
      [crownMidR * cm, crownMidR * sm, crownMidZ],
      [girdleR * c0, girdleR * s0, girdleTopZ],
      [girdleR * c1, girdleR * s1, girdleTopZ]
    );

    // Girdle rim quads (2 tris)
    pushTri(
      [girdleR * c0, girdleR * s0, girdleTopZ],
      [girdleR * c0, girdleR * s0, girdleBotZ],
      [girdleR * c1, girdleR * s1, girdleTopZ]
    );
    pushTri(
      [girdleR * c1, girdleR * s1, girdleTopZ],
      [girdleR * c0, girdleR * s0, girdleBotZ],
      [girdleR * c1, girdleR * s1, girdleBotZ]
    );

    // Pavilion facets converging to culet
    pushTri(
      [girdleR * c1, girdleR * s1, girdleBotZ],
      [girdleR * c0, girdleR * s0, girdleBotZ],
      [0, 0, culetZ]
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an elliptical finger-hugging closed tube along finger circumference.
 */
function createContouredBandGeometry(radiusX, radiusZ, tubeRadius, yOffsetFn = () => 0, steps = 72) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const x = radiusX * Math.cos(a);
    const z = radiusZ * Math.sin(a);
    const y = yOffsetFn(a);
    pts.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  return new THREE.TubeGeometry(curve, steps, tubeRadius, 16, true);
}

function addFineClawProngs(parent, metalMat, spreadX, spreadY, zBase, disposables) {
  const prongGeo = new THREE.CylinderGeometry(0.015, 0.028, 0.095, 10);
  disposables.push(prongGeo);
  [
    [spreadX, spreadY, -0.18, 0.18],
    [-spreadX, spreadY, -0.18, -0.18],
    [spreadX, -spreadY, 0.18, 0.18],
    [-spreadX, -spreadY, 0.18, -0.18],
  ].forEach(([px, py, rx, ry]) => {
    const prong = new THREE.Mesh(prongGeo, metalMat);
    prong.position.set(px, py, zBase + 0.036);
    prong.rotation.set(Math.PI / 2 + rx, ry, 0);
    prong.renderOrder = 4;
    parent.add(prong);
  });
}

function createFacetedStoneMesh(gemGeo, gemMat, coreMat, pos, scale, rot = [0, 0, 0]) {
  const group = new THREE.Group();
  group.position.set(...pos);
  group.rotation.set(...rot);
  group.scale.set(...scale);

  const outer = new THREE.Mesh(gemGeo, gemMat);
  outer.renderOrder = 4;
  group.add(outer);

  const inner = new THREE.Mesh(gemGeo, coreMat);
  inner.scale.setScalar(0.54);
  inner.rotation.z = Math.PI / 16;
  inner.renderOrder = 3;
  group.add(inner);

  return group;
}

/**
 * Rebuilds the 3D ring architecture to match the selected SQL Server product's style.
 */
function buildRingStyleMeshes(targetGroup, { style, crownAspect }, { metalMat, gemMat, coreMat, gemGeo }, disposables) {
  targetGroup.clear();

  if (style === 'band') {
    const bandGeo = createContouredBandGeometry(0.965, 0.815, 0.056);
    disposables.push(bandGeo);
    const bandMesh = new THREE.Mesh(bandGeo, metalMat);
    bandMesh.renderOrder = 2;
    targetGroup.add(bandMesh);
    return;
  }

  if (style === 'infinity-pave') {
    const shankGeo = createContouredBandGeometry(0.965, 0.815, 0.044);
    disposables.push(shankGeo);
    const shankMesh = new THREE.Mesh(shankGeo, metalMat);
    shankMesh.renderOrder = 2;
    targetGroup.add(shankMesh);

    const infPts = [];
    const infSteps = 84;
    const infScaleX = 0.46;
    const infScaleY = 0.20;
    const infTilt = 0.28;
    const cosT = Math.cos(infTilt);
    const sinT = Math.sin(infTilt);
    for (let i = 0; i < infSteps; i++) {
      const t = (i / infSteps) * Math.PI * 2;
      const denom = 1 + Math.sin(t) * Math.sin(t);
      const lx = (infScaleX * Math.cos(t)) / denom;
      const ly = (infScaleY * Math.sin(t) * Math.cos(t) * 1.48) / denom;
      const rx = lx * cosT - ly * sinT;
      const ry = lx * sinT + ly * cosT;
      const zCurve = Math.sqrt(Math.max(0.25, 1 - rx * rx * 0.82)) * 0.825 + 0.024 * Math.abs(Math.sin(t));
      infPts.push(new THREE.Vector3(rx, ry, zCurve));
    }
    const infCurve = new THREE.CatmullRomCurve3(infPts, true);
    const infGeo = new THREE.TubeGeometry(infCurve, infSteps, 0.038, 12, true);
    disposables.push(infGeo);
    const infMesh = new THREE.Mesh(infGeo, metalMat);
    infMesh.renderOrder = 3;
    targetGroup.add(infMesh);

    for (let i = 0; i < 9; i++) {
      const frac = 0.06 + (i / 8) * 0.4;
      const t = frac * Math.PI * 2;
      const denom = 1 + Math.sin(t) * Math.sin(t);
      const lx = (infScaleX * Math.cos(t)) / denom;
      const ly = (infScaleY * Math.sin(t) * Math.cos(t) * 1.48) / denom;
      const rx = lx * cosT - ly * sinT;
      const ry = lx * sinT + ly * cosT;
      const zCurve = Math.sqrt(Math.max(0.25, 1 - rx * rx * 0.82)) * 0.825 + 0.042;
      const stone = createFacetedStoneMesh(
        gemGeo,
        gemMat,
        coreMat,
        [rx, ry, zCurve],
        [0.04, 0.04, 0.03],
        [0, -rx * 0.75, 0]
      );
      targetGroup.add(stone);
    }
    return;
  }

  if (style === 'oval-solitaire-split') {
    const upperRailGeo = createContouredBandGeometry(
      0.965,
      0.815,
      0.042,
      (a) => {
        const dorsal = Math.max(0, Math.sin(a));
        return 0.125 * Math.pow(dorsal, 1.3);
      }
    );
    const lowerRailGeo = createContouredBandGeometry(
      0.965,
      0.815,
      0.042,
      (a) => {
        const dorsal = Math.max(0, Math.sin(a));
        return -0.125 * Math.pow(dorsal, 1.3);
      }
    );
    disposables.push(upperRailGeo, lowerRailGeo);

    const upperRail = new THREE.Mesh(upperRailGeo, metalMat);
    const lowerRail = new THREE.Mesh(lowerRailGeo, metalMat);
    upperRail.renderOrder = 2;
    lowerRail.renderOrder = 2;
    targetGroup.add(upperRail, lowerRail);

    const bezelGeo = new THREE.CylinderGeometry(0.195, 0.145, 0.09, 28);
    disposables.push(bezelGeo);
    const bezelMesh = new THREE.Mesh(bezelGeo, metalMat);
    bezelMesh.rotation.x = Math.PI / 2;
    bezelMesh.position.set(0, 0, 0.818);
    bezelMesh.scale.set(1.0, 1.0, crownAspect > 1.1 ? 1.35 : 1.25);
    bezelMesh.renderOrder = 3;
    targetGroup.add(bezelMesh);

    addFineClawProngs(targetGroup, metalMat, 0.155, 0.215, 0.845, disposables);

    const centerStone = createFacetedStoneMesh(
      gemGeo,
      gemMat,
      coreMat,
      [0, 0, 0.87],
      [0.218, 0.30, 0.148]
    );
    targetGroup.add(centerStone);

    [-0.29, 0.29].forEach((sx) => {
      const tilt = sx > 0 ? 0.26 : -0.26;
      const sideCollar = new THREE.Mesh(bezelGeo, metalMat);
      sideCollar.scale.set(0.46, 0.46, 0.46);
      sideCollar.rotation.set(Math.PI / 2, 0, -tilt);
      sideCollar.position.set(sx, 0, 0.798);
      sideCollar.renderOrder = 3;
      targetGroup.add(sideCollar);

      const sideStone = createFacetedStoneMesh(
        gemGeo,
        gemMat,
        coreMat,
        [sx, 0, 0.824],
        [0.096, 0.096, 0.072],
        [0, tilt, 0]
      );
      targetGroup.add(sideStone);
    });
    return;
  }

  if (style === 'signet') {
    const bandGeo = createContouredBandGeometry(0.965, 0.815, 0.058);
    const bezelGeo = new THREE.CylinderGeometry(0.24, 0.20, 0.08, 28);
    disposables.push(bandGeo, bezelGeo);

    const bandMesh = new THREE.Mesh(bandGeo, metalMat);
    bandMesh.renderOrder = 2;
    targetGroup.add(bandMesh);

    const signetTable = new THREE.Mesh(bezelGeo, metalMat);
    signetTable.rotation.x = Math.PI / 2;
    signetTable.position.set(0, 0, 0.818);
    signetTable.scale.set(0.98, 1.0, 1.25);
    signetTable.renderOrder = 3;
    targetGroup.add(signetTable);

    const insetStone = createFacetedStoneMesh(
      gemGeo,
      gemMat,
      coreMat,
      [0, 0, 0.854],
      [0.115, 0.115, 0.062]
    );
    targetGroup.add(insetStone);
    return;
  }

  const shankGeo = createContouredBandGeometry(0.965, 0.815, 0.050);
  const colletGeo = new THREE.CylinderGeometry(0.22, 0.175, 0.084, 32);
  const colletMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#EAEFF5'),
    metalness: 0.95,
    roughness: 0.12,
    clearcoat: 0.4,
    envMapIntensity: 1.8,
  });
  disposables.push(shankGeo, colletGeo, colletMat);

  const shankMesh = new THREE.Mesh(shankGeo, metalMat);
  shankMesh.renderOrder = 2;
  targetGroup.add(shankMesh);

  const colletMesh = new THREE.Mesh(colletGeo, colletMat);
  colletMesh.rotation.x = Math.PI / 2;
  colletMesh.position.set(0, 0, 0.818);
  colletMesh.renderOrder = 3;
  targetGroup.add(colletMesh);

  addFineClawProngs(targetGroup, colletMat, 0.16, 0.16, 0.842, disposables);

  const solitaireStone = createFacetedStoneMesh(
    gemGeo,
    gemMat,
    coreMat,
    [0, 0, 0.865],
    [0.212, 0.212, 0.138]
  );
  targetGroup.add(solitaireStone);
}

export const RING_OCCLUDER_SCALE = { x: 1.00, y: 1.0, z: 0.70 };
export const RING_WRAP_ARC = {
  startA: Math.PI * 0.94,
  endA: Math.PI * 0.06,
  visibleHalfW: 1.03,
  rz: 0.82,
};

/**
 * Samples the ring photo's outer shoulder columns to generate a level, seamless
 * side/back band texture and matching metal hex color in the exact same metal finish.
 */
function createMatchedShoulderBandTexture(frontCanvas) {
  if (!frontCanvas || typeof document === 'undefined') return null;
  const w = frontCanvas.width || 0;
  const h = frontCanvas.height || 0;
  if (w < 8 || h < 8) return null;

  let ctx;
  try {
    ctx = frontCanvas.getContext('2d', { willReadFrequently: true });
  } catch {
    ctx = null;
  }
  if (!ctx) return null;

  const { data } = ctx.getImageData(0, 0, w, h);
  const sampleRanges = [
    [Math.max(0, Math.floor(w * 0.05)), Math.max(1, Math.floor(w * 0.17))],
    [Math.max(0, Math.floor(w * 0.83)), Math.min(w, Math.ceil(w * 0.95))],
  ];

  const colSpans = [];
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let rgbCount = 0;

  for (const [xStart, xEnd] of sampleRanges) {
    for (let x = xStart; x < xEnd; x++) {
      let topY = h;
      let botY = -1;
      for (let y = 0; y < h; y++) {
        const idx = (y * w + x) * 4;
        if (data[idx + 3] > 96) {
          if (y < topY) topY = y;
          if (y > botY) botY = y;
          sumR += data[idx];
          sumG += data[idx + 1];
          sumB += data[idx + 2];
          rgbCount++;
        }
      }
      if (botY > topY + 2) {
        colSpans.push({ x, topY, botY, span: botY - topY + 1 });
      }
    }
  }

  if (colSpans.length === 0 || rgbCount === 0) return null;

  const avgR = Math.round(sumR / rgbCount);
  const avgG = Math.round(sumG / rgbCount);
  const avgB = Math.round(sumB / rgbCount);
  const metalHex = `#${[avgR, avgG, avgB]
    .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
    .join('')}`;

  const sortedSpans = colSpans.map((c) => c.span).sort((a, b) => a - b);
  const medianSpan = sortedSpans[Math.floor(sortedSpans.length * 0.5)];
  const edgeHeightRatio = Math.max(0.36, Math.min(0.86, medianSpan / Math.max(1, h)));
  const sortedCenters = colSpans
    .map((c) => (c.topY + c.botY) * 0.5)
    .sort((a, b) => a - b);
  const medianCenter = sortedCenters[Math.floor(sortedCenters.length * 0.5)];
  const centerRatioY = Math.max(0.2, Math.min(0.8, medianCenter / Math.max(1, h)));

  // Build a smooth vertical shading profile (64 rows) from the actual shoulder pixels
  const outH = 64;
  const outW = 128;
  const profR = new Float32Array(outH);
  const profG = new Float32Array(outH);
  const profB = new Float32Array(outH);
  const profW = new Float32Array(outH);

  for (const col of colSpans) {
    for (let oy = 0; oy < outH; oy++) {
      const sy = Math.min(
        h - 1,
        Math.max(0, Math.round(col.topY + (oy / (outH - 1)) * (col.span - 1)))
      );
      const idx = (sy * w + col.x) * 4;
      const a = data[idx + 3] / 255;
      if (a > 0.2) {
        profR[oy] += data[idx] * a;
        profG[oy] += data[idx + 1] * a;
        profB[oy] += data[idx + 2] * a;
        profW[oy] += a;
      }
    }
  }

  // Fallback shading tint if a back view image also provides metal reference
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;

  const imgOut = octx.createImageData(outW, outH);
  for (let oy = 0; oy < outH; oy++) {
    const wt = profW[oy] || 1;
    const baseR = profW[oy] > 0 ? profR[oy] / wt : avgR;
    const baseG = profW[oy] > 0 ? profG[oy] / wt : avgG;
    const baseB = profW[oy] > 0 ? profB[oy] / wt : avgB;
    for (let ox = 0; ox < outW; ox++) {
      // Gentle cylindrical shading from side rims toward palm underside while keeping the ring's real metal hue
      const u = ox / (outW - 1);
      const shade = 0.86 + 0.14 * Math.cos((u - 0.5) * Math.PI);
      const pIdx = (oy * outW + ox) * 4;
      imgOut.data[pIdx] = Math.min(255, Math.round(baseR * shade));
      imgOut.data[pIdx + 1] = Math.min(255, Math.round(baseG * shade));
      imgOut.data[pIdx + 2] = Math.min(255, Math.round(baseB * shade));
      imgOut.data[pIdx + 3] = 255;
    }
  }
  octx.putImageData(imgOut, 0, 0);

  return { canvas: outCanvas, edgeHeightRatio, centerRatioY, metalHex };
}

export function computeCurvedRingWrapVertices(
  rx,
  rz,
  height,
  startAngle,
  endAngle,
  isFront = true,
  segsX = 48
) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const halfH = height * 0.5;
  const maxCos = Math.max(
    0.25,
    Math.abs(Math.cos(startAngle)),
    Math.abs(Math.cos(endAngle))
  );

  for (let i = 0; i <= segsX; i++) {
    const t = i / segsX;
    const a = startAngle + (endAngle - startAngle) * t;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const x = rx * cosA;
    const z = rz * sinA;
    const normX = cosA / maxCos;
    const u = Math.min(1, Math.max(0, isFront ? 0.5 + 0.5 * normX : 0.5 - 0.5 * normX));

    // Bottom & top vertex along band height
    positions.push(x, -halfH, z, x, halfH, z);
    uvs.push(u, 0, u, 1);
  }

  for (let i = 0; i < segsX; i++) {
    const b0 = i * 2;
    const t0 = i * 2 + 1;
    const b1 = (i + 1) * 2;
    const t1 = (i + 1) * 2 + 1;
    indices.push(b0, b1, t0, t0, b1, t1);
  }

  return { positions, uvs, indices };
}

/**
 * Builds a curved 3D cylindrical wrap around the finger with orthographic horizontal
 * UVs (u = 0.5 + 0.5 * cos(angle)) so the uploaded ring product photo maps cleanly
 * without stretching across the finger curvature.
 */
export function createCurvedRingWrapGeometry(
  rx,
  rz,
  height,
  startAngle,
  endAngle,
  isFront = true,
  segsX = 48
) {
  const { positions, uvs, indices } = computeCurvedRingWrapVertices(
    rx,
    rz,
    height,
    startAngle,
    endAngle,
    isFront,
    segsX
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a solid 3D comfort-fit D-profile ring shank wrapping seamlessly around
 * the finger so side and palm views show true metallic volume and rounded rims.
 */
function createContouredShankBandGeometry(
  rx,
  rz,
  height,
  startAngle,
  endAngle,
  thickness = 0.068,
  segsX = 48,
  profileSegs = 12
) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const halfH = height * 0.5;
  const ringCount = profileSegs + 1;

  for (let i = 0; i <= segsX; i++) {
    const u = i / segsX;
    const a = startAngle + (endAngle - startAngle) * u;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);

    // Taper radial profile gently into the front shoulders so joins stay invisible
    const edgeTaper =
      Math.min(1, u / 0.1) * Math.min(1, (1 - u) / 0.1);
    const localThick = thickness * (0.45 + 0.55 * edgeTaper);

    const cx = rx * cosA;
    const cz = rz * sinA;
    const nx = cosA;
    const nz = sinA;
    const nLen = Math.hypot(nx / Math.max(0.01, rx), nz / Math.max(0.01, rz)) || 1;
    const outX = (nx / (rx * rx)) / (nLen * 1.0);
    const outZ = (nz / (rz * rz)) / (nLen * 1.0);
    const outNorm = Math.hypot(outX, outZ) || 1;
    const rxOut = outX / outNorm;
    const rzOut = outZ / outNorm;

    for (let j = 0; j <= profileSegs; j++) {
      const p = j / profileSegs;
      const phi = p * Math.PI * 2;
      // Comfort-fit D-profile: gently domed outer face (+radial), flatter inner face (-radial)
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      const radial =
        cosP >= 0 ? cosP * localThick * 0.72 : cosP * localThick * 0.28;
      const y = sinP * halfH;

      positions.push(cx + rxOut * radial, y, cz + rzOut * radial);
      uvs.push(u, 0.5 + 0.5 * sinP);
    }
  }

  for (let i = 0; i < segsX; i++) {
    for (let j = 0; j < profileSegs; j++) {
      const a0 = i * ringCount + j;
      const a1 = (i + 1) * ringCount + j;
      const b0 = i * ringCount + j + 1;
      const b1 = (i + 1) * ringCount + j + 1;
      indices.push(a0, a1, b0, b0, a1, b1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildTexturedRingMeshes(
  targetGroup,
  textureSet,
  metalMat,
  disposables,
  { ringView = 'front', showBackTex = false } = {}
) {
  targetGroup.clear();

  // Front crown hugging the finger contour (visibleHalfW=1.03) with zero side air gap
  const { startA, endA, visibleHalfW, rz } = RING_WRAP_ARC;
  const rx = visibleHalfW / Math.cos(endA);
  const usePlainBackLoop = ringView === 'back' && !showBackTex;

  const matchedBand = createMatchedShoulderBandTexture(textureSet.front?.canvas);
  if (matchedBand?.metalHex) {
    metalMat.color.set(matchedBand.metalHex);
  }

  const bandH = Math.min(
    1.95,
    Math.max(0.46, (2 * visibleHalfW) / Math.max(0.65, textureSet.front.aspect))
  );
  const sideBandH = Math.min(bandH * 0.92, bandH * (matchedBand?.edgeHeightRatio || 0.62));

  if (usePlainBackLoop) {
    if (matchedBand?.canvas) {
      const bandTex = new THREE.CanvasTexture(matchedBand.canvas);
      bandTex.colorSpace = THREE.SRGBColorSpace;
      bandTex.anisotropy = 4;
      bandTex.needsUpdate = true;
      const bandMat = new THREE.MeshPhysicalMaterial({
        map: bandTex,
        metalness: 0.45,
        roughness: 0.28,
        clearcoat: 0.22,
        envMapIntensity: 1.2,
      });
      const fullGeo = createContouredShankBandGeometry(
        visibleHalfW * 0.99,
        rz * 0.94,
        sideBandH,
        0,
        Math.PI * 2,
        0.068,
        56,
        12
      );
      disposables.push(bandTex, bandMat, fullGeo);
      const fullMesh = new THREE.Mesh(fullGeo, bandMat);
      fullMesh.renderOrder = 2;
      targetGroup.add(fullMesh);
      return bandMat;
    }

    const arcPts = [];
    const arcSteps = 40;
    for (let i = 0; i < arcSteps; i++) {
      const a = (i / arcSteps) * Math.PI * 2;
      arcPts.push(new THREE.Vector3(visibleHalfW * Math.cos(a), 0, rz * Math.sin(a)));
    }
    const loopCurve = new THREE.CatmullRomCurve3(arcPts, true);
    const loopGeo = new THREE.TubeGeometry(loopCurve, 48, 0.056, 14, true);
    disposables.push(loopGeo);
    const loopMesh = new THREE.Mesh(loopGeo, metalMat);
    loopMesh.renderOrder = 2;
    targetGroup.add(loopMesh);
    return null;
  }

  const frontTex = new THREE.CanvasTexture(textureSet.front.canvas);
  frontTex.colorSpace = THREE.SRGBColorSpace;
  frontTex.anisotropy = 4;
  frontTex.needsUpdate = true;

  const frontMat = new THREE.MeshBasicMaterial({
    map: frontTex,
    transparent: true,
    alphaTest: 0.03,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
  });
  const frontGeo = createCurvedRingWrapGeometry(
    rx,
    rz,
    bandH,
    startA,
    endA,
    true,
    48
  );
  disposables.push(frontTex, frontMat, frontGeo);

  const frontMesh = new THREE.Mesh(frontGeo, frontMat);
  frontMesh.renderOrder = 3;
  targetGroup.add(frontMesh);

  // Solid 3D comfort-fit palm shank tucked slightly inside the front shoulders so dorsal views stay clean
  // while oblique/palm views show one continuous solid gold band in the exact same metal.
  const backSpanRx = rx * 0.975;
  const backSpanRz = rz * 0.93;
  const sideYOffset = matchedBand ? (0.5 - matchedBand.centerRatioY) * bandH : 0;
  if (matchedBand?.canvas) {
    const backBandTex = new THREE.CanvasTexture(matchedBand.canvas);
    backBandTex.colorSpace = THREE.SRGBColorSpace;
    backBandTex.anisotropy = 4;
    backBandTex.needsUpdate = true;

    const backBandMat = new THREE.MeshPhysicalMaterial({
      map: backBandTex,
      metalness: 0.45,
      roughness: 0.28,
      clearcoat: 0.22,
      envMapIntensity: 1.2,
    });
    const backBandGeo = createContouredShankBandGeometry(
      backSpanRx,
      backSpanRz,
      sideBandH,
      startA - 0.12,
      Math.PI * 2 + endA + 0.12,
      0.064,
      48,
      12
    );
    disposables.push(backBandTex, backBandMat, backBandGeo);

    const backBandMesh = new THREE.Mesh(backBandGeo, backBandMat);
    backBandMesh.position.y = sideYOffset;
    backBandMesh.renderOrder = 2;
    targetGroup.add(backBandMesh);
  } else {
    const arcPts = [];
    const arcSteps = 40;
    const arcStart = startA - 0.08;
    const arcEnd = Math.PI * 2 + endA + 0.08;
    for (let i = 0; i <= arcSteps; i++) {
      const a = arcStart + (i / arcSteps) * (arcEnd - arcStart);
      arcPts.push(new THREE.Vector3(backSpanRx * Math.cos(a), 0, backSpanRz * Math.sin(a)));
    }
    const loopCurve = new THREE.CatmullRomCurve3(arcPts, false);
    const loopGeo = new THREE.TubeGeometry(loopCurve, 44, 0.048, 12, false);
    disposables.push(loopGeo);
    const loopMesh = new THREE.Mesh(loopGeo, metalMat);
    loopMesh.renderOrder = 2;
    targetGroup.add(loopMesh);
  }
  return frontMat;
}

export default function RingTryOnCanvas({
  piece,
  ringPose,
  ringView = 'front',
  rawRingImage = false,
  hideWhenUntracked = false,
  manualOffset = { x: 0, y: 0 },
  scaleMultiplier = 1,
  rotationOffset = 0,
  fallbackPos = { x: 50, y: 66, scale: 1 },
  rendererVersion = 'natural-3d-v2',
  onPointerDown,
  canvasRefExternal,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const threeStateRef = useRef(null);
  const ringDisposablesRef = useRef([]);
  const latestPropsRef = useRef({
    ringPose,
    ringView,
    hideWhenUntracked,
    manualOffset,
    scaleMultiplier,
    rotationOffset,
    fallbackPos,
  });

  latestPropsRef.current = {
    ringPose,
    ringView,
    hideWhenUntracked,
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
    renderer.toneMappingExposure = 1.24;

    const scene = new THREE.Scene();
    const envRT = createStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(34, 16 / 10, 10, 5000);

    // Camera-matched lighting
    const hemiLight = new THREE.HemisphereLight(0xfff8ee, 0x6b4730, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.85);
    keyLight.position.set(160, 240, 320);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdce8ff, 0.95);
    rimLight.position.set(-220, -140, 180);
    scene.add(rimLight);

    // Anchor aligned to 3D finger coordinate system
    const fingerAnchor = new THREE.Group();
    scene.add(fingerAnchor);

    // 1. Dual-Segment Invisible 3D Finger Occluders (write depth buffer ONLY)
    const occluderMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
    });

    const proximalGeo = new THREE.CylinderGeometry(0.87, 0.91, 2.8, 44, 1, false);
    const fingerOccluder = new THREE.Mesh(proximalGeo, occluderMat);
    fingerOccluder.renderOrder = 0;
    fingerOccluder.scale.set(RING_OCCLUDER_SCALE.x, RING_OCCLUDER_SCALE.y, RING_OCCLUDER_SCALE.z);
    fingerAnchor.add(fingerOccluder);

    // Distal phalanx occluder pivoted around PIP joint so bent fingers still occlude naturally
    const distalPivot = new THREE.Group();
    distalPivot.position.set(0, 1.8, 0);
    fingerAnchor.add(distalPivot);

    const distalGeo = new THREE.CylinderGeometry(0.77, 0.87, 2.2, 36, 1, false);
    const distalOccluder = new THREE.Mesh(distalGeo, occluderMat);
    distalOccluder.renderOrder = 0;
    distalOccluder.position.set(0, 1.0, 0);
    distalOccluder.scale.set(RING_OCCLUDER_SCALE.x, RING_OCCLUDER_SCALE.y, RING_OCCLUDER_SCALE.z);
    distalPivot.add(distalOccluder);

    // 2. Soft Skin Contact Shadow Band & Compact Gemstone Cast Shadow
    const bandShadowTex = createBandShadowTexture();
    const bandShadowMat = new THREE.MeshBasicMaterial({
      map: bandShadowTex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      depthTest: true,
    });
    const bandShadowGeo = new THREE.CylinderGeometry(0.945, 0.945, 0.24, 44, 1, true);
    const bandShadowMesh = new THREE.Mesh(bandShadowGeo, bandShadowMat);
    bandShadowMesh.renderOrder = 1;
    bandShadowMesh.scale.set(0.86, 1.0, 0.62);
    fingerAnchor.add(bandShadowMesh);

    const gemShadowTex = createGemShadowTexture();
    const gemShadowMat = new THREE.MeshBasicMaterial({
      map: gemShadowTex,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      depthTest: true,
    });
    const gemShadowGeo = new THREE.PlaneGeometry(0.50, 0.50);
    const gemShadowMesh = new THREE.Mesh(gemShadowGeo, gemShadowMat);
    gemShadowMesh.renderOrder = 1;
    gemShadowMesh.position.set(0, 0, 0.56);
    fingerAnchor.add(gemShadowMesh);

    // 3. Shared Photorealistic PBR Materials & Brilliant Cut Diamond Geometry
    const ringGroup = new THREE.Group();
    ringGroup.renderOrder = 2;
    fingerAnchor.add(ringGroup);

    const metalMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ECC163'),
      metalness: 0.97,
      roughness: 0.11,
      clearcoat: 0.42,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.75,
    });

    const gemMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#EDF3FC'),
      metalness: 0.26,
      roughness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
      reflectivity: 1.0,
      ior: 2.417,
      flatShading: true,
      envMapIntensity: 3.1,
    });

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    const gemGeo = createBrilliantGemGeometry(16);

    // Build initial default solitaire before async SQL image analysis finishes
    buildRingStyleMeshes(
      ringGroup,
      { style: 'solitaire', crownAspect: 1.0 },
      { metalMat, gemMat, coreMat, gemGeo },
      ringDisposablesRef.current
    );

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
      distalPivot,
      distalOccluder,
      bandShadowMesh,
      gemShadowMesh,
      ringGroup,
      metalMat,
      gemMat,
      coreMat,
      gemGeo,
      productRingMat: null,
    };

    let rafId = null;
    const tmpRight = new THREE.Vector3();
    const tmpUp = new THREE.Vector3();
    const tmpFwd = new THREE.Vector3();
    const tmpLocalNext = new THREE.Vector3();
    const tmpYAxis = new THREE.Vector3(0, 1, 0);
    const basisMat = new THREE.Matrix4();
    const invAnchorQuat = new THREE.Quaternion();
    const distalQuat = new THREE.Quaternion();

    const renderFrame = () => {
      const st = threeStateRef.current;
      if (!st) return;

      const {
        ringPose: pose,
        ringView: viewMode,
        hideWhenUntracked: hideUntracked,
        manualOffset: mOff,
        scaleMultiplier: sMult,
        rotationOffset: rotDeg,
        fallbackPos: fbPos,
      } = latestPropsRef.current;

      const rect = container.getBoundingClientRect();
      const boxW = Math.max(1, rect.width);
      const boxH = Math.max(1, rect.height);

      if (pose) {
        st.fingerAnchor.visible = true;
        const offsetPxX = (mOff.x / 100) * boxW;
        const offsetPxY = -(mOff.y / 100) * boxH;
        st.fingerAnchor.position.set(
          pose.centerTx + offsetPxX,
          pose.centerTy + offsetPxY,
          pose.centerTz
        );

        const r = Math.max(8, pose.fingerRadiusPx);
        st.fingerAnchor.scale.set(r, r, r);

        // Build orthonormal finger basis: +Y = proximal finger axis, +Z = dorsal normal
        tmpUp.set(pose.axis3D.x, pose.axis3D.y, pose.axis3D.z).normalize();
        tmpFwd
          .set(pose.dorsalNormal.x, pose.dorsalNormal.y, pose.dorsalNormal.z)
          .normalize();
        tmpRight.crossVectors(tmpUp, tmpFwd).normalize();
        tmpFwd.crossVectors(tmpRight, tmpUp).normalize();

        basisMat.makeBasis(tmpRight, tmpUp, tmpFwd);
        st.fingerAnchor.quaternion.setFromRotationMatrix(basisMat);

        // Position & bend distal occluder along PIP -> DIP phalanx
        const proxNorm = Math.max(
          1.4,
          Math.min(4.8, (pose.fingerLengthPx || r * 2.8) / r)
        );
        st.distalPivot.position.set(0, proxNorm * 0.6, 0);
        if (pose.nextAxis3D) {
          tmpLocalNext
            .set(pose.nextAxis3D.x, pose.nextAxis3D.y, pose.nextAxis3D.z)
            .normalize();
          invAnchorQuat.copy(st.fingerAnchor.quaternion).invert();
          tmpLocalNext.applyQuaternion(invAnchorQuat).normalize();
          distalQuat.setFromUnitVectors(tmpYAxis, tmpLocalNext);
          st.distalPivot.quaternion.copy(distalQuat);
          st.distalOccluder.visible = true;
        } else {
          st.distalOccluder.visible = false;
        }

        // Apply user's fine size & rotation adjustments; keep occluder inside ring when scaled down
        const clampedScale = Math.max(0.65, Math.min(1.6, sMult));
        const occFactor = Math.min(1, clampedScale);
        st.fingerOccluder.scale.set(RING_OCCLUDER_SCALE.x * occFactor, 1.0, RING_OCCLUDER_SCALE.z * occFactor);
        st.distalOccluder.scale.set(RING_OCCLUDER_SCALE.x * occFactor, 1.0, RING_OCCLUDER_SCALE.z * occFactor);
        st.ringGroup.scale.setScalar(clampedScale);
        const rotFlipDeg = !st.productRingMat && viewMode === 'back' ? 180 : 0;
        st.ringGroup.rotation.y = THREE.MathUtils.degToRad(rotFlipDeg + rotDeg);

        // Match scene lighting & tone exposure cleanly so metal & gems remain bright and crisp
        const amb = pose.ambient || { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
        if (st.productRingMat) {
          const lumGain = Math.min(1.10, Math.max(0.86, 0.84 + amb.luminance * 0.28));
          st.productRingMat.color.setRGB(
            lumGain * (0.94 + amb.r * 0.06),
            lumGain * (0.94 + amb.g * 0.06),
            lumGain * (0.94 + amb.b * 0.06)
          );
        }
        st.hemiLight.color.setRGB(
          0.72 + amb.r * 0.28,
          0.72 + amb.g * 0.28,
          0.72 + amb.b * 0.28
        );
        st.hemiLight.intensity = 0.88 + amb.luminance * 0.62;
        st.keyLight.intensity = 1.48 + amb.luminance * 0.92;
        st.renderer.toneMappingExposure = 1.16 + amb.luminance * 0.34;
      } else if (hideUntracked) {
        // Never leave the ring floating in mid-air when no hand/finger is tracked
        st.fingerAnchor.visible = false;
      } else {
        // Studio showcase preview or explicit manual positioning mode
        st.fingerAnchor.visible = true;
        const px = ((fbPos.x - 50) / 100) * boxW;
        const py = -((fbPos.y - 50) / 100) * boxH;
        st.fingerAnchor.position.set(px, py, 0);
        const r = 24 * (fbPos.scale || 1) * sMult;
        st.fingerAnchor.scale.set(r, r, r);
        st.fingerAnchor.rotation.set(
          0.32,
          0.28,
          THREE.MathUtils.degToRad(-14 + rotDeg)
        );
        st.distalPivot.quaternion.set(0, 0, 0, 1);
        st.distalOccluder.visible = true;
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
      ringDisposablesRef.current.forEach((d) => d?.dispose?.());
      ringDisposablesRef.current = [];
      envRT.dispose();
      bandShadowTex.dispose();
      gemShadowTex.dispose();
      proximalGeo.dispose();
      distalGeo.dispose();
      bandShadowGeo.dispose();
      gemShadowGeo.dispose();
      gemGeo.dispose();
      occluderMat.dispose();
      bandShadowMat.dispose();
      gemShadowMat.dispose();
      metalMat.dispose();
      gemMat.dispose();
      coreMat.dispose();
      renderer.dispose();
      threeStateRef.current = null;
    };
  }, []);

  // Rebuild 3D ring appearance from the selected SQL Server ProductImages piece
  const activePieceImage =
    piece?.primaryImageUrl || piece?.images?.[0]?.url || '';
  useEffect(() => {
    let cancelled = false;

    async function applyProductAppearance() {
      const st = threeStateRef.current;
      if (!st || !piece) return;

      const appearance = await analyzeRingProductAsset(piece);
      if (cancelled || !threeStateRef.current) return;

      st.metalMat.color.set(appearance.metalHex);
      st.gemMat.color.set(appearance.gemHex);

      const textureSet = await prepareRingTextureSet(piece, {
        ringView,
        rawImage: rawRingImage,
      });
      if (cancelled || !threeStateRef.current) return;

      ringDisposablesRef.current.forEach((d) => d?.dispose?.());
      ringDisposablesRef.current = [];
      st.productRingMat = null;

      if (textureSet?.front?.canvas) {
        const usableBack =
          textureSet.back?.canvas && textureSet.back.aspect >= 1.6
            ? textureSet.back
            : null;
        st.gemShadowMesh.visible = false;
        st.productRingMat = buildTexturedRingMeshes(
          st.ringGroup,
          { front: textureSet.front, back: usableBack },
          st.metalMat,
          ringDisposablesRef.current,
          {
            ringView,
            showBackTex: Boolean(usableBack && (rawRingImage || piece?.images?.length > 1)),
          }
        );
      } else {
        st.gemShadowMesh.visible = appearance.style !== 'band';
        buildRingStyleMeshes(
          st.ringGroup,
          appearance,
          {
            metalMat: st.metalMat,
            gemMat: st.gemMat,
            coreMat: st.coreMat,
            gemGeo: st.gemGeo,
          },
          ringDisposablesRef.current
        );
      }
    }

    applyProductAppearance();

    return () => {
      cancelled = true;
    };
  }, [
    piece,
    piece?.id,
    activePieceImage,
    piece?.name,
    piece?.metal,
    piece?.metalType,
    ringView,
    rawRingImage,
    rendererVersion,
  ]);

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
