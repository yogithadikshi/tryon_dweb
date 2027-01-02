/*
 * The top of the head as a surface jewellery can lie on.
 *
 * MediaPipe's face mesh stops at the upper forehead, so the head above it is modelled as the
 * profile of a skull (forehead -> crown -> back), posed with the 3D orientation of the face and
 * fitted to the hairline and the top of the hair seen in the picture.
 *
 * Lengths are in units of MediaPipe's canonical face (cheek to cheek = 15.33, about 9.5 mm each),
 * angles run along the profile: 0 = straight ahead, 90 = top of the head, 180 = back.
 */
const CHEEK_WIDTH = 15.33;
const FACE_HEIGHT = 17.67;
const SKULL = { cy: 4, cz: -3.5, ry: 9, rz: 9.06 };
const RAD = Math.PI / 180;
const MESH_TOP_ANGLE = 28.25; // landmark 10
const BROW_ANGLE = 5;
const DEFAULT_HAIR_LIFT = 0.8;
const MAX_HAIR_LIFT = 3.6;
// The pendant starts just below the hairline, as a share of hairline-to-brow
const JOIN_DROP = 0.06;
const PENDANT_FOREHEAD_SHARE = 0.66;
const PENDANT_WIDTH_SHARE = 0.28;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scaleV = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a) => scaleV(a, 1 / (Math.hypot(...a) || 1));
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Screen offset (in units) of a point on the head's midline. */
function surfacePoint(frame, angle) {
  // Hair adds height gradually behind the hairline
  const lift = frame.hairLift * smoothstep(frame.hairlineAngle, 90, angle);
  const y = SKULL.cy + (SKULL.ry + lift) * Math.sin(angle * RAD);
  const z = SKULL.cz + (SKULL.rz + lift) * Math.cos(angle * RAD);
  return { x: y * frame.up[0] + z * frame.front[0], y: y * frame.up[1] + z * frame.front[1], h: y, d: z };
}

/** 1 = facing the camera, 0 = seen edge-on, negative = on the far side of the head. */
function facing(frame, angle) {
  return -(Math.sin(angle * RAD) * frame.up[2] + Math.cos(angle * RAD) * frame.front[2]);
}

/**
 * Poses and fits the head. Points are {px, py, pz} in stage pixels (pz grows away from the
 * camera). `hairline` is the measured hairline, `hairTops` possible tops of the hair, lowest first.
 * Returns the frame and the stage position where pendant and chain meet.
 */
export function buildHeadFrame({
  forehead,
  chin,
  leftCheek,
  rightCheek,
  noseTip,
  hairline,
  hairTops = [],
  foreheadWidthPx,
  partingShiftPx = 0,
}) {
  const v = (p) => [p.px, p.py, p.pz || 0];
  const across = sub(v(rightCheek), v(leftCheek));
  const upRaw = sub(v(forehead), v(chin));
  const unitPx = Math.max(Math.hypot(...across) / CHEEK_WIDTH, Math.hypot(...upRaw) / FACE_HEIGHT);
  let side = unit(across);
  const up = unit(sub(upRaw, scaleV(side, dot(upRaw, side))));
  let front = unit(cross(side, up));
  const cheekMid = scaleV([v(leftCheek)[0] + v(rightCheek)[0], v(leftCheek)[1] + v(rightCheek)[1], v(leftCheek)[2] + v(rightCheek)[2]], 0.5);
  // The face looks out of the picture; flat landmarks (no depth) still resolve to "forwards"
  const towardsNose = dot(sub(v(noseTip), cheekMid), front);
  if (Math.abs(towardsNose) > unitPx ? towardsNose < 0 : front[2] > 0) front = scaleV(front, -1);
  if (side[0] < 0) side = scaleV(side, -1);

  const frame = {
    side: [side[0], side[1]],
    up,
    front,
    unitPx,
    hairlineAngle: MESH_TOP_ANGLE,
    hairLift: 0,
  };

  const upLen = Math.hypot(up[0], up[1]) || 1;
  const axis = [up[0] / upLen, up[1] / upLen];
  const origin = surfacePoint(frame, MESH_TOP_ANGLE);
  // Height on screen above landmark 10, in units
  const rise = (p) => (p.x - origin.x) * axis[0] + (p.y - origin.y) * axis[1];
  const riseOf = (p) =>
    ((p.px - forehead.px) * axis[0] + (p.py - forehead.py) * axis[1]) / unitPx;

  // Which point of the skull profile is seen at the measured hairline?
  const target = riseOf(hairline);
  let hairlineAngle = 16;
  while (hairlineAngle < 62 && rise(surfacePoint(frame, hairlineAngle)) < target) {
    const before = rise(surfacePoint(frame, hairlineAngle));
    hairlineAngle += 0.5;
    if (rise(surfacePoint(frame, hairlineAngle)) <= before) break; // head tipped far back
  }
  frame.hairlineAngle = hairlineAngle;

  const topAt = () => {
    let top = -Infinity;
    for (let a = hairlineAngle; a <= 150; a += 3) top = Math.max(top, rise(surfacePoint(frame, a)));
    return top;
  };
  // Hair never ends below the skull: such a reading is a highlight or a parting
  const skullTop = topAt();
  const lift = hairTops
    .map((p) => (riseOf(p) - skullTop) / Math.max(0.5, upLen))
    .filter((value) => value > -0.5 && value < MAX_HAIR_LIFT + 0.6)
    .pop(); // hair seen again above a change means that change was not the top yet
  frame.hairLift = lift === undefined ? DEFAULT_HAIR_LIFT : clamp(lift, 0, MAX_HAIR_LIFT);

  frame.foreheadWidth = clamp(
    foreheadWidthPx / unitPx / Math.max(0.5, Math.hypot(side[0], side[1])),
    10,
    14
  );
  const join = surfacePoint(frame, getJoinAngle(frame));
  return {
    frame,
    join: {
      px: forehead.px + (join.x - origin.x) * unitPx + side[0] * partingShiftPx,
      py: forehead.py + (join.y - origin.y) * unitPx + side[1] * partingShiftPx,
    },
  };
}

