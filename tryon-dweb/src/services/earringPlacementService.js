import {
  LOBE_V,
  getEarringPlacement,
  normalizeEarringStack,
} from '../data/earringPlacements';

/*
 * MediaPipe's face mesh ends just in front of the ear, so the ear is modelled per person:
 *   1. its position, tilt and height come from mesh points beside the ear, the brow and the nose
 *   2. its visible depth comes from how far the head is turned
 *   3. where the ear is visible, its real outer rim and top are measured in the picture
 * All lengths are shares of the face width, so they hold at any distance and screen size.
 */
const FACE_WIDTH_MM = 145;
const EAR_HEIGHT = 0.425; // about 62 mm
const EAR_DEPTH = 0.235; // about 34 mm
const EAR_FLARE_DEG = 25; // angle between the ear and the side of the head
// Outer rim at these heights, relative to the deepest part of the ear
const RIM_ROWS = [0.1, 0.3, 0.5, 0.7, 0.88];
const RIM_SHAPE = [0.62, 0.74, 0.88, 1, 0.92];
const RAD = Math.PI / 180;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dot = (ax, ay, bx, by) => ax * bx + ay * by;

function interpolateRows(values, v) {
  if (v <= RIM_ROWS[0]) return values[0];
  for (let i = 1; i < RIM_ROWS.length; i++) {
    if (v <= RIM_ROWS[i]) {
      const t = (v - RIM_ROWS[i - 1]) / (RIM_ROWS[i] - RIM_ROWS[i - 1]);
      return values[i - 1] + (values[i] - values[i - 1]) * t;
    }
  }
  return values[values.length - 1];
}

function fillRatios(ratios) {
  const known = (ratios || []).filter((r) => r != null).sort((a, b) => a - b);
  // One readable row is not enough evidence to reshape the whole ear
  if (known.length < 2) return RIM_ROWS.map(() => 1);
  const median = known[Math.floor(known.length / 2)];
  return ratios.map((r) => r ?? median);
}

/**
 * Ear geometry from face landmarks only. Points are {px, py} in stage pixels.
 * `outward` is -1 when the ear is on the left of the screen and +1 on the right.
 */
export function buildEarFrame({
  attachLow,
  attachHigh,
  brow,
  noseBase,
  noseTip,
  leftCheek,
  rightCheek,
  faceUp,
  outDir,
  outward,
  neutralWidthPx,
  lobeOutPx,
  lobeLiftPx,
  anchorScale,
  boxW,
  boxH,
}) {
  // Ear axis: the line where the ear meets the head, unless those points are unusable
  let up = faceUp;
  if (attachLow && attachHigh) {
    const ax = attachHigh.px - attachLow.px;
    const ay = attachHigh.py - attachLow.py;
    const len = Math.hypot(ax, ay);
    if (len > neutralWidthPx * 0.1 && dot(ax / len, ay / len, faceUp.x, faceUp.y) > 0.9) {
      up = { x: ax / len, y: ay / len };
    }
  }

  // Ears reach roughly from the brow to the base of the nose, so a longer midface means a
  // longer ear. Nodding distorts that span, so it only adjusts the average ear.
  let height = EAR_HEIGHT;
  if (brow && noseBase) {
    const span =
      dot(brow.px - noseBase.px, brow.py - noseBase.py, faceUp.x, faceUp.y) / neutralWidthPx;
    if (span > 0.3 && span < 0.6) height = clamp((EAR_HEIGHT + span) / 2, 0.36, 0.5);
  }

  const cheekSpan = Math.max(16, Math.abs(rightCheek.px - leftCheek.px));
  const noseShift = (noseTip.px - (leftCheek.px + rightCheek.px) / 2) / cheekSpan;
  // Positive when the head turns this ear towards the camera
  const turnDeg = Math.atan(clamp(-outward * noseShift, -1.2, 1.2) / 0.79) / RAD;
  const depth = EAR_DEPTH * Math.max(0.12, Math.sin((EAR_FLARE_DEG + turnDeg) * RAD));

  const lobeOut = lobeOutPx / neutralWidthPx;
  let rimGeom = RIM_SHAPE.map((s) => s * depth);
  // The lobe centre is already known; the rim must lie clearly outside it
  const grow = Math.max(1, lobeOut / (0.6 * interpolateRows(rimGeom, LOBE_V)));
  rimGeom = rimGeom.map((r) => r * grow);

  return {
    kx: ((neutralWidthPx / boxW) * 100) / anchorScale,
    ky: ((neutralWidthPx / boxH) * 100) / anchorScale,
    upX: up.x,
    upY: up.y,
    outX: outDir.x,
    outY: outDir.y,
    riseGeom: height * (1 - LOBE_V),
    lift: (lobeLiftPx || 0) / neutralWidthPx,
    lobeOut,
    rimGeom,
    surfaceDeg: outward * clamp(90 - EAR_FLARE_DEG - turnDeg, 0, 50),
    rimRatio: null,
    topRatio: null,
  };
}

