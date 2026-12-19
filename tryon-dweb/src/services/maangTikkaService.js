import { loadCorsImage } from './corsImageLoader';

const maangTikkaCache = new Map();

/**
 * Inspects per-row horizontal spans [minX..maxX] of a Maang Tikka silhouette
 * to locate the seam where the narrow head chain transitions into the wider
 * forehead pendant.
 */
export function detectMaangTikkaSplit(rowSpans, fallbackRatio = 0.54) {
  const height = rowSpans?.length || 0;
  if (height === 0) return { splitRow: 0, minRow: 0, maxRow: 0, ratio: fallbackRatio };

  let minRow = -1;
  let maxRow = -1;
  let maxWidth = 0;

  for (let y = 0; y < height; y++) {
    const w = rowSpans[y] || 0;
    if (w > 0) {
      if (minRow === -1) minRow = y;
      maxRow = y;
      if (w > maxWidth) maxWidth = w;
    }
  }

  if (minRow === -1 || maxRow <= minRow || maxWidth <= 0) {
    return { splitRow: 0, minRow: 0, maxRow: Math.max(0, height - 1), ratio: fallbackRatio };
  }

  const spanY = maxRow - minRow + 1;
  const searchStart = minRow + Math.floor(spanY * 0.22);
  const searchEnd = minRow + Math.floor(spanY * 0.82);
  const sustainRows = Math.max(3, Math.floor(spanY * 0.04));
  const widthThresh = Math.max(4, maxWidth * 0.22);

  for (let y = searchStart; y <= searchEnd - sustainRows; y++) {
    let sustained = true;
    for (let k = 0; k < sustainRows; k++) {
      if ((rowSpans[y + k] || 0) < widthThresh) {
        sustained = false;
        break;
      }
    }
    if (sustained) {
      const seam = Math.max(minRow + 1, y - Math.round(spanY * 0.02));
      return {
        splitRow: seam,
        minRow,
        maxRow,
        ratio: (seam - minRow) / spanY,
      };
    }
  }

  const fallbackRow = minRow + Math.round(spanY * fallbackRatio);
  return { splitRow: fallbackRow, minRow, maxRow, ratio: fallbackRatio };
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

function cropBoxToDataUrl(img, x0, x1, y0, y1, scaleX, scaleY) {
  const sx0 = Math.max(0, Math.floor(x0 * scaleX));
  const sx1 = Math.min(img.naturalWidth - 1, Math.ceil((x1 + 1) * scaleX));
  const sy0 = Math.max(0, Math.floor(y0 * scaleY));
  const sy1 = Math.min(img.naturalHeight - 1, Math.ceil((y1 + 1) * scaleY));

  const cw = Math.max(1, sx1 - sx0 + 1);
  const ch = Math.max(1, sy1 - sy0 + 1);

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, sx0, sy0, cw, ch, 0, 0, cw, ch);
  return { url: canvas.toDataURL('image/png'), width: cw, height: ch };
}

/**
 * Splits a Maang Tikka image into its upper head-chain and lower forehead pendant
 * so live try-on can keep the pendant flat on the upper forehead while folding
 * the chain back along the crown of the head.
 */
export function splitMaangTikkaImage(imageUrl) {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (maangTikkaCache.has(imageUrl)) {
    return maangTikkaCache.get(imageUrl);
  }

  const promise = loadCorsImage(imageUrl)
    .then((img) => {
      if (!img) {
        maangTikkaCache.delete(imageUrl);
        return null;
      }

      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (!natW || !natH) {
          maangTikkaCache.delete(imageUrl);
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
          maangTikkaCache.delete(imageUrl);
          return null;
        }

        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const isForeground = getForegroundPredicate(data, w, h);

        const rowSpans = new Int32Array(h);
        const rowMinX = new Int32Array(h).fill(w);
        const rowMaxX = new Int32Array(h).fill(-1);

        for (let y = 0; y < h; y++) {
          const rowOff = y * w * 4;
          let minX = w;
          let maxX = -1;
          for (let x = 0; x < w; x++) {
            if (isForeground(rowOff + x * 4)) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
            }
          }
          if (maxX >= minX) {
            rowMinX[y] = minX;
            rowMaxX[y] = maxX;
            rowSpans[y] = maxX - minX + 1;
          }
        }

        const { splitRow, minRow, maxRow } = detectMaangTikkaSplit(rowSpans);
        if (splitRow <= minRow || splitRow >= maxRow) {
          return null;
        }

        const rangeBounds = (yStart, yEnd) => {
          let bx0 = w;
          let bx1 = -1;
          for (let y = yStart; y <= yEnd; y++) {
            if (rowMaxX[y] >= rowMinX[y]) {
              if (rowMinX[y] < bx0) bx0 = rowMinX[y];
              if (rowMaxX[y] > bx1) bx1 = rowMaxX[y];
            }
          }
          return bx1 >= bx0 ? [bx0, bx1] : [0, w - 1];
        };

        const [cx0, cx1] = rangeBounds(minRow, splitRow);
        const [px0, px1] = rangeBounds(splitRow, maxRow);

        const scaleX = natW / w;
        const scaleY = natH / h;

        const chain = cropBoxToDataUrl(img, cx0, cx1, minRow, splitRow, scaleX, scaleY);
        const pendant = cropBoxToDataUrl(img, px0, px1, splitRow, maxRow, scaleX, scaleY);

        if (!chain || !pendant) {
          return null;
        }

        const totalH = Math.max(1, chain.height + pendant.height);
        return {
          chainUrl: chain.url,
          pendantUrl: pendant.url,
          chainHeightRatio: chain.height / totalH,
          pendantHeightRatio: pendant.height / totalH,
          chainWidthRatio: chain.width / Math.max(1, pendant.width),
        };
      } catch (_err) {
        maangTikkaCache.delete(imageUrl);
        return null;
      }
    })
    .catch(() => {
      maangTikkaCache.delete(imageUrl);
      return null;
    });

  maangTikkaCache.set(imageUrl, promise);
  return promise;
}
