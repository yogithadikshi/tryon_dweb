import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  analyzeRingProductAsset,
  prepareBraceletTextureStrip,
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
  ctx.fillStyle = '#141820';
  ctx.fillRect(0, 0, 512, 256);

  // Upper hemisphere luminous studio ceiling
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 145);
  skyGrad.addColorStop(0.0, '#9aaabf');
  skyGrad.addColorStop(0.55, '#505a70');
  skyGrad.addColorStop(1.0, '#1e2230');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 512, 145);

  // Lower hemisphere warm skin bounce reflection
  const skinGrad = ctx.createLinearGradient(0, 138, 0, 256);
  skinGrad.addColorStop(0.0, '#5a3820');
  skinGrad.addColorStop(0.32, '#d49870');
  skinGrad.addColorStop(0.7, '#a06848');
  skinGrad.addColorStop(1.0, '#4a2e1c');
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

function createBraceletShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 160);
  grad.addColorStop(0.0, 'rgba(20, 10, 4, 0)');
  grad.addColorStop(0.16, 'rgba(22, 10, 4, 0.20)');
  grad.addColorStop(0.28, 'rgba(18, 8, 2, 0.50)');
  grad.addColorStop(0.5, 'rgba(16, 7, 2, 0.58)');
  grad.addColorStop(0.72, 'rgba(18, 8, 2, 0.50)');
  grad.addColorStop(0.84, 'rgba(22, 10, 4, 0.20)');
  grad.addColorStop(1.0, 'rgba(20, 10, 4, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 160);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Computes vertices, UVs, indices, and cylindrical wrap-around vertex colors for a
 * domed comfort-fit 3D bracelet arc so the metal tucks naturally into the skin at
 * top/bottom rims and darkens subtly around left/right wrist curvature.
 */
export function computeDomedBraceletArcVertices(
  rx,
  rz,
  height,
  startAngle,
  endAngle,
  isFront = true,
  segsX = 48,
  segsY = 6,
  domeDepth = 0.032
) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const halfH = height * 0.5;
  const strideY = segsY + 1;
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
    const normX = cosA / maxCos;
    const u = Math.min(1, Math.max(0, isFront ? 0.5 + 0.5 * normX : 0.5 - 0.5 * normX));

    // Cylindrical horizontal falloff: bright across forward face, warm shadow curving around sides
    const facing = Math.abs(sinA);
    const horizShade = 0.68 + 0.34 * Math.pow(facing, 0.72);

    for (let j = 0; j <= segsY; j++) {
      const v = j / segsY; // 0 = bottom rim, 1 = top rim
      const y = -halfH + v * height;
      // Comfort-fit vertical dome: center bows softly outward, rims tuck tightly into wrist skin
      const dome = Math.sin(v * Math.PI);
      const localRx = rx + (dome - 0.55) * domeDepth;
      const localRz = rz + (dome - 0.55) * domeDepth;
      const rimShade = 0.86 + 0.16 * dome;
      const shade = Math.min(1, horizShade * rimShade);

      positions.push(localRx * cosA, y, localRz * sinA);
      uvs.push(u, v);
      colors.push(shade, shade, shade); // neutral: shading must not tint the metal
    }
  }

  for (let i = 0; i < segsX; i++) {
    for (let j = 0; j < segsY; j++) {
      const a0 = i * strideY + j;
      const a1 = (i + 1) * strideY + j;
      const b0 = i * strideY + j + 1;
      const b1 = (i + 1) * strideY + j + 1;
      indices.push(a0, a1, b0, b0, a1, b1);
    }
  }

  return { positions, uvs, colors, indices };
}

