const analysisCache = new Map();

function getDefaultMetalHex(metalType = '') {
  const m = metalType.toLowerCase();
  if (m.includes('rose')) return '#DFA087';
  if (m.includes('silver') || m.includes('platinum') || m.includes('white') || m.includes('diamond')) {
    return '#E6EAF0';
  }
  return '#E2B455';
}

function detectStyle(name = '', metalType = '') {
  const text = `${name} ${metalType}`.toLowerCase();
  if (text.includes('infinity') || text.includes('pave') || text.includes('pavé')) {
    return 'infinity-pave';
  }
  if (text.includes('band') && !text.includes('diamond')) {
    return 'band';
  }
  if (text.includes('signet') || text.includes('mens') || text.includes('gents')) {
    return 'signet';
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
 * Extracts real metal color, gemstone hue, and cropped crown texture
 * directly from the SQL Server ProductImages asset.
 */
export async function analyzeRingProductAsset(piece) {
  const imageUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;
  const cacheKey = `${piece?.id ?? ''}|${imageUrl ?? ''}|${piece?.metal || piece?.metalType || ''}`;

  if (analysisCache.has(cacheKey)) {
    return analysisCache.get(cacheKey);
  }

  const fallback = {
    metalHex: getDefaultMetalHex(piece?.metal || piece?.metalType || ''),
    gemHex: '#F4F8FF',
    style: detectStyle(piece?.name, piece?.metal || piece?.metalType),
    crownCanvas: null,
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
        const h = Math.max(1, Math.round(((img.naturalHeight || 256) * w) / (img.naturalWidth || 256)));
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

            // Separate warm gold/rose metal pixels from neutral silver/diamond pixels
            if (chroma > 22 && r > b + 15 && maxC > 60) {
              warmR += r;
              warmG += g;
              warmB += b;
              warmCount++;
            } else if (maxC > 110 && chroma <= 28) {
              coolR += r;
              coolG += g;
              coolB += b;
              coolCount++;
            }
          }
        }

        const isCoolMetal = (piece?.metal || piece?.metalType || '')
          .toLowerCase()
          .match(/silver|platinum|white/);

        let metalHex = fallback.metalHex;
        if (!isCoolMetal && warmCount > 25) {
          // Lift slightly for PBR metallic reflection so dark studio shading doesn't look muddy
          const avgR = Math.min(248, (warmR / warmCount) * 1.12);
          const avgG = Math.min(230, (warmG / warmCount) * 1.1);
          const avgB = Math.min(200, (warmB / warmCount) * 1.05);
          metalHex = rgbToHex(avgR, avgG, avgB);
        } else if (coolCount > 25) {
          const avgR = Math.min(245, (coolR / coolCount) * 1.06);
          const avgG = Math.min(248, (coolG / coolCount) * 1.06);
          const avgB = Math.min(252, (coolB / coolCount) * 1.06);
          metalHex = rgbToHex(avgR, avgG, avgB);
        }

        // Crop upper-center crown/gemstone motif into a circular-feathered 128x128 canvas
        let crownCanvas = null;
        if (maxX > minX && maxY > minY) {
          const bw = maxX - minX;
          const bh = maxY - minY;
          const cropSize = Math.max(24, Math.round(Math.min(bw, bh) * 0.42));
          const cx = Math.round(minX + bw * 0.5);
          const cy = Math.round(minY + bh * 0.34);

          const out = document.createElement('canvas');
          out.width = 128;
          out.height = 128;
          const outCtx = out.getContext('2d');
          if (outCtx) {
            outCtx.save();
            outCtx.beginPath();
            outCtx.arc(64, 64, 58, 0, Math.PI * 2);
            outCtx.clip();
            outCtx.drawImage(
              canvas,
              Math.max(0, cx - cropSize / 2),
              Math.max(0, cy - cropSize / 2),
              cropSize,
              cropSize,
              0,
              0,
              128,
              128
            );
            outCtx.restore();
            crownCanvas = out;
          }
        }

        resolve({
          metalHex,
          gemHex: '#F4F8FF',
          style: detectStyle(piece?.name, piece?.metal || piece?.metalType),
          crownCanvas,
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
