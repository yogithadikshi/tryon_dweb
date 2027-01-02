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

  // For closed-loop chains, crop away only the rear top clasp arch so slim upper neck arms stay intact
  if (!hasRearWireExtender && hasTopCenterClasp) {
    const isTallSkinnyChain = width < height * 0.45;
    frontCropStartY = Math.floor(height * (isTallSkinnyChain ? 0.24 : 0.42));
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
 * Unwraps any closed or near-closed chain loop photo (circular, diagonal oval, pear-shaped,
 * or tall straight hanging chain) along its equal-arc-length contour and remaps the front
 * clasp-free portion onto a symmetrical neck-hugging "U" curve with slim, unstretched links.
 * Returns null for ornate front-facing collars/pendants or rear-wire necklaces.
 */
export function unwrapAndMapChainToU(
  data,
  w,
  h,
  minX,
  minY,
  trimW,
  trimH,
  hasRearWireExtender = false
) {
  if (!data || w < 24 || h < 24 || trimW < 18 || trimH < 18 || hasRearWireExtender) {
    return null;
  }

  const cx = minX + trimW * 0.5;
  const cy = minY + trimH * 0.5;
  const minDim = Math.min(trimW, trimH);
  const rxHalf = Math.max(8, trimW * 0.5);
  const ryHalf = Math.max(8, trimH * 0.5);

  // Verify central region is hollow (handles circular, wide oval, and tall skinny loops like GGC001)
  let checkedCenter = 0;
  let emptyCenter = 0;
  const holeRx = Math.max(4, trimW * 0.16);
  const holeRy = Math.max(4, trimH * 0.16);
  for (let y = Math.floor(cy - holeRy); y <= Math.ceil(cy + holeRy); y += 2) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - holeRx); x <= Math.ceil(cx + holeRx); x += 2) {
      if (x < 0 || x >= w) continue;
      if (Math.hypot((x - cx) / holeRx, (y - cy) / holeRy) <= 1) {
        checkedCenter++;
        if (data[(y * w + x) * 4 + 3] <= 28) emptyCenter++;
      }
    }
  }
  if (checkedCenter === 0 || emptyCenter / checkedCenter < 0.52) {
    return null;
  }

  // Trace loop radially in elliptical coordinates across 180 bins so tall vertical chains & ovals sample cleanly
  const angleBins = 180;
  const bins = new Array(angleBins).fill(null);
  let validBins = 0;
  let maxGapRun = 0;
  let maxGapBin = -1;
  let curRun = 0;
  let curStart = 0;
  const raySteps = Math.max(36, Math.round(Math.max(rxHalf, ryHalf) * 1.3));

  for (let b = 0; b < angleBins; b++) {
    const theta = (b / angleBins) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    let rIn = -1;
    let rOut = -1;
    for (let s = 1; s <= raySteps; s++) {
      const uR = 0.18 + (s / raySteps) * 1.05;
      const sx = Math.round(cx + cosT * rxHalf * uR);
      const sy = Math.round(cy + sinT * ryHalf * uR);
      if (sx < minX || sx >= minX + trimW || sy < minY || sy >= minY + trimH) continue;
      if (data[(sy * w + sx) * 4 + 3] > 28) {
        if (rIn === -1) rIn = s;
        rOut = s;
      }
    }
    if (rIn !== -1 && rOut >= rIn) {
      const midU = 0.18 + (((rIn + rOut) * 0.5) / raySteps) * 1.05;
      const px = cx + cosT * rxHalf * midU;
      const py = cy + sinT * ryHalf * midU;
      const xIn = cx + cosT * rxHalf * (0.18 + (rIn / raySteps) * 1.05);
      const yIn = cy + sinT * ryHalf * (0.18 + (rIn / raySteps) * 1.05);
      const xOut = cx + cosT * rxHalf * (0.18 + (rOut / raySteps) * 1.05);
      const yOut = cy + sinT * ryHalf * (0.18 + (rOut / raySteps) * 1.05);
      bins[b] = {
        theta,
        cosT,
        sinT,
        x: px,
        y: py,
        span: Math.hypot(xOut - xIn, yOut - yIn) + 1,
      };
      validBins++;
      curRun = 0;
    } else {
      if (curRun === 0) curStart = b;
      curRun++;
      if (curRun > maxGapRun) {
        maxGapRun = curRun;
        maxGapBin = (curStart + Math.floor(curRun * 0.5)) % angleBins;
      }
    }
  }

  // Must wrap at least 72% around the centroid (excludes wide open U necklaces with no top arch)
  if (validBins < angleBins * 0.72) {
    return null;
  }

  // Estimate perpendicular normal & measure true cross-sectional chain thickness
  const maxProbe = Math.max(24, Math.min(80, Math.round(minDim * 0.32)));
  const perpSpans = [];
  for (let b = 0; b < angleBins; b++) {
    const cur = bins[b];
    if (!cur) continue;
    let prev = null;
    let next = null;
    for (let step = 1; step <= 6; step++) {
      if (!prev && bins[(b - step + angleBins) % angleBins]) {
        prev = bins[(b - step + angleBins) % angleBins];
      }
      if (!next && bins[(b + step) % angleBins]) {
        next = bins[(b + step) % angleBins];
      }
    }
    const tx = next && prev ? next.x - prev.x : -cur.sinT;
    const ty = next && prev ? next.y - prev.y : cur.cosT;
    const tLen = Math.hypot(tx, ty) || 1;
    let nx = ty / tLen;
    let ny = -tx / tLen;
    if (nx * cur.cosT + ny * cur.sinT < 0) {
      nx = -nx;
      ny = -ny;
    }
    cur.nx = nx;
    cur.ny = ny;

    // Probe perpendicular thickness directly across foreground pixels at (cur.x, cur.y)
    let negD = 0;
    let posD = 0;
    let gap = 0;
    for (let d = 1; d <= maxProbe; d++) {
      const px = Math.round(cur.x + nx * d);
      const py = Math.round(cur.y + ny * d);
      if (px >= 0 && px < w && py >= 0 && py < h && data[(py * w + px) * 4 + 3] > 28) {
        posD = d;
        gap = 0;
      } else {
        gap++;
        if (gap >= 3) break;
      }
    }
    gap = 0;
    for (let d = 1; d <= maxProbe; d++) {
      const px = Math.round(cur.x - nx * d);
      const py = Math.round(cur.y - ny * d);
      if (px >= 0 && px < w && py >= 0 && py < h && data[(py * w + px) * 4 + 3] > 28) {
        negD = d;
        gap = 0;
      } else {
        gap++;
        if (gap >= 3) break;
      }
    }
    cur.perpThick = Math.max(2, posD + negD + 1);
    perpSpans.push(cur.perpThick);
  }

  const sortedPerp = [...perpSpans].sort((a, b) => a - b);
  const medianPerpThick = sortedPerp[Math.floor(sortedPerp.length * 0.5)] || 8;
  const p90PerpThick = sortedPerp[Math.floor(sortedPerp.length * 0.9)] || medianPerpThick;
  const medianSpan = medianPerpThick;
  // Exclude heavy focal pendant collars whose bottom pendant is vastly thicker than upper strap
  if (p90PerpThick > medianPerpThick * 3.4) {
    return null;
  }

  // Choose seam (hidden behind neck): open clasp gap, oversized box clasp, or topmost point
  let seamBin = 0;
  if (maxGapRun >= 3 && maxGapBin >= 0) {
    seamBin = maxGapBin;
  } else {
    let maxBoxSpan = -1;
    let maxBoxBin = -1;
    let topMostY = Infinity;
    let topMostBin = 0;
    for (let b = 0; b < angleBins; b++) {
      const cur = bins[b];
      if (!cur) continue;
      if (cur.span > maxBoxSpan) {
        maxBoxSpan = cur.span;
        maxBoxBin = b;
      }
      if (cur.y < topMostY) {
        topMostY = cur.y;
        topMostBin = b;
      }
    }
    seamBin = maxBoxSpan > medianSpan * 1.48 ? maxBoxBin : topMostBin;
  }

  // Collect continuous foreground points starting right after seamBin, ordered by arc length
  const ordered = [];
  for (let i = 1; i <= angleBins; i++) {
    const idx = (seamBin + i) % angleBins;
    if (bins[idx]) ordered.push(bins[idx]);
  }
  if (ordered.length < 36) return null;

  const arcLen = new Float32Array(ordered.length);
  for (let i = 1; i < ordered.length; i++) {
    arcLen[i] =
      arcLen[i - 1] +
      Math.hypot(ordered[i].x - ordered[i - 1].x, ordered[i].y - ordered[i - 1].y);
  }
  const totalArc = arcLen[ordered.length - 1] || 1;

  // Sample the front ~64% opposite the clasp (or full open arc minus tiny gap margin)
  const marginArc = maxGapRun >= 3 ? 0.04 : 0.17;
  const uStart = marginArc;
  const uEnd = 1 - marginArc;

  const sampleChainAt = (uNorm, vNorm) => {
    const targetS = clamp(uNorm, 0, 1) * totalArc;
    let lo = 0;
    let hi = ordered.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (arcLen[mid] <= targetS) lo = mid;
      else hi = mid;
    }
    const segLen = Math.max(1e-4, arcLen[hi] - arcLen[lo]);
    const frac = clamp((targetS - arcLen[lo]) / segLen, 0, 1);
    const p0 = ordered[lo];
    const p1 = ordered[hi];
    const px = p0.x + (p1.x - p0.x) * frac;
    const py = p0.y + (p1.y - p0.y) * frac;
    const nx = p0.nx + (p1.nx - p0.nx) * frac;
    const ny = p0.ny + (p1.ny - p0.ny) * frac;
    const nLen = Math.hypot(nx, ny) || 1;
    const offset = (vNorm - 0.5) * medianPerpThick * 1.18;
    return sampleBilinear(data, w, h, px + (nx / nLen) * offset, py + (ny / nLen) * offset);
  };

  // Detect & heal isolated dark-shadow/reflection spots along a repeating chain pattern (e.g. RGC001)
  const arcSpan = Math.max(1e-4, uEnd - uStart);
  const segBins = 72;
  const segLuma = new Float32Array(segBins);
  const validLumas = [];
  for (let i = 0; i < segBins; i++) {
    const u = uStart + ((i + 0.5) / segBins) * arcSpan;
    let sumL = 0;
    let cnt = 0;
    for (const vOff of [0.34, 0.42, 0.5, 0.58, 0.66]) {
      const [r, g, b, a] = sampleChainAt(u, vOff);
      if (a > 40) {
        sumL += 0.299 * r + 0.587 * g + 0.114 * b;
        cnt++;
      }
    }
    const avg = cnt > 0 ? sumL / cnt : 0;
    segLuma[i] = avg;
    if (cnt > 0) validLumas.push(avg);
  }
  const sortedSegLuma = [...validLumas].sort((a, b) => a - b);
  const medianSegLuma = sortedSegLuma[Math.floor(sortedSegLuma.length * 0.5)] || 0;
  const darkPatches = [];
  if (medianSegLuma > 35) {
    const darkThresh = medianSegLuma * 0.72;
    let runStart = -1;
    for (let i = 0; i <= segBins; i++) {
      const isDark = i < segBins && segLuma[i] > 0 && segLuma[i] < darkThresh;
      if (isDark && runStart === -1) {
        runStart = i;
      } else if (!isDark && runStart !== -1) {
        const runLen = i - runStart;
        if (runLen >= 1 && runLen <= 16) {
          const u0 = uStart + (Math.max(0, runStart - 1) / segBins) * arcSpan;
          const u1 = uStart + (Math.min(segBins, i + 1) / segBins) * arcSpan;
          const uMid = (u0 + u1) * 0.5;
          let bestSrcCenter = -1;
          let bestScore = Infinity;
          // Evaluate matching nearby periodic repeats completely outside the dark anomaly
          const minDonorSep = Math.max(0.08, u1 - u0 + 0.05);
          for (let j = 2; j < segBins - 2; j++) {
            const uCand = uStart + ((j + 0.5) / segBins) * arcSpan;
            if (Math.abs(uCand - uMid) < minDonorSep) continue;
            if (segLuma[j] < medianSegLuma * 0.88) continue;
            const halfW = (u1 - u0) * 0.5;
            const lCand = sampleChainAt(uCand - halfW - 0.018, 0.5);
            const rCand = sampleChainAt(uCand + halfW + 0.018, 0.5);
            const lRef = sampleChainAt(u0 - 0.018, 0.5);
            const rRef = sampleChainAt(u1 + 0.018, 0.5);
            const diff =
              Math.hypot(lCand[0] - lRef[0], lCand[1] - lRef[1], lCand[2] - lRef[2]) +
              Math.hypot(rCand[0] - rRef[0], rCand[1] - rRef[1], rCand[2] - rRef[2]) +
              Math.abs(uCand - uMid) * 80;
            if (diff < bestScore) {
              bestScore = diff;
              bestSrcCenter = uCand;
            }
          }
          if (bestSrcCenter !== -1) {
            darkPatches.push({ u0, u1, uMid, srcCenter: bestSrcCenter });
          }
        }
        runStart = -1;
      }
    }
  }

  // Also keep single brightest overall segment index as ultimate clean donor fallback
  let globalBrightU = (uStart + uEnd) * 0.5;
  let globalBestLuma = -1;
  for (let i = 2; i < segBins - 2; i++) {
    if (segLuma[i] > globalBestLuma) {
      globalBestLuma = segLuma[i];
      globalBrightU = uStart + ((i + 0.5) / segBins) * arcSpan;
    }
  }

  const sampleCleanChainAt = (uNorm, vNorm) => {
    const base = sampleChainAt(uNorm, vNorm);
    const baseLuma = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2];
    const inDarkPatch = darkPatches.find(
      (p) => uNorm >= p.u0 - 0.026 && uNorm <= p.u1 + 0.026
    );
    if (!inDarkPatch && !(medianSegLuma > 35 && base[3] > 60 && baseLuma < medianSegLuma * 0.42)) {
      return base;
    }
    const p = inDarkPatch;
    if (baseLuma < medianSegLuma * 0.78 || (p && uNorm >= p.u0 && uNorm <= p.u1)) {
      const donorU = p ? clamp(p.srcCenter + (uNorm - p.uMid), uStart, uEnd) : globalBrightU;
      const sampleDonorClean = (uPos) => {
        for (const vTry of [vNorm, 0.5 + (vNorm - 0.5) * 0.55, 0.5]) {
          const d = sampleChainAt(uPos, vTry);
          const dl = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
          if (d[3] > 20 && dl >= medianSegLuma * 0.65) return d;
        }
        return null;
      };
      const donor =
        sampleDonorClean(donorU) ||
        sampleDonorClean(p ? p.srcCenter : globalBrightU) ||
        sampleDonorClean(globalBrightU);
      if (donor) {
        return [donor[0], donor[1], donor[2], Math.max(base[3], donor[3])];
      }
    }
    return base;
  };

  // Canonical symmetrical neck-hugging "U" canvas reaching both left & right neck curves cleanly
  const outW = 380;
  const outH = 285;
  const targetHalfThick = clamp((medianPerpThick / Math.max(60, minDim)) * 124, 5.5, 9.6);

  const splineN = 440;
  const spline = new Array(splineN);
  for (let i = 0; i < splineN; i++) {
    const t = i / (splineN - 1);
    spline[i] = {
      t,
      x: outW * (0.5 + 0.44 * Math.sin((t - 0.5) * Math.PI * 0.96)),
      y: outH * (0.04 + 0.86 * Math.pow(Math.sin(t * Math.PI), 0.54)),
    };
  }
  for (let i = 0; i < splineN; i++) {
    const prev = spline[Math.max(0, i - 1)];
    const next = spline[Math.min(splineN - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    spline[i].nx = -ty / len;
    spline[i].ny = tx / len;
  }

  // Ensure left neck side (x < outW/2) maps smoothly through chest bottom to right neck side
  const pLeft = ordered[Math.floor(ordered.length * uStart)];
  const pRight = ordered[Math.floor(ordered.length * uEnd)];
  const reverseOrder = pLeft && pRight && pLeft.x > pRight.x;

  const drapeCanvas = document.createElement('canvas');
  drapeCanvas.width = outW;
  drapeCanvas.height = outH;
  const dctx = drapeCanvas.getContext('2d');
  if (!dctx) return null;

  const outImg = dctx.createImageData(outW, outH);
  const oData = outImg.data;
  const maxReachSq = Math.pow(targetHalfThick * 1.35, 2);

  for (let dy = 0; dy < outH; dy++) {
    for (let dx = 0; dx < outW; dx++) {
      let bestI = -1;
      let bestDistSq = maxReachSq;
      for (let i = 0; i < splineN; i += 4) {
        const ddx = dx - spline[i].x;
        const ddy = dy - spline[i].y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < bestDistSq * 1.9) {
          const iStart = Math.max(0, i - 4);
          const iEnd = Math.min(splineN - 1, i + 4);
          for (let j = iStart; j <= iEnd; j++) {
            const jdx = dx - spline[j].x;
            const jdy = dy - spline[j].y;
            const jd2 = jdx * jdx + jdy * jdy;
            if (jd2 < bestDistSq) {
              bestDistSq = jd2;
              bestI = j;
            }
          }
        }
      }
      if (bestI === -1) continue;

      const pt = spline[bestI];
      const signedDist = (dx - pt.x) * pt.nx + (dy - pt.y) * pt.ny;
      if (Math.abs(signedDist) > targetHalfThick * 1.15) continue;

      const vNorm = 0.5 + signedDist / (targetHalfThick * 2.1);
      const tSrc = reverseOrder ? 1 - pt.t : pt.t;
      const uNorm = uStart + tSrc * (uEnd - uStart);
      const [r, g, b, a] = sampleCleanChainAt(uNorm, vNorm);
      if (a < 2) continue;

      // Keep both top ends solid and visible without fading/vanishing
      const alphaMult = 1;
      const shadeMult = 1;

      const off = (dy * outW + dx) * 4;
      oData[off] = Math.round(clamp(r * shadeMult, 0, 255));
      oData[off + 1] = Math.round(clamp(g * shadeMult, 0, 255));
      oData[off + 2] = Math.round(clamp(b * shadeMult, 0, 255));
      oData[off + 3] = Math.round(clamp(a * alphaMult, 0, 255));
    }
  }
  dctx.putImageData(outImg, 0, 0);

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = outW;
  finalCanvas.height = outH;
  const fctx = finalCanvas.getContext('2d');
  if (!fctx) return null;

  fctx.save();
  fctx.globalAlpha = 0.24;
  fctx.shadowColor = 'rgba(18, 10, 4, 0.58)';
  fctx.shadowBlur = 3;
  fctx.shadowOffsetX = 0;
  fctx.shadowOffsetY = 2;
  fctx.drawImage(drapeCanvas, 0, 0);
  fctx.restore();
  fctx.drawImage(drapeCanvas, 0, 0);

  return {
    canvas: finalCanvas,
    width: outW,
    height: outH,
    aspect: outW / outH,
    innerOpeningRatio: 0.86,
    collarYRatio: 0.24,
    isClosedChain: true,
  };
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
/**
 * Detects tilt and open-collar geometry (left/right strap tips & focal bottom pendant)
 * for ANY open necklace shape (U/V, tilted studio flat-lays like GNE002/RNE001, crescent)
 * using 180-bin polar angular scanning around the interior loop center.
 * Returns `{ rotRad, isOpenCollar }` where `rotRad` aligns the main centerpiece straight
 * vertical down (0 deg) and levels the collar opening upward (-90 deg).
 */
export function detectOpenCollarRotation(data, w, h, minX, maxX, minY, maxY, fgCx, fgCy) {
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw < 16 || bh < 16) return { rotRad: 0, isOpenCollar: false };

  const loopCx = (minX + maxX) * 0.5 * 0.65 + fgCx * 0.35;
  const loopCy = (minY + maxY) * 0.5 * 0.65 + fgCy * 0.35;
  const minR = Math.min(bw, bh) * 0.14;

  const angleBins = 180;
  const binCount = new Int32Array(angleBins);
  const binSumX = new Float64Array(angleBins);
  const binSumY = new Float64Array(angleBins);
  const binMinR = new Float32Array(angleBins).fill(1e6);
  const binMaxR = new Float32Array(angleBins);
  let globalMaxR = 0;

  for (let y = minY; y <= maxY; y += 2) {
    const rowOff = y * w * 4;
    const dy = y - loopCy;
    for (let x = minX; x <= maxX; x += 2) {
      if (data[rowOff + x * 4 + 3] <= 22) continue;
      const dx = x - loopCx;
      const r = Math.hypot(dx, dy);
      if (r < minR) continue;
      const ang = Math.atan2(dy, dx);
      let b = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * angleBins);
      if (b < 0) b = 0;
      if (b >= angleBins) b = angleBins - 1;
      binCount[b]++;
      binSumX[b] += x;
      binSumY[b] += y;
      if (r < binMinR[b]) binMinR[b] = r;
      if (r > binMaxR[b]) binMaxR[b] = r;
      if (r > globalMaxR) globalMaxR = r;
    }
  }

  // Smooth tiny 1-bin specks so loose glint pixels don't split the real open collar gap
  const occupied = new Uint8Array(angleBins);
  for (let b = 0; b < angleBins; b++) {
    occupied[b] = binCount[b] > 0 ? 1 : 0;
  }
  for (let b = 0; b < angleBins; b++) {
    const prev = occupied[(b - 1 + angleBins) % angleBins];
    const next = occupied[(b + 1) % angleBins];
    if (occupied[b] && binCount[b] <= 1 && !prev && !next) {
      occupied[b] = 0;
    }
  }

  // Find longest contiguous angular empty sector (collar neck opening)
  let bestGapStart = -1;
  let bestGapLen = 0;
  for (let b = 0; b < angleBins; b++) {
    if (!occupied[b] && occupied[(b - 1 + angleBins) % angleBins]) {
      let run = 0;
      while (run < angleBins && !occupied[(b + run) % angleBins]) {
        run++;
      }
      if (run > bestGapLen) {
        bestGapLen = run;
        bestGapStart = b;
      }
    }
  }

  if (bestGapStart === -1 || bestGapLen < 16) {
    return { rotRad: 0, isOpenCollar: false };
  }

  const gapEnd = (bestGapStart + bestGapLen - 1) % angleBins;
  const gapMidBin = (bestGapStart + (bestGapLen - 1) * 0.5) % angleBins;
  const wrapDeg = (d) => (((d + 180) % 360) + 360) % 360 - 180;
  const gapMidDeg = ((gapMidBin + 0.5) / angleBins) * 360 - 180;
  // Open collar should point within ±82 deg of straight UP (-90 deg)
  const gapTiltDeg = wrapDeg(-90 - gapMidDeg);
  if (Math.abs(gapTiltDeg) > 82) {
    return { rotRad: 0, isOpenCollar: false };
  }

  // Collect collar tips adjacent to both edges of the open gap
  const sampleTip = (startBin, step) => {
    let sx = 0;
    let sy = 0;
    let wSum = 0;
    let found = 0;
    for (let k = 1; k <= 12 && found < 5; k++) {
      const idx = (startBin + step * k + angleBins * 2) % angleBins;
      if (binCount[idx] > 0) {
        sx += binSumX[idx];
        sy += binSumY[idx];
        wSum += binCount[idx];
        found++;
      }
    }
    return wSum > 0 ? { x: sx / wSum, y: sy / wSum } : null;
  };

  const tipA = sampleTip(bestGapStart, -1);
  const tipB = sampleTip(gapEnd, 1);
  if (!tipA || !tipB) {
    return { rotRad: 0, isOpenCollar: true };
  }

  // Determine left vs right collar tip relative to nominal up axis
  const upRad = (gapMidDeg * Math.PI) / 180;
  const ux = Math.cos(upRad);
  const uy = Math.sin(upRad);
  const rx = -uy;
  const ry = ux;
  const projA = (tipA.x - loopCx) * rx + (tipA.y - loopCy) * ry;
  const projB = (tipB.x - loopCx) * rx + (tipB.y - loopCy) * ry;
  const leftTip = projA <= projB ? tipA : tipB;
  const rightTip = projA <= projB ? tipB : tipA;

  const tipRotRad = -Math.atan2(rightTip.y - leftTip.y, rightTip.x - leftTip.x);
  const tipRotDeg = (tipRotRad * 180) / Math.PI;

  // Locate main focal jewel / bottom pendant opposite the open gap
  const oppCenterBin = Math.round(gapMidBin + angleBins * 0.5) % angleBins;
  const spanList = [];
  for (let b = 0; b < angleBins; b++) {
    if (binCount[b] > 0 && binMaxR[b] > binMinR[b]) {
      spanList.push(binMaxR[b] - binMinR[b]);
    }
  }
  spanList.sort((a, b) => a - b);
  const medianSpan = spanList[Math.floor(spanList.length * 0.5)] || 8;

  let bestPendScore = -1;
  let bestPendBin = oppCenterBin;
  const halfOppWindow = 36;
  for (let off = -halfOppWindow; off <= halfOppWindow; off++) {
    const b = (oppCenterBin + off + angleBins) % angleBins;
    if (binCount[b] <= 0) continue;
    const span = Math.max(1, binMaxR[b] - binMinR[b]);
    const centerBias = 1 - Math.abs(off) / (halfOppWindow * 2.4);
    const score =
      binCount[b] *
      (0.35 + 0.65 * (binMaxR[b] / Math.max(1, globalMaxR))) *
      (0.45 + 0.55 * (span / Math.max(1, medianSpan))) *
      centerBias;
    if (score > bestPendScore) {
      bestPendScore = score;
      bestPendBin = b;
    }
  }

  let pendWeightSum = 0;
  let pendCenterDegSin = 0;
  let pendCenterDegCos = 0;
  let pendX = 0;
  let pendY = 0;
  for (let off = -4; off <= 4; off++) {
    const b = (bestPendBin + off + angleBins) % angleBins;
    if (binCount[b] <= 0) continue;
    const wgt = binCount[b];
    const deg = ((b + 0.5) / angleBins) * 360 - 180;
    const rad = (deg * Math.PI) / 180;
    pendCenterDegSin += Math.sin(rad) * wgt;
    pendCenterDegCos += Math.cos(rad) * wgt;
    pendX += binSumX[b];
    pendY += binSumY[b];
    pendWeightSum += wgt;
  }

  let rotDeg = 0;
  if (pendWeightSum > 0) {
    const pendDirDeg = (Math.atan2(pendCenterDegSin, pendCenterDegCos) * 180) / Math.PI;
    // Rotation needed so pendant direction points straight vertically down (+90 deg)
    const oppPendTiltDeg = wrapDeg(90 - pendDirDeg);
    const hasHeavyPendantOffset =
      Math.abs(oppPendTiltDeg) >= 6 &&
      Math.abs(gapTiltDeg) >= 6 &&
      Math.sign(oppPendTiltDeg) === Math.sign(gapTiltDeg);

    if (hasHeavyPendantOffset) {
      // Keep the main focal pendant straight down while leveling both sides smoothly
      const clampedPend = Math.max(tipRotDeg - 10, Math.min(tipRotDeg + 10, oppPendTiltDeg));
      rotDeg = tipRotDeg * 0.45 + clampedPend * 0.55;
    } else if (
      Math.abs(tipRotDeg) >= 6 &&
      Math.abs(gapTiltDeg) >= 6 &&
      Math.sign(tipRotDeg) === Math.sign(gapTiltDeg) &&
      Math.abs(oppPendTiltDeg) >= 4
    ) {
      rotDeg = tipRotDeg * 0.55 + gapTiltDeg * 0.45;
    }
  } else if (
    Math.abs(tipRotDeg) >= 6 &&
    Math.abs(gapTiltDeg) >= 6 &&
    Math.sign(tipRotDeg) === Math.sign(gapTiltDeg)
  ) {
    rotDeg = (tipRotDeg + gapTiltDeg) * 0.5;
  }

  if (Math.abs(rotDeg) < 4.5 || Math.abs(rotDeg) > 68) {
    rotDeg = 0;
  }

  return {
    rotRad: (rotDeg * Math.PI) / 180,
    isOpenCollar: true,
    pendantX: pendWeightSum > 0 ? pendX / pendWeightSum : fgCx,
    pendantY: pendWeightSum > 0 ? pendY / pendWeightSum : fgCy,
  };
}