function createDomedBraceletArcGeometry(
  rx,
  rz,
  height,
  startAngle,
  endAngle,
  isFront = true,
  segsX = 48,
  segsY = 6,
  domeDepth = 0.032
) {
  const { positions, uvs, colors, indices } = computeDomedBraceletArcVertices(
    rx,
    rz,
    height,
    startAngle,
    endAngle,
    isFront,
    segsX,
    segsY,
    domeDepth
  );
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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

// Occluder: round enough to hide the full finger but NOT so large it clips the ring mesh.
// The ring mesh sits at rx ≈ visibleHalfW/cos(endA) ≈ 1.03/cos(0.14π) ≈ 1.09.
// Keep occluder scale < 1.0 on z so the ring always sits outside the depth mask.
export const RING_OCCLUDER_SCALE = { x: 1.00, y: 1.0, z: 0.88 };
export const RING_WRAP_ARC = {
  // Arc sweeps from startA (left shoulder) counterclockwise past π (bottom) to endA (right shoulder).
  // 0.84π → 0.16π spans ~1.32π radians = ~74% of circle = front + shoulders only, no visible sides.
  startA: Math.PI * 0.84,
  endA: Math.PI * 0.16,
  visibleHalfW: 1.03,
  rz: 0.82,
};

export const BRACELET_OCCLUDER_SCALE = { x: 0.98, y: 1.0, z: 0.90 };
export const BRACELET_WRAP_ARC = {
  startA: Math.PI * 0.94,
  endA: Math.PI * 0.06,
  visibleHalfW: 1.055,
  rz: 0.72,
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
 * Builds a single closed 360° domed ring loop sweeping continuously from π → 0 (front,
 * orthographic cosine UVs mapped across [0, frontUMax]) and 0 → -π (back palm arc mapped
 * across [frontUMax, 1] wrapping cleanly onto u=0), eliminating any front/back seam cut.
 */
export function computeContinuous360RingVertices(
  rx,
  rz,
  height,
  frontUMax = 0.5,
  segsFront = 48,
  segsBack = 48,
  segsY = 6,
  domeDepth = 0.012
) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const halfH = height * 0.5;
  const strideY = segsY + 1;
  const totalSegs = segsFront + segsBack;

  for (let i = 0; i <= totalSegs; i++) {
    let a;
    let u;
    if (i <= segsFront) {
      const t = i / segsFront;
      a = Math.PI * (1 - t);
      u = frontUMax * (0.5 + 0.5 * Math.cos(a));
    } else {
      const tBack = (i - segsFront) / segsBack;
      a = -Math.PI * tBack;
      u = frontUMax + (1 - frontUMax) * tBack;
    }

    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const facing = Math.abs(sinA);
    const horizShade = 0.72 + 0.30 * Math.pow(facing, 0.72);

    for (let j = 0; j <= segsY; j++) {
      const v = j / segsY;
      const y = -halfH + v * height;
      const dome = Math.sin(v * Math.PI);
      const localRx = rx + (dome - 0.55) * domeDepth;
      const localRz = rz + (dome - 0.55) * domeDepth;
      const rimShade = 0.88 + 0.14 * dome;
      const shade = Math.min(1, horizShade * rimShade);

      positions.push(localRx * cosA, y, localRz * sinA);
      uvs.push(Math.min(1, Math.max(0, u)), v);
      colors.push(shade, shade, shade); // neutral: shading must not tint the metal
    }
  }

  for (let i = 0; i < totalSegs; i++) {
    for (let j = 0; j < segsY; j++) {
      const a0 = i * strideY + j;
      const a1 = (i + 1) * strideY + j;
      const b0 = i * strideY + j + 1;
      const b1 = (i + 1) * strideY + j + 1;
      indices.push(a0, a1, b0, b0, a1, b1);
    }
  }

  return { positions, uvs, colors, indices };
}

function createContinuous360RingGeometry(
  rx,
  rz,
  height,
  frontUMax = 0.5,
  segsFront = 48,
  segsBack = 48,
  segsY = 6,
  domeDepth = 0.012
) {
  const { positions, uvs, colors, indices } = computeContinuous360RingVertices(
    rx,
    rz,
    height,
    frontUMax,
    segsFront,
    segsBack,
    segsY,
    domeDepth
  );
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Stitches the front ring photo and back shank into one seamless horizontal 360° atlas
 * where the back shank matches left/right front shoulder heights, vertical positions, and
 * metal edge brightness with cross-faded boundaries so 0 and ±π join with zero visible cut.
 */
export function createUnified360RingCanvas(frontCanvas, backCanvas = null) {
  if (!frontCanvas || typeof document === 'undefined') {
    return { canvas: frontCanvas, frontUMax: 0.5 };
  }
  const fw = frontCanvas.width || 0;
  const fh = frontCanvas.height || 0;
  if (fw < 8 || fh < 8) {
    return { canvas: frontCanvas, frontUMax: 0.5 };
  }

  const fctx = frontCanvas.getContext('2d', { willReadFrequently: true });
  if (!fctx) {
    return { canvas: frontCanvas, frontUMax: 0.5 };
  }
  const fData = fctx.getImageData(0, 0, fw, fh).data;

  const inspectEdge = (xStart, xEnd) => {
    const tops = [];
    const bots = [];
    const edgeCol = new Float32Array(fh * 4);
    let colCount = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let rgbCount = 0;

    for (let x = xStart; x <= xEnd; x++) {
      let top = fh;
      let bot = -1;
      for (let y = 0; y < fh; y++) {
        const idx = (y * fw + x) * 4;
        if (fData[idx + 3] > 60) {
          if (y < top) top = y;
          if (y > bot) bot = y;
          sumR += fData[idx];
          sumG += fData[idx + 1];
          sumB += fData[idx + 2];
          rgbCount++;
        }
        edgeCol[y * 4] += fData[idx];
        edgeCol[y * 4 + 1] += fData[idx + 1];
        edgeCol[y * 4 + 2] += fData[idx + 2];
        edgeCol[y * 4 + 3] += fData[idx + 3];
      }
      colCount++;
      if (bot >= top) {
        tops.push(top);
        bots.push(bot);
      }
    }

    if (colCount > 1) {
      for (let i = 0; i < edgeCol.length; i++) edgeCol[i] /= colCount;
    }

    const sortedTops = tops.slice().sort((a, b) => a - b);
    const sortedBots = bots.slice().sort((a, b) => a - b);
    return {
      top: sortedTops.length ? sortedTops[Math.floor(sortedTops.length * 0.5)] : Math.floor(fh * 0.25),
      bot: sortedBots.length ? sortedBots[Math.floor(sortedBots.length * 0.5)] : Math.floor(fh * 0.75),
      avgR: rgbCount > 0 ? sumR / rgbCount : 210,
      avgG: rgbCount > 0 ? sumG / rgbCount : 175,
      avgB: rgbCount > 0 ? sumB / rgbCount : 115,
      edgeCol,
    };
  };

  const sampleW = Math.max(2, Math.min(4, Math.floor(fw * 0.02)));
  const leftEdge = inspectEdge(0, sampleW - 1);
  const rightEdge = inspectEdge(fw - sampleW, fw - 1);

  const srcBack = backCanvas || frontCanvas;
  const sbw = srcBack.width || fw;
  const sbh = srcBack.height || fh;
  const bw = Math.max(96, Math.min(384, sbw));
  const totalW = fw + bw;
  const frontUMax = fw / totalW;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = totalW;
  outCanvas.height = fh;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!octx) return { canvas: frontCanvas, frontUMax: 0.5 };

  octx.drawImage(frontCanvas, 0, 0);

  const bctx = srcBack.getContext('2d', { willReadFrequently: true });
  if (!bctx) {
    octx.drawImage(frontCanvas, fw, 0, bw, fh);
    return { canvas: outCanvas, frontUMax };
  }
  const bData = bctx.getImageData(0, 0, sbw, sbh).data;

  // Measure source back strip bounds & average color so we can equalize brightness to shoulders
  const bColBounds = new Array(sbw).fill(null);
  let bSumR = 0;
  let bSumG = 0;
  let bSumB = 0;
  let bCnt = 0;
  for (let x = 0; x < sbw; x++) {
    let top = sbh;
    let bot = -1;
    for (let y = 0; y < sbh; y++) {
      const idx = (y * sbw + x) * 4;
      if (bData[idx + 3] > 60) {
        if (y < top) top = y;
        if (y > bot) bot = y;
        bSumR += bData[idx];
        bSumG += bData[idx + 1];
        bSumB += bData[idx + 2];
        bCnt++;
      }
    }
    if (bot >= top) bColBounds[x] = [top, bot];
  }

  const bAvgR = bCnt > 0 ? bSumR / bCnt : rightEdge.avgR;
  const bAvgG = bCnt > 0 ? bSumG / bCnt : rightEdge.avgG;
  const bAvgB = bCnt > 0 ? bSumB / bCnt : rightEdge.avgB;

  const outImg = octx.getImageData(0, 0, totalW, fh);
  const out = outImg.data;
  const seamBlendPx = Math.min(20, Math.floor(bw * 0.16));

  for (let bx = 0; bx < bw; bx++) {
    const tBack = bw > 1 ? bx / (bw - 1) : 0.5;
    const dstTop = Math.round(rightEdge.top + (leftEdge.top - rightEdge.top) * tBack);
    const dstBot = Math.round(rightEdge.bot + (leftEdge.bot - rightEdge.bot) * tBack);
    const dstSpan = Math.max(2, dstBot - dstTop + 1);

    const targetR = rightEdge.avgR + (leftEdge.avgR - rightEdge.avgR) * tBack;
    const targetG = rightEdge.avgG + (leftEdge.avgG - rightEdge.avgG) * tBack;
    const targetB = rightEdge.avgB + (leftEdge.avgB - rightEdge.avgB) * tBack;

    // Normalize overall brightness smoothly toward the ring's real shoulder edge luminance
    const bLum = Math.max(18, 0.299 * bAvgR + 0.587 * bAvgG + 0.114 * bAvgB);
    const tLum = Math.max(18, 0.299 * targetR + 0.587 * targetG + 0.114 * targetB);
    const lumGain = Math.max(0.75, Math.min(1.55, tLum / bLum));

    const sx = Math.min(sbw - 1, Math.max(0, Math.round(tBack * (sbw - 1))));
    const bounds = bColBounds[sx] || [0, sbh - 1];
    const srcSpan = Math.max(1, bounds[1] - bounds[0] + 1);

    const rightJoinWeight = bx < seamBlendPx ? 0.5 * (1 + Math.cos((bx / seamBlendPx) * Math.PI)) : 0;
    const leftJoinWeight =
      bx >= bw - seamBlendPx
        ? 0.5 * (1 + Math.cos(((bw - 1 - bx) / seamBlendPx) * Math.PI))
        : 0;

    const dstX = fw + bx;
    for (let dy = dstTop; dy <= dstBot; dy++) {
      const frac = dstSpan > 1 ? (dy - dstTop) / (dstSpan - 1) : 0.5;
      const sy = Math.min(sbh - 1, Math.max(0, Math.round(bounds[0] + frac * (srcSpan - 1))));
      const sIdx = (sy * sbw + sx) * 4;
      const dIdx = (dy * totalW + dstX) * 4;

      let r = Math.min(255, Math.round(bData[sIdx] * lumGain));
      let g = Math.min(255, Math.round(bData[sIdx + 1] * lumGain));
      let b = Math.min(255, Math.round(bData[sIdx + 2] * lumGain));
      let a = bData[sIdx + 3] > 60 ? 255 : 240;

      if (rightJoinWeight > 0 && rightEdge.edgeCol[dy * 4 + 3] > 40) {
        const er = rightEdge.edgeCol[dy * 4];
        const eg = rightEdge.edgeCol[dy * 4 + 1];
        const eb = rightEdge.edgeCol[dy * 4 + 2];
        r = Math.round(r * (1 - rightJoinWeight) + er * rightJoinWeight);
        g = Math.round(g * (1 - rightJoinWeight) + eg * rightJoinWeight);
        b = Math.round(b * (1 - rightJoinWeight) + eb * rightJoinWeight);
      } else if (leftJoinWeight > 0 && leftEdge.edgeCol[dy * 4 + 3] > 40) {
        const er = leftEdge.edgeCol[dy * 4];
        const eg = leftEdge.edgeCol[dy * 4 + 1];
        const eb = leftEdge.edgeCol[dy * 4 + 2];
        r = Math.round(r * (1 - leftJoinWeight) + er * leftJoinWeight);
        g = Math.round(g * (1 - leftJoinWeight) + eg * leftJoinWeight);
        b = Math.round(b * (1 - leftJoinWeight) + eb * leftJoinWeight);
      }

      out[dIdx] = r;
      out[dIdx + 1] = g;
      out[dIdx + 2] = b;
      out[dIdx + 3] = a;
    }
  }

  octx.putImageData(outImg, 0, 0);
  return { canvas: outCanvas, frontUMax };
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
      // Outward-facing CCW winding so outer palm/inner-wrist shank renders cleanly
      indices.push(a0, b0, a1, b0, b1, a1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Computes closed 360° oval wrist-wrap geometry vertices for polarly unwrapped bracelets.
 * Seam (u=0/1, clasp or cuff gap) sits at -Z (inner palm wrist); main links sit at +Z (dorsal wrist).
 */
export function computeFullWrapStripVertices(rx, rz, height, segsX = 72) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const halfH = height * 0.5;

  for (let i = 0; i <= segsX; i++) {
    const u = i / segsX;
    const a = -Math.PI * 0.5 + u * Math.PI * 2;
    const sinA = Math.sin(a);
    const x = rx * Math.cos(a);
    const z = rz * sinA;
    // Cylindrical wrap shade: full crisp fidelity across front wrist (+Z) tapering gently on left/right sides
    const facing = Math.abs(sinA);
    const shade = Math.min(1, 0.72 + 0.30 * Math.pow(facing, 0.70));
    positions.push(x, -halfH, z, x, halfH, z);
    uvs.push(u, 0, u, 1);
    colors.push(shade * 0.95, shade * 0.95, shade * 0.95, shade, shade, shade);
  }

  for (let i = 0; i < segsX; i++) {
    const b0 = i * 2;
    const t0 = i * 2 + 1;
    const b1 = (i + 1) * 2;
    const t1 = (i + 1) * 2 + 1;
    // Outward-facing winding around the wrist cylinder
    indices.push(b0, t0, b1, t0, t1, b1);
  }

  return { positions, uvs, colors, indices };
}

function buildPolarBraceletMeshes(
  targetGroup,
  strip,
  metalMat,
  disposables,
  { preservePhotoColor = true, isGents = false } = {}
) {
  targetGroup.clear();

  const stripTex = new THREE.CanvasTexture(strip.canvas);
  stripTex.colorSpace = THREE.SRGBColorSpace;
  stripTex.wrapS = THREE.RepeatWrapping;
  stripTex.wrapT = THREE.ClampToEdgeWrapping;
  stripTex.anisotropy = 16;
  stripTex.minFilter = THREE.LinearMipmapLinearFilter;
  stripTex.magFilter = THREE.LinearFilter;
  stripTex.generateMipmaps = true;
  stripTex.needsUpdate = true;
  disposables.push(stripTex);

  // Use true 3D oval circumference so link & sphere proportions stay 1:1 with the studio photo;
  // slim non-gents chains/beads hug wrist tightly with zero dark inner-liner halo peeking out.
  const outerRx = isGents ? 1.055 : 1.028;
  const outerRz = isGents ? 0.970 : 0.946;
  const innerRx = isGents ? 1.005 : 0.996;
  const innerRz = isGents ? 0.922 : 0.916;
  const meanCirc = Math.PI * (outerRx + outerRz);
  const minBandH = isGents ? 0.28 : 0.19;
  const bandH = Math.min(1.05, Math.max(minBandH, meanCirc / Math.max(2.6, strip.aspect)));
  let outerMat = null;

  // Inner metallic thickness liner tucked strictly inside outer shell — zero front pixel ghosting
  const innerWrap = computeFullWrapStripVertices(
    innerRx,
    innerRz,
    bandH * (isGents ? 0.88 : 0.72),
    72
  );
  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(innerWrap.positions, 3));
  innerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(innerWrap.uvs, 2));
  innerGeo.setAttribute('color', new THREE.Float32BufferAttribute(innerWrap.colors, 3));
  innerGeo.setIndex(innerWrap.indices);
  innerGeo.computeVertexNormals();
  const innerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(isGents ? '#8f8478' : '#cfc2b0'),
    map: stripTex,
    vertexColors: true,
    toneMapped: false,
    transparent: true,
    alphaTest: isGents ? 0.56 : 0.78,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
  disposables.push(innerGeo, innerMat);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.renderOrder = 3;
  targetGroup.add(innerMesh);

  // Single razor-sharp outer shell preserving 100% of fine links, pavé diamonds, and dark crevices
  const outerWrap = computeFullWrapStripVertices(outerRx, outerRz, bandH, 72);
  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(outerWrap.positions, 3));
  outerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outerWrap.uvs, 2));
  outerGeo.setAttribute('color', new THREE.Float32BufferAttribute(outerWrap.colors, 3));
  outerGeo.setIndex(outerWrap.indices);
  outerGeo.computeVertexNormals();
  outerMat = preservePhotoColor
    ? new THREE.MeshBasicMaterial({
      map: stripTex,
      color: new THREE.Color('#ffffff'),
      vertexColors: true,
      toneMapped: false,
      transparent: true,
      alphaTest: isGents ? 0.12 : 0.04,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    })
    : new THREE.MeshStandardMaterial({
      map: stripTex,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: stripTex,
      emissiveIntensity: 0.22,
      metalness: 0.20,
      roughness: 0.28,
      envMapIntensity: 0.72,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });
  disposables.push(outerGeo, outerMat);
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.renderOrder = 4;
  targetGroup.add(outerMesh);

  return { frontMat: outerMat, backMat: null, bandH };
}