/** Offset from the lobe anchor to ear position (v, u), in face widths. */
function locateOnEar(frame, v, u) {
  const rims = frame.rimGeom.map((r, i) => r * fillRatios(frame.rimRatio)[i]);
  const rise = frame.riseGeom * (frame.topRatio ?? 1) - frame.lift;
  const along = ((v - LOBE_V) / (1 - LOBE_V)) * rise;
  const across = interpolateRows(rims, v) * u - frame.lobeOut;
  return {
    x: frame.upX * along + frame.outX * across,
    y: frame.upY * along + frame.outY * across,
  };
}

function getLobeU(frame) {
  const ratios = fillRatios(frame.rimRatio);
  const rim = interpolateRows(frame.rimGeom.map((r, i) => r * ratios[i]), LOBE_V);
  return clamp(frame.lobeOut / rim, 0.3, 0.7);
}

/**
 * Measures the visible ear against the landmark-based frame.
 * `isSkin(x, y)` takes stage pixels; `lobe` is the lobe anchor in stage pixels.
 * Rows hidden by hair, or without a clear edge (neck or bare scalp behind the ear), stay null.
 */
export function measureEarContour(frame, lobe, neutralWidthPx, isSkin) {
  let shape = { ...frame, rimRatio: null, topRatio: null };
  const at = (v, u) => {
    const p = locateOnEar(shape, v, u);
    return isSkin(lobe.px + p.x * neutralWidthPx, lobe.py + p.y * neutralWidthPx);
  };
  // Last skin sample before a clear gap. Gaps before `from` are ignored: folds cast shadows there.
  const findEdge = (test, from, to, step, gapSize) => {
    let last = null;
    let hits = 0;
    let total = 0;
    for (let d = from; d <= to; d += step) {
      total++;
      if (test(d)) {
        last = d;
        hits++;
      } else if (d - (last ?? from) >= gapSize) {
        return last !== null && hits / total > 0.35 ? last : null;
      }
    }
    return null;
  };

  const rimRatio = RIM_ROWS.map((v) => {
    const edges = [-0.025, 0, 0.025]
      .map((dv) => findEdge((u) => at(v + dv, u), 0.55, 1.75, 0.04, 0.24))
      .filter((e) => e !== null)
      .sort((a, b) => a - b);
    if (edges.length < 2) return null;
    const edge = edges[Math.floor(edges.length / 2)];
    return edge >= 0.65 && edge <= 1.5 ? edge : null;
  });

  // Hair usually falls over the front of the ear's top, so the highest visible point counts
  shape = { ...shape, rimRatio };
  const tops = [0.5, 0.6, 0.7, 0.8, 0.88]
    .map((u) => findEdge((v) => at(v, u), 0.66, 1.4, 0.02, 0.1))
    .filter((e) => e !== null);
  const top = tops.length >= 2 ? (Math.max(...tops) - LOBE_V) / (1 - LOBE_V) : null;
  return {
    rimRatio: rimRatio.some((r) => r !== null) ? rimRatio : null,
    topRatio: top !== null && top >= 0.85 && top <= 1.22 ? top : null,
  };
}

let earCanvas = null;
let earCtx = null;

