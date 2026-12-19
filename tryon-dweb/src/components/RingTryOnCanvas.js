import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  analyzeRingProductAsset,
  prepareRingProductTexture,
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

export const RING_OCCLUDER_SCALE = { x: 0.84, y: 1.0, z: 0.54 };
export const RING_WRAP_ARC = {
  startA: Math.PI * 0.80,
  endA: Math.PI * 0.20,
  visibleHalfW: 1.16,
  rz: 0.86,
};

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

function buildTexturedRingMeshes(
  targetGroup,
  textureSet,
  metalMat,
  disposables
) {
  targetGroup.clear();

  // Gentle front crown (36deg..144deg) extending cleanly past the finger silhouette (visibleHalfW=1.16)
  // so 100% of the left/right ring shoulders stay outside the finger occluder without side clipping.
  const { startA, endA, visibleHalfW, rz } = RING_WRAP_ARC;
  const rx = visibleHalfW / Math.cos(endA);
  const bandH = Math.min(
    1.95,
    Math.max(0.46, (2 * visibleHalfW) / Math.max(0.65, textureSet.front.aspect))
  );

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

  if (textureSet.back?.canvas) {
    const backH = Math.min(
      bandH,
      Math.max(0.32, (2 * visibleHalfW) / Math.max(0.65, textureSet.back.aspect))
    );
    const backTex = new THREE.CanvasTexture(textureSet.back.canvas);
    backTex.colorSpace = THREE.SRGBColorSpace;
    backTex.anisotropy = 4;
    backTex.needsUpdate = true;

    const backMat = new THREE.MeshBasicMaterial({
      map: backTex,
      transparent: true,
      alphaTest: 0.06,
      side: THREE.DoubleSide,
    });
    const backGeo = createCurvedRingWrapGeometry(
      rx * 0.91,
      rz * 0.88,
      backH,
      startA - 0.04,
      Math.PI * 2 + endA + 0.04,
      false,
      36
    );
    disposables.push(backTex, backMat, backGeo);

    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.renderOrder = 2;
    targetGroup.add(backMesh);
  } else {
    // Matching metallic palm-side shank tucked cleanly inside the front edges so it never pokes past the textured shoulders
    const pts = [];
    const steps = 28;
    const backStart = startA - 0.06;
    const backEnd = Math.PI * 2 + endA + 0.06;
    for (let i = 0; i <= steps; i++) {
      const a = backStart + (i / steps) * (backEnd - backStart);
      pts.push(new THREE.Vector3(rx * 0.86 * Math.cos(a), 0, rz * 0.82 * Math.sin(a)));
    }
    const backCurve = new THREE.CatmullRomCurve3(pts, false);
    const backTubeGeo = new THREE.TubeGeometry(backCurve, steps, 0.038, 12, false);
    disposables.push(backTubeGeo);
    const backTubeMesh = new THREE.Mesh(backTubeGeo, metalMat);
    backTubeMesh.renderOrder = 2;
    targetGroup.add(backTubeMesh);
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

      const productTex = await prepareRingProductTexture(piece, {
        ringView,
        rawImage: rawRingImage,
      });
      if (cancelled || !threeStateRef.current) return;

      const appearance = productTex?.canvas
        ? null
        : await analyzeRingProductAsset(piece);
      if (cancelled || !threeStateRef.current) return;

      ringDisposablesRef.current.forEach((d) => d?.dispose?.());
      ringDisposablesRef.current = [];
      st.productRingMat = null;

      if (productTex?.canvas) {
        let backTex = null;
        if (!rawRingImage && ringView === 'front' && piece?.images?.length > 1) {
          const lastUrl = piece.images[piece.images.length - 1]?.url;
          if (lastUrl && lastUrl !== activePieceImage) {
            const candidateBack = await prepareRingProductTexture(
              { ...piece, primaryImageUrl: lastUrl },
              { ringView: 'back', rawImage: true }
            );
            if (!cancelled && candidateBack?.canvas && candidateBack.aspect >= 1.8) {
              backTex = candidateBack;
            }
          }
        }
        if (cancelled || !threeStateRef.current) return;
        const textureSet = {
          front: productTex,
          back: backTex,
        };
        st.gemShadowMesh.visible = false;
        st.productRingMat = buildTexturedRingMeshes(
          st.ringGroup,
          textureSet,
          st.metalMat,
          ringDisposablesRef.current
        );
      } else {
        st.metalMat.color.set(appearance.metalHex);
        st.gemMat.color.set(appearance.gemHex);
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