/**
 * A rigid bangle, in wrist half-widths. The measured wrist edge is at about 1.04, so the
 * bangle clears the skin all round without floating away from it.
 */
export const BANGLE_FIT = {
  wristRadius: 1.035,
  wristDepth: 0.88,
  innerRadius: 1.075,
  thickness: 0.065,
  shells: 8,
  restTiltRad: 0.11,
};

/**
 * Front-to-back radius of the bangle (wrist half-widths). A bangle is round, but it must always
 * enclose the wrist, whose measured depth grows when the arm is seen from the side.
 */
export function getBangleDepthRadius(wristDepthScale = 1) {
  const outer = BANGLE_FIT.innerRadius + BANGLE_FIT.thickness;
  return Math.max(outer * 0.95, BANGLE_FIT.wristDepth * wristDepthScale + 0.1);
}

/** Shortest turn from one angle to another, so crossing 360 degrees never spins backwards. */
export function shortestTurn(from, to) {
  const full = Math.PI * 2;
  return ((((to - from) % full) + full * 1.5) % full) - Math.PI;
}

/**
 * One cylindrical surface of the bangle. u = 0.5 faces +Z (back of the hand), u = 0.25 is -X,
 * so the product photo keeps its left and right. `bow` rounds the surface outwards.
 */
