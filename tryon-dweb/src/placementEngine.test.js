import { getTryOnZoneForCategory } from './data/jewellery';
import { getMediaTransform } from './services/mediaTransform';
import {
  computePlacements,
  getDetectionNeeds,
  getPieceWearSlot,
} from './services/placementEngine';
import {
  analysisInRegion,
  analyzePortrait,
  fromRegion,
  getCloseUpRegion,
  getSearchTiles,
  medianLandmarks,
  toRegion,
} from './services/portraitAnalysisService';
import * as mediapipe from './services/mediapipeTryOn';

/** Plausible frontal face: `cx`, `cy`, `w` in source pixels of a W x H picture. */
function makeFace(cx, cy, w, W, H) {
  const at = (x, y, z = 0) => ({ x: (cx + x * w) / W, y: (cy + y * w) / H, z });
  const lm = Array.from({ length: 478 }, (_, i) =>
    at(0.3 * Math.cos(i), 0.35 * Math.sin(i))
  );
  Object.entries({
    10: [0, -0.62], 152: [0, 0.68], 33: [-0.32, -0.14], 263: [0.32, -0.14],
    133: [-0.13, -0.14], 362: [0.13, -0.14], 234: [-0.5, 0], 454: [0.5, 0],
    177: [-0.46, 0.2], 401: [0.46, 0.2], 1: [0, 0.14], 279: [0.11, 0.17], 49: [-0.11, 0.17],
    9: [0, -0.25], 168: [0, -0.15], 127: [-0.5, -0.1], 356: [0.5, -0.1], 132: [-0.48, 0.15], 361: [0.48, 0.15],
  }).forEach(([i, [x, y]]) => { lm[i] = at(x, y); });
  return lm;
}

function makeBody(cx, top, s, W, H) {
  const at = (x, y) => ({ x: (cx + x * s) / W, y: (top + y * s) / H, z: 0, visibility: 0.95 });
  const lm = Array.from({ length: 33 }, () => at(0, 0));
  Object.entries({
    11: [0.2, 0.18], 12: [-0.2, 0.18], 13: [0.27, 0.36], 14: [-0.27, 0.36], 15: [0.29, 0.52], 16: [-0.29, 0.52],
    23: [0.12, 0.52], 24: [-0.12, 0.52], 25: [0.12, 0.74], 26: [-0.12, 0.74], 27: [0.12, 0.94], 28: [-0.12, 0.94],
  }).forEach(([i, [x, y]]) => { lm[i] = at(x, y); });
  return lm;
}

const PIECES = [
  { id: 1, category: 'Earrings', audience: 'women' },
  { id: 2, category: 'Nose Pin', audience: 'women' },
  { id: 3, category: 'Necklace', audience: 'women' },
];
const view = (mediaW, mediaH, boxW, boxH, live) => ({
  mediaW, mediaH, boxW, boxH, mirrored: live, objectFit: live ? 'cover' : 'contain',
});

/** Overlay anchor expressed in source pixels, so both modes can be compared. */
function inPicture(anchor, v) {
  const t = getMediaTransform(v.mediaW, v.mediaH, v.boxW, v.boxH, v.objectFit);
  const x = ((anchor.x / 100) * v.boxW - t.offsetX) / t.scale;
  return {
    x: v.mirrored ? v.mediaW - x : x,
    y: ((anchor.y / 100) * v.boxH - t.offsetY) / t.scale,
    size: anchor.scale / t.scale,
  };
}

