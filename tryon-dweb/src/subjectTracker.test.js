import {
  buildPeople,
  choosePrimaryPerson,
  createSubjectTracker,
  pickSubjectHand,
} from './services/subjectTracker';
import { analyzePortrait, findPeople } from './services/portraitAnalysisService';
import * as mediapipe from './services/mediapipeTryOn';

const W = 1280;
const H = 720;

/** Face of width `w` at (cx, cy) in pixels. */
function makeFace(cx, cy, w) {
  const at = (x, y) => ({ x: (cx + x * w) / W, y: (cy + y * w) / H, z: 0 });
  const lm = Array.from({ length: 478 }, (_, i) => at(0.3 * Math.cos(i), 0.35 * Math.sin(i)));
  lm[234] = at(-0.5, 0);
  lm[454] = at(0.5, 0);
  lm[10] = at(0, -0.62);
  lm[152] = at(0, 0.68);
  lm[1] = at(0, 0.1);
  return lm;
}

function makeBody(cx, cy, w, wrists = {}) {
  const at = (x, y, visibility = 0.9) => ({ x: (cx + x * w) / W, y: (cy + y * w) / H, z: 0, visibility });
  const lm = Array.from({ length: 33 }, () => at(0, 3, 0));
  lm[0] = at(0, 0.1);
  lm[11] = at(1.1, 1.3);
  lm[12] = at(-1.1, 1.3);
  lm[15] = wrists.left ? { x: wrists.left[0] / W, y: wrists.left[1] / H, visibility: 0.9 } : at(1.3, 3.4, 0.1);
  lm[16] = wrists.right ? { x: wrists.right[0] / W, y: wrists.right[1] / H, visibility: 0.9 } : at(-1.3, 3.4, 0.1);
  return lm;
}

/** Open hand: wrist at (x, y), `size` tall, fingers up. */
function makeHand(x, y, size) {
  const lm = Array.from({ length: 21 }, (_, i) => ({ x: x / W, y: (y - (size * i) / 21) / H, z: 0 }));
  lm[9] = { x: x / W, y: (y - size / 2) / H, z: 0 };
  lm[5] = { x: (x - size * 0.2) / W, y: (y - size / 2) / H, z: 0 };
  lm[17] = { x: (x + size * 0.2) / W, y: (y - size / 2) / H, z: 0 };
  return lm;
}

/** Runs the tracker on scenes; `scene(t)` returns [name, cx, cy, width][] or null entries. */
function createRun() {
  const tracker = createSubjectTracker();
  let now = 1000;
  let state = null;
  const names = new Map();
  const step = (scene, media = null) => {
    now += 100;
    const people = scene.filter(Boolean).map(([name, x, y, w]) => {
      const face = makeFace(x, y, w);
      names.set(face, name);
      return face;
    });
    state = tracker.update(buildPeople(people, [], W, H), { now, W, H, media });
    return state.primary ? names.get(state.primary.face) : null;
  };
  return {
    tracker,
    step,
    run(frames, scene, media) {
      const seen = new Set();
      for (let i = 0; i < frames; i++) seen.add(step(scene(i / frames), media));
      return [...seen];
    },
    pick: (name) =>
      tracker.select(state.people.find((p) => names.get(p.person.face) === name).id, now),
    get state() {
      return state;
    },
  };
}

test('only one of three people is the wearer, and background movement never changes that', () => {
  const r = createRun();
  const seen = r.run(80, (t) => [
    ['back', 200 + 700 * t, 200, 70],
    ['me', 640 + 30 * Math.sin(t * 9), 330, 180],
    ['side', 1150, 260, 90],
  ]);
  expect(seen).toEqual(['me']);
  expect(r.state.people).toHaveLength(3);
  expect(r.state.people.filter((p) => p.isPrimary)).toHaveLength(1);
});

test('someone briefly coming closer to the camera does not take the jewellery', () => {
  const r = createRun();
  r.run(20, () => [['me', 640, 330, 130], ['other', 300, 300, 90]]);
  // Grows to three times the size for 2.5 s, then steps back
  expect(r.run(5, (t) => [['me', 640, 330, 130], ['other', 300 + 60 * t, 300, 90 + 200 * t]])).toEqual(['me']);
  expect(r.run(25, () => [['me', 640, 330, 130], ['other', 360, 300, 300]])).toEqual(['me']);
  expect(r.run(10, () => [['me', 640, 330, 130], ['other', 300, 300, 200]])).toEqual(['me']);
});

