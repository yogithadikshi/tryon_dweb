import { getTryOnZoneForCategory } from '../data/jewellery';
import {
  computeAnklet3DPoses,
  computeBracelet3DPose,
  computeFaceAnchors,
  computePoseBracelet3DPoses,
  computeRing3DPose,
  computeWaistAnchor,
  isBodyZone,
  isFaceZone,
  isHandZone,
} from './mediapipeTryOn';

/**
 * The one place that turns body landmarks into jewellery positions. Live camera and photos both
 * call `computePlacements`; they differ only in how the landmarks are obtained (tracking and
 * smoothing for video, multi-scale analysis for a photo) and in the `view` they pass.
 *
 * A new category needs a zone in `getTryOnZoneForCategory` and, if it is worn somewhere new, a
 * rule here. Both modes then support it.
 */

export function getPieceZone(piece) {
  return piece?.tryOnZone || getTryOnZoneForCategory(piece?.category || '');
}

export function getNeckTierRank(piece) {
  const c = (piece?.category || '').toLowerCase();
  const n = (piece?.name || '').toLowerCase();
  if (c.includes('choker') || n.includes('choker')) return 0;
  if (c.includes('haram') || c.includes('dollar') || n.includes('haram')) return 2;
  return 1;
}

/** Long and short necklaces are worn together, so they are tracked separately. */
export function getPieceWearSlot(piece) {
  const zone = getPieceZone(piece);
  if (zone !== 'necklace') return zone;
  return getNeckTierRank(piece) >= 2 ? 'necklace-haram' : 'necklace';
}

export function isTrackableZone(zone) {
  return isFaceZone(zone) || isHandZone(zone) || isBodyZone(zone);
}

/** Which body parts must be recognised for these zones. */
export function getDetectionNeeds(zones) {
  return {
    face: zones.some(isFaceZone),
    hand: zones.some(isHandZone),
    body: zones.includes('necklace') || zones.some(isBodyZone),
    // Bracelets only need the body when the hand can't be seen
    bodyFallback: zones.includes('bracelet'),
    fullBody: zones.some(isBodyZone),
  };
}

const PART_BY_ZONE = {
  earrings: 'face',
  nosepin: 'face',
  'maang-tikka': 'forehead',
  necklace: 'neck',
  ring: 'fingers',
  bracelet: 'wrist',
  waist: 'waist',
  anklet: 'ankles',
};

/** One entry per independently placed slot. */
function getSlots(pieces) {
  const slots = new Map();
  pieces.forEach((piece) => {
    const slot = getPieceWearSlot(piece);
    if (!slots.has(slot)) slots.set(slot, { slot, zone: getPieceZone(piece), piece });
  });
  return [...slots.values()];
}

/** Whether this body reading is good enough to hang a necklace on. */
export function canPlaceNecklaceOnBody(landmarks, pieces, view) {
  const piece = pieces.find((p) => getPieceZone(p) === 'necklace');
  if (!landmarks.body || !piece) return false;
  return (
    computeFaceAnchors(landmarks.face, 'necklace', {
      ...view,
      category: piece.category || '',
      audience: piece.audience || '',
      poseLandmarks: landmarks.body,
    })?.trackedLabel === 'Body & Collarbone Active'
  );
}

/**
 * @param landmarks { face, hand, handedness, body, neckBody } - normalised to the shown media
 * @param pieces worn pieces
 * @param view { mediaEl, mediaW, mediaH, boxW, boxH, mirrored, objectFit }
 * @param options { fingerId, noseSide, analyzeEar, allowBodyWrist }
 * @returns { ringPose, braceletPose, ankletPoses, anchorsBySlot, labels, missingParts }
 */