function getJoinAngle(frame) {
  return frame.hairlineAngle - JOIN_DROP * (frame.hairlineAngle - BROW_ANGLE);
}

/**
 * Path over the head through the pendant/chain join. `at(d)` gives the point `d` units behind
 * the join along the surface (negative = down the forehead), relative to the join, in units.
 */
export function createHeadPath(frame) {
  const start = getJoinAngle(frame);
  const origin = surfacePoint(frame, start);
  const walk = (step, limit) => {
    const out = [{ d: 0, angle: start }];
    let prev = origin;
    for (let a = start + step; step > 0 ? a <= limit : a >= limit; a += step) {
      const p = surfacePoint(frame, a);
      const last = out[out.length - 1];
      out.push({ d: last.d + Math.hypot(p.h - prev.h, p.d - prev.d), angle: a });
      prev = p;
    }
    return out;
  };
  const back = walk(2, 180);
  const down = walk(-2, -40);
  return {
    at(d) {
      const rows = d >= 0 ? back : down;
      const dist = Math.abs(d);
      let i = 1;
      while (i < rows.length - 1 && rows[i].d < dist) i++;
      const t = clamp((dist - rows[i - 1].d) / (rows[i].d - rows[i - 1].d), 0, 1);
      const angle = rows[i - 1].angle + (rows[i].angle - rows[i - 1].angle) * t;
      const p = surfacePoint(frame, angle);
      return { x: p.x - origin.x, y: p.y - origin.y, facing: facing(frame, angle) };
    },
  };
}

/** Units per image pixel so the pendant fits this forehead and stays clear of the eyebrows. */
export function getPendantUnitsPerPx(frame, pendantWidth, pendantHeight) {
  const foreheadHeight = clamp(
    SKULL.rz * (frame.hairlineAngle - BROW_ANGLE) * RAD,
    2.6,
    6.5
  );
  return Math.min(
    (PENDANT_FOREHEAD_SHARE * foreheadHeight) / Math.max(1, pendantHeight),
    (PENDANT_WIDTH_SHARE * frame.foreheadWidth) / Math.max(1, pendantWidth)
  );
}

/** Pose follows the head; the shape of the head and hair is steady, so it eases slowly. */
export function smoothHeadFrame(prev, next, { slowGain, getAngleGain }) {
  if (!prev || !next) return next;
  const mix = (a, b, g) => a + (b - a) * g;
  const turn = Math.acos(clamp(dot(unit(prev.front), unit(next.front)), -1, 1)) / RAD;
  const tilt = Math.acos(clamp(dot(unit(prev.up), unit(next.up)), -1, 1)) / RAD;
  const gain = getAngleGain(Math.max(turn, tilt));
  const mixV = (a, b) => a.map((value, i) => mix(value, b[i], gain));
  return {
    ...next,
    side: mixV(prev.side, next.side),
    up: unit(mixV(prev.up, next.up)),
    front: unit(mixV(prev.front, next.front)),
    hairlineAngle: mix(prev.hairlineAngle, next.hairlineAngle, slowGain),
    hairLift: mix(prev.hairLift, next.hairLift, slowGain),
    foreheadWidth: mix(prev.foreheadWidth, next.foreheadWidth, slowGain),
  };
}

