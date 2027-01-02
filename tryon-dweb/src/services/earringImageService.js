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

function estimateBorderBackground(data, width, height) {
  const samples = [];
  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));

  for (let x = 0; x < width; x += stepX) {
    const topIdx = x * 4;
    const botIdx = ((height - 1) * width + x) * 4;
    samples.push([data[topIdx], data[topIdx + 1], data[topIdx + 2]]);
    samples.push([data[botIdx], data[botIdx + 1], data[botIdx + 2]]);
  }
  for (let y = 0; y < height; y += stepY) {
    const leftIdx = y * width * 4;
    const rightIdx = (y * width + (width - 1)) * 4;
    samples.push([data[leftIdx], data[leftIdx + 1], data[leftIdx + 2]]);
    samples.push([data[rightIdx], data[rightIdx + 1], data[rightIdx + 2]]);
  }

  const rs = samples.map((s) => s[0]).sort((a, b) => a - b);
  const gs = samples.map((s) => s[1]).sort((a, b) => a - b);
  const bs = samples.map((s) => s[2]).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const bgR = rs[mid] ?? data[0];
  const bgG = gs[mid] ?? data[1];
  const bgB = bs[mid] ?? data[2];

  const dists = samples
    .map(([r, g, b]) => Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB))
    .sort((a, b) => a - b);
  const spread85 = dists[Math.floor(dists.length * 0.85)] || 0;
  const threshold = Math.max(38, Math.min(88, Math.round(spread85 * 2.4)));

  return { bgR, bgG, bgB, threshold };
}

function getForegroundInfo(data, width, height) {
  let transparentCount = 0;
  let totalChecked = 0;
  for (let i = 3; i < data.length; i += 16) {
    totalChecked++;
    if (data[i] < 245) transparentCount++;
  }

  const hasAlphaBg = totalChecked > 0 && transparentCount >= Math.max(4, totalChecked * 0.02);
  if (hasAlphaBg) {
    return {
      hasAlphaBg: true,
      bg: null,
      isForeground: (buf, idx) => buf[idx + 3] > 20,
    };
  }

  const bg = estimateBorderBackground(data, width, height);
  return {
    hasAlphaBg: false,
    bg,
    isForeground: (buf, idx) => {
      const dr = Math.abs(buf[idx] - bg.bgR);
      const dg = Math.abs(buf[idx + 1] - bg.bgG);
      const db = Math.abs(buf[idx + 2] - bg.bgB);
      return dr + dg + db > bg.threshold;
    },
  };
}

function downsampleBoundary(points, limit = 140) {
  if (points.length <= limit) return points;
  const out = [];
  const step = points.length / limit;
  for (let i = 0; i < limit; i++) {
    out.push(points[Math.floor(i * step)]);
  }
  return out;
}

function computeClusterStats(stats) {
  const area = Math.max(1, stats.area);
  const cx = stats.sumX / area;
  const cy = stats.sumY / area;
  const varX = Math.max(0, stats.sumXX / area - cx * cx);
  const varY = Math.max(0, stats.sumYY / area - cy * cy);
  const covXY = stats.sumXY / area - cx * cy;

  const trace = varX + varY;
  const disc = Math.sqrt(Math.max(0, (varX - varY) * (varX - varY) + 4 * covXY * covXY));
  const lambda1 = 0.5 * (trace + disc);
  const lambda2 = 0.5 * (trace - disc);

  const majorLen = 4 * Math.sqrt(Math.max(0.25, lambda1));
  const minorLen = 4 * Math.sqrt(Math.max(0.25, lambda2));

  // Major eigenvector oriented downward (vy >= 0) so acute tilt from vertical is unambiguous
  let vx;
  let vy;
  if (Math.abs(covXY) > 1e-6) {
    vx = covXY;
    vy = lambda1 - varX;
  } else if (varY >= varX) {

    vx = 0;
    vy = 1;
  } else {
    vx = 1;
    vy = 0;
  }
  if (vy < 0 || (vy === 0 && vx < 0)) {
    vx = -vx;
    vy = -vy;
  }

  // Positive tiltDeg = top leans right (clockwise tilt), so rotating by -tiltDeg straightens it
  const tiltDeg = (Math.atan2(-vx, vy) * 180) / Math.PI;

  return {
    ...stats,
    cx,
    cy,
    majorLen,
    minorLen,
    aspect: majorLen / Math.max(1, minorLen),
    tiltDeg,
    bboxW: stats.maxX - stats.minX + 1,
    bboxH: stats.maxY - stats.minY + 1,
  };
}

function mergeStats(a, b) {
  return computeClusterStats({
    area: a.area + b.area,
    sumX: a.sumX + b.sumX,
    sumY: a.sumY + b.sumY,
    sumXX: a.sumXX + b.sumXX,
    sumYY: a.sumYY + b.sumYY,
    sumXY: a.sumXY + b.sumXY,
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minY: Math.min(a.minY, b.minY),
    maxY: Math.max(a.maxY, b.maxY),
    componentIds: [...a.componentIds, ...b.componentIds],
    boundary: downsampleBoundary([...a.boundary, ...b.boundary], 220),
  });
}

function minBoundaryDist(ptsA, ptsB) {
  let bestSq = Infinity;
  for (let i = 0; i < ptsA.length; i++) {
    const ax = ptsA[i][0];
    const ay = ptsA[i][1];
    for (let j = 0; j < ptsB.length; j++) {
      const dx = ax - ptsB[j][0];
      const dy = ay - ptsB[j][1];
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) bestSq = dSq;
    }
  }
  return Math.sqrt(bestSq);
}

/**
 * Splits a 2D foreground mask (0/1 array of length width*height) into either
 * a single earring or a left/right pair regardless of whether the pair is
 * arranged horizontally, diagonally, vertically, or slightly tilted.
 */
