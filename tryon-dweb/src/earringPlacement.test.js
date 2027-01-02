import { act, fireEvent, render, screen, within } from '@testing-library/react';
import TryOnStudio from './components/TryOnStudio';
import {
  EARRING_PLACEMENTS,
  getDefaultEarringPlacement,
  normalizeEarringStack,
  supportsEarringPlacement,
} from './data/earringPlacements';
import { getEarringFitScale } from './services/earringImageService';
import {
  measureEarContour,
  resolveEarringPlacementAnchors,
} from './services/earringPlacementService';
import { computeFaceAnchors, smoothAnchors } from './services/mediapipeTryOn';

const BOX = { mediaW: 1000, mediaH: 1000, boxW: 1000, boxH: 1000 };

// Proportions of MediaPipe's canonical face, rotatable around the vertical (yaw) and view (roll) axes
function makeFace({ yaw = 0, roll = 0, size = 0.03, midface = 1, cx = 0.5, cy = 0.5 } = {}) {
  const points = {
    10: [0, 8.3, 4.5], 152: [0, -9.4, 4.3], 1: [0, -1.1, 7.5], 2: [0, -2.1 * midface, 6],
    33: [-4.4, 2.7, 3.2], 263: [4.4, 2.7, 3.2],
    105: [-4.5, 4.7 * midface, 4.6], 334: [4.5, 4.7 * midface, 4.6],
    234: [-7.7, 0.7, -2.4], 454: [7.7, 0.7, -2.4],
    127: [-7.7, 2.4, -2], 356: [7.7, 2.4, -2],
    93: [-7.5, -1, -2.4], 323: [7.5, -1, -2.4],
    132: [-7.3, -2.9, -2.2], 361: [7.3, -2.9, -2.2],
    177: [-7, -3.5, -1], 401: [7, -3.5, -1],
  };
  const y = (yaw * Math.PI) / 180;
  const r = (roll * Math.PI) / 180;
  const face = Array.from({ length: 468 }, () => ({ x: cx, y: cy, z: 0 }));
  Object.entries(points).forEach(([idx, [px, py, pz]]) => {
    const x = px * Math.cos(y) + pz * Math.sin(y);
    const down = -py;
    face[idx] = {
      x: cx + (x * Math.cos(r) - down * Math.sin(r)) * size,
      y: cy + (x * Math.sin(r) + down * Math.cos(r)) * size,
      z: 0,
    };
  });
  return face;
}

const track = (face, options = {}) =>
  computeFaceAnchors(face, 'earrings', { ...BOX, category: 'Earrings', audience: 'womens', ...options }).anchors;
const place = (anchors, id, stack) => resolveEarringPlacementAnchors(anchors, id, stack);
const offset = (anchors, id, ear = 0) => {
  const [p] = place([anchors[ear]], id);
  return { x: p.x - anchors[ear].x, y: p.y - anchors[ear].y };
};

test('offers the five placements to women\'s earrings only, including future products', () => {
  expect(EARRING_PLACEMENTS.map((p) => p.label)).toEqual([
    'Lobe', 'Stacked Lobe', 'High Lobe', 'Snug', 'Helix',
  ]);
  expect(supportsEarringPlacement({ category: 'Earrings', audience: 'womens' })).toBe(true);
  expect(supportsEarringPlacement({ category: 'Jhumka', audience: 'womens' })).toBe(true);
  expect(supportsEarringPlacement({ category: 'Gents Stud', audience: 'mens' })).toBe(false);
  expect(supportsEarringPlacement({ category: 'Ring', audience: 'womens' })).toBe(false);
  expect(getDefaultEarringPlacement({ category: 'Earrings', name: 'Gold Jhumka' })).toBe('lobe');
  expect(getDefaultEarringPlacement({ category: 'Helix Earrings', name: 'Tiny Star' })).toBe('helix');
});

test('places every variant in anatomical order on both ears and leaves Lobe unchanged', () => {
  const anchors = track(makeFace());
  expect(place(anchors, 'lobe')).toBe(anchors);
  const earMm = (pct) => (pct / (15.4 * 3)) * 145;
  [0, 1].forEach((ear) => {
    const outward = ear === 0 ? -1 : 1;
    const high = offset(anchors, 'high-lobe', ear);
    const snug = offset(anchors, 'snug', ear);
    const helix = offset(anchors, 'helix', ear);
    expect(-high.y).toBeGreaterThan(0);
    expect(-snug.y).toBeGreaterThan(-high.y);
    expect(-helix.y).toBeGreaterThan(-snug.y);
    expect(earMm(-high.y)).toBeGreaterThan(5);
    expect(earMm(-high.y)).toBeLessThan(13);
    expect(earMm(-helix.y)).toBeGreaterThan(34);
    expect(earMm(-helix.y)).toBeLessThan(55);
    // The helix is the outermost spot
    expect(outward * helix.x).toBeGreaterThan(outward * snug.x);
    expect(outward * helix.x).toBeGreaterThan(0);
  });
  // Mirror images of each other
  expect(offset(anchors, 'helix', 0).x).toBeCloseTo(-offset(anchors, 'helix', 1).x, 4);
});

