import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { analyzeRingProductAsset } from '../services/ringAssetAnalyzer';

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

  // Upper hemisphere subtle ambient gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 145);
  skyGrad.addColorStop(0.0, '#1f232c');
  skyGrad.addColorStop(0.55, '#12151b');
  skyGrad.addColorStop(1.0, '#0a0b0e');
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

  // Key overhead softbox + warm/cool edge strip highlights
  drawSoftbox(210, 18, 92, 34, '#ffffff', 6);
  drawSoftbox(340, 38, 48, 76, '#fff2db', 5);
  drawSoftbox(95, 42, 42, 74, '#e3eeff', 5);
  drawSoftbox(150, 74, 20, 58, '#ffffff', 3);
  drawSoftbox(282, 84, 16, 48, '#fff8ea', 2);
  drawSoftbox(428, 62, 26, 60, '#dce8ff', 4);
  drawSoftbox(24, 65, 24, 54, '#fff0d6', 4);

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
  const prongGeo = new THREE.CylinderGeometry(0.011, 0.022, 0.075, 10);
  disposables.push(prongGeo);
  [
    [spreadX, spreadY, -0.18, 0.18],
    [-spreadX, spreadY, -0.18, -0.18],
    [spreadX, -spreadY, 0.18, 0.18],
    [-spreadX, -spreadY, 0.18, -0.18],
  ].forEach(([px, py, rx, ry]) => {
    const prong = new THREE.Mesh(prongGeo, metalMat);
    prong.position.set(px, py, zBase + 0.032);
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

  // Subtle internal pavilion sparkle core to convey refractive fire without cartoon glow
  const inner = new THREE.Mesh(gemGeo, coreMat);
  inner.scale.setScalar(0.68);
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
    const bandGeo = createContouredBandGeometry(1.032, 0.878, 0.072);
    disposables.push(bandGeo);
    const bandMesh = new THREE.Mesh(bandGeo, metalMat);
    bandMesh.renderOrder = 2;
    targetGroup.add(bandMesh);
    return;
  }

  if (style === 'infinity-pave') {
    // Intertwined figure-8 infinity ribbons across top arch, merging smoothly on bottom shank
    const curveA = createContouredBandGeometry(
      1.028,
      0.872,
      0.036,
      (a) => {
        const dorsalWeight = Math.max(0, Math.sin(a));
        return 0.088 * Math.sin((a - Math.PI / 2) * 2.0) * (0.25 + 0.75 * dorsalWeight);
      }
    );
    const curveB = createContouredBandGeometry(
      1.028,
      0.872,
      0.036,
      (a) => {
        const dorsalWeight = Math.max(0, Math.sin(a));
        return -0.088 * Math.sin((a - Math.PI / 2) * 2.0) * (0.25 + 0.75 * dorsalWeight);
      }
    );
    disposables.push(curveA, curveB);

    const railA = new THREE.Mesh(curveA, metalMat);
    const railB = new THREE.Mesh(curveB, metalMat);
    railA.renderOrder = 2;
    railB.renderOrder = 2;
    targetGroup.add(railA, railB);

    // Micro-pavé diamond array along both visible dorsal infinity arcs
    const paveAngles = [-0.52, -0.34, -0.17, 0, 0.17, 0.34, 0.52];
    paveAngles.forEach((offset, idx) => {
      const a = Math.PI / 2 + offset;
      const x = 1.036 * Math.cos(a);
      const z = 0.888 * Math.sin(a);
      const yA = 0.088 * Math.sin(offset * 2.0);
      const yB = -yA;

      const s1 = createFacetedStoneMesh(
        gemGeo,
        gemMat,
        coreMat,
        [x, yA, z + 0.016],
        [0.044, 0.044, 0.036],
        [0, -offset, 0]
      );
      targetGroup.add(s1);

      if (idx !== 3) {
        const s2 = createFacetedStoneMesh(
          gemGeo,
          gemMat,
          coreMat,
          [x, yB, z + 0.016],
          [0.044, 0.044, 0.036],
          [0, -offset, 0]
        );
        targetGroup.add(s2);
      }
    });
    return;
  }

  if (style === 'oval-solitaire-split') {
    // Graceful split shoulders flaring open on dorsal arch and reuniting at sides
    const upperRailGeo = createContouredBandGeometry(
      1.028,
      0.874,
      0.042,
      (a) => {
        const dorsal = Math.max(0, Math.sin(a));
        return 0.095 * Math.pow(dorsal, 1.35);
      }
    );
    const lowerRailGeo = createContouredBandGeometry(
      1.028,
      0.874,
      0.042,
      (a) => {
        const dorsal = Math.max(0, Math.sin(a));
        return -0.095 * Math.pow(dorsal, 1.35);
      }
    );
    disposables.push(upperRailGeo, lowerRailGeo);

    const upperRail = new THREE.Mesh(upperRailGeo, metalMat);
    const lowerRail = new THREE.Mesh(lowerRailGeo, metalMat);
    upperRail.renderOrder = 2;
    lowerRail.renderOrder = 2;
    targetGroup.add(upperRail, lowerRail);

    // Oval cathedral basket collar + claws + oval center diamond + flanking side stones
    const bezelGeo = new THREE.CylinderGeometry(0.165, 0.125, 0.085, 28);
    disposables.push(bezelGeo);
    const bezelMesh = new THREE.Mesh(bezelGeo, metalMat);
    bezelMesh.rotation.x = Math.PI / 2;
    bezelMesh.position.set(0, 0, 0.875);
    bezelMesh.scale.set(0.95, 1.0, crownAspect > 1.1 ? 1.28 : 1.18);
    bezelMesh.renderOrder = 3;
    targetGroup.add(bezelMesh);

    addFineClawProngs(targetGroup, metalMat, 0.125, 0.165, 0.895, disposables);

    const centerStone = createFacetedStoneMesh(
      gemGeo,
      gemMat,
      coreMat,
      [0, 0, 0.918],
      [0.165, 0.228, 0.125]
    );
    targetGroup.add(centerStone);

    // Two flanking round brilliant side stones nestled in the shoulder split
    [-0.23, 0.23].forEach((sx) => {
      const tilt = sx > 0 ? 0.22 : -0.22;
      const sideCollar = new THREE.Mesh(bezelGeo, metalMat);
      sideCollar.scale.set(0.45, 0.45, 0.45);
      sideCollar.rotation.set(Math.PI / 2, 0, -tilt);
      sideCollar.position.set(sx, 0, 0.855);
      sideCollar.renderOrder = 3;
      targetGroup.add(sideCollar);

      const sideStone = createFacetedStoneMesh(
        gemGeo,
        gemMat,
        coreMat,
        [sx, 0, 0.875],
        [0.075, 0.075, 0.06],
        [0, tilt, 0]
      );
      targetGroup.add(sideStone);
    });
    return;
  }

  if (style === 'signet') {
    const bandGeo = createContouredBandGeometry(1.032, 0.878, 0.068);
    const bezelGeo = new THREE.CylinderGeometry(0.24, 0.20, 0.075, 28);
    disposables.push(bandGeo, bezelGeo);

    const bandMesh = new THREE.Mesh(bandGeo, metalMat);
    bandMesh.renderOrder = 2;
    targetGroup.add(bandMesh);

    const signetTable = new THREE.Mesh(bezelGeo, metalMat);
    signetTable.rotation.x = Math.PI / 2;
    signetTable.position.set(0, 0, 0.875);
    signetTable.scale.set(0.95, 1.0, 1.25);
    signetTable.renderOrder = 3;
    targetGroup.add(signetTable);

    const insetStone = createFacetedStoneMesh(
      gemGeo,
      gemMat,
      coreMat,
      [0, 0, 0.908],
      [0.105, 0.105, 0.055]
    );
    targetGroup.add(insetStone);
    return;
  }

  // Default: Delicate classic solitaire (matches natural reference proportions)
  const shankGeo = createContouredBandGeometry(1.028, 0.872, 0.052);
  const colletGeo = new THREE.CylinderGeometry(0.155, 0.118, 0.078, 28);
  disposables.push(shankGeo, colletGeo);

  const shankMesh = new THREE.Mesh(shankGeo, metalMat);
  shankMesh.renderOrder = 2;
  targetGroup.add(shankMesh);

  const colletMesh = new THREE.Mesh(colletGeo, metalMat);
  colletMesh.rotation.x = Math.PI / 2;
  colletMesh.position.set(0, 0, 0.872);
  colletMesh.renderOrder = 3;
  targetGroup.add(colletMesh);

  addFineClawProngs(targetGroup, metalMat, 0.125, 0.125, 0.892, disposables);

  const solitaireStone = createFacetedStoneMesh(
    gemGeo,
    gemMat,
    coreMat,
    [0, 0, 0.912],
    [0.168, 0.168, 0.118]
  );
  targetGroup.add(solitaireStone);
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
  const ringDisposablesRef = useRef([]);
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

    const proximalGeo = new THREE.CylinderGeometry(0.955, 1.005, 2.8, 44, 1, false);
    const fingerOccluder = new THREE.Mesh(proximalGeo, occluderMat);
    fingerOccluder.renderOrder = 0;
    fingerOccluder.scale.set(0.985, 1.0, 0.82);
    fingerAnchor.add(fingerOccluder);

    // Distal phalanx occluder pivoted around PIP joint so bent fingers still occlude naturally
    const distalPivot = new THREE.Group();
    distalPivot.position.set(0, 1.8, 0);
    fingerAnchor.add(distalPivot);

    const distalGeo = new THREE.CylinderGeometry(0.84, 0.955, 2.2, 36, 1, false);
    const distalOccluder = new THREE.Mesh(distalGeo, occluderMat);
    distalOccluder.renderOrder = 0;
    distalOccluder.position.set(0, 1.0, 0);
    distalOccluder.scale.set(0.985, 1.0, 0.82);
    distalPivot.add(distalOccluder);

    // 2. Soft Skin Contact Shadow Band & Compact Gemstone Cast Shadow
    const bandShadowTex = createBandShadowTexture();
    const bandShadowMat = new THREE.MeshBasicMaterial({
      map: bandShadowTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      depthTest: true,
    });
    const bandShadowGeo = new THREE.CylinderGeometry(0.992, 0.992, 0.28, 44, 1, true);
    const bandShadowMesh = new THREE.Mesh(bandShadowGeo, bandShadowMat);
    bandShadowMesh.renderOrder = 1;
    bandShadowMesh.scale.set(0.992, 1.0, 0.826);
    fingerAnchor.add(bandShadowMesh);

    const gemShadowTex = createGemShadowTexture();
    const gemShadowMat = new THREE.MeshBasicMaterial({
      map: gemShadowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      depthTest: true,
    });
    const gemShadowGeo = new THREE.PlaneGeometry(0.56, 0.56);
    const gemShadowMesh = new THREE.Mesh(gemShadowGeo, gemShadowMat);
    gemShadowMesh.renderOrder = 1;
    gemShadowMesh.position.set(0, 0, 0.832);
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
      color: new THREE.Color('#F7FAFF'),
      metalness: 0.06,
      roughness: 0.015,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
      reflectivity: 1.0,
      ior: 2.417,
      flatShading: true,
      envMapIntensity: 3.4,
    });

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.24,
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

        // Apply user's fine size & rotation adjustments
        const clampedScale = Math.max(0.65, Math.min(1.6, sMult));
        st.ringGroup.scale.setScalar(clampedScale);
        st.ringGroup.rotation.y = THREE.MathUtils.degToRad(rotDeg);

        // Match scene lighting & tone exposure to camera skin/ambient luminance
        const amb = pose.ambient || { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
        st.hemiLight.color.setRGB(
          0.62 + amb.r * 0.38,
          0.62 + amb.g * 0.38,
          0.62 + amb.b * 0.38
        );
        st.hemiLight.intensity = 0.7 + amb.luminance * 0.62;
        st.keyLight.intensity = 1.2 + amb.luminance * 0.95;
        st.renderer.toneMappingExposure = 1.0 + amb.luminance * 0.36;
      } else {
        // Studio showcase preview before hand enters frame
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

  // Rebuild 3D ring design + materials from selected SQL Server ProductImages piece
  useEffect(() => {
    let cancelled = false;

    async function applyProductAppearance() {
      const st = threeStateRef.current;
      if (!st || !piece) return;

      const appearance = await analyzeRingProductAsset(piece);
      if (cancelled || !threeStateRef.current) return;

      st.metalMat.color.set(appearance.metalHex);
      st.gemMat.color.set(appearance.gemHex);
      st.gemShadowMesh.visible = appearance.style !== 'band';

      ringDisposablesRef.current.forEach((d) => d?.dispose?.());
      ringDisposablesRef.current = [];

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