/** Builds isSkin() for the area around one ear; null when the picture can't be read. */
function createSkinSampler({
  mediaEl,
  mediaW,
  mediaH,
  boxW,
  boxH,
  mirrored,
  objectFit,
  skinPoint,
  bounds,
}) {
  const ready =
    mediaEl &&
    mediaW &&
    mediaH &&
    typeof document !== 'undefined' &&
    ((mediaEl.videoWidth > 0 && mediaEl.readyState >= 2) ||
      (mediaEl.naturalWidth > 0 && mediaEl.complete));
  if (!ready) return null;

  try {
    if (!earCanvas) {
      earCanvas = document.createElement('canvas');
      earCtx = earCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!earCtx) return null;

    const fit = objectFit === 'contain' ? Math.min : Math.max;
    const scale = fit(boxW / mediaW, boxH / mediaH);
    const toSrc = (x, y) => {
      const sx = (x - (boxW - mediaW * scale) / 2) / scale;
      return { x: mirrored ? mediaW - sx : sx, y: (y - (boxH - mediaH * scale) / 2) / scale };
    };
    const read = (x, y, w, h, outW, outH) => {
      earCanvas.width = outW;
      earCanvas.height = outH;
      earCtx.drawImage(mediaEl, x, y, w, h, 0, 0, outW, outH);
      return earCtx.getImageData(0, 0, outW, outH).data;
    };

    // Reference colour from the hairless upper cheek
    const ref = toSrc(skinPoint.px, skinPoint.py);
    const refData = read(
      clamp(Math.round(ref.x - 3), 0, mediaW - 7),
      clamp(Math.round(ref.y - 3), 0, mediaH - 7),
      7,
      7,
      7,
      7
    );
    const skin = [0, 0, 0];
    for (let i = 0; i < refData.length; i += 4) {
      for (let c = 0; c < 3; c++) skin[c] += refData[i + c] / 49;
    }
    const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
    const skinLuma = luma(...skin);
    if (skinLuma < 24) return null;

    const a = toSrc(bounds.minX, bounds.minY);
    const b = toSrc(bounds.maxX, bounds.maxY);
    const x0 = clamp(Math.floor(Math.min(a.x, b.x)), 0, mediaW - 2);
    const y0 = clamp(Math.floor(a.y), 0, mediaH - 2);
    const w = clamp(Math.ceil(Math.max(a.x, b.x)), x0 + 2, mediaW) - x0;
    const h = clamp(Math.ceil(b.y), y0 + 2, mediaH) - y0;
    const outW = Math.round(clamp(w, 8, 96));
    const outH = Math.round(clamp(h, 8, 128));
    const data = read(x0, y0, w, h, outW, outH);

    return (x, y) => {
      const p = toSrc(x, y);
      const col = Math.floor(((p.x - x0) / w) * outW);
      const row = Math.floor(((p.y - y0) / h) * outH);
      if (col < 0 || col >= outW || row < 0 || row >= outH) return false;
      const i = (row * outW + col) * 4;
      const ratio = luma(data[i], data[i + 1], data[i + 2]) / skinLuma;
      if (ratio < 0.42 || ratio > 1.4) return false;
      const shade = clamp(ratio, 0.42, 1.25);
      return (
        Math.hypot(
          data[i] - skin[0] * shade,
          data[i + 1] - skin[1] * shade,
          data[i + 2] - skin[2] * shade
        ) <= 32
      );
    };
  } catch {
    return null; // e.g. a cross-origin photo: the landmark-based ear is used
  }
}

/** Refines a frame with the ear outline seen in the camera frame or photo. */
export function refineEarFrame(frame, { lobe, neutralWidthPx, ...media }) {
  const corners = [
    [-0.1, 0],
    [-0.1, 1.8],
    [1.45, 0],
    [1.45, 1.8],
  ].map(([v, u]) => locateOnEar(frame, v, u));
  const xs = corners.map((c) => lobe.px + c.x * neutralWidthPx);
  const ys = corners.map((c) => lobe.py + c.y * neutralWidthPx);
  const isSkin = createSkinSampler({
    ...media,
    bounds: {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    },
  });
  return isSkin
    ? { ...frame, ...measureEarContour(frame, lobe, neutralWidthPx, isSkin) }
    : frame;
}

/**
 * Landmark-based values follow the head quickly; values read from pixels are noisy and describe
 * the person's ear rather than its pose, so they ease slowly and are kept while it is hidden.
 */
