const MEDIAPIPE_BASE = `${process.env.PUBLIC_URL || ''}/mediapipe`;
const WASM_LOCAL_PATH = `${MEDIAPIPE_BASE}/wasm`;
const VISION_BUNDLE_URL = `${MEDIAPIPE_BASE}/vision_bundle.mjs`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export const FINGER_OPTIONS = [
  { id: 'ring', label: 'Ring', mcp: 13, pip: 14, dip: 15, tip: 16, adjacent: 9, lengthRatio: 0.42, adjRatio: 0.81 },
  { id: 'index', label: 'Index', mcp: 5, pip: 6, dip: 7, tip: 8, adjacent: 9, lengthRatio: 0.42, adjRatio: 0.83 },
  { id: 'middle', label: 'Middle', mcp: 9, pip: 10, dip: 11, tip: 12, adjacent: 13, lengthRatio: 0.43, adjRatio: 0.85 },
  { id: 'pinky', label: 'Pinky', mcp: 17, pip: 18, dip: 19, tip: 20, adjacent: 13, lengthRatio: 0.39, adjRatio: 0.71 },
  { id: 'thumb', label: 'Thumb', mcp: 2, pip: 3, dip: 4, tip: 4, adjacent: 5, lengthRatio: 0.54, adjRatio: 0.46 },
];

let visionModulePromise = null;
let filesetPromise = null;
let faceLandmarkerPromise = null;
let handLandmarkerPromise = null;
let poseLandmarkerPromise = null;
let currentFaceMode = null;
let currentHandMode = null;
let currentPoseMode = null;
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
      numFaces: 2,
      minFaceDetectionConfidence: 0.28,
      minFacePresenceConfidence: 0.28,
      minTrackingConfidence: 0.28,
    }).catch(() =>
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_MODEL_URL,
        },
        runningMode,
        numFaces: 2,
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

/**
 * Picks the largest foreground face when multiple faces appear in the frame
 * so someone sitting in the background never steals earring/necklace tracking.
 */
