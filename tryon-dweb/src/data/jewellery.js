import React from 'react';
import { resolveImageUrl } from '../services/api';

export const EXCLUDED_CATEGORY_NAMES = new Set([
  'anklet',
  'anklets',
  'waist chain',
  'waist chains',
]);

export function isExcludedCategoryName(categoryName = '') {
  return EXCLUDED_CATEGORY_NAMES.has(categoryName.trim().toLowerCase());
}

export function isCategoryAllowedForAudience(audienceOrGenderName = '', categoryName = '') {
  const name = (categoryName || '').trim();
  if (!name || isExcludedCategoryName(name)) {
    return false;
  }
  const aud = normalizeAudienceKey(audienceOrGenderName);
  const lower = name.toLowerCase();
  if (aud === 'womens') {
    return !/^(gents?|men'?s)\b/i.test(lower);
  }
  if (aud === 'mens') {
    return !(
      lower.includes('nose') ||
      lower.includes('maang') ||
      lower.includes('tikka') ||
      lower.includes('haram')
    );
  }
  return true;
}

export const AUDIENCE_CATEGORIES = [
  {
    id: 'womens',
    label: "Women's",
    subcategories: [
      'Necklace',
      'Ring',
      'Nose Pin',
      'Earrings',
      'Bracelet',
      'Chain',
      'Maang Tikka',
    ],
  },
  {
    id: 'mens',
    label: "Men's",
    subcategories: ['Gents Chain', 'Gents Stud', 'Gents Rings', 'Gents Bracelet'],
  },
];

export const GENDER_OPTIONS = [
  { id: 'all', label: 'All' },
  ...AUDIENCE_CATEGORIES.map(({ id, label }) => ({ id, label })),
];

export const ALL_SUBCATEGORIES = Array.from(
  new Set(AUDIENCE_CATEGORIES.flatMap((audience) => audience.subcategories))
);

export const METAL_OPTIONS = ['All', 'Yellow Gold', 'White Gold', 'Antique Gold'];

const FINISH_PALETTES = {
  yellow: { primary: '#D4AF63', highlight: '#F6E5B5', shadow: '#A67D30', gem: '#E8F2FF' },
  white: { primary: '#B9CBE8', highlight: '#F4F8FF', shadow: '#6E88B5', gem: '#85B6FF' },
  rose: { primary: '#DDA08A', highlight: '#FADCD1', shadow: '#A96B56', gem: '#FFF0EC' },
  antique: { primary: '#C99846', highlight: '#EBD197', shadow: '#8C6322', gem: '#D94F6D' },
};

export function mapMetalToFinish(metalType = '') {
  const m = metalType.toLowerCase();
  if (m.includes('rose')) return 'rose';
  if (m.includes('silver') || m.includes('white') || m.includes('platinum') || m.includes('diamond')) {
    return 'white';
  }
  if (m.includes('antique') || m.includes('temple')) return 'antique';
  return 'yellow';
}

export function mapCategoryToSvgType(category = '') {
  const c = category.toLowerCase();
  if (c.includes('haram')) return 'haram';
  if (c.includes('dollar')) return 'dollar-chain';
  if (c.includes('maang') || c.includes('tikka')) return 'maang-tikka';
  if (c.includes('necklace')) return 'necklace';
  if (c.includes('chain')) return 'chain';
  if (c.includes('ear') || c.includes('stud')) return 'earring';
  if (c.includes('nose')) return 'nosepin';
  if (c.includes('ring')) return 'ring';
  if (/bangle|\bkadas?\b|kangan/.test(c)) return 'bangle';
  if (c.includes('bracelet')) return 'bracelet';
  return 'necklace';
}

export function getTryOnZoneForCategory(category = '') {
  const c = category.toLowerCase();
  // Order matters: "nose ring" and "earring" must not match the finger-ring rule, and
  // "ear" only counts at the start of a word so "Pearl Necklace" is not an earring.
  if (/nose|\bnath|mookuthi/.test(c)) return 'nosepin';
  if (/\bear|stud|jhumk|jimik/.test(c)) return 'earrings';
  if (/maang|tikka|\btika/.test(c)) return 'maang-tikka';
  // Waist and ankle pieces are often named "... chain", so they are checked before necklaces
  if (/anklet|payal|kolusu|golusu/.test(c)) return 'anklet';
  if (/ot+iyan|od+iyan|vad+anam|waist|kamarband|\bhip\b|\bbelt/.test(c)) return 'waist';
  if (/bracelet|bangle|\bkadas?\b|kangan|\bcuff/.test(c)) return 'bracelet';
  if (/necklace|chain|haa?ram|dollar|choker|pendant|locket|mangalsutra|\bmala\b/.test(c)) {
    return 'necklace';
  }
  if (/\brings?\b/.test(c)) return 'ring';
  return 'manual';
}

export function getDefaultPosForCategory(category = '') {
  const zone = getTryOnZoneForCategory(category);
  switch (zone) {
    case 'earrings':
      return { x: 50, y: 45, scale: 0.95 };
    case 'nosepin':
      return { x: 53, y: 47, scale: 0.6 };
    case 'maang-tikka':
      return { x: 50, y: 14, scale: 0.8 };
    case 'necklace': {
      const c = category.toLowerCase();
      if (c.includes('haram') || c.includes('dollar')) {
        return { x: 50, y: 74, scale: 1.22 };
      }
      if (c.includes('choker')) {
        return { x: 50, y: 58, scale: 1.04 };
      }
      return { x: 50, y: 63, scale: 1.1 };
    }
    case 'ring':
      return { x: 50, y: 66, scale: 0.9 };
    case 'bracelet':
      return { x: 50, y: 72, scale: 0.95 };
    default:
      return { x: 50, y: 68, scale: 1 };
  }
}

export function normalizeAudienceKey(genderName = '') {
  const g = genderName.trim().toLowerCase();
  if (g === 'female' || g === "women's" || g === 'womens' || g === 'women') return 'womens';
  if (g === 'male' || g === "men's" || g === 'mens' || g === 'men') return 'mens';
  return g || 'womens';
}

export function getSubcategoriesForAudience(audienceId) {
  if (!audienceId || audienceId === 'all') {
    return ALL_SUBCATEGORIES;
  }
  const found = AUDIENCE_CATEGORIES.find((a) => a.id === audienceId);
  return found ? found.subcategories : ALL_SUBCATEGORIES;
}

export function filterJewelleryPieces(
  pieces,
  { audience = 'all', category = 'All', metal = 'All', search = '' } = {}
) {
  const query = search.trim().toLowerCase();

  return pieces.filter((piece) => {
    if (audience && audience !== 'all' && piece.audience !== audience) {
      return false;
    }
    if (category && category !== 'All' && piece.category !== category) {
      return false;
    }
    if (metal && metal !== 'All') {
      const pieceMetal = piece.metalType || piece.metal || '';
      if (pieceMetal.toLowerCase() !== metal.toLowerCase()) {
        return false;
      }
    }
    if (query) {
      const searchable = `${piece.name} ${piece.category} ${piece.itemCode || ''} ${piece.karat || ''} ${piece.metalType || piece.metal || ''} ${piece.description || ''} ${piece.gender || piece.audience || ''}`.toLowerCase();
      if (!searchable.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

export function renderJewellerySvg(type, finish = 'yellow', className = 'w-28 h-28') {
  const p = FINISH_PALETTES[finish] || FINISH_PALETTES.yellow;

  switch (type) {
    case 'necklace':
      return (
        <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
          <path d="M24 22 C44 82, 116 82, 136 22" stroke={p.primary} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M38 38 C56 76, 104 76, 122 38" stroke={p.highlight} strokeOpacity="0.7" strokeWidth="1.5" strokeDasharray="3 4" />
          <polygon points="80,68 92,82 80,104 68,82" fill={p.gem} stroke={p.primary} strokeWidth="2" />
          <circle cx="56" cy="64" r="3.5" fill={p.gem} stroke={p.primary} strokeWidth="1.2" />
          <circle cx="104" cy="64" r="3.5" fill={p.gem} stroke={p.primary} strokeWidth="1.2" />
        </svg>
      );
    case 'haram':
      return (
        <svg viewBox="0 0 160 130" fill="none" className={className} aria-hidden="true">
          <path d="M22 14 C36 96, 124 96, 138 14" stroke={p.primary} strokeWidth="5.5" strokeLinecap="round" />
          <path d="M32 24 C46 86, 114 86, 128 24" stroke={p.highlight} strokeWidth="2" strokeDasharray="4 3" />
          {[50, 65, 80, 95, 110].map((x, idx) => {
            const y = idx === 2 ? 84 : idx === 1 || idx === 3 ? 80 : 71;
            return <circle key={x} cx={x} cy={y} r={idx === 2 ? 6 : 4} fill={p.gem} stroke={p.primary} strokeWidth="1.6" />;
          })}
          <polygon points="80,88 94,102 80,120 66,102" fill={p.gem} stroke={p.primary} strokeWidth="2.2" />
        </svg>
      );
    case 'maang-tikka':
      return (
        <svg viewBox="0 0 120 130" fill="none" className={className} aria-hidden="true">
          <line x1="60" y1="8" x2="60" y2="62" stroke={p.primary} strokeWidth="3" strokeDasharray="5 3" />
          <circle cx="60" cy="36" r="4" fill={p.gem} stroke={p.primary} strokeWidth="1.5" />
          <circle cx="60" cy="82" r="20" fill={p.shadow} fillOpacity="0.25" stroke={p.primary} strokeWidth="3" />
          <polygon points="60,67 72,82 60,97 48,82" fill={p.gem} stroke={p.highlight} strokeWidth="1.6" />
          <circle cx="46" cy="103" r="3" fill={p.highlight} stroke={p.primary} strokeWidth="1.2" />
          <circle cx="60" cy="108" r="3.5" fill={p.highlight} stroke={p.primary} strokeWidth="1.2" />
          <circle cx="74" cy="103" r="3" fill={p.highlight} stroke={p.primary} strokeWidth="1.2" />
        </svg>
      );
    case 'earring':
      return (
        <svg viewBox="0 0 140 120" fill="none" className={className} aria-hidden="true">
          {[38, 102].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy="28" r="7" stroke={p.primary} strokeWidth="2.5" fill={p.highlight} />
              <line x1={cx} y1="35" x2={cx} y2="54" stroke={p.primary} strokeWidth="2" />
              <polygon points={`${cx},52 ${cx + 7},64 ${cx},76 ${cx - 7},64`} fill={p.gem} stroke={p.primary} strokeWidth="1.6" />
              <ellipse cx={cx} cy="90" rx="8" ry="11" fill={p.highlight} stroke={p.primary} strokeWidth="1.8" />
            </g>
          ))}
        </svg>
      );
    case 'single-earring':
      return (
        <svg viewBox="0 0 80 120" fill="none" className={className} aria-hidden="true">
          <circle cx="40" cy="22" r="8" stroke={p.primary} strokeWidth="2.6" fill={p.highlight} />
          <line x1="40" y1="30" x2="40" y2="52" stroke={p.primary} strokeWidth="2.2" />
          <polygon points="40,50 49,64 40,78 31,64" fill={p.gem} stroke={p.primary} strokeWidth="1.8" />
          <ellipse cx="40" cy="94" rx="9" ry="13" fill={p.highlight} stroke={p.primary} strokeWidth="2" />
        </svg>
      );
    case 'chain':
      return (
        <svg viewBox="0 0 160 120" fill="none" className={className} aria-hidden="true">
          <path d="M28 18 C48 92, 112 92, 132 18" stroke={p.primary} strokeWidth="6" strokeLinecap="round" strokeDasharray="7 4" />
          <path d="M28 18 C48 92, 112 92, 132 18" stroke={p.highlight} strokeWidth="2" strokeLinecap="round" strokeDasharray="3 8" />
        </svg>
      );
    case 'waist-chain':
      return (
        <svg viewBox="0 0 180 90" fill="none" className={className} aria-hidden="true">
          <path d="M16 28 C58 58, 122 58, 164 28" stroke={p.primary} strokeWidth="5" strokeLinecap="round" />
          <path d="M24 38 C62 66, 118 66, 156 38" stroke={p.highlight} strokeWidth="2" strokeDasharray="4 4" />
          {[50, 70, 90, 110, 130].map((x) => (
            <circle key={x} cx={x} cy="56" r="3.5" fill={p.gem} stroke={p.primary} strokeWidth="1.3" />
          ))}
        </svg>
      );
    case 'dollar-chain':
      return (
        <svg viewBox="0 0 160 126" fill="none" className={className} aria-hidden="true">
          <path d="M30 16 C48 74, 112 74, 130 16" stroke={p.primary} strokeWidth="3.5" strokeLinecap="round" />
          <line x1="80" y1="60" x2="80" y2="72" stroke={p.primary} strokeWidth="2.5" />
          <circle cx="80" cy="92" r="20" fill={p.shadow} fillOpacity="0.28" stroke={p.primary} strokeWidth="3" />
          <circle cx="80" cy="92" r="14" stroke={p.highlight} strokeWidth="1.4" strokeDasharray="3 2" />
          <polygon points="80,82 88,92 80,102 72,92" fill={p.gem} stroke={p.primary} strokeWidth="1.5" />
        </svg>
      );
    case 'ring':
      return (
        <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
          <circle cx="60" cy="68" r="30" stroke={p.primary} strokeWidth="9" />
          <circle cx="60" cy="68" r="25.5" stroke={p.highlight} strokeOpacity="0.55" strokeWidth="1.2" />
          <polygon points="60,15 77,28 71,42 49,42 43,28" fill={p.gem} stroke={p.highlight} strokeWidth="1.5" />
          <path d="M51 39 L60 44 L69 39" stroke={p.primary} strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case 'nosepin':
      return (
        <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
          <path d="M62 34 A24 24 0 1 1 40 68" stroke={p.primary} strokeWidth="4" strokeLinecap="round" />
          <circle cx="72" cy="36" r="9" fill={p.gem} stroke={p.primary} strokeWidth="2.2" />
          <circle cx="72" cy="36" r="3.5" fill={p.highlight} />
        </svg>
      );
    case 'bracelet':
      return (
        <svg viewBox="0 0 140 120" fill="none" className={className} aria-hidden="true">
          <ellipse cx="70" cy="60" rx="44" ry="26" stroke={p.primary} strokeWidth="7" strokeDasharray="10 4" />
          <ellipse cx="70" cy="60" rx="44" ry="26" stroke={p.highlight} strokeWidth="2" strokeDasharray="4 10" />
          <rect x="61" y="80" width="18" height="10" rx="3" fill={p.gem} stroke={p.primary} strokeWidth="1.8" />
        </svg>
      );
    case 'bangle':
    default:
      return (
        <svg viewBox="0 0 140 120" fill="none" className={className} aria-hidden="true">
          <ellipse cx="70" cy="54" rx="44" ry="20" stroke={p.primary} strokeWidth="6" />
          <ellipse cx="70" cy="68" rx="44" ry="20" stroke={p.highlight} strokeWidth="5.5" />
          {[44, 70, 96].map((x) => (
            <circle key={x} cx={x} cy="86" r="3" fill={p.gem} stroke={p.primary} strokeWidth="1.2" />
          ))}
        </svg>
      );
  }
}

export function normalizeBackendProduct(product, genderCategories = []) {
  const matchedGc = genderCategories.find(
    (gc) => gc.genderCategoryId === product.genderCategoryId
  );
  const categoryName = product.category || matchedGc?.categoryName || 'Necklace';
  // A "Gents ..." category is always men's jewellery, even if the gender was saved wrongly
  const genderName = /^(gents?|men'?s)\b/i.test(categoryName.trim())
    ? 'Male'
    : product.gender || matchedGc?.genderName || 'Female';
  const svgType = mapCategoryToSvgType(categoryName);
  const finish = mapMetalToFinish(product.metalType || 'Gold');

  const normalizedImages = (product.images || []).map((img) => ({
    ...img,
    url: resolveImageUrl(img.imagePath, img.imageId),
  }));

  const primaryImgObj =
    product.images?.find((img) => img.isPrimary) ||
    product.images?.[0] ||
    null;

  const fallbackPrimaryPath =
    product.primaryImage ||
    primaryImgObj?.imagePath ||
    null;

  return {
    id: product.productId,
    productId: product.productId,
    name: product.productName,
    itemCode: product.itemCode,
    audience: normalizeAudienceKey(genderName),
    gender: genderName,
    genderId: matchedGc?.genderId || null,
    genderCategoryId: product.genderCategoryId,
    subCategoryId: product.subCategoryId ?? null,
    subCategoryName: product.subCategoryName || '',
    category: categoryName,
    metal: product.metalType,
    metalType: product.metalType,
    karat: `${product.metalType}${product.itemCode ? ` · ${product.itemCode}` : ''}`,
    description: product.description || '',
    primaryImageUrl: resolveImageUrl(
      fallbackPrimaryPath,
      primaryImgObj?.imageId
    ),
    images: normalizedImages,
    tryOnZone: getTryOnZoneForCategory(categoryName),
    defaultPos: getDefaultPosForCategory(categoryName),
    renderSvg: (c) => renderJewellerySvg(svgType, finish, c),
    renderSingleEarringSvg:
      svgType === 'earring'
        ? (c) => renderJewellerySvg('single-earring', finish, c)
        : undefined,
  };
}

export const JEWELLERY_COLLECTION = [
  // WOMEN'S COLLECTION (all 10 requested subcategories)
  {
    id: 'w-necklace-royal',
    name: 'Royal Heritage Necklace',
    audience: 'womens',
    category: 'Necklace',
    metalType: 'Gold',
    karat: '22K Gold & Diamonds',
    price: '$4,890',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 63, scale: 1.15 },
    renderSvg: (c) => renderJewellerySvg('necklace', 'yellow', c),
  },
  {
    id: 'w-earring-celestial',
    name: 'Celestial Drop Earrings',
    audience: 'womens',
    category: 'Earring',
    metalType: 'Gold',
    karat: '18K Gold & Pearl Drops',
    price: '$1,680',
    tryOnZone: 'earrings',
    defaultPos: { x: 50, y: 46, scale: 1 },
    renderSvg: (c) => renderJewellerySvg('earring', 'yellow', c),
    renderSingleEarringSvg: (c) => renderJewellerySvg('single-earring', 'yellow', c),
  },
  {
    id: 'w-chain-aurelia',
    name: 'Aurelia Rope Chain',
    audience: 'womens',
    category: 'Chain',
    metalType: 'Gold',
    karat: '22K Yellow Gold',
    price: '$1,420',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 60, scale: 1.05 },
    renderSvg: (c) => renderJewellerySvg('chain', 'yellow', c),
  },
  {
    id: 'w-dollar-chain-lakshmi',
    name: 'Empress Medallion Dollar Chain',
    audience: 'womens',
    category: 'Dollar with Chain',
    metalType: 'Gold',
    karat: '22K Antique Gold',
    price: '$2,340',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 62, scale: 1.1 },
    renderSvg: (c) => renderJewellerySvg('dollar-chain', 'antique', c),
  },
  {
    id: 'w-ring-solitaire',
    name: 'Solitaire Crown Ring',
    audience: 'womens',
    category: 'Rings',
    metalType: 'Diamond',
    karat: '18K White Gold & Sapphire',
    price: '$2,450',
    tryOnZone: 'ring',
    defaultPos: { x: 50, y: 66, scale: 1 },
    renderSvg: (c) => renderJewellerySvg('ring', 'white', c),
  },
  {
    id: 'w-nosepin-solitaire',
    name: 'Noor Diamond Nosepin',
    audience: 'womens',
    category: 'Nose Pin',
    metalType: 'Diamond',
    karat: '18K Gold & Solitaire',
    price: '$490',
    tryOnZone: 'nosepin',
    defaultPos: { x: 53, y: 48, scale: 0.65 },
    renderSvg: (c) => renderJewellerySvg('nosepin', 'yellow', c),
  },
  {
    id: 'w-haram-temple',
    name: 'Maharani Bridal Haram',
    audience: 'womens',
    category: 'Haram',
    metalType: 'Gold',
    karat: '22K Temple Gold & Ruby',
    price: '$7,250',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 66, scale: 1.2 },
    renderSvg: (c) => renderJewellerySvg('haram', 'antique', c),
  },
  {
    id: 'w-bracelet-tennis',
    name: 'Lumiere Tennis Bracelet',
    audience: 'womens',
    category: 'Bracelet',
    metalType: 'Gold',
    karat: '18K Gold & Cut Diamonds',
    price: '$2,180',
    tryOnZone: 'bracelet',
    defaultPos: { x: 50, y: 72, scale: 0.95 },
    renderSvg: (c) => renderJewellerySvg('bracelet', 'yellow', c),
  },
  {
    id: 'w-bangles-kangan',
    name: 'Royal Kangan Bangles Pair',
    audience: 'womens',
    category: 'Bangles',
    metalType: 'Gold',
    karat: '22K Carved Gold',
    price: '$3,150',
    tryOnZone: 'bracelet',
    defaultPos: { x: 50, y: 72, scale: 1 },
    renderSvg: (c) => renderJewellerySvg('bangle', 'yellow', c),
  },

  // MEN'S COLLECTION (Bracelet, Chain, Earring, Rings)
  {
    id: 'm-bracelet-cuban',
    name: 'Sovereign Link Bracelet',
    audience: 'mens',
    category: 'Bracelet',
    metalType: 'Gold',
    karat: '18K Solid Gold',
    price: '$2,650',
    tryOnZone: 'bracelet',
    defaultPos: { x: 50, y: 72, scale: 1 },
    renderSvg: (c) => renderJewellerySvg('bracelet', 'yellow', c),
  },
  {
    id: 'm-chain-franco',
    name: 'Monarch Franco Chain',
    audience: 'mens',
    category: 'Chain',
    metalType: 'Gold',
    karat: '22K Heavy Gold Link',
    price: '$3,480',
    tryOnZone: 'necklace',
    defaultPos: { x: 50, y: 60, scale: 1.1 },
    renderSvg: (c) => renderJewellerySvg('chain', 'yellow', c),
  },
  {
    id: 'm-earring-stud',
    name: 'Obsidian Crest Stud Earring',
    audience: 'mens',
    category: 'Earring',
    metalType: 'Diamond',
    karat: '18K White Gold & Diamond',
    price: '$820',
    tryOnZone: 'earrings',
    defaultPos: { x: 50, y: 46, scale: 0.85 },
    renderSvg: (c) => renderJewellerySvg('earring', 'white', c),
    renderSingleEarringSvg: (c) => renderJewellerySvg('single-earring', 'white', c),
  },
  {
    id: 'm-ring-signet',
    name: 'Regent Sapphire Ring',
    audience: 'mens',
    category: 'Rings',
    metalType: 'Diamond',
    karat: '18K White Gold & Signet',
    price: '$1,990',
    tryOnZone: 'ring',
    defaultPos: { x: 50, y: 66, scale: 1 },
    renderSvg: (c) => renderJewellerySvg('ring', 'white', c),
  },
];
