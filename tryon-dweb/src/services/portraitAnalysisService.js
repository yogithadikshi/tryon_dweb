import {
  getFaceLandmarker,
  getHandLandmarker,
  getPoseLandmarker,
  selectPrimaryFaceLandmarks,
  selectPrimaryPoseLandmarks,
  setTrackedSubjects,
} from './mediapipeTryOn';
import {
  MAX_PHOTO_PEOPLE,
  buildPeople,
  measureSharpness,
  pickSubjectHand,
  pickSubjectHands,
} from './subjectTracker';

/**
 * Reads an uploaded photo as carefully as live video is read. Live video gives the models many
 * frames of a tracked, zoomed-in face or hand; a photo gives one look at the whole picture, in
 * which a distant person is only a few pixels to the detector. So a photo is searched at several
 * scales, then each body part found is measured again in several close-ups, and the readings are
 * combined by their median.
 */

const CROP_MIN_SIDE = 448;
const CROP_MAX_SIDE = 1024;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Square region (source pixels) around a centre, cut to the picture. */
export function regionAround(cx, cy, size, W, H) {
  const x = clamp(cx - size / 2, 0, W);
  const y = clamp(cy - size / 2, 0, H);
  return {
    x,
    y,
    w: clamp(cx + size / 2, 0, W) - x,
    h: clamp(cy + size / 2, 0, H) - y,
  };
}

/** Overlapping tiles, coarse to fine, for finding someone small in a large photo. */
export function getSearchTiles(W, H) {
  return [
    [2, 0.6],
    [3, 0.42],
  ].map(([n, share]) => {
    const side = Math.max(W, H) * share;
    const w = Math.min(W, side);
    const h = Math.min(H, side);
    const tiles = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        tiles.push({ x: ((W - w) * i) / (n - 1), y: ((H - h) * j) / (n - 1), w, h });
      }
    }
    return tiles.filter((t, i) => tiles.findIndex((o) => o.x === t.x && o.y === t.y) === i);
  });
}

/** Landmarks measured inside a region, expressed in the whole picture. */
export function fromRegion(landmarks, region, W, H) {
  const mapped = landmarks.map((p) => ({
    ...p,
    x: (region.x + p.x * region.w) / W,
    y: (region.y + p.y * region.h) / H,
    z: ((p.z || 0) * region.w) / W,
  }));
  // Which hand it is (left or right) goes along
  if (landmarks.side) mapped.side = landmarks.side;
  return mapped;
}