test('the person the user picked keeps the jewellery, however small, until changed', () => {
  const r = createRun();
  const scene = () => [['big', 560, 330, 220], ['small', 1000, 250, 80]];
  expect(r.run(10, scene)).toEqual(['big']);
  r.pick('small');
  expect(r.run(150, scene)).toEqual(['small']);
  r.tracker.release();
  expect(r.run(5, scene)).toEqual(['big']);
});

test('a picked wearer who leaves is not replaced by anyone', () => {
  const r = createRun();
  const other = ['other', 400, 330, 170];
  r.run(10, () => [['me', 800, 330, 170], other]);
  r.pick('me');
  r.step([['me', 800, 330, 170], other]);
  expect(r.run(150, () => [other])).toEqual([null]);
  expect(r.state.status).toBe('paused');
});

test('without a pick, a bystander only takes over when standing where a subject stands', () => {
  const r = createRun();
  r.run(20, () => [['me', 640, 330, 180], ['back', 900, 220, 70]]);
  expect(r.run(100, () => [['back', 900, 220, 70]])).toEqual([null]);
  expect(r.run(30, (t) => [['back', 900 - 260 * t, 220 + 100 * t, 70 + 110 * t]])).toEqual([null]);
  expect(r.run(15, () => [['back', 640, 320, 180]])).toContain('back');
});

test('people at the sides of the frame are not chosen automatically', () => {
  const r = createRun();
  expect(r.run(10, () => [['side', 60, 300, 150]])).toEqual([null]);
  expect(r.run(10, () => [['side', 60, 300, 150], ['me', 700, 300, 120]])).toEqual([null, 'me'].slice(1));
});

test('short gaps and quick movement keep the same id', () => {
  const r = createRun();
  r.run(10, () => [['me', 500, 330, 150]]);
  const { primaryId } = r.state;
  r.step([]);
  r.step([]);
  expect(r.step([['me', 560, 340, 150]])).toBe('me');
  r.run(6, (t) => [['me', 560 + 500 * t, 340, 150]]);
  expect(r.state.primaryId).toBe(primaryId);
  expect(r.state.people).toHaveLength(1);
});

