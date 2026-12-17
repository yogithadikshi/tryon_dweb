const MEDIAPIPE_BASE = `${process.env.PUBLIC_URL || ''}/mediapipe`;
const WASM_LOCAL_PATH = `${MEDIAPIPE_BASE}/wasm`;
const VISION_BUNDLE_URL = `${MEDIAPIPE_BASE}/vision_bundle.mjs`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const FINGER_OPTIONS = [
  { id: 'ring', label: 'Ring', mcp: 13, pip: 14, dip: 15, tip: 16, adjacent: 9, widthRatio: 0.50 },
  { id: 'index', label: 'Index', mcp: 5, pip: 6, dip: 7, tip: 8, adjacent: 9, widthRatio: 0.52 },
  { id: 'middle', label: 'Middle', mcp: 9, pip: 10, dip: 11, tip: 12, adjacent: 13, widthRatio: 0.54 },
  { id: 'pinky', label: 'Pinky', mcp: 17, pip: 18, dip: 19, tip: 20, adjacent: 13, widthRatio: 0.43 },
  { id: 'thumb', label: 'Thumb', mcp: 2, pip: 3, dip: 4, tip: 4, adjacent: 5, widthRatio: 0.34 },
];

let visionModulePromise = null;
let filesetPromise = null;
let faceLandmarkerPromise = null;
let handLandmarkerPromise = null;
let currentFaceMode = null;
let currentHandMode = null;
let sampleCanvas = null;
let sampleCtx = null;

async function getVisionModule() {
  if (!visionModulePromise) {
    visionModulePromise = import(/* webpackIgnore: true */ VISION_BUNDLE_URL);
  }
  return visionModulePromise;
}

async function getFilesetResolver() {
  if (!filesetPromise) {
    const { FilesetResolver } = await getVisionModule();
    filesetPromise = FilesetResolver.forVisionTasks(WASM_LOCAL_PATH);
  }
  return filesetPromise;
}

export async function getFaceLandmarker(runningMode = 'VIDEO') {
  if (!faceLandmarkerPromise) {
    const { FaceLandmarker } = await getVisionModule();
    const vision = await getFilesetResolver();
    currentFaceMode = runningMode;
    faceLandmarkerPromise = FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numFaces: 1,
      minFaceDetectionConfidence: 0.45,
      minFacePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    }).catch(() =>
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_MODEL_URL,
        },
        runningMode,
        numFaces: 1,
      })
    );
  }

  const instance = await faceLandmarkerPromise;
  if (currentFaceMode !== runningMode) {
    await instance.setOptions({ runningMode });
    currentFaceMode = runningMode;
  }
  return instance;
}

export async function getHandLandmarker(runningMode = 'VIDEO') {
  if (!handLandmarkerPromise) {
    const { HandLandmarker } = await getVisionModule();
    const vision = await getFilesetResolver();
    currentHandMode = runningMode;
    handLandmarkerPromise = HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numHands: 1,
      minHandDetectionConfidence: 0.45,
      minHandPresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    }).catch(() =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
        },
        runningMode,
        numHands: 1,
      })
    );
  }

  const instance = await handLandmarkerPromise;
  if (currentHandMode !== runningMode) {
    await instance.setOptions({ runningMode });
    currentHandMode = runningMode;
  }
  return instance;
}

export function isHandZone(zone) {
  return zone === 'ring' || zone === 'bracelet';
}

export function isFaceZone(zone) {
  return (
    zone === 'necklace' ||
    zone === 'earrings' ||
    zone === 'nosepin' ||
    zone === 'maang-tikka'
  );
}

/**
 * Maps MediaPipe normalized coordinates (0..1) through CSS object-cover framing
 * into container pixel and percentage coordinates.
 */