/** Landmarks of the whole picture, expressed inside a region of it. */
export function toRegion(landmarks, region, W, H) {
  return (
    landmarks &&
    landmarks.map((p) => ({
      ...p,
      x: (p.x * W - region.x) / region.w,
      y: (p.y * H - region.y) / region.h,
      z: ((p.z || 0) * W) / region.w,
    }))
  );
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function medianLandmarks(readings) {
  if (readings.length < 2) return readings[0] || null;
  return readings[0].map((first, i) => {
    const out = { ...first };
    ['x', 'y', 'z', 'visibility', 'presence'].forEach((k) => {
      if (first[k] !== undefined) out[k] = median(readings.map((r) => r[i][k] ?? first[k]));
    });
    return out;
  });
}

/** Bounding box in source pixels. */
export function measureLandmarks(landmarks, W, H, indices = null) {
  const pts = indices ? indices.map((i) => landmarks[i]).filter(Boolean) : landmarks;
  const xs = pts.map((p) => p.x * W);
  const ys = pts.map((p) => p.y * H);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
}

/** Same body part as the reference, and not a neighbour's or a wrong guess. */
function agrees(candidate, reference, W, H) {
  const a = measureLandmarks(candidate, W, H);
  const b = measureLandmarks(reference, W, H);
  const ratio = a.size / Math.max(1, b.size);
  return Math.hypot(a.cx - b.cx, a.cy - b.cy) < b.size * 0.22 && ratio > 0.72 && ratio < 1.4;
}

function createCropper(img) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return (region) => {
    const side = Math.max(region.w, region.h);
    if (!(region.w > 8 && region.h > 8)) return null;
    const scale = clamp(side, CROP_MIN_SIDE, CROP_MAX_SIDE) / side;
    canvas.width = Math.round(region.w * scale);
    canvas.height = Math.round(region.h * scale);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, region.x, region.y, region.w, region.h, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
}

/** Let the page repaint between detections. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Finds one body part anywhere in the photo and measures it precisely.
 * `detect(source)` returns candidate landmark lists; `hints` are regions worth trying first.
 */
async function locate({
  img, W, H, crop, detect, choose, hints = [], zooms, trustShare, isCancelled,
  start = null, searchAll = true, onReading = null,
}) {
  let found = start || choose(detect(img));
  const looksIn = async (regions) => {
    const hits = [];
    for (const region of regions) {
      const canvas = crop(region);
      if (!canvas) continue;
      detect(canvas).forEach((lm) => hits.push(fromRegion(lm, region, W, H)));
      await breathe();
      if (isCancelled?.()) return null;
    }
    return choose(hits);
  };
  if (found) onReading?.(found);
  let searched = false;
  if (!found && crop) {
    searched = true;
    found = await looksIn(hints);
    for (const level of searchAll ? getSearchTiles(W, H) : []) {
      if (found || isCancelled?.()) break;
      found = await looksIn(level);
    }
  }
  if (found && searched) onReading?.(found);
  if (!found || !crop) return found;

  const box = measureLandmarks(found, W, H);
  const readings = [];
  for (const zoom of zooms) {
    const region = regionAround(box.cx, box.cy, box.size * zoom, W, H);
    const canvas = crop(region);
    if (!canvas) continue;
    const hit = detect(canvas)
      .map((lm) => fromRegion(lm, region, W, H))
      .find((lm) => agrees(lm, found, W, H));
    if (hit) {
      readings.push(hit);
      onReading?.(hit);
    }
    await breathe();
    if (isCancelled?.()) return found;
  }
  // The first look only counts when the body part was large enough in it to be measured well
  if (!readings.length || (!searched && box.size > Math.max(W, H) * trustShare)) readings.push(found);
  return medianLandmarks(readings);
}

const UPPER_BODY = [0, 11, 12];
const visible = (p) => p && (p.visibility ?? 1) >= 0.28;

const MAX_PHOTO_HANDS = 4;

/**
 * Everyone in the photo, numbered from left to right: [{ id, number, face, body, head, sharpness }].
 * `previous` is an earlier result for the same photo; people in it keep their ids.
 */
export async function findPeople(img, needs, { previous = null, isCancelled } = {}) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  let faces = previous?.faces;
  let { bodies = null, list = [] } = previous || {};
  await setTrackedSubjects(MAX_PHOTO_PEOPLE, MAX_PHOTO_HANDS);

  if (!faces) {
    const model = await getFaceLandmarker('IMAGE');
    if (isCancelled?.()) return null;
    const detect = (src) => model.detect(src)?.faceLandmarks || [];
    faces = detect(img);
    const size = (lm) => measureLandmarks(lm, W, H).size;
    let crop = null;
    try {
      crop = createCropper(img);
    } catch {
      crop = null;
    }
    const addFrom = async (tiles) => {
      for (const tile of tiles) {
        const canvas = crop(tile);
        if (!canvas) continue;
        detect(canvas).forEach((hit) => {
          const lm = fromRegion(hit, tile, W, H);
          const a = measureLandmarks(lm, W, H);
          const same = faces.findIndex((f) => {
            const b = measureLandmarks(f, W, H);
            return Math.hypot(a.cx - b.cx, a.cy - b.cy) < Math.max(a.size, b.size) * 0.5;
          });
          if (same === -1) faces.push(lm);
        });
        await breathe();
        if (isCancelled?.()) return;
      }
    };
    // Someone filling the picture is alone in it; otherwise look closer for others
    if (crop && !faces.some((f) => size(f) > Math.max(W, H) * 0.3)) {
      const [coarse, fine] = getSearchTiles(W, H);
      await addFrom(coarse);
      if (!faces.length && (needs.face || needs.body)) await addFrom(fine);
    }
    if (isCancelled?.()) return null;
  }

  // Bodies tell whose hands are whose, and find people who look away
  if (!bodies && (needs.hand || needs.body || needs.fullBody) && faces.length !== 1) {
    const model = await getPoseLandmarker('IMAGE').catch(() => null);
    if (isCancelled?.()) return null;
    bodies = model?.detect(img)?.landmarks || [];
  }

  const known = new Map(list.map((p) => [p.face || p.body, p]));
  let nextId = list.length + 1;
  list = buildPeople(faces, bodies, W, H)
    .sort((a, b) => a.head.x - b.head.x)
    .map((person) => {
      const before = known.get(person.face || person.body);
      const id = before?.id ?? nextId++;
      return {
        ...person,
        id,
        number: id,
        sharpness: before?.sharpness ?? measureSharpness(img, person.head),
      };
    });
  // With only rings or bracelets worn, the subject is someone whose hands can be seen
  if (needs.hand && !needs.face && list.length > 1) {
    const model = await getHandLandmarker('IMAGE');
    if (isCancelled?.()) return null;
    const hands = model.detect(img)?.landmarks || [];
    list.forEach((p) => {
      p.showsHand = pickSubjectHand(hands, list, p, W, H) >= 0;
    });
  }
  return { faces, bodies, list };
}