export function analyzeEarringMask(mask, width, height) {
  if (!mask || width <= 0 || height <= 0) {
    return { isPair: false, bounds: null };
  }

  const labels = new Int32Array(width * height);
  const components = [];
  let totalFg = 0;

  for (let i = 0; i < width * height; i++) {
    if (mask[i]) totalFg++;
  }
  if (totalFg === 0) return { isPair: false, bounds: null };

  const stack = [];
  let nextLabel = 1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x;
      if (!mask[start] || labels[start] !== 0) continue;

      const label = nextLabel++;
      labels[start] = label;
      stack.push(start);

      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let sumXX = 0;
      let sumYY = 0;
      let sumXY = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      const rawBoundary = [];

      while (stack.length > 0) {
        const idx = stack.pop();
        const py = Math.floor(idx / width);
        const px = idx - py * width;

        area++;
        sumX += px;
        sumY += py;
        sumXX += px * px;
        sumYY += py * py;
        sumXY += px * py;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        let isEdge = px === 0 || px === width - 1 || py === 0 || py === height - 1;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (!mask[nIdx]) {
              if (dx === 0 || dy === 0) isEdge = true;
            } else if (labels[nIdx] === 0) {
              labels[nIdx] = label;
              stack.push(nIdx);
            }
          }
        }
        if (isEdge) rawBoundary.push([px, py]);
      }

      components.push(
        computeClusterStats({
          area,
          sumX,
          sumY,
          sumXX,
          sumYY,
          sumXY,
          minX,
          maxX,
          minY,
          maxY,
          componentIds: [label],
          boundary: downsampleBoundary(rawBoundary, 140),
        })
      );
    }
  }

  const minCompArea = Math.max(8, Math.floor(totalFg * 0.0025));
  const kept = components.filter((c) => c.area >= minCompArea);
  if (kept.length === 0) {
    return { isPair: false, bounds: null };
  }

  const mergedAll = kept.reduce((acc, c) => (acc ? mergeStats(acc, c) : c), null);

  if (kept.length === 1) {
    // Fallback check in case two opaque/shadow-bridged earrings touch across 1-2 pixels vertically
    const colCounts = new Int32Array(width);
    for (let y = 0; y < height; y++) {
      const off = y * width;
      for (let x = 0; x < width; x++) {
        if (mask[off + x]) colCounts[x]++;
      }
    }
    const colSplit = analyzeEarringColumns(colCounts, height);
    if (colSplit.isPair) {
      const splitX = colSplit.splitX;
      const leftMaskStats = collectMaskStats(mask, labels, width, height, (px) => px < splitX);
      const rightMaskStats = collectMaskStats(mask, labels, width, height, (px) => px > splitX);
      if (leftMaskStats && rightMaskStats && isValidEarringPair(leftMaskStats, rightMaskStats, 3)) {
        return {
          isPair: true,
          labels,
          leftCluster: leftMaskStats,
          rightCluster: rightMaskStats,
        };
      }
    }

    return {
      isPair: false,
      labels,
      singleCluster: mergedAll,
      bounds: [mergedAll.minX, mergedAll.maxX, mergedAll.minY, mergedAll.maxY],
    };
  }

  // Agglomerative single-linkage clustering down to 2 clusters preserves multi-part single earrings
  let clusters = kept.map((c) => ({ ...c }));
  while (clusters.length > 2) {
    let bestI = 0;
    let bestJ = 1;
    let bestDist = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = minBoundaryDist(clusters[i].boundary, clusters[j].boundary);
        if (d < bestDist) {
          bestDist = d;
          bestI = i;
          bestJ = j;
        }
      }
    }
    const merged = mergeStats(clusters[bestI], clusters[bestJ]);
    clusters = clusters.filter((_, idx) => idx !== bestI && idx !== bestJ);
    clusters.push(merged);
  }

  const [clusterA, clusterB] = clusters;
  const gapDist = minBoundaryDist(clusterA.boundary, clusterB.boundary);

  if (!isValidEarringPair(clusterA, clusterB, gapDist)) {
    return {
      isPair: false,
      labels,
      singleCluster: mergedAll,
      bounds: [mergedAll.minX, mergedAll.maxX, mergedAll.minY, mergedAll.maxY],
    };
  }

  const dx = clusterB.cx - clusterA.cx;
  const dy = clusterB.cy - clusterA.cy;
  const useXOrder = Math.abs(dx) >= Math.abs(dy) * 0.28;
  const aIsLeft = useXOrder ? clusterA.cx <= clusterB.cx : clusterA.cy <= clusterB.cy;

  return {
    isPair: true,
    labels,
    leftCluster: aIsLeft ? clusterA : clusterB,
    rightCluster: aIsLeft ? clusterB : clusterA,
  };
}

function collectMaskStats(mask, labels, width, height, predicate) {
  let area = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  const rawBoundary = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!mask[idx] || !labels[idx] || !predicate(x, y, labels[idx])) continue;
      area++;
      sumX += x;
      sumY += y;
      sumXX += x * x;
      sumYY += y * y;
      sumXY += x * y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      rawBoundary.push([x, y]);
    }
  }
  if (area === 0) return null;
  return computeClusterStats({
    area,
    sumX,
    sumY,
    sumXX,
    sumYY,
    sumXY,
    minX,
    maxX,
    minY,
    maxY,
    componentIds: [],
    boundary: downsampleBoundary(rawBoundary, 140),
  });
}

