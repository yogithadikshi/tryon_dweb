import { getMediaTransform } from './mediaTransform';
import { buildHeadFrame, smoothHeadFrame } from './headSurfaceService';
import { buildEarFrame, refineEarFrame, smoothEarFrame } from './earringPlacementService';

const MEDIAPIPE_BASE = `${process.env.PUBLIC_URL || ''}/mediapipe`;
const WASM_LOCAL_PATH = `${MEDIAPIPE_BASE}/wasm`;
const VISION_BUNDLE_URL = `${MEDIAPIPE_BASE}/vision_bundle.mjs`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE_FINDER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const HAIR_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite';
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
let hairSegmenterPromise = null;
let currentFaceMode = null;
let currentHandMode = null;
let currentPoseMode = null;
let faceFinderPromise = null;
let currentSubjects = 2;
let currentHands = 1;
let sampleCanvas = null;
let sampleCtx = null;
let earSampleCanvas = null;
let earSampleCtx = null;
const hairlineSampleCache = new WeakMap();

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
      numFaces: currentSubjects,
      minFaceDetectionConfidence: 0.28,
      minFacePresenceConfidence: 0.28,
      minTrackingConfidence: 0.28,
    }).catch(() =>
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_MODEL_URL,
        },
        runningMode,
        numFaces: currentSubjects,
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
 * Sets how many people and hands the models look for. While fewer than this are in view the
 * models re-run full detection on every frame, which doubles the cost, so live tracking lowers
 * the numbers to what is really there.
 */
export async function setTrackedSubjects(count, hands = currentHands) {
  if (currentSubjects === count && currentHands === hands) return;
  const peopleChanged = currentSubjects !== count;
  const handsChanged = currentHands !== hands;
  currentSubjects = count;
  currentHands = hands;
  const [face, pose, hand] = await Promise.all([
    faceLandmarkerPromise?.catch(() => null),
    poseLandmarkerPromise?.catch(() => null),
    handLandmarkerPromise?.catch(() => null),
  ]);
  await Promise.all([
    peopleChanged && face?.setOptions({ numFaces: count }),
    peopleChanged && pose?.setOptions({ numPoses: count }),
    handsChanged && hand?.setOptions({ numHands: hands }),
  ]);
}

/**
 * Small, fast model that only finds where faces are: also people too far away for the landmark
 * models. Resolves to a function (media, width, height) => [{ x, y, size }] in media pixels, or to
 * null when unavailable. Each call searches one half of the frame, in turn.
 */
export async function getFaceFinder() {
  if (!faceFinderPromise) {
    faceFinderPromise = (async () => {
      const { FaceDetector } = await getVisionModule();
      const detector = await FaceDetector.createFromOptions(await getFilesetResolver(), {
        baseOptions: { modelAssetPath: FACE_FINDER_MODEL_URL },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.55,
      });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      let rightHalf = false;
      return (media, width, height) => {
        // The model works on a very small picture, so it gets half the frame at a time
        const part = width * 0.56;
        canvas.width = 448;
        canvas.height = Math.round((448 * height) / part);
        const scale = part / canvas.width;
        const left = rightHalf ? width - part : 0;
        rightHalf = !rightHalf;
        ctx.drawImage(media, left, 0, part, height, 0, 0, canvas.width, canvas.height);
        return (detector.detect(canvas)?.detections || []).map(({ boundingBox: b }) => ({
          x: left + (b.originX + b.width / 2) * scale,
          y: (b.originY + b.height / 2) * scale,
          size: b.width * scale,
        }));
      };
    })().catch(() => null);
  }
  return faceFinderPromise;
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
      numHands: currentHands,
      minHandDetectionConfidence: 0.45,
      minHandPresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    }).catch(() =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
        },
        runningMode,
        numHands: currentHands,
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
      numPoses: currentSubjects,
      minPoseDetectionConfidence: 0.35,
      minPosePresenceConfidence: 0.35,
      minTrackingConfidence: 0.35,
    }).catch(() =>
      PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: POSE_MODEL_URL,
        },
        runningMode,
        numPoses: currentSubjects,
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

/** Finds hair, so necklaces and covered ears can go behind it. Resolves to null when unavailable. */
export async function getHairSegmenter() {
  if (!hairSegmenterPromise) {
    hairSegmenterPromise = (async () => {
      const { ImageSegmenter } = await getVisionModule();
      const vision = await getFilesetResolver();
      const create = (delegate) =>
        ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAIR_MODEL_URL, ...(delegate ? { delegate } : {}) },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      return create('GPU').catch(() => create(null));
    })().catch(() => null);
  }
  return hairSegmenterPromise;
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

/** Zones placed from the body model. */
export function isBodyZone(zone) {
  return zone === 'waist' || zone === 'anklet';
}

/**
 * Maps MediaPipe normalized coordinates (0..1) through the stage framing
 * into container pixel and percentage coordinates.
 */