export function computePlacements(
  landmarks,
  pieces,
  view,
  { fingerId = 'ring', noseSide = 'auto', analyzeEar = false, allowBodyWrist = true } = {}
) {
  const {
    face,
    hand,
    hands = null,
    handedness = null,
    handednessList = null,
    body,
    neckBody = body,
  } = landmarks;
  const result = {
    ringPose: null,
    braceletPose: null,
    braceletPoses: [],
    ankletPoses: [],
    anchorsBySlot: {},
    labels: [],
    missingParts: [],
  };

  getSlots(pieces).forEach(({ slot, zone, piece }) => {
    let label = null;
    if (zone === 'ring') {
      result.ringPose = hand ? computeRing3DPose(hand, { ...view, fingerId, handedness }) : null;
      label = result.ringPose?.trackedLabel;
    } else if (zone === 'bracelet') {
      const handList = hands?.length ? hands : hand ? [hand] : [];
      const sideList = handednessList?.length ? handednessList : handedness ? [handedness] : [];
      const seenSides = new Set();
      const nearExisting = (cand) =>
        result.braceletPoses.some((existing) => {
          const distPx = Math.hypot(
            ((cand.xPct - existing.xPct) / 100) * (view.boxW || 1280),
            ((cand.yPct - existing.yPct) / 100) * (view.boxH || 720)
          );
          return distPx < Math.max(cand.wristWidthPx || 60, existing.wristWidthPx || 60) * 0.95;
        });

      if (handList.length > 0) {
        handList.forEach((h, i) => {
          const hSide = sideList[i] || null;
          const pose = computeBracelet3DPose(h, { ...view, handedness: hSide });
          if (!pose || nearExisting(pose)) return;
          let sideKey = hSide
            ? String(hSide).toLowerCase()
            : seenSides.has('left')
              ? 'right'
              : 'left';
          if (seenSides.has(sideKey)) {
            const alt = sideKey === 'left' ? 'right' : 'left';
            if (seenSides.has(alt)) return;
            sideKey = alt;
          }
          seenSides.add(sideKey);
          result.braceletPoses.push({ ...pose, side: sideKey });
        });
      }
      if (result.braceletPoses.length < 2 && body && allowBodyWrist) {
        computePoseBracelet3DPoses(body, view).forEach((bp) => {
          if (result.braceletPoses.length >= 2) return;
          if (nearExisting(bp)) return;
          let sideKey = bp.side || (seenSides.has('left') ? 'right' : 'left');
          if (seenSides.has(sideKey)) {
            const alt = sideKey === 'left' ? 'right' : 'left';
            if (seenSides.has(alt)) return;
            sideKey = alt;
          }
          seenSides.add(sideKey);
          result.braceletPoses.push({ ...bp, side: sideKey });
        });
      }
      result.braceletPose = result.braceletPoses[0] || null;
      label = result.braceletPose?.trackedLabel;
    } else if (zone === 'anklet') {
      result.ankletPoses = computeAnklet3DPoses(body, view);
      label = result.ankletPoses[0]?.trackedLabel;
    } else if (isTrackableZone(zone)) {
      const poseLandmarks = zone === 'necklace' ? neckBody : body;
      let computed = null;
      if (zone === 'waist') {
        computed = computeWaistAnchor(body, view);
      } else if (face || (zone === 'necklace' && poseLandmarks)) {
        computed = computeFaceAnchors(face, zone, {
          ...view,
          category: piece.category || '',
          audience: piece.audience || '',
          poseLandmarks,
          noseSide,
          analyzeEar,
        });
      }
      if (computed?.anchors?.length) {
        result.anchorsBySlot[slot] = computed.anchors;
        label = computed.trackedLabel;
      }
    } else {
      return; // placed by hand
    }
    if (label) result.labels.push(label);
    else if (!result.missingParts.includes(PART_BY_ZONE[zone])) {
      result.missingParts.push(PART_BY_ZONE[zone]);
    }
  });
  return result;
}

export function describePlacements({ labels }) {
  return labels.length > 1 ? `Tracking ${labels.length} zones active` : labels[0] || '';
}