test.each([[300], [150], [70]])(
  'live and upload place the same pieces on the same spot of a %ipx wide face',
  (faceW) => {
    const face = makeFace(640, 300, faceW, 1280, 720);
    const live = view(1280, 720, 845, 528, true);
    const photo = view(1280, 720, 845, 747, false);
    const a = computePlacements({ face }, PIECES, live);
    const b = computePlacements({ face }, PIECES, photo);
    ['earrings', 'nosepin', 'necklace'].forEach((slot) => {
      const sort = (list, v) => list.map((p) => inPicture(p, v)).sort((p, q) => p.x - q.x);
      const inLive = sort(a.anchorsBySlot[slot], live);
      const inPhoto = sort(b.anchorsBySlot[slot], photo);
      expect(inPhoto).toHaveLength(inLive.length);
      // The nose pin sits on one side, which mirrors; its height and size must still agree
      inLive.forEach((p, i) => {
        if (slot !== 'nosepin') expect(Math.abs(p.x - inPhoto[i].x)).toBeLessThan(faceW * 0.03);
        expect(Math.abs(p.y - inPhoto[i].y)).toBeLessThan(faceW * 0.03);
        expect(inPhoto[i].size / p.size).toBeCloseTo(1, 1);
      });
    });
  }
);

test('jewellery keeps its proportion to the face when the person is far away', () => {
  const v = view(1280, 720, 845, 747, false);
  const size = (w) => {
    const r = computePlacements({ face: makeFace(640, 300, w, 1280, 720) }, PIECES, v);
    return ['earrings', 'nosepin', 'necklace'].map((s) => r.anchorsBySlot[s][0].scale / w);
  };
  const near = size(260);
  size(65).forEach((ratio, i) => expect(ratio / near[i]).toBeCloseTo(1, 1));
});

test('parts that are not in the picture are reported, never placed at a default spot', () => {
  const v = view(1280, 720, 845, 747, false);
  const pieces = [...PIECES, { id: 4, category: 'Ring' }, { id: 5, category: 'Bangle' }];
  const r = computePlacements({ face: null, hand: null, body: null }, pieces, v);
  expect(r.anchorsBySlot).toEqual({});
  expect(r.ringPose).toBeNull();
  expect(r.braceletPose).toBeNull();
  expect(r.missingParts).toEqual(['face', 'neck', 'fingers', 'wrist']);
});

test('waist and ankle categories get their own zones and follow the body', () => {
  ['Ottiyanam', 'Oddiyanam', 'Vaddanam', 'Waist Chain', 'Hip Chain'].forEach((c) =>
    expect(getTryOnZoneForCategory(c)).toBe('waist')
  );
  ['Anklet', 'Anklets', 'Kolusu', 'Payal'].forEach((c) =>
    expect(getTryOnZoneForCategory(c)).toBe('anklet')
  );
  expect(getTryOnZoneForCategory('Chain')).toBe('necklace');
  expect(getTryOnZoneForCategory('Bracelet')).toBe('bracelet');
  expect(getDetectionNeeds(['waist']).fullBody).toBe(true);

  const pieces = [{ id: 1, category: 'Ottiyanam' }, { id: 2, category: 'Anklet' }];
  const v = view(1000, 1000, 800, 800, false);
  const place = (cx, s) => computePlacements({ body: makeBody(cx, 20, s, 1000, 1000) }, pieces, v);
  const big = place(500, 900);
  const small = place(300, 450);
  const [waist] = big.anchorsBySlot.waist;
  // Between shoulders (18%) and hips (52%), nearer the hips
  expect(waist.x).toBeCloseTo(50, 0);
  expect(waist.y).toBeGreaterThan(38);
  expect(waist.y).toBeLessThan(48);
  expect(waist.scale / small.anchorsBySlot.waist[0].scale).toBeCloseTo(2, 1);
  expect(small.anchorsBySlot.waist[0].x).toBeCloseTo(30, 0);

  expect(big.ankletPoses.map((p) => p.side)).toEqual(['left', 'right']);
  big.ankletPoses.forEach((p) => {
    expect(p.yPct).toBeGreaterThan(76);
    expect(p.yPct).toBeLessThan(90);
  });
});

test('short and long necklaces are tracked separately', () => {
  expect(getPieceWearSlot({ category: 'Necklace' })).toBe('necklace');
  expect(getPieceWearSlot({ category: 'Haram' })).toBe('necklace-haram');
});

