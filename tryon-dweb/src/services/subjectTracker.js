/**
 * Decides who wears the jewellery, and keeps it on that person. Faces and bodies found by the
 * models are combined into people; each person keeps an id from frame to frame, and only the
 * landmarks of the chosen person are handed to the placement engine. Used by live camera and photos.
 * All distances are in source pixels of the frame or photo.
 */

/** How many people are looked for at once. */
export const MAX_LIVE_PEOPLE = 4;
export const MAX_PHOTO_PEOPLE = 6;

const TRACK_FORGET_MS = 1200; // someone else who is gone this long loses their id
const SAME_SPOT_MS = 1500; // the wearer may be picked up again by position alone for this long
const AUTO_RESELECT_MS = 2500; // automatic choice: wait this long for the wearer to come back
const BYSTANDER_RESELECT_MS = 3500; // ...and longer before someone who stood behind may take over
const HEAD_ONLY_MS = 3000; // distant faces are only looked for now and then
const BYSTANDER_MS = 1500; // seen together with the wearer this long: certainly someone else
const STAND_STILL_MS = 1200; // someone walking past is not the next wearer
const GIVE_BACK_MS = 6000; // a wearer who was only hidden for a while gets the jewellery back
const SETTLE_MS = 1200; // right after the first choice a clearly better one may replace it
const TAKEOVER_MS = 4000;
const TAKEOVER_RATIO = 2.2;
const SIGNATURE_INTERVAL_MS = 1000;
const SIGNATURE_MATCH = 0.62;
const SIGNATURE_OTHER = 0.6; // below this it is someone else

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const visible = (p) => Boolean(p) && (p.visibility ?? 1) >= 0.3;

function headFromFace(face, W, H) {
  const [l, r, top, chin, nose] = [234, 454, 10, 152, 1].map((i) => face[i]);
  if (!l || !r || !top || !chin) return null;
  const width = Math.hypot((r.x - l.x) * W, (r.y - l.y) * H);
  const height = Math.hypot((chin.x - top.x) * W, (chin.y - top.y) * H);
  const span = Math.abs(r.x - l.x) || 1e-6;
  const turn = nose ? Math.abs((nose.x - Math.min(l.x, r.x)) / span - 0.5) : 0.25;
  return {
    x: ((top.x + chin.x + l.x + r.x) / 4) * W,
    y: ((top.y + chin.y + l.y + r.y) / 4) * H,
    // A turned face is narrow but just as tall
    size: Math.max(width, height * 0.78),
    frontality: 1 - clamp(turn * 1.1, 0, 0.5),
  };
}

function headFromBody(body, W, H) {
  const [nose, a, b] = [0, 11, 12].map((i) => body[i]);
  if (!nose || !visible(a) || !visible(b)) return null;
  const shoulders = Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
  const neck = Math.hypot(((a.x + b.x) / 2 - nose.x) * W, ((a.y + b.y) / 2 - nose.y) * H);
  return {
    x: nose.x * W,
    y: nose.y * H,
    size: Math.max(shoulders * 0.45, neck * 0.7, 4),
    frontality: 0.7,
  };
}

/**
 * One entry per person: { face, body, head }. A body goes to the face it belongs to, or to none.
 * `attachOnly`: the bodies are from an earlier frame, so they can't show that someone new is there.
 * `heads`: faces seen without landmarks (too far away); these people can be chosen, but wear
 * nothing until their landmarks are read.
 */