function isValidEarringPair(a, b, gapDist) {
  const areaRatio = Math.min(a.area, b.area) / Math.max(a.area, b.area);
  const majorRatio = Math.min(a.majorLen, b.majorLen) / Math.max(a.majorLen, b.majorLen);
  const minorRatio = Math.min(a.minorLen, b.minorLen) / Math.max(a.minorLen, b.minorLen);
  const refSize = Math.max(12, Math.min(a.majorLen, b.majorLen));

  const dx = Math.abs(b.cx - a.cx);
  const dy = Math.abs(b.cy - a.cy);
  const verticallyAligned = dx < dy * 0.35;

  // Vertical stud + drop of a single earring rarely matches both size & ratio and has tight gap
  if (verticallyAligned) {
    return (
      areaRatio >= 0.6 &&
      majorRatio >= 0.68 &&
      minorRatio >= 0.55 &&
      gapDist >= Math.max(4, refSize * 0.065)
    );
  }

  return (
    areaRatio >= 0.45 &&
    majorRatio >= 0.58 &&
    minorRatio >= 0.45 &&
    gapDist >= Math.max(3, refSize * 0.04)
  );
}

/**
 * Multi-source BFS ownership grid (`0` = left cluster, `1` = right cluster)
 * so diagonal bounding-box overlap never bleeds pixels from the opposite earring.
 */
function buildClusterOwnership(labels, width, height, leftIds, rightIds) {
  const leftSet = new Set(leftIds);
  const rightSet = new Set(rightIds);
  const total = width * height;
  const owner = new Int8Array(total).fill(-1);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < total; i++) {
    const lbl = labels[i];
    if (!lbl) continue;
    if (leftSet.has(lbl)) {
      owner[i] = 0;
      queue[tail++] = i;
    } else if (rightSet.has(lbl)) {
      owner[i] = 1;
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const side = owner[idx];
    const py = Math.floor(idx / width);
    const px = idx - py * width;
    if (px > 0 && owner[idx - 1] === -1) {
      owner[idx - 1] = side;
      queue[tail++] = idx - 1;
    }
    if (px < width - 1 && owner[idx + 1] === -1) {
      owner[idx + 1] = side;
      queue[tail++] = idx + 1;
    }
    if (py > 0 && owner[idx - width] === -1) {
      owner[idx - width] = side;
      queue[tail++] = idx - width;
    }
    if (py < height - 1 && owner[idx + width] === -1) {
      owner[idx + width] = side;
      queue[tail++] = idx + width;
    }
  }

  return owner;
}

function keyOutOpaqueBackground(imgData, bg) {
  const { data } = imgData;
  const featherStart = Math.max(24, bg.threshold - 10);
  const featherSpan = 26;
  for (let i = 0; i < data.length; i += 4) {
    const dist =
      Math.abs(data[i] - bg.bgR) +
      Math.abs(data[i + 1] - bg.bgG) +
      Math.abs(data[i + 2] - bg.bgB);
    if (dist <= featherStart) {
      data[i + 3] = 0;
    } else if (dist < featherStart + featherSpan) {
      const alphaScale = (dist - featherStart) / featherSpan;
      data[i + 3] = Math.round(data[i + 3] * alphaScale);
    }
  }
}

