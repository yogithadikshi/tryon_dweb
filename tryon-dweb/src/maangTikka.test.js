import { computeFaceAnchors, sampleForeheadHairline, smoothAnchors } from './services/mediapipeTryOn';
import {
  buildHeadFrame,
  createHeadPath,
  drawMaangTikka,
  getPendantUnitsPerPx,
} from './services/headSurfaceService';

const BOX = { mediaW: 1000, mediaH: 1000, boxW: 1000, boxH: 1000 };
const RAD = Math.PI / 180;

// MediaPipe canonical face proportions, posed in 3D (turn, nod, tilt in degrees)
function makeFace({ turn = 0, nod = 0, tilt = 0, size = 0.03, width = 1, cx = 0.5, cy = 0.55 } = {}) {
  const points = {
    10: [0, 8.26, 4.48], 151: [0, 6.5, 5.1], 9: [0, 4.7, 5.5], 152: [0, -9.4, 4.26], 1: [0, -1.1, 7.5],
    33: [-4.4, 2.7, 3.2], 263: [4.4, 2.7, 3.2], 105: [-4.5, 4.9, 4.6], 334: [4.5, 4.9, 4.6],
    54: [-6, 6.5, 1.8], 284: [6, 6.5, 1.8], 234: [-7.66, 0.67, -2.44], 454: [7.66, 0.67, -2.44],
    177: [-7, -3.5, -1], 401: [7, -3.5, -1], 279: [1.5, -1.2, 5.6],
  };
  const [t, n, r] = [turn * RAD, nod * RAD, tilt * RAD];
  const face = Array.from({ length: 468 }, () => ({ x: cx, y: cy, z: 0 }));
  Object.entries(points).forEach(([idx, [px, py, pz]]) => {
    const x0 = px * width;
    const y1 = py * Math.cos(n) - pz * Math.sin(n);
    const z1 = py * Math.sin(n) + pz * Math.cos(n);
    const x2 = x0 * Math.cos(t) + z1 * Math.sin(t);
    const z2 = -x0 * Math.sin(t) + z1 * Math.cos(t);
    face[idx] = {
      x: cx + (x2 * Math.cos(r) + y1 * Math.sin(r)) * size,
      y: cy + (x2 * Math.sin(r) - y1 * Math.cos(r)) * size,
      z: -z2 * size,
    };
  });
  return face;
}
const track = (pose) => computeFaceAnchors(makeFace(pose), 'maang-tikka', BOX).anchors[0];
const toPx = (p) => ({ px: p.x * 1000, py: p.y * 1000, pz: p.z * 1000 });
const fit = (pose, { hairline, hairTops } = {}) => {
  const face = makeFace(pose);
  return buildHeadFrame({
    forehead: toPx(face[10]), chin: toPx(face[152]), leftCheek: toPx(face[234]),
    rightCheek: toPx(face[454]), noseTip: toPx(face[1]),
    hairline: hairline || toPx(face[10]), hairTops, foreheadWidthPx: 360,
  });
};

test('pendant hangs from the hairline and stays above the eyebrows for every face shape and pose', () => {
  [{}, { width: 0.85 }, { width: 1.15 }, { size: 0.012 }, { turn: 30 }, { turn: -30 }, { nod: 12 }, { nod: -12 }, { tilt: 20 }].forEach((pose) => {
    const face = makeFace(pose);
    const a = track(pose);
    const join = { x: a.x / 100, y: a.y / 100 };
    const up = { x: face[10].x - face[9].x, y: face[10].y - face[9].y };
    const len = Math.hypot(up.x, up.y);
    const along = ((join.x - face[9].x) * up.x + (join.y - face[9].y) * up.y) / (len * len);
    const aside = ((join.x - face[9].x) * up.y - (join.y - face[9].y) * up.x) / (len * len);
    expect(along).toBeGreaterThan(0.85);
    expect(along).toBeLessThan(1.1);
    expect(Math.abs(aside)).toBeLessThan(0.12);

    // Lower end of a tall pendant, along the forehead
    const k = getPendantUnitsPerPx(a.head, 50, 100);
    const end = createHeadPath(a.head).at(-100 * k);
    const unit = a.head.unitPct / 100;
    const bottom = { x: join.x + end.x * unit, y: join.y + end.y * unit };
    const reach = ((bottom.x - face[9].x) * up.x + (bottom.y - face[9].y) * up.y) / (len * len);
    expect(reach).toBeGreaterThan(0.15);
  });
});

