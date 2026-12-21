import { loadCorsImage } from './corsImageLoader';

const drapeCache = new Map();

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Analyzes per-row foreground spans across the upper collar region of a
 * trimmed necklace/chain mask to find the inner U-opening width ratio
 * between the left and right neck arms and the vertical collar anchor.
 */
export function analyzeNecklaceGeometry(rowData, width, height, topCenterPixels = 0) {
  if (!rowData || !width || !height) {
    return {
      innerOpeningRatio: 0.62,
      collarYRatio: 0.24,
      hasTopCenterClasp: false,
    };
  }

  const scanStart = Math.floor(height * 0.08);
  const scanEnd = Math.floor(height * 0.38);
  const gapRatios = [];
  const collarRows = [];

  for (let y = scanStart; y <= scanEnd; y++) {
    const info = rowData[y];
    if (!info || info.gapWidth <= 0) continue;
    const ratio = info.gapWidth / Math.max(1, width);
    if (ratio >= 0.16 && ratio <= 0.92) {
      gapRatios.push(ratio);
      collarRows.push(y / Math.max(1, height));
    }
  }

  if (!gapRatios.length) {
    return {
      innerOpeningRatio: 0.56,
      collarYRatio: 0.24,
      hasTopCenterClasp: false,
    };
  }

  const sortedGaps = [...gapRatios].sort((a, b) => a - b);
  const midIdx = Math.floor(sortedGaps.length * 0.5);
  const medianGap = sortedGaps[midIdx];
  const avgCollarY =
    collarRows.reduce((sum, r) => sum + r, 0) / collarRows.length;

  // Closed-loop chain photos place the clasp at top-center above an open center loop
  const hasTopCenterClasp = topCenterPixels >= Math.max(12, width * 0.06) && medianGap >= 0.45;

  return {
    innerOpeningRatio: clamp(medianGap, 0.42, 0.86),
    collarYRatio: clamp(hasTopCenterClasp ? Math.max(avgCollarY, 0.27) : avgCollarY, 0.14, 0.34),
    hasTopCenterClasp,
  };
}

function stripUniformBackgroundIfOpaque(data, width, height) {
  let transparent = 0;
  let total = 0;
  for (let i = 3; i < data.length; i += 16) {
    total++;
    if (data[i] < 245) transparent++;
  }
  if (total > 0 && transparent / total > 0.08) return;

  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let count = 0;
  for (const idx of corners) {
    if (data[idx + 3] > 200) {
      bgR += data[idx];
      bgG += data[idx + 1];
      bgB += data[idx + 2];
      count++;
    }
  }
  if (!count) return;
  bgR /= count;
  bgG /= count;
  bgB /= count;

  // Only clean bright/neutral studio backdrops
  if (bgR < 200 && bgG < 200 && bgB < 200) return;

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isBgLike = (pIdx) => {
    const off = pIdx * 4;
    if (data[off + 3] < 24) return true;
    const dr = Math.abs(data[off] - bgR);
    const dg = Math.abs(data[off + 1] - bgG);
    const db = Math.abs(data[off + 2] - bgB);
    return dr + dg + db < 52;
  };

  const enqueue = (x, y) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const pIdx = y * width + x;
    if (visited[pIdx] || !isBgLike(pIdx)) return;
    visited[pIdx] = 1;
    queue[tail++] = pIdx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const pIdx = queue[head++];
    const off = pIdx * 4;
    const dr = Math.abs(data[off] - bgR);
    const dg = Math.abs(data[off + 1] - bgG);
    const db = Math.abs(data[off + 2] - bgB);
    const diff = dr + dg + db;
    data[off + 3] = diff < 26 ? 0 : Math.round(data[off + 3] * ((diff - 26) / 26));

    const x = pIdx % width;
    const y = (pIdx - x) / width;
    enqueue(x - 1, y);
    enqueue(x + 1, y);
    enqueue(x, y - 1);
    enqueue(x, y + 1);
  }
}

function sampleBilinear(data, w, h, fx, fy) {
  if (fx < 0 || fy < 0 || fx > w - 1 || fy > h - 1) {
    return [0, 0, 0, 0];
  }
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const a =
    data[i00 + 3] * w00 +
    data[i10 + 3] * w10 +
    data[i01 + 3] * w01 +
    data[i11 + 3] * w11;

  if (a < 1) return [0, 0, 0, 0];

  // Alpha-premultiplied blend avoids dark/white fringe bleeding at anti-aliased edges
  const a00 = data[i00 + 3] * w00;
  const a10 = data[i10 + 3] * w10;
  const a01 = data[i01 + 3] * w01;
  const a11 = data[i11 + 3] * w11;
  const invA = 1 / Math.max(1e-3, a);

  const r = (data[i00] * a00 + data[i10] * a10 + data[i01] * a01 + data[i11] * a11) * invA;
  const g =
    (data[i00 + 1] * a00 + data[i10 + 1] * a10 + data[i01 + 1] * a01 + data[i11 + 1] * a11) *
    invA;
  const b =
    (data[i00 + 2] * a00 + data[i10 + 2] * a10 + data[i01 + 2] * a01 + data[i11 + 2] * a11) *
    invA;

  return [r, g, b, a];
}