export function computeBangleShellVertices(radius, height, bow = 0, segsX = 96, segsY = 6) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segsX; i++) {
    const u = i / segsX;
    const a = (u - 0.5) * Math.PI * 2;
    for (let j = 0; j <= segsY; j++) {
      const v = j / segsY;
      const k = v * 2 - 1;
      const r = radius - bow * k * k;
      const slope = (4 * bow * k) / height;
      const len = Math.hypot(1, slope);
      positions.push(r * Math.sin(a), k * height * 0.5, r * Math.cos(a));
      normals.push(Math.sin(a) / len, slope / len, Math.cos(a) / len);
      uvs.push(u, v);
    }
  }
  const stride = segsY + 1;
  for (let i = 0; i < segsX; i++) {
    for (let j = 0; j < segsY; j++) {
      const p = i * stride + j;
      indices.push(p, p + stride, p + 1, p + 1, p + stride, p + stride + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

/**
 * Shows the product photo's own colours and adds only light: studio reflections that slide over
 * the metal as the wrist turns, in the metal's own tint, with relief taken from the photo.
 */
function createBangleMaterial(map, { side, gain = 1, gloss = 1, alphaTest }) {
  const mat = new THREE.MeshBasicMaterial({
    map,
    color: new THREE.Color('#ffffff'),
    toneMapped: false,
    transparent: true,
    alphaTest,
    side,
    depthTest: true,
    depthWrite: true,
  });
  const normalSign = side === THREE.BackSide ? '-1.0' : '1.0';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBangleN;\nvarying vec3 vBangleP;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBangleN = normalMatrix * normal * ${normalSign};
        vBangleP = (modelViewMatrix * vec4(position, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBangleN;\nvarying vec3 vBangleP;')
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
        {
          vec3 N = normalize(vBangleN);
          vec3 V = normalize(-vBangleP);
          float maxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          float minC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          float sat = maxC - minC;
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          // True-to-metal grading: crisp bright white-silver for low-saturation silver, rich deep tones for gold/rose gold
          float isSilver = smoothstep(0.16, 0.05, sat) * smoothstep(0.24, 0.44, lum);
          vec3 silverTint = mix(diffuseColor.rgb, vec3(lum), 0.58) * 1.14;
          vec3 warmRich = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.10)) * 0.94;
          vec3 graded = mix(warmRich, silverTint, isSilver);
          vec3 px = dFdx(vBangleP);
          vec3 py = dFdy(vBangleP);
          vec3 r1 = cross(py, N);
          vec3 r2 = cross(N, px);
          float det = dot(px, r1);
          vec3 grad = sign(det) * (dFdx(lum) * r1 + dFdy(lum) * r2) * 0.6;
          vec3 B = normalize(abs(det) * N - grad);
          float facing = clamp(dot(N, V), 0.0, 1.0);
          vec3 R = reflect(-V, B);
          float key = pow(max(dot(R, normalize(vec3(0.30, 0.62, 0.72))), 0.0), 22.0);
          float fill = pow(max(dot(R, normalize(vec3(-0.72, 0.18, 0.67))), 0.0), 12.0);
          float shade = (0.68 + 0.34 * pow(facing, 0.62)) * (0.95 + 0.10 * max(dot(B, normalize(vec3(0.2, 0.7, 0.68))), 0.0));
          float shine = (key * 0.52 + fill * 0.24) * smoothstep(0.05, 0.45, lum) * ${gloss.toFixed(2)};
          diffuseColor.rgb = clamp(
            graded * shade * ${gain.toFixed(2)} + mix(graded, vec3(1.0), isSilver * 0.35 + 0.05) * shine * 0.30,
            0.0,
            1.0
          );
        }`
      );
  };
  mat.customProgramCacheKey = () => `bangle|${normalSign}|${gain}|${gloss}`;
  return mat;
}

/** Builds a rigid bangle with a real outer face, inner face and thickness from its photo strips. */
function buildBangleMeshes(targetGroup, { outer, inner, heightRatio }, disposables) {
  targetGroup.clear();
  const toTexture = (canvas) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 16;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    disposables.push(tex);
    return tex;
  };
  const outerTex = toTexture(outer);
  const innerTex = inner ? toTexture(inner) : outerTex;
  const { innerRadius, thickness, shells } = BANGLE_FIT;
  const outerRadius = innerRadius + thickness;
  const bandH = Math.max(0.06, heightRatio * outerRadius); // the product's own proportions
  const bow = Math.min(thickness * 0.35, bandH * 0.08);

  const addShell = (radius, height, shellBow, material, renderOrder) => {
    const shell = computeBangleShellVertices(radius, height, shellBow);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(shell.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(shell.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(shell.uvs, 2));
    geo.setIndex(shell.indices);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = renderOrder;
    targetGroup.add(mesh);
  };

  const innerMat = createBangleMaterial(innerTex, {
    side: THREE.BackSide, gain: 0.82, gloss: 0.35, alphaTest: 0.50,
  });
  const edgeMat = createBangleMaterial(outerTex, {
    side: THREE.DoubleSide, gain: 0.92, gloss: 0.35, alphaTest: 0.58,
  });
  const outerMat = createBangleMaterial(outerTex, {
    side: THREE.FrontSide, gain: 1, gloss: 1, alphaTest: 0.44,
  });
  disposables.push(innerMat, edgeMat, outerMat);

  addShell(innerRadius, bandH * 0.985, 0, innerMat, 3);
  // Stacked copies between the two faces give the metal its thickness, inset cleanly inside outer rims
  // so side shells never project dark outlines around scalloped edges or pierced holes
  for (let i = 1; i < shells; i++) {
    addShell(innerRadius + (thickness - bow) * (i / shells), bandH * 0.985, 0, edgeMat, 4);
  }
  addShell(outerRadius, bandH, bow, outerMat, 5);
  return { bandH, materials: [innerMat, edgeMat, outerMat] };
}

/**
 * Builds a crisp, true-to-design 3D oval cuff bracelet wrap from two real product images:
 * - Preserves 100% of the exact original filigree, pavé crystals, leaf tips, and colour
 *   using a single high-res outer surface (zero multi-layer ghosting, zero highlight blowout)
 * - Hugs the wrist tightly with subtle domed 3D depth and natural cylindrical side shading.
 */
function buildTwoSidedBraceletMeshes(
  targetGroup,
  frontEntry,
  backEntry,
  metalMat,
  disposables,
  { preservePhotoColor = true, hasDedicatedBack = false } = {}
) {
  targetGroup.clear();

  const innerRx = 0.980;
  const innerRz = 0.900;
  const outerRx = 1.055;
  const outerRz = 0.970;
  const frontProjW = 2.0 * outerRx;
  // Use orthographic front width so diamond halos, infinity loops & crescents stay 1:1 undistorted
  const frontBandH = Math.min(1.05, Math.max(0.24, frontProjW / Math.max(1.8, frontEntry.aspect)));
  const isHorizontalBand = hasFullHeightBandRim(frontEntry?.canvas);
  const shoulderSpan = measureBandShoulderSpan(frontEntry?.canvas);
  const isOpenwork = hasBraceletOpenworkCutout(frontEntry?.canvas);
  const baseMetalColor = metalMat.color.clone();

  const buildArcVolume = (
    entry,
    startA,
    endA,
    isFront,
    bandH,
    yOffset = 0,
    radiusScale = 1.0
  ) => {
    const tex = new THREE.CanvasTexture(entry.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    disposables.push(tex);

    // Subtle inset thickness liner only along edges so fine textures stay crystal clear (zero triple ghosting)
    const innerGeo = createDomedBraceletArcGeometry(
      innerRx * radiusScale,
      innerRz * radiusScale,
      bandH * 0.90,
      startA,
      endA,
      isFront,
      52,
      6,
      0.008
    );
    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8f8478'),
      map: tex,
      vertexColors: true,
      toneMapped: false,
      transparent: true,
      alphaTest: 0.56,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });
    disposables.push(innerGeo, innerMat);
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    innerMesh.position.y = yOffset;
    innerMesh.renderOrder = 3;
    targetGroup.add(innerMesh);

    const outerGeo = createDomedBraceletArcGeometry(
      outerRx * radiusScale,
      outerRz * radiusScale,
      bandH,
      startA,
      endA,
      isFront,
      52,
      6,
      0.020
    );
    const outerMat = preservePhotoColor
      ? new THREE.MeshBasicMaterial({
        map: tex,
        color: new THREE.Color('#ffffff'),
        vertexColors: true,
        toneMapped: false,
        transparent: true,
        alphaTest: 0.12,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: true,
      })
      : new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: tex,
        emissiveIntensity: 0.12,
        metalness: 0.24,
        roughness: 0.38,
        envMapIntensity: 0.65,
        vertexColors: true,
        transparent: true,
        alphaTest: 0.08,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: true,
      });

    disposables.push(outerGeo, outerMat);
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.y = yOffset;
    outerMesh.renderOrder = 4;
    targetGroup.add(outerMesh);
    return outerMat;
  };

  // Front 180° sweep (PI -> 0) facing +Z
  const frontMat = buildArcVolume(frontEntry, Math.PI, 0, true, frontBandH);

  // Only place a solid backing core when using legacy synthetic shaders; photorealistic textures
  // already have their own inset inner liner so no flat solid ribbon ever shows through link gaps.
  if (!isOpenwork && !preservePhotoColor) {
    const coreBandH = Math.max(0.14, frontBandH * shoulderSpan.heightFrac * 0.78);
    const coreYOffset = shoulderSpan.yOffset * frontBandH;
    const coreGeo = createDomedBraceletArcGeometry(
      innerRx * 0.985,
      innerRz * 0.985,
      coreBandH,
      Math.PI,
      0,
      true,
      48,
      4,
      0.004
    );
    const coreMat = new THREE.MeshStandardMaterial({
      color: baseMetalColor.clone().multiplyScalar(0.92),
      metalness: 0.72,
      roughness: 0.28,
      envMapIntensity: 0.95,
      side: THREE.DoubleSide,
    });
    disposables.push(coreGeo, coreMat);
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = coreYOffset;
    coreMesh.renderOrder = 2;
    targetGroup.add(coreMesh);
  }

  // Back 180° sweep overlaps past ±π/0; real back photos keep full link height instead of shrinking to shoulder dips
  let backMat = null;
  if (backEntry?.canvas) {
    const backBandH = hasDedicatedBack
      ? (backEntry === frontEntry
        ? frontBandH
        : Math.min(
          frontBandH * 1.12,
          Math.max(frontBandH * 0.72, frontProjW / Math.max(1.8, backEntry.aspect))
        ))
      : Math.max(0.18, frontBandH * shoulderSpan.heightFrac * 0.90);
    const backYOffset = hasDedicatedBack ? 0 : shoulderSpan.yOffset * frontBandH;
    const backStartA = backEntry === frontEntry ? Math.PI * 2 : Math.PI * 2 + 0.18;
    const backEndA = backEntry === frontEntry ? Math.PI : Math.PI - 0.18;
    backMat = buildArcVolume(
      backEntry,
      backStartA,
      backEndA,
      false,
      backBandH,
      backYOffset,
      0.985
    );
  }

  // Only draw top & bottom metallic rim caps when the bracelet texture fills top & bottom shoulder edges
  if (isHorizontalBand) {
    const rimMat = new THREE.MeshStandardMaterial({
      color: baseMetalColor.clone().multiplyScalar(0.92),
      metalness: 0.72,
      roughness: 0.28,
      envMapIntensity: 0.95,
      side: THREE.DoubleSide,
    });
    disposables.push(rimMat);

    const buildRimCap = (yPos, startA, endA, segs = 48) => {
      const positions = [];
      const indices = [];
      for (let i = 0; i <= segs; i++) {
        const a = startA + (endA - startA) * (i / segs);
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        positions.push(
          innerRx * cosA,
          yPos,
          innerRz * sinA,
          outerRx * cosA,
          yPos,
          outerRz * sinA
        );
      }
      for (let i = 0; i < segs; i++) {
        const b0 = i * 2;
        const t0 = i * 2 + 1;
        const b1 = (i + 1) * 2;
        const t1 = (i + 1) * 2 + 1;
        indices.push(b0, t0, b1, t0, t1, b1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      disposables.push(geo);
      const mesh = new THREE.Mesh(geo, rimMat);
      mesh.renderOrder = 3;
      targetGroup.add(mesh);
    };

    buildRimCap(frontBandH * 0.5, Math.PI, 0, 48);
    buildRimCap(-frontBandH * 0.5, Math.PI, 0, 48);
  }

  return { frontMat, backMat, bandH: frontBandH };
}

function buildTexturedRingMeshes(
  targetGroup,
  textureSet,
  metalMat,
  disposables,
  { ringView = 'front', showBackTex = false, wrapArc = RING_WRAP_ARC } = {}
) {
  targetGroup.clear();
  void ringView;
  void showBackTex;
  void wrapArc;

  // Extract metal colour from product image shoulders
  const matchedBand = createMatchedShoulderBandTexture(textureSet.front?.canvas);
  if (matchedBand?.metalHex) {
    metalMat.color.set(matchedBand.metalHex);
  }

  // Finger-hugging cross-section — wraps snugly right outside finger occluder (~0.89 / 0.80 Z)
  const innerRx = 0.905;
  const innerRz = 0.845;
  const outerRx = 0.945;
  const outerRz = 0.885;

  // Band height from image aspect ratio using projected front width (2 * outerRx),
  // guarding against overly square 3/4 bounding boxes inflating ring height into a knuckle barrel.
  const frontProjW = 2.0 * outerRx;
  const rawAspect = Math.max(0.75, textureSet.front.aspect);
  const effectiveAspect = rawAspect < 1.45 ? Math.max(rawAspect, 1.60) : rawAspect;
  const bandH = Math.min(1.05, Math.max(0.28, frontProjW / effectiveAspect));

  const isHorizontalBand = hasFullHeightBandRim(textureSet.front?.canvas);
  const baseMetalColor = metalMat.color.clone();

  // Stitch front + shoulder-matched back into one continuous 360° atlas and wrap cleanly
  // around π → 0 → -π on a single closed loop with zero front/back gap or step.
  const backEntry = textureSet.back?.canvas ? textureSet.back : textureSet.front;
  const { canvas: unifiedCanvas, frontUMax } = createUnified360RingCanvas(
    textureSet.front?.canvas,
    backEntry?.canvas
  );

  const tex = new THREE.CanvasTexture(unifiedCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  disposables.push(tex);

  const innerGeo = createContinuous360RingGeometry(
    innerRx,
    innerRz,
    bandH * 0.92,
    frontUMax,
    48,
    48,
    6,
    0.006
  );
  const innerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#8c8276'),
    map: tex,
    vertexColors: true,
    toneMapped: false,
    transparent: true,
    alphaTest: 0.56,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
  disposables.push(innerGeo, innerMat);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.renderOrder = 3;
  targetGroup.add(innerMesh);

  const outerGeo = createContinuous360RingGeometry(
    outerRx,
    outerRz,
    bandH,
    frontUMax,
    48,
    48,
    6,
    0.012
  );
  const outerMat = new THREE.MeshBasicMaterial({
    map: tex,
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    toneMapped: false,
    transparent: true,
    alphaTest: 0.14,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
  disposables.push(outerGeo, outerMat);
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.renderOrder = 4;
  targetGroup.add(outerMesh);

  // Metallic rim caps — draw continuously all 360° around the band when top & bottom edges are filled
  if (isHorizontalBand) {
    const rimMat = new THREE.MeshStandardMaterial({
      color: baseMetalColor.clone().multiplyScalar(0.90),
      metalness: 0.72,
      roughness: 0.28,
      envMapIntensity: 0.95,
      side: THREE.DoubleSide,
    });
    disposables.push(rimMat);

    const buildRimCap = (yPos, startA, endA, segs = 96) => {
      const positions = [];
      const indices = [];
      for (let i = 0; i <= segs; i++) {
        const a = startA + (endA - startA) * (i / segs);
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        positions.push(
          innerRx * cosA, yPos, innerRz * sinA,
          outerRx * cosA, yPos, outerRz * sinA
        );
      }
      for (let i = 0; i < segs; i++) {
        const b0 = i * 2, t0 = i * 2 + 1;
        const b1 = (i + 1) * 2, t1 = (i + 1) * 2 + 1;
        indices.push(b0, t0, b1, t0, t1, b1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      disposables.push(geo);
      const mesh = new THREE.Mesh(geo, rimMat);
      mesh.renderOrder = 3;
      targetGroup.add(mesh);
    };

    buildRimCap(bandH * 0.5, Math.PI, -Math.PI, 96);
    buildRimCap(-bandH * 0.5, Math.PI, -Math.PI, 96);
  }

  return { frontMat: outerMat, backMat: outerMat };
}

/**
 * Returns true when a textured bracelet contains interior openwork cutouts
 * (split shanks, infinity loops, crescent/floral cavities) so the skin remains visible inside.
 */
export function hasBraceletOpenworkCutout(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return false;
  const w = canvas.width || 0;
  const h = canvas.height || 0;
  if (w < 16 || h < 16) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const { data } = ctx.getImageData(0, 0, w, h);
  let cutoutCols = 0;
  const x0 = Math.floor(w * 0.16);
  const x1 = Math.ceil(w * 0.84);
  for (let x = x0; x < x1; x += 2) {
    let firstFg = -1;
    let lastFg = -1;
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        if (firstFg === -1) firstFg = y;
        lastFg = y;
      }
    }
    if (lastFg - firstFg < 6) continue;
    let emptyInside = 0;
    for (let y = firstFg + 1; y < lastFg; y++) {
      if (data[(y * w + x) * 4 + 3] <= 36) emptyInside++;
    }
    if (emptyInside >= 3) cutoutCols++;
  }
  return cutoutCols >= 4;
}

/**
 * Returns true only when a textured ring fills both top and bottom rows across
 * its shoulder width so top/bottom rim caps sit flush instead of floating above
 * or below slimmer side shanks on raised center-stone rings.
 */
export function hasFullHeightBandRim(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return false;
  const w = canvas.width || 0;
  const h = canvas.height || 0;
  if (w < 16 || h < 16) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const { data } = ctx.getImageData(0, 0, w, h);

  const edgeRows = Math.max(2, Math.floor(h * 0.08));
  const xStart = Math.floor(w * 0.14);
  const xEnd = Math.ceil(w * 0.86);
  let totalCols = 0;
  let fullCols = 0;

  for (let x = xStart; x < xEnd; x++) {
    totalCols++;
    let hasTop = false;
    let hasBot = false;
    for (let y = 0; y < edgeRows; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        hasTop = true;
        break;
      }
    }
    for (let y = h - edgeRows; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        hasBot = true;
        break;
      }
    }
    if (hasTop && hasBot) fullCols++;
  }

  return totalCols > 0 && fullCols / totalCols >= 0.72;
}

/**
 * Measures the vertical fraction and center offset of the ring's outer left/right
 * shanks so the rear/back cylinder arc matches the actual shank thickness instead
 * of protruding at the full center-gemstone crown height along the finger edges.
 */
export function measureBandShoulderSpan(canvas) {
  const fallback = { heightFrac: 1, yOffset: 0 };
  if (!canvas || typeof canvas.getContext !== 'function') return fallback;
  const w = canvas.width || 0;
  const h = canvas.height || 0;
  if (w < 16 || h < 16) return fallback;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallback;
  const { data } = ctx.getImageData(0, 0, w, h);

  let objMinX = w;
  let objMaxX = -1;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        if (x < objMinX) objMinX = x;
        if (x > objMaxX) objMaxX = x;
        break;
      }
    }
  }
  const objW = objMaxX - objMinX + 1;
  if (objMaxX <= objMinX || objW < 12) return fallback;

  const sampleCol = (x) => {
    let minY = h;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return maxY >= minY ? { minY, maxY } : null;
  };

  const leftStart = objMinX + Math.max(1, Math.floor(objW * 0.05));
  const leftEnd = objMinX + Math.max(2, Math.floor(objW * 0.17));
  const rightStart = objMaxX - Math.max(2, Math.floor(objW * 0.17));
  const rightEnd = objMaxX - Math.max(1, Math.floor(objW * 0.05));

  const spans = [];
  for (let x = leftStart; x <= leftEnd; x++) {
    const s = sampleCol(x);
    if (s) spans.push(s);
  }
  for (let x = rightStart; x <= rightEnd; x++) {
    const s = sampleCol(x);
    if (s) spans.push(s);
  }
  if (!spans.length) return fallback;

  const heights = spans.map((s) => (s.maxY - s.minY + 1) / h).sort((a, b) => a - b);
  const centers = spans.map((s) => (s.minY + s.maxY) * 0.5 / h).sort((a, b) => a - b);
  const mid = Math.floor(heights.length * 0.5);
  const heightFrac = Math.min(1, Math.max(0.22, heights[mid]));
  // Canvas y increases downward while Three.js y increases upward
  const yOffset = Math.max(-0.35, Math.min(0.35, 0.5 - centers[mid]));
  return { heightFrac, yOffset };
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
  variant = 'ring',
  interactive = true,
  onPointerDown,
  canvasRefExternal,
  turnDeg = 0,
  autoSpin = false,
  onTurnChange,
}) {
  const isBracelet = variant === 'bracelet';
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
    isBracelet,
    turnDeg,
    autoSpin,
  });

  latestPropsRef.current = {
    ringPose,
    ringView,
    hideWhenUntracked,
    manualOffset,
    scaleMultiplier,
    rotationOffset,
    fallbackPos,
    isBracelet,
    turnDeg,
    autoSpin,
  };

  // When the automatic turn stops, hand the reached angle back so the bangle stays where it is
  const wasSpinningRef = useRef(false);
  useEffect(() => {
    if (wasSpinningRef.current && !autoSpin && threeStateRef.current) {
      const deg = (threeStateRef.current.currentViewRotY * 180) / Math.PI - rotationOffset;
      onTurnChange?.(Math.round(((deg % 360) + 360) % 360));
    }
    wasSpinningRef.current = autoSpin;
    // Only the start and stop of the automatic turn matter here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSpin]);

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
    renderer.toneMappingExposure = 1.72;

    const scene = new THREE.Scene();
    const envRT = createStudioEnvironment(renderer);
    scene.environment = envRT.texture;

    const camera = new THREE.PerspectiveCamera(34, 16 / 10, 10, 5000);

    // Camera-matched lighting
    const hemiLight = new THREE.HemisphereLight(0xfff8ee, 0x6b4730, 1.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.80);
    keyLight.position.set(160, 240, 320);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdce8ff, 1.45);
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

    const activeOccluderScale = isBracelet
      ? BRACELET_OCCLUDER_SCALE
      : RING_OCCLUDER_SCALE;
    const proximalGeo = new THREE.CylinderGeometry(
      isBracelet ? 0.91 : 0.87,
      isBracelet ? 0.95 : 0.91,
      isBracelet ? 4.4 : 2.8,
      48,
      1,
      false
    );
    const fingerOccluder = new THREE.Mesh(proximalGeo, occluderMat);
    fingerOccluder.renderOrder = 0;
    fingerOccluder.scale.set(
      activeOccluderScale.x,
      activeOccluderScale.y,
      activeOccluderScale.z
    );
    fingerAnchor.add(fingerOccluder);

    // Distal phalanx occluder pivoted around PIP joint so bent fingers still occlude naturally
    const distalPivot = new THREE.Group();
    distalPivot.position.set(0, 1.8, 0);
    fingerAnchor.add(distalPivot);

    const distalGeo = new THREE.CylinderGeometry(0.77, 0.87, 2.2, 36, 1, false);
    const distalOccluder = new THREE.Mesh(distalGeo, occluderMat);
    distalOccluder.renderOrder = 0;
    distalOccluder.position.set(0, 1.0, 0);
    distalOccluder.scale.set(
      activeOccluderScale.x,
      activeOccluderScale.y,
      activeOccluderScale.z
    );
    distalOccluder.visible = !isBracelet;
    distalPivot.add(distalOccluder);

    // 2. Soft Skin Contact Shadow Band & Compact Gemstone Cast Shadow
    const bandShadowTex = isBracelet
      ? createBraceletShadowTexture()
      : createBandShadowTexture();
    const bandShadowMat = new THREE.MeshBasicMaterial({
      map: bandShadowTex,
      transparent: true,
      opacity: isBracelet ? 0.44 : 0.22,
      depthWrite: false,
      depthTest: true,
    });
    const bandShadowGeo = new THREE.CylinderGeometry(
      isBracelet ? 0.95 : 0.945,
      isBracelet ? 0.95 : 0.945,
      isBracelet ? 0.64 : 0.24,
      48,
      1,
      true
    );
    const bandShadowMesh = new THREE.Mesh(bandShadowGeo, bandShadowMat);
    bandShadowMesh.renderOrder = 1;
    bandShadowMesh.scale.set(
      isBracelet ? activeOccluderScale.x : 0.86,
      1.0,
      isBracelet ? activeOccluderScale.z : 0.62
    );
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
    const bangleShape = new THREE.Group();
    fingerAnchor.add(bangleShape);
    bangleShape.add(ringGroup);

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
      bangleShape,
      metalMat,
      gemMat,
      coreMat,
      gemGeo,
      productRingMat: null,
      productBackMat: null,
      preserveOriginalPhotoColor: false,
      currentViewRotY: 0,
      braceletShadowScaleY: 1.0,
      isBangle: false,
    };

    let lastFrameAt = 0;
    const turnBracelet = (st, baseDeg) => {
      const now = performance.now();
      const dt = lastFrameAt ? Math.min(0.1, (now - lastFrameAt) / 1000) : 1 / 60;
      lastFrameAt = now;
      const { turnDeg: turn, autoSpin: spinning } = latestPropsRef.current;
      if (spinning) {
        st.currentViewRotY += dt * 0.9;
        return;
      }
      const target = THREE.MathUtils.degToRad(baseDeg + (turn || 0));
      // Plain bracelets keep their existing front/back turn
      st.currentViewRotY += turn || st.isBangle
        ? shortestTurn(st.currentViewRotY, target) * (1 - Math.pow(0.0000004, dt))
        : (target - st.currentViewRotY) * 0.22;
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
        const depthScale =
          isBracelet && pose.wristDepthScale
            ? Math.max(0.88, Math.min(1.60, pose.wristDepthScale))
            : 1.0;
        st.fingerAnchor.scale.set(r, r, r * depthScale);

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

        // Apply user's fine size & rotation adjustments; keep occluder inside ring/bracelet when scaled down
        const clampedScale = Math.max(0.65, Math.min(1.6, sMult));
        const occFactor = Math.min(1, clampedScale);
        st.fingerOccluder.scale.set(
          activeOccluderScale.x * occFactor,
          1.0,
          activeOccluderScale.z * occFactor
        );
        st.distalOccluder.scale.set(
          activeOccluderScale.x * occFactor,
          1.0,
          activeOccluderScale.z * occFactor
        );
        if (isBracelet) {
          st.bandShadowMesh.scale.set(
            activeOccluderScale.x * occFactor,
            st.braceletShadowScaleY || 1.0,
            activeOccluderScale.z * occFactor
          );
        }
        st.ringGroup.scale.setScalar(clampedScale);
        // Bracelets spin 180° to show the back-side texture.
        // Rings with product texture: back arc is already built facing the camera — no rotation needed.
        // Rings with synthetic 3D model (no productRingMat, no productBackMat): rotate 180° to flip.
        const needsFlip = isBracelet || (!st.productRingMat && !st.productBackMat);
        const targetFlipDeg = (needsFlip && viewMode === 'back' ? 180 : 0) + rotDeg;
        // Smoothly spin between Front View and Back View on bracelets
        if (isBracelet) turnBracelet(st, targetFlipDeg);
        else st.currentViewRotY = THREE.MathUtils.degToRad(targetFlipDeg);
        st.ringGroup.rotation.y = st.currentViewRotY;
        st.ringGroup.rotation.x = 0;
        st.fingerOccluder.visible = true;
        st.bandShadowMesh.visible = true;
        if (isBracelet) st.bandShadowMesh.material.opacity = st.isBangle ? 0.16 : 0.44;
        if (st.isBangle) {
          // The anchor is stretched to the wrist's depth; a bangle is rigid and keeps its own
          // shape. Undo the stretch on a parent so turning the bangle never distorts it.
          const outerR = BANGLE_FIT.innerRadius + BANGLE_FIT.thickness;
          st.bangleShape.scale.set(
            1, 1, getBangleDepthRadius(depthScale) / outerR / depthScale
          );
          st.bangleShape.rotation.x = BANGLE_FIT.restTiltRad; // it hangs, never perfectly square
          const occX = (BANGLE_FIT.wristRadius / 0.93) * occFactor;
          const occZ = (BANGLE_FIT.wristDepth / 0.93) * occFactor;
          st.fingerOccluder.scale.set(occX, 1, occZ);
          st.bandShadowMesh.scale.set(occX, st.braceletShadowScaleY || 1, occZ);
        } else {
          st.bangleShape.scale.set(1, 1, 1);
          st.bangleShape.rotation.x = 0;
        }

        const amb = pose.ambient || { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
        if (st.isBangle) {
          // A touch darker in a dim room; the metal's hue never changes
          const light = Math.min(1, 0.8 + amb.luminance * 0.24);
          st.bangleMats?.forEach((m) => m.color.setRGB(light, light, light));
        }
        const preservePhoto = Boolean(st.preserveOriginalPhotoColor);
        // Product photo textures are shown at their exact colours, whatever the room light
        const lumGain = preservePhoto
          ? 1
          : isBracelet
            ? Math.min(0.92, Math.max(0.68, 0.64 + amb.luminance * 0.28))
            : Math.min(0.98, Math.max(0.72, 0.68 + amb.luminance * 0.32));
        const lr = lumGain * (preservePhoto ? 1 : 0.94 + amb.r * 0.06);
        const lg = lumGain * (preservePhoto ? 1 : 0.94 + amb.g * 0.06);
        const lb = lumGain * (preservePhoto ? 1 : 0.94 + amb.b * 0.06);
        const matEmissive = preservePhoto
          ? 0.56 + amb.luminance * 0.16
          : isBracelet
            ? 0.16 + amb.luminance * 0.08
            : 0.28 + amb.luminance * 0.14;
        if (st.productRingMat?.color) {
          st.productRingMat.color.setRGB(lr, lg, lb);
          if (st.productRingMat.emissive?.setRGB) {
            st.productRingMat.emissive.setRGB(lr, lg, lb);
            st.productRingMat.emissiveIntensity = matEmissive;
          }
        }
        if (st.productBackMat?.color) {
          st.productBackMat.color.setRGB(lr, lg, lb);
          if (st.productBackMat.emissive?.setRGB) {
            st.productBackMat.emissive.setRGB(lr, lg, lb);
            st.productBackMat.emissiveIntensity = matEmissive;
          }
        }
        if (st.hemiLight?.color) {
          st.hemiLight.color.setRGB(
            preservePhoto ? 0.96 : 0.72 + amb.r * 0.28,
            preservePhoto ? 0.96 : 0.72 + amb.g * 0.28,
            preservePhoto ? 0.96 : 0.72 + amb.b * 0.28
          );
        }
        st.hemiLight.intensity = preservePhoto
          ? 1.15 + amb.luminance * 0.25
          : isBracelet
            ? 0.88 + amb.luminance * 0.34
            : 1.05 + amb.luminance * 0.45;
        st.keyLight.intensity = preservePhoto
          ? 1.55 + amb.luminance * 0.35
          : isBracelet
            ? 1.35 + amb.luminance * 0.45
            : 1.65 + amb.luminance * 0.55;
        st.renderer.toneMappingExposure = preservePhoto
          ? 1.16 + amb.luminance * 0.12
          : isBracelet
            ? 0.96 + amb.luminance * 0.12
            : 1.12 + amb.luminance * 0.16;
      } else if (hideUntracked) {
        // Never leave the ring floating in mid-air when no hand/finger is tracked
        st.fingerAnchor.visible = false;
      } else {
        // Studio showcase preview or explicit manual positioning mode
        const preservePhoto = Boolean(st.preserveOriginalPhotoColor);
        st.hemiLight.intensity = preservePhoto ? 1.24 : isBracelet ? 1.02 : 1.25;
        st.keyLight.intensity = preservePhoto ? 1.72 : isBracelet ? 1.60 : 1.95;
        st.renderer.toneMappingExposure = preservePhoto ? 1.20 : isBracelet ? 1.04 : 1.22;
        st.fingerAnchor.visible = true;
        const px = ((fbPos.x - 50) / 100) * boxW;
        const py = -((fbPos.y - 50) / 100) * boxH;
        st.fingerAnchor.position.set(px, py, 0);
        const r = (isBracelet ? 52 : 24) * (fbPos.scale || 1) * sMult;
        st.fingerAnchor.scale.set(r, r, r);
        st.fingerAnchor.rotation.set(
          0.32,
          0.28,
          THREE.MathUtils.degToRad(-14 + rotDeg)
        );
        st.distalPivot.quaternion.set(0, 0, 0, 1);
        st.distalOccluder.visible = !isBracelet;
        st.ringGroup.scale.setScalar(1);
        const needsFlipPreview = isBracelet || (!st.productRingMat && !st.productBackMat);
        const previewFlipDeg = needsFlipPreview && viewMode === 'back' ? 180 : 0;
        if (isBracelet) turnBracelet(st, previewFlipDeg);
        else st.currentViewRotY = THREE.MathUtils.degToRad(previewFlipDeg);
        st.ringGroup.rotation.set(0, st.currentViewRotY, 0);
        // No wrist here: show the whole bangle, including the inside of its far half
        st.fingerOccluder.visible = !st.isBangle;
        st.bandShadowMesh.visible = !st.isBangle;
        st.bangleShape.scale.set(1, 1, 1);
        st.bangleShape.rotation.x = 0;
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
  }, [isBracelet]);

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

      st.preserveOriginalPhotoColor = false;
      st.hemiLight?.groundColor?.setHex?.(0x6b4730);
      st.metalMat.color.set(appearance.metalHex);
      st.gemMat.color.set(appearance.gemHex);

      if (isBracelet) {
        const braceletAsset = await prepareBraceletTextureStrip(piece, {
          ringView,
          rawImage: rawRingImage,
        });
        if (cancelled || !threeStateRef.current) return;

        ringDisposablesRef.current.forEach((d) => d?.dispose?.());
        ringDisposablesRef.current = [];
        st.productRingMat = null;
        st.productBackMat = null;
        st.gemShadowMesh.visible = false;
        st.isBangle = braceletAsset?.mode === 'bangle3d';

        if (st.isBangle) {
          const { bandH, materials } = buildBangleMeshes(
            st.ringGroup,
            braceletAsset,
            ringDisposablesRef.current
          );
          st.bangleMats = materials;
          st.braceletShadowScaleY = Math.max(0.35, Math.min(1.9, (bandH + 0.34) / 0.64));
        } else if (braceletAsset?.mode === 'polar360' && braceletAsset.strip?.canvas) {
          const isGentsBracelet = /\bgents?\b|\bmen'?s?\b|\bmale\b/i.test(
            `${piece?.category || ''} ${piece?.audience || ''} ${piece?.gender || ''} ${piece?.name || ''}`
          );
          st.preserveOriginalPhotoColor = true;
          st.hemiLight?.groundColor?.setHex?.(0xbab6b0);
          const polarRes = buildPolarBraceletMeshes(
            st.ringGroup,
            braceletAsset.strip,
            st.metalMat,
            ringDisposablesRef.current,
            { preservePhotoColor: true, isGents: isGentsBracelet }
          );
          st.productRingMat = polarRes?.frontMat || null;
          if (st.bandShadowMesh && polarRes?.bandH) {
            st.braceletShadowScaleY = Math.max(
              0.7,
              Math.min(1.9, (polarRes.bandH + 0.22) / 0.72)
            );
            st.bandShadowMesh.scale.y = st.braceletShadowScaleY;
          }
        } else if (braceletAsset?.front?.canvas) {
          st.preserveOriginalPhotoColor = true;
          st.hemiLight?.groundColor?.setHex?.(0xbab6b0);
          const isWgb011 = /WGB011/i.test(
            `${piece?.itemCode || ''} ${piece?.code || ''} ${piece?.sku || ''} ${piece?.name || ''}`
          );
          const mats = buildTwoSidedBraceletMeshes(
            st.ringGroup,
            braceletAsset.front,
            isWgb011 ? braceletAsset.front : (braceletAsset.back || null),
            st.metalMat,
            ringDisposablesRef.current,
            {
              preservePhotoColor: true,
              hasDedicatedBack: Boolean(braceletAsset.hasDedicatedBack) || isWgb011,
            }
          );
          st.productRingMat = mats?.frontMat || null;
          st.productBackMat = mats?.backMat || null;
          if (st.bandShadowMesh && mats?.bandH) {
            st.braceletShadowScaleY = Math.max(
              0.7,
              Math.min(1.9, (mats.bandH + 0.22) / 0.72)
            );
            st.bandShadowMesh.scale.y = st.braceletShadowScaleY;
          }
        } else {
          buildRingStyleMeshes(
            st.ringGroup,
            { style: 'band', crownAspect: 1.0 },
            {
              metalMat: st.metalMat,
              gemMat: st.gemMat,
              coreMat: st.coreMat,
              gemGeo: st.gemGeo,
            },
            ringDisposablesRef.current
          );
        }
        return;
      }

      const textureSet = await prepareRingTextureSet(piece, {
        ringView,
        rawImage: Boolean(rawRingImage),
      });
      if (cancelled || !threeStateRef.current) return;

      ringDisposablesRef.current.forEach((d) => d?.dispose?.());
      ringDisposablesRef.current = [];
      st.productRingMat = null;
      st.productBackMat = null;

      if (textureSet?.front?.canvas) {
        const usableBack =
          textureSet.back?.canvas && textureSet.back.aspect >= 1.2
            ? textureSet.back
            : null;
        st.preserveOriginalPhotoColor = true;
        st.gemShadowMesh.visible = false;
        const mats = buildTexturedRingMeshes(
          st.ringGroup,
          { front: textureSet.front, back: usableBack },
          st.metalMat,
          ringDisposablesRef.current,
          {
            ringView,
            showBackTex: Boolean(usableBack),
          }
        );
        st.productRingMat = mats?.frontMat || null;
        st.productBackMat = mats?.backMat || null;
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
    isBracelet,
  ]);

  return (
    <div
      ref={containerRef}
      onPointerDown={interactive ? onPointerDown : undefined}
      className={`absolute inset-0 ${interactive
        ? 'pointer-events-auto cursor-grab active:cursor-grabbing touch-none'
        : 'pointer-events-none'
        }`}
      title={
        isBracelet
          ? '3D Bracelet Try-On · Drag to fine-tune position'
          : '3D Ring Try-On · Drag to fine-tune position'
      }
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
