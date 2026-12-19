import { loadCorsImage } from './corsImageLoader';

const earringSplitCache = new Map();

/**
 * Inspects per-column foreground pixel counts to determine whether an earring
 * image shows a pair (two earrings side-by-side separated by an empty vertical
 * gap) or a single earring.
 */
export function analyzeEarringColumns(colCounts, height = 512) {
  const width = colCounts?.length || 0;
  if (width === 0) return { isPair: false, bounds: null };

  let minX = -1;
  let maxX = -1;
  let totalPixels = 0;

  for (let x = 0; x < width; x++) {
    const count = colCounts[x] || 0;
    if (count > 0) {
      if (minX === -1) minX = x;
      maxX = x;
      totalPixels += count;
    }
  }

  if (minX === -1 || maxX <= minX || totalPixels === 0) {
    return { isPair: false, bounds: null };
  }

  const span = maxX - minX + 1;
  const centerX = minX + span * 0.5;
  const emptyThresh = Math.max(1, Math.floor(height * 0.004));
  const minGapWidth = Math.max(3, Math.floor(span * 0.03));
  const searchStart = minX + Math.floor(span * 0.2);
  const searchEnd = maxX - Math.floor(span * 0.2);

  // Prefix sums for O(1) left/right mass checks
  const prefix = new Float64Array(width + 1);
  for (let x = 0; x < width; x++) {
    prefix[x + 1] = prefix[x] + (colCounts[x] || 0);
  }

  let bestGap = null;
  let gapStart = -1;

  for (let x = searchStart; x <= searchEnd + 1; x++) {
    const isEmpty = x <= searchEnd && (colCounts[x] || 0) <= emptyThresh;
    if (isEmpty) {
      if (gapStart === -1) gapStart = x;
    } else if (gapStart !== -1) {
      const gapEnd = x - 1;
      const gapWidth = gapEnd - gapStart + 1;
      if (gapWidth >= minGapWidth) {
        const leftMass = prefix[gapStart] - prefix[minX];
        const rightMass = prefix[maxX + 1] - prefix[gapEnd + 1];
        if (leftMass >= totalPixels * 0.18 && rightMass >= totalPixels * 0.18) {
          const mid = (gapStart + gapEnd) * 0.5;
          const centerPenalty = Math.abs(mid - centerX);
          if (
            !bestGap ||
            gapWidth > bestGap.width ||
            (gapWidth === bestGap.width && centerPenalty < bestGap.centerPenalty)
          ) {
            bestGap = { start: gapStart, end: gapEnd, width: gapWidth, centerPenalty };
          }
        }
      }
      gapStart = -1;
    }
  }

  if (!bestGap) {
    return { isPair: false, bounds: [minX, maxX] };
  }

  let leftMin = minX;
  let leftMax = bestGap.start - 1;
  while (leftMax > leftMin && (colCounts[leftMax] || 0) <= emptyThresh) leftMax--;

  let rightMin = bestGap.end + 1;
  let rightMax = maxX;
  while (rightMin < rightMax && (colCounts[rightMin] || 0) <= emptyThresh) rightMin++;

  return {
    isPair: true,
    splitX: Math.round((bestGap.start + bestGap.end) * 0.5),
    leftRange: [leftMin, leftMax],
    rightRange: [rightMin, rightMax],
  };
}

function getForegroundPredicate(data, width, height) {
  let hasAlphaBg = false;
  for (let i = 3; i < data.length; i += 16) {
    if (data[i] < 245) {
      hasAlphaBg = true;
      break;
    }
  }

  if (hasAlphaBg) {
    return (idx) => data[idx + 3] > 24;
  }

  // Fallback for opaque JPGs: sample top-left corner background color
  const bgR = data[0];
  const bgG = data[1];
  const bgB = data[2];
  return (idx) => {
    const dr = Math.abs(data[idx] - bgR);
    const dg = Math.abs(data[idx + 1] - bgG);
    const db = Math.abs(data[idx + 2] - bgB);
    return dr + dg + db > 42 && width > 0 && height > 0;
  };
}