/**
 * Processes a flat necklace or chain product image into a naturally draped,
 * tightly-trimmed neck-hugging overlay:
 * - Removes solid studio backdrop & excessive transparent top/bottom padding
 * - Measures inner collar opening so Try-On fits the wearer's real neck width
 * - Applies gentle upper-collar neck spread & 3D cylindrical wrap foreshortening
 * - Tapers upper clasp tips so they wrap softly around the back of the neck
 * - Renders a subtle skin contact shadow underneath for realistic physical grounding
 */
export function drapeNecklaceImage(imageUrl) {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (drapeCache.has(imageUrl)) {
    return drapeCache.get(imageUrl);
  }

  const promise = loadCorsImage(imageUrl)
    .then((img) => {
      if (!img) {
        drapeCache.delete(imageUrl);
        return null;
      }

      try {
        const maxDim = 540;
        const rawW = img.naturalWidth || img.width;
        const rawH = img.naturalHeight || img.height;
        if (!rawW || !rawH) return null;

        const downScale = Math.min(1, maxDim / Math.max(rawW, rawH));
        const srcW = Math.max(1, Math.round(rawW * downScale));
        const srcH = Math.max(1, Math.round(rawH * downScale));

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = srcW;
        srcCanvas.height = srcH;
        const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
        if (!sctx) return null;
        sctx.drawImage(img, 0, 0, srcW, srcH);

        const srcDataObj = sctx.getImageData(0, 0, srcW, srcH);
        const sData = srcDataObj.data;
        stripUniformBackgroundIfOpaque(sData, srcW, srcH);

        // Locate tight foreground bounds
        let minX = srcW;
        let maxX = -1;
        let minY = srcH;
        let maxY = -1;
        for (let y = 0; y < srcH; y++) {
          const rowOff = y * srcW * 4;
          for (let x = 0; x < srcW; x++) {
            if (sData[rowOff + x * 4 + 3] > 22) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX <= minX || maxY <= minY) return null;

        const trimW = maxX - minX + 1;
        const trimH = maxY - minY + 1;

        // Analyze left vs right neck strands for inner opening ratio + detect back clasp on top
        const rowData = new Array(trimH);
        let topCenterPixels = 0;
        const topClaspEndRow = Math.floor(trimH * 0.15);
        const claspX0 = Math.floor(trimW * 0.38);
        const claspX1 = Math.ceil(trimW * 0.62);

        for (let ty = 0; ty < trimH; ty++) {
          const y = minY + ty;
          const rowOff = y * srcW * 4;
          let rMin = trimW;
          let rMax = -1;
          for (let tx = 0; tx < trimW; tx++) {
            if (sData[rowOff + (minX + tx) * 4 + 3] > 22) {
              if (tx < rMin) rMin = tx;
              if (tx > rMax) rMax = tx;
              if (ty <= topClaspEndRow && tx >= claspX0 && tx <= claspX1) {
                topCenterPixels++;
              }
            }
          }
          let gapWidth = 0;
          if (rMax > rMin + 4) {
            const centerStart = Math.floor(rMin + (rMax - rMin) * 0.14);
            const centerEnd = Math.ceil(rMax - (rMax - rMin) * 0.14);
            let bestRun = 0;
            let curRun = 0;
            for (let tx = centerStart; tx <= centerEnd; tx++) {
              if (sData[rowOff + (minX + tx) * 4 + 3] <= 22) {
                curRun++;
                if (curRun > bestRun) bestRun = curRun;
              } else {
                curRun = 0;
              }
            }
            gapWidth = bestRun;
          }
          rowData[ty] = { minX: rMin, maxX: rMax, gapWidth };
        }

        const { innerOpeningRatio, collarYRatio, hasTopCenterClasp } = analyzeNecklaceGeometry(
          rowData,
          trimW,
          trimH,
          topCenterPixels
        );

        // Build gently draped cylindrical neck-fit image
        const padX = Math.max(8, Math.round(trimW * 0.1));
        const padY = Math.max(8, Math.round(trimH * 0.08));
        const outW = trimW + padX * 2;
        const outH = trimH + padY * 2;

        const drapeCanvas = document.createElement('canvas');
        drapeCanvas.width = outW;
        drapeCanvas.height = outH;
        const dctx = drapeCanvas.getContext('2d');
        if (!dctx) return null;

        const outImg = dctx.createImageData(outW, outH);
        const oData = outImg.data;
        const halfTrimW = trimW * 0.5;
        const trimCx = minX + halfTrimW;

        for (let dy = 0; dy < outH; dy++) {
          const v = (dy - padY) / Math.max(1, trimH - 1);
          if (v < -0.04 || v > 1.04) continue;

          // Outward spread on upper pinched arms so flat-lay inward tips open around the left/right edges of the neck
          const upperBlend = Math.pow(clamp(1 - v / 0.58, 0, 1), 1.25);
          const sideSpread = 1 + upperBlend * (hasTopCenterClasp ? 0.28 : 0.24);

          for (let dx = 0; dx < outW; dx++) {
            const uOut = (dx - (padX + halfTrimW)) / Math.max(1, halfTrimW);
            const absU = Math.abs(uOut);
            if (absU > 1.15) continue;

            // Cylindrical neck-wrap depth pull + collarbone drape slope
            const cylPull = 1 + 0.08 * smoothstep(0.45, 1.05, absU);
            const srcU = (uOut / sideSpread) * cylPull;
            if (Math.abs(srcU) > 1.02) continue;

            const drapeLift = (1 - Math.cos(clamp(absU, 0, 1) * 0.85)) * 0.048;
            const srcV = v + drapeLift * (1 - v * 0.4);
            if (srcV < 0 || srcV > 1) continue;

            const sx = trimCx + srcU * halfTrimW;
            const sy = minY + srcV * (trimH - 1);
            const [r, g, b, a] = sampleBilinear(sData, srcW, srcH, sx, sy);
            if (a < 2) continue;

            // Soften & darken top clasp tips along outer sides so they disappear behind the neck;
            // for closed-loop chains, hide the back-of-the-neck upper loop above the side-neck tangent.
            const topZone = 1 - smoothstep(0.0, 0.24, v);
            const outerArms = smoothstep(0.26, 0.62, absU);
            let rearNeckWeight = topZone * outerArms;
            if (hasTopCenterClasp) {
              const backLoopMask = 1 - smoothstep(0.18, 0.34, v);
              const innerArchMask = 1 - smoothstep(0.45, 0.78, absU);
              rearNeckWeight = Math.max(rearNeckWeight, backLoopMask * Math.max(0.75, innerArchMask) * 1.25);
            }
            const alphaMult = clamp(1 - rearNeckWeight * 0.9, 0, 1);
            const shadeMult = clamp(1 - rearNeckWeight * 0.26, 0.7, 1);

            const oOff = (dy * outW + dx) * 4;
            oData[oOff] = Math.round(clamp(r * shadeMult, 0, 255));
            oData[oOff + 1] = Math.round(clamp(g * shadeMult, 0, 255));
            oData[oOff + 2] = Math.round(clamp(b * shadeMult, 0, 255));
            oData[oOff + 3] = Math.round(clamp(a * alphaMult, 0, 255));
          }
        }
        dctx.putImageData(outImg, 0, 0);

        // Render soft natural skin-contact shadow beneath the draped necklace
        const finalCanvas = document.createElement('canvas');
        finalCanvas.width = outW;
        finalCanvas.height = outH;
        const fctx = finalCanvas.getContext('2d');
        if (!fctx) return null;

        fctx.save();
        fctx.globalAlpha = 0.42;
        fctx.shadowColor = 'rgba(24, 11, 3, 0.82)';
        fctx.shadowBlur = Math.max(3, Math.round(outW * 0.015));
        fctx.shadowOffsetX = 0;
        fctx.shadowOffsetY = Math.max(2, Math.round(outH * 0.012));
        fctx.drawImage(drapeCanvas, 0, 0);
        fctx.restore();

        fctx.drawImage(drapeCanvas, 0, 0);

        return {
          url: finalCanvas.toDataURL('image/png'),
          width: outW,
          height: outH,
          aspect: outW / Math.max(1, outH),
          innerOpeningRatio,
          collarYRatio: (padY + collarYRatio * trimH) / outH,
        };
      } catch (_err) {
        drapeCache.delete(imageUrl);
        return null;
      }
    })
    .catch(() => {
      drapeCache.delete(imageUrl);
      return null;
    });

  drapeCache.set(imageUrl, promise);
  return promise;
}
