import { loadCorsImage } from './corsImageLoader';

const nosePinCache = new Map();

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Classifies a trimmed nose-pin foreground image as a ring/hoop (hollow center
 * loop) versus a solid stud/pin so hoops can orient upright and curl under the
 * nostril rim while studs seat directly into the alar crease.
 */
export function classifyNosePinShape(trimW, trimH, centerAlphaRatio) {
  const aspect = trimW / Math.max(1, trimH);
  const isHoop = centerAlphaRatio < 0.26;
  return {
    isHoop,
    aspect,
    needsVerticalRotate: isHoop && aspect >= 1.15,
  };
}

/**
 * Detects whether a stud image shows a side profile with both a front head and a
 * pin stem + screw backing on the opposite end, and returns the horizontal crop
 * range covering ONLY the decorative front portion.
 */
export function detectNoseStudFrontBounds(
  colHeights,
  width,
  maxColH,
  { leftDetailScore = 0, rightDetailScore = 0 } = {}
) {
  if (!colHeights || width < 12 || maxColH < 8) {
    return { hasBackPiece: false, frontSide: 'full', cutStartX: 0, cutEndX: Math.max(0, width - 1) };
  }

  // Side-on studs with front + stem + back screw are wider than their lobe height
  if (width / maxColH < 1.12) {
    return { hasBackPiece: false, frontSide: 'full', cutStartX: 0, cutEndX: width - 1 };
  }

  const scanStart = Math.floor(width * 0.22);
  const scanEnd = Math.ceil(width * 0.78);
  const stemThresh = maxColH * 0.46;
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

  if (!bestValley) {
    return { hasBackPiece: false, frontSide: 'full', cutStartX: 0, cutEndX: width - 1 };
  }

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

  if (leftPeak < maxColH * 0.45 || rightPeak < maxColH * 0.45) {
    return { hasBackPiece: false, frontSide: 'full', cutStartX: 0, cutEndX: width - 1 };
  }

  const totalArea = Math.max(1, leftArea + rightArea);
  const leftTotalScore =
    (leftPeak / maxColH) * 0.45 + (leftArea / totalArea) * 0.35 + leftDetailScore * 0.5;
  const rightTotalScore =
    (rightPeak / maxColH) * 0.45 + (rightArea / totalArea) * 0.35 + rightDetailScore * 0.5;

  if (leftTotalScore >= rightTotalScore) {
    return {
      hasBackPiece: true,
      frontSide: 'left',
      cutStartX: 0,
      cutEndX: Math.min(width - 1, bestValley.start + 1),
    };
  }

  return {
    hasBackPiece: true,
    frontSide: 'right',
    cutStartX: Math.max(0, bestValley.end - 1),
    cutEndX: width - 1,
  };
}

function stripUniformBg(data, width, height) {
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
  if (bgR < 195 && bgG < 195 && bgB < 195) return;

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isBg = (pIdx) => {
    const off = pIdx * 4;
    if (data[off + 3] < 24) return true;
    const diff =
      Math.abs(data[off] - bgR) +
      Math.abs(data[off + 1] - bgG) +
      Math.abs(data[off + 2] - bgB);
    return diff < 50;
  };

  const enqueue = (x, y) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const pIdx = y * width + x;
    if (visited[pIdx] || !isBg(pIdx)) return;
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
    const diff =
      Math.abs(data[off] - bgR) +
      Math.abs(data[off + 1] - bgG) +
      Math.abs(data[off + 2] - bgB);
    data[off + 3] = diff < 25 ? 0 : Math.round(data[off + 3] * ((diff - 25) / 25));
    const x = pIdx % width;
    const y = (pIdx - x) / width;
    enqueue(x - 1, y);
    enqueue(x + 1, y);
    enqueue(x, y - 1);
    enqueue(x, y + 1);
  }
}

/**
 * Processes a nose pin or nose ring image into a realistic skin-ready overlay:
 * - Strips empty transparent margins cleanly so small pieces stay crisp
 * - Orients horizontal nose hoops upright around the nostril rim (`noseSide`)
 * - Softly occludes the inner piercing post that tucks inside the nostril wall
 * - Adds a subtle warm skin-contact shadow underneath for natural depth
 */