function straightenCanvasIfTilted(srcCanvas, clusterStats) {
  const tiltDeg = clusterStats?.tiltDeg || 0;
  const aspect = clusterStats?.aspect || 1;
  // Straighten elongated drop/chandelier earrings tilted in studio flat-lay shots
  if (aspect < 1.38 || Math.abs(tiltDeg) < 6 || Math.abs(tiltDeg) > 38) {
    return srcCanvas;
  }

  const rad = (-tiltDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotW = Math.ceil(srcCanvas.width * cos + srcCanvas.height * sin) + 4;
  const rotH = Math.ceil(srcCanvas.width * sin + srcCanvas.height * cos) + 4;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rctx = rotCanvas.getContext('2d');
  if (!rctx) return srcCanvas;

  rctx.translate(rotW / 2, rotH / 2);
  rctx.rotate(rad);
  rctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  return rotCanvas;
}

/**
 * Detects whether a side-view stud image shows a pin stem (with or without a back
 * screw/clutch or cylindrical gold barrel) extending horizontally from the front
 * jewel face, and returns the horizontal crop columns containing ONLY the front portion.
 */
export function detectStudFrontBounds(
  colHeights,
  width,
  maxColH,
  { colWhiteRatios = null, leftDetailScore = 0, rightDetailScore = 0 } = {}
) {
  const full = {
    hasSideProfile: false,
    frontSide: 'full',
    cutStartX: 0,
    cutEndX: Math.max(0, width - 1),
  };

  if (!colHeights || width < 12 || maxColH < 8) return full;

  // Front-facing symmetric studs are square-ish (~0.85..1.10); drops are tall (<0.85).
  // Side-view studs with a protruding pin stem / barrel / back clutch are wider than tall.
  if (width / maxColH < 1.06) return full;

  // 1) Dumbbell / stem + back clutch (thin interior valley between front head and back piece)
  const scanStart = Math.floor(width * 0.2);
  const scanEnd = Math.ceil(width * 0.8);
  const stemThresh = maxColH * 0.56;
  const minValleyLen = Math.max(2, Math.floor(width * 0.04));

  let bestValley = null;
  let curStart = -1;
  for (let x = scanStart; x <= scanEnd; x++) {
    const h = colHeights[x] || 0;
    if (h > 0 && h <= stemThresh) {
      if (curStart === -1) curStart = x;
    } else if (curStart !== -1) {
      const len = x - curStart;
      if (len >= minValleyLen && (!bestValley || len > bestValley.len)) {
        bestValley = { start: curStart, end: x - 1, len };
      }
      curStart = -1;
    }
  }
  if (curStart !== -1) {
    const len = scanEnd + 1 - curStart;
    if (len >= minValleyLen && (!bestValley || len > bestValley.len)) {
      bestValley = { start: curStart, end: scanEnd, len };
    }
  }

  if (bestValley) {
    let leftPeak = 0;
    let leftArea = 0;
    for (let x = 0; x < bestValley.start; x++) {
      const h = colHeights[x] || 0;
      if (h > leftPeak) leftPeak = h;
      leftArea += h;
    }
    let rightPeak = 0;
    let rightArea = 0;
    for (let x = bestValley.end + 1; x < width; x++) {
      const h = colHeights[x] || 0;
      if (h > rightPeak) rightPeak = h;
      rightArea += h;
    }

    if (leftPeak >= maxColH * 0.45 && rightPeak >= maxColH * 0.45) {
      const totalArea = Math.max(1, leftArea + rightArea);
      const leftTotal =
        (leftPeak / maxColH) * 0.45 + (leftArea / totalArea) * 0.35 + leftDetailScore * 0.5;
      const rightTotal =
        (rightPeak / maxColH) * 0.45 + (rightArea / totalArea) * 0.35 + rightDetailScore * 0.5;

      if (leftTotal >= rightTotal) {
        return {
          hasSideProfile: true,
          frontSide: 'left',
          cutStartX: 0,
          cutEndX: Math.min(width - 1, bestValley.start + 1),
        };
      }
      return {
        hasSideProfile: true,
        frontSide: 'right',
        cutStartX: Math.max(0, bestValley.end - 1),
        cutEndX: width - 1,
      };
    }
  }

  // 2) Open horizontal pin stem / back clutch on one edge (e.g., side-angled stud with stem + side barrel/clutch)
  const edgeStemThresh = maxColH * 0.65;
  let leftStemLen = 0;
  while (leftStemLen < Math.floor(width * 0.55) && (colHeights[leftStemLen] || 0) <= edgeStemThresh) {
    leftStemLen++;
  }
  let rightStemLen = 0;
  while (
    rightStemLen < Math.floor(width * 0.55) &&
    (colHeights[width - 1 - rightStemLen] || 0) <= edgeStemThresh
  ) {
    rightStemLen++;
  }

  const minEdgeStemLen = Math.max(3, Math.floor(width * 0.08));
  let stemSide = null;
  if (leftStemLen >= minEdgeStemLen && leftStemLen >= rightStemLen * 1.4) {
    let headPeak = 0;
    for (let x = leftStemLen; x < width; x++) {
      if ((colHeights[x] || 0) > headPeak) headPeak = colHeights[x] || 0;
    }
    if (headPeak >= maxColH * 0.72) stemSide = 'left';
  } else if (rightStemLen >= minEdgeStemLen && rightStemLen >= leftStemLen * 1.4) {
    let headPeak = 0;
    for (let x = 0; x < width - rightStemLen; x++) {
      if ((colHeights[x] || 0) > headPeak) headPeak = colHeights[x] || 0;
    }
    if (headPeak >= maxColH * 0.72) stemSide = 'right';
  }

  if (!stemSide) return full;

  const frontSide = stemSide === 'left' ? 'right' : 'left';
  let cutStartX = stemSide === 'left' ? Math.max(0, leftStemLen - 1) : 0;
  let cutEndX =
    stemSide === 'right' ? Math.min(width - 1, width - rightStemLen) : width - 1;
  let trimmedBarrel = false;

  // Trim solid metallic barrel/casing behind a bright/silver/diamond front face when contrast exists
  if (colWhiteRatios && colWhiteRatios.length >= width) {
    const headSpan = Math.max(1, cutEndX - cutStartX + 1);
    const frontProbeStart =
      frontSide === 'right' ? Math.max(cutStartX, cutEndX - Math.floor(headSpan * 0.55)) : cutStartX;
    const frontProbeEnd =
      frontSide === 'right' ? cutEndX : Math.min(cutEndX, cutStartX + Math.floor(headSpan * 0.55));
    let frontMaxWhite = 0;
    for (let x = frontProbeStart; x <= frontProbeEnd; x++) {
      if (colWhiteRatios[x] > frontMaxWhite) frontMaxWhite = colWhiteRatios[x];
    }

    if (frontMaxWhite >= 0.32) {
      const margin = Math.max(2, Math.round(maxColH * 0.02));
      if (frontSide === 'right') {
        let lowBarrelCols = 0;
        for (let x = cutStartX; x <= cutEndX - 2; x++) {
          const avg3 =
            ((colWhiteRatios[x] || 0) +
              (colWhiteRatios[x + 1] || 0) +
              (colWhiteRatios[x + 2] || 0)) /
            3;
          if (colWhiteRatios[x] < 0.12) lowBarrelCols++;
          if (avg3 >= 0.2 && lowBarrelCols >= 2) {
            const candidate = Math.max(cutStartX, x - margin);
            if (cutEndX - candidate + 1 >= maxColH * 0.54) {
              cutStartX = candidate;
              trimmedBarrel = true;
            }
            break;
          }
        }
      } else {
        let lowBarrelCols = 0;
        for (let x = cutEndX; x >= cutStartX + 2; x--) {
          const avg3 =
            ((colWhiteRatios[x] || 0) +
              (colWhiteRatios[x - 1] || 0) +
              (colWhiteRatios[x - 2] || 0)) /
            3;
          if (colWhiteRatios[x] < 0.12) lowBarrelCols++;
          if (avg3 >= 0.2 && lowBarrelCols >= 2) {
            const candidate = Math.min(cutEndX, x + margin);
            if (candidate - cutStartX + 1 >= maxColH * 0.54) {
              cutEndX = candidate;
              trimmedBarrel = true;
            }
            break;
          }
        }
      }
    }
  }

  return {
    hasSideProfile: true,
    frontSide,
    trimmedBarrel,
    cutStartX,
    cutEndX,
  };
}

function cropStudFrontCanvas(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  if (!ctx || w < 12 || h < 12) return { canvas: srcCanvas, forceIsStud: false };

  const { data } = ctx.getImageData(0, 0, w, h);
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const off = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[off + x * 4 + 3] > 22) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return { canvas: srcCanvas, forceIsStud: false };

  const trimW = maxX - minX + 1;
  const trimH = maxY - minY + 1;
  if (trimW / trimH < 1.12) return { canvas: srcCanvas, forceIsStud: false };

  const colHeights = new Int32Array(trimW);
  const colWhiteRatios = new Float32Array(trimW);
  let maxColH = 0;
  let leftDiamonds = 0;
  let leftPx = 0;
  let rightDiamonds = 0;
  let rightPx = 0;
  const midTx = Math.floor(trimW * 0.5);

  for (let tx = 0; tx < trimW; tx++) {
    const x = minX + tx;
    let cMin = maxY + 1;
    let cMax = -1;
    let colCount = 0;
    let colWhite = 0;
    for (let y = minY; y <= maxY; y++) {
      const off = y * w * 4 + x * 4;
      if (data[off + 3] > 22) {
        if (y < cMin) cMin = y;
        if (y > cMax) cMax = y;
        colCount++;
        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const isWhiteOrDiamond = mx > 165 && mx - mn < 44;
        if (isWhiteOrDiamond) colWhite++;
        if (tx < midTx) {
          leftPx++;
          if (isWhiteOrDiamond) leftDiamonds++;
        } else {
          rightPx++;
          if (isWhiteOrDiamond) rightDiamonds++;
        }
      }
    }
    if (cMax >= cMin) {
      const ch = cMax - cMin + 1;
      colHeights[tx] = ch;
      if (ch > maxColH) maxColH = ch;
    }
    colWhiteRatios[tx] = colCount > 0 ? colWhite / colCount : 0;
  }

  const bounds = detectStudFrontBounds(colHeights, trimW, maxColH, {
    colWhiteRatios,
    leftDetailScore: leftPx > 0 ? leftDiamonds / leftPx : 0,
    rightDetailScore: rightPx > 0 ? rightDiamonds / rightPx : 0,
  });

  if (!bounds.hasSideProfile) {
    return { canvas: srcCanvas, forceIsStud: false };
  }

  const cropX0 = minX + bounds.cutStartX;
  const cropX1 = minX + bounds.cutEndX;
  let cropY0 = h;
  let cropY1 = -1;
  for (let y = minY; y <= maxY; y++) {
    const off = y * w * 4;
    for (let x = cropX0; x <= cropX1; x++) {
      if (data[off + x * 4 + 3] > 22) {
        if (y < cropY0) cropY0 = y;
        if (y > cropY1) cropY1 = y;
      }
    }
  }
  if (cropX1 <= cropX0 || cropY1 <= cropY0) {
    return { canvas: srcCanvas, forceIsStud: false };
  }

  const cw = cropX1 - cropX0 + 1;
  const ch = cropY1 - cropY0 + 1;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = cw;
  outCanvas.height = ch;
  const octx = outCanvas.getContext('2d');
  if (!octx) return { canvas: srcCanvas, forceIsStud: false };

  octx.drawImage(srcCanvas, cropX0, cropY0, cw, ch, 0, 0, cw, ch);

  const outImg = octx.getImageData(0, 0, cw, ch);
  const oData = outImg.data;

  // When a protruding metallic side barrel was trimmed, follow the curved front bezel rim row-by-row
  // so no straight vertical cut corner remains behind the curved jewel face.
  if (bounds.trimmedBarrel) {
    const rowBoundary = new Int32Array(ch).fill(-1);
    for (let y = 0; y < ch; y++) {
      const rowOff = y * cw * 4;
      if (bounds.frontSide === 'right') {
        for (let x = 0; x <= cw - 3; x++) {
          let neutralRun = 0;
          for (let k = 0; k < 3; k++) {
            const idx = rowOff + (x + k) * 4;
            if (oData[idx + 3] > 22) {
              const mx = Math.max(oData[idx], oData[idx + 1], oData[idx + 2]);
              const mn = Math.min(oData[idx], oData[idx + 1], oData[idx + 2]);
              if (mx > 140 && mx - mn < 34) neutralRun++;
            }
          }
          if (neutralRun >= 3) {
            rowBoundary[y] = x;
            break;
          }
        }
      } else {
        for (let x = cw - 1; x >= 2; x--) {
          let neutralRun = 0;
          for (let k = 0; k < 3; k++) {
            const idx = rowOff + (x - k) * 4;
            if (oData[idx + 3] > 22) {
              const mx = Math.max(oData[idx], oData[idx + 1], oData[idx + 2]);
              const mn = Math.min(oData[idx], oData[idx + 1], oData[idx + 2]);
              if (mx > 140 && mx - mn < 34) neutralRun++;
            }
          }
          if (neutralRun >= 3) {
            rowBoundary[y] = x;
            break;
          }
        }
      }
    }

    for (let y = 0; y < ch; y++) {
      const rowOff = y * cw * 4;
      const boundX = rowBoundary[y];
      if (boundX === -1) {
        // Row has no neutral front bezel pixels at all -> clear protruding back barrel pixels
        for (let x = 0; x < cw; x++) {
          oData[rowOff + x * 4 + 3] = 0;
        }
        continue;
      }
      if (bounds.frontSide === 'right') {
        for (let x = 0; x < boundX; x++) {
          const dist = boundX - x;
          oData[rowOff + x * 4 + 3] =
            dist <= 2 ? Math.round(oData[rowOff + x * 4 + 3] * (1 - dist / 3)) : 0;
        }
      } else {
        for (let x = cw - 1; x > boundX; x--) {
          const dist = x - boundX;
          oData[rowOff + x * 4 + 3] =
            dist <= 2 ? Math.round(oData[rowOff + x * 4 + 3] * (1 - dist / 3)) : 0;
        }
      }
    }
    octx.putImageData(outImg, 0, 0);
  } else {
    // Soft 3px feather along the stem-facing trim edge for clean skin blending
    const featherWidth = Math.min(3, Math.floor(cw * 0.1));
    if (featherWidth > 0) {
      for (let y = 0; y < ch; y++) {
        const rowOff = y * cw * 4;
        for (let i = 0; i < featherWidth; i++) {
          const fx = bounds.frontSide === 'right' ? i : cw - 1 - i;
          const alphaIdx = rowOff + fx * 4 + 3;
          const factor = (i + 1) / (featherWidth + 1);
          oData[alphaIdx] = Math.round(oData[alphaIdx] * factor);
        }
      }
      octx.putImageData(outImg, 0, 0);
    }
  }

  return { canvas: outCanvas, forceIsStud: true };
}

