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
 * Analyzes per-row foreground spans across a trimmed necklace or chain mask to:
 * 1) Measure the inner U-opening width ratio between left/right neck arms
 * 2) Detect whether top rows belong BEHIND the neck (closed-loop clasp arch OR
 *    thin wire + extender rings above a dense decorative front collar) and return
 *    `frontCropStartY` so only the wearable front portion sits on the chest/neck.
 */
export function analyzeNecklaceGeometry(
  rowData,
  width,
  height,
  topCenterPixels = 0,
  rowFgCounts = null
) {
  if (!rowData || !width || !height) {
    return {
      innerOpeningRatio: 0.62,
      collarYRatio: 0.24,
      hasTopCenterClasp: false,
      frontCropStartY: 0,
      hasRearWireExtender: false,
    };
  }

  let topCenterBridgeRows = 0;
  const topLoopEnd = Math.min(height - 1, Math.floor(height * 0.16));
  for (let y = 0; y <= topLoopEnd; y++) {
    const info = rowData[y];
    if (!info) continue;
    const lo = info.rMin ?? info.minX ?? 0;
    const hi = info.rMax ?? info.maxX ?? 0;
    // Require foreground pixels actually bridging across the center axis (never a single asymmetrical tip)
    if (lo <= width * 0.44 && hi >= width * 0.56 && info.gapWidth <= width * 0.28) {
      topCenterBridgeRows++;
    }
  }

  const midStart = Math.floor(height * 0.35);
  const midEnd = Math.floor(height * 0.78);
  let midMaxGap = 0;
  for (let y = midStart; y <= midEnd; y++) {
    const g = rowData[y]?.gapWidth || 0;
    if (g > midMaxGap) midMaxGap = g;
  }

  const topEnd = Math.floor(height * 0.24);
  let topMinGap = width;
  for (let y = 0; y <= topEnd; y++) {
    const info = rowData[y];
    if (!info) continue;
    const lo = info.rMin ?? info.minX ?? 0;
    const hi = info.rMax ?? info.maxX ?? 0;
    // Only consider rows where two distinct left/right strands exist (ignore single-tip rows with gapWidth = 0)
    if (hi > lo + 6 && info.gapWidth >= Math.max(4, width * 0.08) && info.gapWidth < topMinGap) {
      topMinGap = info.gapWidth;
    }
  }

  // Closed-loop chain photos bridge across top center (clasp/arch) with a wide open loop below
  const hasTopCenterClasp =
    (topCenterPixels >= Math.max(8, width * 0.05) || topCenterBridgeRows >= 3) &&
    midMaxGap >= width * 0.32;

  // Detect necklaces with thin rear chain / extender links above a denser decorative front crescent
  let frontCropStartY = 0;
  let hasRearWireExtender = false;
  if (rowFgCounts && rowFgCounts.length >= height && height >= 24) {
    const topFgSamples = [];
    const upperBound = Math.floor(height * 0.38);
    for (let y = 0; y < upperBound; y++) {
      if ((rowData[y]?.gapWidth || 0) >= Math.max(4, width * 0.08) || hasTopCenterClasp) {
        topFgSamples.push(rowFgCounts[y] || 0);
      }
    }
    topFgSamples.sort((a, b) => a - b);
    const topMedianFg = topFgSamples.length
      ? topFgSamples[Math.floor(topFgSamples.length * 0.5)] || 0
      : 0;

    let bottomMaxFg = 0;
    for (let y = Math.floor(height * 0.55); y < height; y++) {
      if ((rowFgCounts[y] || 0) > bottomMaxFg) bottomMaxFg = rowFgCounts[y] || 0;
    }

    if (
      topMedianFg > 0 &&
      topMedianFg <= Math.min(width * 0.095, bottomMaxFg * 0.25) &&
      topMinGap < Math.max(1, midMaxGap * 0.78)
    ) {
      const threshFg = Math.max(topMedianFg * 2.2, bottomMaxFg * 0.24);
      const scanFrom = Math.floor(height * 0.2);
      const scanTo = Math.floor(height * 0.85);
      for (let y = scanFrom; y <= scanTo - 2; y++) {
        const avg3 =
          ((rowFgCounts[y] || 0) +
            (rowFgCounts[y + 1] || 0) +
            (rowFgCounts[y + 2] || 0)) /
          3;
        const g = rowData[y]?.gapWidth || 0;
        if (avg3 >= threshFg && g >= midMaxGap * 0.55) {
          frontCropStartY = Math.max(0, y - Math.round(height * 0.06));
          hasRearWireExtender = frontCropStartY > height * 0.12;
          break;
        }
      }
    }
  }

  // For closed-loop chains (uniform link loops without a thin wire transition), crop away the rear arch
  if (!hasRearWireExtender && hasTopCenterClasp) {
    const isTallSkinnyChain = width < height * 0.45;
    frontCropStartY = Math.floor(height * (isTallSkinnyChain ? 0.54 : 0.42));
  }

  const croppedHeight = Math.max(1, height - frontCropStartY);
  const scanStart = frontCropStartY + Math.floor(croppedHeight * 0.08);
  const scanEnd = frontCropStartY + Math.floor(croppedHeight * 0.42);
  const gapRatios = [];
  const collarRows = [];

  for (let y = scanStart; y <= scanEnd; y++) {
    const info = rowData[y];
    if (!info || info.gapWidth <= 0) continue;
    const ratio = info.gapWidth / Math.max(1, width);
    if (ratio >= 0.16 && ratio <= 0.94) {
      gapRatios.push(ratio);
      collarRows.push((y - frontCropStartY) / croppedHeight);
    }
  }

  if (!gapRatios.length) {
    return {
      innerOpeningRatio: 0.56,
      collarYRatio: 0.24,
      hasTopCenterClasp,
      frontCropStartY,
      hasRearWireExtender,
    };
  }

  const sortedGaps = [...gapRatios].sort((a, b) => a - b);
  const midIdx = Math.floor(sortedGaps.length * 0.5);
  const medianGap = sortedGaps[midIdx];
  const avgCollarY =
    collarRows.reduce((sum, r) => sum + r, 0) / collarRows.length;

  return {
    innerOpeningRatio: clamp(medianGap, 0.42, 0.88),
    collarYRatio: clamp(avgCollarY, 0.14, 0.34),
    hasTopCenterClasp,
    frontCropStartY,
    hasRearWireExtender,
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

        let srcCanvas = document.createElement('canvas');
        srcCanvas.width = srcW;
        srcCanvas.height = srcH;
        const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
        if (!sctx) return null;
        sctx.drawImage(img, 0, 0, srcW, srcH);

        let srcDataObj = sctx.getImageData(0, 0, srcW, srcH);
        let sData = srcDataObj.data;
        stripUniformBackgroundIfOpaque(sData, srcW, srcH);

        let curW = srcW;
        let curH = srcH;

        // Straighten closed-loop chains photographed diagonally in studio flat-lays (e.g., 30-45 deg ovals)
        let fgCount = 0;
        let sumX = 0;
        let sumY = 0;
        let tmpMinX = curW;
        let tmpMaxX = -1;
        let tmpMinY = curH;
        let tmpMaxY = -1;
        for (let y = 0; y < curH; y++) {
          const rowOff = y * curW * 4;
          for (let x = 0; x < curW; x++) {
            if (sData[rowOff + x * 4 + 3] > 22) {
              fgCount++;
              sumX += x;
              sumY += y;
              if (x < tmpMinX) tmpMinX = x;
              if (x > tmpMaxX) tmpMaxX = x;
              if (y < tmpMinY) tmpMinY = y;
              if (y > tmpMaxY) tmpMaxY = y;
            }
          }
        }
        if (fgCount > 60 && tmpMaxX > tmpMinX && tmpMaxY > tmpMinY) {
          const cx = sumX / fgCount;
          const cy = sumY / fgCount;
          let cxx = 0;
          let cyy = 0;
          let cxy = 0;
          for (let y = tmpMinY; y <= tmpMaxY; y += 2) {
            const rowOff = y * curW * 4;
            const dy = y - cy;
            for (let x = tmpMinX; x <= tmpMaxX; x += 2) {
              if (sData[rowOff + x * 4 + 3] > 22) {
                const dx = x - cx;
                cxx += dx * dx;
                cyy += dy * dy;
                cxy += dx * dy;
              }
            }
          }
          const trace = cxx + cyy;
          const diff = cyy - cxx;
          const disc = Math.sqrt(diff * diff + 4 * cxy * cxy);
          const l1 = 0.5 * (trace + disc);
          const l2 = Math.max(1e-3, 0.5 * (trace - disc));
          const elongRatio = Math.sqrt(l1 / l2);
          // Angle of major axis relative to vertical axis (0 deg = upright vertical)
          const thetaRad = 0.5 * Math.atan2(-2 * cxy, cyy - cxx);
          const tiltDeg = (thetaRad * 180) / Math.PI;
          const bboxAspect = (tmpMaxX - tmpMinX + 1) / Math.max(1, tmpMaxY - tmpMinY + 1);

          let rotRad = 0;
          if (elongRatio >= 1.38 && bboxAspect <= 1.18 && Math.abs(tiltDeg) >= 14 && Math.abs(tiltDeg) <= 56) {
            rotRad = -thetaRad;
          } else {
            // Level open U/V necklaces photographed sideways so top ends match horizontally and pendant hangs center
            const bw = tmpMaxX - tmpMinX + 1;
            const bh = tmpMaxY - tmpMinY + 1;
            const midX = (tmpMinX + tmpMaxX) * 0.5;
            const leftPts = [];
            const rightPts = [];
            const botXs = [];
            const topBandLimit = tmpMinY + bh * 0.36;
            const botBandStart = tmpMaxY - bh * 0.1;
            for (let y = tmpMinY; y <= tmpMaxY; y += 2) {
              const rowOff = y * curW * 4;
              for (let x = tmpMinX; x <= tmpMaxX; x += 2) {
                if (sData[rowOff + x * 4 + 3] > 22) {
                  if (y <= topBandLimit) {
                    if (x < midX - bw * 0.08) leftPts.push([x, y]);
                    else if (x > midX + bw * 0.08) rightPts.push([x, y]);
                  }
                  if (y >= botBandStart) botXs.push(x);
                }
              }
            }
            if (leftPts.length >= 6 && rightPts.length >= 6 && botXs.length >= 4) {
              leftPts.sort((a, b) => a[1] - b[1]);
              rightPts.sort((a, b) => a[1] - b[1]);
              const lCount = Math.max(3, Math.floor(leftPts.length * 0.25));
              const rCount = Math.max(3, Math.floor(rightPts.length * 0.25));
              let ltx = 0;
              let lty = 0;
              for (let i = 0; i < lCount; i++) {
                ltx += leftPts[i][0];
                lty += leftPts[i][1];
              }
              ltx /= lCount;
              lty /= lCount;
              let rtx = 0;
              let rty = 0;
              for (let i = 0; i < rCount; i++) {
                rtx += rightPts[i][0];
                rty += rightPts[i][1];
              }
              rtx /= rCount;
              rty /= rCount;
              const botCenterX = botXs.reduce((s, v) => s + v, 0) / botXs.length;
              const botCenterY = tmpMaxY - bh * 0.04;
              const tipMidX = (ltx + rtx) * 0.5;
              const tipMidY = (lty + rty) * 0.5;
              const dxTips = rtx - ltx;
              const dyTips = rty - lty;
              const tipDeg = (Math.atan2(dyTips, dxTips) * 180) / Math.PI;
              const axisRad = Math.atan2(botCenterX - tipMidX, Math.max(10, botCenterY - tipMidY));
              const axisDeg = (axisRad * 180) / Math.PI;
              const pendantOffsetMatchesTilt =
                (dyTips > 0 && botCenterX < cx - bw * 0.04) ||
                (dyTips < 0 && botCenterX > cx + bw * 0.04);
              if (
                dxTips >= bw * 0.3 &&
                Math.abs(tipDeg) >= 8 &&
                Math.abs(tipDeg) <= 45 &&
                Math.abs(axisDeg) >= 6 &&
                Math.abs(axisDeg) <= 48 &&
                pendantOffsetMatchesTilt
              ) {
                // Rotate so the collar-midpoint-to-pendant axis hangs strictly vertical (0 deg centered)
                rotRad = axisRad;
              }
            }
          }

          if (rotRad !== 0) {
            const cos = Math.abs(Math.cos(rotRad));
            const sin = Math.abs(Math.sin(rotRad));
            const rotW = Math.ceil(curW * cos + curH * sin) + 8;
            const rotH = Math.ceil(curW * sin + curH * cos) + 8;
            const rotCanvas = document.createElement('canvas');
            rotCanvas.width = rotW;
            rotCanvas.height = rotH;
            const rctx = rotCanvas.getContext('2d', { willReadFrequently: true });
            if (rctx) {
              sctx.putImageData(srcDataObj, 0, 0);
              rctx.translate(rotW / 2, rotH / 2);
              rctx.rotate(rotRad);
              rctx.drawImage(srcCanvas, -curW / 2, -curH / 2);
              srcCanvas = rotCanvas;
              curW = rotW;
              curH = rotH;
              srcDataObj = rctx.getImageData(0, 0, curW, curH);
              sData = srcDataObj.data;
            }
          }
        }

        // Locate tight foreground bounds
        let minX = curW;
        let maxX = -1;
        let minY = curH;
        let maxY = -1;
        for (let y = 0; y < curH; y++) {
          const rowOff = y * curW * 4;
          for (let x = 0; x < curW; x++) {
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

        // Analyze left vs right neck strands for inner opening ratio, thin rear wires, and back clasps
        const rowData = new Array(trimH);
        const rowFgCounts = new Int32Array(trimH);
        let topCenterPixels = 0;
        const topClaspEndRow = Math.floor(trimH * 0.16);
        const claspX0 = Math.floor(trimW * 0.36);
        const claspX1 = Math.ceil(trimW * 0.64);

        for (let ty = 0; ty < trimH; ty++) {
          const y = minY + ty;
          const rowOff = y * curW * 4;
          let rMin = trimW;
          let rMax = -1;
          let rFg = 0;
          for (let tx = 0; tx < trimW; tx++) {
            if (sData[rowOff + (minX + tx) * 4 + 3] > 22) {
              rFg++;
              if (tx < rMin) rMin = tx;
              if (tx > rMax) rMax = tx;
              if (ty <= topClaspEndRow && tx >= claspX0 && tx <= claspX1) {
                topCenterPixels++;
              }
            }
          }
          rowFgCounts[ty] = rFg;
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
          rowData[ty] = { rMin, rMax, gapWidth };
        }

        const {
          innerOpeningRatio,
          collarYRatio,
          hasTopCenterClasp,
          frontCropStartY,
          hasRearWireExtender,
        } = analyzeNecklaceGeometry(rowData, trimW, trimH, topCenterPixels, rowFgCounts);

        // Trim away back-of-neck clasp arch or upper extender/rear wires so only the front U wears on chest/neck
        const effMinY = minY + frontCropStartY;
        const effH = Math.max(1, maxY - effMinY + 1);
        let effMinX = trimW;
        let effMaxX = -1;
        for (let ty = frontCropStartY; ty < trimH; ty++) {
          const info = rowData[ty];
          if (info && info.rMax >= info.rMin) {
            if (info.rMin < effMinX) effMinX = info.rMin;
            if (info.rMax > effMaxX) effMaxX = info.rMax;
          }
        }
        const cropMinX = effMaxX > effMinX ? minX + effMinX : minX;
        const cropW = effMaxX > effMinX ? effMaxX - effMinX + 1 : trimW;

        // Detect inward-curling upper tips (common in studio shots like SNE001/DNE001) so arms flare
        // onto the left and right neck curves instead of hooking inward across the throat.
        let topTipGap = 0;
        let topTipCount = 0;
        const tipBandEnd = Math.min(effH - 1, Math.floor(effH * 0.16));
        for (let ty = frontCropStartY; ty <= frontCropStartY + tipBandEnd; ty++) {
          const g = rowData[ty]?.gapWidth || 0;
          if (g >= Math.max(4, cropW * 0.08)) {
            topTipGap += g;
            topTipCount++;
          }
        }
        let upperWideGap = 0;
        const wideStart = frontCropStartY + Math.floor(effH * 0.18);
        const wideEnd = frontCropStartY + Math.floor(effH * 0.48);
        for (let ty = wideStart; ty <= wideEnd; ty++) {
          const g = rowData[ty]?.gapWidth || 0;
          if (g > upperWideGap) upperWideGap = g;
        }
        const avgTopTipGap = topTipCount > 0 ? topTipGap / topTipCount : upperWideGap;
        const unpinchSpread =
          !hasTopCenterClasp && upperWideGap > 0 && avgTopTipGap < upperWideGap * 0.96
            ? clamp((upperWideGap / Math.max(cropW * 0.15, avgTopTipGap) - 1) * 0.95, 0.1, 0.38)
            : 0;

        // Open up tall narrow closed chains (e.g. hanging Gents Chains) horizontally into a neck-hugging U-drape
        const isNarrowClosedChain = hasTopCenterClasp && !hasRearWireExtender && cropW < effH * 0.92;
        const extraSpread = isNarrowClosedChain
          ? clamp(((effH * 0.95 - cropW) / Math.max(1, cropW)) * 0.65, 0.16, 0.92)
          : unpinchSpread;
        const padX = Math.max(8, Math.round(cropW * (0.09 + extraSpread * 0.62)));
        const padY = Math.max(10, Math.round(effH * 0.1));
        const outW = cropW + padX * 2;
        const outH = effH + padY * 2;

        const drapeCanvas = document.createElement('canvas');
        drapeCanvas.width = outW;
        drapeCanvas.height = outH;
        const dctx = drapeCanvas.getContext('2d');
        if (!dctx) return null;

        const outImg = dctx.createImageData(outW, outH);
        const oData = outImg.data;
        const halfCropW = cropW * 0.5;
        const trimCx = cropMinX + halfCropW;
        const wasCroppedTop = hasTopCenterClasp || hasRearWireExtender;

        for (let dy = 0; dy < outH; dy++) {
          const v = (dy - padY) / Math.max(1, effH - 1);
          if (v < -0.04 || v > 1.04) continue;

          // Outward spread on upper pinched arms so flat-lay / closed-chain strands open cleanly around the neck
          const upperBlend = Math.pow(clamp(1 - v / 0.68, 0, 1), 1.15);
          const sideSpread = 1 + upperBlend * ((wasCroppedTop ? 0.2 : 0.16) + extraSpread);

          for (let dx = 0; dx < outW; dx++) {
            const uOut = (dx - (padX + halfCropW)) / Math.max(1, halfCropW);
            const absU = Math.abs(uOut);
            if (absU > 1.2 + extraSpread * 0.6) continue;

            // Cylindrical neck-wrap depth pull + collarbone drape slope
            const cylPull = 1 + 0.04 * smoothstep(0.55, 1.05, absU);
            const srcU = (uOut / sideSpread) * cylPull;
            if (Math.abs(srcU) > 1.02) continue;

            const drapeLift = (1 - Math.cos(clamp(absU, 0, 1) * 0.85)) * 0.048;
            const srcV = v + drapeLift * (1 - v * 0.4);
            if (srcV < 0 || srcV > 1) continue;

            const sx = trimCx + srcU * halfCropW;
            const sy = effMinY + srcV * (effH - 1);
            const [r, g, b, a] = sampleBilinear(sData, curW, curH, sx, sy);
            if (a < 2) continue;

            // Keep the worn front crescent AND both collar ends crisp, solid, and clearly visible
            const tipFadeSpan = wasCroppedTop ? 0.05 : 0.03;
            const tipFeather =
              (1 - smoothstep(0.0, tipFadeSpan, v)) * smoothstep(0.55, 0.95, absU);
            const alphaMult = clamp(1 - tipFeather * (wasCroppedTop ? 0.12 : 0.04), 0, 1);
            const shadeMult = clamp(1 - tipFeather * 0.1, 0.85, 1);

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

        const effectiveOpening = clamp(
          innerOpeningRatio * (1 + extraSpread * 0.35),
          0.42,
          0.88
        );

        return {
          url: finalCanvas.toDataURL('image/png'),
          width: outW,
          height: outH,
          aspect: outW / Math.max(1, outH),
          innerOpeningRatio: effectiveOpening,
          collarYRatio: (padY + collarYRatio * effH) / outH,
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