function mapPointToBox(pt, mediaW, mediaH, boxW, boxH, mirrored, objectFit = 'cover') {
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

  const { renderedW, renderedH, offsetX, offsetY } = getMediaTransform(
    mediaW, mediaH, boxW, boxH, objectFit
  );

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
  {
    mediaW,
    mediaH,
    boxW,
    boxH,
    mirrored = false,
    objectFit = 'cover',
    minScale = 0.90,
    maxScale = 1.24,
    chromaAware = false,
  } = {}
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

    // Inverse object-cover/object-contain transform: container px -> sampleCanvas px
    const { renderedW, renderedH, offsetX, offsetY } = getMediaTransform(
      srcW, srcH, boxW, boxH, objectFit
    );

    const isBoxPxInBounds = (cx, cy) => {
      const normX = (cx - offsetX) / renderedW;
      const normY = (cy - offsetY) / renderedH;
      return (
        cx >= 1 &&
        cx <= boxW - 2 &&
        cy >= 1 &&
        cy <= boxH - 2 &&
        normX >= 0.005 &&
        normX <= 0.995 &&
        normY >= 0.005 &&
        normY <= 0.995
      );
    };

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

    const readCenterStats = (cx, cy) => {
      if (!chromaAware) {
        const p = readAtBoxPx(cx, cy);
        const sum = Math.max(24, p.r + p.g + p.b);
        return {
          rgb: p,
          cr: p.r / sum,
          cg: p.g / sum,
          cb: p.b / sum,
          warmFrac: Math.max(0, (p.r - p.b) / sum),
        };
      }
      // 5-point trimmed skin mean around wrist center rejects single-pixel glare or wrist crease outliers
      const orthoX = -perpPxY;
      const orthoY = perpPxX;
      const pts = [
        readAtBoxPx(cx, cy),
        readAtBoxPx(cx - perpPxX * 5, cy - perpPxY * 5),
        readAtBoxPx(cx + perpPxX * 5, cy + perpPxY * 5),
        readAtBoxPx(cx - orthoX * 5, cy - orthoY * 5),
        readAtBoxPx(cx + orthoX * 5, cy + orthoY * 5),
      ].sort((a, b) => a.luma - b.luma);
      const mid = pts.slice(1, 4);
      const r = (mid[0].r + mid[1].r + mid[2].r) / 3;
      const g = (mid[0].g + mid[1].g + mid[2].g) / 3;
      const b = (mid[0].b + mid[1].b + mid[2].b) / 3;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const sum = Math.max(24, r + g + b);
      return {
        rgb: { r, g, b, luma },
        cr: r / sum,
        cg: g / sum,
        cb: b / sum,
        warmFrac: Math.max(0, (r - b) / sum),
      };
    };

    const steps = chromaAware ? 48 : 16;
    const maxHalfPx = clamp(estWidthPx * (chromaAware ? 1.65 : 0.78), 8, boxW * (chromaAware ? 0.44 : 0.16));
    const minDistPx = chromaAware ? Math.max(6, estWidthPx * 0.10) : 0;
    const alongX = -perpPxY;
    const alongY = perpPxX;

    const isChromaEdgeAt = (sample, prevLuma, centerStats, runCr, runCg, runCb, runLuma, distPx) => {
      const sSum = Math.max(18, sample.r + sample.g + sample.b);
      const sCr = sample.r / sSum;
      const sCg = sample.g / sSum;
      const sCb = sample.b / sSum;
      const globalCd = Math.hypot(sCr - centerStats.cr, sCg - centerStats.cg, sCb - centerStats.cb);
      const localCd = Math.hypot(sCr - runCr, sCg - runCg, sCb - runCb);
      const darkStep = prevLuma - sample.luma;
      const brightJump = sample.luma - prevLuma;
      const absLumaDiff = Math.abs(sample.luma - centerStats.rgb.luma);
      const sWarmFrac = (sample.r - sample.b) / sSum;
      // Preserve curved-wrist cylindrical shadow gradients (bright window light + warm terminator shadow are both skin)
      const stillWarmSkin =
        centerStats.warmFrac >= 0.042 &&
        sWarmFrac >= Math.min(0.075, Math.max(0.048, centerStats.warmFrac * 0.45)) &&
        sample.r > sample.g + 4 &&
        sample.g >= sample.b - 5 &&
        sample.r - sample.b >= 14 &&
        sample.luma >= 18 &&
        sample.luma <= 238;

      const minDarkLuma = Math.max(
        14,
        Math.min(centerStats.rgb.luma * (stillWarmSkin ? 0.16 : 0.30), runLuma * (stillWarmSkin ? 0.32 : 0.45))
      );
      const maxBrightLuma = Math.min(
        244,
        Math.max(stillWarmSkin ? 236 : 196, Math.max(centerStats.rgb.luma, runLuma) * 1.38)
      );

      return (
        globalCd > (stillWarmSkin ? 0.22 : 0.105) ||
        (!stillWarmSkin && distPx >= minDistPx && localCd > 0.048 && Math.abs(sample.luma - runLuma) > 16) ||
        (!stillWarmSkin && globalCd > 0.060 && absLumaDiff > 20) ||
        sample.luma < minDarkLuma ||
        sample.luma > maxBrightLuma ||
        (distPx >= minDistPx && darkStep > Math.max(26, prevLuma * 0.34)) ||
        (distPx >= minDistPx && brightJump > Math.max(24, prevLuma * 0.24) && sample.luma > 170)
      );
    };

    const findHalfEdge = (scanCx, scanCy, centerStats, dir) => {
      if (chromaAware) {
        // Take the median across 3 parallel wrist cross-sections, adapting skin stats from s=1
        // and confirming edges over 2 consecutive samples so curved shadows never cut wrist width short.
        let frameClippedCount = 0;
        let maxHalfCount = 0;
        const rowHits = [-6, 0, 6].map((rowOff) => {
          const baseX = scanCx + alongX * rowOff;
          const baseY = scanCy + alongY * rowOff;
          let prevLuma = centerStats.rgb.luma;
          let rCr = centerStats.cr;
          let rCg = centerStats.cg;
          let rCb = centerStats.cb;
          let rLuma = centerStats.rgb.luma;
          for (let s = 1; s <= steps; s++) {
            const distPx = (s / steps) * maxHalfPx;
            const probeX = baseX + perpPxX * dir * distPx;
            const probeY = baseY + perpPxY * dir * distPx;
            if (!isBoxPxInBounds(probeX, probeY)) {
              frameClippedCount++;
              return distPx;
            }
            const sample = readAtBoxPx(probeX, probeY);
            if (distPx >= minDistPx && isChromaEdgeAt(sample, prevLuma, centerStats, rCr, rCg, rCb, rLuma, distPx)) {
              if (s === steps) return distPx;
              const nextDist = ((s + 1) / steps) * maxHalfPx;
              const nextX = baseX + perpPxX * dir * nextDist;
              const nextY = baseY + perpPxY * dir * nextDist;
              if (!isBoxPxInBounds(nextX, nextY)) {
                frameClippedCount++;
                return distPx;
              }
              const nextSample = readAtBoxPx(nextX, nextY);
              if (isChromaEdgeAt(nextSample, prevLuma, centerStats, rCr, rCg, rCb, rLuma, nextDist)) {
                return distPx;
              }
            }
            const sSum = Math.max(18, sample.r + sample.g + sample.b);
            rCr = rCr * 0.72 + (sample.r / sSum) * 0.28;
            rCg = rCg * 0.72 + (sample.g / sSum) * 0.28;
            rCb = rCb * 0.72 + (sample.b / sSum) * 0.28;
            rLuma = rLuma * 0.72 + sample.luma * 0.28;
            prevLuma = sample.luma;
          }
          maxHalfCount++;
          return maxHalfPx;
        });
        rowHits.sort((a, b) => a - b);
        const hit = rowHits[1];
        return { dist: hit, clipped: frameClippedCount >= 2 || maxHalfCount >= 2 || hit >= maxHalfPx * 0.96 };
      }

      let prevLuma = centerStats.rgb.luma;
      for (let s = 3; s <= steps; s++) {
        const distPx = (s / steps) * maxHalfPx;
        const sample = readAtBoxPx(
          scanCx + perpPxX * dir * distPx,
          scanCy + perpPxY * dir * distPx
        );
        const colorDiff = Math.hypot(
          sample.r - centerStats.rgb.r,
          sample.g - centerStats.rgb.g,
          sample.b - centerStats.rgb.b
        );
        const lumaDrop = centerStats.rgb.luma - sample.luma;
        // Detect external background edge or dark inter-finger crease while ignoring gentle skin shading
        if (
          colorDiff > 62 ||
          (lumaDrop > centerStats.rgb.luma * 0.40 && sample.luma < prevLuma - 7)
        ) {
          return { dist: distPx, clipped: false };
        }
        prevLuma = sample.luma;
      }
      return { dist: estWidthPx * 0.5, clipped: false };
    };

    const centerStats1 = readCenterStats(centerPx, centerPy);
    const resL1 = findHalfEdge(centerPx, centerPy, centerStats1, -1);
    const resR1 = findHalfEdge(centerPx, centerPy, centerStats1, 1);
    let leftHalf = resL1.dist;
    let rightHalf = resR1.dist;
    let leftClipped = resL1.clipped;
    let rightClipped = resR1.clipped;
    let centerShiftPx = (rightHalf - leftHalf) * 0.5;
    let finalCenterStats = centerStats1;

    if (chromaAware && !(leftClipped || rightClipped)) {
      const pass1MidShift = clamp(centerShiftPx, -estWidthPx * 0.55, estWidthPx * 0.55);
      if (Math.abs(pass1MidShift) >= 3) {
        const scanCx = centerPx + perpPxX * pass1MidShift;
        const scanCy = centerPy + perpPxY * pass1MidShift;
        if (isBoxPxInBounds(scanCx, scanCy)) {
          const centerStats2 = readCenterStats(scanCx, scanCy);
          const resL2 = findHalfEdge(scanCx, scanCy, centerStats2, -1);
          const resR2 = findHalfEdge(scanCx, scanCy, centerStats2, 1);
          if (!resL2.clipped && !resR2.clipped) {
            leftHalf = resL2.dist;
            rightHalf = resR2.dist;
            centerShiftPx = pass1MidShift + (rightHalf - leftHalf) * 0.5;
            finalCenterStats = centerStats2;
          }
        }
      }
    } else if (chromaAware && (leftClipped !== rightClipped)) {
      // One wrist edge hit the viewport boundary or merged into a same-tone arm;
      // infer symmetric half-width from the clean detected edge instead of shifting off-screen.
      const cleanHalf = leftClipped ? rightHalf : leftHalf;
      const symBound = clamp(cleanHalf, estWidthPx * 0.44, estWidthPx * 0.68);
      if (leftClipped) leftHalf = symBound;
      else rightHalf = symBound;
      centerShiftPx = 0;
    } else if (chromaAware && leftClipped && rightClipped) {
      leftHalf = estWidthPx * 0.5;
      rightHalf = estWidthPx * 0.5;
      centerShiftPx = 0;
    }

    const centerPxRgb = finalCenterStats.rgb;
    // Only symmetrically tighten when the darker side edge still reflects a plausible finger half-width
    const symHalf = Math.min(leftHalf, rightHalf);
    const maxHalf = Math.max(leftHalf, rightHalf);
    const measuredWidthPx =
      !chromaAware && maxHalf > symHalf * 1.45 && symHalf >= estWidthPx * 0.44
        ? symHalf * 2.05
        : leftHalf + rightHalf;

    const lumaNorm = centerPxRgb.luma / 255;
    // Clamp lateral boundary shift so asymmetric backgrounds never yank center off the wrist/finger
    const rawShift = centerShiftPx;
    const maxShiftFrac = chromaAware ? 0.65 : 0.14;
    return {
      widthPx: clamp(measuredWidthPx, estWidthPx * minScale, estWidthPx * maxScale),
      leftHalf,
      rightHalf,
      clipped: leftClipped || rightClipped,
      centerShiftPx: clamp(rawShift, -estWidthPx * maxShiftFrac, estWidthPx * maxShiftFrac),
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

const REF_STAGE_W = 845;

/**
 * Position in percent of the stage. Jewellery stays on the body even where the body leaves the
 * frame; holding it inside the stage would push it off the body, differently for each stage shape.
 */
const stagePct = (value) => clamp(value, -100, 200);

/** Width at which the waist belt picture is laid out before scaling. */
export const WAIST_ART_WIDTH_PX = 208;

/**
 * Samples pixel brightness/color upward along the forehead midline from glabella (9)
 * past canonical landmark 10 to detect the customer's actual hairline and hair/crown reach
 * so Maang Tikka pendants stay off the eyebrows and chains flex onto the head for any face shape.
 */
export function sampleForeheadHairline(
  mediaEl,
  glabellaPt,
  foreheadPt,
  { mediaW, mediaH, boxW, boxH, mirrored = false, objectFit = 'cover' } = {}
) {
  if (!mediaEl || !glabellaPt || !foreheadPt || typeof document === 'undefined') {
    return null;
  }
  const srcW = mediaW || mediaEl.videoWidth || mediaEl.naturalWidth || 0;
  const srcH = mediaH || mediaEl.videoHeight || mediaEl.naturalHeight || 0;
  if (!srcW || !srcH || !boxW || !boxH) return null;

  const isVideo = typeof mediaEl.videoWidth === 'number' && mediaEl.videoWidth > 0;
  const srcKey = isVideo ? 'video' : (mediaEl.currentSrc || mediaEl.src || '');
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const browTo10Pre = Math.hypot(foreheadPt.px - glabellaPt.px, foreheadPt.py - glabellaPt.py);
  const cached = hairlineSampleCache.get(mediaEl);
  const faceChanged =
    !cached ||
    cached.srcKey !== srcKey ||
    cached.boxW !== boxW ||
    cached.boxH !== boxH ||
    Math.abs(browTo10Pre - (cached.browTo10Px || browTo10Pre)) > Math.max(8, (cached.browTo10Px || browTo10Pre) * 0.22) ||
    Math.hypot(foreheadPt.px - (cached.centerPx ?? foreheadPt.px), foreheadPt.py - (cached.centerPy ?? foreheadPt.py)) > Math.max(18, browTo10Pre * 0.65);

  if (!faceChanged && (!isVideo || now - cached.ts < 260)) {
    return cached.result;
  }

  try {
    if (!sampleCanvas) {
      sampleCanvas = document.createElement('canvas');
      sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!sampleCtx) return null;

    const targetW = Math.min(280, srcW);
    const targetH = Math.max(1, Math.round((srcH * targetW) / srcW));
    if (sampleCanvas.width !== targetW || sampleCanvas.height !== targetH) {
      sampleCanvas.width = targetW;
      sampleCanvas.height = targetH;
    }

    sampleCtx.drawImage(mediaEl, 0, 0, targetW, targetH);
    const imgData = sampleCtx.getImageData(0, 0, targetW, targetH).data;

    const { renderedW, renderedH, offsetX, offsetY } = getMediaTransform(
      srcW, srcH, boxW, boxH, objectFit
    );

    const readAtBoxPx = (bx, by) => {
      const normX = (bx - offsetX) / renderedW;
      const normY = (by - offsetY) / renderedH;
      const rawNormX = mirrored ? 1 - normX : normX;
      if (rawNormX < 0 || rawNormX > 1 || normY < 0 || normY > 1) return null;
      const sx = clamp(Math.round(rawNormX * (targetW - 1)), 0, targetW - 1);
      const sy = clamp(Math.round(normY * (targetH - 1)), 0, targetH - 1);
      const idx = (sy * targetW + sx) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      return { r, g, b, luma: 0.299 * r + 0.587 * g + 0.114 * b };
    };

    const upDx = foreheadPt.px - glabellaPt.px;
    const upDy = foreheadPt.py - glabellaPt.py;
    const browTo10Px = Math.hypot(upDx, upDy);
    if (browTo10Px < 8) return null;
    const ux = upDx / browTo10Px;
    const uy = upDy / browTo10Px;
    const pxPerpX = -uy;
    const pxPerpY = ux;

    // Sample skin & hair luminance across a 3-point forehead strip (-0.14..+0.14 width) so a
    // center hair parting gap or forehead highlight never causes a false hairline trigger.
    const halfLateral = clamp(browTo10Px * 0.14, 3, 14);
    const sampleBand = (t) => {
      const cx = glabellaPt.px + upDx * t;
      const cy = glabellaPt.py + upDy * t;
      const pts = [];
      for (const off of [-halfLateral, 0, halfLateral]) {
        const s = readAtBoxPx(cx + pxPerpX * off, cy + pxPerpY * off);
        if (s) pts.push(s);
      }
      if (!pts.length) return null;
      pts.sort((a, b) => a.luma - b.luma);
      const mid = pts[Math.floor(pts.length / 2)];
      return mid;
    };

    const skinSamples = [0.35, 0.5, 0.65].map(sampleBand).filter(Boolean);
    if (!skinSamples.length) return null;
    // Use median-low skin luma on upper forehead so specular forehead glare does not inflate contrast
    const sortedSkin = [...skinSamples].sort((a, b) => a.luma - b.luma);
    const skinRef = sortedSkin[Math.floor(sortedSkin.length * 0.4)];

    // Measure lateral illumination balance across mid-forehead so contact shadow falls away from key light
    const midCx = glabellaPt.px + upDx * 0.5;
    const midCy = glabellaPt.py + upDy * 0.5;
    const lightLeft = readAtBoxPx(midCx - halfLateral * 1.4, midCy);
    const lightRight = readAtBoxPx(midCx + halfLateral * 1.4, midCy);
    const sideDelta =
      lightLeft && lightRight ? (lightLeft.luma - lightRight.luma) / 36 : 0;

    const ambientLight = {
      brightness: clamp(0.76 + (skinRef.luma / 165) * 0.28, 0.80, 1.04),
      contrast: 1.05,
      saturate: clamp(0.92 + ((skinRef.r - skinRef.b) / 90) * 0.14, 0.90, 1.06),
      shadowOffsetX: clamp(sideDelta, -1.4, 1.4),
    };

    const profile = [];
    let brightWallStreak = 0;
    for (let t = 0.62; t <= 2.08; t += 0.05) {
      const s = sampleBand(t);
      if (!s) break;
      // Stop scanning if we hit a bright wall/ceiling above the crown
      if (t >= 0.95 && s.luma > skinRef.luma + 38) {
        brightWallStreak++;
        if (brightWallStreak >= 2) break;
      } else {
        brightWallStreak = 0;
      }
      const skinWarmth = skinRef.r - skinRef.b;
      const sampleWarmth = s.r - s.b;
      const lumaDrop = skinRef.luma - s.luma;
      const warmthDrop = Math.max(0, skinWarmth - sampleWarmth);
      // Combined score catches dark hair cleanly even when strong window backlighting lifts hair luminance
      const hairScore = lumaDrop + warmthDrop * 0.75;
      profile.push({ t, hairScore, ...s });
    }
    if (profile.length < 6) return null;

    // Locate the strongest sustained hair band above t >= 0.78
    let hairPeakIdx = -1;
    let bestHairScore = -Infinity;
    for (let i = 1; i < profile.length - 1; i++) {
      if (profile[i].t < 0.78) continue;
      const avg3 =
        (profile[i - 1].hairScore +
          profile[i].hairScore +
          profile[i + 1].hairScore) /
        3;
      if (avg3 > bestHairScore) {
        bestHairScore = avg3;
        hairPeakIdx = i;
      }
    }

    let hairlineMult = 1.02;
    let partingOffsetMult = 0;
    if (hairPeakIdx >= 1) {
      const hairBand = profile[hairPeakIdx];
      const contrast = skinRef.luma - hairBand.luma;
      const cDiff = Math.hypot(
        hairBand.r - skinRef.r,
        hairBand.g - skinRef.g,
        hairBand.b - skinRef.b
      );
      if (
        bestHairScore >= 22 ||
        contrast >= Math.max(18, skinRef.luma * 0.20) ||
        cDiff >= 38
      ) {
        // Walk back down from the hair band to the skin-to-hair growth edge (halfway, so shading
        // and baby hair on the upper forehead don't count as the hairline)
        // with linear sub-step interpolation to avoid quantized step jumps
        const edgeThresh = Math.min(70, Math.max(14, bestHairScore * 0.5));
        let edgeT = profile[hairPeakIdx].t;
        for (let i = hairPeakIdx; i >= 0; i--) {
          if (profile[i].hairScore >= edgeThresh) {
            edgeT = profile[i].t;
          } else {
            const p0 = profile[i];
            const p1 = profile[i + 1];
            if (p1 && p1.hairScore > p0.hairScore) {
              const frac = clamp(
                (edgeThresh - p0.hairScore) / (p1.hairScore - p0.hairScore),
                0,
                1
              );
              edgeT = p0.t + (p1.t - p0.t) * frac;
            }
            break;
          }
        }
        hairlineMult = clamp(edgeT, 0.84, 1.88);

        // Scan laterally just inside the hairline band to detect a visible middle hair partition (Sindoor parting)
        const partT = Math.min(2.05, hairlineMult + 0.14);
        const partCx = glabellaPt.px + upDx * partT;
        const partCy = glabellaPt.py + upDy * partT;
        const lateralFracs = [-0.18, -0.12, -0.06, 0, 0.06, 0.12, 0.18];
        const partSamples = lateralFracs
          .map((f) => {
            const s = readAtBoxPx(
              partCx + pxPerpX * (f * browTo10Px),
              partCy + pxPerpY * (f * browTo10Px)
            );
            return s ? { f, ...s } : null;
          })
          .filter(Boolean);
        if (partSamples.length >= 5) {
          const sortedLuma = [...partSamples].sort((a, b) => a.luma - b.luma);
          const flankLuma = sortedLuma[Math.floor(sortedLuma.length * 0.45)].luma;
          let bestPart = null;
          for (const s of partSamples) {
            if (Math.abs(s.f) > 0.12) continue;
            if (!bestPart || s.luma > bestPart.luma) bestPart = s;
          }
          if (
            bestPart &&
            flankLuma < skinRef.luma - 10 &&
            bestPart.luma - flankLuma >= 12 &&
            bestPart.luma <= skinRef.luma + 30
          ) {
            partingOffsetMult = clamp(bestPart.f * 0.85, -0.09, 0.09);
          }
        }
      }
    }

    // Top of the hair: follow the hair's colour upwards and note where it clearly and lastingly
    // changes. Bright curls can do that too, so the head model picks the plausible one.
    const hairTopMults = [];
    const hairSamples = [0.16, 0.26, 0.36, 0.46].map((d) => sampleBand(hairlineMult + d)).filter(Boolean);
    if (hairPeakIdx >= 1 && hairSamples.length === 4) {
      const hair = [...hairSamples].sort((a, b) => a.luma - b.luma)[1];
      let run = { r: hair.r, g: hair.g, b: hair.b };
      let changedAt = null;
      for (let t = hairlineMult + 0.5; t <= 4; t += 0.05) {
        const s = sampleBand(t);
        if (!s) break; // hair runs out of the picture
        if (Math.hypot(s.r - run.r, s.g - run.g, s.b - run.b) > 46) {
          changedAt = changedAt ?? t;
          if (t - changedAt >= 0.22 && hairTopMults[hairTopMults.length - 1] !== changedAt) {
            hairTopMults.push(changedAt);
          }
        } else {
          changedAt = null;
          run = {
            r: run.r * 0.85 + s.r * 0.15,
            g: run.g * 0.85 + s.g * 0.15,
            b: run.b * 0.85 + s.b * 0.15,
          };
        }
      }
    }

    const prevRes = isVideo && !faceChanged ? cached?.result : null;
    const smoothHairMult = prevRes
      ? prevRes.hairlineMult + (hairlineMult - prevRes.hairlineMult) * 0.14
      : hairlineMult;
    const smoothPartMult =
      prevRes && typeof prevRes.partingOffsetMult === 'number'
        ? prevRes.partingOffsetMult + (partingOffsetMult - prevRes.partingOffsetMult) * 0.14
        : partingOffsetMult;
    const prevLight = prevRes?.ambientLight;
    const smoothedLight = prevLight
      ? {
        brightness: prevLight.brightness + (ambientLight.brightness - prevLight.brightness) * 0.15,
        contrast: 1.05,
        saturate: prevLight.saturate + (ambientLight.saturate - prevLight.saturate) * 0.15,
        shadowOffsetX: prevLight.shadowOffsetX + (ambientLight.shadowOffsetX - prevLight.shadowOffsetX) * 0.15,
      }
      : ambientLight;

    const result = {
      hairlineMult: smoothHairMult,
      partingOffsetMult: smoothPartMult,
      hairTopMults: hairTopMults.length ? hairTopMults : prevRes?.hairTopMults || [],
      crownSpanMult: 0.72,
      ambientLight: smoothedLight,
    };
    hairlineSampleCache.set(mediaEl, {
      srcKey,
      boxW,
      boxH,
      ts: now,
      browTo10Px,
      centerPx: foreheadPt.px,
      centerPy: foreheadPt.py,
      result,
    });
    return result;
  } catch {
    return null;
  }
}

/**
 * Analyses an individual user's forehead geometry from MediaPipe Face Mesh landmarks
 * (temples 54/284, forehead center 151, top 10, eyebrow peaks 105/334 & glabella 9)
 * paired with skin-vs-hair segmentation (`sampleForeheadHairline`) to measure forehead
 * width, height, centre point, eyebrow line, estimated hairline, and head-chain reach.
 */
export function analyzeForeheadGeometry(
  landmarks,
  {
    mediaEl = null,
    mediaW,
    mediaH,
    boxW = 845,
    boxH = 528,
    mirrored = false,
    objectFit = 'cover',
  } = {}
) {
  if (!landmarks || landmarks.length < 455) return null;
  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const toBox = (idx) =>
    mapPointToBox(landmarks[idx], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
  const pxDist = (a, b) => Math.hypot(b.px - a.px, b.py - a.py);

  const forehead = toBox(10);
  const glabella = landmarks[9] ? toBox(9) : null;
  const chin = toBox(152);
  const leftCheek = toBox(234);
  const rightCheek = toBox(454);
  const faceWidthPx = Math.max(24, pxDist(leftCheek, rightCheek));
  const faceHeightPx = Math.max(30, pxDist(forehead, chin));

  const hasForeheadMesh =
    glabella &&
    glabella.py > forehead.py + faceHeightPx * 0.08 &&
    pxDist(forehead, glabella) < faceHeightPx * 0.55;

  const leftTemple = landmarks[54] ? toBox(54) : null;
  const rightTemple = landmarks[284] ? toBox(284) : null;
  const hasTemples =
    leftTemple &&
    rightTemple &&
    pxDist(leftTemple, rightTemple) > faceWidthPx * 0.35 &&
    pxDist(leftTemple, rightTemple) < faceWidthPx * 1.15;

  const foreheadWidthPx = hasTemples
    ? pxDist(leftTemple, rightTemple)
    : faceWidthPx * 0.84;

  const templeMidPx = hasTemples
    ? (leftTemple.px + rightTemple.px) * 0.5
    : forehead.px;

  // Locate highest eyebrow arch ridge (105/334/9) so pendant never overlaps eyebrows
  const browCandidates = [glabella];
  if (landmarks[105]) browCandidates.push(toBox(105));
  if (landmarks[334]) browCandidates.push(toBox(334));
  const validBrows = browCandidates.filter(
    (b) =>
      b &&
      b.py > forehead.py + faceHeightPx * 0.06 &&
      pxDist(forehead, b) < faceHeightPx * 0.58
  );
  const eyebrowTopPy = validBrows.length
    ? Math.min(...validBrows.map((b) => b.py))
    : glabella
      ? glabella.py
      : forehead.py + faceHeightPx * 0.28;
  const eyebrowPosPx = {
    px: glabella ? glabella.px : templeMidPx,
    py: eyebrowTopPy,
  };

  if (!hasForeheadMesh) {
    const fallbackSpanPx = faceHeightPx * 0.28;
    const estHairPy = forehead.py;
    const centerPy = (estHairPy + eyebrowTopPy) * 0.5;
    return {
      hasForeheadMesh: false,
      foreheadWidthPx,
      foreheadHeightPx: fallbackSpanPx,
      foreheadCenter: {
        px: templeMidPx,
        py: centerPy,
        x: clamp((templeMidPx / safeBoxW) * 100, 6, 94),
        y: clamp((centerPy / safeBoxH) * 100, 4, 92),
      },
      eyebrowPosition: {
        px: eyebrowPosPx.px,
        py: eyebrowPosPx.py,
        x: clamp((eyebrowPosPx.px / safeBoxW) * 100, 6, 94),
        y: clamp((eyebrowPosPx.py / safeBoxH) * 100, 4, 92),
      },
      estimatedHairline: {
        px: forehead.px,
        py: estHairPy,
        x: clamp((forehead.px / safeBoxW) * 100, 6, 94),
        y: clamp((estHairPy / safeBoxH) * 100, 4, 92),
        hairlineMult: 1.0,
      },
      chainLengthPx: fallbackSpanPx * 0.72,
      ambientLight: null,
    };
  }

  const browTo10Px = Math.max(14, pxDist(glabella, forehead));
  const upFromBrowX = (forehead.px - glabella.px) / browTo10Px;
  const upFromBrowY = (forehead.py - glabella.py) / browTo10Px;

  const sampled = sampleForeheadHairline(mediaEl, glabella, forehead, {
    mediaW,
    mediaH,
    boxW: safeBoxW,
    boxH: safeBoxH,
    mirrored,
    objectFit,
  });

  const hairlineMult = sampled?.hairlineMult ?? 1.02;
  const partingOffsetMult = sampled?.partingOffsetMult ?? 0;
  const hairlinePartShiftPx = partingOffsetMult * browTo10Px;
  const crownSpanMult = sampled?.crownSpanMult ?? 0.72;
  const foreheadSpanPx = browTo10Px * hairlineMult;
  const hairlinePx =
    templeMidPx * 0.45 +
    (glabella.px + upFromBrowX * foreheadSpanPx) * 0.55 +
    -upFromBrowY * hairlinePartShiftPx;
  const hairlinePy =
    glabella.py +
    upFromBrowY * foreheadSpanPx +
    upFromBrowX * hairlinePartShiftPx;

  // Center of forehead sits mid-way between eyebrow ridge and estimated hairline
  const foreheadHeightPx = Math.max(16, Math.abs(eyebrowTopPy - hairlinePy));
  const center151 = landmarks[151] ? toBox(151) : null;
  const valid151 =
    center151 &&
    center151.py > hairlinePy &&
    center151.py < eyebrowTopPy &&
    Math.abs(center151.px - templeMidPx) < foreheadWidthPx * 0.3;
  const foreheadCenterPx =
    (valid151
      ? templeMidPx * 0.5 + center151.px * 0.5
      : (templeMidPx + hairlinePx) * 0.5) +
    -upFromBrowY * hairlinePartShiftPx * 0.5;
  const foreheadCenterPy = (hairlinePy + eyebrowTopPy) * 0.5;

  return {
    hasForeheadMesh: true,
    foreheadWidthPx,
    foreheadHeightPx,
    foreheadSpanPx,
    upFromBrowX,
    upFromBrowY,
    browTo10Px,
    hairTopMults: sampled?.hairTopMults || [],
    foreheadCenter: {
      px: foreheadCenterPx,
      py: foreheadCenterPy,
      x: clamp((foreheadCenterPx / safeBoxW) * 100, 6, 94),
      y: clamp((foreheadCenterPy / safeBoxH) * 100, 4, 92),
    },
    eyebrowPosition: {
      px: eyebrowPosPx.px,
      py: eyebrowTopPy,
      x: clamp((eyebrowPosPx.px / safeBoxW) * 100, 6, 94),
      y: clamp((eyebrowTopPy / safeBoxH) * 100, 4, 92),
    },
    estimatedHairline: {
      px: hairlinePx,
      py: hairlinePy,
      x: clamp((hairlinePx / safeBoxW) * 100, 6, 94),
      y: clamp((hairlinePy / safeBoxH) * 100, 4, 92),
      hairlineMult,
      partingOffsetMult,
    },
    chainLengthPx: browTo10Px * crownSpanMult,
    ambientLight: sampled?.ambientLight || null,
  };
}

/**
 * Picks the pose matching the primary foreground face (or largest foreground torso
 * when no face landmarks are present) so background people cannot steal necklaces/wrists.
 */
export function selectPrimaryPoseLandmarks(poseLandmarksList, primaryFaceLandmarks = null) {
  if (!Array.isArray(poseLandmarksList) || poseLandmarksList.length === 0) {
    return null;
  }
  if (poseLandmarksList.length === 1 && !primaryFaceLandmarks) {
    return poseLandmarksList[0];
  }

  let faceCenter = null;
  let faceSpanX = 0;
  if (primaryFaceLandmarks && primaryFaceLandmarks.length >= 455) {
    const nose = primaryFaceLandmarks[1] || primaryFaceLandmarks[10];
    if (nose) {
      faceCenter = { x: nose.x, y: nose.y };
      faceSpanX = Math.max(
        0.05,
        Math.abs((primaryFaceLandmarks[454]?.x ?? nose.x) - (primaryFaceLandmarks[234]?.x ?? nose.x))
      );
    }
  }

  let best = null;
  let bestScore = -Infinity;
  for (const pose of poseLandmarksList) {
    if (!pose || pose.length < 13) continue;
    const p11 = pose[11];
    const p12 = pose[12];
    const poseNose = pose[0];
    const shoulderSpan =
      p11 && p12 ? Math.hypot(p12.x - p11.x, p12.y - p11.y) : 0;

    if (faceCenter && poseNose) {
      const dx = Math.abs(poseNose.x - faceCenter.x);
      const dy = Math.abs(poseNose.y - faceCenter.y);
      const alignScore = shoulderSpan - (dx + dy * 0.7) * 2.2;
      if (dx <= Math.max(0.28, faceSpanX * 1.8) && alignScore > bestScore) {
        bestScore = alignScore;
        best = pose;
      }
    } else if (shoulderSpan > bestScore) {
      bestScore = shoulderSpan;
      best = pose;
    }
  }

  return best || (faceCenter ? null : poseLandmarksList[0]);
}

function isPoseLandmarkVisible(pt) {
  if (!pt) return false;
  const vis = pt.visibility ?? 1;
  const pres = pt.presence ?? 1;
  return (
    vis >= 0.28 &&
    pres >= 0.28 &&
    pt.x >= -0.14 &&
    pt.x <= 1.14 &&
    pt.y >= -0.04 &&
    pt.y <= 0.99
  );
}

/**
 * Stricter visibility guard for body-pose wrists: PoseLandmarker often extrapolates
 * low-confidence or edge-clipped wrist guesses when a seated user's hands are down
 * out of view, so require clear in-frame wrist and elbow landmarks before placing a band.
 */
function isPoseWristVisible(wrist, elbow) {
  if (!wrist) return false;
  const wVis = wrist.visibility ?? 1;
  const wPres = wrist.presence ?? 1;
  if (
    wVis < 0.65 ||
    wPres < 0.65 ||
    wrist.x < 0.03 ||
    wrist.x > 0.97 ||
    wrist.y < 0.03 ||
    wrist.y > 0.93
  ) {
    return false;
  }
  if (!elbow) return false;
  const eVis = elbow.visibility ?? 1;
  const ePres = elbow.presence ?? 1;
  return (
    eVis >= 0.45 &&
    ePres >= 0.45 &&
    elbow.x >= -0.02 &&
    elbow.x <= 1.02 &&
    elbow.y >= -0.02 &&
    elbow.y <= 0.98
  );
}

// FaceMesh outer perimeter landmarks used to occlude necklaces strictly below the chin & jawline
const FACE_JAW_MASK_INDICES = [
  234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288,
  361, 323, 454, 356, 389, 251, 284, 332, 297, 338, 10, 109, 67, 103, 54, 21, 162, 127,
];

/**
 * Builds normalized (0..1) face & jawline perimeter points for SVG occlusion masking so
 * necklaces/chains never overlap the wearer's chin, cheeks, or face at any angle.
 */
export function buildFaceJawContour(
  faceLandmarks,
  { mediaW, mediaH, boxW, boxH, mirrored = false, objectFit = 'cover' } = {}
) {
  if (!faceLandmarks || faceLandmarks.length < 455) return null;
  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const pts = [];
  let sumX = 0;
  let sumY = 0;
  for (const idx of FACE_JAW_MASK_INDICES) {
    const lm = faceLandmarks[idx];
    if (!lm) continue;
    const mapped = mapPointToBox(lm, mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
    const nx = mapped.px / safeBoxW;
    const ny = mapped.py / safeBoxH;
    pts.push({ x: nx, y: ny, idx });
    sumX += nx;
    sumY += ny;
  }
  if (pts.length < 12) return null;
  const cx = sumX / pts.length;
  const cy = sumY / pts.length;
  return pts.map((p) => ({
    x: clamp(cx + (p.x - cx) * 1.045, 0, 1),
    y: clamp(
      cy + (p.y - cy) * (p.y > cy ? 1.03 : 1.06),
      0,
      1
    ),
  }));
}

/**
 * Computes collarbone/neck-base necklace placement anchored anatomically between
 * the lower head (face landmarks) and shoulder line (PoseLandmarker 11 & 12),
 * in isotropic pixel space so neck proportions stay consistent across all people
 * and screen sizes without dropping off the chest.
 */
export function computeNecklaceBodyAnchor(
  poseLandmarks,
  {
    faceLandmarks = null,
    mediaW,
    mediaH,
    boxW,
    boxH,
    mirrored = false,
    objectFit = 'cover',
    category = '',
  } = {}
) {
  if (!poseLandmarks || poseLandmarks.length < 13) return null;
  const p11 = poseLandmarks[11];
  const p12 = poseLandmarks[12];
  if (!isPoseLandmarkVisible(p11) || !isPoseLandmarkVisible(p12)) return null;

  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const b11 = mapPointToBox(p11, mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
  const b12 = mapPointToBox(p12, mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
  const sLeft = b11.px <= b12.px ? b11 : b12;
  const sRight = b11.px <= b12.px ? b12 : b11;

  const shoulderWidthPx = Math.max(24, Math.hypot(sRight.px - sLeft.px, sRight.py - sLeft.py));
  const shoulderMidPx = (sLeft.px + sRight.px) * 0.5;
  const shoulderMidPy = (sLeft.py + sRight.py) * 0.5;

  // Body roll follows torso shoulders cleanly with a small deadband so micro-jitter stays rock-still;
  // disable monocular Pose-Z yaw wobble so the necklace never floats off the chest plane.
  let bodyRoll = (Math.atan2(sRight.py - sLeft.py, sRight.px - sLeft.px) * 180) / Math.PI;
  if (bodyRoll > 90) bodyRoll -= 180;
  if (bodyRoll < -90) bodyRoll += 180;
  bodyRoll = clamp(bodyRoll, -34, 34);
  if (Math.abs(bodyRoll) < 2.8) bodyRoll = 0;
  else bodyRoll -= Math.sign(bodyRoll) * 2.8;

  const bodyYaw = 0;

  // Unit vector perpendicular to shoulder line pointing down the chest (pixel space)
  const sdx = (sRight.px - sLeft.px) / shoulderWidthPx;
  const sdy = (sRight.py - sLeft.py) / shoulderWidthPx;
  const chestDownX = -sdy;
  const chestDownY = sdx;

  const catLower = category.toLowerCase();
  const isLong = catLower.includes('haram') || catLower.includes('dollar');
  const isChoker = catLower.includes('choker');

  let anchorPx = shoulderMidPx;
  let anchorPy = shoulderMidPy;
  let neckWidthPx = shoulderWidthPx * 0.38;
  let yawOffset = 0;
  let faceYawDeg = bodyYaw;
  let faceJawContour = null;

  // Cross-validate that pose shoulders belong horizontally to the primary foreground face
  if (faceLandmarks && faceLandmarks.length >= 455) {
    const fLeftCheek = mapPointToBox(faceLandmarks[234], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
    const fRightCheek = mapPointToBox(faceLandmarks[454], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
    const fWidthPx = Math.max(20, Math.hypot(fRightCheek.px - fLeftCheek.px, fRightCheek.py - fLeftCheek.py));
    const neckCenterPx = (fLeftCheek.px + fRightCheek.px) * 0.5;
    if (Math.abs(shoulderMidPx - neckCenterPx) > fWidthPx * 1.45) {
      return null;
    }
    neckWidthPx = clamp(
      Math.max(neckWidthPx, fWidthPx * 0.98),
      fWidthPx * 0.9,
      fWidthPx * 1.08
    );

    const fNose = faceLandmarks[1]
      ? mapPointToBox(faceLandmarks[1], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit)
      : null;
    if (fNose) {
      const fSpanPx = Math.max(16, Math.abs(fRightCheek.px - fLeftCheek.px));
      const fMinPx = Math.min(fLeftCheek.px, fRightCheek.px);
      yawOffset = clamp((fNose.px - fMinPx) / fSpanPx - 0.5, -0.52, 0.52);
      faceYawDeg =
        Math.abs(yawOffset) < 0.09
          ? 0
          : clamp((yawOffset - Math.sign(yawOffset) * 0.09) * 42, -14, 14);
      if (Math.abs(yawOffset) > 0.09) {
        const effTurn = Math.abs(yawOffset) - 0.09;
        neckWidthPx *= Math.max(0.8, 1 - effTurn * 0.36);
      }
    }
    faceJawContour = buildFaceJawContour(faceLandmarks, {
      mediaW,
      mediaH,
      boxW: safeBoxW,
      boxH: safeBoxH,
      mirrored,
      objectFit,
    });
  }

  // Keep necklace position/rotation anchored to shoulders/torso (11/12), while blending
  // horizontal center toward the face/neck axis when face landmarks are present so 3/4 body turns
  // keep the necklace centered on the neck instead of drifting toward the closer shoulder.
  let neckBasePx = shoulderMidPx;
  if (faceLandmarks && faceLandmarks.length > 454) {
    const fCheekL = mapPointToBox(faceLandmarks[234], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
    const fCheekR = mapPointToBox(faceLandmarks[454], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
    const faceCenterPx = (fCheekL.px + fCheekR.px) * 0.5;
    if (Number.isFinite(faceCenterPx)) {
      neckBasePx =
        Math.abs(shoulderMidPx - faceCenterPx) > neckWidthPx * 0.45
          ? faceCenterPx
          : shoulderMidPx * 0.35 + faceCenterPx * 0.65;
    }
  }
  const chestDropRatio = isLong ? 0.21 : isChoker ? -0.02 : 0.008;
  const effTurnShift =
    Math.abs(yawOffset) > 0.09
      ? -(yawOffset - Math.sign(yawOffset) * 0.09) * neckWidthPx * 0.24
      : 0;
  if (isLong) {
    neckWidthPx *= 1.12;
  }
  anchorPx = neckBasePx + chestDownX * shoulderWidthPx * chestDropRatio + effTurnShift;
  anchorPy = shoulderMidPy + chestDownY * shoulderWidthPx * chestDropRatio;

  const neckRefUnit = (neckWidthPx / REF_STAGE_W) * 100;

  return {
    trackedLabel: 'Body & Collarbone Active',
    anchors: [
      {
        key: 'necklace',
        x: stagePct((anchorPx / safeBoxW) * 100),
        y: stagePct((anchorPy / safeBoxH) * 100),
        scale: clamp(neckRefUnit / 20.0, 0.05, 4),
        neckWidthPct: clamp((neckWidthPx / safeBoxW) * 100, 10, 64),
        rotation: bodyRoll,
        rotateX: 6,
        rotateY: faceYawDeg,
        yawOffset,
        faceJawContour,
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
    .filter((p) => isPoseWristVisible(p.wrist, p.elbow))
    .sort((a, b) => (b.wrist.visibility ?? 1) - (a.wrist.visibility ?? 1));

  if (visible.length === 0) return null;
  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const chosen = visible[0];
  const wrist = mapPointToBox(chosen.wrist, mediaW, mediaH, safeBoxW, safeBoxH, mirrored);
  const elbow = isPoseLandmarkVisible(chosen.elbow)
    ? mapPointToBox(chosen.elbow, mediaW, mediaH, safeBoxW, safeBoxH, mirrored)
    : { px: wrist.px, py: wrist.py + safeBoxH * 0.12, x: wrist.x, y: wrist.y + 12 };

  const forearmLenPx = Math.max(24, Math.hypot(wrist.px - elbow.px, wrist.py - elbow.py));
  const forearmRefUnit = (forearmLenPx / REF_STAGE_W) * 100;
  const angle =
    (Math.atan2(wrist.py - elbow.py, wrist.px - elbow.px) * 180) / Math.PI + 90;

  return {
    trackedLabel: 'Body Wrist Landmark Active',
    anchors: [
      {
        key: 'bracelet',
        x: stagePct(wrist.x),
        y: stagePct(wrist.y),
        scale: clamp(forearmRefUnit / 18, 0.28, 1.65),
        rotation: angle,
      },
    ],
  };
}

export function computeFaceAnchors(
  landmarks,
  zone,
  {
    mediaEl = null,
    mediaW,
    mediaH,
    boxW,
    boxH,
    mirrored = false,
    objectFit = 'cover',
    category = '',
    audience = '',
    poseLandmarks = null,
    noseSide = 'auto',
    analyzeEar = false,
  } = {}
) {
  // For necklaces, prioritize body/shoulder landmarks blended cleanly with face neck midline
  if (zone === 'necklace' && poseLandmarks) {
    const bodyNecklace = computeNecklaceBodyAnchor(poseLandmarks, {
      faceLandmarks: landmarks,
      mediaW,
      mediaH,
      boxW,
      boxH,
      mirrored,
      objectFit,
      category,
    });
    if (bodyNecklace) return bodyNecklace;
  }

  if (!landmarks || landmarks.length < 455) return null;

  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const toBox = (idx) =>
    mapPointToBox(landmarks[idx], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit);
  const toPctX = (px) => (px / safeBoxW) * 100;
  const toPctY = (py) => (py / safeBoxH) * 100;
  const pxDist = (a, b) => Math.hypot(b.px - a.px, b.py - a.py);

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

  // Compute all face geometry in isotropic pixel coordinates so aspect ratios & tilts never skew positions
  const faceWidthPx = Math.max(24, pxDist(leftCheek, rightCheek));
  const faceHeightPx = Math.max(30, pxDist(forehead, chin));
  const dxPx = rightEye.px - leftEye.px;
  const dyPx = rightEye.py - leftEye.py;
  let roll = (Math.atan2(dyPx, dxPx) * 180) / Math.PI;
  if (roll > 90) roll -= 180;
  if (roll < -90) roll += 180;

  const uxPx = (chin.px - forehead.px) / faceHeightPx;
  const uyPx = (chin.py - forehead.py) / faceHeightPx;

  // Estimate horizontal head yaw (-0.52 turned to one side, 0 centered, +0.52 other side) & pitch
  const faceSpanPx = Math.max(16, Math.abs(rightCheek.px - leftCheek.px));
  const faceMinPx = Math.min(leftCheek.px, rightCheek.px);
  const yawOffset = clamp((noseTip.px - faceMinPx) / faceSpanPx - 0.5, -0.52, 0.52);
  const eyeMidPy = (leftEye.py + rightEye.py) * 0.5;
  const pitchOffset = clamp((noseTip.py - eyeMidPy) / faceHeightPx - 0.32, -0.35, 0.35);
  const yawDeg = clamp(yawOffset * 52, -28, 28);
  const pitchDeg = clamp(pitchOffset * 28, -12, 12);

  // Pixel-consistent face size reference normalized to REF_STAGE_W (845px) so scaling stays identical
  // across small/large screens, responsive breakpoints, and near/far webcam distances.
  const neutralWidthPx = Math.max(faceWidthPx, faceHeightPx * 0.62);
  const faceScaleUnit = (neutralWidthPx / REF_STAGE_W) * 100;

  if (zone === 'earrings') {
    const earScale = clamp(faceScaleUnit / 38, 0.08, 3);
    const faceCenterPx = (leftCheek.px + rightCheek.px) * 0.5;
    const leftOutward = leftJaw.px < faceCenterPx ? -1 : 1;
    const rightOutward = rightJaw.px < faceCenterPx ? -1 : 1;

    // Eye-to-cheek lateral margin shrinks sharply on the far side even during a mild 10deg head turn
    const leftSideSpan = Math.max(1, Math.abs(leftEye.px - leftCheek.px));
    const rightSideSpan = Math.max(1, Math.abs(rightEye.px - rightCheek.px));
    const maxSideSpan = Math.max(leftSideSpan, rightSideSpan);

    const leftEarHidden =
      (leftJaw.px < faceCenterPx && yawOffset < -0.17) ||
      (leftJaw.px > faceCenterPx && yawOffset > 0.17) ||
      leftSideSpan < maxSideSpan * 0.56;
    const rightEarHidden =
      (rightJaw.px < faceCenterPx && yawOffset < -0.17) ||
      (rightJaw.px > faceCenterPx && yawOffset > 0.17) ||
      rightSideSpan < maxSideSpan * 0.56;

    // Anchor directly to pre-auricular earlobe crease landmarks (93/132 left, 323/361 right)
    // blended 60/40 so studs & earring posts consistently hit the lower fleshy earlobe center
    // across front-facing, tilted, and turned portraits of any face shape.
    const isRealSideLandmark = (pt, cheekPt) =>
      Boolean(
        pt &&
          Math.abs(pt.px - faceCenterPx) > faceSpanPx * 0.22 &&
          pxDist(pt, cheekPt) < faceHeightPx * 0.45
      );
    const left93 = landmarks[93] ? toBox(93) : null;
    const left132 = landmarks[132] ? toBox(132) : null;
    const right323 = landmarks[323] ? toBox(323) : null;
    const right361 = landmarks[361] ? toBox(361) : null;

    const hasLeftLobeLms = isRealSideLandmark(left93, leftCheek) && isRealSideLandmark(left132, leftCheek);
    const hasRightLobeLms = isRealSideLandmark(right323, rightCheek) && isRealSideLandmark(right361, rightCheek);

    const leftLobeBasePx = hasLeftLobeLms
      ? left93.px * 0.85 + left132.px * 0.15
      : leftCheek.px * 0.85 + leftJaw.px * 0.15;
    const leftLobeBasePy = hasLeftLobeLms
      ? left93.py * 0.6 + left132.py * 0.4
      : leftCheek.py * 0.5 + leftJaw.py * 0.5;
    const rightLobeBasePx = hasRightLobeLms
      ? right323.px * 0.85 + right361.px * 0.15
      : rightCheek.px * 0.85 + rightJaw.px * 0.15;
    const rightLobeBasePy = hasRightLobeLms
      ? right323.py * 0.6 + right361.py * 0.4
      : rightCheek.py * 0.5 + rightJaw.py * 0.5;

    const eyeSpan = Math.max(1, Math.hypot(dxPx, dyPx));
    const latAxisX = dxPx / eyeSpan;
    const latAxisY = dyPx / eyeSpan;
    const leftAxisSign = leftOutward * latAxisX >= 0 ? 1 : -1;
    const rightAxisSign = rightOutward * latAxisX >= 0 ? 1 : -1;

    // Sample the exposed earlobe's real pixel boundary from mediaEl when available
    // so wide/tucked lobes across different people and head turns center automatically.
    const measureEarlobeCenterOffset = (
      lobePx,
      lobePy,
      outDirX,
      outDirY,
      cheekPt,
      eyePt,
      geomDist
    ) => {
      const fallback = { offset: geomDist, lift: null };
      if (!mediaEl || !mediaW || !mediaH || typeof document === 'undefined') return fallback;
      const isVid =
        typeof mediaEl.videoWidth === 'number' &&
        mediaEl.readyState >= 2 &&
        mediaEl.videoWidth > 0;
      const isImg =
        typeof mediaEl.naturalWidth === 'number' &&
        mediaEl.complete &&
        mediaEl.naturalWidth > 0;
      if (!isVid && !isImg) return fallback;

      try {
        if (!earSampleCanvas) {
          earSampleCanvas = document.createElement('canvas');
          earSampleCtx = earSampleCanvas.getContext('2d', { willReadFrequently: true });
        }
        if (!earSampleCtx) return fallback;

        const { scale, renderedW, renderedH, offsetX, offsetY } = getMediaTransform(
          mediaW, mediaH, safeBoxW, safeBoxH, objectFit
        );

        const boxToSrc = (bx, by) => {
          const normX = (bx - offsetX) / renderedW;
          const normY = (by - offsetY) / renderedH;
          const rawNormX = mirrored ? 1 - normX : normX;
          return {
            sx: rawNormX * mediaW,
            sy: normY * mediaH,
          };
        };

        // Sample hairless upper cheekbone skin color (never beard/sideburn/hair)
        const skinBx = cheekPt.px * 0.62 + eyePt.px * 0.38;
        const skinBy = cheekPt.py * 0.68 + eyePt.py * 0.32;
        const skinSrc = boxToSrc(skinBx, skinBy);
        const refX0 = clamp(Math.round(skinSrc.sx - 3), 0, mediaW - 7);
        const refY0 = clamp(Math.round(skinSrc.sy - 3), 0, mediaH - 7);
        if (earSampleCanvas.width !== 7 || earSampleCanvas.height !== 7) {
          earSampleCanvas.width = 7;
          earSampleCanvas.height = 7;
        }
        earSampleCtx.drawImage(mediaEl, refX0, refY0, 7, 7, 0, 0, 7, 7);
        const refData = earSampleCtx.getImageData(0, 0, 7, 7).data;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        const refN = refData.length / 4;
        for (let i = 0; i < refData.length; i += 4) {
          sr += refData[i];
          sg += refData[i + 1];
          sb += refData[i + 2];
        }
        sr /= refN;
        sg /= refN;
        sb /= refN;
        const sLuma = 0.299 * sr + 0.587 * sg + 0.114 * sb;
        if (sLuma < 24) return fallback;

        // Crop small tight ROI covering earlobe outward scan up to 0.155 * neutralWidthPx
        const maxScan = neutralWidthPx * 0.155;
        const vertPad = Math.max(8, neutralWidthPx * 0.045);
        const pStart = boxToSrc(lobePx - outDirX * 4, lobePy - outDirY * 4);
        const pEnd = boxToSrc(lobePx + outDirX * maxScan, lobePy + outDirY * maxScan);
        const vPadSrc = vertPad / Math.max(0.05, scale);
        const sx0 = clamp(Math.floor(Math.min(pStart.sx, pEnd.sx) - vPadSrc), 0, mediaW - 2);
        const sx1 = clamp(Math.ceil(Math.max(pStart.sx, pEnd.sx) + vPadSrc), sx0 + 2, mediaW);
        const liftPadSrc = (neutralWidthPx * 0.13) / Math.max(0.05, scale);
        const sy0 = clamp(Math.floor(Math.min(pStart.sy, pEnd.sy) - Math.max(vPadSrc, liftPadSrc)), 0, mediaH - 2);
        const sy1 = clamp(Math.ceil(Math.max(pStart.sy, pEnd.sy) + vPadSrc), sy0 + 2, mediaH);
        const cropW = sx1 - sx0;
        const cropH = sy1 - sy0;
        const dw = clamp(cropW, 12, 72);
        const dh = clamp(cropH, 12, 72);
        if (earSampleCanvas.width !== dw || earSampleCanvas.height !== dh) {
          earSampleCanvas.width = dw;
          earSampleCanvas.height = dh;
        }
        earSampleCtx.drawImage(mediaEl, sx0, sy0, cropW, cropH, 0, 0, dw, dh);
        const roiData = earSampleCtx.getImageData(0, 0, dw, dh).data;

        const isSkinPixel = (bx, by) => {
          const sp = boxToSrc(bx, by);
          const lx = Math.round(((sp.sx - sx0) / cropW) * (dw - 1));
          const ly = Math.round(((sp.sy - sy0) / cropH) * (dh - 1));
          if (lx < 0 || lx >= dw || ly < 0 || ly >= dh) return false;
          const idx = (ly * dw + lx) * 4;
          const r = roiData[idx];
          const g = roiData[idx + 1];
          const b = roiData[idx + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const ratio = luma / Math.max(20, sLuma);
          const shadeScale = clamp(ratio, 0.45, 1.25);
          const chromaDiff = Math.hypot(r - sr * shadeScale, g - sg * shadeScale, b - sb * shadeScale);
          const rgbDist = Math.hypot(r - sr, g - sg, b - sb);
          if (ratio < 0.42 || (ratio > 1.38 && rgbDist > 36) || chromaDiff > 30 || rgbDist > 64) {
            return false;
          }
          return true;
        };

        const perpX = -outDirY;
        const perpY = outDirX;
        const rowSpread = clamp(neutralWidthPx * 0.018, 2.5, 6);
        const rowOffsets = [-rowSpread, -rowSpread * 0.5, 0, rowSpread * 0.5, rowSpread];
        const minRim = Math.max(5, neutralWidthPx * 0.048);
        const step = Math.max(1.1, maxScan / 44);
        let consecNonSkin = 0;
        let skinSteps = 0;
        let totalSteps = 0;
        let rimDist = -1;

        for (let d = 1.5; d <= maxScan; d += step) {
          const cx = lobePx + outDirX * d;
          const cy = lobePy + outDirY * d;
          let rowSkinCount = 0;
          for (const ro of rowOffsets) {
            if (isSkinPixel(cx + perpX * ro, cy + perpY * ro)) rowSkinCount++;
          }
          const hasSkin = rowSkinCount >= 2;
          totalSteps++;
          if (hasSkin) {
            skinSteps++;
            consecNonSkin = 0;
          } else if (d >= minRim) {
            consecNonSkin++;
            if (consecNonSkin >= 3) {
              rimDist = d - step * 2.2;
              break;
            }
          }
        }

        let offset = geomDist;
        if (rimDist > minRim && totalSteps >= 4 && skinSteps / totalSteps >= 0.35) {
          const centerOffset = rimDist * 0.46;
          offset = clamp(
            centerOffset,
            geomDist * 0.85,
            Math.min(neutralWidthPx * 0.11, geomDist * 1.75)
          );
        }

        // Ears end at different heights on different people. When there is background or hair at
        // the anchor, find the bottom edge of the lobe above it so the earring sits on the skin.
        const anchorX = lobePx + outDirX * offset;
        const anchorY = lobePy + outDirY * offset;
        const colSpread = Math.max(1.5, neutralWidthPx * 0.01);
        const isLobeRow = (up) => {
          let hits = 0;
          for (let k = -2; k <= 2; k++) {
            if (isSkinPixel(anchorX + (k * colSpread) / 2, anchorY - up)) hits++;
          }
          return hits >= 3;
        };
        const lobeDepth = neutralWidthPx * 0.035;
        const maxLift = neutralWidthPx * 0.085;
        const vStep = Math.max(0.5, neutralWidthPx * 0.003);
        let lift = 0;
        if (!isLobeRow(-lobeDepth) && !isLobeRow(-lobeDepth - vStep * 2)) {
          for (let up = -lobeDepth; up <= maxLift; up += vStep) {
            if (isLobeRow(up) && isLobeRow(up + vStep * 2) && isLobeRow(up + vStep * 4)) {
              lift = up + lobeDepth;
              break;
            }
          }
        }
        return { offset, lift };
      } catch {
        // Ignore CORS-tainted media frames silently and keep geometric fallback
      }
      return fallback;
    };

    // Calibrated geometric projection onto the fleshy earlobe center
    const yawEarBackPx = (outwardDir) => {
      const basePx = neutralWidthPx * 0.036;
      const absYaw = Math.abs(yawOffset);
      if (absYaw < 0.02) return basePx;
      const isFacingEar = outwardDir * yawOffset < 0;
      if (!isFacingEar) {
        return basePx * clamp(1 - absYaw / 0.17, 0.15, 1);
      }
      return basePx + neutralWidthPx * 0.122 * absYaw;
    };

    const isGentsSingleStud =
      /\b(gents?|men'?s?|male|boy'?s?)\b.*\b(stud|ear)\b|\b(stud|ear)\b.*\b(gents?|men'?s?|male|boy'?s?)\b/i.test(
        category
      ) ||
      (/\b(men|male|gents|boy)\b/i.test(`${category} ${audience}`) &&
        /\b(stud|ear)\b/i.test(category));

    let showLeftAnchor = !leftEarHidden;
    let showRightAnchor = !rightEarHidden;

    if (isGentsSingleStud) {
      // Never wear both side studs at once for gents:
      // - When turned to expose one ear, show only that ear's stud
      // - When front-facing (default), show only on the user's left ear (454 = rightAnchor)
      if (!leftEarHidden && rightEarHidden) {
        showLeftAnchor = true;
        showRightAnchor = false;
      } else if (!rightEarHidden && leftEarHidden) {
        showLeftAnchor = false;
        showRightAnchor = true;
      } else if (leftEarHidden && rightEarHidden) {
        showLeftAnchor = false;
        showRightAnchor = false;
      } else if (Math.abs(yawOffset) >= 0.09 && leftSideSpan > rightSideSpan * 1.25) {
        showLeftAnchor = true;
        showRightAnchor = false;
      } else {
        showLeftAnchor = false;
        showRightAnchor = true;
      }
    }

    const leftFacing = leftOutward * yawOffset < 0;
    const rightFacing = rightOutward * yawOffset < 0;
    const leftGeomDist = yawEarBackPx(leftOutward);
    const rightGeomDist = yawEarBackPx(rightOutward);
    const leftOutDirX = latAxisX * leftAxisSign;
    const leftOutDirY = latAxisY * leftAxisSign;
    const rightOutDirX = latAxisX * rightAxisSign;
    const rightOutDirY = latAxisY * rightAxisSign;

    const { offset: leftProjPx, lift: leftLiftPx } = showLeftAnchor
      ? measureEarlobeCenterOffset(
          leftLobeBasePx,
          leftLobeBasePy,
          leftOutDirX,
          leftOutDirY,
          leftCheek,
          leftEye,
          leftGeomDist
        )
      : { offset: leftGeomDist, lift: null };
    const { offset: rightProjPx, lift: rightLiftPx } = showRightAnchor
      ? measureEarlobeCenterOffset(
          rightLobeBasePx,
          rightLobeBasePy,
          rightOutDirX,
          rightOutDirY,
          rightCheek,
          rightEye,
          rightGeomDist
        )
      : { offset: rightGeomDist, lift: null };

    const leftAnchor = {
      key: 'ear-left',
      x: stagePct(toPctX(leftLobeBasePx + leftOutDirX * leftProjPx)),
      y: stagePct(toPctY(leftLobeBasePy + leftOutDirY * leftProjPx - (leftLiftPx || 0))),
      lobeLift: leftLiftPx === null ? null : toPctY(leftLiftPx),
      scale: earScale * (leftFacing ? 1 + Math.abs(yawOffset) * 0.08 : 1),
      rotation: roll * 0.35,
      rotateX: clamp(pitchDeg * 0.45, -8, 8),
      rotateY: yawDeg,
      opacity: showLeftAnchor ? 1 : 0,
    };
    const rightAnchor = {
      key: 'ear-right',
      x: stagePct(toPctX(rightLobeBasePx + rightOutDirX * rightProjPx)),
      y: stagePct(toPctY(rightLobeBasePy + rightOutDirY * rightProjPx - (rightLiftPx || 0))),
      lobeLift: rightLiftPx === null ? null : toPctY(rightLiftPx),
      scale: earScale * (rightFacing ? 1 + Math.abs(yawOffset) * 0.08 : 1),
      rotation: roll * 0.35,
      rotateX: clamp(pitchDeg * 0.45, -8, 8),
      rotateY: yawDeg,
      opacity: showRightAnchor ? 1 : 0,
    };

    // Describe each whole ear so earrings can also be placed above the lobe
    const describeEar = (anchor, side) => {
      const frame = buildEarFrame({
        ...side,
        noseBase: landmarks[2] ? toBox(2) : null,
        noseTip,
        leftCheek,
        rightCheek,
        faceUp: { x: -uxPx, y: -uyPx },
        neutralWidthPx,
        anchorScale: anchor.scale,
        boxW: safeBoxW,
        boxH: safeBoxH,
      });
      if (!analyzeEar || !anchor.opacity) return frame;
      return refineEarFrame(frame, {
        lobe: { px: (anchor.x / 100) * safeBoxW, py: (anchor.y / 100) * safeBoxH },
        neutralWidthPx,
        skinPoint: {
          px: side.cheek.px * 0.62 + side.eye.px * 0.38,
          py: side.cheek.py * 0.68 + side.eye.py * 0.32,
        },
        mediaEl,
        mediaW,
        mediaH,
        boxW: safeBoxW,
        boxH: safeBoxH,
        mirrored,
        objectFit,
      });
    };
    leftAnchor.ear = describeEar(leftAnchor, {
      attachLow: left93,
      attachHigh: landmarks[127] ? toBox(127) : null,
      brow: landmarks[105] ? toBox(105) : null,
      cheek: leftCheek,
      eye: leftEye,
      outDir: { x: leftOutDirX, y: leftOutDirY },
      outward: leftOutward,
      lobeOutPx: leftProjPx,
      lobeLiftPx: leftLiftPx,
    });
    rightAnchor.ear = describeEar(rightAnchor, {
      attachLow: right323,
      attachHigh: landmarks[356] ? toBox(356) : null,
      brow: landmarks[334] ? toBox(334) : null,
      cheek: rightCheek,
      eye: rightEye,
      outDir: { x: rightOutDirX, y: rightOutDirY },
      outward: rightOutward,
      lobeOutPx: rightProjPx,
      lobeLiftPx: rightLiftPx,
    });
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
        creaseA.px !== wingA.px &&
        pxDist(creaseA, wingA) < faceWidthPx * 0.22
        ? creaseA
        : null;

    // Opposite nostril landmarks (49 = alar wing, 48 = alar crease), falling back to mirrored across noseTip
    const rawWingB = landmarks[49] ? toBox(49) : null;
    const hasRealWingB =
      rawWingB &&
      Math.abs(rawWingB.px - wingA.px) > faceWidthPx * 0.08 &&
      pxDist(rawWingB, noseTip) < faceWidthPx * 0.45;
    const wingB = hasRealWingB
      ? rawWingB
      : { px: noseTip.px * 2 - wingA.px, py: wingA.py };

    const rawCreaseB = landmarks[48] ? toBox(48) : null;
    const validCreaseB =
      hasRealWingB &&
        rawCreaseB &&
        rawCreaseB.px !== wingB.px &&
        pxDist(rawCreaseB, wingB) < faceWidthPx * 0.22
        ? rawCreaseB
        : validCreaseA
          ? { px: noseTip.px * 2 - validCreaseA.px, py: validCreaseA.py }
          : null;

    const aIsLeft = wingA.px < noseTip.px;
    const leftWing = aIsLeft ? wingA : wingB;
    const leftCrease = aIsLeft ? validCreaseA : validCreaseB;
    const rightWing = aIsLeft ? wingB : wingA;
    const rightCrease = aIsLeft ? validCreaseB : validCreaseA;

    const absYaw = Math.abs(yawOffset);
    const leftSpan = Math.abs(leftWing.px - noseTip.px);
    const rightSpan = Math.abs(rightWing.px - noseTip.px);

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
    const tipPull = 0.24 * (1 - sideBlend) + 0.15 * sideBlend;
    const remaining = 1 - tipPull;
    const wingWeight = refCrease ? remaining * 0.64 : remaining;
    const creaseWeight = refCrease ? remaining * 0.36 : 0;

    const refPx = refCrease
      ? refWing.px * wingWeight + refCrease.px * creaseWeight + noseTip.px * tipPull
      : refWing.px * wingWeight + noseTip.px * tipPull;
    const upLiftPx = faceHeightPx * (0.011 + sideBlend * 0.008);
    const refPy =
      (refCrease ? refWing.py * 0.44 + refCrease.py * 0.56 : refWing.py) - upLiftPx;

    // Decompose reference nostril point along rolled face axes in isotropic pixels
    const rollRad = (roll * Math.PI) / 180;
    const ex = Math.cos(rollRad);
    const ey = Math.sin(rollRad);
    const nx = -ey;
    const ny = ex;
    const relPx = refPx - noseTip.px;
    const relPy = refPy - noseTip.py;
    const minLateralPx = faceWidthPx * 0.045;
    const refLateralMagPx = Math.max(minLateralPx, Math.abs(relPx * ex + relPy * ey));
    const refDownCompPx = relPx * nx + relPy * ny;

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

    const signedLateralPx = chosenSide === 'left' ? -refLateralMagPx : refLateralMagPx;
    const anchorPx = noseTip.px + ex * signedLateralPx + nx * refDownCompPx;
    const anchorPy = noseTip.py + ey * signedLateralPx + ny * refDownCompPx;
    const resolvedSide = chosenSide;

    return {
      trackedLabel: 'Nose Landmark Active',
      anchors: [
        {
          key: 'nosepin',
          x: stagePct(toPctX(anchorPx)),
          y: stagePct(toPctY(anchorPy)),
          scale: clamp(faceScaleUnit / 50, 0.03, 3),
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
    const metrics = analyzeForeheadGeometry(landmarks, {
      mediaEl,
      mediaW,
      mediaH,
      boxW: safeBoxW,
      boxH: safeBoxH,
      mirrored,
      objectFit,
    });

    let tikkaPx = forehead.px;
    let tikkaPy = forehead.py;
    let tikkaScale = clamp(faceScaleUnit / 34, 0.04, 3);
    let chainFlexPct = 104;
    let head = null;
    let tikkaAmbient = metrics?.ambientLight || null;
    let chainLengthPx = metrics?.chainLengthPx || faceHeightPx * 0.2;

    if (metrics?.hasForeheadMesh) {
      const {
        foreheadSpanPx,
        foreheadWidthPx,
        foreheadHeightPx,
        upFromBrowX,
        upFromBrowY,
        estimatedHairline,
      } = metrics;
      const lm10py = forehead.py;
      const browTo10Px = Math.max(14, foreheadSpanPx);

      // Pose the head in 3D and fit its profile to the hairline and hair top in the picture.
      // The pendant hangs from the hairline; the chain follows the profile back over the head.
      const glabella = toBox(9);
      const alongMidline = (mult) => ({
        px: glabella.px + upFromBrowX * metrics.browTo10Px * mult,
        py: glabella.py + upFromBrowY * metrics.browTo10Px * mult,
      });
      const withDepth = (idx) => {
        const p = toBox(idx);
        return { px: p.px, py: p.py, pz: (landmarks[idx].z || 0) * p.scaleFactor };
      };
      const fitted = buildHeadFrame({
        forehead: withDepth(10),
        chin: withDepth(152),
        leftCheek: withDepth(234),
        rightCheek: withDepth(454),
        noseTip: withDepth(1),
        hairline: alongMidline(estimatedHairline.hairlineMult ?? 1.02),
        hairTops: metrics.hairTopMults.map(alongMidline),
        foreheadWidthPx,
        partingShiftPx: (estimatedHairline.partingOffsetMult || 0) * metrics.browTo10Px,
      });
      tikkaPx = fitted.join.px;
      tikkaPy = fitted.join.py;

      // ── Scale ─────────────────────────────────────────────────────────────
      // Proportionate to forehead width, a little smaller on short foreheads
      const foreheadWidthUnit = (foreheadWidthPx / REF_STAGE_W) * 100;
      tikkaScale = clamp(
        (foreheadWidthUnit / 32) *
          clamp(Math.pow(foreheadHeightPx / (foreheadWidthPx * 0.33), 0.3), 0.8, 1.1),
        0.04,
        3
      );
      const { unitPx, ...frame } = fitted.frame;
      head = { ...frame, unitPct: toPctX(unitPx) };

      // ── Chain length of the flat fallback picture ─────────────────────────
      const pendantH = Math.max(14, 52 * tikkaScale);
      const belowLm10Px = Math.max(0, tikkaPy - lm10py);
      const chainReachPx =
        (browTo10Px + belowLm10Px) *
        (1 - clamp(pitchOffset * 0.85, -0.32, 0.32));
      chainLengthPx = chainReachPx * 0.88;
      chainFlexPct = Math.round(
        clamp((chainLengthPx / pendantH) * 100, 88, 200)
      );
    } else {
      // No forehead mesh fallback — place tikka 30% of face height above glabella.
      const glabellaFallback = landmarks[9]
        ? mapPointToBox(landmarks[9], mediaW, mediaH, safeBoxW, safeBoxH, mirrored, objectFit)
        : null;
      tikkaPx = forehead.px;
      tikkaPy = glabellaFallback
        ? glabellaFallback.py - faceHeightPx * 0.30
        : forehead.py + uyPx * faceHeightPx * 0.04;
    }

    return {
      trackedLabel: 'Forehead Landmark Active',
      anchors: [
        {
          key: 'maang-tikka',
          x: stagePct(toPctX(tikkaPx)),
          y: stagePct(toPctY(tikkaPy)),
          scale: tikkaScale,
          chainFlexPct,
          chainLengthPx,
          head,
          foreheadMetrics: metrics,
          ambientLight: tikkaAmbient,
          rotation: roll,
          rotateX: clamp(7 + pitchDeg * 0.55, 2, 18),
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
  const neckDrop = isLong ? 0.72 : isChoker ? 0.34 : 0.44;
  const longWidthMult = isLong ? 1.08 : 1;
  const effTurnShift =
    Math.abs(yawOffset) > 0.09
      ? -(yawOffset - Math.sign(yawOffset) * 0.09) * neutralWidthPx * 0.28
      : 0;
  const neckCenterPx = (leftCheek.px + rightCheek.px) * 0.5 + effTurnShift;
  const faceJawContour = buildFaceJawContour(landmarks, {
    mediaW,
    mediaH,
    boxW: safeBoxW,
    boxH: safeBoxH,
    mirrored,
    objectFit,
  });
  return {
    trackedLabel: 'Neckline Landmark Active',
    anchors: [
      {
        key: 'necklace',
        x: stagePct(toPctX(neckCenterPx)),
        y: stagePct(toPctY(chin.py + faceHeightPx * neckDrop)),
        scale: clamp((faceScaleUnit / 19.0) * longWidthMult, 0.05, 4),
        neckWidthPct: clamp(
          toPctX(
            neutralWidthPx *
              longWidthMult *
              (0.94 - Math.min(0.16, Math.max(0, Math.abs(yawOffset) - 0.09) * 0.35))
          ),
          10,
          68
        ),
        rotation: 0,
        rotateX: 6,
        rotateY: clamp(yawOffset * 28, -14, 14),
        yawOffset,
        faceJawContour,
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
    objectFit = 'cover',
  } = {}
) {
  if (!landmarks || landmarks.length < 21) return null;

  const finger =
    FINGER_OPTIONS.find((f) => f.id === fingerId) || FINGER_OPTIONS[0];

  const to3D = (idx) => {
    const pt = landmarks[idx];
    const mapped = mapPointToBox(pt, mediaW, mediaH, boxW, boxH, mirrored, objectFit);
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
    // 3D distance: the 2D one collapses when the hand turns sideways and would shrink the ring
    Math.hypot(adjMcp.tx - mcp.tx, adjMcp.ty - mcp.ty, adjMcp.tz - mcp.tz)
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
      { mediaW, mediaH, boxW, boxH, mirrored, objectFit }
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
    xPct: stagePct((centerPx / Math.max(1, boxW)) * 100),
    yPct: stagePct((centerPy / Math.max(1, boxH)) * 100),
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

/** Frame interval the smoothing gains are tuned for (30 fps webcam). */
const REF_FRAME_MS = 1000 / 30;

function frameRateGain(gain, dtMs) {
  if (gain >= 1) return 1;
  return 1 - Math.pow(1 - gain, clamp(dtMs || REF_FRAME_MS, 4, 120) / REF_FRAME_MS);
}

/**
 * Fraction of the remaining distance to travel this frame. Exactly 0 inside the deadband
 * (webcam noise cannot move the piece), then rises continuously with distance so there is
 * never a visible speed step, and reaches maxGain on deliberate movement (no lag).
 */
function followGain(distance, { dead, full, minGain, maxGain }, dtMs) {
  if (!(distance > dead)) return 0;
  const t = clamp((distance - dead) / Math.max(1e-6, full - dead), 0, 1);
  const gain = minGain + (maxGain - minGain) * t * (2 - t);
  // Soft deadband: pull toward the edge of the deadband, so motion starts from zero speed
  return frameRateGain(gain, dtMs) * (1 - dead / distance);
}

function angleBetweenDeg(a, b) {
  const na = normalize3(a);
  const nb = normalize3(b);
  return (Math.acos(clamp(na.x * nb.x + na.y * nb.y + na.z * nb.z, -1, 1)) * 180) / Math.PI;
}

const POSE_ROTATION_FOLLOW = { dead: 0.9, full: 24, minGain: 0.16, maxGain: 0.86 };

function followDirection(prev, next, dtMs, hintAxis = null) {
  const gain = followGain(angleBetweenDeg(prev, next), POSE_ROTATION_FOLLOW, dtMs);
  return gain === 0 ? prev : slerp3(prev, next, gain, hintAxis);
}

function followPosition(prev, next, radiusPx, dtMs) {
  const distance = Math.hypot(next.centerTx - prev.centerTx, next.centerTy - prev.centerTy);
  return followGain(
    distance,
    {
      dead: clamp(radiusPx * 0.03, 0.5, 1.4),
      full: Math.max(6, radiusPx * 0.2),
      minGain: 0.22,
      maxGain: 0.93,
    },
    dtMs
  );
}

/** Size is anatomical, so it follows slowly: skin-edge sampling noise must not make it pulse. */
function followSize(prev, next, dtMs) {
  const relDelta = Math.abs(next - prev) / Math.max(1, Math.abs(prev));
  return (
    prev +
    (next - prev) *
      followGain(relDelta, { dead: 0.04, full: 0.4, minGain: 0.1, maxGain: 0.55 }, dtMs)
  );
}

function followAmbient(prev, next, dtMs) {
  const t = frameRateGain(0.2, dtMs);
  const mix = (key) => prev[key] + (next[key] - prev[key]) * t;
  return { r: mix('r'), g: mix('g'), b: mix('b'), luminance: mix('luminance') };
}

/**
 * MediaPipe's Left/Right label can flicker for a few frames while a hand is edge-on. The
 * label decides which way the dorsal normal points, so a single wrong frame flips the
 * jewellery 180 degrees. Keep the current label until the other one persists.
 */
export function createHandednessStabilizer(switchFrames = 6) {
  let current = null;
  let challenger = 0;
  return {
    update(label) {
      if (!label || label === current) {
        challenger = 0;
      } else if (!current) {
        current = label;
      } else {
        challenger += 1;
        if (challenger >= switchFrames) {
          current = label;
          challenger = 0;
        }
      }
      return current;
    },
    reset() {
      current = null;
      challenger = 0;
    },
  };
}

export function smoothRingPose(prev, next, dtMs = REF_FRAME_MS) {
  if (!prev || prev.fingerId !== next.fingerId) return next;
  const gain = followPosition(prev, next, prev.fingerRadiusPx, dtMs);
  const lerp = (a, b) => a + (b - a) * gain;
  const isSide = Math.abs(next.dorsalNormal?.z ?? 1) < 0.78;
  const targetRadius = isSide
    ? Math.max(next.fingerRadiusPx, prev.fingerRadiusPx * 0.92)
    : next.fingerRadiusPx;
  const axis3D = followDirection(prev.axis3D, next.axis3D, dtMs);
  return {
    ...next,
    xPct: lerp(prev.xPct, next.xPct),
    yPct: lerp(prev.yPct, next.yPct),
    centerTx: lerp(prev.centerTx, next.centerTx),
    centerTy: lerp(prev.centerTy, next.centerTy),
    centerTz: 0,
    fingerRadiusPx: followSize(prev.fingerRadiusPx, targetRadius, dtMs),
    fingerLengthPx: followSize(prev.fingerLengthPx, next.fingerLengthPx, dtMs),
    axis3D,
    nextAxis3D: followDirection(prev.nextAxis3D, next.nextAxis3D, dtMs),
    dorsalNormal: followDirection(prev.dorsalNormal, next.dorsalNormal, dtMs, axis3D),
    ambient: followAmbient(prev.ambient, next.ambient, dtMs),
  };
}

/**
 * Splits the wrist pose into the tracked landmark position and the skin-edge correction
 * (sideways shift, width, depth) relative to the hand's size. The correction describes the
 * person's wrist, so smoothBraceletPose can average it over time without adding movement lag.
 */
function buildWristFit({
  landmarkCenter, centerPx, centerPy, perpPxX, perpPxY, refPx, widthPx, depthScale, reliable,
}) {
  const shiftPx =
    (centerPx - landmarkCenter.px) * perpPxX + (centerPy - landmarkCenter.py) * perpPxY;
  return {
    perpX: perpPxX,
    perpY: -perpPxY, // scene coordinates are y-up
    refPx,
    shiftRatio: shiftPx / refPx,
    widthRatio: widthPx / refPx,
    depthScale,
    reliable,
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
    objectFit = 'cover',
  } = {}
) {
  if (!landmarks || landmarks.length < 21) return null;

  const to3D = (idx) => {
    const pt = landmarks[idx];
    const mapped = mapPointToBox(pt, mediaW, mediaH, boxW, boxH, mirrored, objectFit);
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
    boxW * 0.44
  );
  const landmarkWristPx = wristWidthPx;

  // Check how front-facing vs side-facing the palm is so side-profile skin sampling
  // doesn't shrink the 3D bracelet's physical circumference.
  const palmSpan2D = Math.hypot(indexMcp.px - pinkyMcp.px, indexMcp.py - pinkyMcp.py);
  const facingFactor = clamp(palmSpan2D / Math.max(1, palmSpan3D), 0, 1);

  const isSideMode = facingFactor < 0.76;
  const sideBlend = clamp((0.76 - facingFactor) / 0.34, 0, 1);
  let wristDepthScale = 1 + 0.22 * sideBlend;

  let ambient = { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
  const perpPxX = -dir2DY;
  const perpPxY = dir2DX;
  const landmarkCenter = { px: centerPx, py: centerPy };
  let edgesReliable = false;
  if (mediaEl) {
    // Use chromaticity-aware skin edge sampling across ALL wrist views so uneven window lighting or shadows never cut wrist width short
    const sampled = sampleFingerWidthAndLight(
      mediaEl,
      centerPx,
      centerPy,
      perpPxX,
      perpPxY,
      wristWidthPx * (isSideMode ? 0.80 + 0.20 * facingFactor : 0.94 + 0.06 * facingFactor),
      {
        mediaW,
        mediaH,
        boxW,
        boxH,
        mirrored,
        objectFit,
        minScale: 0.55,
        maxScale: 2.50,
        chromaAware: true,
      }
    );
    if (sampled) {
      edgesReliable = !sampled.clipped;
      if (isSideMode) {
        // Solve analytically for Z depth scale so projected oblique/side ellipse width matches measured wrist span + snug wrap
        const targetSpanPx = sampled.widthPx * 0.96;
        const desiredRatio = targetSpanPx / Math.max(1, wristWidthPx);
        const xContrib = 1.055 * facingFactor;
        const sinFactor = Math.sqrt(Math.max(0.06, 1 - facingFactor * facingFactor));
        const neededDepth =
          desiredRatio > xContrib
            ? Math.sqrt(desiredRatio * desiredRatio - xContrib * xContrib) /
              (0.97 * sinFactor)
            : 1.0;
        const cappedDepth = clamp(neededDepth, 1.0, 1.62);
        wristDepthScale = 1 + (cappedDepth - 1) * sideBlend;
        // If even max depth scale cannot cover an unusually wide oblique/side wrist, widen base radius cleanly
        const projectedRatioAtCap = Math.hypot(xContrib, 0.97 * cappedDepth * sinFactor);
        if (desiredRatio > projectedRatioAtCap && projectedRatioAtCap > 0.1) {
          const radiusBoost = clamp(desiredRatio / projectedRatioAtCap, 1.0, 1.65);
          wristWidthPx = clamp(
            wristWidthPx * (1 + (radiusBoost - 1) * sideBlend),
            20,
            boxW * 0.52
          );
        }
      } else {
        // Front/Back View: adapt strongly (94%) to each person's real detected wrist pixels (outerRx=1.055 adds snug cuff clearance)
        const targetFrontWidth = sampled.widthPx * 0.96;
        const sampleWeight = 0.94;
        wristWidthPx = clamp(
          wristWidthPx * (1 - sampleWeight) + targetFrontWidth * sampleWeight,
          Math.max(18, landmarkWristPx * 0.50),
          Math.min(boxW * 0.56, Math.max(palmLen3D * 1.85, landmarkWristPx * 2.20))
        );
      }
      // Recenter directly between detected left & right wrist skin boundaries across all views
      if (sampled.centerShiftPx) {
        const shiftGain = 0.96 + 0.04 * sideBlend;
        centerPx += perpPxX * sampled.centerShiftPx * shiftGain;
        centerPy += perpPxY * sampled.centerShiftPx * shiftGain;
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
    xPct: stagePct((centerPx / Math.max(1, boxW)) * 100),
    yPct: stagePct((centerPy / Math.max(1, boxH)) * 100),
    centerTx,
    centerTy,
    centerTz: 0,
    wristWidthPx: Math.round(wristWidthPx),
    wristDepthScale,
    wristFit: buildWristFit({
      landmarkCenter, centerPx, centerPy, perpPxX, perpPxY,
      refPx: landmarkWristPx, widthPx: wristWidthPx, depthScale: wristDepthScale, reliable: edgesReliable,
    }),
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
  { mediaEl = null, mediaW = 1280, mediaH = 720, boxW = 1280, boxH = 720, mirrored = false, objectFit = 'cover', limbs = null } = {}
) {
  if (!poseLandmarks || poseLandmarks.length < 17) return null;
  // `limbs` lets the same fit be used for ankles (knee -> ankle)
  const pairs = limbs || [
    { elbow: poseLandmarks[13], wrist: poseLandmarks[15] },
    { elbow: poseLandmarks[14], wrist: poseLandmarks[16] },
  ];
  const visible = pairs
    .filter((p) => (limbs ? isPoseLandmarkVisible(p.wrist) : isPoseWristVisible(p.wrist, p.elbow)))
    .sort((a, b) => (b.wrist.visibility ?? 1) - (a.wrist.visibility ?? 1));
  if (visible.length === 0) return null;

  const chosen = visible[0];
  const wPt = mapPointToBox(chosen.wrist, mediaW, mediaH, boxW, boxH, mirrored, objectFit);
  const ePt = isPoseLandmarkVisible(chosen.elbow)
    ? mapPointToBox(chosen.elbow, mediaW, mediaH, boxW, boxH, mirrored, objectFit)
    : { px: wPt.px, py: wPt.py + 80, scaleFactor: wPt.scaleFactor };

  const forearmPx = Math.max(40, Math.hypot(wPt.px - ePt.px, wPt.py - ePt.py));
  const dir2DX = (wPt.px - ePt.px) / forearmPx;
  const dir2DY = (wPt.py - ePt.py) / forearmPx;
  let centerPx = wPt.px - dir2DX * forearmPx * 0.06;
  let centerPy = wPt.py - dir2DY * forearmPx * 0.06;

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

  const perpPxX = -dir2DY;
  const perpPxY = dir2DX;
  let wristWidthPx = clamp(forearmPx * 0.28, 24, boxW * 0.30);
  let wristDepthScale = 1.22;
  const landmarkCenter = { px: centerPx, py: centerPy };
  const landmarkWristPx = wristWidthPx;
  let edgesReliable = false;
  let ambient = { r: 0.92, g: 0.88, b: 0.84, luminance: 0.72 };
  if (mediaEl) {
    const sampled = sampleFingerWidthAndLight(
      mediaEl,
      centerPx,
      centerPy,
      perpPxX,
      perpPxY,
      wristWidthPx,
      { mediaW, mediaH, boxW, boxH, mirrored, objectFit, minScale: 0.55, maxScale: 2.50, chromaAware: true }
    );
    if (sampled) {
      edgesReliable = !sampled.clipped;
      wristWidthPx = clamp(wristWidthPx * 0.12 + sampled.widthPx * 0.96 * 0.88, 18, boxW * 0.52);
      wristDepthScale = clamp(sampled.widthPx / Math.max(1, wristWidthPx * 0.72), 1.0, 1.55);
      if (sampled.centerShiftPx) {
        centerPx += perpPxX * sampled.centerShiftPx;
        centerPy += perpPxY * sampled.centerShiftPx;
      }
      ambient = sampled.ambient;
    }
  }

  return {
    zone: 'bracelet',
    trackedLabel: `Body Wrist 3D (${Math.round(wristWidthPx)}px)`,
    xPct: stagePct((centerPx / Math.max(1, boxW)) * 100),
    yPct: stagePct((centerPy / Math.max(1, boxH)) * 100),
    centerTx: centerPx - boxW / 2,
    centerTy: -(centerPy - boxH / 2),
    centerTz: 0,
    wristWidthPx: Math.round(wristWidthPx),
    wristDepthScale,
    wristFit: buildWristFit({
      landmarkCenter, centerPx, centerPy, perpPxX, perpPxY,
      refPx: landmarkWristPx, widthPx: wristWidthPx, depthScale: wristDepthScale, reliable: edgesReliable,
    }),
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

/** One bracelet/bangle pose per visible wrist from body landmarks. */
export function computePoseBracelet3DPoses(poseLandmarks, options = {}) {
  if (!poseLandmarks || poseLandmarks.length < 17) return [];
  return [
    { side: 'left', elbow: poseLandmarks[13], wrist: poseLandmarks[15] },
    { side: 'right', elbow: poseLandmarks[14], wrist: poseLandmarks[16] },
  ].flatMap((limb) => {
    const pose = isPoseWristVisible(limb.wrist, limb.elbow)
      ? computePoseBracelet3DPose(poseLandmarks, { ...options, limbs: [limb] })
      : null;
    return pose ? [{ ...pose, side: limb.side }] : [];
  });
}

/** One anklet pose per visible ankle, worn just above the ankle bone. */
export function computeAnklet3DPoses(poseLandmarks, options = {}) {
  if (!poseLandmarks || poseLandmarks.length < 29) return [];
  return [
    { side: 'left', elbow: poseLandmarks[25], wrist: poseLandmarks[27] },
    { side: 'right', elbow: poseLandmarks[26], wrist: poseLandmarks[28] },
  ].flatMap((limb) => {
    const pose = isPoseLandmarkVisible(limb.elbow)
      ? computePoseBracelet3DPose(poseLandmarks, { ...options, limbs: [limb] })
      : null;
    return pose
      ? [{ ...pose, zone: 'anklet', side: limb.side, limbLabel: 'Ankle', trackedLabel: `Ankle 3D (${pose.wristWidthPx}px)` }]
      : [];
  });
}

/** Waist belt (ottiyanam): level, width and tilt from the shoulders and hips. */
export function computeWaistAnchor(
  poseLandmarks,
  { mediaW, mediaH, boxW, boxH, mirrored = false, objectFit = 'cover' } = {}
) {
  if (!poseLandmarks || poseLandmarks.length < 25) return null;
  const points = [11, 12, 23, 24].map((i) => poseLandmarks[i]);
  if (!points.every(isPoseLandmarkVisible)) return null;
  const [s1, s2, h1, h2] = points.map((p) =>
    mapPointToBox(p, mediaW, mediaH, boxW, boxH, mirrored, objectFit)
  );
  const mid = (a, b) => ({ px: (a.px + b.px) / 2, py: (a.py + b.py) / 2 });
  const shoulders = mid(s1, s2);
  const hips = mid(h1, h2);
  const torsoPx = Math.hypot(hips.px - shoulders.px, hips.py - shoulders.py);
  if (torsoPx < 12) return null;
  const shoulderPx = Math.hypot(s1.px - s2.px, s1.py - s2.py);
  const hipPx = Math.hypot(h1.px - h2.px, h1.py - h2.py);
  // The model marks joints, which lie inside the body; the outline is wider
  const waistPx = Math.max(shoulderPx * 0.8, hipPx * 1.42, torsoPx * 0.3);
  const [l, r] = h1.px <= h2.px ? [h1, h2] : [h2, h1];
  const level = 0.74;
  return {
    trackedLabel: 'Waist Landmark Active',
    anchors: [
      {
        key: 'waist',
        x: ((shoulders.px + (hips.px - shoulders.px) * level) / boxW) * 100,
        y: ((shoulders.py + (hips.py - shoulders.py) * level) / boxH) * 100,
        scale: waistPx / WAIST_ART_WIDTH_PX,
        rotation: clamp((Math.atan2(r.py - l.py, r.px - l.px) * 180) / Math.PI, -35, 35),
        rotateX: 0,
        rotateY: 0,
        opacity: 1,
      },
    ],
  };
}

function slerp3(a, b, t, hintAxis = null) {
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
    // Opposite directions have no unique path: turn around the finger/wrist axis when known,
    // because any other path passes through the axis itself and would collapse the 3D basis
    const ortho = Math.abs(na.x) < 0.8 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const useHint = hintAxis && Math.abs(na.x * hintAxis.x + na.y * hintAxis.y + na.z * hintAxis.z) < 0.9;
    const perp = normalize3(cross3(useHint ? hintAxis : ortho, na));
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

const WRIST_FIT_SAMPLES = 11;
const BRACELET_SETTLE_FRAMES = 8;
// A small move must persist this long to release the hold; one bad detection must not
const BRACELET_RELEASE_FRAMES = 3;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Skin edges are re-detected on every frame and jump by several pixels, or fail outright when
 * the background resembles skin. Use the median of recent reliable detections, eased slowly.
 */
function smoothWristFit(prevFit, nextFit, dtMs) {
  const sample = [nextFit.shiftRatio, nextFit.widthRatio, nextFit.depthScale];
  const history = prevFit.history || [
    [prevFit.shiftRatio, prevFit.widthRatio, prevFit.depthScale],
  ];
  const samples =
    nextFit.reliable || !prevFit.reliable
      ? [...history, sample].slice(-WRIST_FIT_SAMPLES)
      : history;
  const ease = frameRateGain(0.2, dtMs);
  const settle = (from, idx) => from + (median(samples.map((v) => v[idx])) - from) * ease;
  return {
    ...nextFit,
    reliable: nextFit.reliable || prevFit.reliable,
    history: samples,
    refPx: followSize(prevFit.refPx, nextFit.refPx, dtMs),
    shiftRatio: settle(prevFit.shiftRatio, 0),
    widthRatio: settle(prevFit.widthRatio, 1),
    depthScale: settle(prevFit.depthScale, 2),
  };
}

export function smoothBraceletPose(prev, next, dtMs = REF_FRAME_MS) {
  if (!prev) return next;

  // Re-apply the time-averaged wrist fit to this frame's landmark position
  let target = next;
  let wristFit = next.wristFit;
  const sameSource = (prev.handedness === 'Body') === (next.handedness === 'Body');
  if (prev.wristFit && next.wristFit && sameSource) {
    wristFit = smoothWristFit(prev.wristFit, next.wristFit, dtMs);
    const raw = next.wristFit;
    const deltaShift = wristFit.shiftRatio * wristFit.refPx - raw.shiftRatio * raw.refPx;
    target = {
      ...next,
      centerTx: next.centerTx + raw.perpX * deltaShift,
      centerTy: next.centerTy + raw.perpY * deltaShift,
      fingerRadiusPx: wristFit.widthRatio * wristFit.refPx * 0.5,
      wristDepthScale: wristFit.depthScale,
    };
  }

  // Once the wrist has come to rest, hold the bracelet completely still until it clearly moves
  const holdPx = clamp(prev.fingerRadiusPx * 0.085, 1.6, 7);
  const motion = Math.max(
    Math.hypot(target.centerTx - prev.centerTx, target.centerTy - prev.centerTy) / holdPx,
    angleBetweenDeg(prev.axis3D, target.axis3D) / 3.5,
    angleBetweenDeg(prev.dorsalNormal, target.dorsalNormal) / 5,
    Math.abs(target.fingerRadiusPx / Math.max(1, prev.fingerRadiusPx) - 1) / 0.07
  );
  const settled = prev.settledFrames ?? 0;
  const movingFrames = motion > 1 ? (prev.movingFrames ?? 0) + 1 : 0;
  const released = motion > 2.2 || movingFrames >= BRACELET_RELEASE_FRAMES;
  if (settled >= BRACELET_SETTLE_FRAMES && !released) {
    return {
      ...prev,
      movingFrames,
      wristFit,
      ambient: followAmbient(prev.ambient, next.ambient, dtMs),
    };
  }

  const gain = followPosition(prev, target, prev.fingerRadiusPx, dtMs);
  const lerp = (a, b) => a + (b - a) * gain;
  const axis3D = followDirection(prev.axis3D, target.axis3D, dtMs);
  const dorsalNormal = followDirection(prev.dorsalNormal, target.dorsalNormal, dtMs, axis3D);
  const yawDeg = (Math.atan2(dorsalNormal.x, dorsalNormal.z) * 180) / Math.PI;
  const absYaw = Math.abs(yawDeg);
  const sideLabel =
    absYaw < 38 ? 'Front' : absYaw > 142 ? 'Back' : yawDeg > 0 ? 'Right Side' : 'Left Side';
  const fingerRadiusPx = followSize(prev.fingerRadiusPx, target.fingerRadiusPx, dtMs);
  const wristWidthPx = Math.round(fingerRadiusPx * 2);

  return {
    ...next,
    trackedLabel: next.limbLabel
      ? `${next.limbLabel} 3D (${wristWidthPx}px)`
      : `Wrist 3D · ${sideLabel} (${wristWidthPx}px)`,
    xPct: lerp(prev.xPct, next.xPct),
    yPct: lerp(prev.yPct, next.yPct),
    centerTx: lerp(prev.centerTx, target.centerTx),
    centerTy: lerp(prev.centerTy, target.centerTy),
    centerTz: 0,
    wristWidthPx,
    wristDepthScale: followSize(prev.wristDepthScale ?? 1, target.wristDepthScale ?? 1, dtMs),
    wristYawDeg: yawDeg,
    wristFit,
    settledFrames: motion <= 0.8 ? Math.min(settled, BRACELET_SETTLE_FRAMES) + 1 : 0,
    fingerRadiusPx,
    fingerLengthPx: followSize(prev.fingerLengthPx, next.fingerLengthPx, dtMs),
    axis3D,
    nextAxis3D: null,
    dorsalNormal,
    ambient: followAmbient(prev.ambient, next.ambient, dtMs),
  };
}

/**
 * Detection takes a frame or two, so during a fast sweep the jewellery would trail the wrist.
 * Leads the position by that delay. The lead is zero while the wrist is still or moving slowly,
 * so it can never add jitter.
 */
export function createWristMotionPredictor({ leadMs = 45 } = {}) {
  let last = null;
  let vx = 0;
  let vy = 0;
  const reset = () => {
    last = null;
    vx = 0;
    vy = 0;
  };
  return {
    reset,
    update(pose, dtMs = REF_FRAME_MS) {
      if (!pose) {
        reset();
        return pose;
      }
      const dt = clamp(dtMs || REF_FRAME_MS, 4, 200);
      const radius = Math.max(8, pose.fingerRadiusPx);
      if (last) {
        const dx = pose.centerTx - last.x;
        const dy = pose.centerTy - last.y;
        if (Math.hypot(dx, dy) > radius * 3) {
          // Another hand was picked up: this is not a movement
          vx = 0;
          vy = 0;
        } else {
          const ease = frameRateGain(0.5, dt);
          vx += (dx / dt - vx) * ease;
          vy += (dy / dt - vy) * ease;
          // Brake at once when the hand slows down, or the bangle would slide past the wrist
          const ahead = Math.hypot(vx, vy);
          const now = ahead > 0 ? Math.max(0, (dx * vx + dy * vy) / (dt * ahead)) : 0;
          if (now < ahead) {
            vx *= now / ahead;
            vy *= now / ahead;
          }
        }
      }
      last = { x: pose.centerTx, y: pose.centerTy };
      const speed = (Math.hypot(vx, vy) * 1000) / radius; // wrist half-widths per second
      const t = clamp((speed - 0.8) / 2.2, 0, 1);
      if (t === 0) return pose;
      const reach = Math.hypot(vx, vy) * leadMs;
      const lead = leadMs * t * t * (3 - 2 * t) * Math.min(1, (radius * 0.5) / reach);
      return { ...pose, centerTx: pose.centerTx + vx * lead, centerTy: pose.centerTy + vy * lead };
    },
  };
}

export function computeHandAnchors(
  landmarks,
  zone,
  { mediaW, mediaH, boxW, boxH, mirrored = false } = {}
) {
  if (!landmarks || landmarks.length < 21) return null;

  const safeBoxW = Math.max(1, boxW || 1280);
  const safeBoxH = Math.max(1, boxH || 720);
  const toBox = (idx) =>
    mapPointToBox(landmarks[idx], mediaW, mediaH, safeBoxW, safeBoxH, mirrored);
  const pxDist = (a, b) => Math.hypot(b.px - a.px, b.py - a.py);

  const wrist = toBox(0);
  const indexMcp = toBox(5);
  const middleMcp = toBox(9);
  const ringMcp = toBox(13);
  const ringPip = toBox(14);
  const pinkyMcp = toBox(17);

  if (zone === 'ring') {
    const knuckleSpanPx = Math.max(18, pxDist(middleMcp, ringMcp));
    const knuckleUnit = (knuckleSpanPx / REF_STAGE_W) * 100;
    const fx = ringPip.px - ringMcp.px;
    const fy = ringPip.py - ringMcp.py;
    const angle = (Math.atan2(fy, fx) * 180) / Math.PI + 90;
    return {
      trackedLabel: 'Ring Finger Landmark Active',
      anchors: [
        {
          key: 'ring',
          x: stagePct(ringMcp.x * 0.56 + ringPip.x * 0.44),
          y: stagePct(ringMcp.y * 0.56 + ringPip.y * 0.44),
          scale: clamp(knuckleUnit / 4.2, 0.25, 1.35),
          rotation: angle,
        },
      ],
    };
  }

  const palmSpanPx = Math.max(28, pxDist(indexMcp, pinkyMcp));
  const palmUnit = (palmSpanPx / REF_STAGE_W) * 100;
  const wxPx = middleMcp.px - wrist.px;
  const wyPx = middleMcp.py - wrist.py;
  const angle = (Math.atan2(wyPx, wxPx) * 180) / Math.PI + 90;
  return {
    trackedLabel: 'Wrist Landmark Active',
    anchors: [
      {
        key: 'bracelet',
        x: stagePct(((wrist.px - wxPx * 0.14) / safeBoxW) * 100),
        y: stagePct(((wrist.py - wyPx * 0.14) / safeBoxH) * 100),
        scale: clamp(palmUnit / 10, 0.28, 1.65),
        rotation: angle,
      },
    ],
  };
}

// Positions are % of the stage, angles are degrees, scale is relative.
// Torso landmarks are noisier than the face mesh, so necklaces get a wider deadband.
const FACE_ANCHOR_FOLLOW = {
  move: { dead: 0.1, full: 1.3, minGain: 0.2, maxGain: 0.94 },
  scale: { dead: 0.012, full: 0.25, minGain: 0.08, maxGain: 0.5 },
  angle: { dead: 0.6, full: 14, minGain: 0.12, maxGain: 0.7 },
};
// The hairline is measured from pixels, so it wobbles more than mesh landmarks
const TIKKA_ANCHOR_FOLLOW = {
  ...FACE_ANCHOR_FOLLOW,
  move: { dead: 0.3, full: 1.6, minGain: 0.14, maxGain: 0.94 },
};
const SETTLE_FRAMES = 10;
const NECKLACE_ANCHOR_FOLLOW = {
  // Shoulders wobble slowly even on a still person: once settled, hold until a clearly larger move
  move: { dead: 0.4, hold: 1.2, full: 2.4, minGain: 0.12, maxGain: 0.9 },
  scale: { dead: 0.03, full: 0.3, minGain: 0.08, maxGain: 0.4 },
  angle: { dead: 1.5, full: 16, minGain: 0.1, maxGain: 0.6 },
};

/**
 * Head turns hover around the ear visibility threshold, which made earrings blink. Average the
 * raw visibility and only switch once it is clearly on one side.
 */
function smoothVisibility(prev, next, dtMs) {
  const target = next.opacity ?? 1;
  const shown = prev.opacity ?? 1;
  const before = prev.visibility ?? shown;
  const visibility = before + (target - before) * frameRateGain(0.3, dtMs);
  return { visibility, opacity: shown > 0 ? (visibility < 0.35 ? 0 : 1) : visibility > 0.65 ? 1 : 0 };
}

export function smoothAnchors(prevAnchors, nextAnchors, dtMs = REF_FRAME_MS) {
  if (!prevAnchors || prevAnchors.length !== nextAnchors.length) {
    return nextAnchors;
  }
  return nextAnchors.map((next, idx) => {
    const prev = prevAnchors[idx];
    if (!prev || prev.key !== next.key) return next;
    const follow =
      next.key === 'necklace'
        ? NECKLACE_ANCHOR_FOLLOW
        : next.key === 'maang-tikka'
          ? TIKKA_ANCHOR_FOLLOW
          : FACE_ANCHOR_FOLLOW;

    // The lobe edge is measured from pixels, so ease it slowly instead of letting it wobble
    let lobeLift;
    let targetY = next.y;
    if (next.lobeLift !== undefined) {
      const measured = next.lobeLift ?? prev.lobeLift ?? null;
      lobeLift =
        measured === null || prev.lobeLift == null
          ? measured
          : prev.lobeLift + (measured - prev.lobeLift) * frameRateGain(0.1, dtMs);
      targetY = next.y + (next.lobeLift || 0) - (lobeLift || 0);
    }

    const dx = next.x - prev.x;
    const dy = targetY - prev.y;
    const distance = Math.hypot(dx, dy);
    let settledFrames;
    let moveGain;
    if (follow.move.hold) {
      const wasSettled = prev.settledFrames ?? SETTLE_FRAMES;
      const holding = wasSettled >= SETTLE_FRAMES && distance <= follow.move.hold;
      const calm = distance <= follow.move.hold * 0.6;
      settledFrames = holding ? wasSettled : calm ? wasSettled + 1 : 0;
      moveGain = holding ? 0 : followGain(distance, follow.move, dtMs);
    } else {
      moveGain = followGain(distance, follow.move, dtMs);
    }

    const prevScale = prev.scale ?? 1;
    const nextScale = next.scale ?? prevScale;
    const scaleGain = followGain(
      Math.abs(nextScale - prevScale) / Math.max(0.05, prevScale),
      follow.scale,
      dtMs
    );
    const followAngle = (from, to) =>
      from + (to - from) * followGain(Math.abs(to - from), follow.angle, dtMs);

    const smoothed = {
      ...next,
      ...smoothVisibility(prev, next, dtMs),
      x: prev.x + dx * moveGain,
      y: prev.y + dy * moveGain,
      scale: prevScale + (nextScale - prevScale) * scaleGain,
      rotation: followAngle(prev.rotation ?? 0, next.rotation ?? 0),
      rotateX: followAngle(prev.rotateX ?? 0, next.rotateX ?? 0),
      rotateY: followAngle(prev.rotateY ?? 0, next.rotateY ?? 0),
      ambientLight: next.ambientLight || null,
    };
    if (lobeLift !== undefined) smoothed.lobeLift = lobeLift;
    if (next.head) {
      smoothed.head = smoothHeadFrame(prev.head, next.head, {
        slowGain: frameRateGain(0.1, dtMs),
        getAngleGain: (deg) => followGain(deg, follow.angle, dtMs),
      });
      if (prev.head) {
        const from = prev.head.unitPct;
        const change = Math.abs(next.head.unitPct - from) / from;
        smoothed.head.unitPct =
          from + (next.head.unitPct - from) * followGain(change, follow.scale, dtMs);
      }
    }
    if (next.ear) {
      smoothed.ear = smoothEarFrame(prev.ear, next.ear, {
        slowGain: frameRateGain(0.1, dtMs),
        getAngleGain: (deg) => followGain(deg, follow.angle, dtMs),
      });
    }
    if (settledFrames !== undefined) smoothed.settledFrames = settledFrames;
    if (next.key === 'necklace') {
      const prevYaw = prev.yawOffset ?? 0;
      smoothed.yawOffset =
        prevYaw + ((next.yawOffset ?? prevYaw) - prevYaw) * frameRateGain(0.32, dtMs);
      smoothed.faceJawContour = next.faceJawContour || prev.faceJawContour || null;
    }
    if (next.chainFlexPct !== undefined && prev.chainFlexPct !== undefined) {
      smoothed.chainFlexPct = followSize(prev.chainFlexPct, next.chainFlexPct, dtMs);
    }
    // The shadow direction is the only light value drawn; keep it from flickering with exposure
    if (prev.ambientLight && next.ambientLight) {
      const from = prev.ambientLight.shadowOffsetX ?? 0;
      smoothed.ambientLight = {
        ...next.ambientLight,
        shadowOffsetX:
          from + ((next.ambientLight.shadowOffsetX ?? 0) - from) * frameRateGain(0.1, dtMs),
      };
    }
    return smoothed;
  });
}