test('chain curves over the head, foreshortens towards the crown and disappears behind it', () => {
  const path = createHeadPath(fit().frame);
  const rows = [0, 2, 4, 6, 8].map((d) => path.at(d));
  const steps = rows.slice(1).map((p, i) => rows[i].y - p.y);
  steps.forEach((s, i) => i && expect(s).toBeLessThan(steps[i - 1]));
  expect(path.at(3).facing).toBeGreaterThan(0.2);
  expect(path.at(16).facing).toBeLessThan(0);
  // Joined: no jump between forehead and chain side
  expect(Math.hypot(path.at(0.01).x - path.at(-0.01).x, path.at(0.01).y - path.at(-0.01).y)).toBeLessThan(0.05);

  // Turned head: the chain bends sideways with the crown instead of standing straight
  const right = createHeadPath(fit({ turn: 30 }).frame).at(7);
  const left = createHeadPath(fit({ turn: -30 }).frame).at(7);
  expect(Math.abs(right.x)).toBeGreaterThan(1.5);
  expect(right.x).toBeCloseTo(-left.x, 3);
  // Looking down shows more of the top of the head
  expect(createHeadPath(fit({ nod: 15 }).frame).at(8).facing).toBeGreaterThan(path.at(8).facing);
});

test('adapts to hairline height and hair volume, and rejects impossible hair tops', () => {
  const face = makeFace();
  const at = (units) => ({ px: 500, py: toPx(face[10]).py - units * 30 });
  const low = fit({}, { hairline: at(-0.5) });
  const high = fit({}, { hairline: at(2) });
  expect(high.join.py).toBeLessThan(low.join.py - 40);
  expect(getPendantUnitsPerPx(high.frame, 10, 100)).toBeGreaterThan(getPendantUnitsPerPx(low.frame, 10, 100));

  const flat = fit({}, { hairTops: [at(5)] }).frame.hairLift;
  const full = fit({}, { hairTops: [at(7.5)] }).frame.hairLift;
  expect(full).toBeGreaterThan(flat + 1.5);
  const unknown = fit().frame.hairLift;
  expect(fit({}, { hairTops: [at(1)] }).frame.hairLift).toBe(unknown);
  expect(fit({}, { hairTops: [at(20)] }).frame.hairLift).toBe(unknown);
  expect(fit({}, { hairTops: [at(1), at(5), at(7.5)] }).frame.hairLift).toBeCloseTo(full, 5);
});

test('mirrored camera and flat landmarks without depth still give a usable head', () => {
  const mirrored = computeFaceAnchors(makeFace({ turn: 25 }), 'maang-tikka', { ...BOX, mirrored: true }).anchors[0];
  const plain = track({ turn: 25 });
  expect(mirrored.x).toBeCloseTo(100 - plain.x, 3);
  expect(createHeadPath(mirrored.head).at(6).x).toBeCloseTo(-createHeadPath(plain.head).at(6).x, 3);
  const flat = makeFace().map((p) => ({ x: p.x, y: p.y }));
  const a = computeFaceAnchors(flat, 'maang-tikka', BOX).anchors[0];
  expect(createHeadPath(a.head).at(3).y).toBeLessThan(-1);
});