export function prepareNosePinImage(imageUrl, noseSide = 'right') {
  if (!imageUrl || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const cacheKey = `${imageUrl}|${noseSide}`;
  if (nosePinCache.has(cacheKey)) {
    return nosePinCache.get(cacheKey);
  }

  const promise = loadCorsImage(imageUrl)
    .then((img) => {
      if (!img) {
        nosePinCache.delete(cacheKey);
        return null;
      }

      try {
        const maxDim = 360;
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
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(img, 0, 0, srcW, srcH);

        const imgData = sctx.getImageData(0, 0, srcW, srcH);
        const sData = imgData.data;
        stripUniformBg(sData, srcW, srcH);
        sctx.putImageData(imgData, 0, 0);

        // Locate tight foreground bounds while ignoring tiny detached noise specks
        const rowCounts = new Int32Array(srcH);
        const colCounts = new Int32Array(srcW);
        for (let y = 0; y < srcH; y++) {
          const off = y * srcW * 4;
          for (let x = 0; x < srcW; x++) {
            if (sData[off + x * 4 + 3] > 22) {
              rowCounts[y]++;
              colCounts[x]++;
            }
          }
        }
        const minRowPx = 2;
        let minY = srcH;
        let maxY = -1;
        // Find tallest contiguous foreground band in Y so stray bottom dust specks are excluded
        let bandStart = -1;
        let bestBand = null;
        for (let y = 0; y < srcH; y++) {
          if (rowCounts[y] >= minRowPx) {
            if (bandStart === -1) bandStart = y;
          } else if (bandStart !== -1) {
            // Allow 2px anti-aliased gap inside ornament without splitting band
            let nextActive = -1;
            for (let g = 1; g <= 3 && y + g < srcH; g++) {
              if (rowCounts[y + g] >= minRowPx) {
                nextActive = y + g;
                break;
              }
            }
            if (nextActive === -1) {
              let bandMass = 0;
              for (let by = bandStart; by < y; by++) bandMass += rowCounts[by];
              if (!bestBand || bandMass > bestBand.mass) {
                bestBand = { minY: bandStart, maxY: y - 1, mass: bandMass };
              }
              bandStart = -1;
            }
          }
        }
        if (bandStart !== -1) {
          let bandMass = 0;
          for (let by = bandStart; by < srcH; by++) bandMass += rowCounts[by];
          if (!bestBand || bandMass > bestBand.mass) {
            bestBand = { minY: bandStart, maxY: srcH - 1, mass: bandMass };
          }
        }
        if (bestBand) {
          minY = bestBand.minY;
          maxY = bestBand.maxY;
        }

        let minX = srcW;
        let maxX = -1;
        if (maxY >= minY) {
          for (let y = minY; y <= maxY; y++) {
            const off = y * srcW * 4;
            for (let x = 0; x < srcW; x++) {
              if (sData[off + x * 4 + 3] > 22) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
              }
            }
          }
        }
        if (maxX <= minX || maxY <= minY) return null;

        const trimW = maxX - minX + 1;
        const trimH = maxY - minY + 1;

        // Measure foreground coverage in inner 38%x38% core to distinguish hoop vs solid stud
        const cx0 = minX + Math.floor(trimW * 0.31);
        const cx1 = minX + Math.ceil(trimW * 0.69);
        const cy0 = minY + Math.floor(trimH * 0.31);
        const cy1 = minY + Math.ceil(trimH * 0.69);
        let coreSolid = 0;
        let coreTotal = 0;
        for (let y = cy0; y <= cy1; y++) {
          const off = y * srcW * 4;
          for (let x = cx0; x <= cx1; x++) {
            coreTotal++;
            if (sData[off + x * 4 + 3] > 40) coreSolid++;
          }
        }
        const centerAlphaRatio = coreTotal > 0 ? coreSolid / coreTotal : 1;
        const shape = classifyNosePinShape(trimW, trimH, centerAlphaRatio);

        // For studs (non-hoops), detect & crop out horizontal pin stem + back screw if present
        let cropMinX = minX;
        let cropMaxX = maxX;
        let cropMinY = minY;
        let cropMaxY = maxY;
        let featherSide = null;

        if (!shape.isHoop) {
          const colHeights = new Int32Array(trimW);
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
            for (let y = minY; y <= maxY; y++) {
              const off = y * srcW * 4;
              if (sData[off + x * 4 + 3] > 22) {
                if (y < cMin) cMin = y;
                if (y > cMax) cMax = y;
                const r = sData[off];
                const g = sData[off + 1];
                const b = sData[off + 2];
                const maxC = Math.max(r, g, b);
                const minC = Math.min(r, g, b);
                const isDiamondHighlight = maxC > 188 && maxC - minC < 44;
                if (tx < midTx) {
                  leftPx++;
                  if (isDiamondHighlight) leftDiamonds++;
                } else {
                  rightPx++;
                  if (isDiamondHighlight) rightDiamonds++;
                }
              }
            }
            if (cMax >= cMin) {
              const ch = cMax - cMin + 1;
              colHeights[tx] = ch;
              if (ch > maxColH) maxColH = ch;
            }
          }

          const frontBounds = detectNoseStudFrontBounds(colHeights, trimW, maxColH, {
            leftDetailScore: leftPx > 0 ? leftDiamonds / leftPx : 0,
            rightDetailScore: rightPx > 0 ? rightDiamonds / rightPx : 0,
          });

          if (frontBounds.hasBackPiece) {
            cropMinX = minX + frontBounds.cutStartX;
            cropMaxX = minX + frontBounds.cutEndX;
            featherSide = frontBounds.frontSide === 'left' ? 'right' : 'left';

            // Re-tighten vertical bounds strictly to the kept front portion
            let fMinY = maxY + 1;
            let fMaxY = -1;
            for (let y = minY; y <= maxY; y++) {
              const off = y * srcW * 4;
              for (let x = cropMinX; x <= cropMaxX; x++) {
                if (sData[off + x * 4 + 3] > 22) {
                  if (y < fMinY) fMinY = y;
                  if (y > fMaxY) fMaxY = y;
                }
              }
            }
            if (fMaxY >= fMinY) {
              cropMinY = fMinY;
              cropMaxY = fMaxY;
            }
          }
        }

        const finalCropW = Math.max(1, cropMaxX - cropMinX + 1);
        const finalCropH = Math.max(1, cropMaxY - cropMinY + 1);

        // Tight crop to the active wearing face of the nose pin
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = finalCropW;
        cropCanvas.height = finalCropH;
        const cctx = cropCanvas.getContext('2d', { willReadFrequently: true });
        if (!cctx) return null;
        cctx.drawImage(
          srcCanvas,
          cropMinX,
          cropMinY,
          finalCropW,
          finalCropH,
          0,
          0,
          finalCropW,
          finalCropH
        );

        if (featherSide && finalCropW > 6) {
          const fImg = cctx.getImageData(0, 0, finalCropW, finalCropH);
          const fd = fImg.data;
          const taperPx = Math.max(2, Math.min(6, Math.round(finalCropW * 0.06)));
          for (let y = 0; y < finalCropH; y++) {
            for (let t = 0; t < taperPx; t++) {
              const x = featherSide === 'right' ? finalCropW - 1 - t : t;
              const mult = t / taperPx;
              const off = (y * finalCropW + x) * 4;
              fd[off + 3] = Math.round(fd[off + 3] * mult);
            }
          }
          cctx.putImageData(fImg, 0, 0);
        }

        let workCanvas = cropCanvas;

        if (shape.isHoop) {
          // Rotate horizontal rings vertical top-to-bottom so the jeweled side curves outward over the nostril rim
          const rotDeg = shape.needsVerticalRotate
            ? noseSide === 'left'
              ? 88
              : -88
            : 0;
          const rad = (rotDeg * Math.PI) / 180;
          const cos = Math.abs(Math.cos(rad));
          const sin = Math.abs(Math.sin(rad));
          // Gently un-compress perspective-flat ring photos so the vertical C-arc & diamond row show clearly
          const depthSpread = shape.aspect > 1.35 ? Math.min(1.36, 1.0 + (shape.aspect - 1.35) * 0.48) : 1;
          const rawRw = Math.ceil(trimW * cos + trimH * sin);
          const rw = Math.ceil(rawRw * depthSpread) + 12;
          const rh = Math.ceil(trimW * sin + trimH * cos) + 12;

          const rotCanvas = document.createElement('canvas');
          rotCanvas.width = rw;
          rotCanvas.height = rh;
          const rctx = rotCanvas.getContext('2d', { willReadFrequently: true });
          if (!rctx) return null;
          rctx.translate(rw / 2, rh / 2);
          rctx.scale(depthSpread, 1);
          rctx.rotate(rad);
          rctx.drawImage(cropCanvas, -trimW / 2, -trimH / 2);

          // Measure tight rotated ring bounds before cutting away the inner half tucked inside the nostril
          const rImg = rctx.getImageData(0, 0, rw, rh);
          const rd = rImg.data;
          let ringMinX = rw;
          let ringMaxX = -1;
          let ringMinY = rh;
          let ringMaxY = -1;
          for (let y = 0; y < rh; y++) {
            const row = y * rw * 4;
            for (let x = 0; x < rw; x++) {
              if (rd[row + x * 4 + 3] > 20) {
                if (x < ringMinX) ringMinX = x;
                if (x > ringMaxX) ringMaxX = x;
                if (y < ringMinY) ringMinY = y;
                if (y > ringMaxY) ringMaxY = y;
              }
            }
          }

          const ringW = Math.max(1, ringMaxX - ringMinX);
          const ringH = Math.max(1, ringMaxY - ringMinY);
          const isLeftNostrilSide = noseSide === 'left';

          for (let y = 0; y < rh; y++) {
            const ringV = clamp((y - ringMinY) / ringH, 0, 1);
            // Allow bottom tip to wrap slightly inward under the lower nostril rim while erasing top-mid back half
            const cutStart = ringV > 0.72 ? 0.28 : 0.43;
            const cutEnd = ringV > 0.72 ? 0.46 : 0.56;
            for (let x = 0; x < rw; x++) {
              const off = (y * rw + x) * 4;
              if (rd[off + 3] === 0) continue;
              const ringU = clamp((x - ringMinX) / ringW, 0, 1);
              const ringInnerDist = isLeftNostrilSide ? 1 - ringU : ringU;
              const maskFactor = smoothstep(cutStart, cutEnd, ringInnerDist);
              if (maskFactor <= 0.02) {
                rd[off + 3] = 0;
                continue;
              }
              const shade = 0.82 + 0.18 * smoothstep(cutStart, 0.75, ringInnerDist);
              rd[off] = Math.round(rd[off] * shade);
              rd[off + 1] = Math.round(rd[off + 1] * shade);
              rd[off + 2] = Math.round(rd[off + 2] * shade);
              rd[off + 3] = Math.round(rd[off + 3] * maskFactor);
            }
          }
          rctx.putImageData(rImg, 0, 0);

          // Re-trim cleanly after rotation + inner mask
          let hMinX = rw;
          let hMaxX = -1;
          let hMinY = rh;
          let hMaxY = -1;
          for (let y = 0; y < rh; y++) {
            const off = y * rw * 4;
            for (let x = 0; x < rw; x++) {
              if (rd[off + x * 4 + 3] > 16) {
                if (x < hMinX) hMinX = x;
                if (x > hMaxX) hMaxX = x;
                if (y < hMinY) hMinY = y;
                if (y > hMaxY) hMaxY = y;
              }
            }
          }
          if (hMaxX > hMinX && hMaxY > hMinY) {
            const hw = hMaxX - hMinX + 1;
            const hh = hMaxY - hMinY + 1;
            const trimmedHoop = document.createElement('canvas');
            trimmedHoop.width = hw;
            trimmedHoop.height = hh;
            const thctx = trimmedHoop.getContext('2d');
            if (thctx) {
              thctx.drawImage(rotCanvas, hMinX, hMinY, hw, hh, 0, 0, hw, hh);
              workCanvas = trimmedHoop;
            }
          }
        }

        // Composite final image with a tight natural skin-contact shadow underneath
        const pad = Math.max(3, Math.round(Math.max(workCanvas.width, workCanvas.height) * 0.07));
        const outW = workCanvas.width + pad * 2;
        const outH = workCanvas.height + pad * 2;
        const finalCanvas = document.createElement('canvas');
        finalCanvas.width = outW;
        finalCanvas.height = outH;
        const fctx = finalCanvas.getContext('2d');
        if (!fctx) return null;

        fctx.save();
        fctx.globalAlpha = 0.5;
        fctx.shadowColor = 'rgba(26, 10, 2, 0.85)';
        fctx.shadowBlur = Math.max(2, Math.round(outW * 0.08));
        fctx.shadowOffsetX = noseSide === 'left' ? 1.5 : -1.5;
        fctx.shadowOffsetY = Math.max(1.5, Math.round(outH * 0.04));
        fctx.drawImage(workCanvas, pad, pad);
        fctx.restore();

        fctx.drawImage(workCanvas, pad, pad);

        return {
          url: finalCanvas.toDataURL('image/png'),
          width: outW,
          height: outH,
          isHoop: shape.isHoop,
        };
      } catch (_err) {
        nosePinCache.delete(cacheKey);
        return null;
      }
    })
    .catch(() => {
      nosePinCache.delete(cacheKey);
      return null;
    });

  nosePinCache.set(cacheKey, promise);
  return promise;
}
