import {
  BANGLE_FIT,
  computeBangleShellVertices,
  getBangleDepthRadius,
  shortestTurn,
} from './components/RingTryOnCanvas';
import { getTryOnZoneForCategory } from './data/jewellery';
import {
  clearWhitePiercings,
  fitBanglePhoto,
  isBanglePiece,
  unwrapBanglePhoto,
} from './services/bangleAssetService';
import {
  computeBracelet3DPose,
  createWristMotionPredictor,
  smoothBraceletPose,
} from './services/mediapipeTryOn';

/** Draws a cylinder band the way a product photo shows it: near outside red, far inside blue. */
function drawBangle({ w = 400, h = 400, radius = 140, height = 50, tilt = 0.4, turn = 0 }) {
  const data = new Uint8ClampedArray(w * h * 4);
  const band = height * Math.cos(tilt);
  const open = radius * Math.sin(tilt);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - w / 2;
      const dy = y - h / 2;
      const lx = dx * Math.cos(turn) + dy * Math.sin(turn);
      const ly = -dx * Math.sin(turn) + dy * Math.cos(turn);
      if (Math.abs(lx) > radius) continue;
      const s = open * Math.sqrt(1 - (lx / radius) ** 2);
      const near = Math.abs(ly - s) <= band / 2;
      const far = Math.abs(ly + s) <= band / 2;
      if (!near && !far) continue;
      const o = (y * w + x) * 4;
      data[o] = near ? 200 : 30;
      data[o + 1] = 40;
      data[o + 2] = near ? 30 : 200;
      data[o + 3] = 255;
    }
  }
  return { data, w, h };
}

const at = (strip, u, v) => {
  const o = (Math.floor(v * strip.height) * strip.width + Math.floor(u * strip.width)) * 4;
  return Array.from(strip.data.slice(o, o + 4));
};

test('recognises rigid bangles by category or name and keeps other bracelets out', () => {
  ['Bangle', 'Bangles', 'Kada', 'Kangan'].forEach((category) => {
    expect(isBanglePiece({ category })).toBe(true);
    expect(getTryOnZoneForCategory(category)).toBe('bracelet');
  });
  expect(isBanglePiece({ category: 'Bracelet', name: 'bracelet bangle' })).toBe(true);
  expect(isBanglePiece({ category: 'Gents Bracelet', name: 'Gold Bracelet' })).toBe(false);
  expect(isBanglePiece({ category: 'Gents Rings', name: 'Gold Ring' })).toBe(false);
  expect(isBanglePiece(null)).toBe(false);
});

test.each([
  ['thin', 18, 0.4, 0],
  ['medium', 50, 0.4, 0.2],
  ['broad', 90, 0.5, 0],
  ['low camera', 40, 0.2, -0.3],
  ['high camera', 30, 0.8, 0],
])('recovers the true shape of a %s bangle from its photo', (_, height, tilt, turn) => {
  const photo = drawBangle({ height, tilt, turn });
  const fit = fitBanglePhoto(photo.data, photo.w, photo.h);
  expect(fit).not.toBeNull();
  expect(Math.abs(fit.radius - 140)).toBeLessThan(6);
  expect(Math.abs(fit.openness - Math.sin(tilt))).toBeLessThan(0.07);
  expect(Math.abs(fit.heightRatio - height / 140)).toBeLessThan(0.09);
});

test('separates the outside from the inside and closes the full circle without a seam', () => {
  const photo = drawBangle({ height: 40, tilt: 0.5 });
  const strip = unwrapBanglePhoto(photo.data, photo.w, photo.h, 512, 64);
  expect(strip).not.toBeNull();
  for (let u = 0.01; u < 1; u += 0.07) {
    const [r, , b, a] = at(strip, u, 0.5);
    expect(a).toBeGreaterThan(200);
    expect(r).toBeGreaterThan(b); // only the outside, never the blue inner wall
  }
  const inner = { ...strip, data: strip.innerData };
  expect(at(inner, 0.5, 0.35)[2]).toBeGreaterThan(at(inner, 0.5, 0.35)[0]);
  // Both halves meet at the sides with identical pixels
  for (let y = 0; y < strip.height; y++) {
    const px = (x) => Array.from(strip.data.slice((y * 512 + x) * 4, (y * 512 + x) * 4 + 4));
    expect(px(127)).toEqual(px(128));
    expect(px(383)).toEqual(px(384));
  }
});

