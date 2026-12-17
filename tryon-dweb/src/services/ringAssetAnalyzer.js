const analysisCache = new Map();

function getDefaultMetalHex(metalType = '') {
  const m = metalType.toLowerCase();
  if (m.includes('rose')) return '#E8AC96';
  if (
    m.includes('silver') ||
    m.includes('platinum') ||
    m.includes('white')
  ) {
    return '#ECEFF4';
  }
  // If explicitly labeled 22k/24k gold, warm 22k gold; otherwise crisp 18k gold
  if (m.includes('22') || m.includes('24')) return '#F2C15A';
  return '#ECC163';
}

function detectGemHex(gemCounts) {
  if (!gemCounts) return '#F7FAFF';
  const { emerald, ruby, sapphire, total } = gemCounts;
  if (total < 15) return '#F7FAFF';
  if (emerald / total > 0.35) return '#2BA866';
  if (ruby / total > 0.35) return '#C92B44';
  if (sapphire / total > 0.35) return '#2B62C4';
  return '#F7FAFF';
}

function detectStyle(name = '', metalType = '', description = '', visual = {}) {
  const text = `${name} ${metalType} ${description}`.toLowerCase();

  if (
    text.includes('infinity') ||
    text.includes('pave') ||
    text.includes('pavé') ||
    text.includes('crisscross') ||
    text.includes('twist')
  ) {
    return 'infinity-pave';
  }

  if (
    text.includes('oval') ||
    text.includes('split') ||
    text.includes('trilogy') ||
    text.includes('three-stone') ||
    text.includes('three stone')
  ) {
    return 'oval-solitaire-split';
  }

  if (text.includes('signet') || text.includes('mens') || text.includes('gents')) {
    return 'signet';
  }

  if (
    text.includes('band') &&
    !text.includes('diamond') &&
    !text.includes('solitaire') &&
    !text.includes('stone')
  ) {
    return 'band';
  }

  // Visual fallback from SQL PNG crown silhouette
  if (visual.hasSplitVisual && visual.crownTallness > 1.18) {
    return 'oval-solitaire-split';
  }
  if (visual.hasInfinityCrossVisual) {
    return 'infinity-pave';
  }
  if (text.includes('diamond') && visual.hasSideStones) {
    return 'oval-solitaire-split';
  }

  return 'solitaire';
}