export function selectPrimaryFaceLandmarks(faceLandmarksList) {
  if (!Array.isArray(faceLandmarksList) || faceLandmarksList.length === 0) {
    return null;
  }
  if (faceLandmarksList.length === 1) {
    return faceLandmarksList[0];
  }
  let best = faceLandmarksList[0];
  let bestScore = -1;
  for (const lm of faceLandmarksList) {
    if (!lm || lm.length < 455) continue;
    const spanX = Math.abs((lm[454]?.x ?? 0) - (lm[234]?.x ?? 0));
    const spanY = Math.abs((lm[152]?.y ?? 0) - (lm[10]?.y ?? 0));
    const score = spanX + spanY;
    if (score > bestScore) {
      bestScore = score;
      best = lm;
    }
  }
  return best;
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

export async function getPoseLandmarker(runningMode = 'VIDEO') {
  if (!poseLandmarkerPromise) {
    const { PoseLandmarker } = await getVisionModule();
    const vision = await getFilesetResolver();
    currentPoseMode = runningMode;
    poseLandmarkerPromise = PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numPoses: 1,
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    }).catch(() =>
      PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: POSE_MODEL_URL,
        },
        runningMode,
        numPoses: 1,
      })
    );
  }

  const instance = await poseLandmarkerPromise;
  if (currentPoseMode !== runningMode) {
    await instance.setOptions({ runningMode });
    currentPoseMode = runningMode;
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
 * Samples a perpendicular cross-section across the target finger on the camera/photo
 * frame to refine finger width (detecting both background edges and dark inter-finger
 * creases across all skin tones) and estimate ambient lighting.
 */
export function sampleFingerWidthAndLight(
  mediaEl,
  centerPx,
  centerPy,
  perpPxX,
  perpPxY,
  estWidthPx,
  { mediaW, mediaH, boxW, boxH, mirrored = false } = {}
) {
  if (!mediaEl || typeof document === 'undefined') return null;

  const srcW = mediaW || mediaEl.videoWidth || mediaEl.naturalWidth || 0;
  const srcH = mediaH || mediaEl.videoHeight || mediaEl.naturalHeight || 0;
  if (!srcW || !srcH || !boxW || !boxH) return null;

  try {
    if (!sampleCanvas) {
      sampleCanvas = document.createElement('canvas');
      sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!sampleCtx) return null;

    const targetW = Math.min(360, srcW);
    const targetH = Math.max(1, Math.round((srcH * targetW) / srcW));
    if (sampleCanvas.width !== targetW || sampleCanvas.height !== targetH) {
      sampleCanvas.width = targetW;
      sampleCanvas.height = targetH;
    }

    sampleCtx.drawImage(mediaEl, 0, 0, targetW, targetH);
    const imgData = sampleCtx.getImageData(0, 0, targetW, targetH).data;

    // Inverse object-cover transform: container px -> sampleCanvas px
    const coverScale = Math.max(boxW / srcW, boxH / srcH);
    const renderedW = srcW * coverScale;
    const renderedH = srcH * coverScale;
    const offsetX = (boxW - renderedW) / 2;
    const offsetY = (boxH - renderedH) / 2;

    const toSamplePx = (cx, cy) => {
      const normX = (cx - offsetX) / renderedW;
      const normY = (cy - offsetY) / renderedH;
      const rawNormX = mirrored ? 1 - normX : normX;
      return {
        x: clamp(Math.round(rawNormX * (targetW - 1)), 0, targetW - 1),
        y: clamp(Math.round(normY * (targetH - 1)), 0, targetH - 1),
      };
    };

    const readAtBoxPx = (bx, by) => {
      const sp = toSamplePx(bx, by);
      const idx = (sp.y * targetW + sp.x) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      return {
        r,
        g,
        b,
        luma: 0.299 * r + 0.587 * g + 0.114 * b,
      };
    };

    const centerPxRgb = readAtBoxPx(centerPx, centerPy);
    const steps = 16;
    const maxHalfPx = clamp(estWidthPx * 0.78, 8, boxW * 0.16);

    const findHalfEdge = (dir) => {
      let prevLuma = centerPxRgb.luma;
      for (let s = 3; s <= steps; s++) {
        const distPx = (s / steps) * maxHalfPx;
        const sample = readAtBoxPx(
          centerPx + perpPxX * dir * distPx,
          centerPy + perpPxY * dir * distPx
        );
        const colorDiff = Math.hypot(
          sample.r - centerPxRgb.r,
          sample.g - centerPxRgb.g,
          sample.b - centerPxRgb.b
        );
        const lumaDrop = centerPxRgb.luma - sample.luma;
        // Detect external background edge or dark inter-finger crease while ignoring gentle skin shading
        if (
          colorDiff > 62 ||
          (lumaDrop > centerPxRgb.luma * 0.40 && sample.luma < prevLuma - 7)
        ) {
          return distPx;
        }
        prevLuma = sample.luma;
      }
      return estWidthPx * 0.5;
    };

    const leftHalf = findHalfEdge(-1);
    const rightHalf = findHalfEdge(1);
    // Only symmetrically tighten when the darker side edge still reflects a plausible finger half-width
    const symHalf = Math.min(leftHalf, rightHalf);
    const maxHalf = Math.max(leftHalf, rightHalf);
    const measuredWidthPx =
      maxHalf > symHalf * 1.45 && symHalf >= estWidthPx * 0.44
        ? symHalf * 2.05
        : leftHalf + rightHalf;

    const lumaNorm = centerPxRgb.luma / 255;
    // Clamp lateral boundary shift so asymmetric backgrounds never yank center off the wrist/finger
    const rawShift = (rightHalf - leftHalf) * 0.5;
    return {
      widthPx: clamp(measuredWidthPx, estWidthPx * 0.90, estWidthPx * 1.24),
      leftHalf,
      rightHalf,
      centerShiftPx: clamp(rawShift, -estWidthPx * 0.14, estWidthPx * 0.14),
      ambient: {
        r: centerPxRgb.r / 255,
        g: centerPxRgb.g / 255,
        b: centerPxRgb.b / 255,
        luminance: clamp(lumaNorm, 0.25, 1.0),
      },
    };
  } catch {
    return null;
  }
}

function isPoseLandmarkVisible(pt) {
  if (!pt) return false;
  const vis = pt.visibility ?? 1;
  const pres = pt.presence ?? 1;
  return (
    vis >= 0.22 &&
    pres >= 0.22 &&
    pt.x >= -0.18 &&
    pt.x <= 1.18 &&
    pt.y >= -0.05 &&
    pt.y <= 1.15
  );
}

/**
 * Computes necklace placement anchored to the user's body/shoulders (PoseLandmarker
 * landmarks 11 & 12) so head tilts, head turns, and chin lifts do not move or
 * rotate the necklace off the collarbone/chest.
 */
export function computeNecklaceBodyAnchor(
  poseLandmarks,
  {
    faceLandmarks: _faceLandmarks = null,
    mediaW,
    mediaH,
    boxW,
    boxH,
    mirrored = false,
    category = '',
  } = {}
) {
  if (!poseLandmarks || poseLandmarks.length < 13) return null;
  const p11 = poseLandmarks[11];
  const p12 = poseLandmarks[12];
  if (!isPoseLandmarkVisible(p11) || !isPoseLandmarkVisible(p12)) return null;

  const b11 = mapPointToBox(p11, mediaW, mediaH, boxW, boxH, mirrored);
  const b12 = mapPointToBox(p12, mediaW, mediaH, boxW, boxH, mirrored);
  const sLeft = b11.x <= b12.x ? b11 : b12;
  const sRight = b11.x <= b12.x ? b12 : b11;

  const shoulderWidth = Math.max(10, dist(sLeft, sRight));
  const shoulderMidX = (sLeft.x + sRight.x) * 0.5;
  const shoulderMidY = (sLeft.y + sRight.y) * 0.5;

  // Body roll & yaw follow shoulders/torso only, never head motion
  let bodyRoll = (Math.atan2(sRight.y - sLeft.y, sRight.x - sLeft.x) * 180) / Math.PI;
  if (bodyRoll > 90) bodyRoll -= 180;
  if (bodyRoll < -90) bodyRoll += 180;
  bodyRoll = clamp(bodyRoll, -38, 38);

  const torsoDz = (p12.z || 0) - (p11.z || 0);
  const bodyYaw = clamp((mirrored ? torsoDz : -torsoDz) * 70, -20, 20);

  // Unit vector perpendicular to shoulder line pointing down the chest
  const sdx = (sRight.x - sLeft.x) / shoulderWidth;
  const sdy = (sRight.y - sLeft.y) / shoulderWidth;
  const chestDownX = -sdy;
  const chestDownY = sdx;

  const catLower = category.toLowerCase();
  const isLong = catLower.includes('haram') || catLower.includes('dollar');
  const isChoker = catLower.includes('choker');
  // Focus strictly on the neck/collarbone line between shoulders (11/12);
  // never couple anchorY/rotation to head or chin landmarks so head motion does not shift the necklace.
  const chestDropRatio = isLong ? 0.13 : isChoker ? -0.05 : 0.01;

  const anchorX = shoulderMidX + chestDownX * shoulderWidth * chestDropRatio;
  const anchorY = shoulderMidY + chestDownY * shoulderWidth * chestDropRatio;

  return {
    trackedLabel: 'Body & Collarbone Active',
    anchors: [
      {
        key: 'necklace',
        x: clamp(anchorX, 6, 94),
        y: clamp(anchorY, 10, 94),
        scale: clamp(shoulderWidth / 46, 0.52, 1.72),
        neckWidthPct: clamp(shoulderWidth * 0.36, 10, 54),
        rotation: bodyRoll,
        rotateX: 18,
        rotateY: bodyYaw,
      },
    ],
  };
}

/**
 * Fallback wrist tracking from PoseLandmarker (elbows 13/14 and wrists 15/16)
 * when fingers are not extended for HandLandmarker.
 */
export function computePoseWristAnchor(
  poseLandmarks,
  { mediaW, mediaH, boxW, boxH, mirrored = false } = {}
) {
  if (!poseLandmarks || poseLandmarks.length < 17) return null;
  const pairs = [
    { elbow: poseLandmarks[13], wrist: poseLandmarks[15] },
    { elbow: poseLandmarks[14], wrist: poseLandmarks[16] },
  ];

  const visible = pairs
    .filter((p) => isPoseLandmarkVisible(p.wrist))
    .sort((a, b) => (b.wrist.visibility ?? 1) - (a.wrist.visibility ?? 1));

  if (visible.length === 0) return null;
  const chosen = visible[0];
  const wrist = mapPointToBox(chosen.wrist, mediaW, mediaH, boxW, boxH, mirrored);
  const elbow = isPoseLandmarkVisible(chosen.elbow)
    ? mapPointToBox(chosen.elbow, mediaW, mediaH, boxW, boxH, mirrored)
    : { x: wrist.x, y: wrist.y + 12 };

  const forearmLen = Math.max(6, dist(elbow, wrist));
  const angle =
    (Math.atan2(wrist.y - elbow.y, wrist.x - elbow.x) * 180) / Math.PI + 90;

  return {
    trackedLabel: 'Body Wrist Landmark Active',
    anchors: [
      {
        key: 'bracelet',
        x: clamp(wrist.x, 6, 94),
        y: clamp(wrist.y, 6, 94),
        scale: clamp(forearmLen / 18, 0.45, 1.55),
        rotation: angle,
      },
    ],
  };
}

export function computeFaceAnchors(
  landmarks,
  zone,
  {
    mediaW,
    mediaH,
    boxW,
    boxH,
    mirrored = false,
    category = '',
    poseLandmarks = null,
    noseSide = 'auto',
  } = {}
) {
  // For necklaces, prioritize body/shoulder landmarks so head motion never moves the necklace
  if (zone === 'necklace' && poseLandmarks) {
    const bodyNecklace = computeNecklaceBodyAnchor(poseLandmarks, {
      faceLandmarks: landmarks,
      mediaW,
      mediaH,
      boxW,
      boxH,
      mirrored,
      category,
    });
    if (bodyNecklace) return bodyNecklace;
  }

  if (!landmarks || landmarks.length < 455) return null;

  const toBox = (idx) =>
    mapPointToBox(landmarks[idx], mediaW, mediaH, boxW, boxH, mirrored);

  const leftEye = toBox(33);
  const rightEye = toBox(263);
  const forehead = toBox(10);
  const noseTip = landmarks[1] ? toBox(1) : toBox(279);
  const chin = toBox(152);
  const leftCheek = toBox(234);
  const rightCheek = toBox(454);
  const leftJaw = toBox(177);
  const rightJaw = toBox(401);
  const noseWing = toBox(279);

  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const faceWidth = Math.max(8, dist(leftCheek, rightCheek));
  const faceHeight = Math.max(10, dist(forehead, chin));
  const faceHeightPx = Math.max(
    20,
    Math.hypot(
      ((chin.x - forehead.x) / 100) * safeBoxW,
      ((chin.y - forehead.y) / 100) * safeBoxH
    )
  );
  const dx = rightEye.x - leftEye.x;
  const dy = rightEye.y - leftEye.y;
  let roll = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (roll > 90) roll -= 180;
  if (roll < -90) roll += 180;

  const axisLen = Math.max(1, dist(forehead, chin));
  const ux = (chin.x - forehead.x) / axisLen;
  const uy = (chin.y - forehead.y) / axisLen;

  // Estimate horizontal head yaw (-0.52 turned to one side, 0 centered, +0.52 other side) & pitch
  const faceSpanX = Math.max(4, Math.abs(rightCheek.x - leftCheek.x));
  const faceMinX = Math.min(leftCheek.x, rightCheek.x);
  const yawOffset = clamp((noseTip.x - faceMinX) / faceSpanX - 0.5, -0.52, 0.52);
  const eyeMidY = (leftEye.y + rightEye.y) * 0.5;
  const pitchOffset = clamp((noseTip.y - eyeMidY) / faceHeight - 0.32, -0.35, 0.35);
  const yawDeg = clamp(yawOffset * 52, -28, 28);
  const pitchDeg = clamp(pitchOffset * 28, -12, 12);

  const neutralWidthPct = Math.max(
    faceWidth,
    ((faceHeightPx * 0.62) / safeBoxW) * 100
  );

  if (zone === 'earrings') {
    const earScale = clamp(neutralWidthPct / 38, 0.36, 1.25);
    const faceCenterX = (leftCheek.x + rightCheek.x) / 2;
    const leftOutward = leftJaw.x < faceCenterX ? -1 : 1;
    const rightOutward = rightJaw.x < faceCenterX ? -1 : 1;

    // Hide far-side ear when head turns into 3/4 or side profile in 3D
    const leftEarHidden =
      (leftJaw.x < faceCenterX && yawOffset < -0.2) ||
      (leftJaw.x > faceCenterX && yawOffset > 0.2);
    const rightEarHidden =
      (rightJaw.x < faceCenterX && yawOffset < -0.2) ||
      (rightJaw.x > faceCenterX && yawOffset > 0.2);

    // Anchor horizontal X to the outer cheek/tragus edge (234/454) rather than inward jaw (177/401),
    // applying symmetric front earlobe offset plus 3D pinna projection on the facing ear when yawed.
    const yawEarBackPct = (outwardDir) => {
      const basePct = neutralWidthPct * 0.034;
      const absYaw = Math.abs(yawOffset);
      if (absYaw < 0.02) return basePct;
      const isFacingEar = outwardDir * yawOffset < 0;
      if (!isFacingEar) {
        return basePct * clamp(1 - absYaw / 0.2, 0, 1);
      }
      const pinnaProjectionPx = faceHeightPx * 0.11 * absYaw;
      return basePct + (pinnaProjectionPx / safeBoxW) * 100;
    };

    const leftFacing = leftOutward * yawOffset < 0;
    const rightFacing = rightOutward * yawOffset < 0;

    const leftAnchor = {
      key: 'ear-left',
      x: clamp(
        leftCheek.x * 0.85 +
          leftJaw.x * 0.15 +
          leftOutward * yawEarBackPct(leftOutward),
        2,
        98
      ),
      y: clamp(leftCheek.y * 0.50 + leftJaw.y * 0.50, 6, 94),
      scale: earScale * (leftFacing ? 1 + Math.abs(yawOffset) * 0.08 : 1),
      rotation: roll * 0.14,
      rotateX: clamp(pitchDeg * 0.35, -5, 5),
      rotateY: yawDeg,
      opacity: leftEarHidden ? 0 : 1,
    };
    const rightAnchor = {
      key: 'ear-right',
      x: clamp(
        rightCheek.x * 0.85 +
          rightJaw.x * 0.15 +
          rightOutward * yawEarBackPct(rightOutward),
        2,
        98
      ),
      y: clamp(rightCheek.y * 0.50 + rightJaw.y * 0.50, 6, 94),
      scale: earScale * (rightFacing ? 1 + Math.abs(yawOffset) * 0.08 : 1),
      rotation: roll * 0.14,
      rotateX: clamp(pitchDeg * 0.35, -5, 5),
      rotateY: yawDeg,
      opacity: rightEarHidden ? 0 : 1,
    };
    return {
      trackedLabel: 'Face & Ear Landmarks Active',
      anchors: [leftAnchor, rightAnchor],
    };
  }

  if (zone === 'nosepin') {
    const wingA = noseWing;
    const creaseA = landmarks[278] ? toBox(278) : null;
    const validCreaseA =
      creaseA &&
      creaseA.x !== wingA.x &&
      dist(creaseA, wingA) < faceWidth * 0.22
        ? creaseA
        : null;

    // Opposite nostril landmarks (49 = alar wing, 48 = alar crease), falling back to mirrored across noseTip
    const rawWingB = landmarks[49] ? toBox(49) : null;
    const hasRealWingB =
      rawWingB &&
      Math.abs(rawWingB.x - wingA.x) > faceWidth * 0.08 &&
      dist(rawWingB, noseTip) < faceWidth * 0.45;
    const wingB = hasRealWingB
      ? rawWingB
      : { x: noseTip.x * 2 - wingA.x, y: wingA.y };

    const rawCreaseB = landmarks[48] ? toBox(48) : null;
    const validCreaseB =
      hasRealWingB &&
      rawCreaseB &&
      rawCreaseB.x !== wingB.x &&
      dist(rawCreaseB, wingB) < faceWidth * 0.22
        ? rawCreaseB
        : validCreaseA
        ? { x: noseTip.x * 2 - validCreaseA.x, y: validCreaseA.y }
        : null;

    const aIsLeft = wingA.x < noseTip.x;
    const leftWing = aIsLeft ? wingA : wingB;
    const leftCrease = aIsLeft ? validCreaseA : validCreaseB;
    const rightWing = aIsLeft ? wingB : wingA;
    const rightCrease = aIsLeft ? validCreaseB : validCreaseA;

    const absYaw = Math.abs(yawOffset);
    const leftSpan = Math.abs(leftWing.x - noseTip.x);
    const rightSpan = Math.abs(rightWing.x - noseTip.x);

    // Measure canonical reference dome offset from the reference left-side (or larger camera-facing) wing
    const refSide =
      absYaw >= 0.14
        ? yawOffset < 0
          ? 'right'
          : 'left'
        : leftSpan >= rightSpan * 0.85
        ? 'left'
        : 'right';
    const refWing = refSide === 'left' ? leftWing : rightWing;
    const refCrease = refSide === 'left' ? leftCrease : rightCrease;

    const sideT = clamp((absYaw - 0.08) / 0.24, 0, 1);
    const sideBlend = sideT * sideT * (3 - 2 * sideT);
    const tipPull = 0.26 * (1 - sideBlend) + 0.16 * sideBlend;
    const remaining = 1 - tipPull;
    const wingWeight = refCrease ? remaining * 0.64 : remaining;
    const creaseWeight = refCrease ? remaining * 0.36 : 0;

    const refX = refCrease
      ? refWing.x * wingWeight + refCrease.x * creaseWeight + noseTip.x * tipPull
      : refWing.x * wingWeight + noseTip.x * tipPull;
    const upLift = faceHeight * (0.02 + sideBlend * 0.006);
    const refY =
      (refCrease ? refWing.y * 0.34 + refCrease.y * 0.66 : refWing.y) - upLift;

    // Decompose reference nostril point along rolled face axes so Right is an exact mirror of Left
    const rollRad = (roll * Math.PI) / 180;
    const ex = Math.cos(rollRad);
    const ey = Math.sin(rollRad);
    const nx = -ey;
    const ny = ex;
    const relX = refX - noseTip.x;
    const relY = refY - noseTip.y;
    const refLateralMag = Math.max(2.2, Math.abs(relX * ex + relY * ey));
    const refDownComp = relX * nx + relY * ny;

    // Choose target side; in 3/4 or side profile automatically use the visible camera-facing nostril dome
    let chosenSide = noseSide;
    if (chosenSide === 'auto') {
      if (absYaw >= 0.14) chosenSide = yawOffset < 0 ? 'right' : 'left';
      else chosenSide = aIsLeft ? 'left' : 'right';
    } else if (absYaw >= 0.14) {
      const chosenSpan = chosenSide === 'left' ? leftSpan : rightSpan;
      const oppSpan = chosenSide === 'left' ? rightSpan : leftSpan;
      if (chosenSpan < oppSpan * 0.65) {
        chosenSide = yawOffset < 0 ? 'right' : 'left';
      }
    }

    const signedLateral = chosenSide === 'left' ? -refLateralMag : refLateralMag;
    const anchorX = noseTip.x + ex * signedLateral + nx * refDownComp;
    const anchorY = noseTip.y + ey * signedLateral + ny * refDownComp;
    const resolvedSide = chosenSide;

    return {
      trackedLabel: 'Nose Landmark Active',
      anchors: [
        {
          key: 'nosepin',
          x: clamp(anchorX, 6, 94),
          y: clamp(anchorY, 6, 94),
          scale: clamp(neutralWidthPct / 50, 0.30, 0.88),
          noseSide: resolvedSide,
          rotation: roll * 0.55,
          rotateX: clamp(pitchDeg * 0.4, -8, 8),
          rotateY: clamp(yawDeg * 1.1, -34, 34),
          opacity: 1,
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
          x: clamp(forehead.x - ux * faceHeight * 0.21, 6, 94),
          y: clamp(forehead.y - uy * faceHeight * 0.21, 4, 92),
          scale: clamp(neutralWidthPct / 34, 0.4, 1.25),
          rotation: roll,
          rotateX: clamp(pitchDeg * 0.45, -10, 10),
          rotateY: clamp(yawDeg * 0.85, -26, 26),
          opacity: 1,
        },
      ],
    };
  }

  // Face-only fallback for necklace when shoulders are outside camera frame:
  // Anchor horizontally to neck-axis midpoint (cheek center) rather than swinging chin tip.
  const catLower = category.toLowerCase();
  const isLong = catLower.includes('haram') || catLower.includes('dollar');
  const isChoker = catLower.includes('choker');
  const neckDrop = isLong ? 0.48 : isChoker ? 0.28 : 0.36;
  const neckCenterX = (leftCheek.x + rightCheek.x) * 0.5;
  return {
    trackedLabel: 'Neckline Landmark Active',
    anchors: [
      {
        key: 'necklace',
        x: clamp(neckCenterX, 6, 94),
        y: clamp(chin.y + faceHeight * neckDrop, 8, 94),
        scale: clamp(neutralWidthPct / 21.5, 0.55, 1.72),
        neckWidthPct: clamp(neutralWidthPct * 0.78, 10, 54),
        rotation: 0,
        rotateX: 18,
        rotateY: clamp(yawDeg * 0.55, -18, 18),
      },
    ],
  };
}

/**
 * Computes full 3D pose, accurate finger diameter (blending phalanx length,
 * knuckle spacing, and pixel-level edge/crease detection), dorsal normal,
 * and next-phalanx axis for realistic 3D ring wrapping & dual-segment occlusion.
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
  const dip = to3D(finger.dip);
  const adjMcp = to3D(finger.adjacent);

  // Proximal phalanx ring seat (~46% from MCP toward PIP, cleanly above webbing & palmar crease)
  const tPos = fingerId === 'thumb' ? 0.50 : 0.46;
  const centerPx = mcp.px * (1 - tPos) + pip.px * tPos;
  const centerPy = mcp.py * (1 - tPos) + pip.py * tPos;
  const centerTx = mcp.tx * (1 - tPos) + pip.tx * tPos;
  const centerTy = mcp.ty * (1 - tPos) + pip.ty * tPos;

  const axis3D = normalize3({
    x: pip.tx - mcp.tx,
    y: pip.ty - mcp.ty,
    z: pip.tz - mcp.tz,
  });

  const nextAxis3D = normalize3({
    x: dip.tx - pip.tx,
    y: dip.ty - pip.ty,
    z: dip.tz - pip.tz,
  });

  const fingerLengthPx = Math.max(
    18,
    Math.hypot(pip.px - mcp.px, pip.py - mcp.py)
  );
  const phalanxLength3D = Math.max(
    18,
    Math.hypot(pip.tx - mcp.tx, pip.ty - mcp.ty, pip.tz - mcp.tz)
  );
  const adjDistPx = Math.max(
    12,
    Math.hypot(adjMcp.px - mcp.px, adjMcp.py - mcp.py)
  );

  // Anatomical width combines phalanx length (invariant to finger spread) & knuckle span
  const estFromLen = phalanxLength3D * finger.lengthRatio;
  const estFromAdj = adjDistPx * finger.adjRatio;
  let fingerWidthPx = clamp(
    Math.min(estFromAdj * 1.12, Math.max(estFromLen, estFromAdj * 0.94)),
    14,
    boxW * 0.25
  );

  // Real-time perpendicular skin-edge & inter-finger crease refinement + ambient light match
  let ambient = { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
  if (mediaEl) {
    const dir2DLen = Math.hypot(pip.px - mcp.px, pip.py - mcp.py) || 1;
    const perpPxX = -(pip.py - mcp.py) / dir2DLen;
    const perpPxY = (pip.px - mcp.px) / dir2DLen;
    const sampled = sampleFingerWidthAndLight(
      mediaEl,
      centerPx,
      centerPy,
      perpPxX,
      perpPxY,
      fingerWidthPx,
      { mediaW, mediaH, boxW, boxH, mirrored }
    );
    if (sampled) {
      fingerWidthPx = clamp(
        fingerWidthPx * 0.32 + sampled.widthPx * 0.68,
        12,
        boxW * 0.22
      );
      ambient = sampled.ambient;
    } else {
      fingerWidthPx = clamp(fingerWidthPx * 1.06, 14, boxW * 0.24);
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

  // Make dorsalNormal orthogonal to axis3D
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
    // Keep anchor at z=0 so PerspectiveCamera maps (centerTx, centerTy) directly to (centerPx, centerPy)
    centerTz: 0,
    fingerRadiusPx: fingerWidthPx * 0.5,
    fingerLengthPx,
    axis3D,
    nextAxis3D,
    dorsalNormal: orthoDorsal,
    angleDeg,
    handedness: handedness || 'Auto',
    ambient,
  };
}

export function smoothRingPose(prev, next) {
  if (!prev || prev.fingerId !== next.fingerId) return next;
  // Tighter real-time lock: only smooth micro-jitter when stationary, lock tightly on movement
  const movePx = Math.hypot(
    next.centerTx - prev.centerTx,
    next.centerTy - prev.centerTy
  );
  const alpha = movePx > 10 ? 0.90 : movePx > 2.5 ? 0.68 : 0.38;
  const rotAlpha = Math.min(0.92, alpha + 0.1);
  const lerp = (a, b, t = alpha) => a + (b - a) * t;
  return {
    ...next,
    xPct: lerp(prev.xPct, next.xPct),
    yPct: lerp(prev.yPct, next.yPct),
    centerTx: lerp(prev.centerTx, next.centerTx),
    centerTy: lerp(prev.centerTy, next.centerTy),
    centerTz: 0,
    fingerRadiusPx: lerp(prev.fingerRadiusPx, next.fingerRadiusPx, 0.42),
    fingerLengthPx: lerp(prev.fingerLengthPx, next.fingerLengthPx, 0.48),
    axis3D: normalize3({
      x: lerp(prev.axis3D.x, next.axis3D.x, rotAlpha),
      y: lerp(prev.axis3D.y, next.axis3D.y, rotAlpha),
      z: lerp(prev.axis3D.z, next.axis3D.z, rotAlpha),
    }),
    nextAxis3D: normalize3({
      x: lerp(prev.nextAxis3D.x, next.nextAxis3D.x, rotAlpha),
      y: lerp(prev.nextAxis3D.y, next.nextAxis3D.y, rotAlpha),
      z: lerp(prev.nextAxis3D.z, next.nextAxis3D.z, rotAlpha),
    }),
    dorsalNormal: normalize3({
      x: lerp(prev.dorsalNormal.x, next.dorsalNormal.x, rotAlpha),
      y: lerp(prev.dorsalNormal.y, next.dorsalNormal.y, rotAlpha),
      z: lerp(prev.dorsalNormal.z, next.dorsalNormal.z, rotAlpha),
    }),
    ambient: {
      r: lerp(prev.ambient.r, next.ambient.r, 0.35),
      g: lerp(prev.ambient.g, next.ambient.g, 0.35),
      b: lerp(prev.ambient.b, next.ambient.b, 0.35),
      luminance: lerp(prev.ambient.luminance, next.ambient.luminance, 0.35),
    },
  };
}

/**
 * Computes full 3D wrist pose, width (palm-span estimate refined with perpendicular
 * skin-edge detection), wrist axis, and dorsal normal so bracelets wrap around the
 * wrist in 3D and react identically to rings when turning the hand/wrist.
 */
export function computeBracelet3DPose(
  landmarks,
  {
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

  const to3D = (idx) => {
    const pt = landmarks[idx];
    const mapped = mapPointToBox(pt, mediaW, mediaH, boxW, boxH, mirrored);
    return {
      px: mapped.px,
      py: mapped.py,
      xPct: mapped.x,
      yPct: mapped.y,
      tx: mapped.px - boxW / 2,
      ty: -(mapped.py - boxH / 2),
      tz: -(pt.z || 0) * mapped.scaleFactor,
      scaleFactor: mapped.scaleFactor,
    };
  };

  const wrist = to3D(0);
  const indexMcp = to3D(5);
  const middleMcp = to3D(9);
  const pinkyMcp = to3D(17);

  const axisVec = {
    x: middleMcp.tx - wrist.tx,
    y: middleMcp.ty - wrist.ty,
    z: middleMcp.tz - wrist.tz,
  };
  const axis3D = normalize3(axisVec);

  const palmLen2D = Math.max(
    18,
    Math.hypot(middleMcp.px - wrist.px, middleMcp.py - wrist.py)
  );
  const dir2DX = (middleMcp.px - wrist.px) / palmLen2D;
  const dir2DY = (middleMcp.py - wrist.py) / palmLen2D;

  // Seat bracelet snugly on the wrist bone (just proximal to the wrist crease)
  const wristOffsetPx = palmLen2D * 0.22;
  let centerPx = wrist.px - dir2DX * wristOffsetPx;
  let centerPy = wrist.py - dir2DY * wristOffsetPx;

  // Use 3D palm span + rotation-invariant palm length so turning the wrist sideways
  // (90° side profile) never collapses wristWidthPx — the 3D oval narrows naturally in perspective.
  const palmSpan3D = Math.hypot(
    indexMcp.tx - pinkyMcp.tx,
    indexMcp.ty - pinkyMcp.ty,
    indexMcp.tz - pinkyMcp.tz
  );
  const palmLen3D = Math.max(
    18,
    Math.hypot(
      middleMcp.tx - wrist.tx,
      middleMcp.ty - wrist.ty,
      middleMcp.tz - wrist.tz
    )
  );
  const estFromSpan = palmSpan3D * 0.88;
  const estFromLen = palmLen3D * 0.62;
  let wristWidthPx = clamp(
    Math.max(estFromLen * 0.86, estFromSpan * 0.55 + estFromLen * 0.45),
    24,
    boxW * 0.34
  );

  // Check how front-facing vs side-facing the palm is so side-profile skin sampling
  // doesn't shrink the 3D bracelet's physical circumference.
  const palmSpan2D = Math.hypot(indexMcp.px - pinkyMcp.px, indexMcp.py - pinkyMcp.py);
  const facingFactor = clamp(palmSpan2D / Math.max(1, palmSpan3D), 0, 1);

  let ambient = { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
  if (mediaEl) {
    const perpPxX = -dir2DY;
    const perpPxY = dir2DX;
    const sampled = sampleFingerWidthAndLight(
      mediaEl,
      centerPx,
      centerPy,
      perpPxX,
      perpPxY,
      wristWidthPx * (0.68 + 0.32 * facingFactor),
      { mediaW, mediaH, boxW, boxH, mirrored }
    );
    if (sampled) {
      // Only blend sampled width strongly when hand faces front/back; trust 3D anatomy at side profile
      const sampleWeight = 0.25 + 0.45 * facingFactor;
      const adjustedSample =
        facingFactor > 0.45 ? sampled.widthPx : wristWidthPx;
      wristWidthPx = clamp(
        wristWidthPx * (1 - sampleWeight) + adjustedSample * sampleWeight,
        22,
        Math.min(boxW * 0.34, palmLen3D * 0.86)
      );
      // Recenter directly between detected left & right wrist skin boundaries
      if (sampled.centerShiftPx) {
        centerPx += perpPxX * sampled.centerShiftPx * 0.60;
        centerPy += perpPxY * sampled.centerShiftPx * 0.60;
      }
      ambient = sampled.ambient;
    }
  }
  const centerTx = centerPx - boxW / 2;
  const centerTy = -(centerPy - boxH / 2);

  // Same dorsal/palm normal sign convention as computeRing3DPose (verified live on Chrome)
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
    (Math.atan2(middleMcp.py - wrist.py, middleMcp.px - wrist.px) * 180) /
      Math.PI +
    90;
  const yawDeg = (Math.atan2(orthoDorsal.x, orthoDorsal.z) * 180) / Math.PI;
  const absYaw = Math.abs(yawDeg);
  const sideLabel =
    absYaw < 38
      ? 'Front'
      : absYaw > 142
      ? 'Back'
      : yawDeg > 0
      ? 'Right Side'
      : 'Left Side';

  return {
    zone: 'bracelet',
    trackedLabel: `Wrist 3D · ${sideLabel} (${Math.round(wristWidthPx)}px)`,
    xPct: clamp((centerPx / Math.max(1, boxW)) * 100, 4, 96),
    yPct: clamp((centerPy / Math.max(1, boxH)) * 100, 4, 96),
    centerTx,
    centerTy,
    centerTz: 0,
    wristWidthPx: Math.round(wristWidthPx),
    wristYawDeg: yawDeg,
    fingerRadiusPx: wristWidthPx * 0.5,
    fingerLengthPx: palmLen2D * 1.4,
    axis3D,
    nextAxis3D: null,
    dorsalNormal: orthoDorsal,
    angleDeg,
    handedness: handedness || 'Auto',
    ambient,
  };
}

/**
 * Fallback 3D wrist pose from PoseLandmarker (elbow -> wrist) when HandLandmarker
 * cannot see open fingers (e.g. side arm or closed fist).
 */
export function computePoseBracelet3DPose(
  poseLandmarks,
  { mediaEl = null, mediaW = 1280, mediaH = 720, boxW = 1280, boxH = 720, mirrored = false } = {}
) {
  if (!poseLandmarks || poseLandmarks.length < 17) return null;
  const pairs = [
    { elbow: poseLandmarks[13], wrist: poseLandmarks[15] },
    { elbow: poseLandmarks[14], wrist: poseLandmarks[16] },
  ];
  const visible = pairs
    .filter((p) => isPoseLandmarkVisible(p.wrist))
    .sort((a, b) => (b.wrist.visibility ?? 1) - (a.wrist.visibility ?? 1));
  if (visible.length === 0) return null;

  const chosen = visible[0];
  const wPt = mapPointToBox(chosen.wrist, mediaW, mediaH, boxW, boxH, mirrored);
  const ePt = isPoseLandmarkVisible(chosen.elbow)
    ? mapPointToBox(chosen.elbow, mediaW, mediaH, boxW, boxH, mirrored)
    : { px: wPt.px, py: wPt.py + 80, scaleFactor: wPt.scaleFactor };

  const forearmPx = Math.max(40, Math.hypot(wPt.px - ePt.px, wPt.py - ePt.py));
  const dir2DX = (wPt.px - ePt.px) / forearmPx;
  const dir2DY = (wPt.py - ePt.py) / forearmPx;
  const centerPx = wPt.px - dir2DX * forearmPx * 0.06;
  const centerPy = wPt.py - dir2DY * forearmPx * 0.06;

  const axis3D = normalize3({
    x: wPt.px - ePt.px,
    y: -(wPt.py - ePt.py),
    z: -((chosen.wrist.z || 0) - (chosen.elbow?.z || 0)) * (wPt.scaleFactor || 1),
  });

  // Construct dorsal normal facing camera orthogonal to forearm axis
  const camFwd = { x: 0, y: 0, z: 1 };
  const dot = camFwd.x * axis3D.x + camFwd.y * axis3D.y + camFwd.z * axis3D.z;
  const dorsalNormal = normalize3({
    x: camFwd.x - dot * axis3D.x,
    y: camFwd.y - dot * axis3D.y,
    z: camFwd.z - dot * axis3D.z,
  });

  let wristWidthPx = clamp(forearmPx * 0.28, 24, boxW * 0.30);
  let ambient = { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
  if (mediaEl) {
    const sampled = sampleFingerWidthAndLight(
      mediaEl,
      centerPx,
      centerPy,
      -dir2DY,
      dir2DX,
      wristWidthPx,
      { mediaW, mediaH, boxW, boxH, mirrored }
    );
    if (sampled) {
      wristWidthPx = clamp(wristWidthPx * 0.45 + sampled.widthPx * 0.55, 22, boxW * 0.32);
      ambient = sampled.ambient;
    }
  }

  return {
    zone: 'bracelet',
    trackedLabel: `Body Wrist 3D (${Math.round(wristWidthPx)}px)`,
    xPct: clamp((centerPx / Math.max(1, boxW)) * 100, 4, 96),
    yPct: clamp((centerPy / Math.max(1, boxH)) * 100, 4, 96),
    centerTx: centerPx - boxW / 2,
    centerTy: -(centerPy - boxH / 2),
    centerTz: 0,
    wristWidthPx: Math.round(wristWidthPx),
    fingerRadiusPx: wristWidthPx * 0.5,
    fingerLengthPx: forearmPx * 0.6,
    axis3D,
    nextAxis3D: null,
    dorsalNormal,
    angleDeg: (Math.atan2(dir2DY, dir2DX) * 180) / Math.PI + 90,
    handedness: 'Body',
    ambient,
  };
}

function slerp3(a, b, t) {
  const na = normalize3(a);
  const nb = normalize3(b);
  const dot = clamp(na.x * nb.x + na.y * nb.y + na.z * nb.z, -1, 1);
  // Great-circle spherical interpolation avoids collapsing through (0,0,0) on 180° wrist flips
  if (dot > 0.9995) {
    return normalize3({
      x: na.x + (nb.x - na.x) * t,
      y: na.y + (nb.y - na.y) * t,
      z: na.z + (nb.z - na.z) * t,
    });
  }
  if (dot < -0.995) {
    // Pick an orthogonal tangent axis so 180° flips rotate smoothly around the wrist
    const ortho = Math.abs(na.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const perp = normalize3(cross3(na, ortho));
    const angle = Math.PI * t;
    return normalize3({
      x: na.x * Math.cos(angle) + perp.x * Math.sin(angle),
      y: na.y * Math.cos(angle) + perp.y * Math.sin(angle),
      z: na.z * Math.cos(angle) + perp.z * Math.sin(angle),
    });
  }
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const wA = Math.sin((1 - t) * theta) / sinTheta;
  const wB = Math.sin(t * theta) / sinTheta;
  return normalize3({
    x: na.x * wA + nb.x * wB,
    y: na.y * wA + nb.y * wB,
    z: na.z * wA + nb.z * wB,
  });
}

export function smoothBraceletPose(prev, next) {
  if (!prev) return next;
  const movePx = Math.hypot(
    next.centerTx - prev.centerTx,
    next.centerTy - prev.centerTy
  );
  const alpha = movePx > 12 ? 0.88 : movePx > 3 ? 0.64 : 0.36;
  const normalDot = clamp(
    prev.dorsalNormal.x * next.dorsalNormal.x +
      prev.dorsalNormal.y * next.dorsalNormal.y +
      prev.dorsalNormal.z * next.dorsalNormal.z,
    -1,
    1
  );
  // Respond faster during active wrist twists so side profiles & palm flips feel instantaneous
  const rotDelta = Math.acos(normalDot);
  const rotAlpha = rotDelta > 0.35 ? 0.78 : Math.min(0.90, alpha + 0.14);
  const lerp = (a, b, t = alpha) => a + (b - a) * t;
  const smoothedDorsal = slerp3(prev.dorsalNormal, next.dorsalNormal, rotAlpha);
  const yawDeg = (Math.atan2(smoothedDorsal.x, smoothedDorsal.z) * 180) / Math.PI;
  const absYaw = Math.abs(yawDeg);
  const sideLabel =
    absYaw < 38
      ? 'Front'
      : absYaw > 142
      ? 'Back'
      : yawDeg > 0
      ? 'Right Side'
      : 'Left Side';
  const wristWidthPx = Math.round(lerp(prev.fingerRadiusPx, next.fingerRadiusPx, 0.32) * 2);

  return {
    ...next,
    trackedLabel: `Wrist 3D · ${sideLabel} (${wristWidthPx}px)`,
    xPct: lerp(prev.xPct, next.xPct),
    yPct: lerp(prev.yPct, next.yPct),
    centerTx: lerp(prev.centerTx, next.centerTx),
    centerTy: lerp(prev.centerTy, next.centerTy),
    centerTz: 0,
    wristWidthPx,
    wristYawDeg: yawDeg,
    fingerRadiusPx: lerp(prev.fingerRadiusPx, next.fingerRadiusPx, 0.32),
    fingerLengthPx: lerp(prev.fingerLengthPx, next.fingerLengthPx, 0.40),
    axis3D: slerp3(prev.axis3D, next.axis3D, rotAlpha),
    nextAxis3D: null,
    dorsalNormal: smoothedDorsal,
    ambient: {
      r: lerp(prev.ambient.r, next.ambient.r, 0.35),
      g: lerp(prev.ambient.g, next.ambient.g, 0.35),
      b: lerp(prev.ambient.b, next.ambient.b, 0.35),
      luminance: lerp(prev.ambient.luminance, next.ambient.luminance, 0.35),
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

export function smoothAnchors(prevAnchors, nextAnchors) {
  if (!prevAnchors || prevAnchors.length !== nextAnchors.length) {
    return nextAnchors;
  }
  return nextAnchors.map((next, idx) => {
    const prev = prevAnchors[idx];
    if (!prev || prev.key !== next.key) return next;
    const dx = next.x - prev.x;
    const movePct = Math.hypot(dx, next.y - prev.y);
    const alpha = movePct > 1.8 ? 0.88 : movePct > 0.5 ? 0.65 : 0.42;
    const rotAlpha = Math.min(0.92, alpha + 0.1);

    const prevBaseRot = prev.baseRotation ?? prev.rotation ?? 0;
    const nextBaseRot = next.rotation ?? 0;
    const baseRotation = prevBaseRot + (nextBaseRot - prevBaseRot) * rotAlpha;

    // Damped pendulum swing for hanging earrings responding naturally to head motion
    const isEar = next.key === 'ear-left' || next.key === 'ear-right';
    let swingAngle = 0;
    if (isEar) {
      const targetSwing = clamp(-dx * 3.8, -15, 15);
      swingAngle = (prev.swingAngle || 0) * 0.68 + targetSwing * 0.32;
    }

    const prevRx = prev.rotateX ?? 0;
    const nextRx = next.rotateX ?? 0;
    const prevRy = prev.rotateY ?? 0;
    const nextRy = next.rotateY ?? 0;

    return {
      ...next,
      x: prev.x + dx * alpha,
      y: prev.y + (next.y - prev.y) * alpha,
      scale: prev.scale + (next.scale - prev.scale) * alpha,
      baseRotation,
      swingAngle,
      rotation: baseRotation + swingAngle,
      rotateX: prevRx + (nextRx - prevRx) * rotAlpha,
      rotateY: prevRy + (nextRy - prevRy) * rotAlpha,
    };
  });
}