test('adapts to ear proportions, distance, head tilt and head turn', () => {
  const normal = track(makeFace());
  const longMidface = track(makeFace({ midface: 1.12 }));
  expect(-offset(longMidface, 'helix').y).toBeGreaterThan(-offset(normal, 'helix').y * 1.03);

  // Twice as close: the same spot on an ear twice as large
  const near = track(makeFace({ size: 0.03 }));
  const far = track(makeFace({ size: 0.015 }));
  expect(offset(near, 'helix').y / offset(far, 'helix').y).toBeCloseTo(2, 2);

  // Tilting the head rotates the position around the lobe
  const tilted = track(makeFace({ roll: 20 }));
  const a = offset(normal, 'helix');
  const b = offset(tilted, 'helix');
  const turned = (Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x)) * (180 / Math.PI);
  expect(turned).toBeCloseTo(20, 0);
  expect(Math.hypot(b.x, b.y)).toBeCloseTo(Math.hypot(a.x, a.y), 1);

  // Turning shows more of the near ear and hides the far one
  const yawed = track(makeFace({ yaw: 30 }));
  const shown = yawed.findIndex((anchor) => anchor.opacity === 1);
  expect(yawed.filter((anchor) => anchor.opacity === 1)).toHaveLength(1);
  const depth = (anchors, ear) => anchors[ear].ear.rimGeom[3];
  expect(depth(yawed, shown)).toBeGreaterThan(depth(normal, shown) * 1.3);
  // ...and the piece turns towards the camera with it
  expect(Math.abs(yawed[shown].ear.surfaceDeg)).toBeLessThan(Math.abs(normal[shown].ear.surfaceDeg));
});

test('follows the measured outline of small, large and narrow ears and ignores hair', () => {
  const [anchor] = track(makeFace());
  const lobe = { px: anchor.x * 10, py: anchor.y * 10 };
  const width = 15.4 * 30;
  // An ear `rim` times as deep and `tall` times as high as the average one
  const earOf = (rim, tall) => (x, y) => {
    const f = anchor.ear;
    const across = -(x - lobe.px) / width + f.lobeOut;
    const v = 0.13 + ((-(y - lobe.py) / width) / f.riseGeom) * 0.87;
    return across < f.rimGeom[3] * rim && v < tall;
  };
  const fit = (isSkin) => {
    const ear = { ...anchor.ear, ...measureEarContour(anchor.ear, lobe, width, isSkin) };
    return { ear, helix: offset([{ ...anchor, ear }], 'helix') };
  };
  const average = fit(earOf(1, 1));
  const wide = fit(earOf(1.3, 1));
  const short = fit(earOf(1, 0.88));
  expect(average.ear.topRatio).toBeCloseTo(1, 1);
  expect(wide.helix.x).toBeLessThan(average.helix.x - 0.3);
  expect(-short.helix.y).toBeLessThan(-average.helix.y * 0.95);

  // Ear covered by hair, or bare neck everywhere: nothing measurable, landmarks decide
  [() => false, () => true].forEach((isSkin) => {
    const { ear, helix } = fit(isSkin);
    expect(ear.rimRatio).toBeNull();
    expect(ear.topRatio).toBeNull();
    expect(helix).toEqual(offset([anchor], 'helix'));
  });
});

test('Stacked Lobe spaces each earring separately, keeps them apart and on the ear', () => {
  const anchors = track(makeFace());
  const left = (stack) => place(anchors, 'stacked-lobe', stack).filter((a) => a.key.startsWith('ear-left'));
  const base = left();
  expect(base).toHaveLength(3);
  expect(base[0].x).toBeCloseTo(anchors[0].x, 4);
  expect(base[0].y).toBeCloseTo(anchors[0].y, 4);
  expect(base[1].y).toBeLessThan(base[0].y);
  expect(base[2].y).toBeLessThan(base[1].y);
  expect(new Set(place(anchors, 'stacked-lobe').map((a) => a.key)).size).toBe(6);

  const moved = left({ count: 3, items: [{}, { gap: 0.15 }, { align: 0.2 }] });
  expect(moved[0].y).toBeCloseTo(base[0].y, 4);
  expect(moved[1].y).toBeLessThan(base[1].y);
  expect(moved[1].x).toBeLessThan(base[1].x + 0.5);
  expect(moved[2].y - moved[1].y).toBeCloseTo(base[2].y - base[1].y, 1);
  expect(moved[2].x).toBeLessThan(base[2].x);

  // Neighbours never overlap: half of each size fits in the distance between them
  const mmPerPct = 145 / (15.4 * 3);
  [0.06, 0.1, 0.16].forEach((gap) => {
    const s = left({ count: 4, items: [{}, { gap }, { gap }, { gap }] });
    for (let i = 1; i < s.length; i++) {
      const distance = Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y) * mmPerPct;
      expect((s[i].maxEarringMm.stud + s[i - 1].maxEarringMm.stud) / 2).toBeLessThanOrEqual(distance);
    }
  });
  expect(normalizeEarringStack({ count: 9, items: [{ gap: 5 }] })).toMatchObject({ count: 3, items: [{ gap: 0.08 }, {}, {}, {}] });
});