function cropRegionToDataUrl(img, x0, x1, y0, y1, scaleX, scaleY) {
  const sx0 = Math.max(0, Math.floor(x0 * scaleX));
  const sx1 = Math.min(img.naturalWidth - 1, Math.ceil((x1 + 1) * scaleX));
  const sy0 = Math.max(0, Math.floor(y0 * scaleY));
  const sy1 = Math.min(img.naturalHeight - 1, Math.ceil((y1 + 1) * scaleY));

  const cw = Math.max(1, sx1 - sx0 + 1);
  const ch = Math.max(1, sy1 - sy0 + 1);
  // Keep top padding minimal so the stud/hook aligns directly onto the earlobe piercing
  const padX = Math.round(cw * 0.08);
  const padTop = Math.max(1, Math.round(ch * 0.02));
  const padBottom = Math.max(2, Math.round(ch * 0.04));

  const rx = Math.max(0, sx0 - padX);
  const ry = Math.max(0, sy0 - padTop);
  const rw = Math.min(img.naturalWidth - rx, cw + padX * 2);
  const rh = Math.min(img.naturalHeight - ry, ch + padTop + padBottom);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = rw;
  outCanvas.height = rh;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, rx, ry, rw, rh, 0, 0, rw, rh);
  return outCanvas.toDataURL('image/png');
}

function computeYBounds(data, width, height, isForeground, x0, x1) {
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = x0; x <= x1; x++) {
      if (isForeground(rowOff + x * 4)) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxY < minY) return [0, height - 1];
  return [minY, maxY];
}

/**
 * Loads an earring product image with CORS, detects whether it contains a pair
 * of earrings side-by-side, and returns tightly cropped single-earring data URLs
 * for left/right ears (or the single earring URL when only one earring exists).
 */
export function splitEarringPairImage(imageUrl) {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (earringSplitCache.has(imageUrl)) {
    return earringSplitCache.get(imageUrl);
  }

  const promise = loadCorsImage(imageUrl)
    .then((img) => {
      if (!img) {
        earringSplitCache.delete(imageUrl);
        return null;
      }

      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (!natW || !natH) {
          earringSplitCache.delete(imageUrl);
          return null;
        }

        const maxDim = 320;
        const ratio = Math.min(1, maxDim / Math.max(natW, natH));
        const w = Math.max(16, Math.round(natW * ratio));
        const h = Math.max(16, Math.round(natH * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          earringSplitCache.delete(imageUrl);
          return null;
        }

        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const { data } = imgData;
        const isForeground = getForegroundPredicate(data, w, h);

        const colCounts = new Int32Array(w);
        for (let y = 0; y < h; y++) {
          const rowOff = y * w * 4;
          for (let x = 0; x < w; x++) {
            if (isForeground(rowOff + x * 4)) {
              colCounts[x] += 1;
            }
          }
        }

        const analysis = analyzeEarringColumns(colCounts, h);
        const scaleX = natW / w;
        const scaleY = natH / h;

        if (analysis.isPair) {
          const [lx0, lx1] = analysis.leftRange;
          const [rx0, rx1] = analysis.rightRange;
          const [ly0, ly1] = computeYBounds(data, w, h, isForeground, lx0, lx1);
          const [ry0, ry1] = computeYBounds(data, w, h, isForeground, rx0, rx1);

          const leftUrl = cropRegionToDataUrl(img, lx0, lx1, ly0, ly1, scaleX, scaleY);
          const rightUrl = cropRegionToDataUrl(img, rx0, rx1, ry0, ry1, scaleX, scaleY);
          if (leftUrl && rightUrl) {
            return { isPair: true, leftUrl, rightUrl };
          }
        }

        if (analysis.bounds) {
          const [bx0, bx1] = analysis.bounds;
          const [by0, by1] = computeYBounds(data, w, h, isForeground, bx0, bx1);
          const singleUrl = cropRegionToDataUrl(img, bx0, bx1, by0, by1, scaleX, scaleY);
          return { isPair: false, singleUrl: singleUrl || imageUrl };
        }

        return { isPair: false, singleUrl: imageUrl };
      } catch (_err) {
        earringSplitCache.delete(imageUrl);
        return null;
      }
    })
    .catch(() => {
      earringSplitCache.delete(imageUrl);
      return null;
    });

  earringSplitCache.set(imageUrl, promise);
  return promise;
}