export function buildPeople(faces, bodies, W, H, { attachOnly = false, heads = [] } = {}) {
  const people = (faces || []).flatMap((face) => {
    const head = face?.length >= 455 ? headFromFace(face, W, H) : null;
    return head ? [{ face, body: null, head }] : [];
  });
  const withHeads = (bodies || []).flatMap((body) => {
    const head = body?.length >= 13 ? headFromBody(body, W, H) : null;
    return head ? [{ body, head }] : [];
  });
  const pairs = [];
  people.forEach((person, p) =>
    withHeads.forEach(({ head }, b) => {
      const d = Math.hypot(head.x - person.head.x, head.y - person.head.y) / person.head.size;
      const ratio = head.size / person.head.size;
      if (d < 0.75 && ratio > 0.3 && ratio < 3) pairs.push({ p, b, cost: d + Math.abs(Math.log(ratio)) * 0.3 });
    })
  );
  const taken = new Set();
  pairs
    .sort((x, y) => x.cost - y.cost)
    .forEach(({ p, b }) => {
      if (people[p].body || taken.has(b)) return;
      people[p].body = withHeads[b].body;
      taken.add(b);
    });
  // A second reading of someone already listed is not another person
  const isKnown = (head) =>
    people.some(
      (o) => Math.hypot(o.head.x - head.x, o.head.y - head.y) < Math.max(o.head.size, head.size) * 0.75
    );
  if (!attachOnly) {
    withHeads.forEach(({ body, head }, b) => {
      if (!taken.has(b) && !isKnown(head)) people.push({ face: null, body, head });
    });
  }
  heads.forEach((head) => {
    if (!isKnown(head)) people.push({ face: null, body: null, head: { ...head, frontality: 0.6 } });
  });
  return people;
}

export function hasLandmarks(person) {
  return Boolean(person?.face || person?.body);
}

/** How likely someone is the subject of the picture: large, central, facing the camera, in focus. */
export function scorePerson(person, W) {
  const { head, sharpness = 1 } = person;
  const offCentre = clamp(Math.abs(head.x / W - 0.5) * 2, 0, 1);
  return head.size * (1 - 0.5 * offCentre * offCentre) * head.frontality * (0.7 + 0.3 * sharpness);
}

export function choosePrimaryPerson(people, W) {
  return people.reduce(
    (best, p) => (!best || scorePerson(p, W) > scorePerson(best, W) ? p : best),
    null
  );
}

let sampler = null;
function readRegion(media, x, y, w, h, side) {
  try {
    if (!sampler) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      sampler = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!sampler?.getImageData || !(w > 2 && h > 2)) return null;
    sampler.drawImage(media, x, y, w, h, 0, 0, side, side);
    return sampler.getImageData(0, 0, side, side).data;
  } catch {
    return null;
  }
}

/** 0 (blurred) to 1 (sharp): the camera focuses on its subject. */
export function measureSharpness(media, head) {
  const side = 32;
  const data = readRegion(
    media, head.x - head.size * 0.4, head.y - head.size * 0.4, head.size * 0.8, head.size * 0.8, side
  );
  if (!data) return 1;
  const g = (x, y) => data[(y * side + x) * 4 + 1];
  let detail = 0;
  let contrast = 1;
  for (let y = 1; y < side - 1; y++) {
    for (let x = 1; x < side - 1; x++) {
      detail += Math.abs(4 * g(x, y) - g(x - 1, y) - g(x + 1, y) - g(x, y - 1) - g(x, y + 1));
      contrast += Math.abs(g(x, y) - g(side >> 1, side >> 1));
    }
  }
  return clamp(detail / contrast / 0.9, 0, 1);
}

/** Colours of the clothes below the head, to tell people apart when they cross or come back. */
export function readSignature(media, head, W, H) {
  const x0 = clamp(head.x - head.size * 0.9, 0, W);
  const x1 = clamp(head.x + head.size * 0.9, 0, W);
  const y0 = clamp(head.y + head.size * 1.0, 0, H);
  const y1 = clamp(head.y + head.size * 2.1, 0, H);
  // Too little of the clothes in view says nothing
  if (x1 - x0 < head.size * 0.9 || y1 - y0 < head.size * 0.35) return null;
  const data = readRegion(media, x0, y0, x1 - x0, y1 - y0, 20);
  if (!data) return null;
  const bins = new Array(64).fill(0);
  for (let i = 0; i < 400; i++) {
    // Spread each pixel over neighbouring bins so small light changes don't matter
    const c = [0, 1, 2].map((k) => (data[i * 4 + k] / 256) * 4 - 0.5);
    for (let n = 0; n < 8; n++) {
      let weight = 1 / 400;
      let bin = 0;
      for (let k = 0; k < 3; k++) {
        const lo = Math.floor(c[k]);
        const up = (n >> k) & 1;
        weight *= up ? c[k] - lo : 1 - (c[k] - lo);
        bin = bin * 4 + clamp(lo + up, 0, 3);
      }
      bins[bin] += weight;
    }
  }
  return bins;
}