describe('with clothes visible', () => {
  const COLOURS = { me: [180, 30, 40], other: [30, 60, 190], twin: [176, 36, 44] };
  let original;
  let scene = [];
  beforeAll(() => {
    original = HTMLCanvasElement.prototype.getContext;
    // Each person's clothes are one colour; the region read belongs to whoever is above it
    let colour = [0, 0, 0];
    HTMLCanvasElement.prototype.getContext = () => ({
      drawImage: (media, x, y, w) => {
        const cx = x + w / 2;
        const near = scene
          .filter(Boolean)
          .sort((a, b) => Math.abs(a[1] - cx) - Math.abs(b[1] - cx) || b[3] - a[3])[0];
        colour = COLOURS[near?.[0]] || [0, 0, 0];
      },
      getImageData: (a, b, w, h) => ({
        data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : colour[i % 4])),
      }),
    });
  });
  afterAll(() => {
    HTMLCanvasElement.prototype.getContext = original;
  });
  const play = (r, frames, make) => {
    const seen = [];
    for (let i = 0; i < frames; i++) {
      scene = make(i / frames);
      seen.push(r.step(scene, {}));
    }
    return [...new Set(seen)];
  };

  test('the jewellery does not jump when someone walks in front of the wearer', () => {
    const r = createRun();
    play(r, 20, () => [['me', 640, 330, 150], ['other', 200, 330, 160]]);
    const seen = play(r, 30, (t) => {
      const x = 200 + 900 * t;
      const hidden = Math.abs(x - 640) < 130;
      return [hidden ? null : ['me', 640, 330, 150], ['other', x, 330, 160]];
    });
    expect(seen).not.toContain('other');
    expect(play(r, 10, () => [['me', 640, 330, 150], ['other', 1100, 330, 160]])).toEqual(['me']);
  });

  test('someone slowly crossing for seconds never gets it; the wearer has it again at once', () => {
    const r = createRun();
    play(r, 20, () => [['me', 640, 330, 150]]);
    const seen = play(r, 80, (t) => {
      const x = 1400 * t - 60;
      return [Math.abs(x - 640) < 340 ? null : ['me', 640, 330, 150], ['other', x, 330, 160]];
    });
    expect(seen).not.toContain('other');
    expect(play(r, 3, () => [['me', 640, 330, 150]])).toEqual(['me']);
  });

  test('a wearer who was only hidden gets the jewellery back from an automatic replacement', () => {
    const r = createRun();
    play(r, 20, () => [['me', 640, 330, 150]]);
    play(r, 6, () => []);
    expect(play(r, 45, () => [['other', 560, 330, 160]])).toEqual([null, 'other']);
    expect(play(r, 5, () => [['other', 560, 330, 160], ['me', 900, 330, 150]])).toEqual(['me']);
  });

  test('a wearer who rushes back in is followed even when an old position was seen first', () => {
    const r = createRun();
    play(r, 20, () => [['me', 640, 330, 150]]);
    play(r, 12, () => []);
    play(r, 1, () => [['me', 100, 330, 150]]);
    play(r, 1, () => []);
    // Too far from the last position to be connected by movement alone
    expect(play(r, 8, () => [['me', 640, 330, 150]])).toEqual(['me']);
  });

  test('a stranger standing where the wearer was is not mistaken for them', () => {
    const r = createRun();
    play(r, 20, () => [['me', 640, 330, 150]]);
    r.pick('me');
    play(r, 3, () => [['me', 640, 330, 150]]);
    play(r, 12, () => [['me', 640, 330, 150]]);
    play(r, 6, () => []);
    expect(play(r, 60, () => [['other', 640, 330, 155]])).toEqual([null]);
  });

  test('a picked wearer who covers someone else and steps far back is still the wearer', () => {
    const r = createRun();
    const other = ['other', 640, 330, 190];
    play(r, 20, () => [other, ['me', 300, 330, 200]]);
    r.pick('me');
    const seen = [
      ...play(r, 10, () => [other, ['me', 300, 330, 200]]),
      // Right in front of the other person: only one face is found
      ...play(r, 10, (t) => [Math.abs(300 + 340 * t - 640) < 250 ? null : other, ['me', 300 + 340 * t, 330, 210]]),
      ...play(r, 15, () => [['me', 640, 330, 210]]),
      ...play(r, 15, () => []),
      ...play(r, 15, () => [other, ['me', 1000, 250, 60]]),
    ];
    expect(seen).not.toContain('other');
    expect(play(r, 5, () => [other, ['me', 1000, 250, 60]])).toEqual(['me']);
  });

  test('a wearer picked while standing close to someone is recognised later', () => {
    const r = createRun();
    const other = ['other', 640, 330, 190];
    play(r, 2, () => [other, ['me', 800, 330, 150]]);
    r.pick('me');
    play(r, 20, () => [other, ['me', 800, 330, 150]]);
    play(r, 30, () => [other]);
    expect(play(r, 5, () => [other, ['me', 200, 300, 70]])).toEqual(['me']);
  });

  test('a picked wearer is recognised on coming back, with the same id', () => {
    const r = createRun();
    play(r, 10, () => [['me', 640, 330, 150], ['other', 300, 330, 150]]);
    r.pick('me');
    play(r, 20, () => [['me', 640, 330, 150], ['other', 300, 330, 150]]);
    const { primaryId } = r.state;
    expect(play(r, 40, () => [['other', 300, 330, 150]])).toEqual([null]);
    expect(play(r, 5, () => [['me', 1000, 330, 140], ['other', 300, 330, 150]])).toEqual(['me']);
    expect(r.state.primaryId).toBe(primaryId);
  });
});

test('each body goes to its own face, and a leftover body is its own person', () => {
  const faces = [makeFace(400, 300, 120), makeFace(700, 300, 100)];
  const bodies = [makeBody(1050, 300, 100), makeBody(702, 300, 100), makeBody(398, 300, 120)];
  const people = buildPeople(faces, bodies, W, H);
  expect(people).toHaveLength(3);
  expect(people[0].body).toBe(bodies[2]);
  expect(people[1].body).toBe(bodies[1]);
  expect(people[2]).toMatchObject({ face: null, body: bodies[0] });
  // Bodies from an earlier frame can't add anyone
  expect(buildPeople(faces, bodies, W, H, { attachOnly: true })).toHaveLength(2);
});