test('rejects photos that do not show an angled bangle', () => {
  const w = 300;
  const strap = new Uint8ClampedArray(w * w * 4);
  for (let y = 140; y < 160; y++) for (let x = 20; x < 280; x++) strap[(y * w + x) * 4 + 3] = 255;
  expect(unwrapBanglePhoto(strap, w, w)).toBeNull();
  const ring = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - 150, y - 150);
      if (d < 130 && d > 110) ring[(y * w + x) * 4 + 3] = 255;
    }
  }
  expect(unwrapBanglePhoto(ring, w, w)).toBeNull();
  expect(unwrapBanglePhoto(new Uint8ClampedArray(w * w * 4), w, w)).toBeNull();
});

test('opens white holes in plain gold but never removes white from stone-set or silver pieces', () => {
  const make = (base, whiteShare) => {
    const d = new Uint8ClampedArray(40 * 40 * 4);
    for (let i = 0; i < 1600; i++) {
      d.set(i % 40 < 40 * whiteShare ? [255, 255, 255, 255] : [...base, 255], i * 4);
    }
    return d;
  };
  const gold = make([230, 170, 40], 0.1);
  expect(clearWhitePiercings(gold, 40, 40)).toBeGreaterThan(0);
  expect(gold[3]).toBe(0);
  expect(gold[20 * 4 + 3]).toBe(255);
  expect(clearWhitePiercings(make([230, 170, 40], 0.3), 40, 40)).toBe(0);
  expect(clearWhitePiercings(make([190, 190, 192], 0.1), 40, 40)).toBe(0);
});

test('bangle is a closed ring that keeps left and right, faces outwards and encloses the wrist', () => {
  const s = computeBangleShellVertices(1.1, 0.4, 0.02, 48, 4);
  const vert = (i, j) => s.positions.slice((i * 5 + j) * 3, (i * 5 + j) * 3 + 3);
  expect(vert(12, 2)[0]).toBeCloseTo(-1.1); // u = 0.25 is the photo's left
  expect(vert(24, 2)[2]).toBeCloseTo(1.1); // u = 0.5 faces outwards from the hand's back
  vert(0, 2).forEach((v, k) => expect(v).toBeCloseTo(vert(48, 2)[k]));
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => s.positions.slice(s.indices[t + k] * 3, s.indices[t + k] * 3 + 3));
    const e1 = b.map((v, k) => v - a[k]);
    const e2 = c.map((v, k) => v - a[k]);
    const nx = e1[1] * e2[2] - e1[2] * e2[1];
    const nz = e1[0] * e2[1] - e1[1] * e2[0];
    expect(nx * a[0] + nz * a[2]).toBeGreaterThan(0);
  }
  expect(BANGLE_FIT.innerRadius).toBeGreaterThan(BANGLE_FIT.wristRadius);
  for (let depth = 0.88; depth <= 1.6; depth += 0.08) {
    expect(getBangleDepthRadius(depth) - BANGLE_FIT.thickness).toBeGreaterThan(
      BANGLE_FIT.wristDepth * depth
    );
  }
});

test('turning through 360 degrees always takes the short way and never jumps', () => {
  const rad = (d) => (d * Math.PI) / 180;
  expect(shortestTurn(rad(350), rad(10))).toBeCloseTo(rad(20));
  expect(shortestTurn(rad(10), rad(350))).toBeCloseTo(rad(-20));
  expect(shortestTurn(rad(725), rad(5))).toBeCloseTo(0);
  for (let d = 0; d < 720; d++) expect(Math.abs(shortestTurn(rad(d), rad(d + 1)))).toBeCloseTo(rad(1));
});