export function compareSignatures(a, b) {
  if (!a || !b) return null;
  return a.reduce((sum, v, i) => sum + Math.min(v, b[i]), 0);
}

/**
 * Follows everyone in view and holds on to one of them.
 * `update` returns { status, primary, people, changed }:
 *  - 'tracking': `primary` is the wearer, seen in this frame
 *  - 'searching': nobody suitable yet
 *  - 'paused': the wearer can't be seen; nobody may wear the jewellery
 */
export function createSubjectTracker() {
  let tracks = [];
  let nextId = 1;
  let wearer = null; // { id, manual, since, lastSeen, size, signature, signatureAt, last }
  let replaced = null; // the wearer before an automatic change: { ...wearer, at }
  let takeoverSince = null;
  let verifyUntil = 0;

  const reset = () => {
    tracks = [];
    wearer = null;
    replaced = null;
    takeoverSince = null;
    verifyUntil = 0;
  };

  const assign = (track, manual, now) => {
    replaced = !manual && wearer && now - wearer.lastSeen > 0 ? { ...wearer, at: now } : null;
    wearer = {
      id: track.id,
      number: track.number,
      manual,
      since: now,
      lastSeen: now,
      size: track.head.size,
      signature: track.signature || null,
      signatureAt: -Infinity,
    };
    takeoverSince = null;
    verifyUntil = 0;
    tracks.forEach((t) => {
      t.beside = t === track ? 0 : Infinity;
    });
  };

  const freeNumber = () => {
    const used = new Set(tracks.map((t) => t.number));
    if (wearer) used.add(wearer.number);
    let n = 1;
    while (used.has(n)) n++;
    return n;
  };

  const associate = (people, now) => {
    const pairs = [];
    tracks.forEach((track, t) => {
      const dt = now - track.lastSeen;
      if (track.id === wearer?.id && dt > SAME_SPOT_MS) return;
      const ahead = Math.min(dt, 300) * 0.6;
      const reach = Math.min(2, 0.8 + dt / 500);
      people.forEach((person, p) => {
        const size = (track.head.size + person.head.size) / 2;
        const d =
          Math.hypot(
            person.head.x - track.head.x - track.vx * ahead,
            person.head.y - track.head.y - track.vy * ahead
          ) / size;
        const change = Math.abs(Math.log(person.head.size / track.head.size));
        if (d < reach && change < 0.7) pairs.push({ t, p, cost: d + change });
      });
    });
    const seen = new Set();
    const used = new Set();
    pairs
      .sort((a, b) => a.cost - b.cost)
      .forEach(({ t, p }) => {
        if (seen.has(t) || used.has(p)) return;
        seen.add(t);
        used.add(p);
        const track = tracks[t];
        const { head } = people[p];
        const dt = Math.max(1, now - track.lastSeen);
        const mix = dt > 500 ? 0 : 0.5;
        track.vx = track.vx * (1 - mix) + ((head.x - track.head.x) / dt) * mix;
        track.vy = track.vy * (1 - mix) + ((head.y - track.head.y) / dt) * mix;
        // Where they have been standing; moving away from there starts the clock again
        const moved = Math.hypot(head.x - track.stand.x, head.y - track.stand.y);
        if (moved > head.size * 0.45) track.stand = { x: head.x, y: head.y, since: now };
        Object.assign(track, { head, person: people[p], lastSeen: now, gap: dt });
      });
    people.forEach((person, p) => {
      if (used.has(p)) return;
      tracks.push({
        id: nextId++,
        number: freeNumber(),
        head: person.head,
        person,
        vx: 0,
        vy: 0,
        stand: { x: person.head.x, y: person.head.y, since: now },
        lastSeen: now,
        gap: 0,
        beside: 0,
        signature: null,
        signatureAt: -Infinity,
        verifyUntil: 0,
      });
    });
    tracks = tracks.filter(
      (t) =>
        now - t.lastSeen <= (hasLandmarks(t.person) ? TRACK_FORGET_MS : HEAD_ONLY_MS) ||
        t.id === wearer?.id
    );
  };

  const update = (people, { now, W, H, media = null }) => {
    associate(people, now);
    const inView = tracks.filter(
      (t) => t.lastSeen === now || (!hasLandmarks(t.person) && now - t.lastSeen < HEAD_ONLY_MS)
    );
    const sign = (track) => (media ? readSignature(media, track.head, W, H) : null);
    const before = wearer?.id ?? null;
    const isCrossed = (t) =>
      inView.some(
        (o) =>
          o !== t &&
          Math.hypot(o.head.x - t.head.x, o.head.y - t.head.y) < (o.head.size + t.head.size) * 0.9
      );

    // After people crossed, a bystander's track may have ended up on someone else (even on the
    // wearer): then it is a new person, who can be recognised again
    if (wearer && media) {
      inView.forEach((t) => {
        if (t.id === wearer.id || t.lastSeen !== now) return;
        if (isCrossed(t) || t.gap > 350) t.verifyUntil = now + 900;
        const verifying = now < t.verifyUntil;
        if (now - t.signatureAt < (verifying ? 150 : SIGNATURE_INTERVAL_MS)) return;
        t.signatureAt = now;
        const fresh = sign(t);
        if (!fresh) return;
        if (!verifying || !t.signature) {
          if (!verifying) t.signature = fresh;
          return;
        }
        if (compareSignatures(t.signature, fresh) < SIGNATURE_OTHER) {
          t.id = nextId++;
          t.number = freeNumber();
          t.beside = 0;
          t.signature = null;
          t.verifyUntil = 0;
        }
      });
    }

    let track = wearer && inView.find((t) => t.id === wearer.id);

    if (track) {
      const close = isCrossed(track);
      // People crossing each other, or a gap: make sure it is still the same person
      if (close || now - wearer.lastSeen > 350) verifyUntil = now + 900;
      if (now < verifyUntil && wearer.signature) {
        const likeness = compareSignatures(wearer.signature, sign(track));
        if (likeness !== null && likeness < SIGNATURE_OTHER) {
          // Someone else is standing where the wearer was: give them an id of their own
          track.id = nextId++;
          track.number = freeNumber();
          track.beside = 0;
          track.signature = null;
          track = null;
        }
      }
    }

    if (wearer && !track) {
      // Came back elsewhere: recognised by their clothes, never someone who was there with them
      const likely = inView
        .filter(
          (t) =>
            t.beside < BYSTANDER_MS &&
            t.head.size > wearer.size * 0.2 &&
            (hasLandmarks(t.person) || t.head.size < W * 0.1)
        )
        .map((t) => ({ t, likeness: compareSignatures(wearer.signature, sign(t)) ?? 0 }))
        .sort((a, b) => b.likeness - a.likeness);
      if (
        likely[0]?.likeness >= SIGNATURE_MATCH &&
        likely[0].likeness - (likely[1]?.likeness ?? 0) > 0.08
      ) {
        track = likely[0].t;
        tracks = tracks.filter((t) => t === track || t.id !== wearer.id);
        track.id = wearer.id;
        track.number = wearer.number;
        verifyUntil = 0;
      }
    }

    if (replaced && wearer && !wearer.manual) {
      if (now - replaced.at > GIVE_BACK_MS) replaced = null;
      else {
        const was = replaced;
        const back = inView
          .filter((t) => t !== track && t.head.size > was.size * 0.5)
          .find((t) => {
            const likeness = compareSignatures(was.signature, sign(t)) ?? 0;
            const current = track ? compareSignatures(was.signature, sign(track)) ?? 0 : 0;
            return likeness >= SIGNATURE_MATCH && likeness - current > 0.08;
          });
        if (back) {
          tracks = tracks.filter((t) => t === back || t.id !== was.id);
          back.id = was.id;
          back.number = was.number;
          assign(back, false, now);
          replaced = null;
          track = back;
        }
      }
    }

    const needsChoice = !wearer || (!wearer.manual && !track && now - wearer.lastSeen > AUTO_RESELECT_MS);
    const settling = wearer && !wearer.manual && now - wearer.since < SETTLE_MS;
    if ((needsChoice || settling || (track && !wearer.manual)) && inView.length) {
      if (media && inView.length > 1) {
        inView.forEach((t) => {
          if (t.sharpness === undefined || needsChoice) t.sharpness = measureSharpness(media, t.head);
          t.person.sharpness = t.sharpness;
        });
      }
      const suitable = inView.filter((t) => {
        if (!hasLandmarks(t.person)) return false;
        // People at the sides of the frame are not the subject
        if (t.head.x < W * 0.1 || t.head.x > W * 0.9) return false;
        if (!wearer || track) return true;
        // Whoever replaces a wearer who left must stand where a subject stands, not behind
        if (now - t.stand.since < STAND_STILL_MS) return false;
        return t.beside > BYSTANDER_MS
          ? now - wearer.lastSeen > BYSTANDER_RESELECT_MS && t.head.size > wearer.size * 0.75
          : t.head.size > wearer.size * 0.5;
      });
      const person = choosePrimaryPerson(suitable.map((t) => t.person), W);
      const best = suitable.find((t) => t.person === person) || null;
      if (needsChoice) {
        if (best) {
          assign(best, false, now);
          track = best;
        }
      } else if (track && best && best !== track) {
        const ratio = scorePerson(best.person, W) / scorePerson(track.person, W);
        takeoverSince = ratio > TAKEOVER_RATIO ? takeoverSince ?? now : null;
        // Passing closer to the camera isn't enough; staying there as the clear subject is
        if (
          (settling && ratio > 1.3) ||
          (takeoverSince !== null && now - takeoverSince > TAKEOVER_MS)
        ) {
          assign(best, false, now);
          track = best;
        }
      } else {
        takeoverSince = null;
      }
    }

    if (track) {
      const since = now - wearer.lastSeen;
      wearer.lastSeen = now;
      wearer.size = track.head.size;
      if (hasLandmarks(track.person)) {
        inView.forEach((t) => {
          if (t !== track) t.beside += Math.min(since, 400);
        });
      }
      // Just chosen: certainly the right person, even when standing close to others
      const justChosen = !wearer.signature && now - wearer.since < 600;
      if (justChosen || (now >= verifyUntil && now - wearer.signatureAt > SIGNATURE_INTERVAL_MS)) {
        const fresh = sign(track);
        wearer.signatureAt = now;
        if (fresh) {
          wearer.signature = wearer.signature
            ? wearer.signature.map((v, i) => v * 0.8 + fresh[i] * 0.2)
            : fresh;
        }
      }
    }
    return {
      status: track ? 'tracking' : wearer ? 'paused' : 'searching',
      primary: track ? track.person : null,
      primaryId: wearer?.id ?? null,
      manual: Boolean(wearer?.manual),
      changed: (wearer?.id ?? null) !== before,
      people: inView
        .map((t) => ({ id: t.id, number: t.number, person: t.person, isPrimary: t === track }))
        .sort((a, b) => a.number - b.number),
    };
  };

  return {
    update,
    reset,
    /** The user picked someone; they stay the wearer until the user changes it. */
    select(id, now) {
      const track = tracks.find((t) => t.id === id);
      if (track) assign(track, true, now);
      return Boolean(track);
    },
    /** Back to automatic choice. */
    release() {
      wearer = null;
      replaced = null;
      takeoverSince = null;
      tracks.forEach((t) => {
        t.beside = 0;
      });
    },
  };
}