function mapPointToBox(pt, mediaW, mediaH, boxW, boxH, mirrored) {
  const normX = mirrored ? 1 - pt.x : pt.x;
  const normY = pt.y;

  if (!mediaW || !mediaH || !boxW || !boxH) {
    return {
      px: normX * 100,
      py: normY * 100,
      x: normX * 100,
      y: normY * 100,
      scaleFactor: 100,
    };
  }

  const scale = Math.max(boxW / mediaW, boxH / mediaH);
  const renderedW = mediaW * scale;
  const renderedH = mediaH * scale;
  const offsetX = (boxW - renderedW) / 2;
  const offsetY = (boxH - renderedH) / 2;

  const px = normX * renderedW + offsetX;
  const py = normY * renderedH + offsetY;

  return {
    px,
    py,
    x: (px / boxW) * 100,
    y: (py / boxH) * 100,
    scaleFactor: renderedW,
  };
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalize3(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Samples a perpendicular line across the target finger on the live camera or photo
 * frame to refine finger pixel width (independent of skin tone) and estimate scene lighting.
 */
export function sampleFingerWidthAndLight(
  mediaEl,
  centerNormX,
  centerNormY,
  perpNormX,
  perpNormY,
  estWidthNorm,
  mirrored = false
) {
  if (!mediaEl || typeof document === 'undefined') return null;

  const srcW = mediaEl.videoWidth || mediaEl.naturalWidth || 0;
  const srcH = mediaEl.videoHeight || mediaEl.naturalHeight || 0;
  if (!srcW || !srcH) return null;

  try {
    if (!sampleCanvas) {
      sampleCanvas = document.createElement('canvas');
      sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!sampleCtx) return null;

    const targetW = Math.min(320, srcW);
    const targetH = Math.max(1, Math.round((srcH * targetW) / srcW));
    if (sampleCanvas.width !== targetW || sampleCanvas.height !== targetH) {
      sampleCanvas.width = targetW;
      sampleCanvas.height = targetH;
    }

    sampleCtx.drawImage(mediaEl, 0, 0, targetW, targetH);
    const imgData = sampleCtx.getImageData(0, 0, targetW, targetH).data;

    // Convert mirrored screen normalized X back to raw media X if needed
    const rawCenterX = mirrored ? 1 - centerNormX : centerNormX;
    const rawPerpX = mirrored ? -perpNormX : perpNormX;

    const readPixel = (nx, ny) => {
      const ix = clamp(Math.round(nx * (targetW - 1)), 0, targetW - 1);
      const iy = clamp(Math.round(ny * (targetH - 1)), 0, targetH - 1);
      const idx = (iy * targetW + ix) * 4;
      return { r: imgData[idx], g: imgData[idx + 1], b: imgData[idx + 2] };
    };

    const centerPx = readPixel(rawCenterX, centerNormY);
    const steps = 14;
    const maxSpan = clamp(estWidthNorm * 1.45, 0.015, 0.18);

    const findEdgeStep = (dir) => {
      for (let s = 2; s <= steps; s++) {
        const t = (s / steps) * (maxSpan * 0.5);
        const sx = rawCenterX + rawPerpX * dir * t;
        const sy = centerNormY + perpNormY * dir * t * (srcW / srcH);
        const p = readPixel(sx, sy);
        const colorDiff = Math.hypot(
          p.r - centerPx.r,
          p.g - centerPx.g,
          p.b - centerPx.b
        );
        if (colorDiff > 42) {
          return t;
        }
      }
      return estWidthNorm * 0.5;
    };

    const leftHalf = findEdgeStep(-1);
    const rightHalf = findEdgeStep(1);
    const measuredWidthNorm = clamp(
      leftHalf + rightHalf,
      estWidthNorm * 0.72,
      estWidthNorm * 1.32
    );

    // Sample warm ambient lighting from centerline + immediate skin neighborhood
    const luma = (0.299 * centerPx.r + 0.587 * centerPx.g + 0.114 * centerPx.b) / 255;
    return {
      widthNorm: measuredWidthNorm,
      ambient: {
        r: centerPx.r / 255,
        g: centerPx.g / 255,
        b: centerPx.b / 255,
        luminance: clamp(luma, 0.25, 1.0),
      },
    };
  } catch {
    return null;
  }
}

export function computeFaceAnchors(
  landmarks,
  zone,
  { mediaW, mediaH, boxW, boxH, mirrored = false, category = '' } = {}
) {
  if (!landmarks || landmarks.length < 455) return null;

  const toBox = (idx) =>
    mapPointToBox(landmarks[idx], mediaW, mediaH, boxW, boxH, mirrored);

  const leftEye = toBox(33);
  const rightEye = toBox(263);
  const forehead = toBox(10);
  const chin = toBox(152);
  const leftCheek = toBox(234);
  const rightCheek = toBox(454);
  const leftJaw = toBox(177);
  const rightJaw = toBox(401);
  const noseWing = toBox(279);

  const faceWidth = Math.max(8, dist(leftCheek, rightCheek));
  const faceHeight = Math.max(10, dist(forehead, chin));
  const dx = rightEye.x - leftEye.x;
  const dy = rightEye.y - leftEye.y;
  let roll = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (roll > 90) roll -= 180;
  if (roll < -90) roll += 180;

  const axisLen = Math.max(1, dist(forehead, chin));
  const ux = (chin.x - forehead.x) / axisLen;
  const uy = (chin.y - forehead.y) / axisLen;

  if (zone === 'earrings') {
    const earScale = clamp(faceWidth / 34, 0.38, 1.35);
    const faceCenterX = (leftCheek.x + rightCheek.x) / 2;
    const leftOutward = leftJaw.x < faceCenterX ? -1 : 1;
    const rightOutward = rightJaw.x < faceCenterX ? -1 : 1;
    const leftAnchor = {
      key: 'ear-left',
      x: clamp(leftJaw.x + leftOutward * faceWidth * 0.08, 4, 96),
      y: clamp(leftJaw.y + faceHeight * 0.03, 6, 94),
      scale: earScale,
      rotation: roll * 0.5,
    };
    const rightAnchor = {
      key: 'ear-right',
      x: clamp(rightJaw.x + rightOutward * faceWidth * 0.08, 4, 96),
      y: clamp(rightJaw.y + faceHeight * 0.03, 6, 94),
      scale: earScale,
      rotation: roll * 0.5,
    };
    return {
      trackedLabel: 'Face & Ear Landmarks Active',
      anchors: [leftAnchor, rightAnchor],
    };
  }

  if (zone === 'nosepin') {
    return {
      trackedLabel: 'Nose Landmark Active',
      anchors: [
        {
          key: 'nosepin',
          x: clamp(noseWing.x, 6, 94),
          y: clamp(noseWing.y, 6, 94),
          scale: clamp(faceWidth / 52, 0.25, 0.95),
          rotation: roll * 0.6,
        },
      ],
    };
  }

  if (zone === 'maang-tikka') {
    return {
      trackedLabel: 'Forehead Landmark Active',
      anchors: [
        {
          key: 'maang-tikka',
          x: clamp(forehead.x - ux * faceHeight * 0.08, 6, 94),
          y: clamp(forehead.y - uy * faceHeight * 0.08, 4, 92),
          scale: clamp(faceWidth / 28, 0.45, 1.45),
          rotation: roll,
        },
      ],
    };
  }

  const isLong =
    category.toLowerCase().includes('haram') ||
    category.toLowerCase().includes('dollar');
  const neckDrop = isLong ? 0.58 : 0.46;
  return {
    trackedLabel: 'Neckline Landmark Active',
    anchors: [
      {
        key: 'necklace',
        x: clamp(chin.x + ux * faceHeight * neckDrop, 6, 94),
        y: clamp(chin.y + uy * faceHeight * neckDrop, 8, 94),
        scale: clamp(faceWidth / 20, 0.55, 1.85),
        rotation: roll * 0.85,
      },
    ],
  };
}

/**
 * Computes full 3D pose, finger width, dorsal palm normal, and ambient skin light
 * for realistic 3D ring wrapping & finger occlusion across all 5 fingers and both hands.
 */
export function computeRing3DPose(
  landmarks,
  {
    fingerId = 'ring',
    handedness = null,
    mediaEl = null,
    mediaW = 1280,
    mediaH = 720,
    boxW = 1280,
    boxH = 720,
    mirrored = false,
  } = {}
) {
  if (!landmarks || landmarks.length < 21) return null;

  const finger =
    FINGER_OPTIONS.find((f) => f.id === fingerId) || FINGER_OPTIONS[0];

  const to3D = (idx) => {
    const pt = landmarks[idx];
    const mapped = mapPointToBox(pt, mediaW, mediaH, boxW, boxH, mirrored);
    return {
      px: mapped.px,
      py: mapped.py,
      xPct: mapped.x,
      yPct: mapped.y,
      // Three.js right-handed space centered in container (+X right, +Y up, +Z toward camera)
      tx: mapped.px - boxW / 2,
      ty: -(mapped.py - boxH / 2),
      tz: -(pt.z || 0) * mapped.scaleFactor,
      scaleFactor: mapped.scaleFactor,
    };
  };

  const wrist = to3D(0);
  const indexMcp = to3D(5);
  const pinkyMcp = to3D(17);
  const mcp = to3D(finger.mcp);
  const pip = to3D(finger.pip);
  const adjMcp = to3D(finger.adjacent);

  // Proximal phalanx ring anchor (~44% from MCP toward PIP)
  const tPos = fingerId === 'thumb' ? 0.48 : 0.44;
  const centerPx = mcp.px * (1 - tPos) + pip.px * tPos;
  const centerPy = mcp.py * (1 - tPos) + pip.py * tPos;
  const centerTx = mcp.tx * (1 - tPos) + pip.tx * tPos;
  const centerTy = mcp.ty * (1 - tPos) + pip.ty * tPos;
  const centerTz = mcp.tz * (1 - tPos) + pip.tz * tPos;

  const axis3D = normalize3({
    x: pip.tx - mcp.tx,
    y: pip.ty - mcp.ty,
    z: pip.tz - mcp.tz,
  });

  const fingerLengthPx = Math.max(
    18,
    Math.hypot(pip.px - mcp.px, pip.py - mcp.py)
  );
  const adjDistPx = Math.max(
    12,
    Math.hypot(adjMcp.px - mcp.px, adjMcp.py - mcp.py)
  );
  let fingerWidthPx = clamp(adjDistPx * finger.widthRatio, 12, boxW * 0.24);

  // Optional pixel-edge cross-section refinement + camera lighting match
  let ambient = { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
  if (mediaEl) {
    const dir2DLen = Math.hypot(pip.px - mcp.px, pip.py - mcp.py) || 1;
    const perpNormX = -(pip.py - mcp.py) / dir2DLen;
    const perpNormY = (pip.px - mcp.px) / dir2DLen;
    const estWidthNorm = fingerWidthPx / Math.max(1, mcp.scaleFactor);
    const sampled = sampleFingerWidthAndLight(
      mediaEl,
      centerPx / Math.max(1, boxW),
      centerPy / Math.max(1, boxH),
      perpNormX,
      perpNormY,
      estWidthNorm,
      mirrored
    );
    if (sampled) {
      fingerWidthPx = clamp(
        sampled.widthNorm * mcp.scaleFactor,
        12,
        boxW * 0.26
      );
      ambient = sampled.ambient;
    }
  }

  // Compute palm/dorsal normal vector in 3D space
  const vIndex = {
    x: indexMcp.tx - wrist.tx,
    y: indexMcp.ty - wrist.ty,
    z: indexMcp.tz - wrist.tz,
  };
  const vPinky = {
    x: pinkyMcp.tx - wrist.tx,
    y: pinkyMcp.ty - wrist.ty,
    z: pinkyMcp.tz - wrist.tz,
  };
  let dorsalNormal = normalize3(cross3(vIndex, vPinky));

  if (handedness) {
    const baseSign = handedness === 'Right' ? -1 : 1;
    const mirrorSign = mirrored ? -1 : 1;
    const sign = baseSign * mirrorSign;
    dorsalNormal = {
      x: dorsalNormal.x * sign,
      y: dorsalNormal.y * sign,
      z: dorsalNormal.z * sign,
    };
  } else if (dorsalNormal.z < 0) {
    dorsalNormal = {
      x: -dorsalNormal.x,
      y: -dorsalNormal.y,
      z: -dorsalNormal.z,
    };
  }

  // Make dorsalNormal orthogonal to axis3D so cylinder orientation is pure
  const dot =
    dorsalNormal.x * axis3D.x +
    dorsalNormal.y * axis3D.y +
    dorsalNormal.z * axis3D.z;
  const orthoDorsal = normalize3({
    x: dorsalNormal.x - dot * axis3D.x,
    y: dorsalNormal.y - dot * axis3D.y,
    z: dorsalNormal.z - dot * axis3D.z,
  });

  const angleDeg =
    (Math.atan2(pip.py - mcp.py, pip.px - mcp.px) * 180) / Math.PI + 90;

  return {
    fingerId: finger.id,
    fingerLabel: finger.label,
    trackedLabel: `${finger.label} Finger 3D Fit Active`,
    xPct: clamp((centerPx / Math.max(1, boxW)) * 100, 4, 96),
    yPct: clamp((centerPy / Math.max(1, boxH)) * 100, 4, 96),
    centerTx,
    centerTy,
    centerTz,
    fingerRadiusPx: fingerWidthPx * 0.5,
    fingerLengthPx,
    axis3D,
    dorsalNormal: orthoDorsal,
    angleDeg,
    handedness: handedness || 'Auto',
    ambient,
  };
}

export function smoothRingPose(prev, next, alpha = 0.34) {
  if (!prev || prev.fingerId !== next.fingerId) return next;
  const lerp = (a, b) => a + (b - a) * alpha;
  return {
    ...next,
    xPct: lerp(prev.xPct, next.xPct),
    yPct: lerp(prev.yPct, next.yPct),
    centerTx: lerp(prev.centerTx, next.centerTx),
    centerTy: lerp(prev.centerTy, next.centerTy),
    centerTz: lerp(prev.centerTz, next.centerTz),
    fingerRadiusPx: lerp(prev.fingerRadiusPx, next.fingerRadiusPx),
    fingerLengthPx: lerp(prev.fingerLengthPx, next.fingerLengthPx),
    axis3D: normalize3({
      x: lerp(prev.axis3D.x, next.axis3D.x),
      y: lerp(prev.axis3D.y, next.axis3D.y),
      z: lerp(prev.axis3D.z, next.axis3D.z),
    }),
    dorsalNormal: normalize3({
      x: lerp(prev.dorsalNormal.x, next.dorsalNormal.x),
      y: lerp(prev.dorsalNormal.y, next.dorsalNormal.y),
      z: lerp(prev.dorsalNormal.z, next.dorsalNormal.z),
    }),
    ambient: {
      r: lerp(prev.ambient.r, next.ambient.r),
      g: lerp(prev.ambient.g, next.ambient.g),
      b: lerp(prev.ambient.b, next.ambient.b),
      luminance: lerp(prev.ambient.luminance, next.ambient.luminance),
    },
  };
}

export function computeHandAnchors(
  landmarks,
  zone,
  { mediaW, mediaH, boxW, boxH, mirrored = false } = {}
) {
  if (!landmarks || landmarks.length < 21) return null;

  const toBox = (idx) =>
    mapPointToBox(landmarks[idx], mediaW, mediaH, boxW, boxH, mirrored);

  const wrist = toBox(0);
  const indexMcp = toBox(5);
  const middleMcp = toBox(9);
  const ringMcp = toBox(13);
  const ringPip = toBox(14);
  const pinkyMcp = toBox(17);

  if (zone === 'ring') {
    const knuckleSpan = Math.max(2.5, dist(middleMcp, ringMcp));
    const fx = ringPip.x - ringMcp.x;
    const fy = ringPip.y - ringMcp.y;
    const angle = (Math.atan2(fy, fx) * 180) / Math.PI + 90;
    return {
      trackedLabel: 'Ring Finger Landmark Active',
      anchors: [
        {
          key: 'ring',
          x: clamp(ringMcp.x * 0.56 + ringPip.x * 0.44, 6, 94),
          y: clamp(ringMcp.y * 0.56 + ringPip.y * 0.44, 6, 94),
          scale: clamp(knuckleSpan / 4.2, 0.35, 1.35),
          rotation: angle,
        },
      ],
    };
  }

  // Bracelet / Bangles
  const palmSpan = Math.max(5, dist(indexMcp, pinkyMcp));
  const wx = middleMcp.x - wrist.x;
  const wy = middleMcp.y - wrist.y;
  const angle = (Math.atan2(wy, wx) * 180) / Math.PI + 90;
  return {
    trackedLabel: 'Wrist Landmark Active',
    anchors: [
      {
        key: 'bracelet',
        x: clamp(wrist.x - wx * 0.14, 6, 94),
        y: clamp(wrist.y - wy * 0.14, 6, 94),
        scale: clamp(palmSpan / 10, 0.45, 1.65),
        rotation: angle,
      },
    ],
  };
}

export function smoothAnchors(prevAnchors, nextAnchors, alpha = 0.38) {
  if (!prevAnchors || prevAnchors.length !== nextAnchors.length) {
    return nextAnchors;
  }
  return nextAnchors.map((next, idx) => {
    const prev = prevAnchors[idx];
    if (!prev || prev.key !== next.key) return next;
    return {
      ...next,
      x: prev.x + (next.x - prev.x) * alpha,
      y: prev.y + (next.y - prev.y) * alpha,
      scale: prev.scale + (next.scale - prev.scale) * alpha,
      rotation: prev.rotation + (next.rotation - prev.rotation) * alpha,
    };
  });
}