/** Upright open hand, back towards the camera. `size` is wrist-to-knuckle length in pixels. */
function makeHand({ cx = 640, cy = 500, size = 150, left = false, roll = 0, tilt = 0, noise = () => 0 }) {
  const pts = Array.from({ length: 21 }, () => [0, -0.5, 0]);
  pts[0] = [0, 0, 0];
  pts[5] = [-0.3, -0.95, 0];
  pts[9] = [0, -1, 0];
  pts[17] = [0.35, -0.8, 0];
  return pts.map(([x0, y0]) => {
    const x1 = (left ? -x0 : x0) * Math.cos(roll);
    const z = (left ? -x0 : x0) * Math.sin(roll);
    const x = x1 * Math.cos(tilt) - y0 * Math.sin(tilt);
    const y = x1 * Math.sin(tilt) + y0 * Math.cos(tilt);
    return {
      x: (cx + x * size + noise()) / 1280,
      y: (cy + y * size + noise()) / 720,
      z: (z * size) / 1280,
    };
  });
}
const pose = (opts, handedness = opts.left ? 'Left' : 'Right') =>
  computeBracelet3DPose(makeHand(opts), { handedness, mirrored: true });

test('fits both hands and every hand size in proportion, below the hand in any direction', () => {
  const small = pose({ size: 80 });
  const large = pose({ size: 240 });
  expect(large.fingerRadiusPx / small.fingerRadiusPx).toBeCloseTo(3, 0);
  const right = pose({});
  const left = pose({ left: true });
  expect(left.fingerRadiusPx).toBeCloseTo(right.fingerRadiusPx, 0);
  expect(Math.sign(left.dorsalNormal.z)).toBe(Math.sign(right.dorsalNormal.z));
  [0, 0.7, 1.57, 3.1, -1.2].forEach((tilt) => {
    const p = pose({ tilt });
    const wristX = -(640 - 640);
    const wristY = -(500 - 360);
    const along = (p.centerTx - wristX) * p.axis3D.x + (p.centerTy - wristY) * p.axis3D.y;
    expect(along).toBeLessThan(0); // on the arm side of the wrist crease, not on the hand
    expect(along).toBeGreaterThan(-60);
  });
});

test('turning the wrist over moves smoothly through the side view', () => {
  let prev = null;
  let last = null;
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  for (let i = 0; i <= 90; i++) {
    prev = smoothBraceletPose(prev, pose({ roll: (i / 90) * Math.PI }));
    if (last) {
      expect(dot(last.dorsalNormal, prev.dorsalNormal)).toBeGreaterThan(Math.cos((12 * Math.PI) / 180));
      expect(Math.abs(prev.fingerRadiusPx / last.fingerRadiusPx - 1)).toBeLessThan(0.05);
    }
    last = prev;
  }
  expect(Math.abs(last.dorsalNormal.z)).toBeGreaterThan(0.9);
});

test('a still hand keeps the bangle completely still; a fast sweep trails less with prediction', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 3;
  const predictor = createWristMotionPredictor();
  let smoothed = null;
  const shown = [];
  for (let i = 0; i < 90; i++) {
    smoothed = smoothBraceletPose(smoothed, pose({ noise: rand }));
    shown.push(predictor.update(smoothed, 33));
  }
  const settled = shown.slice(40);
  const spread = (key) => Math.max(...settled.map((p) => p[key])) - Math.min(...settled.map((p) => p[key]));
  expect(spread('centerTx')).toBe(0);
  expect(spread('fingerRadiusPx')).toBe(0);

  // 900 px/s sweep that then stops; compare with where the wrist is 45 ms after each frame
  const xAt = (ms) => 300 + 0.9 * Math.min(ms, 700);
  let plain = 0;
  let led = 0;
  let overshoot = 0;
  const end = pose({ cx: xAt(9999) }).centerTx;
  const direction = Math.sign(end - pose({ cx: 300 }).centerTx);
  smoothed = null;
  predictor.reset();
  for (let i = 0; i < 50; i++) {
    smoothed = smoothBraceletPose(smoothed, pose({ cx: xAt(i * 33) }));
    const out = predictor.update(smoothed, 33);
    const actual = pose({ cx: xAt(i * 33 + 45) }).centerTx;
    if (i > 5 && i < 19) {
      plain += Math.abs(actual - smoothed.centerTx);
      led += Math.abs(actual - out.centerTx);
    }
    overshoot = Math.max(overshoot, (out.centerTx - end) * direction);
  }
  expect(led).toBeLessThan(plain * 0.6);
  expect(overshoot).toBeLessThan(smoothed.fingerRadiusPx * 0.3);
  // At rest it is within the anti-shake tolerance (1.4 px) of the wrist
  expect(Math.abs(predictor.update(smoothed, 33).centerTx - end)).toBeLessThan(1.5);
});