export function measureHand(hand, W, H) {
  const at = (i) => ({ x: hand[i].x * W, y: hand[i].y * H });
  const wrist = at(0);
  const knuckle = at(9);
  const span = Math.hypot(at(5).x - at(17).x, at(5).y - at(17).y);
  return {
    wrist,
    x: (wrist.x + knuckle.x) / 2,
    y: (wrist.y + knuckle.y) / 2,
    size: Math.max(Math.hypot(knuckle.x - wrist.x, knuckle.y - wrist.y) * 2, span * 2.1, 1),
  };
}

const NOT_THEIRS = Infinity;

/** 0 = certainly this person's hand; Infinity = can't be theirs. */
function handCost(hand, person, W, H) {
  const { head, body } = person;
  const scale = hand.size / head.size;
  // Hands look larger when held towards the camera, but not without limit
  if (scale < 0.3 || scale > 2.6) return NOT_THEIRS;
  const wrists = body ? [body[15], body[16]].filter(visible) : [];
  const toWrist = Math.min(
    ...wrists.map((w) => Math.hypot(w.x * W - hand.wrist.x, w.y * H - hand.wrist.y) / hand.size),
    NOT_THEIRS
  );
  if (toWrist < 0.9) return toWrist;
  if (wrists.length === 2) return NOT_THEIRS;
  const reach = Math.hypot(hand.x - head.x, hand.y - head.y) / head.size;
  return reach < 4.6 ? 1 + reach / 4.6 : NOT_THEIRS;
}