// Draws one image along the head path in thin slices, so it bends and foreshortens with it
function drawAlongPath(ctx, image, { path, side, unitPx, unitsPerPx, distanceAt, endFade }) {
  const { width, height } = image;
  const slices = clamp(Math.ceil(height * unitsPerPx * 7), 8, 90);
  const rowsPerSlice = height / slices;
  const sideX = side[0] * unitsPerPx * unitPx;
  const sideY = side[1] * unitsPerPx * unitPx;
  for (let i = 0; i < slices; i++) {
    const y0 = i * rowsPerSlice;
    const a = path.at(distanceAt(y0));
    const b = path.at(distanceAt(y0 + rowsPerSlice));
    // Past the crown the chain runs down the far side of the head
    const visible = smoothstep(0.03, 0.18, (a.facing + b.facing) / 2);
    if (visible <= 0) continue;
    const alongX = ((b.x - a.x) * unitPx) / rowsPerSlice;
    const alongY = ((b.y - a.y) * unitPx) / rowsPerSlice;
    const along = Math.hypot(alongX, alongY);
    if (along < 1e-4) continue;
    const rows = Math.min(height - y0, rowsPerSlice + 0.7 / along); // overlap hides seams
    ctx.save();
    ctx.globalAlpha = visible * (endFade ? smoothstep(0, endFade, y0 + rowsPerSlice) : 1);
    ctx.transform(sideX, sideY, alongX, alongY, a.x * unitPx, a.y * unitPx);
    ctx.drawImage(image, 0, y0, width, rows, -width / 2, 0, width, rows);
    ctx.restore();
  }
}

/**
 * Box around everything `drawMaangTikka` draws, in pixels from the join: { left, top, right, bottom }.
 * `rotation` is the turn (radians) already applied to the context.
 */
export function getMaangTikkaBounds({ chain, pendant, frame, unitPx, sizeMultiplier = 1, rotation = 0 }) {
  const path = createHeadPath(frame);
  const unitsPerPx = getPendantUnitsPerPx(frame, pendant.width, pendant.height) * sizeMultiplier;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const box = { left: 0, top: 0, right: 0, bottom: 0 };
  const steps = 24;
  for (let i = -steps; i <= steps; i++) {
    const length = (i < 0 ? pendant.height : chain.height) * unitsPerPx;
    const p = path.at((i / steps) * length);
    const x = (p.x * cos - p.y * sin) * unitPx;
    const y = (p.x * sin + p.y * cos) * unitPx;
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  // Half the width, the pendant's swing, and the shadow
  const pad =
    (Math.max(chain.width, pendant.width) / 2 + pendant.height * 0.13) * unitsPerPx * unitPx + 12;
  return {
    left: box.left - pad,
    top: box.top - pad,
    right: box.right + pad,
    bottom: box.bottom + pad,
  };
}

/**
 * Draws the product's own chain and pendant on the head. The context must be translated to the
 * join. Both parts share one scale, so the product keeps its original proportions.
 */
export function drawMaangTikka(ctx, { chain, pendant, frame, unitPx, sizeMultiplier = 1 }) {
  const path = createHeadPath(frame);
  const unitsPerPx = getPendantUnitsPerPx(frame, pendant.width, pendant.height) * sizeMultiplier;
  const shared = { path, side: frame.side, unitPx, unitsPerPx };
  const overlapPx = 4; // the cut-out chain has a small empty margin at the join
  drawAlongPath(ctx, chain, {
    ...shared,
    distanceAt: (y) => (chain.height - overlapPx - y) * unitsPerPx,
    endFade: chain.height * 0.1, // the hook disappears into the hair
  });

  // The pendant hangs from the chain, so it swings slightly back towards vertical
  const roll = Math.atan2(frame.up[0], -frame.up[1]);
  ctx.save();
  ctx.rotate(clamp(-roll * 0.15, -0.12, 0.12));
  drawAlongPath(ctx, pendant, { ...shared, distanceAt: (y) => -y * unitsPerPx });
  ctx.restore();
}
