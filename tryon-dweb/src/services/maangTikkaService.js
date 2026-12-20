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
  const searchStart = minRow + Math.floor(spanY * 0.20);
  const searchEnd = minRow + Math.floor(spanY * 0.85);
  const sustainRows = Math.max(3, Math.floor(spanY * 0.04));
  const widthThresh = Math.max(4, maxWidth * 0.34);

  let maxWidthRow = minRow;
  for (let y = minRow; y <= maxRow; y++) {
    if ((rowSpans[y] || 0) >= maxWidth) {
      maxWidthRow = y;
      break;
    }
  }

  for (let y = searchStart; y <= searchEnd - sustainRows; y++) {
    let sustained = true;
    for (let k = 0; k < sustainRows; k++) {
      if ((rowSpans[y + k] || 0) < widthThresh) {
        sustained = false;
        break;
      }
    }
    if (sustained) {
      // Skip false chain curves/loops at the top if a narrow chain neck re-appears below y
      const neckThresh = Math.min(widthThresh * 0.88, Math.max(3, maxWidth * 0.30));
      let narrowRun = 0;
      let hasNeckBelow = false;
      for (let probe = y + sustainRows; probe < maxWidthRow; probe++) {
        if ((rowSpans[probe] || 0) > 0 && (rowSpans[probe] || 0) < neckThresh) {
          narrowRun++;
          if (narrowRun >= 3) {
            hasNeckBelow = true;
            break;
          }
        } else {
          narrowRun = 0;
        }
      }
      if (hasNeckBelow) {
        continue;
      }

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

function getForegroundInfo(data, width, height) {
  let transparentCount = 0;
  let checked = 0;
  for (let i = 3; i < data.length; i += 16) {
    checked++;
    if (data[i] < 245) transparentCount++;
  }
  const hasAlphaBg = checked > 0 && transparentCount >= Math.max(4, checked * 0.02);
  if (hasAlphaBg) {
    return {
      hasAlphaBg: true,
      bg: null,
      isForeground: (buf, idx) => buf[idx + 3] > 24,
    };
  }

  const samples = [];
  const stepX = Math.max(1, Math.floor(width / 20));
  const stepY = Math.max(1, Math.floor(height / 20));
  for (let x = 0; x < width; x += stepX) {
    const t = x * 4;
    const b = ((height - 1) * width + x) * 4;
    samples.push([data[t], data[t + 1], data[t + 2]]);
    samples.push([data[b], data[b + 1], data[b + 2]]);
  }
  for (let y = 0; y < height; y += stepY) {
    const l = y * width * 4;
    const r = (y * width + width - 1) * 4;
    samples.push([data[l], data[l + 1], data[l + 2]]);
    samples.push([data[r], data[r + 1], data[r + 2]]);
  }
  const rs = samples.map((s) => s[0]).sort((a, b) => a - b);
  const gs = samples.map((s) => s[1]).sort((a, b) => a - b);
  const bs = samples.map((s) => s[2]).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const bgR = rs[mid] ?? data[0];
  const bgG = gs[mid] ?? data[1];
  const bgB = bs[mid] ?? data[2];

  return {
    hasAlphaBg: false,
    bg: { bgR, bgG, bgB, threshold: 42 },
    isForeground: (buf, idx) => {
      const dr = Math.abs(buf[idx] - bgR);
      const dg = Math.abs(buf[idx + 1] - bgG);
      const db = Math.abs(buf[idx + 2] - bgB);
      return dr + dg + db > 42 && width > 0 && height > 0;
    },
  };
}

function measureMajorTiltFromVertical(data, w, h, isFg, yMin = 0, yMax = h - 1) {
  let area = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  for (let y = yMin; y <= yMax; y++) {
    const off = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (isFg(data, off + x * 4)) {
        area++;
        sumX += x;
        sumY += y;
        sumXX += x * x;
        sumYY += y * y;
        sumXY += x * y;
      }
    }
  }
  if (area < 20) return { tiltDeg: 0, aspect: 1 };

  const cx = sumX / area;
  const cy = sumY / area;
  const varX = Math.max(0, sumXX / area - cx * cx);
  const varY = Math.max(0, sumYY / area - cy * cy);
  const covXY = sumXY / area - cx * cy;

  const trace = varX + varY;
  const disc = Math.sqrt(Math.max(0, (varX - varY) * (varX - varY) + 4 * covXY * covXY));
  const lambda1 = 0.5 * (trace + disc);
  const lambda2 = 0.5 * (trace - disc);
  const majorLen = Math.sqrt(Math.max(0.25, lambda1));
  const minorLen = Math.sqrt(Math.max(0.25, lambda2));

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

  // Positive = top leans right (clockwise tilt), so rotating by -tiltDeg aligns vertically
  const tiltDeg = (Math.atan2(-vx, vy) * 180) / Math.PI;
  return { tiltDeg, aspect: majorLen / Math.max(1, minorLen) };
}

function buildCenteredPartDataUrl(srcCanvas, x0, x1, y0, y1, pivotX, straightDeg = 0, pivotAtTop = false) {
  const cw = Math.max(1, x1 - x0 + 1);
  const ch = Math.max(1, y1 - y0 + 1);

  let work = document.createElement('canvas');
  work.width = cw;
  work.height = ch;
  const wctx = work.getContext('2d');
  if (!wctx) return null;
  wctx.drawImage(srcCanvas, x0, y0, cw, ch, 0, 0, cw, ch);

  if (Math.abs(straightDeg) >= 3 && Math.abs(straightDeg) <= 32) {
    const rad = (-straightDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rw = Math.ceil(cw * cos + ch * sin) + 4;
    const rh = Math.ceil(cw * sin + ch * cos) + 4;
    const rot = document.createElement('canvas');
    rot.width = rw;
    rot.height = rh;
    const rctx = rot.getContext('2d');
    if (rctx) {
      rctx.translate(rw / 2, rh / 2);
      rctx.rotate(rad);
      rctx.drawImage(work, -cw / 2, -ch / 2);
      work = rot;
    }
  }

  const ww = work.width;
  const wh = work.height;
  const data = work.getContext('2d').getImageData(0, 0, ww, wh).data;
  let minX = ww;
  let maxX = -1;
  let minY = wh;
  let maxY = -1;
  for (let y = 0; y < wh; y++) {
    const row = y * ww * 4;
    for (let x = 0; x < ww; x++) {
      if (data[row + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { url: work.toDataURL('image/png'), width: ww, height: wh };
  }

  // Re-measure pivot at bottom join (chain) or top bail (pendant) of rotated crop
  let localPivotX = pivotX - x0;
  if (Math.abs(straightDeg) >= 3 && Math.abs(straightDeg) <= 32) {
    const bandRows = Math.max(3, Math.floor((maxY - minY) * 0.15));
    const joinStart = pivotAtTop ? minY : Math.max(minY, maxY - bandRows);
    const joinEnd = pivotAtTop ? Math.min(maxY, minY + bandRows) : maxY;
    let jSumX = 0;
    let jWeight = 0;
    for (let y = joinStart; y <= joinEnd; y++) {
      const row = y * ww * 4;
      for (let x = minX; x <= maxX; x++) {
        const a = data[row + x * 4 + 3];
        if (a > 20) {
          jSumX += x * a;
          jWeight += a;
        }
      }
    }
    localPivotX = jWeight > 0 ? jSumX / jWeight : (minX + maxX) * 0.5;
  }
  const clampedPivot = Math.min(maxX, Math.max(minX, localPivotX));
  const padX = Math.max(2, Math.round((maxX - minX + 1) * 0.04));
  const halfOutW = Math.max(clampedPivot - minX, maxX - clampedPivot) + padX;
  const outW = Math.max(1, Math.ceil(halfOutW * 2));
  const outH = maxY - minY + 1;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return null;
  octx.drawImage(work, Math.round(outW * 0.5 - clampedPivot), -minY);
  return { url: out.toDataURL('image/png'), width: outW, height: outH };
}

/**
 * Splits a Maang Tikka image into its upper head-chain and lower forehead pendant,
 * automatically straightening tilted product shots and aligning chain/pendant centers
 * so live try-on seats the pendant straight down the forehead and the chain along
 * the hair parting.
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

        // Draw high-res working canvas & clean opaque background if present
        const workScale = Math.min(1, 640 / Math.max(natW, natH));
        const srcW = Math.max(32, Math.round(natW * workScale));
        const srcH = Math.max(32, Math.round(natH * workScale));
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = srcW;
        srcCanvas.height = srcH;
        const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
        if (!sctx) {
          maangTikkaCache.delete(imageUrl);
          return null;
        }
        sctx.drawImage(img, 0, 0, srcW, srcH);

        const srcImgData = sctx.getImageData(0, 0, srcW, srcH);
        const fgInfo = getForegroundInfo(srcImgData.data, srcW, srcH);
        if (!fgInfo.hasAlphaBg && fgInfo.bg) {
          const d = srcImgData.data;
          for (let i = 0; i < d.length; i += 4) {
            const dist =
              Math.abs(d[i] - fgInfo.bg.bgR) +
              Math.abs(d[i + 1] - fgInfo.bg.bgG) +
              Math.abs(d[i + 2] - fgInfo.bg.bgB);
            if (dist <= 30) d[i + 3] = 0;
            else if (dist < 54) d[i + 3] = Math.round(d[i + 3] * ((dist - 30) / 24));
          }
          sctx.putImageData(srcImgData, 0, 0);
        }

        const isFgAlpha = (buf, idx) => buf[idx + 3] > 24;
        const { tiltDeg, aspect } = measureMajorTiltFromVertical(
          srcImgData.data,
          srcW,
          srcH,
          isFgAlpha
        );

        // Straighten tilted product photography (e.g. diagonal 35-45 deg flat-lay shots)
        let upright = srcCanvas;
        if (aspect >= 1.24 && Math.abs(tiltDeg) >= 4) {
          const rad = (-tiltDeg * Math.PI) / 180;
          const cos = Math.abs(Math.cos(rad));
          const sin = Math.abs(Math.sin(rad));
          const rw = Math.ceil(srcW * cos + srcH * sin) + 8;
          const rh = Math.ceil(srcW * sin + srcH * cos) + 8;
          const rot = document.createElement('canvas');
          rot.width = rw;
          rot.height = rh;
          const rctx = rot.getContext('2d', { willReadFrequently: true });
          if (rctx) {
            rctx.translate(rw / 2, rh / 2);
            rctx.rotate(rad);
            rctx.drawImage(srcCanvas, -srcW / 2, -srcH / 2);
            upright = rot;
          }
        }

        // Check orientation: narrow head-chain must be on TOP and wider pendant at BOTTOM
        const checkMass = (c) => {
          const cw = c.width;
          const ch = c.height;
          const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cw, ch).data;
          let minY = ch;
          let maxY = -1;
          for (let y = 0; y < ch; y++) {
            for (let x = 0; x < cw; x++) {
              if (d[(y * cw + x) * 4 + 3] > 24) {
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxY <= minY) return false;
          const span = maxY - minY + 1;
          let topCount = 0;
          let botCount = 0;
          for (let y = minY; y <= minY + Math.floor(span * 0.3); y++) {
            for (let x = 0; x < cw; x++) if (d[(y * cw + x) * 4 + 3] > 24) topCount++;
          }
          for (let y = maxY - Math.floor(span * 0.3); y <= maxY; y++) {
            for (let x = 0; x < cw; x++) if (d[(y * cw + x) * 4 + 3] > 24) botCount++;
          }
          return topCount > botCount * 1.25;
        };

        if (checkMass(upright)) {
          const flipped = document.createElement('canvas');
          flipped.width = upright.width;
          flipped.height = upright.height;
          const fctx = flipped.getContext('2d');
          fctx.translate(flipped.width / 2, flipped.height / 2);
          fctx.rotate(Math.PI);
          fctx.drawImage(upright, -upright.width / 2, -upright.height / 2);
          upright = flipped;
        }

        const uw = upright.width;
        const uh = upright.height;
        const uData = upright.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, uw, uh).data;

        const rowSpans = new Int32Array(uh);
        const rowMinX = new Int32Array(uh).fill(uw);
        const rowMaxX = new Int32Array(uh).fill(-1);

        for (let y = 0; y < uh; y++) {
          const rowOff = y * uw * 4;
          let minX = uw;
          let maxX = -1;
          for (let x = 0; x < uw; x++) {
            if (uData[rowOff + x * 4 + 3] > 24) {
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
          let bx0 = uw;
          let bx1 = -1;
          for (let y = yStart; y <= yEnd; y++) {
            if (rowMaxX[y] >= rowMinX[y]) {
              if (rowMinX[y] < bx0) bx0 = rowMinX[y];
              if (rowMaxX[y] > bx1) bx1 = rowMaxX[y];
            }
          }
          return bx1 >= bx0 ? [bx0, bx1] : [0, uw - 1];
        };

        const bandMeanX = (y0, y1) => {
          let sumX = 0;
          let weight = 0;
          for (let y = y0; y <= y1; y++) {
            const off = y * uw * 4;
            for (let x = 0; x < uw; x++) {
              const a = uData[off + x * 4 + 3];
              if (a > 24) {
                sumX += x * a;
                weight += a;
              }
            }
          }
          return weight > 0 ? sumX / weight : uw * 0.5;
        };

        const straightenChainSection = () => {
          const chRows = splitRow - minRow + 1;
          if (chRows <= 2) return null;

          const rowCenters = new Float32Array(chRows);
          const hasRow = new Uint8Array(chRows);
          let maxLocalSpan = 8;

          for (let i = 0; i < chRows; i++) {
            const y = minRow + i;
            if (rowMaxX[y] >= rowMinX[y]) {
              let sx = 0;
              let sw = 0;
              const off = y * uw * 4;
              for (let x = rowMinX[y]; x <= rowMaxX[y]; x++) {
                const a = uData[off + x * 4 + 3];
                if (a > 24) {
                  sx += x * a;
                  sw += a;
                }
              }
              if (sw > 0) {
                rowCenters[i] = sx / sw;
                hasRow[i] = 1;
                maxLocalSpan = Math.max(maxLocalSpan, rowMaxX[y] - rowMinX[y] + 1);
              }
            }
          }

          // Interpolate missing rows and smooth row midpoints so S-curved chains straighten cleanly
          let lastValid = -1;
          for (let i = 0; i < chRows; i++) {
            if (hasRow[i]) {
              if (lastValid >= 0 && i - lastValid > 1) {
                const gap = i - lastValid;
                for (let g = 1; g < gap; g++) {
                  rowCenters[lastValid + g] =
                    rowCenters[lastValid] + ((rowCenters[i] - rowCenters[lastValid]) * g) / gap;
                  hasRow[lastValid + g] = 1;
                }
              } else if (lastValid === -1) {
                for (let g = 0; g < i; g++) rowCenters[g] = rowCenters[i];
              }
              lastValid = i;
            }
          }
          if (lastValid === -1) return null;
          for (let g = lastValid + 1; g < chRows; g++) rowCenters[g] = rowCenters[lastValid];

          const smoothCenters = new Float32Array(chRows);
          const smoothRadius = 3;
          for (let i = 0; i < chRows; i++) {
            let sum = 0;
            let cnt = 0;
            for (let k = -smoothRadius; k <= smoothRadius; k++) {
              const idx = Math.min(chRows - 1, Math.max(0, i + k));
              sum += rowCenters[idx];
              cnt++;
            }
            smoothCenters[i] = sum / cnt;
          }

          const outW = Math.min(uw, Math.max(18, Math.ceil(maxLocalSpan + 10)));
          const outH = chRows + 4;
          const outCanvas = document.createElement('canvas');
          outCanvas.width = outW;
          outCanvas.height = outH;
          const octx = outCanvas.getContext('2d');
          if (!octx) return null;

          const destCenterX = outW * 0.5;
          for (let i = 0; i < chRows; i++) {
            const y = minRow + i;
            if (rowMaxX[y] < rowMinX[y]) continue;
            const span = rowMaxX[y] - rowMinX[y] + 1;
            const dx = destCenterX - smoothCenters[i];
            octx.drawImage(
              upright,
              rowMinX[y],
              y,
              span,
              1,
              rowMinX[y] + dx,
              i + 2,
              span,
              1
            );
          }

          return {
            url: outCanvas.toDataURL('image/png'),
            width: outW,
            height: outH,
          };
        };

        const [cx0, cx1] = rangeBounds(minRow, splitRow);
        const [px0, px1] = rangeBounds(splitRow, maxRow);

        const chainH = Math.max(1, splitRow - minRow);
        const pendantH = Math.max(1, maxRow - splitRow);
        const chainJoinX = bandMeanX(
          Math.max(minRow, splitRow - Math.max(4, Math.floor(chainH * 0.16))),
          splitRow
        );
        const pendantTopX = bandMeanX(
          splitRow,
          Math.min(maxRow, splitRow + Math.max(4, Math.floor(pendantH * 0.14)))
        );
        const pendantBotX = bandMeanX(
          Math.min(maxRow, splitRow + Math.floor(pendantH * 0.35)),
          maxRow
        );
        const pendantDy = Math.max(1, pendantH * 0.55);
        const pendantSkewDeg = (Math.atan2(-(pendantBotX - pendantTopX), pendantDy) * 180) / Math.PI;
        const pendantAdjustDeg =
          Math.abs(pendantSkewDeg) >= 3 && Math.abs(pendantSkewDeg) <= 32
            ? pendantSkewDeg
            : 0;

        const chainTilt = measureMajorTiltFromVertical(uData, uw, uh, isFgAlpha, minRow, splitRow);

        const chain =
          straightenChainSection() ||
          buildCenteredPartDataUrl(
            upright,
            cx0,
            cx1,
            minRow,
            splitRow,
            chainJoinX,
            chainTilt.aspect >= 1.4 ? chainTilt.tiltDeg : 0
          );
        const pendant = buildCenteredPartDataUrl(
          upright,
          px0,
          px1,
          splitRow,
          maxRow,
          pendantTopX,
          pendantAdjustDeg,
          true
        );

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