test('holds still under camera noise and follows head turns', () => {
  let seed = 1;
  const noisy = (pose) => makeFace(pose).map((p) => {
    seed = (seed * 16807) % 2147483647;
    return { ...p, x: p.x + ((seed % 100) / 100 - 0.5) * 0.0012, z: p.z + ((seed % 89) / 89 - 0.5) * 0.004 };
  });
  const chainEnd = (a) => a.x + createHeadPath(a.head).at(6).x * a.head.unitPct;
  let state = [track({})];
  const xs = [];
  for (let i = 0; i < 80; i++) {
    state = smoothAnchors(state, computeFaceAnchors(noisy({}), 'maang-tikka', BOX).anchors, 33);
    if (i > 20) xs.push(chainEnd(state[0]));
  }
  expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.5);
  for (let i = 0; i < 40; i++) state = smoothAnchors(state, [track({ turn: 25 })], 33);
  expect(chainEnd(state[0])).toBeCloseTo(chainEnd(track({ turn: 25 })), 0);
});

test('draws only the product\'s own pixels, both parts at one scale', () => {
  const calls = [];
  const ctx = {
    save() {}, restore() {}, rotate() {},
    transform: (...m) => calls.push({ m }),
    drawImage: (image, ...rest) => Object.assign(calls[calls.length - 1], { image, rest }),
  };
  const chain = { width: 10, height: 160 };
  const pendant = { width: 60, height: 90 };
  drawMaangTikka(ctx, { chain, pendant, frame: fit().frame, unitPx: 30 });
  expect(new Set(calls.map((c) => c.image))).toEqual(new Set([chain, pendant]));
  expect(new Set(calls.map((c) => c.m[0].toFixed(6))).size).toBe(1);
  calls.forEach((c) => {
    expect(c.rest[1] + c.rest[3]).toBeLessThanOrEqual(c.image.height + 1e-6);
    expect(c.m.every(Number.isFinite)).toBe(true);
  });
});

test('finds hairline and hair top in the picture for different skin and hair, also in letterboxed photos', () => {
  let colours;
  // Picture of 100 x 100: background above y=20, hair to y=44, skin below; a bright curl at y=32-34
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
    drawImage() {},
    getImageData: (_x, _y, w, h) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const y = Math.floor(i / w);
        const c = y < 20 ? colours.wall : y < 44 ? (y > 31 && y < 35 ? colours.curl : colours.hair) : colours.skin;
        data.set([...c, 255], i * 4);
      }
      return { data };
    },
  }));
  const photo = (name) => {
    const img = document.createElement('img');
    img.src = `https://example.test/${name}.jpg`;
    Object.defineProperty(img, 'naturalWidth', { value: 100 });
    Object.defineProperty(img, 'naturalHeight', { value: 100 });
    return img;
  };
  const wall = [225, 230, 235];
  [
    { skin: [224, 180, 155], hair: [40, 30, 28], curl: [120, 90, 70], wall },
    { skin: [120, 80, 58], hair: [28, 22, 20], curl: [95, 70, 50], wall },
    { skin: [235, 200, 180], hair: [150, 110, 75], curl: [205, 165, 120], wall: [60, 90, 70] },
  ].forEach((set, i) => {
    colours = set;
    const box = { mediaW: 100, mediaH: 100, boxW: 100, boxH: 100 };
    const r = sampleForeheadHairline(photo(`a${i}`), { px: 50, py: 80 }, { px: 50, py: 55 }, box);
    expect(r.hairlineMult).toBeGreaterThan(1.36);
    expect(r.hairlineMult).toBeLessThan(1.52);
    expect(r.hairTopMults[r.hairTopMults.length - 1]).toBeCloseTo(2.4, 0);

    // The same photo shown with empty space left and right
    const wide = sampleForeheadHairline(photo(`b${i}`), { px: 150, py: 80 }, { px: 150, py: 55 }, { ...box, boxW: 300, objectFit: 'contain' });
    expect(wide.hairlineMult).toBeCloseTo(r.hairlineMult, 2);
  });
  jest.restoreAllMocks();
});