test('patterned angled bangle preserves crisp motif turns without dark border halo bleed', () => {
  const w = 400;
  const h = 400;
  const radius = 140;
  const height = 50;
  const tilt = 0.4;
  const band = height * Math.cos(tilt);
  const open = radius * Math.sin(tilt);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - w / 2;
      const dy = y - h / 2;
      if (Math.abs(dx) > radius) continue;
      const s = open * Math.sqrt(1 - (dx / radius) ** 2);
      const dNear = Math.abs(dy - s);
      const dFar = Math.abs(dy + s);
      const nearRim = dNear > band / 2 && dNear <= band / 2 + 1.5;
      if (nearRim) {
        const o = (y * w + x) * 4;
        data[o] = 6;
        data[o + 1] = 6;
        data[o + 2] = 6;
        data[o + 3] = 48; // dark semi-transparent fringe from cut-out
        continue;
      }
      const near = dNear <= band / 2;
      const far = dFar <= band / 2;
      if (!near && !far) continue;
      const phi = Math.asin(Math.max(-1, Math.min(1, dx / radius)));
      const gem = near && Math.cos(phi * 10) > 0.35 && Math.abs(dy - s) < band * 0.28;
      const o = (y * w + x) * 4;
      if (gem) {
        data[o] = 18;
        data[o + 1] = 128;
        data[o + 2] = 74;
      } else {
        data[o] = near ? 215 : 155;
        data[o + 1] = near ? 218 : 158;
        data[o + 2] = near ? 222 : 162;
      }
      data[o + 3] = 255;
    }
  }

  const strip = unwrapBanglePhoto(data, w, h);
  expect(strip).not.toBeNull();

  // Check motif contrast across the side turn region (u around 0.25 and 0.75)
  const regionGreens = (uStart, uEnd) => {
    const vals = [];
    const midY = Math.floor(strip.height * 0.5);
    const x0 = Math.floor(uStart * strip.width);
    const x1 = Math.floor(uEnd * strip.width);
    for (let x = x0; x <= x1; x++) {
      const o = (midY * strip.width + x) * 4;
      if (strip.data[o + 3] > 200) vals.push(strip.data[o] - strip.data[o + 1]);
    }
    return vals;
  };
  const leftTurn = regionGreens(0.18, 0.32);
  const rightTurn = regionGreens(0.68, 0.82);
  expect(leftTurn.length).toBeGreaterThan(10);
  expect(rightTurn.length).toBeGreaterThan(10);
  expect(Math.max(...leftTurn) - Math.min(...leftTurn)).toBeGreaterThan(30);
  expect(Math.max(...rightTurn) - Math.min(...rightTurn)).toBeGreaterThan(30);

  // Check transparent pixels adjacent to opaque foreground have dilated non-black RGB
  let checkedBorder = 0;
  let blackBleedBorder = 0;
  for (let y = 1; y < strip.height - 1; y++) {
    for (let x = 0; x < strip.width; x++) {
      const o = (y * strip.width + x) * 4;
      if (strip.data[o + 3] !== 0) continue;
      const aUp = strip.data[((y - 1) * strip.width + x) * 4 + 3];
      const aDn = strip.data[((y + 1) * strip.width + x) * 4 + 3];
      if (aUp > 128 || aDn > 128) {
        checkedBorder++;
        if (strip.data[o] + strip.data[o + 1] + strip.data[o + 2] === 0) blackBleedBorder++;
      }
    }
  }
  expect(checkedBorder).toBeGreaterThan(0);
  expect(blackBleedBorder).toBe(0);
});