export function drapeNecklaceImage(imageUrl, { isChain = false } = {}) {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const cacheKey = `drape-v10|${imageUrl}|${isChain ? 'chain' : 'neck'}`;
  if (drapeCache.has(cacheKey)) {
    return drapeCache.get(cacheKey);
  }

  const promise = loadCorsImage(imageUrl)
    .then((img) => {
      if (!img) {
        drapeCache.delete(imageUrl);
        return null;
      }

      try {
        // Large enough to stay sharp when a necklace fills the stage on a high-density screen
        const maxDim = 960;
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

          const openCollar = detectOpenCollarRotation(
            sData,
            curW,
            curH,
            tmpMinX,
            tmpMaxX,
            tmpMinY,
            tmpMaxY,
            cx,
            cy
          );

          let rotRad = 0;
          if (openCollar.isOpenCollar && openCollar.rotRad !== 0) {
            rotRad = openCollar.rotRad;
          } else if (
            !openCollar.isOpenCollar &&
            elongRatio >= 1.38 &&
            bboxAspect <= 1.18 &&
            Math.abs(tiltDeg) >= 14 &&
            Math.abs(tiltDeg) <= 56
          ) {
            rotRad = -thetaRad;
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

        // Only unwrap & remap closed loops into a uniform U-drape for chains (e.g. Gents Chains);
        // ornate necklaces keep their original crescent/pendant proportions.
        const remappedU = isChain
          ? unwrapAndMapChainToU(
              sData,
              curW,
              curH,
              minX,
              minY,
              trimW,
              trimH,
              hasRearWireExtender
            )
          : null;
        if (remappedU?.canvas) {
          return {
            url: remappedU.canvas.toDataURL('image/png'),
            width: remappedU.width,
            height: remappedU.height,
            aspect: remappedU.aspect,
            innerOpeningRatio: remappedU.innerOpeningRatio,
            collarYRatio: remappedU.collarYRatio,
            isClosedChain: true,
          };
        }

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

        // Detect bottom focal centerpiece centerX & left vs right top arm heights so:
        // 1) Main pendant stays dead-center horizontally even if one upper strap was longer
        // 2) Both upper left/right arms level symmetrically to hug left & right neck curves equally
        const isNarrowClosedChain = hasTopCenterClasp && !hasRearWireExtender && cropW < effH * 0.92;
        let pendantCxLocal = cropW * 0.5;
        let leftTopV = 0;
        let rightTopV = 0;
        if (!hasTopCenterClasp && !isNarrowClosedChain && cropW >= 24 && effH >= 24) {
          let botSumX = 0;
          let botWeight = 0;
          const botStartY = effMinY + Math.floor(effH * 0.62);
          for (let y = botStartY; y <= maxY; y += 2) {
            const rowOff = y * curW * 4;
            const rowWt = 0.5 + ((y - botStartY) / Math.max(1, effH * 0.38));
            for (let x = cropMinX; x < cropMinX + cropW; x += 2) {
              if (sData[rowOff + x * 4 + 3] > 22) {
                botSumX += (x - cropMinX) * rowWt;
                botWeight += rowWt;
              }
            }
          }
          if (botWeight > 10) {
            const rawBotCx = botSumX / botWeight;
            const blendedCx = rawBotCx * 0.72 + cropW * 0.5 * 0.28;
            pendantCxLocal = clamp(blendedCx, cropW * 0.34, cropW * 0.66);
          }

          let lTop = effH;
          let rTop = effH;
          const leftLimitX = cropMinX + pendantCxLocal - cropW * 0.1;
          const rightLimitX = cropMinX + pendantCxLocal + cropW * 0.1;
          for (let ty = 0; ty < Math.floor(effH * 0.62); ty++) {
            const y = effMinY + ty;
            const rowOff = y * curW * 4;
            if (lTop === effH) {
              let lCnt = 0;
              for (let x = Math.floor(cropMinX); x < leftLimitX; x++) {
                if (sData[rowOff + x * 4 + 3] > 28) lCnt++;
              }
              if (lCnt >= 6) lTop = ty;
            }
            if (rTop === effH) {
              let rCnt = 0;
              for (let x = Math.ceil(rightLimitX); x < cropMinX + cropW; x++) {
                if (sData[rowOff + x * 4 + 3] > 28) rCnt++;
              }
              if (rCnt >= 6) rTop = ty;
            }
            if (lTop < effH && rTop < effH) break;
          }
          if (lTop < effH && rTop < effH && Math.abs(lTop - rTop) > Math.max(2, effH * 0.012)) {
            leftTopV = clamp(lTop / effH, 0, 0.32);
            rightTopV = clamp(rTop / effH, 0, 0.32);
          }
        }

        // Measure inner gap at the leveled top arms vs wider collar mid-band so pinched/horseshoe
        // studio flat-lays open cleanly around BOTH left and right neck curves.
        const armBaseStart = Math.max(leftTopV, rightTopV);
        const topGapStartTy =
          frontCropStartY + Math.min(effH - 1, Math.floor((armBaseStart + 0.04) * effH));
        const topGapEndTy =
          frontCropStartY + Math.min(effH - 1, Math.floor((armBaseStart + 0.2) * effH));
        let topTipGap = 0;
        let topTipCount = 0;
        for (let ty = topGapStartTy; ty <= topGapEndTy; ty++) {
          const g = rowData[ty]?.gapWidth || 0;
          if (g >= Math.max(4, cropW * 0.08)) {
            topTipGap += g;
            topTipCount++;
          }
        }
        let upperWideGap = 0;
        const wideStart =
          frontCropStartY + Math.min(effH - 1, Math.floor((armBaseStart + 0.18) * effH));
        const wideEnd =
          frontCropStartY + Math.min(effH - 1, Math.floor((armBaseStart + 0.5) * effH));
        for (let ty = wideStart; ty <= wideEnd; ty++) {
          const g = rowData[ty]?.gapWidth || 0;
          if (g > upperWideGap) upperWideGap = g;
        }
        const avgTopTipGap = topTipCount > 0 ? topTipGap / topTipCount : upperWideGap;
        const topInnerRatio = avgTopTipGap / Math.max(1, cropW);
        const pinchRatio =
          upperWideGap > 0 && avgTopTipGap < upperWideGap * 0.96
            ? (upperWideGap / Math.max(cropW * 0.15, avgTopTipGap) - 1) * 0.95
            : 0;
        const narrowNeckRatio =
          !hasTopCenterClasp && topInnerRatio > 0 && topInnerRatio < 0.78
            ? (0.86 / Math.max(0.32, topInnerRatio) - 1) * 0.66
            : 0;
        const unpinchSpread =
          !hasTopCenterClasp && (pinchRatio > 0 || narrowNeckRatio > 0)
            ? clamp(Math.max(pinchRatio, narrowNeckRatio), 0.14, 0.58)
            : 0;

        // Open up tall narrow closed chains (e.g. Gents Chains) horizontally into a proportional
        // neck-hugging V/U-drape without stretching link thickness.
        const maxFlarePx = isNarrowClosedChain
          ? Math.round(clamp(effH * 0.34 - cropW * 0.08, cropW * 0.55, cropW * 0.95))
          : 0;
        const vShrink = isNarrowClosedChain ? 0.76 : 1.0;
        const extraSpread = isNarrowClosedChain ? 0 : unpinchSpread;
        const symHalfCropW = Math.max(cropW * 0.5, pendantCxLocal, cropW - pendantCxLocal);
        const symSpanW = symHalfCropW * 2;
        const padX = isNarrowClosedChain
          ? Math.max(12, maxFlarePx + Math.round(cropW * 0.14))
          : Math.max(8, Math.round(symSpanW * (0.09 + extraSpread * 0.65)));
        const padY = Math.max(8, Math.round(effH * vShrink * 0.06));
        const outW = Math.round(symSpanW) + padX * 2;
        const outH = Math.max(24, Math.round(effH * vShrink) + padY * 2);
        const effOutH = Math.max(1, outH - padY * 2);

        const drapeCanvas = document.createElement('canvas');
        drapeCanvas.width = outW;
        drapeCanvas.height = outH;
        const dctx = drapeCanvas.getContext('2d');
        if (!dctx) return null;

        const outImg = dctx.createImageData(outW, outH);
        const oData = outImg.data;
        const halfCropW = cropW * 0.5;
        const trimCx = cropMinX + (hasTopCenterClasp ? halfCropW : pendantCxLocal);
        const outCx = outW * 0.5;
        const wasCroppedTop = hasTopCenterClasp || hasRearWireExtender;
        const hasArmHeightDiff = leftTopV > 0 || rightTopV > 0;
        const armJoinV = 0.54;

        for (let dy = 0; dy < outH; dy++) {
          const v = (dy - padY) / Math.max(1, effOutH - 1);
          if (v < -0.04 || v > 1.04) continue;

          // Flare upper collar arms outward smoothly over upper ~78% toward left/right neck curves;
          // keep central pendant crisp and undistorted.
          const upperBlend = Math.pow(clamp(1 - v / (isNarrowClosedChain ? 0.84 : 0.78), 0, 1), 1.05);
          const flarePx = isNarrowClosedChain ? upperBlend * maxFlarePx : 0;
          const sideSpread = isNarrowClosedChain
            ? 1
            : 1 + upperBlend * ((wasCroppedTop ? 0.24 : 0.16) + extraSpread);

          for (let dx = 0; dx < outW; dx++) {
            const outOffset = dx - outCx;
            let sx;
            let absU;
            let uNormSide = 0;

            if (isNarrowClosedChain) {
              if (Math.abs(outOffset) <= flarePx + 1) continue;
              const srcOffset =
                outOffset > 0 ? outOffset - flarePx : outOffset + flarePx;
              if (Math.abs(srcOffset) > halfCropW + 2) continue;
              sx = trimCx + srcOffset;
              absU = Math.min(1.2, Math.abs(outOffset) / Math.max(1, halfCropW + maxFlarePx));
            } else {
              const uOut = outOffset / Math.max(1, symHalfCropW);
              uNormSide = uOut;
              absU = Math.abs(uOut);
              if (absU > 1.25 + extraSpread * 0.65) continue;
              const cylPull = 1 + 0.04 * smoothstep(0.55, 1.05, absU);
              const srcU = (uOut / sideSpread) * cylPull;
              sx = trimCx + srcU * symHalfCropW;
              if (sx < cropMinX - 1 || sx > cropMinX + cropW) continue;
            }

            // Equalize asymmetric upper-arm tip heights smoothly in upper 54% while keeping bottom centerpiece rigid
            let leveledV = v;
            if (hasArmHeightDiff && v >= -0.02 && v < armJoinV) {
              const leftFrac = smoothstep(0.25, -0.25, uNormSide);
              const armTopV = leftTopV * leftFrac + rightTopV * (1 - leftFrac);
              leveledV = armTopV + (v / armJoinV) * (armJoinV - armTopV);
            }

            const drapeLift = (1 - Math.cos(clamp(absU, 0, 1) * 0.85)) * 0.042;
            const srcV = leveledV + drapeLift * (1 - clamp(leveledV, 0, 1) * 0.45);
            if (srcV < 0 || srcV > 1) continue;

            const sy = effMinY + srcV * (effH - 1);
            const [r, g, b, a] = sampleBilinear(sData, curW, curH, sx, sy);
            if (a < 2) continue;

            // Smoothly feather and shade cropped top chain arms across full arm width so they tuck softly behind neck
            const tipFadeSpan = wasCroppedTop ? 0.14 : 0.04;
            const tipRamp = 1 - smoothstep(0.0, tipFadeSpan, v);
            const radialWeight = isNarrowClosedChain ? 1.0 : smoothstep(0.25, 0.85, absU);
            const tipFeather = tipRamp * radialWeight;
            const alphaMult = clamp(1 - tipFeather * (wasCroppedTop ? 0.94 : 0.18), 0, 1);
            const shadeMult = clamp(1 - tipFeather * 0.26, 0.74, 1);

            const oOff = (dy * outW + dx) * 4;
            oData[oOff] = Math.round(clamp(r * shadeMult, 0, 255));
            oData[oOff + 1] = Math.round(clamp(g * shadeMult, 0, 255));
            oData[oOff + 2] = Math.round(clamp(b * shadeMult, 0, 255));
            oData[oOff + 3] = Math.round(clamp(a * alphaMult, 0, 255));
          }
        }
        dctx.putImageData(outImg, 0, 0);

        // Trim bloated horizontal empty margin while preserving horizontal symmetry around outCx
        // so full canvas width covers left-to-right neck width instead of wasting side padding.
        let minDrawX = outW;
        let maxDrawX = -1;
        let minDrawY = outH;
        let maxDrawY = -1;
        for (let dy = 0; dy < outH; dy++) {
          const rowOff = dy * outW * 4;
          for (let dx = 0; dx < outW; dx++) {
            if (oData[rowOff + dx * 4 + 3] > 18) {
              if (dx < minDrawX) minDrawX = dx;
              if (dx > maxDrawX) maxDrawX = dx;
              if (dy < minDrawY) minDrawY = dy;
              if (dy > maxDrawY) maxDrawY = dy;
            }
          }
        }
        const shadowPad = Math.max(6, Math.round(outW * 0.02));
        const halfContentSpan =
          maxDrawX > minDrawX
            ? Math.max(Math.ceil(outCx - minDrawX), Math.ceil(maxDrawX - outCx))
            : Math.ceil(outW * 0.45);
        const finalW = isNarrowClosedChain
          ? outW
          : Math.max(40, halfContentSpan * 2 + shadowPad * 2);
        const cropShiftX = isNarrowClosedChain ? 0 : Math.round(outCx - halfContentSpan - shadowPad);
        const cropTopY = isNarrowClosedChain || minDrawY >= maxDrawY ? 0 : Math.max(0, minDrawY - shadowPad);
        const finalH = isNarrowClosedChain || minDrawY >= maxDrawY
          ? outH
          : Math.max(40, maxDrawY - cropTopY + shadowPad + 4);

        // Measure actual post-warp inner opening ratio across leveled top collar arms against finalW
        let measuredPostRatio = 0;
        if (!hasTopCenterClasp && !isNarrowClosedChain) {
          const gapSamples = [];
          const contentH = Math.max(1, maxDrawY - minDrawY + 1);
          const yStart = Math.max(0, minDrawY + Math.floor(contentH * 0.06));
          const yEnd = Math.min(outH - 1, minDrawY + Math.floor(contentH * 0.28));
          const midOut = Math.floor(outW * 0.5);
          for (let dy = yStart; dy <= yEnd; dy += 2) {
            const rowOff = dy * outW * 4;
            let lInner = -1;
            for (let dx = midOut; dx >= 0; dx--) {
              if (oData[rowOff + dx * 4 + 3] > 28) {
                lInner = dx;
                break;
              }
            }
            let rInner = -1;
            for (let dx = midOut; dx < outW; dx++) {
              if (oData[rowOff + dx * 4 + 3] > 28) {
                rInner = dx;
                break;
              }
            }
            if (lInner >= 0 && rInner > lInner + 8) {
              gapSamples.push((rInner - lInner) / finalW);
            }
          }
          if (gapSamples.length >= 3) {
            gapSamples.sort((a, b) => a - b);
            measuredPostRatio = gapSamples[Math.floor(gapSamples.length * 0.5)];
          }
        }

        // Render soft natural skin/fabric contact shadow beneath the draped chain/necklace
        const finalCanvas = document.createElement('canvas');
        finalCanvas.width = finalW;
        finalCanvas.height = finalH;
        const fctx = finalCanvas.getContext('2d');
        if (!fctx) return null;

        fctx.save();
        fctx.globalAlpha = 0.34;
        fctx.shadowColor = 'rgba(20, 10, 3, 0.78)';
        fctx.shadowBlur = Math.max(3, Math.round(finalW * 0.016));
        fctx.shadowOffsetX = 0;
        fctx.shadowOffsetY = Math.max(2, Math.round(finalH * 0.01));
        fctx.drawImage(drapeCanvas, -cropShiftX, -cropTopY);
        fctx.restore();

        fctx.drawImage(drapeCanvas, -cropShiftX, -cropTopY);

        return {
          url: finalCanvas.toDataURL('image/png'),
          width: finalW,
          height: finalH,
          aspect: finalW / Math.max(1, finalH),
          innerOpeningRatio: isNarrowClosedChain
            ? clamp((maxFlarePx * 2 + cropW * 0.45) / Math.max(1, outW), 0.56, 0.88)
            : clamp(
                measuredPostRatio > 0
                  ? measuredPostRatio
                  : Math.max(innerOpeningRatio, topInnerRatio) * (1 + extraSpread * 0.45),
                0.48,
                0.88
              ),
          collarYRatio: isNarrowClosedChain
            ? (padY + collarYRatio * effOutH) / finalH
            : clamp((padY + collarYRatio * effOutH - cropTopY) / finalH, 0.14, 0.5),
          isClosedChain: Boolean(hasTopCenterClasp && !hasRearWireExtender),
        };
      } catch (_err) {
        drapeCache.delete(cacheKey);
        return null;
      }
    })
    .catch(() => {
      drapeCache.delete(cacheKey);
      return null;
    });

  drapeCache.set(cacheKey, promise);
  return promise;
}