/**
 * @param img loaded image element
 * @param needs { face, hand, body, fullBody } - what the worn jewellery requires
 * @param previous an earlier result for the same photo and person; parts already read are reused
 * @param people everyone found by `findPeople`; `subject` is the one to analyse. Landmarks of
 *   anyone else are never used.
 * @returns { faceLm, handLm, handedness, poseLm, done, width, height } in whole-photo coordinates
 */
export async function analyzePortrait(img, needs, { previous = null, people = [], subject = null, isCancelled } = {}) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const result = {
    faceLm: null, handLm: null, hands: [], handedness: null, handednessList: [], poseLm: null, done: {},
    ...previous,
    width: W,
    height: H,
  };
  result.done = { ...result.done };
  const want = (part) => needs[part] && !result.done[part];
  let crop = null;
  try {
    crop = createCropper(img);
  } catch {
    crop = null;
  }
  await setTrackedSubjects(MAX_PHOTO_PEOPLE, MAX_PHOTO_HANDS);

  // Only readings of the chosen person count
  const isSubject = (head) =>
    Math.hypot(head.x - subject.head.x, head.y - subject.head.y) <
    Math.max(head.size, subject.head.size) * 0.75;
  const chooseFace = subject
    ? (list) => buildPeople(list, null, W, H).find((p) => isSubject(p.head))?.face || null
    : selectPrimaryFaceLandmarks;
  const chooseBody = (list) =>
    subject
      ? buildPeople([result.faceLm || subject.face], list, W, H).find(
          (p) => p.body && isSubject(p.head)
        )?.body || null
      : selectPrimaryPoseLandmarks(list, result.faceLm);

  if (want('face')) {
    const model = await getFaceLandmarker('IMAGE');
    if (isCancelled?.()) return null;
    result.faceLm = await locate({
      img, W, H, crop, isCancelled,
      detect: (src) => model.detect(src)?.faceLandmarks || [],
      choose: chooseFace,
      start: subject?.face || null,
      searchAll: !subject,
      hints: subject
        ? [3, 4.5].map((k) => regionAround(subject.head.x, subject.head.y, subject.head.size * k, W, H))
        : [],
      zooms: [1.7, 2.1, 2.6],
      trustShare: 0.18,
    });
    result.done.face = true;
  }

  const wantsBody = want('body') || want('fullBody');
  // The body also helps find hands that are small, angled, or held down at the wearer's side
  const handMissing = async () => {
    const model = await getHandLandmarker('IMAGE');
    const foundHands = model.detect(img)?.landmarks?.length || 0;
    return foundHands < (needs.bodyFallback ? 2 : 1);
  };
  if (wantsBody || (want('hand') && !result.done.body && (people.length > 1 || (await handMissing())))) {
    const model = await getPoseLandmarker('IMAGE').catch(() => null);
    if (isCancelled?.()) return null;
    if (model) {
      const face = result.faceLm && measureLandmarks(result.faceLm, W, H);
      const fullFigure = Boolean(needs.fullBody);
      const detect = (src) => model.detect(src)?.landmarks || [];
      const first = chooseBody(detect(img));
      const isClear = (lm) => lm && visible(lm[11]) && visible(lm[12]);
      const regions = [];
      // The body model needs to see the torso: a close-up cuts it off and shifts the shoulders,
      // so close-ups are only for someone it can't make out in the whole photo
      if (isClear(first)) {
        result.poseLm = first;
      } else if (face) {
        // From above the head down to the waist, or the whole figure when legs matter
        (fullFigure ? [9, 11] : [4.6, 5.8]).forEach((k) => {
          const size = face.size * k;
          regions.push(regionAround(face.cx, face.cy + size * 0.24, size, W, H));
        });
      } else if (first) {
        const span = measureLandmarks(first, W, H, fullFigure ? null : UPPER_BODY);
        (fullFigure ? [1.15, 1.35] : [2.4, 3.1]).forEach((k) =>
          regions.push(regionAround(span.cx, span.cy, span.size * k, W, H))
        );
      }
      const readings = [];
      for (const region of crop ? regions : []) {
        // A close-up as large as the photo would only repeat the first look
        if (region.w > W * 0.94 && region.h > H * 0.94) continue;
        const canvas = crop(region);
        if (!canvas) continue;
        const hit = chooseBody(detect(canvas).map((lm) => fromRegion(lm, region, W, H)));
        if (isClear(hit)) readings.push(hit);
        await breathe();
        if (isCancelled?.()) return null;
      }
      if (!result.poseLm) result.poseLm = medianLandmarks(readings) || first;
    }
    result.done.body = true;
    if (needs.fullBody) result.done.fullBody = true;
  }

  if (want('hand')) {
    const model = await getHandLandmarker('IMAGE');
    if (isCancelled?.()) return null;
    const hints = [];
    [
      [13, 15, 19],
      [14, 16, 20],
    ].forEach(([elbow, wrist, knuckle]) => {
      const [e, w, k] = [elbow, wrist, knuckle].map((i) => result.poseLm?.[i]);
      if (!visible(w)) return;
      const arm = Math.hypot((w.x - (e?.x ?? w.x)) * W, (w.y - (e?.y ?? w.y)) * H);
      [1.1, 1.7].forEach((m) =>
        hints.push(regionAround(((w.x + k.x) / 2) * W, ((w.y + k.y) / 2) * H, Math.max(40, arm * m), W, H))
      );
    });
    const detectHands = (src) => {
      const r = model.detect(src);
      return (r?.landmarks || []).map((lm, i) => {
        const side = r.handednesses?.[i]?.[0];
        return side ? Object.assign(lm, { side }) : lm;
      });
    };

    // Collect distinct hands from the whole photo, pose wrist hints, and search tiles so both hands are captured
    const candidates = [...detectHands(img)];
    const distinctHands = (list) => {
      const out = [];
      list.forEach((lm) => {
        const box = measureLandmarks(lm, W, H);
        const dupIdx = out.findIndex((prev) => {
          const pb = measureLandmarks(prev, W, H);
          return Math.hypot(box.cx - pb.cx, box.cy - pb.cy) < Math.max(box.size, pb.size) * 0.45;
        });
        if (dupIdx === -1) {
          out.push(lm);
        } else {
          const pb = measureLandmarks(out[dupIdx], W, H);
          if (box.size > pb.size) out[dupIdx] = lm;
        }
      });
      return out;
    };

    let unique = distinctHands(candidates);
    if (crop && unique.length < 2) {
      for (const region of hints) {
        const canvas = crop(region);
        if (!canvas) continue;
        detectHands(canvas).forEach((lm) => candidates.push(fromRegion(lm, region, W, H)));
        await breathe();
        if (isCancelled?.()) return null;
      }
      unique = distinctHands(candidates);
    }
    if (crop && unique.length < (people.length > 1 ? 1 : 2) && people.length < 2) {
      for (const level of getSearchTiles(W, H)) {
        for (const region of level) {
          const canvas = crop(region);
          if (!canvas) continue;
          detectHands(canvas).forEach((lm) => candidates.push(fromRegion(lm, region, W, H)));
          await breathe();
          if (isCancelled?.()) return null;
        }
        unique = distinctHands(candidates);
        if (unique.length >= 2) break;
      }
    }

    // With the subject's body known, pick only that wearer's hand(s) (up to left + right)
    const wearer = subject && { ...subject, body: result.poseLm || subject.body };
    const everyone = people.map((p) => (p.id === subject?.id ? wearer : p));
    const subjectHands =
      wearer && people.length > 1
        ? pickSubjectHands(unique, everyone, wearer, W, H).map((idx) => unique[idx]).filter(Boolean)
        : unique
            .map((lm) => ({ lm, size: measureLandmarks(lm, W, H).size }))
            .sort((a, b) => b.size - a.size)
            .slice(0, 2)
            .map((entry) => entry.lm);

    const refinedHands = [];
    const refinedSides = [];
    for (const seed of subjectHands) {
      const votes = { Left: 0, Right: 0 };
      if (seed.side) votes[seed.side.categoryName] = (votes[seed.side.categoryName] || 0) + (seed.side.score ?? 1);
      const readings = [];
      if (crop) {
        const box = measureLandmarks(seed, W, H);
        for (const zoom of [1.8, 2.3, 2.9]) {
          const region = regionAround(box.cx, box.cy, box.size * zoom, W, H);
          const canvas = crop(region);
          if (!canvas) continue;
          const hit = detectHands(canvas)
            .map((lm) => fromRegion(lm, region, W, H))
            .find((lm) => agrees(lm, seed, W, H));
          if (hit) {
            readings.push(hit);
            if (hit.side) votes[hit.side.categoryName] = (votes[hit.side.categoryName] || 0) + (hit.side.score ?? 1);
          }
          await breathe();
          if (isCancelled?.()) return null;
        }
        if (!readings.length || box.size > Math.max(W, H) * 0.2) readings.push(seed);
      } else {
        readings.push(seed);
      }
      const finalHand = medianLandmarks(readings);
      if (finalHand) {
        refinedHands.push(finalHand);
        refinedSides.push(
          votes.Left + votes.Right > 0 ? (votes.Left > votes.Right ? 'Left' : 'Right') : null
        );
      }
    }

    result.hands = refinedHands;
    result.handednessList = refinedSides;
    result.handLm = refinedHands[0] || null;
    result.handedness = refinedSides[0] || null;
    result.done.hand = true;
  }
  return isCancelled?.() ? null : result;
}