function rgbToHex(r, g, b) {
  const toHex = (v) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Extracts physically accurate metal reflectance color, gemstone hue,
 * and structural crown silhouette cues directly from the SQL Server ProductImages asset.
 */
export async function analyzeRingProductAsset(piece) {
  const imageUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;
  const cacheKey = `${piece?.id ?? ''}|${imageUrl ?? ''}|${piece?.name ?? ''}|${
    piece?.metal || piece?.metalType || ''
  }`;

  if (analysisCache.has(cacheKey)) {
    return analysisCache.get(cacheKey);
  }

  const metalText = piece?.metal || piece?.metalType || '';
  const descText = piece?.description || '';
  const fallback = {
    metalHex: getDefaultMetalHex(metalText),
    gemHex: '#F7FAFF',
    style: detectStyle(piece?.name, metalText, descText),
    hasSideStones: false,
    crownAspect: 1.0,
  };

  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return fallback;
  }

  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const w = Math.min(256, img.naturalWidth || 256);
        const h = Math.max(
          1,
          Math.round(((img.naturalHeight || 256) * w) / (img.naturalWidth || 256))
        );
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;

        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;

        let warmR = 0;
        let warmG = 0;
        let warmB = 0;
        let warmCount = 0;

        let coolR = 0;
        let coolG = 0;
        let coolB = 0;
        let coolCount = 0;

        let gemTotal = 0;
        let emerald = 0;
        let ruby = 0;
        let sapphire = 0;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const a = data[idx + 3];
            if (a < 180) continue;

            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;

            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const chroma = maxC - minC;

            if (chroma > 22 && r > b + 15 && maxC > 70) {
              warmR += r;
              warmG += g;
              warmB += b;
              warmCount++;
            } else if (maxC > 125 && chroma <= 28) {
              coolR += r;
              coolG += g;
              coolB += b;
              coolCount++;
            }

            if (chroma > 45 && y < h * 0.65) {
              gemTotal++;
              if (g > r + 25 && g > b + 20) emerald++;
              else if (r > g + 35 && r > b + 35 && b < 110) ruby++;
              else if (b > r + 35 && b > g + 20) sapphire++;
            }
          }
        }

        const isCoolMetal = /silver|platinum|white/i.test(metalText);
        const isWarmLabel = /gold|brass|rose/i.test(metalText);

        let metalHex = fallback.metalHex;
        if (!isCoolMetal && (warmCount > 25 || isWarmLabel)) {
          if (warmCount > 25) {
            // Physically accurate gold albedo stays luminous under PBR metalness=0.96
            const rawR = warmR / warmCount;
            const rawG = warmG / warmCount;
            const rawB = warmB / warmCount;
            const lift = Math.max(1.08, 226 / Math.max(120, rawR));
            metalHex = rgbToHex(
              Math.min(246, rawR * lift),
              Math.min(212, rawG * lift),
              Math.min(165, rawB * Math.max(1.02, lift * 0.92))
            );
          }
        } else if (coolCount > 25 || isCoolMetal) {
          if (coolCount > 25) {
            const rawR = coolR / coolCount;
            const rawG = coolG / coolCount;
            const rawB = coolB / coolCount;
            const lift = Math.max(1.06, 232 / Math.max(140, rawG));
            metalHex = rgbToHex(
              Math.min(242, rawR * lift),
              Math.min(245, rawG * lift),
              Math.min(250, rawB * lift)
            );
          }
        }

        // Analyze upper crown silhouette cues for split-shank, oval crown, and side pavé
        let hasSplitVisual = false;
        let hasSideStones = false;
        let hasInfinityCrossVisual = false;
        let crownAspect = 1.0;

        if (maxX > minX + 12 && maxY > minY + 12) {
          const bw = maxX - minX;
          const bh = maxY - minY;

          // Sample bright neutral stone pixels across the upper shoulder band
          let shoulderBrightLeft = 0;
          let shoulderBrightCenter = 0;
          let shoulderBrightRight = 0;
          let upperHeightPixels = 0;
          let centerColsCount = 0;

          const topY = Math.round(minY + bh * 0.05);
          const midY = Math.round(minY + bh * 0.44);
          const cx = Math.round(minX + bw * 0.5);

          for (let x = minX; x <= maxX; x++) {
            let colHits = 0;
            for (let y = topY; y <= midY; y++) {
              const idx = (y * w + x) * 4;
              const a = data[idx + 3];
              if (a < 180) continue;
              const r = data[idx];
              const g = data[idx + 1];
              const b = data[idx + 2];
              const maxC = Math.max(r, g, b);
              const chroma = maxC - Math.min(r, g, b);
              colHits++;
              if (maxC > 165 && chroma < 38) {
                if (x < cx - bw * 0.14 && x > cx - bw * 0.36) shoulderBrightLeft++;
                else if (x > cx + bw * 0.14 && x < cx + bw * 0.36) shoulderBrightRight++;
                else if (Math.abs(x - cx) <= bw * 0.12) shoulderBrightCenter++;
              }
            }
            if (Math.abs(x - cx) <= bw * 0.1 && colHits > 0) {
              upperHeightPixels += colHits;
              centerColsCount++;
            }
          }

          if (centerColsCount > 0) {
            const avgCenterH = upperHeightPixels / centerColsCount;
            crownAspect = Math.max(0.85, Math.min(1.5, avgCenterH / Math.max(8, bw * 0.18)));
          }

          // Detect dark hollow split opening inside upper shoulder arcs
          const holeSampleY = Math.round(minY + bh * 0.28);
          const holeLeftX = Math.round(cx - bw * 0.2);
          const holeRightX = Math.round(cx + bw * 0.2);
          const leftAlpha = data[(holeSampleY * w + holeLeftX) * 4 + 3] || 0;
          const rightAlpha = data[(holeSampleY * w + holeRightX) * 4 + 3] || 0;
          if (leftAlpha < 100 && rightAlpha < 100 && shoulderBrightCenter > 15) {
            hasSplitVisual = true;
          }

          if (shoulderBrightLeft > 8 && shoulderBrightRight > 8 && shoulderBrightCenter > 14) {
            hasSideStones = true;
          }

          // Wide band with strong symmetrical dual-rail glints -> infinity / pavé
          if (
            isCoolMetal &&
            shoulderBrightLeft > 16 &&
            shoulderBrightRight > 16 &&
            shoulderBrightCenter > 12 &&
            bh > bw * 0.85
          ) {
            hasInfinityCrossVisual = true;
          }
        }

        const style = detectStyle(piece?.name, metalText, descText, {
          hasSplitVisual,
          hasSideStones,
          hasInfinityCrossVisual,
          crownTallness: crownAspect,
        });

        resolve({
          metalHex,
          gemHex: detectGemHex({ emerald, ruby, sapphire, total: gemTotal }),
          style,
          hasSideStones: hasSideStones || style === 'oval-solitaire-split',
          crownAspect: style === 'oval-solitaire-split' ? Math.max(1.28, crownAspect) : 1.0,
        });
      } catch {
        resolve(fallback);
      }
    };

    img.onerror = () => resolve(fallback);
    img.src = imageUrl;
  });

  analysisCache.set(cacheKey, promise);
  return promise;
}