test('people too far away for landmarks are listed and can be picked, but never chosen automatically', () => {
  const tracker = createSubjectTracker();
  const near = makeFace(640, 330, 180);
  const heads = [{ x: 645, y: 325, size: 175 }, { x: 200, y: 250, size: 50 }];
  const update = (faces, now) =>
    tracker.update(buildPeople(faces, [], W, H, { heads }), { now, W, H });
  const first = update([near], 100);
  expect(first.people).toHaveLength(2);
  expect(first.primary.face).toBe(near);
  const far = first.people.find((p) => !p.isPrimary);
  tracker.select(far.id, 150);
  const second = update([near], 200);
  expect(second.primaryId).toBe(far.id);
  expect(second.primary.face).toBeNull();
  // Zoomed in, their landmarks arrive: same person
  const small = makeFace(202, 251, 52);
  const third = update([small], 300);
  expect(third.primaryId).toBe(far.id);
  expect(third.primary.face).toBe(small);

  const alone = createSubjectTracker();
  expect(
    alone.update(buildPeople([], [], W, H, { heads }), { now: 100, W, H }).status
  ).toBe('searching');
});

test("another person's hand is never used, even when it is the larger one", () => {
  const people = buildPeople(
    [makeFace(400, 250, 130), makeFace(850, 250, 130)],
    [makeBody(400, 250, 130, { left: [520, 560] }), makeBody(850, 250, 130, { right: [740, 560] })],
    W,
    H
  );
  const [me, other] = people;
  const mine = makeHand(522, 558, 110);
  const theirs = makeHand(742, 558, 170);
  expect(pickSubjectHand([theirs, mine], people, me, W, H)).toBe(1);
  expect(pickSubjectHand([theirs], people, me, W, H)).toBe(-1);
  expect(pickSubjectHand([theirs, mine], people, other, W, H)).toBe(0);
  // Wearer out of sight: the others' hands stay bare
  expect(pickSubjectHand([theirs, mine], people, null, W, H)).toBe(-1);
});

test('a hand held up to the camera works with nobody, or only distant people, in view', () => {
  const hand = makeHand(640, 600, 420);
  expect(pickSubjectHand([hand], [], null, W, H)).toBe(0);
  const distant = buildPeople([makeFace(900, 150, 60)], [], W, H);
  expect(pickSubjectHand([hand], distant, null, W, H)).toBe(0);
});

test('the main subject of a photo is the large, central, sharp one', () => {
  const people = buildPeople([makeFace(1180, 300, 150), makeFace(600, 320, 140), makeFace(300, 200, 60)], [], W, H);
  expect(choosePrimaryPerson(people, W).head.x).toBeCloseTo(600, 0);
  // Out of focus in front of the camera
  people[0].head.x = 700;
  people[0].sharpness = 0;
  expect(choosePrimaryPerson(people, W).head.x).toBeCloseTo(600, 0);
});

test('a photo lists everyone and only measures the chosen person', async () => {
  const faces = [makeFace(900, 300, 120), makeFace(350, 300, 110)];
  const bodies = [
    makeBody(900, 300, 120, { right: [790, 620] }),
    makeBody(350, 300, 110, { left: [470, 620] }),
  ];
  const hands = [makeHand(792, 618, 150), makeHand(468, 618, 100)];
  jest.spyOn(mediapipe, 'getFaceLandmarker').mockResolvedValue({ detect: () => ({ faceLandmarks: faces }) });
  jest.spyOn(mediapipe, 'getPoseLandmarker').mockResolvedValue({ detect: () => ({ landmarks: bodies }) });
  jest.spyOn(mediapipe, 'getHandLandmarker').mockResolvedValue({
    detect: () => ({ landmarks: hands, handednesses: [[{ categoryName: 'Right' }], [{ categoryName: 'Left' }]] }),
  });
  try {
    const img = { naturalWidth: W, naturalHeight: H };
    const needs = { face: true, hand: true, body: true };
    const found = await findPeople(img, needs);
    expect(found.list.map((p) => [p.number, Math.round(p.head.x)])).toEqual([[1, 350], [2, 900]]);
    const [left, right] = found.list;
    const a = await analyzePortrait(img, needs, { people: found.list, subject: left });
    expect([a.faceLm, a.poseLm, a.handLm]).toEqual([faces[1], bodies[1], hands[1]]);
    expect(a.handedness).toBe('Left');
    const b = await analyzePortrait(img, needs, { people: found.list, subject: right });
    expect([b.faceLm, b.poseLm, b.handLm]).toEqual([faces[0], bodies[0], hands[0]]);
    expect(b.handedness).toBe('Right');
    // Asking again keeps everyone's number
    const again = await findPeople(img, needs, { previous: found });
    expect(again.list.map((p) => p.id)).toEqual(found.list.map((p) => p.id));
  } finally {
    jest.restoreAllMocks();
  }
});
