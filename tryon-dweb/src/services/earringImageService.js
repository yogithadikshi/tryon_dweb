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

function finalizeStudCenteredEarring(canvas) {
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
  const isCompactStud = fgH <= fgW * 1.28;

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

  const straightened = straightenCanvasIfTilted(workCanvas, cluster);
  return finalizeStudCenteredEarring(straightened);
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