// The try-on overlay box (96x144 px at 0.64 scale) is this tall in real life, taking the
// ear-to-ear face width used as the size reference as 145 mm.
const EARRING_BOX_HEIGHT_MM = 41.6;
const EARRING_BOX_ASPECT = 96 / 144;
const WOMENS_STUD_MM = 13;
const GENTS_STUD_MM = 8;

/**
 * Decides from the silhouette whether an earring sits on the lobe (stud) or hangs from it.
 * Wide chandbalis are as compact as a stud, but start with a narrow top above a much wider
 * body; hoops are compact too, but have an empty centre.
 */
export function classifyEarringShape({ widthPx, heightPx, topWidthRatio = 1, centerFill = 1 }) {
  if (heightPx > widthPx * 1.28) return 'drop';
  if (centerFill < 0.3) return 'drop';
  if (topWidthRatio < 0.45) return 'drop';
  return 'stud';
}

/**
 * Real-life earring height in mm. Product photos carry no scale, so hanging earrings share
 * the same overall face area: slim ones come out longer, wide ones shorter.
 */
export function getEarringHeightMm({ aspect, isStud, isGents = false }) {
  const a = Math.min(2, Math.max(0.2, aspect || 0.5));
  if (isStud) {
    const largestSide = isGents ? GENTS_STUD_MM : WOMENS_STUD_MM;
    return a > 1 ? largestSide / a : largestSide;
  }
  return Math.min(62, Math.max(26, 34 / Math.sqrt(a)));
}

