const MEDIAPIPE_BASE = `${process.env.PUBLIC_URL || ''}/mediapipe`;
const WASM_LOCAL_PATH = `${MEDIAPIPE_BASE}/wasm`;
const VISION_BUNDLE_URL = `${MEDIAPIPE_BASE}/vision_bundle.mjs`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let visionModulePromise = null;
let filesetPromise = null;
let faceLandmarkerPromise = null;
let handLandmarkerPromise = null;
let currentFaceMode = null;
let currentHandMode = null;

async function getVisionModule() {
  if (!visionModulePromise) {
    // Load the self-contained MediaPipe ES module from /mediapipe/vision_bundle.mjs at runtime
    // so Webpack skips parsing MediaPipe's internal dynamic WASM imports.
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
      // Fallback to CPU delegate if WebGL/GPU initialization fails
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
 * into container percentage coordinates (0..100).
 */
function mapPointToContainer(pt, mediaW, mediaH, boxW, boxH, mirrored) {
  const normX = mirrored ? 1 - pt.x : pt.x;
  const normY = pt.y;

  if (!mediaW || !mediaH || !boxW || !boxH) {
    return { x: normX * 100, y: normY * 100 };
  }

  const scale = Math.max(boxW / mediaW, boxH / mediaH);
  const renderedW = mediaW * scale;
  const renderedH = mediaH * scale;
  const offsetX = (boxW - renderedW) / 2;
  const offsetY = (boxH - renderedH) / 2;

  const px = normX * renderedW + offsetX;
  const py = normY * renderedH + offsetY;

  return {
    x: (px / boxW) * 100,
    y: (py / boxH) * 100,
  };
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function computeFaceAnchors(
  landmarks,
  zone,
  { mediaW, mediaH, boxW, boxH, mirrored = false, category = '' } = {}
) {
  if (!landmarks || landmarks.length < 455) return null;

  const toBox = (idx) =>
    mapPointToContainer(landmarks[idx], mediaW, mediaH, boxW, boxH, mirrored);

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

  // Unit vertical face axis from forehead -> chin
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

  // Necklace / Haram / Chain / Dollar Chain
  const isLong = category.toLowerCase().includes('haram') || category.toLowerCase().includes('dollar');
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

export function computeHandAnchors(
  landmarks,
  zone,
  { mediaW, mediaH, boxW, boxH, mirrored = false } = {}
) {
  if (!landmarks || landmarks.length < 21) return null;

  const toBox = (idx) =>
    mapPointToContainer(landmarks[idx], mediaW, mediaH, boxW, boxH, mirrored);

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
          x: clamp(ringMcp.x * 0.55 + ringPip.x * 0.45, 6, 94),
          y: clamp(ringMcp.y * 0.55 + ringPip.y * 0.45, 6, 94),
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