test('region coordinates round-trip and the median ignores one bad reading', () => {
  const face = makeFace(900, 700, 120, 3000, 2000);
  const region = { x: 700, y: 500, w: 400, h: 380 };
  const back = fromRegion(toRegion(face, region, 3000, 2000), region, 3000, 2000);
  expect(back[152].x).toBeCloseTo(face[152].x, 6);
  expect(back[152].y).toBeCloseTo(face[152].y, 6);

  const wrong = face.map((p) => ({ ...p, x: p.x + 0.2 }));
  expect(medianLandmarks([face, wrong, face])[1].x).toBeCloseTo(face[1].x, 6);
});

test('search tiles cover the whole photo', () => {
  getSearchTiles(3000, 1800).forEach((tiles) => {
    for (let x = 10; x < 3000; x += 190) {
      for (let y = 10; y < 1800; y += 190) {
        expect(tiles.some((t) => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h)).toBe(true);
      }
    }
  });
});

test('a distant person is shown closer with every needed part in view; a close one is not', () => {
  const analysis = (w) => ({ faceLm: makeFace(1500, 1000, w, 3000, 3600), width: 3000, height: 3600 });
  const region = getCloseUpRegion(analysis(200), ['necklace', 'earrings'], 1.13);
  expect(region.w).toBeLessThan(1500);
  expect(region.x).toBeLessThan(1500 - 200);
  expect(region.x + region.w).toBeGreaterThan(1500 + 200);
  const inside = analysisInRegion(analysis(200), region);
  inside.faceLm.forEach((p) => {
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(1);
  });
  expect(getCloseUpRegion(analysis(1700), ['necklace'], 1.13)).toBeNull();
  // A hand is needed too, but isn't in the photo: keep the whole photo
  expect(getCloseUpRegion(analysis(200), ['necklace', 'ring'], 1.13)).toBeNull();
});

test('a photo is searched in close-up when the first look finds nobody, and read only once', async () => {
  const W = 3000;
  const H = 2000;
  const face = makeFace(2400, 1400, 150, W, H);
  const drawn = {};
  const ctx = {
    drawImage: (img, x, y, w, h) => Object.assign(drawn, { x, y, w, h }),
  };
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ctx;
  const img = { naturalWidth: W, naturalHeight: H };
  const detect = jest.fn((source) => {
    if (source === img) return { faceLandmarks: [] };
    // Like the real detector: only sees a face that fills enough of the picture
    const lm = toRegion(face, drawn, W, H);
    const fits = lm.every((p) => p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1);
    return { faceLandmarks: fits && 150 / drawn.w > 0.1 ? [lm] : [] };
  });
  jest.spyOn(mediapipe, 'getFaceLandmarker').mockResolvedValue({ detect });
  try {
    const needs = getDetectionNeeds(['earrings']);
    const first = await analyzePortrait(img, needs);
    expect(first.faceLm[152].x).toBeCloseTo(face[152].x, 4);
    expect(first.faceLm[152].y).toBeCloseTo(face[152].y, 4);
    const calls = detect.mock.calls.length;
    await analyzePortrait(img, needs, { previous: first });
    expect(detect).toHaveBeenCalledTimes(calls);
  } finally {
    HTMLCanvasElement.prototype.getContext = original;
    jest.restoreAllMocks();
  }
});

test('a body that is clear in the whole photo is not measured again in close-ups', async () => {
  const body = makeBody(500, 20, 900, 1000, 1000);
  const detect = jest.fn(() => ({ landmarks: [body] }));
  jest.spyOn(mediapipe, 'getPoseLandmarker').mockResolvedValue({ detect });
  try {
    const result = await analyzePortrait({ naturalWidth: 1000, naturalHeight: 1000 }, { body: true });
    expect(result.poseLm).toBe(body);
    expect(detect).toHaveBeenCalledTimes(1);
  } finally {
    jest.restoreAllMocks();
  }
});