/** Scale for the earring image inside its overlay box so it is drawn at its real-life size. */
export function getEarringFitScale(meta, { pairMeta = null, isGents = false, maxMm = null } = {}) {
  // Without a readable photo the picture fills the whole box
  if (!meta?.aspect) return maxMm ? (maxMm.drop ?? 34) / EARRING_BOX_HEIGHT_MM : 1;
  // Both earrings of a pair must match even if one photo crop is slightly different
  const aspect = pairMeta?.aspect ? (meta.aspect + pairMeta.aspect) / 2 : meta.aspect;
  let heightMm = getEarringHeightMm({ aspect, isStud: meta.isStud, isGents });
  // Some ear placements only have room for a small piece; limit its longest side
  const limitMm = maxMm ? (meta.isStud ? maxMm.stud : maxMm.drop) : null;
  if (limitMm) heightMm = Math.min(heightMm, limitMm / Math.max(1, aspect));
  const drawnHeightMm = EARRING_BOX_HEIGHT_MM * Math.min(1, EARRING_BOX_ASPECT / meta.aspect);
  return heightMm / drawnHeightMm;
}

/** Measures how narrow the top is compared with the widest row, and how filled the centre is. */
function measureEarringSilhouette(data, w, { minX, minY, fgW, fgH }) {
  let widest = 1;
  let topSum = 0;
  let topRows = 0;
  let centerHits = 0;
  let centerTotal = 0;
  for (let row = 0; row < fgH; row++) {
    let first = -1;
    let last = -1;
    const inCenterRow = row >= fgH * 0.35 && row <= fgH * 0.65;
    for (let col = 0; col < fgW; col++) {
      const filled = data[((minY + row) * w + minX + col) * 4 + 3] > 20;
      if (filled) {
        if (first === -1) first = col;
        last = col;
      }
      if (inCenterRow && col >= fgW * 0.35 && col <= fgW * 0.65) {
        centerTotal++;
        if (filled) centerHits++;
      }
    }
    const extent = first === -1 ? 0 : last - first + 1;
    if (extent > widest) widest = extent;
    if (row >= fgH * 0.08 && row <= fgH * 0.22) {
      topSum += extent;
      topRows++;
    }
  }
  return {
    topWidthRatio: topRows ? topSum / topRows / widest : 1,
    centerFill: centerTotal ? centerHits / centerTotal : 1,
  };
}

function finalizeStudCenteredEarring(canvas, forceIsStud = false) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const { data } = ctx.getImageData(0, 0, w, h);
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const off = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[off + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const fgW = maxX - minX + 1;
  const fgH = maxY - minY + 1;
  const isCompactStud =
    forceIsStud ||
    classifyEarringShape({
      widthPx: fgW,
      heightPx: fgH,
      ...measureEarringSilhouette(data, w, { minX, minY, fgW, fgH }),
    }) === 'stud';

  // Compact studs attach at their center post; drop/jhumka earrings attach at the top stud/hook (~16%)
  const bandStartY = isCompactStud ? minY + Math.floor(fgH * 0.18) : minY;
  const bandEndY = isCompactStud
    ? maxY - Math.floor(fgH * 0.18)
    : Math.min(maxY, minY + Math.max(3, Math.floor(fgH * 0.16)));

  let hookSumX = 0;
  let hookWeight = 0;
  for (let y = bandStartY; y <= bandEndY; y++) {
    const off = y * w * 4;
    for (let x = minX; x <= maxX; x++) {
      const alpha = data[off + x * 4 + 3];
      if (alpha > 20) {
        hookSumX += x * alpha;
        hookWeight += alpha;
      }
    }
  }
  const hookX = hookWeight > 0 ? hookSumX / hookWeight : (minX + maxX) * 0.5;
  const padX = Math.max(2, Math.round(fgW * (isCompactStud ? 0.04 : 0.08)));
  const halfOutW = isCompactStud
    ? fgW * 0.5 + padX
    : Math.max(hookX - minX, maxX - hookX) + padX;
  const outW = Math.max(1, Math.ceil(halfOutW * 2));
  const padTop = Math.max(1, Math.round(fgH * 0.025));
  const padBottom = Math.max(2, Math.round(fgH * 0.04));
  const outH = fgH + padTop + padBottom;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;

  const drawX = isCompactStud ? padX - minX : Math.round(outW * 0.5 - hookX);
  const drawY = padTop - minY;
  octx.drawImage(canvas, drawX, drawY);
  return {
    url: outCanvas.toDataURL('image/png'),
    aspect: outW / Math.max(1, outH),
    anchorYRatio: isCompactStud ? 0.48 : 0.11,
    isStud: isCompactStud,
  };
}