export function smoothEarFrame(prev, next, { slowGain, getAngleGain }) {
  if (!prev || !next) return next;
  const mix = (a, b, gain) => a + (b - a) * gain;
  const hold = (a, b) => (b == null ? a ?? null : a == null ? b : mix(a, b, slowGain));
  const mixDirection = (ax, ay, bx, by) => {
    const gain = getAngleGain(Math.acos(clamp(dot(ax, ay, bx, by), -1, 1)) / RAD);
    const x = mix(ax, bx, gain);
    const y = mix(ay, by, gain);
    const len = Math.hypot(x, y);
    return len > 1e-3 ? [x / len, y / len] : [bx, by];
  };
  const [upX, upY] = mixDirection(prev.upX, prev.upY, next.upX, next.upY);
  const [outX, outY] = mixDirection(prev.outX, prev.outY, next.outX, next.outY);
  const turnGain = getAngleGain(Math.abs(next.surfaceDeg - prev.surfaceDeg));
  return {
    ...next,
    upX,
    upY,
    outX,
    outY,
    riseGeom: mix(prev.riseGeom, next.riseGeom, slowGain),
    lift: mix(prev.lift, next.lift, slowGain),
    lobeOut: mix(prev.lobeOut, next.lobeOut, Math.max(turnGain, slowGain)),
    rimGeom: next.rimGeom.map((r, i) => mix(prev.rimGeom[i], r, Math.max(turnGain, slowGain))),
    surfaceDeg: mix(prev.surfaceDeg, next.surfaceDeg, turnGain),
    rimRatio:
      prev.rimRatio || next.rimRatio
        ? RIM_ROWS.map((_, i) => hold(prev.rimRatio?.[i], next.rimRatio?.[i]))
        : null,
    topRatio: hold(prev.topRatio, next.topRatio),
  };
}

const headingDeg = (x, y) => Math.atan2(x, -y) / RAD;

function placeOnEar(anchor, spec, { v, u, key, maxMm }) {
  const frame = anchor.ear;
  // Stay on the ear whatever the adjustments
  const safeV = clamp(v, 0.05, 0.95);
  const safeU = clamp(u, 0.15, 0.93);
  const p = locateOnEar(frame, safeV, safeU);
  const above = locateOnEar(frame, safeV + 0.06, safeU);
  const below = locateOnEar(frame, safeV - 0.06, safeU);
  const upDeg = headingDeg(frame.upX, frame.upY);
  const curveDeg = clamp(headingDeg(above.x - below.x, above.y - below.y) - upDeg, -30, 30);
  const surface = spec.surface || 0;
  return {
    ...anchor,
    key,
    x: clamp(anchor.x + p.x * frame.kx * anchor.scale, 1, 99),
    y: clamp(anchor.y + p.y * frame.ky * anchor.scale, 1, 99),
    rotation: upDeg * (spec.rollFollow || 0) + curveDeg * (spec.contourFollow || 0),
    rotateY: (anchor.rotateY || 0) * (1 - surface) + frame.surfaceDeg * surface,
    maxEarringMm: maxMm || null,
  };
}

/**
 * Turns the tracked lobe anchors (one per ear) into anchors for the chosen placement.
 * Lobe returns them untouched; Stacked Lobe returns several per ear, lowest first.
 */
export function resolveEarringPlacementAnchors(anchors, placementId, stackSettings) {
  const spec = getEarringPlacement(placementId);
  if (!anchors?.length || spec.id === 'lobe') return anchors;
  return anchors.flatMap((anchor) => {
    const frame = anchor.ear;
    if (!frame) return [anchor];
    const baseU = spec.u ?? getLobeU(frame);
    if (!spec.stacked) {
      return [
        placeOnEar(anchor, spec, {
          v: spec.v,
          u: baseU,
          key: `${anchor.key}:${spec.id}`,
          maxMm: spec.maxMm,
        }),
      ];
    }

    const { count, items } = normalizeEarringStack(stackSettings);
    const earMm = (frame.riseGeom / (1 - LOBE_V)) * FACE_WIDTH_MM;
    let v = spec.v;
    return items.slice(0, count).map((item, i) => {
      v += item.gap;
      // Neighbouring earrings must not run into each other
      const gaps = [i > 0 ? item.gap : null, i < count - 1 ? items[i + 1].gap : null];
      const room = Math.min(...gaps.filter((g) => g !== null)) * earMm * 0.95;
      return placeOnEar(anchor, spec, {
        v,
        u: baseU + item.align,
        key: `${anchor.key}:stack-${i + 1}`,
        maxMm: {
          stud: Math.min(spec.maxMm.stud - i, room),
          // Only the lowest earring has space to hang at its full length
          drop: i === 0 ? spec.maxMm.drop : room,
        },
      });
    });
  });
}