test('limits jewellery size to the placement without changing normal sizes', () => {
  const stud = { aspect: 1, isStud: true };
  const drop = { aspect: 0.5, isStud: false };
  const full = getEarringFitScale(stud);
  expect(getEarringFitScale(stud, { maxMm: { stud: 6.5, drop: 14 } })).toBeCloseTo(full / 2, 4);
  expect(getEarringFitScale(stud, { maxMm: { stud: 40, drop: 40 } })).toBe(full);
  expect(getEarringFitScale(drop, { maxMm: { stud: 9, drop: null } })).toBe(getEarringFitScale(drop));
  expect(getEarringFitScale(null)).toBe(1);
});

test('stays still under camera noise, follows turns, and keeps the ear shape while hidden', () => {
  let noise = 1;
  const jitter = (face) => face.map((p) => {
    noise = (noise * 16807) % 2147483647;
    return { ...p, x: p.x + ((noise % 100) / 100 - 0.5) * 0.0012 };
  });
  let state = track(makeFace());
  const ys = [];
  for (let i = 0; i < 60; i++) {
    state = smoothAnchors(state, track(jitter(makeFace())), 33);
    if (i > 20) ys.push(place(state, 'helix')[0].x);
  }
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.3);

  for (let i = 0; i < 40; i++) state = smoothAnchors(state, track(makeFace({ yaw: 25 })), 33);
  const settled = track(makeFace({ yaw: 25 }));
  const ear = settled.findIndex((a) => a.opacity === 1);
  expect(place(state, 'helix')[ear].x).toBeCloseTo(place(settled, 'helix')[ear].x, 0);
  expect(place(state, 'helix')[ear].y).toBeCloseTo(place(settled, 'helix')[ear].y, 0);

  const measured = settled.map((a) => ({ ...a, ear: { ...a.ear, topRatio: 1.1, rimRatio: [1, 1.2, null, 1.2, 1] } }));
  const hidden = smoothAnchors(measured, settled, 33);
  expect(hidden[ear].ear.topRatio).toBe(1.1);
  expect(hidden[ear].ear.rimRatio).toEqual([1, 1.2, null, 1.2, 1]);
});

const earring = {
  id: 1, name: 'Gold Jhumka', category: 'Earrings', audience: 'womens', tryOnZone: 'earrings',
  defaultPos: { x: 50, y: 45, scale: 1 }, images: [], renderSvg: () => <svg />,
};
const renderStudio = (piece) =>
  render(
    <TryOnStudio mode="try-on" pieces={[piece]} selectedPiece={piece} selectedAudience={piece.audience} onSelectPiece={() => {}} />
  );

test('studio shows the placement selector with per-earring stack controls for women only', () => {
  const { unmount } = renderStudio(earring);
  const group = screen.getByRole('group', { name: 'Earring placement' });
  expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(
    EARRING_PLACEMENTS.map((p) => p.label)
  );
  expect(within(group).getByRole('button', { name: 'Lobe' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByLabelText('Earring 2 spacing')).not.toBeInTheDocument();

  fireEvent.click(within(group).getByRole('button', { name: 'Stacked Lobe' }));
  expect(screen.getByLabelText('Earring 3 alignment')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Earring 2 spacing'), { target: { value: '0.14' } });
  expect(screen.getByLabelText('Earring 2 spacing')).toHaveValue('0.14');
  expect(screen.getByLabelText('Earring 3 spacing')).toHaveValue('0.1');
  fireEvent.click(within(screen.getByRole('group', { name: 'Number of stacked earrings' })).getByRole('button', { name: '2' }));
  expect(screen.queryByLabelText('Earring 3 spacing')).not.toBeInTheDocument();
  act(() => unmount());

  renderStudio({ ...earring, id: 2, name: 'Stud', category: 'Gents Stud', audience: 'mens' });
  expect(screen.queryByRole('group', { name: 'Earring placement' })).not.toBeInTheDocument();
});