function renderClusterToDataUrl(
  img,
  roi,
  analysisW,
  analysisH,
  cluster,
  ownership,
  targetSide,
  fgInfo
) {
  const { sx: roiX, sy: roiY, sw: roiW, sh: roiH } = roi;
  const scaleX = roiW / analysisW;
  const scaleY = roiH / analysisH;

  const padAnalysis = 3;
  const ax0 = Math.max(0, cluster.minX - padAnalysis);
  const ax1 = Math.min(analysisW - 1, cluster.maxX + padAnalysis);
  const ay0 = Math.max(0, cluster.minY - padAnalysis);
  const ay1 = Math.min(analysisH - 1, cluster.maxY + padAnalysis);

  const sx0 = Math.max(0, Math.floor(roiX + ax0 * scaleX));
  const sx1 = Math.min(img.naturalWidth - 1, Math.ceil(roiX + (ax1 + 1) * scaleX));
  const sy0 = Math.max(0, Math.floor(roiY + ay0 * scaleY));
  const sy1 = Math.min(img.naturalHeight - 1, Math.ceil(roiY + (ay1 + 1) * scaleY));

  const cw = Math.max(1, sx1 - sx0 + 1);
  const ch = Math.max(1, sy1 - sy0 + 1);

  const workCanvas = document.createElement('canvas');
  workCanvas.width = cw;
  workCanvas.height = ch;
  const wctx = workCanvas.getContext('2d');
  if (!wctx) return null;

  wctx.drawImage(img, sx0, sy0, cw, ch, 0, 0, cw, ch);

  if (!fgInfo.hasAlphaBg && fgInfo.bg) {
    const imgData = wctx.getImageData(0, 0, cw, ch);
    keyOutOpaqueBackground(imgData, fgInfo.bg);
    wctx.putImageData(imgData, 0, 0);
  }

  if (ownership) {
    const imgData = wctx.getImageData(0, 0, cw, ch);
    const { data } = imgData;
    for (let py = 0; py < ch; py++) {
      const ay = Math.min(
        analysisH - 1,
        Math.max(0, Math.floor((sy0 + py - roiY) / scaleY))
      );
      const aRow = ay * analysisW;
      const dRow = py * cw * 4;
      for (let px = 0; px < cw; px++) {
        const ax = Math.min(
          analysisW - 1,
          Math.max(0, Math.floor((sx0 + px - roiX) / scaleX))
        );
        const side = ownership[aRow + ax];
        if (side !== -1 && side !== targetSide) {
          data[dRow + px * 4 + 3] = 0;
        }
      }
    }
    wctx.putImageData(imgData, 0, 0);
  }

  const { canvas: frontCanvas, forceIsStud } = cropStudFrontCanvas(workCanvas);
  const straightened = forceIsStud
    ? frontCanvas
    : straightenCanvasIfTilted(frontCanvas, cluster);
  return finalizeStudCenteredEarring(straightened, forceIsStud);
}