/**
 * Part of the photo to show so the jewellery is large enough to see, or null when the whole
 * photo already shows it well. Everything the worn pieces need stays in view.
 */
export function getCloseUpRegion(analysis, zones, aspect, { longNecklace = false } = {}) {
  const { faceLm, handLm, hands = [], poseLm, width: W, height: H } = analysis;
  let box = null;
  const include = (x0, y0, x1, y1) => {
    box = box
      ? { x0: Math.min(box.x0, x0), y0: Math.min(box.y0, y0), x1: Math.max(box.x1, x1), y1: Math.max(box.y1, y1) }
      : { x0, y0, x1, y1 };
  };
  const faceZones = zones.filter((z) => ['earrings', 'nosepin', 'maang-tikka', 'necklace'].includes(z));
  if (faceZones.length && faceLm) {
    const f = measureLandmarks(faceLm, W, H);
    const fh = f.y1 - f.y0;
    const below = zones.includes('necklace') ? (longNecklace ? 3.3 : 1.9) : 0.9;
    include(f.cx - f.size * 1.25, f.y0 - fh * 0.75, f.cx + f.size * 1.25, f.y1 + fh * below);
  } else if (faceZones.length) return null;
  if (zones.some((z) => z === 'ring' || z === 'bracelet')) {
    const handList = hands?.length ? hands : handLm ? [handLm] : [];
    const toInclude = zones.includes('bracelet') && !zones.includes('ring') ? handList : handList.slice(0, 1);
    if (!toInclude.length) return null;
    toInclude.forEach((hlm) => {
      const h = measureLandmarks(hlm, W, H);
      const m = h.size * (zones.includes('bracelet') ? 0.75 : 0.45);
      include(h.x0 - m, h.y0 - m, h.x1 + m, h.y1 + m);
    });
  }
  if (zones.includes('waist') || zones.includes('anklet')) {
    if (!poseLm) return null;
    const ids = [...(zones.includes('waist') ? [11, 12, 23, 24] : []), ...(zones.includes('anklet') ? [25, 26, 27, 28, 31, 32] : [])];
    const b = measureLandmarks(poseLm, W, H, ids);
    const m = b.size * 0.3;
    include(b.x0 - m, b.y0 - m, b.x1 + m, b.y1 + m);
  }
  if (!box) return null;
  let w = box.x1 - box.x0;
  let h = box.y1 - box.y0;
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  w = Math.min(w, W);
  h = Math.min(h, H);
  // Compare how large things appear on screen in both framings
  const gain = Math.min(aspect / w, 1 / h) / Math.min(aspect / W, 1 / H);
  if (gain < 1.25) return null;
  return {
    x: Math.round(clamp((box.x0 + box.x1 - w) / 2, 0, W - w)),
    y: Math.round(clamp((box.y0 + box.y1 - h) / 2, 0, H - h)),
    w: Math.round(w),
    h: Math.round(h),
  };
}

const CLOSE_UP_MAX_SIDE = 3000;

/** Cuts the region out at the photo's own resolution. */
export async function cropPhoto(img, region) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, CLOSE_UP_MAX_SIDE / Math.max(region.w, region.h));
  canvas.width = Math.round(region.w * scale);
  canvas.height = Math.round(region.h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, region.x, region.y, region.w, region.h, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.98));
  return blob ? URL.createObjectURL(blob) : null;
}

/** The same analysis, in the coordinates of the close-up. */
export function analysisInRegion(analysis, region) {
  if (!region) return analysis;
  const { width: W, height: H } = analysis;
  const mappedHands = (analysis.hands || []).map((h) => toRegion(h, region, W, H));
  return {
    ...analysis,
    faceLm: toRegion(analysis.faceLm, region, W, H),
    handLm: mappedHands[0] || toRegion(analysis.handLm, region, W, H),
    hands: mappedHands,
    poseLm: toRegion(analysis.poseLm, region, W, H),
  };
}
