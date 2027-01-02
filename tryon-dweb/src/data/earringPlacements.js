import { getTryOnZoneForCategory } from './jewellery';

/**
 * Women's earring placements, described on the ear itself and never in screen coordinates:
 *   v          height on the ear: 0 = bottom of the lobe, 1 = top of the helix
 *   u          depth on the ear at that height: 0 = where the ear meets the face, 1 = outer rim.
 *              null = the measured centre of this person's lobe
 *   maxMm      largest believable size there, for studs and for hanging earrings (null = product size)
 *   surface    how much the piece lies in the ear's own plane (0 = hangs freely)
 *   rollFollow how much it tilts with the head (hanging pieces mostly stay vertical)
 *   contourFollow how much it turns along the curve of the rim
 * To add a placement, add a row here; the selector, tracking and rendering pick it up.
 */
export const LOBE_V = 0.13;

export const EARRING_PLACEMENTS = [
  { id: 'lobe', label: 'Lobe', v: LOBE_V, u: null },
  {
    id: 'stacked-lobe',
    label: 'Stacked Lobe',
    v: LOBE_V,
    u: null,
    stacked: true,
    maxMm: { stud: 9, drop: null },
    surface: 0.3,
    rollFollow: 0.5,
    contourFollow: 0,
  },
  {
    id: 'high-lobe',
    label: 'High Lobe',
    v: 0.23,
    u: null,
    maxMm: { stud: 7, drop: 14 },
    surface: 0.35,
    rollFollow: 0.5,
    contourFollow: 0.2,
  },
  {
    id: 'snug',
    label: 'Snug',
    v: 0.46,
    u: 0.64,
    maxMm: { stud: 5.5, drop: 8 },
    surface: 0.75,
    rollFollow: 0.9,
    contourFollow: 0.6,
  },
  {
    id: 'helix',
    label: 'Helix',
    v: 0.82,
    u: 0.91,
    maxMm: { stud: 8, drop: 14 },
    surface: 0.65,
    rollFollow: 0.9,
    contourFollow: 0.8,
  },
];

export const DEFAULT_EARRING_PLACEMENT = 'lobe';

// Stacked Lobe: gap is the distance to the earring below (the first one: to the normal lobe
// point) as a share of ear height; align moves towards the face (-) or the outer rim (+).
export const STACK_COUNTS = [2, 3, 4];
export const STACK_DEFAULT_COUNT = 3;
export const STACK_GAP_RANGE = { min: 0.06, max: 0.16, step: 0.005, default: 0.1 };
export const STACK_BASE_RANGE = { min: -0.05, max: 0.08, step: 0.005, default: 0 };
export const STACK_ALIGN_RANGE = { min: -0.25, max: 0.25, step: 0.01, default: 0 };

export function getEarringPlacement(id) {
  return EARRING_PLACEMENTS.find((p) => p.id === id) || EARRING_PLACEMENTS[0];
}

/** Placements are offered for women's earrings; men's studs keep their own single-ear logic. */
export function supportsEarringPlacement(piece) {
  if (!piece || piece.audience === 'mens') return false;
  if (/\b(gents?|men'?s?)\b/i.test(piece.category || '')) return false;
  return (piece.tryOnZone || getTryOnZoneForCategory(piece.category || '')) === 'earrings';
}

/** Products named or categorised after a placement (e.g. "Helix Earrings") start there. */
export function getDefaultEarringPlacement(piece) {
  if (!supportsEarringPlacement(piece)) return DEFAULT_EARRING_PLACEMENT;
  if (EARRING_PLACEMENTS.some((p) => p.id === piece.earringPlacement)) return piece.earringPlacement;
  const text = `${piece.category || ''} ${piece.subCategoryName || ''} ${piece.name || ''}`.toLowerCase();
  if (/\bstacked[\s-]+lobe/.test(text)) return 'stacked-lobe';
  if (/\b(high|upper)[\s-]+lobe/.test(text)) return 'high-lobe';
  if (/\bsnug\b/.test(text)) return 'snug';
  if (/\bhelix\b/.test(text)) return 'helix';
  return DEFAULT_EARRING_PLACEMENT;
}

/** Fills in missing or out-of-range stack settings so every earring has valid values. */
export function normalizeEarringStack(stack) {
  const count = STACK_COUNTS.includes(stack?.count) ? stack.count : STACK_DEFAULT_COUNT;
  const pick = (value, range) =>
    Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : range.default;
  return {
    count,
    items: Array.from({ length: Math.max(...STACK_COUNTS) }, (_, i) => ({
      gap: pick(stack?.items?.[i]?.gap, i === 0 ? STACK_BASE_RANGE : STACK_GAP_RANGE),
      align: pick(stack?.items?.[i]?.align, STACK_ALIGN_RANGE),
    })),
  };
}