/**
 * All hands belonging to the wearer, ordered with the primary hand first.
 */
export function pickSubjectHands(hands, people, primary, W, H, last = null) {
  const others = people.filter((p) => p !== primary);
  const picked = [];
  (hands || []).forEach((landmarks, i) => {
    if (!(landmarks?.length >= 21)) return;
    const hand = measureHand(landmarks, W, H);
    const mine = primary ? handCost(hand, primary, W, H) : NOT_THEIRS;
    const theirs = Math.min(...others.map((p) => handCost(hand, p, W, H)), NOT_THEIRS);
    const continues =
      last &&
      Math.hypot(last.x - hand.x, last.y - hand.y) < last.size * 0.6 &&
      Math.abs(Math.log(hand.size / last.size)) < 0.5;
    let ok;
    if (!people.length) ok = true; // only a hand in view
    else if (mine < NOT_THEIRS) ok = mine < theirs * 0.85 || (continues && mine < theirs * 1.3);
    else if (theirs < NOT_THEIRS) ok = false;
    else {
      // Nobody in view can own it: a hand held up to the camera, in front of everyone
      const heads = people.map((p) => p.head.size);
      ok = hand.size > Math.max(...heads) * 1.2;
    }
    if (!ok) return;
    const rank = hand.size * (continues ? 2.5 : 1);
    picked.push({ i, rank });
  });
  picked.sort((a, b) => b.rank - a.rank);
  return picked.slice(0, 2).map((entry) => entry.i);
}

/**
 * The wearer's hand among all hands in view, or -1. Another person's hand is never returned.
 * `last` is the hand used in the previous frame ({ x, y, size }).
 */
export function pickSubjectHand(hands, people, primary, W, H, last = null) {
  const list = pickSubjectHands(hands, people, primary, W, H, last);
  return list.length ? list[0] : -1;
}