/**
 * Loads an earring product image with CORS, detects whether it contains a pair
 * of earrings (side-by-side, diagonal, or vertically stacked), and returns
 * cleanly isolated, stud-centered single-earring data URLs for left and right ears.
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

        // Pass 1: find overall foreground bounding box so wide transparent margins don't shrink tiny earrings
        const coarseMax = 320;
        const coarseRatio = Math.min(1, coarseMax / Math.max(natW, natH));
        const cw = Math.max(16, Math.round(natW * coarseRatio));
        const ch = Math.max(16, Math.round(natH * coarseRatio));

        const coarseCanvas = document.createElement('canvas');
        coarseCanvas.width = cw;
        coarseCanvas.height = ch;
        const cctx = coarseCanvas.getContext('2d');
        if (!cctx) {
          earringSplitCache.delete(imageUrl);
          return null;
        }

        cctx.drawImage(img, 0, 0, cw, ch);
        const coarseData = cctx.getImageData(0, 0, cw, ch).data;
        const fgInfo = getForegroundInfo(coarseData, cw, ch);

        let fgMinX = cw;
        let fgMaxX = -1;
        let fgMinY = ch;
        let fgMaxY = -1;
        for (let y = 0; y < ch; y++) {
          const rowOff = y * cw * 4;
          for (let x = 0; x < cw; x++) {
            if (fgInfo.isForeground(coarseData, rowOff + x * 4)) {
              if (x < fgMinX) fgMinX = x;
              if (x > fgMaxX) fgMaxX = x;
              if (y < fgMinY) fgMinY = y;
              if (y > fgMaxY) fgMaxY = y;
            }
          }
        }

        if (fgMaxX < fgMinX || fgMaxY < fgMinY) {
          return { isPair: false, singleUrl: imageUrl };
        }

        const cScaleX = natW / cw;
        const cScaleY = natH / ch;
        const padNat = Math.max(6, Math.round(Math.max(natW, natH) * 0.015));
        const roiX = Math.max(0, Math.floor(fgMinX * cScaleX) - padNat);
        const roiY = Math.max(0, Math.floor(fgMinY * cScaleY) - padNat);
        const roiRight = Math.min(natW, Math.ceil((fgMaxX + 1) * cScaleX) + padNat);
        const roiBottom = Math.min(natH, Math.ceil((fgMaxY + 1) * cScaleY) + padNat);
        const roiW = Math.max(16, roiRight - roiX);
        const roiH = Math.max(16, roiBottom - roiY);
        const roi = { sx: roiX, sy: roiY, sw: roiW, sh: roiH };

        // Pass 2: high-detail connected-component analysis focused strictly on the foreground ROI
        const fineMax = 360;
        const fineRatio = Math.min(1, fineMax / Math.max(roiW, roiH));
        const w = Math.max(24, Math.round(roiW * fineRatio));
        const h = Math.max(24, Math.round(roiH * fineRatio));

        const fineCanvas = document.createElement('canvas');
        fineCanvas.width = w;
        fineCanvas.height = h;
        const fctx = fineCanvas.getContext('2d');
        if (!fctx) {
          earringSplitCache.delete(imageUrl);
          return null;
        }

        fctx.drawImage(img, roiX, roiY, roiW, roiH, 0, 0, w, h);
        const fineData = fctx.getImageData(0, 0, w, h).data;
        const mask = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
          const rowOff = y * w * 4;
          for (let x = 0; x < w; x++) {
            if (fgInfo.isForeground(fineData, rowOff + x * 4)) {
              mask[y * w + x] = 1;
            }
          }
        }

        const analysis = analyzeEarringMask(mask, w, h);

        if (analysis.isPair) {
          const ownership =
            analysis.leftCluster.componentIds?.length && analysis.rightCluster.componentIds?.length
              ? buildClusterOwnership(
                analysis.labels,
                w,
                h,
                analysis.leftCluster.componentIds,
                analysis.rightCluster.componentIds
              )
              : null;

          const leftRes = renderClusterToDataUrl(
            img,
            roi,
            w,
            h,
            analysis.leftCluster,
            ownership,
            0,
            fgInfo
          );
          const rightRes = renderClusterToDataUrl(
            img,
            roi,
            w,
            h,
            analysis.rightCluster,
            ownership,
            1,
            fgInfo
          );

          if (leftRes?.url && rightRes?.url) {
            return {
              isPair: true,
              leftUrl: leftRes.url,
              rightUrl: rightRes.url,
              leftMeta: leftRes,
              rightMeta: rightRes,
            };
          }
        }

        if (analysis.singleCluster) {
          const singleRes = renderClusterToDataUrl(
            img,
            roi,
            w,
            h,
            analysis.singleCluster,
            null,
            0,
            fgInfo
          );
          return {
            isPair: false,
            singleUrl: singleRes?.url || imageUrl,
            singleMeta: singleRes || null,
          };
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

const trimCache = new Map();

/**
 * Crops excess transparent margins from a PNG product image so jewellery fills
 * catalogue and admin thumbnails clearly instead of appearing tiny.
 * Returns null if the image has no significant transparent border or cannot be read.
 */
export function trimTransparentMarginUrl(imageUrl) {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (trimCache.has(imageUrl)) {
    return trimCache.get(imageUrl);
  }

  const promise = loadCorsImage(imageUrl)
    .then((img) => {
      if (!img) {
        trimCache.delete(imageUrl);
        return null;
      }
      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (!natW || !natH) return null;

        const maxDim = 256;
        const ratio = Math.min(1, maxDim / Math.max(natW, natH));
        const w = Math.max(16, Math.round(natW * ratio));
        const h = Math.max(16, Math.round(natH * ratio));

        const scan = document.createElement('canvas');
        scan.width = w;
        scan.height = h;
        const sctx = scan.getContext('2d');
        if (!sctx) return null;

        sctx.drawImage(img, 0, 0, w, h);
        const { data } = sctx.getImageData(0, 0, w, h);

        let hasAlpha = false;
        let minX = w;
        let maxX = -1;
        let minY = h;
        let maxY = -1;

        for (let y = 0; y < h; y++) {
          const row = y * w * 4;
          for (let x = 0; x < w; x++) {
            const a = data[row + x * 4 + 3];
            if (a < 245) hasAlpha = true;
            if (a > 18) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (!hasAlpha || maxX < minX || maxY < minY) {
          return imageUrl;
        }

        const spanW = maxX - minX + 1;
        const spanH = maxY - minY + 1;
        // Skip re-encoding if jewellery already fills >= 82% of both axes
        if (spanW >= w * 0.82 && spanH >= h * 0.82) {
          return imageUrl;
        }

        const scaleX = natW / w;
        const scaleY = natH / h;
        const sx0 = Math.max(0, Math.floor(minX * scaleX));
        const sx1 = Math.min(natW - 1, Math.ceil((maxX + 1) * scaleX));
        const sy0 = Math.max(0, Math.floor(minY * scaleY));
        const sy1 = Math.min(natH - 1, Math.ceil((maxY + 1) * scaleY));

        const cw = Math.max(1, sx1 - sx0 + 1);
        const ch = Math.max(1, sy1 - sy0 + 1);
        const pad = Math.max(4, Math.round(Math.max(cw, ch) * 0.05));
        const rx = Math.max(0, sx0 - pad);
        const ry = Math.max(0, sy0 - pad);
        const rw = Math.min(natW - rx, cw + pad * 2);
        const rh = Math.min(natH - ry, ch + pad * 2);

        const out = document.createElement('canvas');
        out.width = rw;
        out.height = rh;
        const octx = out.getContext('2d');
        if (!octx) return imageUrl;
        octx.drawImage(img, rx, ry, rw, rh, 0, 0, rw, rh);
        return out.toDataURL('image/png');
      } catch (_err) {
        return imageUrl;
      }
    })
    .catch(() => null);

  trimCache.set(imageUrl, promise);
  return promise;
}
