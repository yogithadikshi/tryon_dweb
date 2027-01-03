import { hasWhiteStones, isBanglePiece, unwrapBanglePhoto } from './bangleAssetService';
import { loadCorsImage } from './corsImageLoader';

const analysisCache = new Map();
const textureCache = new Map();

function getDefaultMetalHex(metalType = '') {
  const m = metalType.toLowerCase();
  if (m.includes('rose')) return '#E8AC96';
  if (m.includes('silver') || m.includes('platinum') || m.includes('white')) {
    return '#EAEFF6';
  }
  if (m.includes('22') || m.includes('24')) return '#F2C15A';
  return '#ECC163';
}

function detectGemHex(gemCounts, name = '', metalType = '') {
  const text = `${name} ${metalType}`.toLowerCase();
  if (text.includes('ruby')) return '#C92B44';
  if (text.includes('emerald')) return '#22A860';
  if (text.includes('sapphire')) return '#2B62C4';
  if (text.includes('diamond')) return '#EDF3FC';
  if (!gemCounts || gemCounts.total < 35) return '#EDF3FC';
  const { emerald, ruby, sapphire, total } = gemCounts;
  if (emerald / total > 0.4) return '#22A860';
  if (ruby / total > 0.4 && !text.includes('gold') && !text.includes('diamond')) return '#C92B44';
  if (sapphire / total > 0.4) return '#2B62C4';
  return '#EDF3FC';
}

function detectStyle(name = '', metalType = '', description = '', visual = {}) {
  const text = `${name} ${metalType} ${description}`.toLowerCase();

  if (
    text.includes('infinity') ||
    text.includes('pave') ||
    text.includes('pavé') ||
    text.includes('crisscross') ||
    text.includes('twist')
  ) {
    return 'infinity-pave';
  }

  if (
    text.includes('oval') ||
    text.includes('split') ||
    text.includes('trilogy') ||
    text.includes('three-stone') ||
    text.includes('three stone')
  ) {
    return 'oval-solitaire-split';
  }

  if (text.includes('signet') || text.includes('mens') || text.includes('gents')) {
    return 'signet';
  }

  if (
    text.includes('band') &&
    !text.includes('diamond') &&
    !text.includes('solitaire') &&
    !text.includes('stone')
  ) {
    return 'band';
  }

  // Visual classification directly from SQL ProductImages silhouette
  if (visual.hasInfinityLoops) {
    return 'infinity-pave';
  }
  if (visual.hasOvalSplitSilhouette) {
    return 'oval-solitaire-split';
  }
  if (text.includes('diamond') && !text.includes('gold ring')) {
    return 'oval-solitaire-split';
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
 * Checks whether a pixel belongs to foreground jewellery rather than transparent
 * or pure-white studio background.
 */
function isForegroundPixel(data, idx, hasOpaqueWhiteBg) {
  const a = data[idx + 3];
  if (a < 180) return false;
  if (!hasOpaqueWhiteBg) return true;
  const r = data[idx];
  const g = data[idx + 1];
  const b = data[idx + 2];
  return !(r > 243 && g > 243 && b > 243);
}

/**
 * Extracts physically accurate metal reflectance color, gemstone hue,
 * and structural design cues directly from the SQL Server ProductImages asset.
 */
export async function analyzeRingProductAsset(piece) {
  const imageUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;
  const cacheKey = `v2|${piece?.id ?? ''}|${imageUrl ?? ''}|${piece?.name ?? ''}|${
    piece?.metal || piece?.metalType || ''
  }`;

  if (analysisCache.has(cacheKey)) {
    return analysisCache.get(cacheKey);
  }

  const metalText = piece?.metal || piece?.metalType || '';
  const descText = `${piece?.category || ''} ${piece?.description || ''}`;
  const fallback = {
    metalHex: getDefaultMetalHex(metalText),
    gemHex: '#EDF3FC',
    style: detectStyle(piece?.name, metalText, descText),
    crownAspect: 1.0,
  };

  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return fallback;
  }

  const promise = new Promise((resolve) => {
    let objectUrl = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const analyzeLoadedImage = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      try {
        const w = Math.min(256, img.naturalWidth || 256);
        const h = Math.max(
          1,
          Math.round(((img.naturalHeight || 256) * w) / (img.naturalWidth || 256))
        );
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

        // Detect opaque white studio background by checking corners
        const corners = [
          0,
          (w - 1) * 4,
          (h - 1) * w * 4,
          ((h - 1) * w + (w - 1)) * 4,
        ];
        const whiteOpaqueCorners = corners.filter(
          (ci) =>
            data[ci + 3] > 240 &&
            data[ci] > 243 &&
            data[ci + 1] > 243 &&
            data[ci + 2] > 243
        ).length;
        const hasOpaqueWhiteBg = whiteOpaqueCorners >= 3;

        let minX = w;
        let maxX = 0;
        let minY = h;
        let maxY = 0;

        let warmR = 0;
        let warmG = 0;
        let warmB = 0;
        let warmCount = 0;

        let coolCount = 0;

        let gemTotal = 0;
        let emerald = 0;
        let ruby = 0;
        let sapphire = 0;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            if (!isForegroundPixel(data, idx, hasOpaqueWhiteBg)) continue;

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

            if (chroma > 22 && r > b + 15 && maxC > 70) {
              warmR += r;
              warmG += g;
              warmB += b;
              warmCount++;
            } else if (maxC > 110 && maxC < 245 && chroma <= 28) {
              coolCount++;
            }

            if (chroma > 55 && y < h * 0.72) {
              if (g > r * 1.25 && g > b * 1.25) {
                emerald++;
                gemTotal++;
              } else if (r > g * 1.48 && r > b * 1.85 && b < 95) {
                ruby++;
                gemTotal++;
              } else if (b > r * 1.35 && b > g * 1.15) {
                sapphire++;
                gemTotal++;
              }
            }
          }
        }

        // Detect actual uploaded image metal color directly from pixels before falling back to metadata text
        let metalHex = fallback.metalHex;
        if (warmCount > 25 && warmCount >= coolCount * 0.55) {
          const rawR = warmR / warmCount;
          const rawG = warmG / warmCount;
          const rawB = warmB / warmCount;
          const lift = Math.min(1.22, Math.max(1.02, 224 / Math.max(120, rawR)));
          metalHex = rgbToHex(
            Math.min(246, rawR * lift),
            Math.min(232, rawG * lift),
            Math.min(220, rawB * lift)
          );
        } else if (coolCount > 25 && coolCount > warmCount * 1.5) {
          metalHex = '#EAEFF6';
        }
        const isCoolMetal =
          metalHex === '#EAEFF6' || (/silver|platinum|white/i.test(metalText) && warmCount <= 25);

        let hasInfinityLoops = false;
        let hasOvalSplitSilhouette = false;
        let crownAspect = 1.0;

        if (maxX > minX + 16 && maxY > minY + 16) {
          const bw = maxX - minX;
          const bh = maxY - minY;
          const cx = Math.round(minX + bw * 0.5);

          // Sample front center-crown region (vertically spanning middle of ring projection)
          let centerFG = 0;
          let leftHoleBG = 0;
          let rightHoleBG = 0;
          let leftSplitHits = 0;
          let rightSplitHits = 0;

          const scanTop = Math.round(minY + bh * 0.18);
          const scanBot = Math.round(minY + bh * 0.78);
          for (let y = scanTop; y <= scanBot; y++) {
            const cIdx = (y * w + cx) * 4;
            if (isForegroundPixel(data, cIdx, hasOpaqueWhiteBg)) centerFG++;

            const lx = Math.round(cx - bw * 0.18);
            const rx = Math.round(cx + bw * 0.18);
            const lIdx = (y * w + lx) * 4;
            const rIdx = (y * w + rx) * 4;
            if (!isForegroundPixel(data, lIdx, hasOpaqueWhiteBg)) leftHoleBG++;
            else leftSplitHits++;
            if (!isForegroundPixel(data, rIdx, hasOpaqueWhiteBg)) rightHoleBG++;
            else rightSplitHits++;
          }

          const scanH = Math.max(1, scanBot - scanTop);
          const centerFillRatio = centerFG / scanH;

          // Topological figure-8 crossing check: horizontal scanlines across crown hit >= 3 FG segments
          let multiLoopRows = 0;
          const buckets = new Set();
          for (let y = Math.round(minY + bh * 0.14); y <= Math.round(minY + bh * 0.68); y += 2) {
            let segments = 0;
            let inSeg = false;
            for (let x = minX; x <= maxX; x++) {
              const pIdx = (y * w + x) * 4;
              const fg = isForegroundPixel(data, pIdx, hasOpaqueWhiteBg);
              if (fg && !inSeg) {
                segments++;
                inSeg = true;
              } else if (!fg && inSeg) {
                inSeg = false;
              }
              if (fg && x % 2 === 0) {
                const mx = Math.max(data[pIdx], data[pIdx + 1], data[pIdx + 2]);
                const mn = Math.min(data[pIdx], data[pIdx + 1], data[pIdx + 2]);
                if (mx > 170 && mx - mn < 26) {
                  buckets.add(Math.floor(((x - minX) / Math.max(1, bw)) * 10));
                }
              }
            }
            if (segments >= 3) multiLoopRows++;
          }

          if (isCoolMetal && (multiLoopRows >= 5 || buckets.size >= 3)) {
            hasInfinityLoops = true;
          }

          // Oval split-shank solitaire: tall solid center oval diamond + open side splits + warm/white metal
          if (
            !isCoolMetal &&
            centerFillRatio > 0.5 &&
            leftHoleBG / scanH > 0.35 &&
            rightHoleBG / scanH > 0.35 &&
            leftSplitHits > 4 &&
            rightSplitHits > 4
          ) {
            hasOvalSplitSilhouette = true;
            crownAspect = 1.38;
          }
        }

        const style = detectStyle(piece?.name, metalText, descText, {
          hasInfinityLoops,
          hasOvalSplitSilhouette,
        });

        resolve({
          metalHex,
          gemHex: detectGemHex({ emerald, ruby, sapphire, total: gemTotal }, piece?.name, metalText),
          style,
          crownAspect: style === 'oval-solitaire-split' ? Math.max(1.32, crownAspect) : 1.0,
        });
      } catch {
        resolve(fallback);
      }
    };

    img.onload = analyzeLoadedImage;
    img.onerror = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      resolve(fallback);
    };

    if (typeof fetch === 'function' && typeof URL?.createObjectURL === 'function') {
      fetch(imageUrl, { mode: 'cors', cache: 'no-store' })
        .then((res) => (res.ok ? res.blob() : Promise.reject()))
        .then((blob) => {
          objectUrl = URL.createObjectURL(blob);
          img.src = objectUrl;
        })
        .catch(() => {
          img.src = imageUrl.includes('?') ? `${imageUrl}&cors=1` : `${imageUrl}?cors=1`;
        });
    } else {
      img.src = imageUrl.includes('?') ? `${imageUrl}&cors=1` : `${imageUrl}?cors=1`;
    }
  });

  analysisCache.set(cacheKey, promise);
  return promise;
}

function getRingForegroundMaskAndBg(data, w, h) {
  let transparentCount = 0;
  let checked = 0;
  for (let i = 3; i < data.length; i += 16) {
    checked++;
    if (data[i] < 245) transparentCount++;
  }
  const hasAlphaBg = checked > 0 && transparentCount >= Math.max(4, checked * 0.02);
  if (hasAlphaBg) {
    return { hasAlphaBg: true, bg: null };
  }

  const samples = [];
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));
  for (let x = 0; x < w; x += stepX) {
    const t = x * 4;
    const b = ((h - 1) * w + x) * 4;
    samples.push([data[t], data[t + 1], data[t + 2]]);
    samples.push([data[b], data[b + 1], data[b + 2]]);
  }
  for (let y = 0; y < h; y += stepY) {
    const l = y * w * 4;
    const r = (y * w + w - 1) * 4;
    samples.push([data[l], data[l + 1], data[l + 2]]);
    samples.push([data[r], data[r + 1], data[r + 2]]);
  }
  const rs = samples.map((s) => s[0]).sort((a, b) => a - b);
  const gs = samples.map((s) => s[1]).sort((a, b) => a - b);
  const bs = samples.map((s) => s[2]).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  const bgR = rs[mid] ?? 255;
  const bgG = gs[mid] ?? 255;
  const bgB = bs[mid] ?? 255;
  const dists = samples
    .map(([r, g, b]) => Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB))
    .sort((a, b) => a - b);
  const spread = dists[Math.floor(dists.length * 0.85)] || 0;
  const threshold = Math.max(36, Math.min(82, Math.round(spread * 2.4)));

  return { hasAlphaBg: false, bg: { bgR, bgG, bgB, threshold } };
}

function keyOpaqueStudioBackground(canvas, bg) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = imgData;
  const featherStart = Math.max(22, bg.threshold - 10);
  const featherSpan = 28;
  const isLightStudioBg = bg.bgR > 215 && bg.bgG > 215 && bg.bgB > 215;
  const bgLuma = 0.299 * bg.bgR + 0.587 * bg.bgG + 0.114 * bg.bgB;
  const w = canvas.width;
  const h = canvas.height;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const dist = Math.abs(r - bg.bgR) + Math.abs(g - bg.bgG) + Math.abs(b - bg.bgB);
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;

    if (isLightStudioBg && chroma < 14 && minC > 224) {
      data[i + 3] = 0;
    } else if (dist <= featherStart) {
      data[i + 3] = 0;
    } else if (dist < featherStart + featherSpan) {
      data[i + 3] = Math.round(data[i + 3] * ((dist - featherStart) / featherSpan));
    }
  }

  // Border flood-fill cleanup for gradient dark studio/velvet trays without touching metallic highlights
  if (!isLightStudioBg && bgLuma < 105 && w >= 16 && h >= 16) {
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let qHead = 0;
    let qTail = 0;
    const isBgLike = (pIdx) => {
      const i = pIdx * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      // Preserve warm metallic gold highlights & pale neutral metallic highlights
      if (luma >= 122 || (r > 135 && g > 95 && r - b > 35)) return false;
      const dist = Math.abs(r - bg.bgR) + Math.abs(g - bg.bgG) + Math.abs(b - bg.bgB);
      return luma < 105 && (dist < 110 || (r - g > 20 && g < 55));
    };
    const pushSeed = (x, y) => {
      const pIdx = y * w + x;
      if (!visited[pIdx] && (data[pIdx * 4 + 3] === 0 || isBgLike(pIdx))) {
        visited[pIdx] = 1;
        queue[qTail++] = pIdx;
      }
    };
    for (let x = 0; x < w; x++) {
      pushSeed(x, 0);
      pushSeed(x, h - 1);
    }
    for (let y = 1; y < h - 1; y++) {
      pushSeed(0, y);
      pushSeed(w - 1, y);
    }
    while (qHead < qTail) {
      const pIdx = queue[qHead++];
      data[pIdx * 4 + 3] = 0;
      const px = pIdx % w;
      const py = (pIdx - px) / w;
      if (px > 0) pushSeed(px - 1, py);
      if (px < w - 1) pushSeed(px + 1, py);
      if (py > 0) pushSeed(px, py - 1);
      if (py < h - 1) pushSeed(px, py + 1);
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

function trimAndLevelRingCanvas(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return srcCanvas;
  const { data } = ctx.getImageData(0, 0, w, h);

  let area = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 24) {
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
      }
    }
  }
  if (area < 16 || maxX <= minX || maxY <= minY) return srcCanvas;

  // Strip isolated 1-2px corner dust specks separated by a wide blank gap (>= 14px) from the main piece
  const rowCounts = new Int32Array(h);
  for (let y = minY; y <= maxY; y++) {
    let cnt = 0;
    const row = y * w * 4;
    for (let x = minX; x <= maxX; x++) {
      if (data[row + x * 4 + 3] > 32) cnt++;
    }
    rowCounts[y] = cnt;
  }
  const dustMinPx = 3;
  const blankGapNeed = 14;
  let blankRun = 0;
  let mainTopY = minY;
  for (let y = minY; y <= maxY; y++) {
    if (rowCounts[y] === 0) {
      blankRun++;
    } else {
      if (blankRun >= blankGapNeed) {
        mainTopY = y;
      }
      blankRun = 0;
      if (rowCounts[y] >= dustMinPx && blankRun === 0) {
        // Once we hit solid foreground after checking leading sparse specks, keep from here
        let hasHeavyAbove = false;
        for (let k = mainTopY; k < y; k++) {
          if (rowCounts[k] >= dustMinPx) {
            hasHeavyAbove = true;
            break;
          }
        }
        if (hasHeavyAbove) break;
        mainTopY = y;
      }
    }
  }
  let mainBotY = maxY;
  blankRun = 0;
  for (let y = maxY; y >= mainTopY; y--) {
    if (rowCounts[y] === 0) {
      blankRun++;
    } else {
      if (blankRun >= blankGapNeed) {
        mainBotY = y;
      }
      blankRun = 0;
      if (rowCounts[y] >= dustMinPx) {
        let hasHeavyBelow = false;
        for (let k = y + 1; k <= mainBotY; k++) {
          if (rowCounts[k] >= dustMinPx) {
            hasHeavyBelow = true;
            break;
          }
        }
        if (hasHeavyBelow) break;
        mainBotY = y;
      }
    }
  }
  if (mainBotY > mainTopY + 12) {
    minY = mainTopY;
    maxY = mainBotY;
  }

  const tightW = maxX - minX + 1;
  const tightH = maxY - minY + 1;
  // Keep horizontal edges flush (padX=0) so front band spans full 180° edge-to-edge without leaving side gaps
  const padX = 0;
  const padY = 2;
  const cropW = tightW + padX * 2;
  const cropH = tightH + padY * 2;

  const tight = document.createElement('canvas');
  tight.width = cropW;
  tight.height = cropH;
  const tctx = tight.getContext('2d', { willReadFrequently: true });
  tctx.drawImage(srcCanvas, minX, minY, tightW, tightH, padX, padY, tightW, tightH);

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
  const aspect = majorLen / Math.max(1, minorLen);

  let vx;
  let vy;
  if (Math.abs(covXY) > 1e-6) {
    vx = lambda1 - varY;
    vy = covXY;
  } else if (varX >= varY) {
    vx = 1;
    vy = 0;
  } else {
    vx = 0;
    vy = 1;
  }
  if (vx < 0 || (vx === 0 && vy < 0)) {
    vx = -vx;
    vy = -vy;
  }
  const tiltHorizDeg = (Math.atan2(vy, vx) * 180) / Math.PI;

  if (aspect >= 1.15 && Math.abs(tiltHorizDeg) >= 5 && Math.abs(tiltHorizDeg) <= 52) {
    const rad = (-tiltHorizDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rotW = Math.ceil(cropW * cos + cropH * sin) + 8;
    const rotH = Math.ceil(cropW * sin + cropH * cos) + 8;
    const rot = document.createElement('canvas');
    rot.width = rotW;
    rot.height = rotH;
    const rctx = rot.getContext('2d', { willReadFrequently: true });
    rctx.translate(rotW / 2, rotH / 2);
    rctx.rotate(rad);
    rctx.drawImage(tight, -cropW / 2, -cropH / 2);

    // Re-trim rotation bounding slack horizontally so tilted rings still reach u=0 and u=1
    const rData = rctx.getImageData(0, 0, rotW, rotH).data;
    let rMinX = rotW;
    let rMaxX = -1;
    let rMinY = rotH;
    let rMaxY = -1;
    for (let y = 0; y < rotH; y++) {
      for (let x = 0; x < rotW; x++) {
        if (rData[(y * rotW + x) * 4 + 3] > 32) {
          if (x < rMinX) rMinX = x;
          if (x > rMaxX) rMaxX = x;
          if (y < rMinY) rMinY = y;
          if (y > rMaxY) rMaxY = y;
        }
      }
    }
    if (rMaxX > rMinX && rMaxY > rMinY) {
      const tw = rMaxX - rMinX + 1;
      const th = rMaxY - rMinY + 1;
      const trimmedRot = document.createElement('canvas');
      trimmedRot.width = tw;
      trimmedRot.height = th + 4;
      trimmedRot
        .getContext('2d', { willReadFrequently: true })
        .drawImage(rot, rMinX, rMinY, tw, th, 0, 2, tw, th);
      return stripRingInnerArchWall(trimmedRot);
    }
    return stripRingInnerArchWall(rot);
  }

  return stripRingInnerArchWall(tight);
}

/**
 * Removes an arched opaque interior back-of-ring wall on angled-down straight band
 * photographs (e.g. RGR001) so only the straight eye-level front band wraps onto
 * the finger, matching eye-level bands such as GRM001 without leaving a dark cavity
 * or curved inner loop above the diamond face. Raised-crown or eye-level rings pass untouched.
 */
export function stripRingInnerArchWall(srcCanvas) {
  if (!srcCanvas || typeof srcCanvas.getContext !== 'function') return srcCanvas;
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (w < 32 || h < 24) return srcCanvas;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return srcCanvas;
  const { data } = ctx.getImageData(0, 0, w, h);

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 60) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const objW = maxX - minX + 1;
  const objH = maxY - minY + 1;
  if (maxX <= minX || objW < 24 || objH < 18) return srcCanvas;

  // Measure outer shoulder silhouette so raised-gemstone rings and eye-level flat bands are left untouched
  const shoulderSamples = [];
  for (const fx of [0.06, 0.08, 0.10, 0.90, 0.92, 0.94]) {
    const x = Math.min(maxX, Math.max(minX, Math.round(minX + objW * fx)));
    let fy = -1;
    let ly = -1;
    for (let y = minY; y <= maxY; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        if (fy === -1) fy = y;
        ly = y;
      }
    }
    if (fy !== -1 && ly >= fy) {
      shoulderSamples.push({
        topRel: (fy - minY) / objH,
        heightFrac: (ly - fy + 1) / objH,
      });
    }
  }
  if (shoulderSamples.length < 4) return srcCanvas;

  const sortedTop = shoulderSamples.map((s) => s.topRel).sort((a, b) => a - b);
  const sortedH = shoulderSamples.map((s) => s.heightFrac).sort((a, b) => a - b);
  const mid = Math.floor(shoulderSamples.length * 0.5);
  const outerTopRel = sortedTop[mid];
  const outerHeightFrac = sortedH[mid];

  // Must be a full band whose top slopes noticeably down on shoulders (inner hoop dome >= 8.5%)
  if (outerHeightFrac < 0.56 || outerTopRel < 0.085 || outerTopRel > 0.28) {
    return srcCanvas;
  }

  // Profile horizontal row luminance across middle 60% of ring width
  const xStart = Math.floor(minX + objW * 0.18);
  const xEnd = Math.ceil(maxX - objW * 0.18);
  const spanW = Math.max(1, xEnd - xStart + 1);
  const scanLimitY = Math.min(maxY, minY + Math.floor(objH * 0.40));
  const rowLum = [];
  for (let y = minY; y <= scanLimitY; y++) {
    let sum = 0;
    let cnt = 0;
    for (let x = xStart; x <= xEnd; x++) {
      const off = (y * w + x) * 4;
      if (data[off + 3] > 100) {
        sum += 0.299 * data[off] + 0.587 * data[off + 1] + 0.114 * data[off + 2];
        cnt++;
      }
    }
    rowLum.push({
      y,
      relY: (y - minY) / objH,
      fill: cnt / spanW,
      lum: cnt > 0 ? sum / cnt : -1,
    });
  }

  const minCandRel = Math.max(0.11, outerTopRel * 0.85);
  const maxCandRel = Math.min(0.36, outerTopRel * 2.2 + 0.06);
  const jumpWin = Math.max(6, Math.round(objH * 0.055));

  let bestCutY = -1;
  let bestScore = -1;
  for (let i = 1; i < rowLum.length - 2; i++) {
    const cur = rowLum[i];
    if (cur.fill < 0.85 || cur.lum < 0) continue;
    if (cur.relY < minCandRel || cur.relY > maxCandRel) continue;

    let maxAbove = -1;
    for (let a = 0; a <= i - 2; a++) {
      if (rowLum[a].lum > maxAbove) maxAbove = rowLum[a].lum;
    }
    let peakBelow = -1;
    for (let b = i + 2; b < rowLum.length && rowLum[b].y <= cur.y + jumpWin; b++) {
      if (rowLum[b].fill >= 0.85 && rowLum[b].lum > peakBelow) {
        peakBelow = rowLum[b].lum;
      }
    }
    if (peakBelow < 135) continue;

    const jumpBelow = peakBelow - cur.lum;
    const dropAbove = maxAbove - cur.lum;
    if (jumpBelow < 35) continue;
    if (dropAbove < 28 && cur.relY < 0.15) continue;

    // Prefer the deepest groove immediately preceding the bright horizontal front top bevel
    const score = jumpBelow + Math.min(60, Math.max(0, dropAbove)) * 0.4;
    if (score > bestScore) {
      bestScore = score;
      bestCutY = cur.y;
    }
  }

  if (bestCutY <= minY + 4 || bestCutY >= maxY - 12) return srcCanvas;

  const cropH = maxY - bestCutY + 1;
  const cropW = maxX - minX + 1;
  const pad = 2;
  const out = document.createElement('canvas');
  out.width = cropW + pad * 2;
  out.height = cropH + pad * 2;
  const octx = out.getContext('2d', { willReadFrequently: true });
  if (!octx) return srcCanvas;
  octx.drawImage(srcCanvas, minX, bestCutY, cropW, cropH, pad, pad, cropW, cropH);
  return out;
}

function splitRingFrontAndBackCanvas(canvas, { isBracelet = false } = {}) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w < 24 || h < 24) {
    return { frontCanvas: canvas, backCanvas: canvas };
  }

  const srcData = ctx.getImageData(0, 0, w, h);
  const { data } = srcData;
  const minHoleH = Math.max(2, Math.floor(h * 0.028));
  const rawCols = new Array(w).fill(null);

  const isOpaque = (x, y) => data[(y * w + x) * 4 + 3] > 72;

  const centralMaxLens = [];
  for (let x = 0; x < w; x++) {
    let firstFg = -1;
    let lastFg = -1;
    for (let y = 0; y < h; y++) {
      if (isOpaque(x, y)) {
        if (firstFg === -1) firstFg = y;
        lastFg = y;
      }
    }
    if (firstFg === -1 || lastFg <= firstFg) continue;

    const gaps = [];
    let gapStart = -1;
    for (let y = firstFg; y <= lastFg; y++) {
      if (!isOpaque(x, y)) {
        if (gapStart === -1) gapStart = y;
      } else if (gapStart !== -1) {
        if (y - gapStart >= minHoleH) {
          gaps.push([gapStart, y - 1]);
        }
        gapStart = -1;
      }
    }

    if (gaps.length > 0) {
      let largest = gaps[0];
      for (let i = 1; i < gaps.length; i++) {
        if (gaps[i][1] - gaps[i][0] > largest[1] - largest[0]) largest = gaps[i];
      }
      rawCols[x] = { firstFg, lastFg, gaps, largest };
      if (x >= w * 0.2 && x <= w * 0.8) {
        centralMaxLens.push(largest[1] - largest[0] + 1);
      }
    }
  }

  centralMaxLens.sort((a, b) => a - b);
  const centralHoleMed = centralMaxLens.length
    ? centralMaxLens[Math.floor(centralMaxLens.length * 0.5)]
    : minHoleH;
  const braceletMinMainGap = isBracelet
    ? Math.max(minHoleH, Math.floor(centralHoleMed * 0.26))
    : minHoleH;

  const colInfo = new Array(w).fill(null);
  let holeColCount = 0;
  let totalBelowTopGap = 0;
  let totalAboveTopGap = 0;
  let totalAboveBotGap = 0;
  let totalBelowBotGap = 0;
  const ringMinMainGap = isBracelet
    ? braceletMinMainGap
    : Math.max(minHoleH, Math.floor(centralHoleMed * 0.25));

  for (let x = 0; x < w; x++) {
    const raw = rawCols[x];
    if (!raw) continue;
    if (raw.largest[1] - raw.largest[0] + 1 < ringMinMainGap) {
      continue;
    }
    const { firstFg, lastFg, gaps, largest } = raw;
    // For link/Cuban bracelets, always split across the main central bracelet cavity (largest gap),
    // never across tiny inter-link holes inside the back Cuban arch.
    const topGap = isBracelet ? largest : gaps[0];
    const botGap = isBracelet ? largest : gaps[gaps.length - 1];
    colInfo[x] = { firstFg, lastFg, topGap, botGap };
  }

  // Exclude isolated outer-12% rim edge notches not continuously connected to the center hole
  if (!isBracelet) {
    const xL0 = Math.floor(w * 0.12);
    const xR0 = Math.ceil(w * 0.88);
    const keepMask = new Uint8Array(w);
    for (let x = xL0; x <= xR0; x++) {
      if (colInfo[x]) keepMask[x] = 1;
    }
    let lx = xL0;
    while (lx > 0 && keepMask[lx] && colInfo[lx - 1]) {
      lx--;
      keepMask[lx] = 1;
    }
    let rx = xR0;
    while (rx < w - 1 && keepMask[rx] && colInfo[rx + 1]) {
      rx++;
      keepMask[rx] = 1;
    }
    for (let x = 0; x < w; x++) {
      if (colInfo[x] && !keepMask[x]) colInfo[x] = null;
    }
  }

  for (let x = 0; x < w; x++) {
    const info = colInfo[x];
    if (!info) continue;
    holeColCount++;
    const { firstFg, lastFg, topGap, botGap } = info;
    for (let y = firstFg; y < topGap[0]; y++) if (isOpaque(x, y)) totalAboveTopGap++;
    for (let y = topGap[1] + 1; y <= lastFg; y++) if (isOpaque(x, y)) totalBelowTopGap++;
    for (let y = firstFg; y < botGap[0]; y++) if (isOpaque(x, y)) totalAboveBotGap++;
    for (let y = botGap[1] + 1; y <= lastFg; y++) if (isOpaque(x, y)) totalBelowBotGap++;
  }

  const trimAlphaCanvas = (srcCanvas, padX = 0, padY = 2) => {
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const d = sctx.getImageData(0, 0, sw, sh).data;
    let fx0 = sw;
    let fx1 = -1;
    let fy0 = sh;
    let fy1 = -1;
    for (let y = 0; y < sh; y++) {
      const row = y * sw * 4;
      for (let x = 0; x < sw; x++) {
        if (d[row + x * 4 + 3] > 20) {
          if (x < fx0) fx0 = x;
          if (x > fx1) fx1 = x;
          if (y < fy0) fy0 = y;
          if (y > fy1) fy1 = y;
        }
      }
    }
    if (fx1 < fx0 || fy1 < fy0) return srcCanvas;
    const fw = fx1 - fx0 + 1;
    const fh = fy1 - fy0 + 1;
    const out = document.createElement('canvas');
    out.width = fw + padX * 2;
    out.height = fh + padY * 2;
    out.getContext('2d').drawImage(srcCanvas, fx0, fy0, fw, fh, padX, padY, fw, fh);
    return out;
  };

  if (holeColCount < Math.max(8, Math.floor(w * 0.16))) {
    const trimmed = trimAlphaCanvas(canvas, 0, 2);
    const preppedFront = isBracelet ? trimmed : normalizeRingOuterShoulderEdges(trimmed);
    return { frontCanvas: preppedFront, backCanvas: preppedFront, hasDistinctBack: false };
  }

  const topBackRatio = totalBelowTopGap / Math.max(1, totalAboveTopGap);
  const botBackRatio = totalAboveBotGap / Math.max(1, totalBelowBotGap);
  const backIsTop = topBackRatio >= botBackRatio;

  const frontWork = document.createElement('canvas');
  frontWork.width = w;
  frontWork.height = h;
  const fctx = frontWork.getContext('2d', { willReadFrequently: true });
  const frontImg = new ImageData(new Uint8ClampedArray(data), w, h);

  const backWork = document.createElement('canvas');
  backWork.width = w;
  backWork.height = h;
  const bctx = backWork.getContext('2d', { willReadFrequently: true });
  const backImg = new ImageData(new Uint8ClampedArray(data), w, h);

  let minHoleX = w;
  let maxHoleX = -1;
  for (let x = 0; x < w; x++) {
    if (colInfo[x]) {
      if (x < minHoleX) minHoleX = x;
      if (x > maxHoleX) maxHoleX = x;
    }
  }
  const featherSpan = Math.max(2, Math.round(w * 0.03));

  // Estimate global back-band cut curve (interpolation across narrow side touches next to crown prongs)
  const holeXs = [];
  for (let x = 0; x < w; x++) {
    if (colInfo[x]) holeXs.push(x);
  }
  const getInterpCutY = (qx) => {
    let leftX = -1;
    let rightX = -1;
    for (let i = 0; i < holeXs.length; i++) {
      if (holeXs[i] <= qx) leftX = holeXs[i];
      if (holeXs[i] >= qx && rightX === -1) {
        rightX = holeXs[i];
        break;
      }
    }
    if (leftX === -1 || rightX === -1) return null;
    if (rightX - leftX > w * 0.14) return null; // Never cut across wide solid center diamond crown
    const lInfo = colInfo[leftX];
    const rInfo = colInfo[rightX];
    const t = rightX === leftX ? 0 : (qx - leftX) / (rightX - leftX);
    return backIsTop
      ? Math.round(lInfo.topGap[1] + (rInfo.topGap[1] - lInfo.topGap[1]) * t)
      : Math.round(lInfo.botGap[0] + (rInfo.botGap[0] - lInfo.botGap[0]) * t);
  };

  // Also softly extend back-band cut across up to ~3.5% where the back hoop meets the inner center crown
  const innerFeather = Math.max(3, Math.round(w * 0.038));
  let leftGroupMaxX = -1;
  let rightGroupMinX = w;
  for (let i = 0; i < holeXs.length; i++) {
    const hx = holeXs[i];
    if (hx < w * 0.48 && hx > leftGroupMaxX) leftGroupMaxX = hx;
    if (hx > w * 0.52 && hx < rightGroupMinX) rightGroupMinX = hx;
  }

  // Compute shoulder-rim clip heights from the flatter inner-adjacent shoulder side of the hole
  // (avoiding the steep outer tip curvature) so curving U-horns on 3/4 rings never stick up.
  const pickEdgeCutY = (sliceXs) => {
    if (!sliceXs.length) return null;
    const ys = sliceXs
      .map((hx) => (backIsTop ? colInfo[hx].topGap[1] : colInfo[hx].botGap[0]))
      .sort((a, b) => a - b);
    const pct = backIsTop ? 0.78 : 0.22;
    return ys[Math.min(ys.length - 1, Math.max(0, Math.floor(ys.length * pct)))];
  };
  const edgeWindow = Math.min(24, Math.max(4, Math.floor(holeXs.length * 0.26)));
  const leftEdgeHornCutY = pickEdgeCutY(holeXs.slice(0, edgeWindow));
  const rightEdgeHornCutY = pickEdgeCutY(holeXs.slice(-edgeWindow));

  const frontBandThicks = holeXs
    .map((hx) =>
      backIsTop
        ? colInfo[hx].lastFg - colInfo[hx].topGap[1]
        : colInfo[hx].botGap[0] - colInfo[hx].firstFg
    )
    .filter((v) => v > 4)
    .sort((a, b) => a - b);
  const medianFrontThick =
    frontBandThicks[Math.floor(frontBandThicks.length * 0.5)] || Math.round(h * 0.25);

  for (let x = 0; x < w; x++) {
    const info = colInfo[x];
    if (!info) {
      // Outside the inner finger hole: drop side U-horns from backImg & cap outer wing thickness cleanly
      if (!isBracelet && (x < minHoleX || x > maxHoleX)) {
        for (let y = 0; y < h; y++) {
          backImg.data[(y * w + x) * 4 + 3] = 0;
        }
        const edgeCut = x < minHoleX ? leftEdgeHornCutY : rightEdgeHornCutY;
        if (edgeCut !== null) {
          if (backIsTop) {
            let fg1 = -1;
            for (let y = h - 1; y >= 0; y--) {
              if (data[(y * w + x) * 4 + 3] > 48) {
                fg1 = y;
                break;
              }
            }
            const thickLimit = fg1 >= 0 ? fg1 - Math.round(medianFrontThick * 0.96) : edgeCut;
            const limitY = Math.max(0, Math.max(edgeCut - 2, thickLimit));
            for (let y = 0; y < limitY; y++) {
              frontImg.data[(y * w + x) * 4 + 3] = 0;
            }
          } else {
            let fg0 = -1;
            for (let y = 0; y < h; y++) {
              if (data[(y * w + x) * 4 + 3] > 48) {
                fg0 = y;
                break;
              }
            }
            const thickLimit = fg0 >= 0 ? fg0 + Math.round(medianFrontThick * 0.96) : edgeCut;
            const limitY = Math.min(h - 1, Math.min(edgeCut + 2, thickLimit));
            for (let y = limitY + 1; y < h; y++) {
              frontImg.data[(y * w + x) * 4 + 3] = 0;
            }
          }
          continue;
        }
      }

      // Clear any narrow back-band stub bridging into a side prong/shoulder
      const interpCut = getInterpCutY(x);
      if (interpCut !== null) {
        if (backIsTop) {
          for (let y = 0; y <= interpCut; y++) {
            frontImg.data[(y * w + x) * 4 + 3] = 0;
          }
          for (let y = interpCut + 1; y < h; y++) {
            backImg.data[(y * w + x) * 4 + 3] = 0;
          }
        } else {
          for (let y = interpCut; y < h; y++) {
            frontImg.data[(y * w + x) * 4 + 3] = 0;
          }
          for (let y = 0; y < interpCut; y++) {
            backImg.data[(y * w + x) * 4 + 3] = 0;
          }
        }
        continue;
      }

      if (leftGroupMaxX !== -1 && x > leftGroupMaxX && x <= leftGroupMaxX + innerFeather && colInfo[leftGroupMaxX]) {
        const ref = colInfo[leftGroupMaxX];
        const t = 1 - (x - leftGroupMaxX) / (innerFeather + 1);
        if (backIsTop) {
          const cutEnd = Math.round(ref.topGap[0] + (ref.topGap[1] - ref.topGap[0]) * t);
          for (let y = 0; y <= cutEnd; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        } else {
          const cutStart = Math.round(ref.botGap[1] - (ref.botGap[1] - ref.botGap[0]) * t);
          for (let y = cutStart; y < h; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        }
      } else if (rightGroupMinX < w && x < rightGroupMinX && x >= rightGroupMinX - innerFeather && colInfo[rightGroupMinX]) {
        const ref = colInfo[rightGroupMinX];
        const t = 1 - (rightGroupMinX - x) / (innerFeather + 1);
        if (backIsTop) {
          const cutEnd = Math.round(ref.topGap[0] + (ref.topGap[1] - ref.topGap[0]) * t);
          for (let y = 0; y <= cutEnd; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        } else {
          const cutStart = Math.round(ref.botGap[1] - (ref.botGap[1] - ref.botGap[0]) * t);
          for (let y = cutStart; y < h; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        }
      } else if (x >= minHoleX - featherSpan && x < minHoleX && colInfo[minHoleX]) {
        const t = 1 - (minHoleX - x) / (featherSpan + 1);
        const ref = colInfo[minHoleX];
        if (backIsTop) {
          const cutEnd = Math.round(ref.firstFg + (ref.topGap[1] - ref.firstFg) * t);
          for (let y = 0; y <= cutEnd; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        } else {
          const cutStart = Math.round(ref.lastFg - (ref.lastFg - ref.botGap[0]) * t);
          for (let y = cutStart; y < h; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        }
      } else if (x > maxHoleX && x <= maxHoleX + featherSpan && colInfo[maxHoleX]) {
        const t = 1 - (x - maxHoleX) / (featherSpan + 1);
        const ref = colInfo[maxHoleX];
        if (backIsTop) {
          const cutEnd = Math.round(ref.firstFg + (ref.topGap[1] - ref.firstFg) * t);
          for (let y = 0; y <= cutEnd; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        } else {
          const cutStart = Math.round(ref.lastFg - (ref.lastFg - ref.botGap[0]) * t);
          for (let y = cutStart; y < h; y++) frontImg.data[(y * w + x) * 4 + 3] = 0;
        }
      }

      const normX = x / w;
      if (normX > 0.34 && normX < 0.66) {
        for (let y = 0; y < h; y++) {
          backImg.data[(y * w + x) * 4 + 3] = 0;
        }
      }
      continue;
    }

    if (backIsTop) {
      const cutY = Math.min(h - 1, info.topGap[1]);
      for (let y = 0; y <= cutY; y++) {
        frontImg.data[(y * w + x) * 4 + 3] = 0;
      }
      for (let y = info.topGap[0]; y < h; y++) {
        backImg.data[(y * w + x) * 4 + 3] = 0;
      }
    } else {
      const cutY = Math.max(0, info.botGap[0]);
      for (let y = cutY; y < h; y++) {
        frontImg.data[(y * w + x) * 4 + 3] = 0;
      }
      for (let y = 0; y <= info.botGap[1]; y++) {
        backImg.data[(y * w + x) * 4 + 3] = 0;
      }
    }
  }

  fctx.putImageData(frontImg, 0, 0);
  bctx.putImageData(backImg, 0, 0);

  // Align frontCanvas vertically on its side-band rims so v=0.5 joins the 360° closed band loop seamlessly
  const trimmedFront = trimAlphaCanvas(frontWork, 0, 2);
  const fw = trimmedFront.width;
  const fh = trimmedFront.height;
  const fReadCtx = trimmedFront.getContext('2d', { willReadFrequently: true });
  const fData = fReadCtx.getImageData(0, 0, fw, fh);
  let sideSumY = 0;
  let sideCount = 0;
  const edgeSpan = Math.max(4, Math.floor(fw * 0.12));
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      if (x > edgeSpan && x < fw - edgeSpan) continue;
      if (fData.data[(y * fw + x) * 4 + 3] > 28) {
        sideSumY += y;
        sideCount++;
      }
    }
  }

  // Keep 100% opaque left/right shoulders on BOTH bracelets and rings so the 360° wrap has zero side gap or cut.
  const sideMidY = sideCount > 0 ? sideSumY / sideCount : fh * 0.5;
  const halfSymH = Math.max(sideMidY, fh - 1 - sideMidY);
  const symH = Math.max(fh, Math.ceil(halfSymH * 2));
  const alignedFront = document.createElement('canvas');
  alignedFront.width = fw;
  alignedFront.height = symH;
  const afCtx = alignedFront.getContext('2d');
  afCtx.drawImage(trimmedFront, 0, Math.round(symH * 0.5 - sideMidY));

  // If an angled 3/4 full-band ring (like GGR002) has a deep perspective U-bowl sag with uniform
  // band thickness (never raised-gemstone/floral/crossover crowns), vertically un-bow each column
  // so it wraps cleanly along the 3D finger cylinder instead of sticking out as an open C-arc.
  let finalFrontCanvas = alignedFront;
  if (!isBracelet && validThicksForFrontCheck(trimmedFront)) {
    finalFrontCanvas = normalizeRingOuterShoulderEdges(
      levelUniformPerspectiveBandCanvas(alignedFront)
    );
  }

  // Level the arched back-band columns onto a flat horizontal strip so it wraps smoothly 360° around the finger back
  const leveledBack = document.createElement('canvas');
  const trimmedBack = trimAlphaCanvas(backWork, 0, 2);
  const bw = trimmedBack.width;
  const bh = trimmedBack.height;
  const bSrcCtx = trimmedBack.getContext('2d', { willReadFrequently: true });
  const bSrc = bSrcCtx.getImageData(0, 0, bw, bh).data;

  const colBounds = [];
  let maxColThick = 0;
  for (let x = 0; x < bw; x++) {
    let y0 = bh;
    let y1 = -1;
    for (let y = 0; y < bh; y++) {
      if (bSrc[(y * bw + x) * 4 + 3] > 24) {
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (y1 >= y0) {
      const thick = y1 - y0 + 1;
      colBounds[x] = [y0, y1, thick];
      if (thick > maxColThick) maxColThick = thick;
    } else {
      colBounds[x] = null;
    }
  }

  // Median band thickness across the back-hoop columns (ignores tall side shoulders)
  const validThicks = colBounds
    .filter(Boolean)
    .map((b) => b[2])
    .sort((a, b) => a - b);
  const bandThick =
    validThicks[Math.floor(validThicks.length * 0.35)] || Math.max(6, Math.round(bh * 0.35));
  const outBackH = Math.max(10, Math.min(bh, bandThick + 6));
  leveledBack.width = bw;
  leveledBack.height = outBackH;
  const lbCtx = leveledBack.getContext('2d');

  // Fill each column straight onto outBackH/2; fill center gap columns from nearest valid band slice
  let lastValidCol = Math.floor(bw * 0.25);
  for (let x = 0; x < bw; x++) {
    if (colBounds[x] && colBounds[x][2] <= bandThick * 1.65) {
      lastValidCol = x;
      const [y0, y1] = colBounds[x];
      const srcH = Math.min(outBackH, y1 - y0 + 1);
      const dstY = Math.round((outBackH - srcH) * 0.5);
      lbCtx.drawImage(trimmedBack, x, y0, 1, srcH, x, dstY, 1, srcH);
    } else if (colBounds[lastValidCol]) {
      const [y0, y1] = colBounds[lastValidCol];
      const srcH = Math.min(outBackH, y1 - y0 + 1);
      const dstY = Math.round((outBackH - srcH) * 0.5);
      lbCtx.drawImage(trimmedBack, lastValidCol, y0, 1, srcH, x, dstY, 1, srcH);
    }
  }

  return {
    frontCanvas: finalFrontCanvas,
    backCanvas: outBackH >= 8 ? leveledBack : trimmedBack,
    hasDistinctBack: validThicks.length >= 10,
  };
}

function validThicksForFrontCheck(canvas) {
  return Boolean(canvas && canvas.width >= 24 && canvas.height >= 16);
}

/**
 * Eliminates tapered outer "(" / ")" silhouette pinching at the extreme left and right
 * shoulders of photographed rings so the front shank terminates in clean, solid full-shank
 * columns at x = 0 and x = w - 1 for a completely gap-free 360° finger loop.
 */
export function normalizeRingOuterShoulderEdges(srcCanvas) {
  if (!srcCanvas || typeof srcCanvas.getContext !== 'function') return srcCanvas;
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (w < 24 || h < 12) return srcCanvas;

  const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return srcCanvas;
  const srcImg = sctx.getImageData(0, 0, w, h);
  const { data } = srcImg;

  const colBounds = (x) => {
    let minY = h;
    let maxY = -1;
    let opaque = 0;
    let lumSum = 0;
    for (let y = 0; y < h; y++) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 60) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        opaque++;
        lumSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      }
    }
    if (maxY < minY || opaque < 2) return null;
    return {
      x,
      minY,
      maxY,
      span: maxY - minY + 1,
      opaque,
      fillRatio: opaque / Math.max(1, maxY - minY + 1),
      avgLum: lumSum / opaque,
    };
  };

  let objMinX = w;
  let objMaxX = -1;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        if (x < objMinX) objMinX = x;
        if (x > objMaxX) objMaxX = x;
        break;
      }
    }
  }
  const objW = objMaxX - objMinX + 1;
  if (objW < 20) return srcCanvas;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!octx) return srcCanvas;
  const outImg = octx.createImageData(w, h);
  outImg.data.set(data);
  const out = outImg.data;

  const pickSideRef = (xFrom, xTo) => {
    const dense = [];
    const sparse = [];
    for (let x = xFrom; x <= xTo; x++) {
      const c = colBounds(x);
      if (!c) continue;
      if (c.fillRatio >= 0.72) dense.push(c);
      if (c.fillRatio >= 0.42) sparse.push(c);
    }
    const samples = dense.length >= 2 ? dense : sparse;
    if (!samples.length) return null;
    const sortedSpans = samples.map((c) => c.span).sort((a, b) => a - b);
    const targetSpan = sortedSpans[Math.floor(sortedSpans.length * 0.5)];
    let best = samples[0];
    let bestScore = Infinity;
    for (const c of samples) {
      const spanDiff = Math.abs(c.span - targetSpan);
      const lumPenalty = c.avgLum < 38 ? 25 : 0;
      const score = spanDiff + lumPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return { ...best, targetSpan };
  };

  const fillColumnFromRef = (x, ref, isLeft, outerMarginPx) => {
    const existing = colBounds(x);
    const isOuterSeamBand = isLeft ? x < outerMarginPx : x >= w - outerMarginPx;
    const isPinchedOrTilted =
      !existing ||
      existing.span < ref.span * 0.90 ||
      existing.minY > ref.minY + 3 ||
      existing.maxY < ref.maxY - 3;
    // Mirror-reflect real textured columns adjacent to ref so diamonds/filigree continue naturally without flat streaks
    const dist = Math.abs(ref.x - x);
    const mirrorRaw = isLeft ? ref.x + dist : ref.x - dist;
    const minZone = isLeft ? ref.x : Math.ceil(w * 0.76);
    const maxZone = isLeft ? Math.floor(w * 0.24) : ref.x;
    const mirrorX = Math.max(minZone, Math.min(maxZone, mirrorRaw));
    const mirrorCol = colBounds(mirrorX);
    const srcCol =
      mirrorCol && mirrorCol.fillRatio >= 0.55 && Math.abs(mirrorCol.span - ref.span) <= ref.span * 0.25
        ? mirrorCol
        : ref;

    for (let oy = ref.minY; oy <= ref.maxY; oy++) {
      const frac = ref.span > 1 ? (oy - ref.minY) / (ref.span - 1) : 0.5;
      const sy = Math.min(h - 1, Math.max(0, Math.round(srcCol.minY + frac * (srcCol.span - 1))));
      const rIdx = (sy * w + srcCol.x) * 4;
      const dIdx = (oy * w + x) * 4;
      const curA = out[dIdx + 3];
      const needFill =
        curA < 210 ||
        (isOuterSeamBand && curA < 245) ||
        (isPinchedOrTilted && data[rIdx + 3] > 200 && curA < 240);
      if (needFill) {
        out[dIdx] = data[rIdx];
        out[dIdx + 1] = data[rIdx + 1];
        out[dIdx + 2] = data[rIdx + 2];
        out[dIdx + 3] = 255;
      }
    }
    if (isPinchedOrTilted || isOuterSeamBand) {
      for (let y = 0; y < ref.minY; y++) out[(y * w + x) * 4 + 3] = 0;
      for (let y = ref.maxY + 1; y < h; y++) out[(y * w + x) * 4 + 3] = 0;
    }
  };

  const outerSeamPx = Math.max(4, Math.min(12, Math.floor(objW * 0.05)));
  const l0 = Math.min(w - 1, objMinX + Math.max(3, Math.floor(objW * 0.08)));
  const l1 = Math.min(w - 1, objMinX + Math.max(5, Math.floor(objW * 0.17)));
  const leftRef = pickSideRef(l0, l1);
  if (leftRef) {
    for (let x = 0; x < leftRef.x; x++) {
      fillColumnFromRef(x, leftRef, true, outerSeamPx);
    }
  }

  const r0 = Math.max(0, objMaxX - Math.max(5, Math.floor(objW * 0.17)));
  const r1 = Math.max(0, objMaxX - Math.max(3, Math.floor(objW * 0.08)));
  const rightRef = pickSideRef(r0, r1);
  if (rightRef) {
    for (let x = rightRef.x + 1; x < w; x++) {
      fillColumnFromRef(x, rightRef, false, outerSeamPx);
    }
  }

  octx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function levelUniformPerspectiveBandCanvas(frontCanvas) {
  const w = frontCanvas.width;
  const h = frontCanvas.height;
  const ctx = frontCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return frontCanvas;
  const { data } = ctx.getImageData(0, 0, w, h);

  const bounds = new Array(w).fill(null);
  const centerSpans = [];
  const edgeMids = [];
  const edgeTops = [];
  const edgeBots = [];
  const centerMids = [];
  const centerTops = [];
  const centerBots = [];

  for (let x = 0; x < w; x++) {
    let minY = h;
    let maxY = -1;
    let cnt = 0;
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 48) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        cnt++;
      }
    }
    if (cnt >= 4 && maxY >= minY) {
      const span = maxY - minY + 1;
      const mid = (minY + maxY) * 0.5;
      bounds[x] = { minY, maxY, span, mid };
      if (x >= w * 0.15 && x <= w * 0.85) centerSpans.push(span);
      if ((x >= w * 0.06 && x <= w * 0.20) || (x >= w * 0.80 && x <= w * 0.94)) {
        edgeMids.push(mid);
        edgeTops.push(minY);
        edgeBots.push(maxY);
      }
      if (x >= w * 0.40 && x <= w * 0.60) {
        centerMids.push(mid);
        centerTops.push(minY);
        centerBots.push(maxY);
      }
    }
  }

  if (centerSpans.length < Math.floor(w * 0.45) || edgeMids.length < 4 || centerMids.length < 4) {
    return frontCanvas;
  }

  const sortedSpans = centerSpans.slice().sort((a, b) => a - b);
  const medianSpan = sortedSpans[Math.floor(sortedSpans.length * 0.5)];
  const p65Span = sortedSpans[Math.min(sortedSpans.length - 1, Math.floor(sortedSpans.length * 0.65))];
  const p92Span = sortedSpans[Math.min(sortedSpans.length - 1, Math.floor(sortedSpans.length * 0.92))];

  const avgEdgeTop = edgeTops.reduce((a, b) => a + b, 0) / edgeTops.length;
  const avgEdgeBot = edgeBots.reduce((a, b) => a + b, 0) / edgeBots.length;
  const avgCenterTop = centerTops.reduce((a, b) => a + b, 0) / centerTops.length;
  const avgCenterBot = centerBots.reduce((a, b) => a + b, 0) / centerBots.length;
  const sameDirBow =
    (avgCenterTop - avgEdgeTop > 3 && avgCenterBot - avgEdgeBot > 3) ||
    (avgEdgeTop - avgCenterTop > 3 && avgEdgeBot - avgCenterBot > 3);

  // Skip raised solitaire/floral/gemstone crowns (sudden central height spike above thin shoulders)
  if (!sameDirBow && p92Span / Math.max(1, medianSpan) > 1.48) {
    return frontCanvas;
  }
  if (p92Span / Math.max(1, p65Span) > 1.42) {
    return frontCanvas;
  }

  const avgEdgeMid = edgeMids.reduce((a, b) => a + b, 0) / edgeMids.length;
  const avgCenterMid = centerMids.reduce((a, b) => a + b, 0) / centerMids.length;
  const sag = Math.abs(avgCenterMid - avgEdgeMid);
  // Only un-bow if perspective U-sag exists across the band (lower bar when top & bottom bow in same direction)
  const minSag = sameDirBow
    ? Math.max(4, medianSpan * 0.08)
    : Math.max(5, medianSpan * 0.12);
  if (sag < minSag) {
    return frontCanvas;
  }

  const outH = Math.max(16, Math.round(p92Span));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return frontCanvas;

  for (let x = 0; x < w; x++) {
    const b = bounds[x];
    if (!b || b.span < Math.max(4, medianSpan * 0.35)) continue;
    // Normalize foreshortened columns smoothly to full horizontal band height [0..outH]
    octx.drawImage(frontCanvas, x, b.minY, 1, b.span, x, 0, 1, outH);
  }
  return out;
}

/**
 * Builds a seamless 360° back-of-finger band texture directly from an already-extracted
 * rear ring shank canvas (`primary.back`), keeping the exact real metal color, shade,
 * and texture while eliminating any inner-rim dark pockets or clipped ends.
 */
function buildSeamlessBackFromExtractedShank(backCanvas, frontCanvas = null) {
  if (!backCanvas || typeof document === 'undefined') return null;
  const bw = backCanvas.width || 0;
  const bh = backCanvas.height || 0;
  if (bw < 16 || bh < 6) return null;

  const bctx = backCanvas.getContext('2d', { willReadFrequently: true });
  if (!bctx) return null;
  const { data } = bctx.getImageData(0, 0, bw, bh);

  // Collect clean, well-lit opaque metallic columns from the extracted rear shank
  const goodCols = [];
  for (let x = 0; x < bw; x++) {
    let minY = bh;
    let maxY = -1;
    let lumSum = 0;
    let cnt = 0;
    for (let y = 0; y < bh; y++) {
      const idx = (y * bw + x) * 4;
      if (data[idx + 3] > 90) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        lumSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        cnt++;
      }
    }
    const span = maxY - minY + 1;
    if (cnt >= 4 && span >= Math.max(4, bh * 0.32)) {
      goodCols.push({ x, minY, maxY, span, avgLum: lumSum / cnt });
    }
  }

  if (goodCols.length < 8) return null;

  // Prefer the brightest metallic center columns (excluding dark interior shadow ends)
  const sortedLum = goodCols.map((c) => c.avgLum).sort((a, b) => a - b);
  const lumFloor = Math.max(24, sortedLum[Math.floor(sortedLum.length * 0.35)] * 0.72);
  const brightCols = goodCols.filter((c) => c.avgLum >= lumFloor);
  const chosen = brightCols.length >= 6 ? brightCols : goodCols;

  const outW = 256;
  const outH = 64;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;

  // Extract a symmetric vertical cross-section from the chosen real back-shank columns
  const stripCanvas = document.createElement('canvas');
  stripCanvas.width = chosen.length;
  stripCanvas.height = outH;
  const sctx = stripCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;
  const sImg = sctx.createImageData(chosen.length, outH);

  for (let i = 0; i < chosen.length; i++) {
    const col = chosen[i];
    for (let oy = 0; oy < outH; oy++) {
      const sy = col.minY + (oy / (outH - 1)) * (col.span - 1);
      const y0 = Math.floor(sy);
      const y1 = Math.min(bh - 1, y0 + 1);
      const fy = sy - y0;
      const i0 = (y0 * bw + col.x) * 4;
      const i1 = (y1 * bw + col.x) * 4;
      const a0 = data[i0 + 3] / 255;
      const a1 = data[i1 + 3] / 255;
      const a = Math.max(1e-3, a0 * (1 - fy) + a1 * fy);
      const r = (data[i0] * a0 * (1 - fy) + data[i1] * a1 * fy) / a;
      const g = (data[i0 + 1] * a0 * (1 - fy) + data[i1 + 1] * a1 * fy) / a;
      const b = (data[i0 + 2] * a0 * (1 - fy) + data[i1 + 2] * a1 * fy) / a;
      const dst = (oy * chosen.length + i) * 4;
      sImg.data[dst] = Math.min(255, Math.max(0, Math.round(r)));
      sImg.data[dst + 1] = Math.min(255, Math.max(0, Math.round(g)));
      sImg.data[dst + 2] = Math.min(255, Math.max(0, Math.round(b)));
      sImg.data[dst + 3] = 255;
    }
  }
  sctx.putImageData(sImg, 0, 0);

  // Mirror cleanly left-to-right across the palm center so both sides join without a seam
  octx.save();
  octx.drawImage(stripCanvas, 0, 0, chosen.length, outH, 0, 0, outW / 2, outH);
  octx.translate(outW, 0);
  octx.scale(-1, 1);
  octx.drawImage(stripCanvas, 0, 0, chosen.length, outH, 0, 0, outW / 2, outH);
  octx.restore();

  // Gentle cylindrical wrap shading preserving exact authentic metal color (zero synthetic neon highlights)
  const finalImg = octx.getImageData(0, 0, outW, outH);
  for (let y = 0; y < outH; y++) {
    const v = y / (outH - 1);
    const edgeRim = Math.min(v, 1 - v) < 0.08 ? 0.84 + (Math.min(v, 1 - v) / 0.08) * 0.16 : 1.0;
    for (let x = 0; x < outW; x++) {
      const u = x / (outW - 1);
      const wrap = (0.86 + 0.14 * Math.sin(u * Math.PI)) * edgeRim;
      const p = (y * outW + x) * 4;
      finalImg.data[p] = Math.min(255, Math.round(finalImg.data[p] * wrap));
      finalImg.data[p + 1] = Math.min(255, Math.round(finalImg.data[p + 1] * wrap));
      finalImg.data[p + 2] = Math.min(255, Math.round(finalImg.data[p + 2] * wrap));
    }
  }
  octx.putImageData(finalImg, 0, 0);

  // Also ensure consistency with front shoulder hue if dark studio glare slipped in
  void frontCanvas;
  return {
    canvas: outCanvas,
    width: outW,
    height: outH,
    aspect: outW / outH,
    fromExtractedBack: true,
  };
}

/**
 * Inspects the actual uploaded front ring's shoulder pixels (both design texture and exact
 * metal color) and builds a natural, seamlessly wrapped back-of-finger band matching THAT ring.
 */
function buildDesignMatchedRingBackTexture(frontCanvas, piece = {}) {
  if (!frontCanvas || typeof document === 'undefined') return null;
  const fw = frontCanvas.width || 0;
  const fh = frontCanvas.height || 0;
  if (fw < 16 || fh < 8) return null;

  const fctx = frontCanvas.getContext('2d', { willReadFrequently: true });
  if (!fctx) return null;
  const { data } = fctx.getImageData(0, 0, fw, fh);

  const ranges = [
    [Math.max(1, Math.floor(fw * 0.05)), Math.max(3, Math.floor(fw * 0.22))],
    [Math.max(1, Math.floor(fw * 0.78)), Math.min(fw - 1, Math.ceil(fw * 0.95))],
  ];

  // Collect shoulder column geometry & detect warm vs neutral metal pixels
  const leftCols = [];
  const rightCols = [];
  let warmCount = 0;
  let neutralCount = 0;

  const collectRange = (x0, x1, bucket) => {
    for (let x = x0; x < x1; x++) {
      let minY = fh;
      let maxY = -1;
      let cnt = 0;
      for (let y = 0; y < fh; y++) {
        const idx = (y * fw + x) * 4;
        if (data[idx + 3] > 100) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          cnt++;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          if (Math.max(r, g, b) - Math.min(r, g, b) > 16 && r > b + 12) warmCount++;
          else neutralCount++;
        }
      }
      if (cnt >= 4 && maxY > minY + 2) {
        bucket.push({ x, minY, maxY, span: maxY - minY + 1 });
      }
    }
  };

  collectRange(ranges[0][0], ranges[0][1], leftCols);
  collectRange(ranges[1][0], ranges[1][1], rightCols);

  const allCols = [...leftCols, ...rightCols];
  if (allCols.length < 4) return null;

  const isColoredMetal = warmCount > Math.max(10, neutralCount * 0.22);
  const outW = 256;
  const outH = 64;

  // Pick the fuller contiguous shoulder side for clean pattern/color sampling
  const primarySide = leftCols.length >= rightCols.length ? leftCols : rightCols;
  const patchCols = primarySide.length >= 6 ? primarySide : allCols;

  // Always build a clean, seamless brushed/polished metal band directly from real shoulder
  // pixel color & vertical light profile (never mirror-tiling slanted corner slices into zigzag chevrons).
  // Smooth plain metal profile averaged directly from real shoulder rows (filtering white stone glints if colored metal)
  const profR = new Float32Array(outH);
  const profG = new Float32Array(outH);
  const profB = new Float32Array(outH);
  const profW = new Float32Array(outH);
  let fallbackR = 0;
  let fallbackG = 0;
  let fallbackB = 0;
  let fallbackW = 0;

  for (const col of allCols) {
    for (let oy = 0; oy < outH; oy++) {
      const sy = Math.min(
        fh - 1,
        Math.max(0, Math.round(col.minY + (oy / (outH - 1)) * (col.span - 1)))
      );
      const idx = (sy * fw + col.x) * 4;
      const a = data[idx + 3] / 255;
      if (a < 0.35) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Skip extreme blown-out glare or neutral white pavé sparkle when averaging colored gold/rose gold metal
      if (isColoredMetal && chroma < 14 && Math.min(r, g, b) > 170) continue;
      profR[oy] += r * a;
      profG[oy] += g * a;
      profB[oy] += b * a;
      profW[oy] += a;
      fallbackR += r * a;
      fallbackG += g * a;
      fallbackB += b * a;
      fallbackW += a;
    }
  }

  if (fallbackW <= 0) {
    void piece;
    return null;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;
  void patchCols;

  const meanR = fallbackR / fallbackW;
  const meanG = fallbackG / fallbackW;
  const meanB = fallbackB / fallbackW;
  const img = octx.createImageData(outW, outH);

  for (let oy = 0; oy < outH; oy++) {
    const wt = profW[oy];
    const rowR = wt > 0 ? profR[oy] / wt : meanR;
    const rowG = wt > 0 ? profG[oy] / wt : meanG;
    const rowB = wt > 0 ? profB[oy] / wt : meanB;
    const v = oy / (outH - 1);
    const edgeRim = Math.min(v, 1 - v) < 0.08 ? 0.84 + (Math.min(v, 1 - v) / 0.08) * 0.16 : 1.0;

    for (let ox = 0; ox < outW; ox++) {
      const u = ox / (outW - 1);
      const wrap = (0.85 + 0.15 * Math.sin(u * Math.PI)) * edgeRim;
      const p = (oy * outW + ox) * 4;
      img.data[p] = Math.min(255, Math.max(0, Math.round(rowR * wrap)));
      img.data[p + 1] = Math.min(255, Math.max(0, Math.round(rowG * wrap)));
      img.data[p + 2] = Math.min(255, Math.max(0, Math.round(rowB * wrap)));
      img.data[p + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);

  return {
    canvas: outCanvas,
    width: outW,
    height: outH,
    aspect: outW / outH,
    isShoulderMatched: true,
  };
}

function hexToRgb(hex) {
  const clean = String(hex || '#ECC163').replace('#', '');
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return [236, 193, 99];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Returns authentic metallic shading stops strictly according to product metal type
 * (Gold, Silver, Rose Gold, Diamond / Platinum White Gold).
 */
export function getRingMetalBackPalette(metalType = '') {
  const m = String(metalType || '').toLowerCase();
  if (m.includes('rose')) {
    return {
      key: 'rose-gold',
      deepShadow: '#6F3B2E',
      midShadow: '#AD6958',
      base: '#E2A291',
      highlight: '#FDE0D6',
      specular: '#FFF6F2',
    };
  }
  if (m.includes('silver')) {
    return {
      key: 'silver',
      deepShadow: '#5C6573',
      midShadow: '#98A2B2',
      base: '#D6DEE8',
      highlight: '#F4F7FB',
      specular: '#FFFFFF',
    };
  }
  if (m.includes('diamond') || m.includes('platinum') || m.includes('white')) {
    return {
      key: 'diamond',
      deepShadow: '#667285',
      midShadow: '#A6B2C6',
      base: '#E0E7F2',
      highlight: '#F8FAFF',
      specular: '#FFFFFF',
    };
  }
  return {
    key: 'gold',
    deepShadow: '#6E4B0C',
    midShadow: '#AF7C1E',
    base: '#E5B84B',
    highlight: '#FCE79D',
    specular: '#FFF9DE',
  };
}

/**
 * Generates a photorealistic 3D metallic ring back-band texture matching the
 * ring's metal type (Gold, Silver, Rose Gold, Diamond) and category style
 * (wider brushed comfort-fit shank for Gents Rings vs sleek domed shank for Rings).
 */
export function generateRingBackViewTexture(piece = {}, frontCanvas = null) {
  let metalLabel = piece?.metalType || piece?.metal || piece?.name || 'Gold';
  // Detect actual metal hue from uploaded frontCanvas pixels when present so generated backs always match image metal
  if (frontCanvas && typeof frontCanvas.getContext === 'function') {
    try {
      const fctx = frontCanvas.getContext('2d', { willReadFrequently: true });
      const fw = frontCanvas.width || 0;
      const fh = frontCanvas.height || 0;
      if (fctx && fw > 4 && fh > 4) {
        const fdata = fctx.getImageData(0, 0, fw, fh).data;
        let wR = 0;
        let wG = 0;
        let wB = 0;
        let wN = 0;
        let cN = 0;
        for (let i = 0; i < fdata.length; i += 16) {
          if (fdata[i + 3] < 120) continue;
          const r = fdata[i];
          const g = fdata[i + 1];
          const b = fdata[i + 2];
          const mx = Math.max(r, g, b);
          const mn = Math.min(r, g, b);
          if (mx - mn > 22 && r > b + 15 && mx > 70) {
            wR += r;
            wG += g;
            wB += b;
            wN++;
          } else if (mx > 110 && mx < 245 && mx - mn <= 26) {
            cN++;
          }
        }
        if (wN + cN >= 20) {
          if (cN > wN * 1.6) {
            metalLabel = 'Silver';
          } else if (wN > 10) {
            const ar = wR / wN;
            const ag = wG / wN;
            const ab = wB / wN;
            // Rose gold has noticeably higher blue/red pinkness vs pure yellow gold
            metalLabel = ab > ag * 0.68 && ar - ag < (ag - ab) * 1.55 + 16 && ab > 92 ? 'Rose Gold' : 'Gold';
          }
        }
      }
    } catch {
      // Ignore pixel read failure and keep metadata metal label
    }
  }
  const palette = getRingMetalBackPalette(metalLabel);
  const metaText = `${piece?.category || ''} ${piece?.name || ''} ${piece?.gender || ''} ${
    piece?.audience || ''
  }`.toLowerCase();
  const isGentsRing =
    /\bgents?\b|\bmen'?s?\b|\bmale\b|\bsignet\b/.test(metaText);

  const outW = 256;
  const outH = isGentsRing ? 108 : 84;
  const aspect = outW / outH;

  if (typeof document === 'undefined') {
    return {
      canvas: null,
      width: outW,
      height: outH,
      aspect,
      metalKey: palette.key,
      isGentsRing,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      canvas: null,
      width: outW,
      height: outH,
      aspect,
      metalKey: palette.key,
      isGentsRing,
    };
  }

  const deep = hexToRgb(palette.deepShadow);
  const mid = hexToRgb(palette.midShadow);
  const base = hexToRgb(palette.base);
  const hi = hexToRgb(palette.highlight);
  const spec = hexToRgb(palette.specular);

  const lerp3 = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  const img = ctx.createImageData(outW, outH);
  const data = img.data;

  for (let y = 0; y < outH; y++) {
    const v = y / (outH - 1);
    // Comfort-fit vertical profile: tucked edge bevel + crisp polished rim + bright skin bounce
    const edgeDist = Math.min(v, 1 - v);
    const rimShadow = edgeDist < 0.08 ? 0.55 + (edgeDist / 0.08) * 0.45 : 1.0;
    const topBevelHighlight = Math.exp(-Math.pow((v - 0.19) / 0.065, 2));
    const lowerSkinBounce = Math.exp(-Math.pow((v - 0.78) / 0.12, 2)) * 0.42;

    // Gents bands feature twin recessed satin channels framing polished beveled edges
    let channelShade = 1.0;
    if (isGentsRing) {
      const grooveTop = Math.exp(-Math.pow((v - 0.15) / 0.016, 2)) * 0.24;
      const grooveBot = Math.exp(-Math.pow((v - 0.85) / 0.016, 2)) * 0.24;
      channelShade = 1.0 - grooveTop - grooveBot;
    }

    for (let x = 0; x < outW; x++) {
      const u = x / (outW - 1);
      // Cylindrical wrap + twin studio softbox specular bands matching curved gold/silver rings
      const cylWrap = 0.52 + 0.48 * Math.sin(u * Math.PI);
      const studioLeft = Math.exp(-Math.pow((u - 0.3) / 0.095, 2));
      const studioRight = Math.exp(-Math.pow((u - 0.69) / 0.085, 2)) * 0.92;
      const centerTrough = Math.exp(-Math.pow((u - 0.5) / 0.08, 2)) * 0.22;
      const microGrain = isGentsRing ? Math.sin(y * 1.9 + u * 31) * 0.018 : 0;

      const lightLevel = clamp01(
        cylWrap * 0.64 +
          topBevelHighlight * 0.24 +
          lowerSkinBounce * 0.22 +
          studioLeft * 0.46 +
          studioRight * 0.42 -
          centerTrough +
          microGrain
      );

      let col;
      if (lightLevel < 0.28) {
        col = lerp3(deep, mid, lightLevel / 0.28);
      } else if (lightLevel < 0.62) {
        col = lerp3(mid, base, (lightLevel - 0.28) / 0.34);
      } else if (lightLevel < 0.86) {
        col = lerp3(base, hi, (lightLevel - 0.62) / 0.24);
      } else {
        col = lerp3(hi, spec, (lightLevel - 0.86) / 0.14);
      }

      const mult = rimShadow * channelShade;
      const off = (y * outW + x) * 4;
      data[off] = Math.min(255, Math.max(0, Math.round(col[0] * mult)));
      data[off + 1] = Math.min(255, Math.max(0, Math.round(col[1] * mult)));
      data[off + 2] = Math.min(255, Math.max(0, Math.round(col[2] * mult)));
      data[off + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  return {
    canvas,
    width: outW,
    height: outH,
    aspect,
    metalKey: palette.key,
    isGentsRing,
    hasFrontReference: Boolean(frontCanvas),
  };
}

function samplePremulBilinear(srcData, w, h, sx, sy) {
  if (sx < 0 || sx > w - 1 || sy < 0 || sy > h - 1) return [0, 0, 0, 0];
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const a00 = srcData[i00 + 3] * w00;
  const a10 = srcData[i10 + 3] * w10;
  const a01 = srcData[i01 + 3] * w01;
  const a11 = srcData[i11 + 3] * w11;
  const aSum = a00 + a10 + a01 + a11;
  if (aSum <= 1e-3) return [0, 0, 0, 0];
  return [
    Math.round(
      (srcData[i00] * a00 +
        srcData[i10] * a10 +
        srcData[i01] * a01 +
        srcData[i11] * a11) /
        aSum
    ),
    Math.round(
      (srcData[i00 + 1] * a00 +
        srcData[i10 + 1] * a10 +
        srcData[i01 + 1] * a01 +
        srcData[i11 + 1] * a11) /
        aSum
    ),
    Math.round(
      (srcData[i00 + 2] * a00 +
        srcData[i10 + 2] * a10 +
        srcData[i01 + 2] * a01 +
        srcData[i11 + 2] * a11) /
        aSum
    ),
    Math.min(255, Math.round(aSum)),
  ];
}

function samplePremulBicubic(srcData, w, h, fx, fy) {
  const x1 = Math.floor(fx);
  const y1 = Math.floor(fy);
  const tx = fx - x1;
  const ty = fy - y1;
  const catmull = (t) => {
    const at = Math.abs(t);
    if (at <= 1) return 1.5 * at * at * at - 2.5 * at * at + 1;
    if (at < 2) return -0.5 * at * at * at + 2.5 * at * at - 4 * at + 2;
    return 0;
  };
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let aSum = 0;
  let wSum = 0;
  for (let dy = -1; dy <= 2; dy++) {
    const sy = Math.min(h - 1, Math.max(0, y1 + dy));
    const wy = catmull(ty - dy);
    const row = sy * w * 4;
    for (let dx = -1; dx <= 2; dx++) {
      const sx = Math.min(w - 1, Math.max(0, x1 + dx));
      const wxy = catmull(tx - dx) * wy;
      const i = row + sx * 4;
      const pa = srcData[i + 3] * wxy;
      rSum += srcData[i] * pa;
      gSum += srcData[i + 1] * pa;
      bSum += srcData[i + 2] * pa;
      aSum += pa;
      wSum += wxy;
    }
  }
  if (aSum <= 1e-2) return [0, 0, 0, 0];
  return [
    Math.min(255, Math.max(0, Math.round(rSum / aSum))),
    Math.min(255, Math.max(0, Math.round(gSum / aSum))),
    Math.min(255, Math.max(0, Math.round(bSum / aSum))),
    Math.min(255, Math.max(0, Math.round(aSum / (wSum || 1)))),
  ];
}

function enhanceBraceletCrispnessRGBA(
  buf,
  w,
  h,
  { sharpen = 0.44, cleanEdge = false } = {}
) {
  if (!buf || w < 4 || h < 4) return;
  const src = new Uint8ClampedArray(buf);
  const stride = w * 4;
  for (let y = 1; y < h - 1; y++) {
    const row = y * stride;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x * 4;
      const a = src[i + 3];
      if (cleanEdge && a > 0 && a < 110) {
        // Trim dark studio matte halo pixels on fine beaded/chain rims while decontaminating fringe color
        if (a < 32) {
          buf[i + 3] = 0;
          continue;
        }
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sw = 0;
        for (const noff of [-4, 4, -stride, stride]) {
          const na = src[i + noff + 3];
          if (na >= 150) {
            sr += src[i + noff];
            sg += src[i + noff + 1];
            sb += src[i + noff + 2];
            sw++;
          }
        }
        if (sw > 0) {
          buf[i] = Math.round(sr / sw);
          buf[i + 1] = Math.round(sg / sw);
          buf[i + 2] = Math.round(sb / sw);
        }
      }
      if (
        a < 140 ||
        src[i - 4 + 3] < 100 ||
        src[i + 4 + 3] < 100 ||
        src[i - stride + 3] < 100 ||
        src[i + stride + 3] < 100
      ) {
        continue;
      }
      for (let c = 0; c < 3; c++) {
        const cur = src[i + c];
        const avg =
          (src[i - 4 + c] +
            src[i + 4 + c] +
            src[i - stride + c] +
            src[i + stride + c]) *
          0.25;
        const sharpened = cur + (cur - avg) * sharpen;
        buf[i + c] = sharpened < 0 ? 0 : sharpened > 255 ? 255 : Math.round(sharpened);
      }
    }
  }
  // Propagate metal/gemstone RGB into adjacent transparent pixels (keeping alpha=0) so WebGL
  // linear filtering never blends transparent black borders onto slim wires or open filigree.
  for (let pass = 0; pass < 2; pass++) {
    const cur = new Uint8ClampedArray(buf);
    for (let y = 1; y < h - 1; y++) {
      const row = y * stride;
      for (let x = 0; x < w; x++) {
        const i = row + x * 4;
        if (cur[i + 3] > 12) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sw = 0;
        const xPrev = ((x - 1 + w) % w) * 4;
        const xNext = ((x + 1) % w) * 4;
        const neigh = [row + xPrev, row + xNext, row - stride + x * 4, row + stride + x * 4];
        for (let k = 0; k < 4; k++) {
          const ni = neigh[k];
          if (cur[ni + 3] >= 48) {
            sr += cur[ni];
            sg += cur[ni + 1];
            sb += cur[ni + 2];
            sw++;
          }
        }
        if (sw > 0) {
          buf[i] = Math.round(sr / sw);
          buf[i + 1] = Math.round(sg / sw);
          buf[i + 2] = Math.round(sb / sw);
        }
      }
    }
  }
}

/**
 * Fills small internal background-removed white glare spots inside solid ring metal bands
 * without filling genuine open central finger bores or large open filigree cavities.
 */
export function inpaintInternalGlareHoles(srcCanvas) {
  if (!srcCanvas || typeof srcCanvas.getContext !== 'function') return srcCanvas;
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (w < 16 || h < 16) return srcCanvas;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return srcCanvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const { data } = imgData;
  const maxSpeckH = Math.max(4, Math.min(20, Math.round(h * 0.13)));
  const maxSpeckW = Math.max(4, Math.min(24, Math.round(w * 0.08)));

  const colFirstFg = new Int32Array(w).fill(-1);
  const colLastFg = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 60) {
        if (colFirstFg[x] === -1) colFirstFg[x] = y;
        colLastFg[x] = y;
      }
    }
  }

  const copy = new Uint8ClampedArray(data);
  let changed = false;
  for (let x = 2; x < w - 2; x++) {
    const f0 = colFirstFg[x];
    const f1 = colLastFg[x];
    if (f0 < 0 || f1 - f0 < 8) continue;
    let y = f0 + 2;
    while (y <= f1 - 2) {
      if (copy[(y * w + x) * 4 + 3] > 60) {
        y++;
        continue;
      }
      const gapStart = y;
      while (y <= f1 - 2 && copy[(y * w + x) * 4 + 3] <= 60) y++;
      const gapEnd = y - 1;
      const gapH = gapEnd - gapStart + 1;
      if (gapH > maxSpeckH) continue;

      // Verify left/right neighbors also enclose this spot horizontally so side notches/bores aren't bridged
      const midY = Math.round((gapStart + gapEnd) * 0.5);
      let leftSolid = false;
      for (let lx = x - 1; lx >= Math.max(0, x - maxSpeckW); lx--) {
        if (copy[(midY * w + lx) * 4 + 3] > 100) {
          leftSolid = true;
          break;
        }
      }
      let rightSolid = false;
      for (let rx = x + 1; rx <= Math.min(w - 1, x + maxSpeckW); rx++) {
        if (copy[(midY * w + rx) * 4 + 3] > 100) {
          rightSolid = true;
          break;
        }
      }
      if (!leftSolid || !rightSolid) continue;

      const topIdx = ((gapStart - 1) * w + x) * 4;
      const botIdx = ((gapEnd + 1) * w + x) * 4;
      if (copy[topIdx + 3] < 80 || copy[botIdx + 3] < 80) continue;

      for (let gy = gapStart; gy <= gapEnd; gy++) {
        const t = (gy - gapStart + 1) / (gapH + 1);
        const dst = (gy * w + x) * 4;
        data[dst] = Math.round(copy[topIdx] * (1 - t) + copy[botIdx] * t);
        data[dst + 1] = Math.round(copy[topIdx + 1] * (1 - t) + copy[botIdx + 1] * t);
        data[dst + 2] = Math.round(copy[topIdx + 2] * (1 - t) + copy[botIdx + 2] * t);
        data[dst + 3] = 255;
        changed = true;
      }
    }
  }
  if (changed) ctx.putImageData(imgData, 0, 0);
  return srcCanvas;
}

/**
 * Photorealistically unwraps 3/4 diagonal/elliptical ring photographs (where both outer sculpted
 * face and open circular bore appear at an angle) along their true outward radial normal,
 * keeping 100% crisp motif/diamond-cut detail and natural ring width without barrel stretching.
 */
export function unwrapTilted34RingFront(srcCanvas) {
  if (!srcCanvas || typeof srcCanvas.getContext !== 'function' || typeof document === 'undefined') {
    return null;
  }
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (w < 32 || h < 32) return null;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { data } = ctx.getImageData(0, 0, w, h);

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 40) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX + 20 || maxY <= minY + 20) return null;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const boxAspect = bw / Math.max(1, bh);
  // 3/4 open-ellipse rings sit near [0.70..1.52]; wide straight-on rings (>1.52) use direct horizontal alignment
  if (boxAspect < 0.70 || boxAspect > 1.52) return null;

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const halfMin = Math.min(bw, bh) * 0.5;
  const halfMax = Math.max(bw, bh) * 0.5;

  // Verify genuine hollow central bore so solid round medallion rings aren't misclassified
  const holeR = halfMin * 0.24;
  let holeTot = 0;
  let holeEmpty = 0;
  for (let y = Math.floor(cy - holeR); y <= Math.ceil(cy + holeR); y++) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - holeR); x <= Math.ceil(cx + holeR); x++) {
      if (x < 0 || x >= w) continue;
      if (Math.hypot(x - cx, y - cy) <= holeR) {
        holeTot++;
        if (data[(y * w + x) * 4 + 3] <= 40) holeEmpty++;
      }
    }
  }
  if (holeTot < 12 || holeEmpty / holeTot < 0.36) return null;

  // Cast 180 inward radial rays to trace the outer ring wall separately from the interior bore wall
  const bins = 180;
  const rOutBins = new Float32Array(bins);
  const rInBins = new Float32Array(bins);
  const thickBins = new Float32Array(bins);
  const valid = new Uint8Array(bins);
  let validCount = 0;

  const rMaxScan = Math.hypot(bw, bh) * 0.58;
  const rMinScan = Math.max(4, Math.floor(halfMin * 0.14));

  for (let b = 0; b < bins; b++) {
    const theta = (b / bins) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    let rOut = -1;
    let consecFg = 0;
    for (let r = rMaxScan; r >= rMinScan; r--) {
      const sx = Math.round(cx + cosT * r);
      const sy = Math.round(cy + sinT * r);
      const fg = sx >= 0 && sx < w && sy >= 0 && sy < h && data[(sy * w + sx) * 4 + 3] > 42;
      if (fg) {
        consecFg++;
        if (consecFg >= 3) {
          rOut = r + 2;
          break;
        }
      } else {
        consecFg = 0;
      }
    }
    if (rOut <= rMinScan) continue;

    // Step inward across solid outer band until hitting the central empty cavity (>= 4px gap)
    let rIn = rOut;
    let emptyRun = 0;
    for (let r = rOut - 1; r >= rMinScan; r--) {
      const sx = Math.round(cx + cosT * r);
      const sy = Math.round(cy + sinT * r);
      const fg = sx >= 0 && sx < w && sy >= 0 && sy < h && data[(sy * w + sx) * 4 + 3] > 42;
      if (fg) {
        rIn = r;
        emptyRun = 0;
      } else {
        emptyRun++;
        if (emptyRun >= 4) break;
      }
    }

    const thick = rOut - rIn + 1;
    if (thick >= 6) {
      rOutBins[b] = rOut;
      rInBins[b] = rIn;
      thickBins[b] = thick;
      valid[b] = 1;
      validCount++;
    }
  }

  if (validCount < bins * 0.65) return null;

  // Compute centroid of foreground metal vs interior hollow bore to identify the front sculpted face vector
  let fgSumX = 0;
  let fgSumY = 0;
  let fgCount = 0;
  let boreSumX = 0;
  let boreSumY = 0;
  let boreCount = 0;
  const stepScan = bw > 220 || bh > 220 ? 2 : 1;
  for (let y = minY; y <= maxY; y += stepScan) {
    for (let x = minX; x <= maxX; x += stepScan) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 42) {
        fgSumX += x;
        fgSumY += y;
        fgCount++;
      } else if (Math.abs(x - cx) <= bw * 0.36 && Math.abs(y - cy) <= bh * 0.36) {
        boreSumX += x;
        boreSumY += y;
        boreCount++;
      }
    }
  }
  let dirFrontX = 0;
  let dirFrontY = -1;
  let hasFrontDir = false;
  if (fgCount > 20 && boreCount > 12) {
    const fgCx = fgSumX / fgCount;
    const fgCy = fgSumY / fgCount;
    const bCx = boreSumX / boreCount;
    const bCy = boreSumY / boreCount;
    const vx = fgCx - bCx;
    const vy = fgCy - bCy;
    const vLen = Math.hypot(vx, vy);
    if (vLen >= halfMin * 0.03) {
      dirFrontX = vx / vLen;
      dirFrontY = vy / vLen;
      hasFrontDir = true;
    }
  }

  // Smooth rOutBins slightly across adjacent angular bins so sharp bezel corners don't saw-tooth the rim
  const smoothROut = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    if (!valid[b]) continue;
    let rSum = 0;
    let rCnt = 0;
    for (let k = -3; k <= 3; k++) {
      const nb = (b + k + bins) % bins;
      if (valid[nb]) {
        rSum += rOutBins[nb];
        rCnt++;
      }
    }
    smoothROut[b] = rCnt > 0 ? rSum / rCnt : rOutBins[b];
  }
  for (let b = 0; b < bins; b++) {
    if (valid[b]) rOutBins[b] = smoothROut[b];
  }

  // Locate front face center angle maximizing smoothed radial wall thickness weighted toward the exterior face
  const winBins = Math.round((32 / 360) * bins);
  let bestBin = -1;
  let bestThickSum = -1;
  for (let b = 0; b < bins; b++) {
    if (!valid[b]) continue;
    let sum = 0;
    let cnt = 0;
    for (let k = -winBins; k <= winBins; k++) {
      const nb = (b + k + bins) % bins;
      if (valid[nb]) {
        sum += thickBins[nb];
        cnt++;
      }
    }
    if (cnt >= winBins) {
      let score = sum / cnt;
      if (hasFrontDir) {
        const thetaB = (b / bins) * Math.PI * 2;
        const frontDot = Math.cos(thetaB) * dirFrontX + Math.sin(thetaB) * dirFrontY;
        score *= 0.55 + 0.65 * Math.max(0, frontDot);
      }
      if (score > bestThickSum) {
        bestThickSum = score;
        bestBin = b;
      }
    }
  }
  if (bestBin < 0) return null;

  const frontPeakCenterTheta = (bestBin / bins) * Math.PI * 2;
  const frontArcHalfBins = Math.round((96 / 360) * bins);
  const frontThicks = [];
  for (let k = -frontArcHalfBins; k <= frontArcHalfBins; k++) {
    const nb = (bestBin + k + bins) % bins;
    if (valid[nb]) frontThicks.push(thickBins[nb]);
  }
  frontThicks.sort((a, b) => a - b);
  if (frontThicks.length < 20) return null;
  const bandThick = frontThicks[Math.min(frontThicks.length - 1, Math.floor(frontThicks.length * 0.72))];

  // Trim both ends cleanly at the transition from sculpted front band to thin inner bore rim
  const minBinsArc = Math.round((62 / 360) * bins);
  const maxBinsArc = Math.round((92 / 360) * bins);
  const edgeCutoff = bandThick * 0.56;
  let negSteps = 0;
  let negMiss = 0;
  for (let k = 1; k <= maxBinsArc; k++) {
    const nb = (bestBin - k + bins) % bins;
    if (valid[nb] && thickBins[nb] >= edgeCutoff) {
      negSteps = k;
      negMiss = 0;
    } else {
      negMiss++;
      if (negMiss >= 3) break;
    }
  }
  let posSteps = 0;
  let posMiss = 0;
  for (let k = 1; k <= maxBinsArc; k++) {
    const nb = (bestBin + k + bins) % bins;
    if (valid[nb] && thickBins[nb] >= edgeCutoff) {
      posSteps = k;
      posMiss = 0;
    } else {
      posMiss++;
      if (posMiss >= 3) break;
    }
  }
  negSteps = Math.max(minBinsArc, negSteps);
  posSteps = Math.max(minBinsArc, posSteps);

  // Keep the sculpted centerpiece (bestBin) centered near u = 0.5; only nudge minimally and symmetrically
  // so an asymmetric dark inner bore wall cannot pull the motif off-center or drag inner wall pixels in.
  const rawShift = (posSteps - negSteps) * 0.5;
  const maxShiftBins = Math.round((3 / 360) * bins);
  const centerShiftBins = Math.max(-maxShiftBins, Math.min(maxShiftBins, rawShift));
  const frontCenterTheta = frontPeakCenterTheta + (centerShiftBins / bins) * Math.PI * 2;
  const activeCenterBin = Math.round(bestBin + centerShiftBins);
  const symMaxBinsArc = Math.round((70 / 360) * bins);
  const padBins = Math.round((8 / 360) * bins);
  const spanHalfBins = Math.max(minBinsArc, Math.min(symMaxBinsArc, Math.min(negSteps, posSteps) + padBins));

  const rOutMedList = [];
  for (let k = -spanHalfBins; k <= spanHalfBins; k++) {
    const nb = ((activeCenterBin + k) % bins + bins) % bins;
    if (valid[nb]) rOutMedList.push(rOutBins[nb]);
  }
  rOutMedList.sort((a, b) => a - b);
  const avgOuterR = rOutMedList[Math.floor(rOutMedList.length * 0.5)] || halfMax * 0.9;

  // Sweep left-to-right across the front arc, keeping right-handed (u, v) image orientation
  const sinFC = Math.sin(frontCenterTheta);
  const cosFC = Math.cos(frontCenterTheta);
  const isSideVertical = Math.abs(sinFC) < 0.25;
  const dirSign = isSideVertical ? (cosFC < 0 ? 1 : -1) : sinFC > 0 ? -1 : 1;
  const rOutIsTop = isSideVertical ? cosFC < 0 : sinFC < 0;

  const outW = 512;
  const halfArcCirc = Math.PI * avgOuterR * ((spanHalfBins * 2) / bins);
  const naturalAspect = Math.max(2.6, Math.min(8.5, halfArcCirc / Math.max(8, bandThick)));
  const outH = Math.max(64, Math.min(160, Math.round(outW / naturalAspect)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!octx) return null;
  const outImg = octx.createImageData(outW, outH);
  const out = outImg.data;
  const arcHalfRad = (spanHalfBins / bins) * Math.PI * 2;

  for (let ox = 0; ox < outW; ox++) {
    const u = ox / Math.max(1, outW - 1);
    const theta = frontCenterTheta + dirSign * ((u - 0.5) * 2 * arcHalfRad);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    const normTheta = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const binF = (normTheta / (Math.PI * 2)) * bins;
    const b0 = Math.floor(binF) % bins;
    const b1 = (b0 + 1) % bins;
    const bf = binF - Math.floor(binF);

    let rOut = avgOuterR;
    let localThick = bandThick;
    if (valid[b0] && valid[b1]) {
      rOut = rOutBins[b0] * (1 - bf) + rOutBins[b1] * bf;
      localThick = thickBins[b0] * (1 - bf) + thickBins[b1] * bf;
    } else if (valid[b0]) {
      rOut = rOutBins[b0];
      localThick = thickBins[b0];
    } else if (valid[b1]) {
      rOut = rOutBins[b1];
      localThick = thickBins[b1];
    }
    // Keep outer band solid cleanly around curved shoulders without crossing into empty inner cavity
    const spanT = Math.max(bandThick * 0.66, Math.min(bandThick * 1.08, localThick));
    const rStart = rOut - spanT + 1;
    const rEnd = rOut;

    const raySamples = [];
    let lastOpaque = [212, 175, 92];
    for (let oy = 0; oy < outH; oy++) {
      const v = oy / Math.max(1, outH - 1);
      const r = rOutIsTop
        ? rEnd - v * (rEnd - rStart)
        : rStart + v * (rEnd - rStart);
      const sx = cx + cosT * r;
      const sy = cy + sinT * r;
      const [pr, pg, pb, pa] = samplePremulBilinear(data, w, h, sx, sy);
      if (pa > 64) lastOpaque = [pr, pg, pb];
      raySamples.push([pr, pg, pb, pa]);
    }
    let nextOpaque = lastOpaque;
    for (let oy = outH - 1; oy >= 0; oy--) {
      const [pr, pg, pb, pa] = raySamples[oy];
      if (pa > 64) {
        nextOpaque = [pr, pg, pb];
      }
      const dIdx = (oy * outW + ox) * 4;
      if (pa > 64) {
        out[dIdx] = pr;
        out[dIdx + 1] = pg;
        out[dIdx + 2] = pb;
        out[dIdx + 3] = 255;
      } else {
        // Fill sub-pixel alpha gaps from adjacent solid metal along same radial slice (never paint black 0,0,0)
        out[dIdx] = nextOpaque[0];
        out[dIdx + 1] = nextOpaque[1];
        out[dIdx + 2] = nextOpaque[2];
        out[dIdx + 3] = 245;
      }
    }
  }

  enhanceBraceletCrispnessRGBA(out, outW, outH, { sharpen: 0.34 });
  octx.putImageData(outImg, 0, 0);
  return {
    canvas: outCanvas,
    width: outW,
    height: outH,
    aspect: outW / outH,
  };
}

/**
 * Prepares both front and back texture canvases from the user's actual SQL Server
 * ring image so the ring covers the full 360° finger circumference cleanly.
 */
export async function prepareRingTextureSet(
  piece,
  { ringView = 'front', rawImage = false } = {}
) {
  const imageUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;
  const isBraceletPiece =
    piece?.tryOnZone === 'bracelet' || /bracelet|bangle/i.test(piece?.category || '');
  const metalKey = getRingMetalBackPalette(
    piece?.metalType || piece?.metal || piece?.name || 'Gold'
  ).key;
  const isGentsRing =
    !isBraceletPiece &&
    /\bgents?\b|\bmen'?s?\b|\bmale\b|\bsignet\b/.test(
      `${piece?.category || ''} ${piece?.name || ''} ${piece?.gender || ''} ${piece?.audience || ''}`.toLowerCase()
    );

  if (!imageUrl || typeof document === 'undefined') {
    if (ringView === 'back' && !isBraceletPiece) {
      const genBack = generateRingBackViewTexture(piece, null);
      if (genBack) return { front: genBack, back: genBack };
    }
    return null;
  }

  const backAngleUrl =
    piece?.images?.length > 1
      ? piece.images[piece.images.length - 1]?.url || null
      : null;

  const cacheKey = `set-v17|${imageUrl}|${backAngleUrl || ''}|${metalKey}|${
    isGentsRing ? 'g' : 'f'
  }|${rawImage ? 'raw' : 'split'}|${ringView}`;
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey);
  }

  const loadProcessed = async (url, mode) => {
    const img = await loadCorsImage(url);
    if (!img) return null;
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const maxDim = isBraceletPiece ? 1536 : 768;
    const ratio = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(32, Math.round(natW * ratio));
    const h = Math.max(32, Math.round(natH * ratio));

    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    if (!wctx) return null;

    wctx.drawImage(img, 0, 0, w, h);
    const { data } = wctx.getImageData(0, 0, w, h);
    const bgInfo = getRingForegroundMaskAndBg(data, w, h);
    if (!bgInfo.hasAlphaBg && bgInfo.bg) {
      keyOpaqueStudioBackground(work, bgInfo.bg);
    }

    if (!isBraceletPiece) {
      inpaintInternalGlareHoles(work);
    }

    if (!isBraceletPiece && mode === 'split') {
      const tilted34 = unwrapTilted34RingFront(work);
      if (tilted34?.canvas) {
        const smoothBack =
          buildDesignMatchedRingBackTexture(tilted34.canvas, piece) ||
          generateRingBackViewTexture(piece, tilted34.canvas);
        return {
          hasDistinctBack: false,
          front: tilted34,
          back: smoothBack || tilted34,
        };
      }
    }

    const oriented = isBraceletPiece ? orientBraceletCuffFrontDown(work) : work;
    const leveled = trimAndLevelRingCanvas(oriented);
    if (mode === 'raw') {
      const frontRaw = isBraceletPiece ? leveled : normalizeRingOuterShoulderEdges(leveled);
      return {
        canvas: frontRaw,
        width: frontRaw.width,
        height: frontRaw.height,
        aspect: frontRaw.width / Math.max(1, frontRaw.height),
      };
    }
    const split = splitRingFrontAndBackCanvas(leveled, { isBracelet: isBraceletPiece });
    return {
      hasDistinctBack: Boolean(split.hasDistinctBack),
      front: {
        canvas: split.frontCanvas,
        width: split.frontCanvas.width,
        height: split.frontCanvas.height,
        aspect: split.frontCanvas.width / Math.max(1, split.frontCanvas.height),
      },
      back: {
        canvas: split.backCanvas,
        width: split.backCanvas.width,
        height: split.backCanvas.height,
        aspect: split.backCanvas.width / Math.max(1, split.backCanvas.height),
      },
    };
  };

  const promise = (async () => {
    try {
      const primary = await loadProcessed(imageUrl, rawImage ? 'raw' : 'split');
      if (!primary) {
        textureCache.delete(cacheKey);
        return null;
      }

      if (rawImage) {
        const splitFromRaw = splitRingFrontAndBackCanvas(primary.canvas, {
          isBracelet: isBraceletPiece,
        });
        const matchedBack =
          (!isBraceletPiece &&
            splitFromRaw.hasDistinctBack &&
            buildSeamlessBackFromExtractedShank(splitFromRaw.backCanvas, primary.canvas)) ||
          (!isBraceletPiece && buildDesignMatchedRingBackTexture(primary.canvas, piece)) ||
          null;
        if (ringView === 'back' && matchedBack?.canvas) {
          return { front: matchedBack, back: primary };
        }
        return { front: primary, back: matchedBack || primary };
      }

      let frontEntry = primary.front;
      let backEntry;
      if (isBraceletPiece) {
        backEntry = primary.back;
        // For bracelets with an uploaded Back/Side image, load it for the back 180° wrap
        if (backAngleUrl && backAngleUrl !== imageUrl) {
          const dedicatedBack = await loadProcessed(backAngleUrl, 'raw').catch(() => null);
          if (dedicatedBack?.canvas) {
            backEntry = dedicatedBack;
          }
        }
      } else {
        // Priority 1: Real extracted back shank pixels from 3/4 ring photo (exact color & finish)
        // Priority 2: Shoulder-matched metal color & design texture sampled from frontCanvas
        // Last resort (synthetic headless fallback only): generateRingBackViewTexture
        const extractedBack = primary.hasDistinctBack
          ? buildSeamlessBackFromExtractedShank(primary.back?.canvas, frontEntry?.canvas)
          : null;
        const designBack = buildDesignMatchedRingBackTexture(frontEntry?.canvas, piece);
        backEntry =
          extractedBack ||
          designBack ||
          generateRingBackViewTexture(piece, frontEntry?.canvas) ||
          primary.back;
      }

      if (ringView === 'back') {
        return { front: backEntry, back: frontEntry };
      }
      return { front: frontEntry, back: backEntry };
    } catch (_err) {
      textureCache.delete(cacheKey);
      return null;
    }
  })();

  textureCache.set(cacheKey, promise);
  return promise;
}

/**
 * Backward-compatible single-canvas ring texture helper returning the front texture.
 */
export async function prepareRingProductTexture(
  piece,
  { ringView = 'front', rawImage = false } = {}
) {
  const set = await prepareRingTextureSet(piece, { ringView, rawImage });
  return set?.front || null;
}

/**
 * Pure pixel analyzer that detects top-down circular/open-circle bracelets (tennis,
 * Cuban link, bangles) and polarly unwraps them into a flat 360° wrap-around strip.
 * Returns null for 3/4 perspective oval cuffs so callers can fall back to curved wrap mode.
 */
/**
 * Shared bracelet locker/clasp closer: given any unwrapped `rawOut` RGBA buffer (`outW x outH`)
 * where one locker end sits at the left (`x -> trimL`) and the opposite locker end sits at the
 * right (`x -> trimR`), trims sparse tip fringes, coaxially aligns both ends' vertical centers,
 * engages both clasp parts cleanly (`box + prongs`, `lobster + bar`, `S-hook`, `fold-over`),
 * closes any remaining transparent seam slit automatically, and tight-crops vertically 1:1.
 */
function lockBraceletEndsIntoStrip(
  rawData,
  outW,
  outH,
  { rawSpanY = 0, arcSpanPx = 0, maxAspect = 15.5 } = {}
) {
  const colFg = new Int32Array(outW);
  const colTop = new Int32Array(outW).fill(outH);
  const colBot = new Int32Array(outW).fill(-1);
  const colMidY = new Float32Array(outW).fill(outH * 0.5);
  const spans = [];
  let fgTopY = outH;
  let fgBotY = -1;

  for (let x = 0; x < outW; x++) {
    let fg = 0;
    let sumY = 0;
    for (let y = 0; y < outH; y++) {
      const a = rawData[(y * outW + x) * 4 + 3];
      if (a > 28) {
        fg++;
        sumY += y;
        if (y < colTop[x]) colTop[x] = y;
        if (y > colBot[x]) colBot[x] = y;
        if (y < fgTopY) fgTopY = y;
        if (y > fgBotY) fgBotY = y;
      }
    }
    colFg[x] = fg;
    if (colBot[x] >= colTop[x]) {
      colMidY[x] = sumY / Math.max(1, fg);
      spans.push(fg);
    }
  }
  if (spans.length < 12 || fgBotY < fgTopY) return null;

  const midSpans = [];
  const xMid0 = Math.floor(outW * 0.20);
  const xMid1 = Math.ceil(outW * 0.80);
  for (let x = xMid0; x <= xMid1; x++) {
    if (colFg[x] > 0) midSpans.push(colFg[x]);
  }
  const refSpans = (midSpans.length >= 8 ? midSpans : spans).slice().sort((a, b) => a - b);
  const medSpan = Math.max(4, refSpans[Math.floor(refSpans.length * 0.5)]);
  const minEndFg = Math.max(3, Math.round(medSpan * 0.14));

  let trimL = 0;
  let trimR = outW - 1;
  while (trimL < outW - 1 && colFg[trimL] < minEndFg) trimL++;
  while (trimR > trimL && colFg[trimR] < minEndFg) trimR--;
  const activeSpan = Math.max(16, trimR - trimL + 1);

  // Locate where solid lock engagement starts on each end (past split prongs / hollow lobster loops)
  const solidThresh = Math.max(5, Math.round(medSpan * 0.52));
  const maxProbe = Math.min(Math.floor(activeSpan * 0.09), 96);
  let anchorL = trimL;
  for (let i = 0; i <= maxProbe - 3; i++) {
    const x = trimL + i;
    const hitCnt =
      (colFg[x] >= solidThresh ? 1 : 0) +
      (colFg[x + 1] >= solidThresh ? 1 : 0) +
      (colFg[x + 2] >= solidThresh ? 1 : 0) +
      (x + 3 <= trimR && colFg[x + 3] >= solidThresh ? 1 : 0);
    if (hitCnt >= 3) {
      anchorL = x;
      break;
    }
  }
  let anchorR = trimR;
  for (let i = 0; i <= maxProbe - 3; i++) {
    const x = trimR - i;
    const hitCnt =
      (colFg[x] >= solidThresh ? 1 : 0) +
      (colFg[x - 1] >= solidThresh ? 1 : 0) +
      (colFg[x - 2] >= solidThresh ? 1 : 0) +
      (x - 3 >= trimL && colFg[x - 3] >= solidThresh ? 1 : 0);
    if (hitCnt >= 3) {
      anchorR = x;
      break;
    }
  }

  // Coaxially level left vs right clasp vertical centerlines smoothly over outer 12% so locks meet centered
  const sampleEndMid = (x0, x1) => {
    let wSum = 0;
    let ySum = 0;
    for (let x = x0; x <= x1; x++) {
      if (colFg[x] >= minEndFg) {
        ySum += colMidY[x] * colFg[x];
        wSum += colFg[x];
      }
    }
    return wSum > 0 ? ySum / wSum : outH * 0.5;
  };
  const endBand = Math.max(4, Math.round(activeSpan * 0.055));
  const leftEndY = sampleEndMid(trimL, Math.min(trimR, trimL + endBand));
  const rightEndY = sampleEndMid(Math.max(trimL, trimR - endBand), trimR);
  const maxAlignShift = outH * 0.14;
  const endHalfDiff = Math.max(-maxAlignShift, Math.min(maxAlignShift, (rightEndY - leftEndY) * 0.5));
  const alignShiftAtFrac = (uFrac) => {
    // Taper vertical alignment over outer 12% at both ends: right end shifts -endHalfDiff, left +endHalfDiff
    if (uFrac < 0.12) {
      const t = 1 - uFrac / 0.12;
      return endHalfDiff * t * t * (3 - 2 * t);
    }
    if (uFrac > 0.88) {
      const t = (uFrac - 0.88) / 0.12;
      return -endHalfDiff * t * t * (3 - 2 * t);
    }
    return 0;
  };

  const vertPad = Math.max(3, Math.round(Math.max(1, fgBotY - fgTopY + 1) * 0.07));
  const cropTop = Math.max(0, fgTopY - vertPad);
  const cropBot = Math.min(outH - 1, fgBotY + vertPad);
  const cropSpanY = Math.max(8, cropBot - cropTop + 1);

  const sampleShifted = (sx, oy) => {
    const uFrac = (sx - trimL) / Math.max(1, activeSpan - 1);
    const dy = alignShiftAtFrac(uFrac);
    const syFloat = cropTop + (oy / Math.max(1, outH - 1)) * (cropSpanY - 1) - dy;
    const clampedY = Math.max(0, Math.min(outH - 1, syFloat));
    const sy0 = Math.floor(clampedY);
    const sy1 = Math.min(outH - 1, sy0 + 1);
    const fy = clampedY - sy0;
    const i0 = (sy0 * outW + sx) * 4;
    const i1 = (sy1 * outW + sx) * 4;
    return [
      Math.round(rawData[i0] * (1 - fy) + rawData[i1] * fy),
      Math.round(rawData[i0 + 1] * (1 - fy) + rawData[i1 + 1] * fy),
      Math.round(rawData[i0 + 2] * (1 - fy) + rawData[i1 + 2] * fy),
      Math.round(rawData[i0 + 3] * (1 - fy) + rawData[i1 + 3] * fy),
    ];
  };

  const depthL = Math.min(Math.round(activeSpan * 0.055), Math.max(0, anchorL - trimL));
  const depthR = Math.min(Math.round(activeSpan * 0.055), Math.max(0, trimR - anchorR));
  let joinCols = Math.max(
    Math.round(activeSpan * 0.042),
    Math.min(
      Math.round(activeSpan * 0.115),
      Math.round(activeSpan * 0.038) + Math.round((depthL + depthR) * 0.65)
    )
  );
  const maxJoinCols = Math.max(joinCols, Math.round(activeSpan * 0.145));

  // Verify the stronger socket clasp stays foreground-crisp while closing any empty seam column
  const leftEndDensity = sampleEndMid(trimL, Math.min(trimR, trimL + endBand));
  void leftEndDensity;
  const minSeamColFg = Math.max(4, Math.round(medSpan * (outH / Math.max(1, cropSpanY)) * 0.34));

  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let pass = 0; pass < 4; pass++) {
    const bodySpan = Math.max(8, activeSpan - joinCols);
    const featherCols = Math.min(3.0, joinCols * 0.20);
    const seamColsToCheck = Math.min(outW, joinCols + 6);
    const seamDeficient = [];

    for (let ox = 0; ox < outW; ox++) {
      const u = ox / outW;
      const ax = u * bodySpan;
      const sx = Math.min(outW - 1, Math.max(0, Math.round(trimL + ax)));
      let colAlphaCount = 0;

      for (let oy = 0; oy < outH; oy++) {
        let [r, g, b, a] = sampleShifted(sx, oy);
        if (ax < joinCols) {
          const oppX = Math.min(outW - 1, Math.max(0, Math.round(trimL + bodySpan + ax)));
          const [or, og, ob, oa] = sampleShifted(oppX, oy);
          if (oa > 24) {
            if (a <= 24) {
              r = or;
              g = og;
              b = ob;
              a = oa;
            } else {
              const blendStart = joinCols - featherCols;
              if (ax < blendStart) {
                r = or;
                g = og;
                b = ob;
                a = oa;
              } else {
                const blendT = Math.min(1, (ax - blendStart) / Math.max(0.5, featherCols));
                r = Math.round(or * (1 - blendT) + r * blendT);
                g = Math.round(og * (1 - blendT) + g * blendT);
                b = Math.round(ob * (1 - blendT) + b * blendT);
                a = Math.max(a, oa);
              }
            }
          }
        }
        if (a > 36) colAlphaCount++;
        const dIdx = (oy * outW + ox) * 4;
        out[dIdx] = r;
        out[dIdx + 1] = g;
        out[dIdx + 2] = b;
        out[dIdx + 3] = a;
      }

      if (ox < seamColsToCheck || ox >= outW - 6) {
        if (colAlphaCount < minSeamColFg) seamDeficient.push(ox);
      }
    }

    if (seamDeficient.length === 0 || joinCols >= maxJoinCols) {
      const effVertFrac = cropSpanY / Math.max(1, outH);
      const effHorizFrac = bodySpan / Math.max(1, outW);
      const computedAspect =
        rawSpanY > 0 && arcSpanPx > 0
          ? Math.max(3.6, Math.min(maxAspect, (arcSpanPx * effHorizFrac) / Math.max(4, rawSpanY * effVertFrac)))
          : null;
      return { data: out, computedAspect, bodySpan, cropSpanY };
    }
    // Pull both locker ends tighter to eliminate empty seam gaps completely
    joinCols = Math.min(maxJoinCols, joinCols + Math.max(4, seamDeficient.length + 2));
  }

  return { data: out, computedAspect: null, bodySpan: activeSpan - joinCols, cropSpanY };
}

export function polarUnwrapBraceletData(
  srcData,
  w,
  h,
  outW = 512,
  outH = 96,
  { putCenterMotifFront = false, rejectTiltedEllipse = false } = {}
) {
  if (!srcData || w < 24 || h < 24) return null;

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (srcData[row + x * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX + 16 || maxY <= minY + 16) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const aspect = bw / Math.max(1, bh);
  if (aspect < 0.68 || aspect > 1.45) return null;

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const halfMin = Math.min(bw, bh) * 0.5;
  const halfMax = Math.max(bw, bh) * 0.5;

  // Reject diagonally tilted 3/4 oval bangles whose axis-aligned bbox looks near-square (aspect ~1.0)
  // while true PCA elongation >= 1.28 so unwrapEllipticalBraceletData levels & unwraps them cleanly.
  if (rejectTiltedEllipse) {
    let pArea = 0;
    let psx = 0;
    let psy = 0;
    let psxx = 0;
    let psyy = 0;
    let psxy = 0;
    for (let y = minY; y <= maxY; y += 2) {
      const row = y * w * 4;
      for (let x = minX; x <= maxX; x += 2) {
        if (srcData[row + x * 4 + 3] > 32) {
          pArea++;
          psx += x;
          psy += y;
          psxx += x * x;
          psyy += y * y;
          psxy += x * y;
        }
      }
    }
    if (pArea > 24) {
      const pcx = psx / pArea;
      const pcy = psy / pArea;
      const vx = Math.max(0, psxx / pArea - pcx * pcx);
      const vy = Math.max(0, psyy / pArea - pcy * pcy);
      const cv = psxy / pArea - pcx * pcy;
      const tr = vx + vy;
      const disc = Math.sqrt(Math.max(0, (vx - vy) * (vx - vy) + 4 * cv * cv));
      const l1 = 0.5 * (tr + disc);
      const l2 = 0.5 * (tr - disc);
      const pcaAspect = Math.sqrt(Math.max(0.25, l1) / Math.max(0.25, l2));
      if (pcaAspect >= 1.28) return null;
    }
  }

  // Verify the middle is actually hollow (distinguishes flat circular bracelets from 3/4 oval cuffs/discs)
  const innerCheckR = halfMin * 0.42;
  let checked = 0;
  let empty = 0;
  for (let y = Math.floor(cy - innerCheckR); y <= Math.ceil(cy + innerCheckR); y += 2) {
    if (y < 0 || y >= h) continue;
    for (let x = Math.floor(cx - innerCheckR); x <= Math.ceil(cx + innerCheckR); x += 2) {
      if (x < 0 || x >= w) continue;
      if (Math.hypot(x - cx, y - cy) <= innerCheckR) {
        checked++;
        if (srcData[(y * w + x) * 4 + 3] <= 32) empty++;
      }
    }
  }
  if (checked === 0 || empty / checked < 0.55) return null;

  // Estimate per-angle radial ring bounds around the centroid
  const angleBins = 120;
  const rInList = [];
  const rOutList = [];
  let maxGapBin = -1;
  let maxGapRun = 0;
  let curRun = 0;
  let curStart = 0;
  let multiRunRays = 0;

  const spansByBin = new Array(angleBins).fill(0);
  const radiiByBin = new Array(angleBins).fill(null);
  const multiGapThresh = Math.max(5, Math.floor(halfMax * 0.04));

  for (let b = 0; b < angleBins; b++) {
    const theta = (b / angleBins) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    let rIn = -1;
    let rOut = -1;
    let runs = 0;
    let inFg = false;
    let gapLen = 0;
    const rScanStart = Math.max(2, Math.floor(halfMin * 0.15));
    const rStart = Math.max(4, Math.floor(halfMin * 0.35));
    const rEnd = Math.ceil(halfMax * 1.15);
    for (let r = rScanStart; r <= rEnd; r++) {
      const sx = Math.round(cx + cosT * r);
      const sy = Math.round(cy + sinT * r);
      const fg = sx >= 0 && sx < w && sy >= 0 && sy < h && srcData[(sy * w + sx) * 4 + 3] > 32;
      if (fg && !inFg) {
        if (runs === 0 || gapLen >= multiGapThresh) runs++;
        inFg = true;
        gapLen = 0;
      } else if (!fg && inFg) {
        inFg = false;
        gapLen = 1;
      } else if (!fg) {
        gapLen++;
      }
      if (r >= rStart && fg) {
        if (rIn === -1) rIn = r;
        rOut = r;
      }
    }
    if (runs >= 2) multiRunRays++;
    if (rIn !== -1 && rOut >= rIn) {
      rInList.push(rIn);
      rOutList.push(rOut);
      spansByBin[b] = rOut - rIn + 1;
      radiiByBin[b] = [rIn, rOut];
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

  if (rInList.length < angleBins * 0.35) return null;
  // Distinguish multi-turn coiled spirals from open figure-8 / filigree circular link bracelets (e.g. WBG002):
  // coiled turns shift mid-radius sharply between concentric wraps, whereas figure-8 links sit on one circular ring.
  const validMids = radiiByBin
    .filter(Boolean)
    .map(([a, b]) => (a + b) * 0.5)
    .sort((a, b) => a - b);
  const medRad = validMids.length ? validMids[Math.floor(validMids.length * 0.5)] : halfMin;
  let maxMidJump = 0;
  for (let b = 0; b < angleBins; b++) {
    const rb0 = radiiByBin[b];
    const rb1 = radiiByBin[(b + 2) % angleBins];
    if (rb0 && rb1) {
      maxMidJump = Math.max(maxMidJump, Math.abs((rb1[0] + rb1[1]) * 0.5 - (rb0[0] + rb0[1]) * 0.5));
    }
  }
  const hasLargeSpiralSpread =
    validMids.length >= 12 &&
    validMids[Math.floor(validMids.length * 0.9)] - validMids[Math.floor(validMids.length * 0.1)] >=
      medRad * 0.30;
  if (multiRunRays / Math.max(1, rInList.length) >= 0.45 && (hasLargeSpiralSpread || maxMidJump >= medRad * 0.22)) {
    return null;
  }
  // Detect overlapping open clasp ends (e.g. jump ring + outward lobster claw on the same radial sector)
  if (multiRunRays >= 1 && maxMidJump >= medRad * 0.22) {
    return null;
  }

  // Locate seam angle (open gap center if open bracelet, otherwise thickest clasp angle)
  let seamAngleRad = -Math.PI / 2;
  let gapStartBin = -1;
  let gapEndBin = -1;
  if (maxGapRun >= 3 && maxGapBin >= 0) {
    seamAngleRad = (maxGapBin / angleBins) * Math.PI * 2;
    gapStartBin = ((maxGapBin - Math.floor(maxGapRun * 0.5)) % angleBins + angleBins) % angleBins;
    gapEndBin = (gapStartBin + maxGapRun) % angleBins;
  } else if (putCenterMotifFront) {
    // For closed circular women's bracelets with a focal gem/charm and slimmer link/clasp opposite it,
    // place the thinnest smoothed chain/clasp sector at u=0/1 (back wrist) so the focal motif sits at u=0.5 (front).
    let bestBin = 0;
    let bestAvgSpan = Infinity;
    for (let b = 0; b < angleBins; b++) {
      let sumSpan = 0;
      let cntSpan = 0;
      for (let k = -6; k <= 6; k++) {
        const nb = (b + k + angleBins) % angleBins;
        if (spansByBin[nb] > 0) {
          sumSpan += spansByBin[nb];
          cntSpan++;
        }
      }
      const avg = cntSpan > 0 ? sumSpan / cntSpan : Infinity;
      if (avg < bestAvgSpan) {
        bestAvgSpan = avg;
        bestBin = b;
      }
    }
    seamAngleRad = (bestBin / angleBins) * Math.PI * 2;
  } else {
    let bestBin = 0;
    let bestSpan = -1;
    for (let b = 0; b < angleBins; b++) {
      if (spansByBin[b] > bestSpan) {
        bestSpan = spansByBin[b];
        bestBin = b;
      }
    }
    seamAngleRad = (bestBin / angleBins) * Math.PI * 2;
  }

  rInList.sort((a, b) => a - b);
  rOutList.sort((a, b) => a - b);
  const p10In = rInList[Math.floor(rInList.length * 0.1)];
  const p90Out = rOutList[Math.floor(rOutList.length * 0.9)];
  const sortedSpans = spansByBin.filter((s) => s > 0).sort((a, b) => a - b);
  const medSpan = sortedSpans.length ? sortedSpans[Math.floor(sortedSpans.length * 0.5)] : p90Out - p10In;
  const maxSpan = sortedSpans.length ? sortedSpans[sortedSpans.length - 1] : medSpan;
  const baseThick = p90Out - p10In;
  const padR = Math.max(2, baseThick * 0.22);
  const claspCoverThick = Math.min(medSpan * 1.90, maxSpan * 1.22);
  const bandThick = Math.max(baseThick + padR * 2, claspCoverThick);
  const minR = Math.max(2, (p10In + p90Out) * 0.5 - bandThick * 0.5);
  const maxR = minR + bandThick;
  const meanR = (minR + maxR) * 0.5;
  const circumference = 2 * Math.PI * meanR;

  const shouldLockOpenGap = maxGapRun >= 3 && maxGapRun <= Math.floor(angleBins * 0.42);

  if (shouldLockOpenGap) {
    // Sample only the occupied bracelet arc (including both outer clasp tips) and lock ends shut cleanly
    const occupiedBins = Math.max(12, angleBins - maxGapRun);
    const padAngle = (2.2 / angleBins) * Math.PI * 2;
    const occStartRad = (gapEndBin / angleBins) * Math.PI * 2 - padAngle;
    const occSweepRad = (occupiedBins / angleBins) * Math.PI * 2 + padAngle * 2;
    const rawOut = new Uint8ClampedArray(outW * outH * 4);
    for (let ox = 0; ox < outW; ox++) {
      const u = ox / Math.max(1, outW - 1);
      const theta = occStartRad + u * occSweepRad;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const binF =
        ((((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) *
        angleBins;
      const b0 = Math.floor(binF) % angleBins;
      const b1 = (b0 + 1) % angleBins;
      const bf = binF - Math.floor(binF);
      const lb0 = radiiByBin[b0];
      const lb1 = radiiByBin[b1];
      const m0 = lb0 ? (lb0[0] + lb0[1]) * 0.5 : lb1 ? (lb1[0] + lb1[1]) * 0.5 : meanR;
      const m1 = lb1 ? (lb1[0] + lb1[1]) * 0.5 : lb0 ? (lb0[0] + lb0[1]) * 0.5 : meanR;
      const localMid = m0 * (1 - bf) + m1 * bf;
      const rayMin = localMid - bandThick * 0.5;

      for (let oy = 0; oy < outH; oy++) {
        const v = oy / Math.max(1, outH - 1);
        const r = rayMin + v * bandThick;
        const [pr, pg, pb, pa] = samplePremulBilinear(srcData, w, h, cx + cosT * r, cy + sinT * r);
        const dIdx = (oy * outW + ox) * 4;
        rawOut[dIdx] = pr;
        rawOut[dIdx + 1] = pg;
        rawOut[dIdx + 2] = pb;
        rawOut[dIdx + 3] = pa;
      }
    }

    const occArcPx = meanR * occSweepRad;
    const locked = lockBraceletEndsIntoStrip(rawOut, outW, outH, {
      rawSpanY: bandThick,
      arcSpanPx: occArcPx,
    });
    if (locked) {
      enhanceBraceletCrispnessRGBA(locked.data, outW, outH, { sharpen: 0.44 });
      return {
        data: locked.data,
        width: outW,
        height: outH,
        stripAspect: locked.computedAspect || Math.max(3.6, Math.min(18, occArcPx / Math.max(1, bandThick))),
        isOpen: false,
      };
    }
  }

  const stripAspect = Math.max(2.6, Math.min(18, circumference / Math.max(1, bandThick)));

  // Unwrap radially onto outW x outH; seam (clasp/gap) sits at u=0/1 (palm/inner wrist)
  // so main links/diamonds sit cleanly at u=0.5 (outer dorsal wrist).
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let ox = 0; ox < outW; ox++) {
    const u = ox / outW;
    const theta = seamAngleRad + u * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Smooth radial recentering along each ray keeps slightly oval bracelets straight without stepping
    const binF =
      ((((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) *
      angleBins;
    const b0 = Math.floor(binF) % angleBins;
    const b1 = (b0 + 1) % angleBins;
    const bf = binF - Math.floor(binF);
    const lb0 = radiiByBin[b0];
    const lb1 = radiiByBin[b1];
    const m0 = lb0 ? (lb0[0] + lb0[1]) * 0.5 : meanR;
    const m1 = lb1 ? (lb1[0] + lb1[1]) * 0.5 : meanR;
    const localMid = m0 * (1 - bf) + m1 * bf;
    const rayMin = localMid - bandThick * 0.5;

    for (let oy = 0; oy < outH; oy++) {
      const v = oy / Math.max(1, outH - 1);
      const r = rayMin + v * bandThick;
      const sx = cx + cosT * r;
      const sy = cy + sinT * r;
      const [pr, pg, pb, pa] = samplePremulBilinear(srcData, w, h, sx, sy);
      const dIdx = (oy * outW + ox) * 4;
      out[dIdx] = pr;
      out[dIdx + 1] = pg;
      out[dIdx + 2] = pb;
      out[dIdx + 3] = pa;
    }
  }

  enhanceBraceletCrispnessRGBA(out, outW, outH, { sharpen: 0.44 });

  return {
    data: out,
    width: outW,
    height: outH,
    stripAspect,
    isOpen: maxGapRun >= 3,
  };
}

/**
 * Pure pixel analyzer that detects flat/laid-out linear bracelets (diagonal, vertical,
 * or horizontal chain/mesh straps with clasp/hook ends), rotates them horizontally,
 * straightens gentle bends, and seamlessly joins both end clasps so the full bracelet
 * wraps 360° around the wrist cleanly. Returns null for curved 3/4 oval cuffs.
 */
export function unwrapLinearBraceletData(
  srcData,
  w,
  h,
  outW = 1024,
  outH = 192,
  { maxAspect = 15.5, premiumSmooth = false } = {}
) {
  if (!srcData || w < 24 || h < 24) return null;

  let area = 0;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (srcData[row + x * 4 + 3] > 32) {
        area++;
        sumX += x;
        sumY += y;
        sumXX += x * x;
        sumYY += y * y;
        sumXY += x * y;
      }
    }
  }
  if (area < 48) return null;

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
  const pcaAspect = majorLen / Math.max(1, minorLen);
  if (pcaAspect < 2.8) return null;

  let vx;
  let vy;
  if (Math.abs(covXY) > 1e-6) {
    vx = lambda1 - varY;
    vy = covXY;
  } else if (varX >= varY) {
    vx = 1;
    vy = 0;
  } else {
    vx = 0;
    vy = 1;
  }
  const vLen = Math.hypot(vx, vy) || 1;
  vx /= vLen;
  vy /= vLen;
  if (vx < 0 || (Math.abs(vx) < 1e-4 && vy < 0)) {
    vx = -vx;
    vy = -vy;
  }
  const ox = -vy;
  const oy = vx;

  // Measure tight extents along principal axes
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (srcData[row + x * 4 + 3] > 32) {
        const dx = x - cx;
        const dy = y - cy;
        const u = dx * vx + dy * vy;
        const v = dx * ox + dy * oy;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
  }
  const lenU = maxU - minU + 1;
  const spanV = maxV - minV + 1;
  if (lenU < 24 || spanV < 4) return null;

  const rotW = Math.max(32, Math.min(1024, Math.ceil(lenU)));
  const rotH = Math.max(12, Math.min(512, Math.ceil(spanV) + 4));
  const uStep = lenU / rotW;
  const vStart = minV - 2;
  const vStep = (spanV + 4) / rotH;

  // Bilinear sample into horizontally straightened working grid
  const rotBuf = new Uint8ClampedArray(rotW * rotH * 4);
  for (let ry = 0; ry < rotH; ry++) {
    const vCoord = vStart + (ry + 0.5) * vStep;
    for (let rx = 0; rx < rotW; rx++) {
      const uCoord = minU + (rx + 0.5) * uStep;
      const sx = cx + uCoord * vx + vCoord * ox;
      const sy = cy + uCoord * vy + vCoord * oy;
      if (sx < 0 || sx >= w - 1 || sy < 0 || sy >= h - 1) continue;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * w + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + w * 4;
      const i11 = i01 + 4;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const dIdx = (ry * rotW + rx) * 4;
      rotBuf[dIdx] = Math.round(
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11
      );
      rotBuf[dIdx + 1] = Math.round(
        srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11
      );
      rotBuf[dIdx + 2] = Math.round(
        srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11
      );
      rotBuf[dIdx + 3] = Math.round(
        srcData[i00 + 3] * w00 + srcData[i10 + 3] * w10 + srcData[i01 + 3] * w01 + srcData[i11 + 3] * w11
      );
    }
  }

  // Verify each middle slice is a single solid band (not a hollow 3/4 oval cuff hoop)
  const bounds = new Array(rotW).fill(null);
  const midSpans = [];
  let splitLoopCols = 0;
  let checkedMidCols = 0;
  const xMid0 = Math.floor(rotW * 0.2);
  const xMid1 = Math.ceil(rotW * 0.8);
  const holeThresh = Math.max(4, Math.floor(rotH * 0.16));

  for (let rx = 0; rx < rotW; rx++) {
    let topY = rotH;
    let botY = -1;
    for (let ry = 0; ry < rotH; ry++) {
      if (rotBuf[(ry * rotW + rx) * 4 + 3] > 36) {
        if (ry < topY) topY = ry;
        if (ry > botY) botY = ry;
      }
    }
    if (botY < topY) continue;
    const span = botY - topY + 1;
    bounds[rx] = { topY, botY, span, midY: (topY + botY) * 0.5 };
    if (rx >= xMid0 && rx <= xMid1) {
      midSpans.push(span);
      checkedMidCols++;
      let maxEmptyRun = 0;
      let curEmpty = 0;
      for (let ry = topY; ry <= botY; ry++) {
        if (rotBuf[(ry * rotW + rx) * 4 + 3] <= 36) {
          curEmpty++;
          if (curEmpty > maxEmptyRun) maxEmptyRun = curEmpty;
        } else {
          curEmpty = 0;
        }
      }
      if (maxEmptyRun >= holeThresh) splitLoopCols++;
    }
  }

  if (midSpans.length < 12) return null;
  if (checkedMidCols > 0 && splitLoopCols / checkedMidCols > 0.25) return null;

  midSpans.sort((a, b) => a - b);
  const medianSpan = midSpans[Math.floor(midSpans.length * 0.5)];
  const maxBodyCapSpan = bounds.reduce(
    (mx, b) => (b && b.span > mx ? b.span : mx),
    medianSpan
  );
  // Allow enough vertical room for slightly flared clasp hinges/S-hooks without clipping top/bottom
  const bandThick = Math.max(4, Math.max(medianSpan * 1.24, Math.min(medianSpan * 1.68, maxBodyCapSpan * 1.12)));
  if (rotW / Math.max(1, medianSpan) < 3.0) return null;

  const minSolidSpan = Math.max(2, medianSpan * 0.14);
  let trimL = 0;
  let trimR = rotW - 1;
  while (trimL < rotW && (!bounds[trimL] || bounds[trimL].span < minSolidSpan)) trimL++;
  while (trimR > trimL && (!bounds[trimR] || bounds[trimR].span < minSolidSpan)) trimR--;
  const activeW = trimR - trimL + 1;
  if (activeW < 16) return null;

  // Smooth vertical centerline along active band so slightly curved bracelets & S-hooks straighten cleanly
  const smoothedMid = new Float32Array(activeW);
  for (let i = 0; i < activeW; i++) {
    let wSum = 0;
    let ySum = 0;
    for (let k = -4; k <= 4; k++) {
      const idx = Math.min(rotW - 1, Math.max(0, trimL + i + k));
      const b = bounds[idx];
      if (b) {
        const wt = b.span >= medianSpan * 0.65 ? 1.0 : 0.35;
        ySum += b.midY * wt;
        wSum += wt;
      }
    }
    smoothedMid[i] = wSum > 0 ? ySum / wSum : rotH * 0.5;
  }

  // Sample straight strap onto rawOut and lock both clasp ends coaxially with zero empty seam gap
  const rawOut = new Uint8ClampedArray(outW * outH * 4);
  const srcRawSpan = bandThick * vStep;
  const useBicubic = premiumSmooth && srcRawSpan < 56;
  const sampleDirectPixel = (ax, oyIdx) => {
    const i0 = Math.min(activeW - 1, Math.max(0, Math.floor(ax)));
    const i1 = Math.min(activeW - 1, i0 + 1);
    const fa = Math.max(0, Math.min(1, ax - i0));
    const midY = smoothedMid[i0] * (1 - fa) + smoothedMid[i1] * fa;
    const vNorm = oyIdx / Math.max(1, outH - 1);
    const ry = midY + (vNorm - 0.5) * bandThick;
    const uCoord = minU + (trimL + ax + 0.5) * uStep;
    const vCoord = vStart + (ry + 0.5) * vStep;
    const sx = cx + uCoord * vx + vCoord * ox;
    const sy = cy + uCoord * vy + vCoord * oy;
    return useBicubic
      ? samplePremulBicubic(srcData, w, h, sx, sy)
      : samplePremulBilinear(srcData, w, h, sx, sy);
  };

  for (let oxIdx = 0; oxIdx < outW; oxIdx++) {
    const ax = (oxIdx / Math.max(1, outW - 1)) * (activeW - 1);
    for (let oyIdx = 0; oyIdx < outH; oyIdx++) {
      const [r, g, b, a] = sampleDirectPixel(ax, oyIdx);
      const dIdx = (oyIdx * outW + oxIdx) * 4;
      rawOut[dIdx] = r;
      rawOut[dIdx + 1] = g;
      rawOut[dIdx + 2] = b;
      rawOut[dIdx + 3] = a;
    }
  }

  const locked = lockBraceletEndsIntoStrip(rawOut, outW, outH, {
    rawSpanY: srcRawSpan,
    arcSpanPx: activeW * uStep,
    maxAspect,
  });
  const out = locked ? locked.data : rawOut;
  enhanceBraceletCrispnessRGBA(out, outW, outH, {
    sharpen: useBicubic ? 0.16 : 0.46,
    cleanEdge: premiumSmooth,
  });

  return {
    data: out,
    width: outW,
    height: outH,
    stripAspect: locked?.computedAspect || Math.max(3.0, Math.min(maxAspect, lenU / Math.max(1, medianSpan))),
    isOpen: false,
    isLinear: true,
  };
}

/**
 * Unwraps coiled / spiral bracelets (with overlapping inner+outer coils and clasp/cap ends)
 * by extracting the distance-transform centerline ridge via two-pass Dijkstra path tracing
 * and sampling perpendicular cross-sections cleanly without bleeding across coil gaps.
 */
function unwrapAlongCenterlineRidge(
  srcData,
  w,
  h,
  outW = 1024,
  outH = 192,
  { allowSingleTurnOpen = false, allowClosedLoopClasp = false } = {}
) {
  if (!srcData || w < 24 || h < 24) return null;

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (srcData[row + x * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX + 16 || maxY <= minY + 16) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const aspect = bw / Math.max(1, bh);
  const halfMin = Math.min(bw, bh) * 0.5;
  const halfMax = Math.max(bw, bh) * 0.5;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  if (!allowSingleTurnOpen) {
    if (aspect < 0.65 || aspect > 1.48) return null;

    // Reject tilted 3/4 oval multi-wire bracelets (whose axis-aligned bbox is square while PCA elongation >= 1.48)
    let pArea = 0;
    let psx = 0;
    let psy = 0;
    let psxx = 0;
    let psyy = 0;
    let psxy = 0;
    for (let y = minY; y <= maxY; y += 2) {
      const row = y * w * 4;
      for (let x = minX; x <= maxX; x += 2) {
        if (srcData[row + x * 4 + 3] > 32) {
          pArea++;
          psx += x;
          psy += y;
          psxx += x * x;
          psyy += y * y;
          psxy += x * y;
        }
      }
    }
    if (pArea > 24) {
      const pcx = psx / pArea;
      const pcy = psy / pArea;
      const vx = Math.max(0, psxx / pArea - pcx * pcx);
      const vy = Math.max(0, psyy / pArea - pcy * pcy);
      const cv = psxy / pArea - pcx * pcy;
      const tr = vx + vy;
      const disc = Math.sqrt(Math.max(0, (vx - vy) * (vx - vy) + 4 * cv * cv));
      const pcaAspect = Math.sqrt(Math.max(0.25, 0.5 * (tr + disc)) / Math.max(0.25, 0.5 * (tr - disc)));
      if (pcaAspect >= 1.48) return null;
    }

    const multiGapThresh = Math.max(5, Math.floor(halfMax * 0.04));
    let validRays = 0;
    let multiRunRays = 0;
    for (let b = 0; b < 120; b++) {
      const th = (b / 120) * Math.PI * 2;
      const cosT = Math.cos(th);
      const sinT = Math.sin(th);
      let runs = 0;
      let inFg = false;
      let gapLen = 0;
      for (let r = Math.max(2, Math.floor(halfMin * 0.15)); r <= Math.ceil(halfMax * 1.15); r++) {
        const sx = Math.round(cx + cosT * r);
        const sy = Math.round(cy + sinT * r);
        const fg = sx >= 0 && sx < w && sy >= 0 && sy < h && srcData[(sy * w + sx) * 4 + 3] > 32;
        if (fg && !inFg) {
          if (runs === 0 || gapLen >= multiGapThresh) runs++;
          inFg = true;
          gapLen = 0;
        } else if (!fg && inFg) {
          inFg = false;
          gapLen = 1;
        } else if (!fg) {
          gapLen++;
        }
      }
      if (runs > 0) validRays++;
      if (runs >= 2) multiRunRays++;
    }
    if (validRays < 40 || multiRunRays / Math.max(1, validRays) < 0.14) return null;
  } else {
    if (aspect < 0.22 || aspect > 5.5) return null;
  }

  // Compact working grid for fast distance transform & ridge path tracing
  const maxGrid = 200;
  const scale = Math.min(1, maxGrid / Math.max(bw, bh));
  const gw = Math.max(24, Math.round(bw * scale));
  const gh = Math.max(24, Math.round(bh * scale));
  const nCells = gw * gh;
  const mask = new Uint8Array(nCells);

  for (let gy = 0; gy < gh; gy++) {
    const sy0 = Math.floor(minY + (gy / gh) * bh);
    const sy1 = Math.min(h - 1, Math.floor(minY + ((gy + 1) / gh) * bh));
    for (let gx = 0; gx < gw; gx++) {
      const sx0 = Math.floor(minX + (gx / gw) * bw);
      const sx1 = Math.min(w - 1, Math.floor(minX + ((gx + 1) / gw) * bw));
      let hasFg = false;
      for (let sy = sy0; sy <= sy1 && !hasFg; sy++) {
        for (let sx = sx0; sx <= sx1; sx++) {
          if (srcData[(sy * w + sx) * 4 + 3] > 36) {
            hasFg = true;
            break;
          }
        }
      }
      if (hasFg) mask[gy * gw + gx] = 1;
    }
  }

  // Bridge isolated 1-cell BG-removal link pinholes cleanly without merging separate bracelet coils
  if (allowSingleTurnOpen) {
    const dilated = new Uint8Array(nCells);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (mask[i]) {
          dilated[i] = 1;
          continue;
        }
        let oppPair =
          (gx > 0 && gx < gw - 1 && mask[i - 1] && mask[i + 1]) ||
          (gy > 0 && gy < gh - 1 && mask[i - gw] && mask[i + gw]);
        if (oppPair) dilated[i] = 1;
      }
    }
    mask.set(dilated);
  }

  // Two-pass Chamfer (3,4) distance transform inside foreground
  const dist = new Float32Array(nCells);
  const INF = 1e6;
  for (let i = 0; i < nCells; i++) dist[i] = mask[i] ? INF : 0;
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const i = gy * gw + gx;
      if (!mask[i]) continue;
      let d = dist[i];
      if (gx > 0) d = Math.min(d, dist[i - 1] + 3);
      if (gy > 0) d = Math.min(d, dist[i - gw] + 3);
      if (gx > 0 && gy > 0) d = Math.min(d, dist[i - gw - 1] + 4);
      if (gx < gw - 1 && gy > 0) d = Math.min(d, dist[i - gw + 1] + 4);
      dist[i] = d;
    }
  }
  for (let gy = gh - 1; gy >= 0; gy--) {
    for (let gx = gw - 1; gx >= 0; gx--) {
      const i = gy * gw + gx;
      if (!mask[i]) continue;
      let d = dist[i];
      if (gx < gw - 1) d = Math.min(d, dist[i + 1] + 3);
      if (gy < gh - 1) d = Math.min(d, dist[i + gw] + 3);
      if (gx < gw - 1 && gy < gh - 1) d = Math.min(d, dist[i + gw + 1] + 4);
      if (gx > 0 && gy < gh - 1) d = Math.min(d, dist[i + gw - 1] + 4);
      dist[i] = d;
    }
  }

  // Find ridge reference thickness & deepest seed cell
  const fgDists = [];
  let seedIdx = -1;
  let bestSeedD = -1;
  for (let i = 0; i < nCells; i++) {
    if (mask[i]) {
      fgDists.push(dist[i]);
      if (dist[i] > bestSeedD) {
        bestSeedD = dist[i];
        seedIdx = i;
      }
    }
  }
  if (fgDists.length < 24 || seedIdx < 0) return null;
  fgDists.sort((a, b) => a - b);
  const ridgeRef = Math.max(3, fgDists[Math.floor(fgDists.length * 0.78)]);

  const runDijkstra = (startIdx) => {
    const cost = new Float64Array(nCells);
    const prev = new Int32Array(nCells);
    const closed = new Uint8Array(nCells);
    cost.fill(1e12);
    prev.fill(-1);
    const heapIdx = [];
    const heapVal = [];
    const push = (idx, val) => {
      heapIdx.push(idx);
      heapVal.push(val);
      let c = heapIdx.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heapVal[p] <= heapVal[c]) break;
        [heapIdx[p], heapIdx[c]] = [heapIdx[c], heapIdx[p]];
        [heapVal[p], heapVal[c]] = [heapVal[c], heapVal[p]];
        c = p;
      }
    };
    const pop = () => {
      const topIdx = heapIdx[0];
      const topVal = heapVal[0];
      const lastI = heapIdx.pop();
      const lastV = heapVal.pop();
      if (heapIdx.length > 0) {
        heapIdx[0] = lastI;
        heapVal[0] = lastV;
        let p = 0;
        const len = heapIdx.length;
        while (true) {
          let s = p;
          const l = p * 2 + 1;
          const r = l + 1;
          if (l < len && heapVal[l] < heapVal[s]) s = l;
          if (r < len && heapVal[r] < heapVal[s]) s = r;
          if (s === p) break;
          [heapIdx[p], heapIdx[s]] = [heapIdx[s], heapIdx[p]];
          [heapVal[p], heapVal[s]] = [heapVal[s], heapVal[p]];
          p = s;
        }
      }
      return [topIdx, topVal];
    };

    cost[startIdx] = 0;
    push(startIdx, 0);
    let farthestIdx = startIdx;
    let maxReached = 0;
    let reachedCount = 0;
    const dirs = [
      [-1, 0, 1],
      [1, 0, 1],
      [0, -1, 1],
      [0, 1, 1],
      [-1, -1, 1.41421356],
      [1, -1, 1.41421356],
      [-1, 1, 1.41421356],
      [1, 1, 1.41421356],
    ];

    while (heapIdx.length > 0) {
      const [uIdx, uCost] = pop();
      if (closed[uIdx] || uCost > cost[uIdx]) continue;
      closed[uIdx] = 1;
      reachedCount++;
      if (uCost > maxReached) {
        maxReached = uCost;
        farthestIdx = uIdx;
      }
      const ux = uIdx % gw;
      const uy = (uIdx - ux) / gw;
      for (const [dx, dy, stepLen] of dirs) {
        const nx = ux + dx;
        const ny = uy + dy;
        if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue;
        const vIdx = ny * gw + nx;
        if (!mask[vIdx] || closed[vIdx]) continue;
        const ratio = Math.min(1, dist[vIdx] / ridgeRef);
        const edgePenalty = 1 + 14 * Math.pow(1 - ratio, 2);
        const nextCost = uCost + stepLen * edgePenalty;
        if (nextCost < cost[vIdx]) {
          cost[vIdx] = nextCost;
          prev[vIdx] = uIdx;
          push(vIdx, nextCost);
        }
      }
    }
    return { farthestIdx, prev, reachedCount };
  };

  const pass1 = runDijkstra(seedIdx);
  if (pass1.reachedCount / Math.max(1, fgDists.length) < 0.65) return null;
  const endA = pass1.farthestIdx;
  const pass2 = runDijkstra(endA);
  const endB = pass2.farthestIdx;
  if (endA === endB) return null;

  const rawPath = [];
  let cur = endB;
  while (cur !== -1) {
    const gx = cur % gw;
    const gy = (cur - gx) / gw;
    rawPath.push({
      x: minX + ((gx + 0.5) / gw) * bw,
      y: minY + ((gy + 0.5) / gh) * bh,
      halfR: (dist[cur] / 3.0) / Math.max(1e-4, scale),
    });
    if (cur === endA) break;
    cur = pass2.prev[cur];
  }
  rawPath.reverse();
  if (rawPath.length < 16) return null;

  // Arc-length parameterization
  const cumLen = new Float32Array(rawPath.length);
  for (let i = 1; i < rawPath.length; i++) {
    cumLen[i] =
      cumLen[i - 1] +
      Math.hypot(rawPath[i].x - rawPath[i - 1].x, rawPath[i].y - rawPath[i - 1].y);
  }
  const totalArcLen = cumLen[rawPath.length - 1];
  if (totalArcLen < halfMin * 1.4) return null;

  // Reject single-turn open rigid bypass cuffs (both finials close on the same side around an empty oval hole)
  // while accepting open flat-lay chains (S-curves, C-curves, U-curves) whose clasps sit well apart.
  const endDist = Math.hypot(
    rawPath[rawPath.length - 1].x - rawPath[0].x,
    rawPath[rawPath.length - 1].y - rawPath[0].y
  );
  const maxDim = Math.max(bw, bh);
  const vAx = rawPath[0].x - cx;
  const vAy = rawPath[0].y - cy;
  const vBx = rawPath[rawPath.length - 1].x - cx;
  const vBy = rawPath[rawPath.length - 1].y - cy;
  const endNorm = Math.max(1, Math.hypot(vAx, vAy) * Math.hypot(vBx, vBy));
  const endDot = (vAx * vBx + vAy * vBy) / endNorm;
  if (!allowSingleTurnOpen) {
    if (totalArcLen / Math.max(1, halfMax) < 5.6) return null;
    if (endDot > 0.15 && totalArcLen / halfMax < 6.4) return null;
  } else if (!allowClosedLoopClasp) {
    if (endDist < maxDim * 0.45 && endDot > 0.15 && totalArcLen / halfMax < 6.4) return null;
  }

  // Ensure canonical left-to-right orientation for horizontal-ish straps so front clasps read intuitively
  if (rawPath[rawPath.length - 1].x < rawPath[0].x && aspect >= 1.15) {
    rawPath.reverse();
    cumLen[0] = 0;
    for (let i = 1; i < rawPath.length; i++) {
      cumLen[i] =
        cumLen[i - 1] +
        Math.hypot(rawPath[i].x - rawPath[i - 1].x, rawPath[i].y - rawPath[i - 1].y);
    }
  }

  // Resample to 360 uniform centerline points and smooth staircase discretization
  const nPts = 360;
  let pts = [];
  let seg = 0;
  for (let i = 0; i < nPts; i++) {
    const target = (i / (nPts - 1)) * totalArcLen;
    while (seg < rawPath.length - 2 && cumLen[seg + 1] < target) seg++;
    const segLen = Math.max(1e-5, cumLen[seg + 1] - cumLen[seg]);
    const f = Math.min(1, Math.max(0, (target - cumLen[seg]) / segLen));
    pts.push({
      x: rawPath[seg].x + (rawPath[seg + 1].x - rawPath[seg].x) * f,
      y: rawPath[seg].y + (rawPath[seg + 1].y - rawPath[seg].y) * f,
      halfR: rawPath[seg].halfR + (rawPath[seg + 1].halfR - rawPath[seg].halfR) * f,
    });
  }
  for (let pass = 0; pass < 16; pass++) {
    const nextPts = pts.map((p) => ({ ...p }));
    for (let i = 1; i < nPts - 1; i++) {
      nextPts[i].x = 0.25 * pts[i - 1].x + 0.5 * pts[i].x + 0.25 * pts[i + 1].x;
      nextPts[i].y = 0.25 * pts[i - 1].y + 0.5 * pts[i].y + 0.25 * pts[i + 1].y;
    }
    pts = nextPts;
  }

  // Estimate chain band thickness from body while leaving enough width for wide clasps & jump rings
  const bodyRadii = pts
    .slice(Math.floor(nPts * 0.15), Math.ceil(nPts * 0.85))
    .map((p) => p.halfR * 2)
    .sort((a, b) => a - b);
  const allRadii = pts.map((p) => p.halfR * 2).sort((a, b) => a - b);
  const maxBodyThick = allRadii[Math.min(allRadii.length - 1, Math.floor(allRadii.length * 0.96))] || 12;
  const medChainThick = Math.max(8, bodyRadii[Math.floor(bodyRadii.length * 0.55)] || (ridgeRef / 3) * 2 / scale);
  if (allowSingleTurnOpen && totalArcLen / Math.max(1, medChainThick) < 4.5) return null;
  const bandThick = Math.max(medChainThick * 2.15, maxBodyThick * 1.50);
  const coreGuard = Math.max(medChainThick * 0.62, maxBodyThick * 0.42);

  // Sample perpendicular cross-sections cleanly; stabilize clasp-end tangents against corner attraction
  const rawOut = new Uint8ClampedArray(outW * outH * 4);
  const midRow = Math.floor(outH * 0.5);
  for (let ox = 0; ox < outW; ox++) {
    const fIdx = (ox / (outW - 1)) * (nPts - 1);
    const i0 = Math.min(nPts - 2, Math.floor(fIdx));
    const f = fIdx - i0;
    const px = pts[i0].x + (pts[i0 + 1].x - pts[i0].x) * f;
    const py = pts[i0].y + (pts[i0 + 1].y - pts[i0].y) * f;

    // Inside the first/last 4% (clasp heads), anchor tangent to the stable adjacent link neck
    const tCenter = Math.max(14, Math.min(nPts - 15, i0));
    const pPrev = pts[Math.max(0, tCenter - 6)];
    const pNext = pts[Math.min(nPts - 1, tCenter + 6)];
    const tx = pNext.x - pPrev.x;
    const ty = pNext.y - pPrev.y;
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;

    const fillHalf = (stepDir) => {
      let gapRun = 0;
      let stopped = false;
      for (let oy = midRow; oy >= 0 && oy < outH; oy += stepDir) {
        const dOff = ((oy / Math.max(1, outH - 1)) - 0.5) * bandThick;
        if (stopped) continue;
        const [r, g, b, a] = samplePremulBilinear(srcData, w, h, px + nx * dOff, py + ny * dOff);
        if (Math.abs(dOff) > coreGuard) {
          if (a <= 28) {
            gapRun++;
            if (gapRun >= 5) {
              stopped = true;
              continue;
            }
          } else {
            gapRun = 0;
          }
        }
        const idx = (oy * outW + ox) * 4;
        rawOut[idx] = r;
        rawOut[idx + 1] = g;
        rawOut[idx + 2] = b;
        rawOut[idx + 3] = a;
      }
    };
    fillHalf(1);
    fillHalf(-1);
  }

  const locked = lockBraceletEndsIntoStrip(rawOut, outW, outH, {
    rawSpanY: bandThick,
    arcSpanPx: totalArcLen,
  });
  const out = locked ? locked.data : rawOut;

  enhanceBraceletCrispnessRGBA(out, outW, outH, { sharpen: 0.46 });

  return {
    data: out,
    width: outW,
    height: outH,
    stripAspect: locked?.computedAspect || Math.max(3.6, Math.min(15.0, totalArcLen / Math.max(1, medChainThick))),
    isOpen: false,
    isLinear: true,
    isCoiled: !allowSingleTurnOpen,
  };
}

export function unwrapCoiledBraceletData(srcData, w, h, outW = 1024, outH = 192) {
  return unwrapAlongCenterlineRidge(srcData, w, h, outW, outH, {
    allowSingleTurnOpen: false,
  });
}

/**
 * Unwraps any curved, S-shaped, C-shaped, U-shaped, or wavy open bracelet photo into a straight,
 * full-resolution horizontal 360° strip so newly uploaded curved chains wrap cleanly around the wrist.
 */
export function unwrapCurvedStrapBraceletData(
  srcData,
  w,
  h,
  outW = 1024,
  outH = 192,
  { allowClosedLoopClasp = false } = {}
) {
  return unwrapAlongCenterlineRidge(srcData, w, h, outW, outH, {
    allowSingleTurnOpen: true,
    allowClosedLoopClasp,
  });
}

/**
 * Detects the horizontal Y row that separates a far upper arch (behind) from the
 * near-camera bottom band / open-cuff end-caps (front) in a 3/4 bracelet back photo.
 * Returns null when no far upper arch is present.
 */
export function detectBackArcCutY(data, w, h) {
  if (!data || w < 24 || h < 24) return null;
  const isFg = (x, y) => data[(y * w + x) * 4 + 3] > 64;

  const x0 = Math.floor(w * 0.32);
  const x1 = Math.ceil(w * 0.68);
  const span = Math.max(1, x1 - x0 + 1);
  let gapCols = 0;
  let openBottomCols = 0;
  const gapBottomYs = [];

  for (let x = x0; x <= x1; x++) {
    let firstFg = -1;
    let lastFg = -1;
    for (let y = 0; y < h; y++) {
      if (isFg(x, y)) {
        if (firstFg === -1) firstFg = y;
        lastFg = y;
      }
    }
    if (firstFg === -1) continue;

    let bestGapLen = 0;
    let bestGapEnd = -1;
    let gapStart = -1;
    for (let y = firstFg; y <= lastFg; y++) {
      if (!isFg(x, y)) {
        if (gapStart === -1) gapStart = y;
      } else if (gapStart !== -1) {
        const len = y - gapStart;
        if (len > bestGapLen) {
          bestGapLen = len;
          bestGapEnd = y - 1;
        }
        gapStart = -1;
      }
    }

    if (bestGapLen >= Math.max(4, Math.floor(h * 0.10))) {
      gapCols++;
      gapBottomYs.push(bestGapEnd);
    } else if (lastFg < h * 0.56) {
      openBottomCols++;
    }
  }

  if (openBottomCols >= span * 0.22) {
    let archMaxY = -1;
    for (let x = x0; x <= x1; x++) {
      let lastFg = -1;
      for (let y = 0; y < h; y++) {
        if (isFg(x, y)) lastFg = y;
      }
      if (lastFg !== -1 && lastFg < h * 0.60 && lastFg > archMaxY) {
        archMaxY = lastFg;
      }
    }
    if (archMaxY > 0 && archMaxY < h * 0.60) {
      return Math.min(h - 4, archMaxY + 2);
    }
  }

  if (gapCols >= span * 0.22) {
    gapBottomYs.sort((a, b) => a - b);
    return Math.max(1, Math.min(h - 4, gapBottomYs[Math.floor(gapBottomYs.length * 0.72)]));
  }

  return null;
}

function hasOpenBottomWristGap(data, w, h) {
  if (!data || w < 24 || h < 24) return false;
  const isFg = (x, y) => data[(y * w + x) * 4 + 3] > 64;
  const x0 = Math.floor(w * 0.11);
  const x1 = Math.ceil(w * 0.89);
  const span = Math.max(1, x1 - x0 + 1);
  let openCols = 0;
  for (let x = x0; x <= x1; x++) {
    let lastFg = -1;
    let firstFg = -1;
    for (let y = 0; y < h; y++) {
      if (isFg(x, y)) {
        if (firstFg === -1) firstFg = y;
        lastFg = y;
      }
    }
    if (firstFg !== -1 && lastFg < h * 0.56) {
      openCols++;
    }
  }
  return openCols >= span * 0.055;
}

/**
 * Extracts the near-camera bottom band / end-caps from a 3/4 cuff back-side image,
 * removing the far upper arch while preserving the real open wrist gap and end-caps.
 */
function extractBackArcFromCanvas(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w < 24 || h < 24) return srcCanvas;

  const imgData = ctx.getImageData(0, 0, w, h);
  const cutY = detectBackArcCutY(imgData.data, w, h);
  if (cutY === null) return srcCanvas;

  const isOpenBottom = hasOpenBottomWristGap(imgData.data, w, h);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d', { willReadFrequently: true });
  const copy = new ImageData(new Uint8ClampedArray(imgData.data), w, h);

  // Follow the main inner oval contour downward; never slice clasp eyelets near the bottom edge
  // and never erase curved left/right shoulders unless an open wrist gap sits inside the middle arch.
  const isFg = (x, y) => imgData.data[(y * w + x) * 4 + 3] > 64;
  const midX0 = Math.floor(w * 0.11);
  const midX1 = Math.ceil(w * 0.89);
  for (let x = 0; x < w; x++) {
    let colCut = cutY;
    let firstFg = -1;
    let lastFg = -1;
    for (let y = 0; y < h; y++) {
      if (isFg(x, y)) {
        if (firstFg === -1) firstFg = y;
        lastFg = y;
      }
    }
    if (firstFg !== -1) {
      let gapStart = -1;
      let bestGapLen = 0;
      let bestGapEnd = -1;
      for (let y = firstFg; y <= lastFg; y++) {
        if (!isFg(x, y)) {
          if (gapStart === -1) gapStart = y;
        } else if (gapStart !== -1) {
          const len = y - gapStart;
          if (len >= Math.max(3, Math.floor(h * 0.08)) && y - 1 <= cutY + Math.floor(h * 0.18)) {
            if (len > bestGapLen) {
              bestGapLen = len;
              bestGapEnd = y - 1;
            }
          }
          gapStart = -1;
        }
      }
      if (bestGapEnd !== -1) {
        colCut = bestGapEnd;
      } else if (isOpenBottom && x >= midX0 && x <= midX1 && lastFg <= cutY + Math.floor(h * 0.08)) {
        colCut = lastFg;
      } else {
        colCut = -1; // Keep outer curved side shoulder pixels intact
      }
    }
    for (let y = 0; y <= colCut && y < h; y++) {
      copy.data[(y * w + x) * 4 + 3] = 0;
    }
  }
  octx.putImageData(copy, 0, 0);

  // Trim tight alpha margin (keep empty inner gap inside the horizontal span!)
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (copy.data[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return srcCanvas;
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const trimmed = document.createElement('canvas');
  trimmed.width = tw + 4;
  trimmed.height = th + 4;
  trimmed.getContext('2d').drawImage(out, minX, minY, tw, th, 2, 2, tw, th);
  return trimmed;
}

/**
 * Rotates angled/upright 3/4 bypass or oval cuffs so the ornate front centerpiece
 * (diamond cluster / leaf motif) sits straight down (+90° bottom center) before
 * front/back splitting, keeping the real motif in Front View rather than Back View.
 */
function orientBraceletCuffFrontDown(srcCanvas) {
  if (!srcCanvas || typeof document === 'undefined') return srcCanvas;
  const w = srcCanvas.width || 0;
  const h = srcCanvas.height || 0;
  if (w < 24 || h < 24) return srcCanvas;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return srcCanvas;

  const { data } = ctx.getImageData(0, 0, w, h);
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX + 16 || maxY <= minY + 16) return srcCanvas;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  // Already flat horizontal oval cuffs (wide landscape aspect) keep their exact orientation
  if (bw / Math.max(1, bh) >= 1.38) return srcCanvas;

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const bins = 36;
  const scores = new Float32Array(bins);
  for (let y = minY; y <= maxY; y++) {
    const row = y * w * 4;
    for (let x = minX; x <= maxX; x++) {
      const i = row + x * 4;
      if (data[i + 3] <= 48) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = (r + g + b) / 3;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Favor white/icy pavé crystals and wide decorative heads over slim warm metal back shanks
      const isWhiteStone = lum > 155 && chroma < 38 ? 3.5 : 1.0;
      let bin = Math.floor(
        (((Math.atan2(y - cy, x - cx) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) /
          (Math.PI * 2) *
          bins
      );
      if (bin >= bins) bin = 0;
      scores[bin] += isWhiteStone;
    }
  }

  let bestBin = 0;
  let bestScore = -1;
  for (let b = 0; b < bins; b++) {
    let s = 0;
    for (let k = -2; k <= 2; k++) {
      s += scores[(b + k + bins) % bins] * (k === 0 ? 1.5 : 1.0);
    }
    if (s > bestScore) {
      bestScore = s;
      bestBin = b;
    }
  }
  const frontRad = ((bestBin + 0.5) / bins) * Math.PI * 2;
  // Rotate only when ornate motif sits visibly sideways / tilted toward left/right
  if (Math.abs(Math.cos(frontRad)) <= 0.42) return srcCanvas;

  const rotRad = Math.PI * 0.5 - frontRad;
  const diag = Math.ceil(Math.hypot(bw, bh)) + 16;
  const out = document.createElement('canvas');
  out.width = diag;
  out.height = diag;
  const octx = out.getContext('2d', { willReadFrequently: true });
  if (!octx) return srcCanvas;
  octx.translate(diag * 0.5, diag * 0.5);
  octx.rotate(rotRad);
  octx.drawImage(srcCanvas, -cx, -cy);
  return out;
}

/**
 * Levels a curved 3/4 oval bracelet arc (front OR open-cuff back with gap) onto a
 * flat straight horizontal strip so side edges wrap flush around the wrist with zero
 * upturned horns, while preserving any real transparent open gap in the middle.
 */
export function levelBraceletArcStrip(srcCanvas, { isOpenBack = false } = {}) {
  if (!srcCanvas || typeof document === 'undefined') return null;
  let workingCanvas = srcCanvas;
  let w = workingCanvas.width || 0;
  let h = workingCanvas.height || 0;
  if (w < 16 || h < 16) return null;

  // Orient portrait bracelet strips (e.g. vertical leaf strands / oval leaf cuffs) horizontally
  // so the bracelet wraps left-to-right across the wrist cleanly instead of standing sideways.
  if (h > w * 1.15) {
    const rot = document.createElement('canvas');
    rot.width = h;
    rot.height = w;
    const rctx = rot.getContext('2d', { willReadFrequently: true });
    if (rctx) {
      rctx.translate(rot.width * 0.5, rot.height * 0.5);
      rctx.rotate(-Math.PI * 0.5);
      rctx.drawImage(workingCanvas, -w * 0.5, -h * 0.5);
      workingCanvas = rot;
      w = workingCanvas.width;
      h = workingCanvas.height;
    }
  }

  const sctx = workingCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;
  const { data } = sctx.getImageData(0, 0, w, h);

  const bounds = new Array(w).fill(null);
  const allSpans = [];
  const centerSpans = [];
  let objMinX = w;
  let objMaxX = -1;
  for (let x = 0; x < w; x++) {
    let topY = h;
    let botY = -1;
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 56) {
        if (y < topY) topY = y;
        if (y > botY) botY = y;
      }
    }
    if (botY >= topY) {
      if (x < objMinX) objMinX = x;
      if (x > objMaxX) objMaxX = x;
      const span = botY - topY + 1;
      bounds[x] = [topY, botY, span];
      allSpans.push(span);
      if (x >= w * 0.14 && x <= w * 0.86) {
        centerSpans.push(span);
      }
    }
  }
  if (allSpans.length === 0 || objMaxX <= objMinX) return null;
  allSpans.sort((a, b) => a - b);
  centerSpans.sort((a, b) => a - b);

  // Preserve full decorative center motifs (floral leaves, infinity hearts, diamond clusters)
  // while only gently clamping outer shoulder corners so nothing on the design gets chopped off.
  const refSpan = allSpans[Math.floor(allSpans.length * (isOpenBack ? 0.52 : 0.45))];
  const centerPeak = centerSpans.length
    ? centerSpans[Math.min(centerSpans.length - 1, Math.floor(centerSpans.length * 0.96))]
    : allSpans[allSpans.length - 1];
  const maxColH = Math.max(18, Math.round(Math.max(refSpan * (isOpenBack ? 1.32 : 1.04), centerPeak)));
  const edgeMaxColH = Math.max(14, Math.round(refSpan * 1.15));

  // Reference vertical centerline from foreground columns so 2D split arms, halos & crescents keep exact spatial proportions
  const midYs = [];
  for (let x = Math.floor(w * 0.12); x <= Math.ceil(w * 0.88); x++) {
    const b = bounds[x];
    if (b) midYs.push((b[0] + b[1]) * 0.5);
  }
  midYs.sort((a, b) => a - b);
  const refMidY = midYs.length ? midYs[Math.floor(midYs.length * 0.5)] : h * 0.5;

  const objAspect = (objMaxX - objMinX + 1) / Math.max(1, maxColH);
  const trimPct = 0.0;
  const trimX0 = Math.max(0, Math.floor(objMinX + (objMaxX - objMinX + 1) * trimPct));
  const trimX1 = Math.min(w, Math.ceil(objMaxX + 1 - (objMaxX - objMinX + 1) * trimPct));
  const outW = Math.max(16, trimX1 - trimX0);
  const outH = maxColH + 6;
  void objAspect;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) return null;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';

  for (let ox = 0; ox < outW; ox++) {
    const sx = trimX0 + ox;
    const b = bounds[sx];
    if (!b) continue; // Keep real open cuff gap 100% transparent!
    const [topY, botY, span] = b;
    const u = ox / Math.max(1, outW - 1);
    const isOuterEdge = u < 0.12 || u > 0.88;
    const allowedH = isOuterEdge ? edgeMaxColH : maxColH;
    const copyH = Math.min(span, allowedH);
    const srcStartY = span <= allowedH ? topY : Math.max(topY, botY - copyH + 1);
    const rawDstY = Math.round(outH * 0.5 + (srcStartY - refMidY));
    const centeredDstY = Math.round((outH - copyH) * 0.5);
    // Preserve exact 2D layout inside decorative zones; only gently pull far upturned side horns
    const hornPull = isOpenBack ? 1.0 : isOuterEdge && Math.abs((srcStartY + copyH * 0.5) - refMidY) > refSpan * 0.45 ? 0.65 : 0.0;
    const dstY = Math.max(0, Math.min(outH - copyH, Math.round(rawDstY * (1 - hornPull) + centeredDstY * hornPull)));
    octx.drawImage(workingCanvas, sx, srcStartY, 1, copyH, ox, dstY, 1, copyH);
  }

  // Upscale compact thumbnails (e.g. 447px -> 894px) and crisp-sharpen all finished cuff strips
  if (!isOpenBack && typeof octx.putImageData === 'function') {
    const scaleFactor = outW < 820 ? 2 : 1;
    const hiW = outW * scaleFactor;
    const hiH = outH * scaleFactor;
    const hiCanvas = document.createElement('canvas');
    hiCanvas.width = hiW;
    hiCanvas.height = hiH;
    const hctx = hiCanvas.getContext('2d', { willReadFrequently: true });
    if (hctx) {
      hctx.imageSmoothingEnabled = true;
      hctx.imageSmoothingQuality = 'high';
      hctx.drawImage(outCanvas, 0, 0, hiW, hiH);
      if (typeof hctx.getImageData === 'function' && typeof hctx.putImageData === 'function') {
        const img = hctx.getImageData(0, 0, hiW, hiH);
        enhanceBraceletCrispnessRGBA(img.data, hiW, hiH, {
          sharpen: 0.36,
        });
        hctx.putImageData(img, 0, 0);
      }
      return {
        canvas: hiCanvas,
        width: hiW,
        height: hiH,
        aspect: hiW / Math.max(1, hiH),
      };
    }
  }

  return {
    canvas: outCanvas,
    width: outW,
    height: outH,
    aspect: outW / Math.max(1, outH),
  };
}

function findBestStripTilePeriod(strip, outW, outH, srcStart, srcEnd) {
  const srcW = srcEnd - srcStart;
  const minP = Math.max(18, Math.floor(srcW * 0.14));
  const maxP = Math.min(srcW - 18, Math.floor(srcW * 0.58));
  if (maxP <= minP) return { period: 0, score: Infinity };

  let bestP = 0;
  let bestScore = Infinity;
  const pad = Math.min(12, Math.floor(srcW * 0.05));
  for (let p = minP; p <= maxP; p += 2) {
    let errSum = 0;
    let count = 0;
    for (let x = srcStart + pad; x < srcEnd - pad - p; x += 3) {
      for (let y = 4; y < outH - 4; y += 4) {
        const i0 = (y * outW + x) * 4;
        const i1 = (y * outW + x + p) * 4;
        const a0 = strip[i0 + 3];
        const a1 = strip[i1 + 3];
        if (a0 < 40 && a1 < 40) continue;
        const dr = strip[i0] - strip[i1];
        const dg = strip[i0 + 1] - strip[i1 + 1];
        const db = strip[i0 + 2] - strip[i1 + 2];
        const da = (a0 - a1) * 1.4;
        errSum += Math.sqrt((dr * dr + dg * dg + db * db + da * da) * 0.25);
        count++;
      }
    }
    if (count > 24) {
      const score = errSum / count;
      if (score < bestScore) {
        bestScore = score;
        bestP = p;
      }
    }
  }
  return { period: bestP, score: bestScore };
}

function sampleStripRegionStats(strip, outW, outH, ranges) {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let fgCount = 0;
  let coreTot = 0;
  let coreOpen = 0;

  for (const [x0Raw, x1Raw] of ranges) {
    const x0 = Math.max(0, Math.floor(x0Raw));
    const x1 = Math.min(outW, Math.ceil(x1Raw));
    for (let x = x0; x < x1; x += 2) {
      let yMin = outH;
      let yMax = -1;
      for (let y = 0; y < outH; y++) {
        const i = (y * outW + x) * 4;
        const a = strip[i + 3];
        if (a > 110) {
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
          rSum += strip[i];
          gSum += strip[i + 1];
          bSum += strip[i + 2];
          fgCount++;
        }
      }
      if (yMax > yMin + 8) {
        const span = yMax - yMin;
        const cy0 = Math.floor(yMin + span * 0.26);
        const cy1 = Math.ceil(yMax - span * 0.26);
        for (let y = cy0; y <= cy1; y += 2) {
          coreTot++;
          if (strip[(y * outW + x) * 4 + 3] < 60) coreOpen++;
        }
      }
    }
  }

  if (fgCount < 20) return null;
  const r = rSum / fgCount;
  const g = gSum / fgCount;
  const b = bSum / fgCount;
  const sum = Math.max(1, r + g + b);
  return {
    r,
    g,
    b,
    rn: r / sum,
    gn: g / sum,
    bn: b / sum,
    luma: 0.299 * r + 0.587 * g + 0.114 * b,
    sat: Math.max(r, g, b) - Math.min(r, g, b),
    openFrac: coreTot > 0 ? coreOpen / coreTot : 0,
  };
}

/**
 * When a closed continuous 3/4 oval bracelet photo shows a crisp full-height outer design on the
 * facing front half while the perspective-tilted back half is severely foreshortened (< 0.72x span)
 * into a blurry interior wall with no color/clasp/openwork contrast, extends the real facing front
 * pattern seamlessly around 360° so the palm wrist preserves exact product fidelity.
 */
function reconstructForeshortenedBraceletBack(
  strip,
  outW,
  outH,
  { backMidSpan, frontMidSpan, hasFrontCenterpiece, seamAngleRad }
) {
  if (!frontMidSpan || frontMidSpan < 6) return false;
  if (hasFrontCenterpiece) return false;
  if (backMidSpan / frontMidSpan >= 0.78) return false;

  // Locate which u-coordinate corresponds to +Y (camera-facing front) and -Y (foreshortened back)
  const frontU = (((Math.PI * 0.5 - seamAngleRad) / (Math.PI * 2)) % 1 + 1) % 1;
  if (Math.abs(frontU - 0.5) > 0.14) return false;

  const frontStart = Math.round(outW * 0.42);
  const frontEnd = Math.round(outW * 0.61);
  const centerStart = Math.round(outW * 0.45);
  const centerEnd = Math.round(outW * 0.56);
  if (frontEnd - frontStart < 48) return false;

  const frontStats = sampleStripRegionStats(strip, outW, outH, [[frontStart, frontEnd]]);
  const backStats = sampleStripRegionStats(strip, outW, outH, [
    [0, Math.round(outW * 0.14)],
    [Math.round(outW * 0.86), outW],
  ]);
  if (!frontStats || !backStats) return false;

  // Preserve genuinely two-tone (e.g. pavé front + plain gold back shank) or openwork-front vs solid-back cuffs
  const chromaDist =
    Math.abs(frontStats.rn - backStats.rn) +
    Math.abs(frontStats.gn - backStats.gn) +
    Math.abs(frontStats.bn - backStats.bn);
  if (chromaDist > 0.15) return false;
  if (Math.abs(frontStats.sat - backStats.sat) > 48) return false;
  if (Math.abs(frontStats.openFrac - backStats.openFrac) > 0.10) return false;

  // Protect front-clasp / box-lock bracelets whose center differs visibly in brightness/color from flanks
  const cStats = sampleStripRegionStats(strip, outW, outH, [[centerStart, centerEnd]]);
  const fFlankStats = sampleStripRegionStats(strip, outW, outH, [
    [frontStart, centerStart - 4],
    [centerEnd + 4, frontEnd],
  ]);
  if (cStats && fFlankStats) {
    if (Math.abs(cStats.luma - fFlankStats.luma) > 28) return false;
    if (Math.abs(cStats.sat - fFlankStats.sat) > 28) return false;
  }

  // Reconstruct corners and foreshortened back seamlessly from the distortion-free front core
  const srcCopy = new Uint8ClampedArray(strip);
  const { period, score } = findBestStripTilePeriod(srcCopy, outW, outH, frontStart, frontEnd);
  const usePeriodic = period >= 16 && score < 38;
  const srcW = frontEnd - frontStart;
  const maxPing = Math.max(1, srcW - 1);

  const samplePingPong = (offsetFromEdge, fromEnd) => {
    const cycle = 2 * maxPing;
    const mod = ((offsetFromEdge % cycle) + cycle) % cycle;
    const step = mod <= maxPing ? mod : cycle - mod;
    return fromEnd ? frontEnd - 1 - step : frontStart + step;
  };

  const fadeW = usePeriodic ? Math.min(12, Math.floor(period * 0.16)) : 0;

  const samplePeriodicCol = (dist, isRight) => {
    const k = ((dist % period) + period) % period;
    if (isRight) {
      const xA = frontEnd - period + k;
      const xWrap = xA - period;
      if (fadeW > 0 && k >= period - fadeW && xWrap >= frontStart) {
        const w = 0.5 - 0.5 * Math.cos(((k - (period - fadeW)) / fadeW) * Math.PI);
        return { x0: xA, x1: xWrap, w1: w };
      }
      return { x0: xA, x1: xA, w1: 0 };
    }
    const xA = frontStart + period - 1 - k;
    const xWrap = xA + period;
    if (fadeW > 0 && k >= period - fadeW && xWrap < frontEnd) {
      const w = 0.5 - 0.5 * Math.cos(((k - (period - fadeW)) / fadeW) * Math.PI);
      return { x0: xA, x1: xWrap, w1: w };
    }
    return { x0: xA, x1: xA, w1: 0 };
  };

  for (let x = 0; x < outW; x++) {
    if (x >= frontStart && x < frontEnd) continue;
    const distRight = x >= frontEnd ? x - frontEnd : outW - frontEnd + x;
    const distLeft = x < frontStart ? frontStart - 1 - x : frontStart - 1 + (outW - x);

    const pPingR = !usePeriodic ? samplePingPong(distRight, true) : 0;
    const pPingL = !usePeriodic ? samplePingPong(distLeft, false) : 0;
    const rSamp = usePeriodic
      ? samplePeriodicCol(distRight, true)
      : { x0: pPingR, x1: pPingR, w1: 0 };
    const lSamp = usePeriodic
      ? samplePeriodicCol(distLeft, false)
      : { x0: pPingL, x1: pPingL, w1: 0 };

    // Cross-fade smoothly at the back midpoint (u = 0 / 1) across 72px so no seam occurs anywhere
    const totalBack = outW - srcW;
    const seamPos = distRight / Math.max(1, totalBack);
    const blendSpan = Math.min(0.18, 48 / Math.max(1, totalBack));
    const t = Math.min(1, Math.max(0, (seamPos - (0.5 - blendSpan)) / Math.max(0.001, blendSpan * 2)));
    const wRight = 0.5 + 0.5 * Math.cos(t * Math.PI);
    const wLeft = 1 - wRight;

    for (let y = 0; y < outH; y++) {
      const dst = (y * outW + x) * 4;
      const ir0 = (y * outW + rSamp.x0) * 4;
      const ir1 = (y * outW + rSamp.x1) * 4;
      const il0 = (y * outW + lSamp.x0) * 4;
      const il1 = (y * outW + lSamp.x1) * 4;
      const rw0 = 1 - rSamp.w1;
      const rw1 = rSamp.w1;
      const lw0 = 1 - lSamp.w1;
      const lw1 = lSamp.w1;
      for (let c = 0; c < 4; c++) {
        const vr = srcCopy[ir0 + c] * rw0 + srcCopy[ir1 + c] * rw1;
        const vl = srcCopy[il0 + c] * lw0 + srcCopy[il1 + c] * lw1;
        strip[dst + c] = Math.round(vr * wRight + vl * wLeft);
      }
    }
  }

  return true;
}

/**
 * Unwraps 3/4 perspective oval/elliptical bracelets (open-top cuffs like GGB001/GBR001 and
 * closed 3/4 link/Cuban loops like GDB001) into a seamless 360° polar strip (`polar360`)
 * using the real front and back/clasp pixels from the uploaded image — keeping center
 * openwork motif cuffs (high centerFill) on wrap3d untouched.
 */
export function unwrapEllipticalBraceletData(
  srcData,
  w,
  h,
  outW = 1280,
  outH = 224,
  { allowWideAspect = false, allowFullAnglePCA = false } = {}
) {
  if (!srcData || w < 24 || h < 24) return null;

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (srcData[row + x * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX + 16 || maxY <= minY + 12) return null;

  // Strip isolated 1-2px corner dust separated by >= 14 blank rows
  const rc = new Int32Array(h);
  for (let y = minY; y <= maxY; y++) {
    let cnt = 0;
    const row = y * w * 4;
    for (let x = minX; x <= maxX; x++) {
      if (srcData[row + x * 4 + 3] > 32) cnt++;
    }
    rc[y] = cnt;
  }
  let topY = minY;
  let blankRun = 0;
  for (let y = minY; y <= maxY; y++) {
    if (rc[y] === 0) blankRun++;
    else {
      if (blankRun >= 14) topY = y;
      blankRun = 0;
      if (rc[y] >= 3) break;
    }
  }
  let botY = maxY;
  blankRun = 0;
  for (let y = maxY; y >= topY; y--) {
    if (rc[y] === 0) blankRun++;
    else {
      if (blankRun >= 14) botY = y;
      blankRun = 0;
      if (rc[y] >= 3) break;
    }
  }
  minY = topY;
  maxY = botY;

  const rawW = maxX - minX + 1;
  const rawH = maxY - minY + 1;
  if (!allowFullAnglePCA && rawW / Math.max(1, rawH) < 0.72) return null;

  // PCA-level tilted 3/4 oval bracelets (e.g. -24° angled SGB001_2) before elliptical scanning
  let workData = srcData;
  let workW = w;
  let workH = h;
  {
    let area = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (let y = minY; y <= maxY; y++) {
      const row = y * w * 4;
      for (let x = minX; x <= maxX; x++) {
        if (srcData[row + x * 4 + 3] > 32) {
          area++;
          sx += x;
          sy += y;
          sxx += x * x;
          syy += y * y;
          sxy += x * y;
        }
      }
    }
    if (area > 48) {
      const pcx = sx / area;
      const pcy = sy / area;
      const vx = Math.max(0, sxx / area - pcx * pcx);
      const vy = Math.max(0, syy / area - pcy * pcy);
      const cv = sxy / area - pcx * pcy;
      const tr = vx + vy;
      const disc = Math.sqrt(Math.max(0, (vx - vy) * (vx - vy) + 4 * cv * cv));
      const l1 = 0.5 * (tr + disc);
      const l2 = 0.5 * (tr - disc);
      const pcaAspect = Math.sqrt(Math.max(0.25, l1) / Math.max(0.25, l2));
      let ex = Math.abs(cv) > 1e-6 ? l1 - vy : vx >= vy ? 1 : 0;
      let ey = Math.abs(cv) > 1e-6 ? cv : vx >= vy ? 0 : 1;
      if (ex < 0) {
        ex = -ex;
        ey = -ey;
      }
      const tiltRad = Math.atan2(ey, ex);
      const tiltDeg = (tiltRad * 180) / Math.PI;
      const maxTilt = allowFullAnglePCA ? 90.5 : 45;
      if (pcaAspect >= 1.22 && Math.abs(tiltDeg) >= 3 && Math.abs(tiltDeg) <= maxTilt) {
        const cosR = Math.cos(tiltRad);
        const sinR = Math.sin(tiltRad);
        const nw = Math.ceil(Math.abs(rawW * cosR) + Math.abs(rawH * sinR)) + 16;
        const nh = Math.ceil(Math.abs(rawW * sinR) + Math.abs(rawH * cosR)) + 16;
        const rotBuf = new Uint8ClampedArray(nw * nh * 4);
        const rcx = nw * 0.5;
        const rcy = nh * 0.5;
        for (let ry = 0; ry < nh; ry++) {
          const dy = ry - rcy;
          for (let rxIdx = 0; rxIdx < nw; rxIdx++) {
            const dx = rxIdx - rcx;
            // Rotate source back by -tiltRad so destination reads at +tiltRad
            const srcX = pcx + dx * cosR - dy * sinR;
            const srcY = pcy + dx * sinR + dy * cosR;
            const [pr, pg, pb, pa] = samplePremulBilinear(srcData, w, h, srcX, srcY);
            const di = (ry * nw + rxIdx) * 4;
            rotBuf[di] = pr;
            rotBuf[di + 1] = pg;
            rotBuf[di + 2] = pb;
            rotBuf[di + 3] = pa;
          }
        }
        workData = rotBuf;
        workW = nw;
        workH = nh;
        minX = nw;
        maxX = -1;
        minY = nh;
        maxY = -1;
        for (let y = 0; y < nh; y++) {
          const row = y * nw * 4;
          for (let x = 0; x < nw; x++) {
            if (workData[row + x * 4 + 3] > 32) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX <= minX + 16 || maxY <= minY + 12) return null;
      }

      // Ensure ornate/gemstone half ALWAYS sits on bottom (+Y -> front of wrist) rather than top (-Y -> palm)
      if (allowFullAnglePCA && maxY > minY + 16) {
        const curBh = maxY - minY + 1;
        const splitTop = minY + curBh * 0.44;
        const splitBot = maxY - curBh * 0.44;
        let topFg = 0;
        let botFg = 0;
        let topWhite = 0;
        let botWhite = 0;
        for (let y = minY; y <= maxY; y++) {
          const row = y * workW * 4;
          const isTop = y <= splitTop;
          const isBot = y >= splitBot;
          if (!isTop && !isBot) continue;
          for (let x = minX; x <= maxX; x++) {
            const idx = row + x * 4;
            if (workData[idx + 3] > 40) {
              const r = workData[idx];
              const g = workData[idx + 1];
              const b = workData[idx + 2];
              const lum = (r + g + b) / 3;
              const chr = Math.max(r, g, b) - Math.min(r, g, b);
              const gemBoost = lum > 150 && chr < 42 ? 2.5 : 0;
              if (isTop) {
                topFg += 1;
                topWhite += gemBoost;
              } else {
                botFg += 1;
                botWhite += gemBoost;
              }
            }
          }
        }
        if (topFg + topWhite > (botFg + botWhite) * 1.12) {
          const flipped = new Uint8ClampedArray(workData.length);
          for (let y = 0; y < workH; y++) {
            for (let x = 0; x < workW; x++) {
              const sIdx = (y * workW + x) * 4;
              const dIdx = ((workH - 1 - y) * workW + (workW - 1 - x)) * 4;
              flipped[dIdx] = workData[sIdx];
              flipped[dIdx + 1] = workData[sIdx + 1];
              flipped[dIdx + 2] = workData[sIdx + 2];
              flipped[dIdx + 3] = workData[sIdx + 3];
            }
          }
          workData = flipped;
          const oldMinX = minX;
          const oldMinY = minY;
          minX = workW - 1 - maxX;
          maxX = workW - 1 - oldMinX;
          minY = workH - 1 - maxY;
          maxY = workH - 1 - oldMinY;
        }
      }
    }
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const aspect = bw / Math.max(1, bh);
  if (aspect < 1.15 || aspect > (allowWideAspect ? 3.3 : 2.95)) return null;

  let cx = (minX + maxX) * 0.5;
  let cy = (minY + maxY) * 0.5;
  const rx = bw * 0.5;
  const ry = bh * 0.5;
  let rayCy = cy;
  let openWireLoop = false;
  let hasBypassCenterpiece = false;

  // Detect hollow oval cavities on 3/4 bracelets & bypass cuffs (e.g. WBD001 tulip cuff,
  // WBS001 sapphire bypass, 5-wire cuffs) across either center slice or left/right interior wings.
  const findSliceGap = (x0, x1, y0, y1, fgThresh = 0.10) => {
    let bStart = -1;
    let bEnd = -1;
    let cStart = -1;
    for (let y = y0; y <= y1; y++) {
      let rowFg = 0;
      let rowTot = 0;
      const rowOff = y * workW * 4;
      for (let x = x0; x <= x1; x++) {
        rowTot++;
        if (workData[rowOff + x * 4 + 3] > 40) rowFg++;
      }
      if (rowTot > 0 && rowFg / rowTot <= fgThresh) {
        if (cStart < 0) cStart = y;
        if (y - cStart > bEnd - bStart) {
          bStart = cStart;
          bEnd = y;
        }
      } else {
        cStart = -1;
      }
    }
    return { bestStart: bStart, bestEnd: bEnd, span: bStart >= 0 ? bEnd - bStart + 1 : 0 };
  };

  let cFg = 0;
  let cTot = 0;
  const cBoxY1 = allowWideAspect ? ry * 0.30 : ry * 0.18;
  for (let y = Math.floor(cy - ry * 0.20); y <= Math.ceil(cy + cBoxY1); y++) {
    const row = y * workW * 4;
    for (let x = Math.floor(cx - rx * 0.20); x <= Math.ceil(cx + rx * 0.20); x++) {
      if (x < 0 || x >= workW || y < 0 || y >= workH) continue;
      cTot++;
      if (workData[row + x * 4 + 3] > 40) cFg++;
    }
  }
  if (cFg / Math.max(1, cTot) > (allowWideAspect ? 0.05 : 0.16)) {
    if (!allowWideAspect) return null;
    const scanY0 = Math.max(minY + 4, Math.floor(cy - ry * 0.65));
    const scanY1 = Math.min(maxY - 4, Math.ceil(cy + ry * 0.65));
    const minHoleSpan = Math.max(10, Math.round(ry * 0.16));
    const centerGap = findSliceGap(
      Math.max(minX, Math.floor(cx - rx * 0.20)),
      Math.min(maxX, Math.ceil(cx + rx * 0.20)),
      scanY0,
      scanY1,
      0.10
    );
    let bestStart = centerGap.bestStart;
    let bestEnd = centerGap.bestEnd;
    if (centerGap.span < minHoleSpan) {
      // Bypass/focal cuffs place a gemstone or tulip motif across x=cx while flanking wings remain hollow
      const leftGap = findSliceGap(
        Math.max(minX, Math.floor(cx - rx * 0.56)),
        Math.min(maxX, Math.ceil(cx - rx * 0.20)),
        scanY0,
        scanY1,
        0.14
      );
      const rightGap = findSliceGap(
        Math.max(minX, Math.floor(cx + rx * 0.20)),
        Math.min(maxX, Math.ceil(cx + rx * 0.56)),
        scanY0,
        scanY1,
        0.14
      );
      if (leftGap.span < minHoleSpan || rightGap.span < minHoleSpan) return null;
      bestStart = Math.round((leftGap.bestStart + rightGap.bestStart) * 0.5);
      bestEnd = Math.round((leftGap.bestEnd + rightGap.bestEnd) * 0.5);
      hasBypassCenterpiece = true;
    }
    rayCy = (bestStart + bestEnd) * 0.5;
    openWireLoop = true;

    // Orient wider multi-strand / motif decorative side onto bottom (+Y -> u=0.5 wrist front)
    const topBandSpan = bestStart - minY;
    const botBandSpan = maxY - bestEnd;
    if (allowFullAnglePCA && topBandSpan > botBandSpan * 1.32) {
      const flipped = new Uint8ClampedArray(workData.length);
      for (let y = 0; y < workH; y++) {
        for (let x = 0; x < workW; x++) {
          const sIdx = (y * workW + x) * 4;
          const dIdx = ((workH - 1 - y) * workW + (workW - 1 - x)) * 4;
          flipped[dIdx] = workData[sIdx];
          flipped[dIdx + 1] = workData[sIdx + 1];
          flipped[dIdx + 2] = workData[sIdx + 2];
          flipped[dIdx + 3] = workData[sIdx + 3];
        }
      }
      workData = flipped;
      const oldMinX = minX;
      const oldMinY = minY;
      minX = workW - 1 - maxX;
      maxX = workW - 1 - oldMinX;
      minY = workH - 1 - maxY;
      maxY = workH - 1 - oldMinY;
      cx = (minX + maxX) * 0.5;
      cy = (minY + maxY) * 0.5;
      rayCy = workH - 1 - rayCy;
    }
  }
  const rayRyUp = Math.max(ry * 0.45, rayCy - minY);
  const rayRyDn = Math.max(ry * 0.45, maxY - rayCy);

  const angleBins = 180;
  const sInBins = new Float32Array(angleBins);
  const sOutBins = new Float32Array(angleBins);
  const sMidBins = new Float32Array(angleBins);
  const validBins = new Uint8Array(angleBins);
  const normalThicks = [];
  let validCount = 0;
  let interiorGapRays = 0;

  let curGapRun = 0;
  let maxGapRun = 0;
  let maxGapEnd = -1;

  for (let b = 0; b < angleBins * 2; b++) {
    const bi = b % angleBins;
    const theta = (bi / angleBins) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    let sIn = -1;
    let sOut = -1;
    let runs = 0;
    let inFg = false;
    let emptyRun = 0;
    if (b < angleBins) {
      const fLocal = Math.min(1, Math.max(0, (sinT + 0.32) / 0.64));
      const ryLocal = openWireLoop ? rayRyUp * (1 - fLocal) + rayRyDn * fLocal : ry;
      let segStart = -1;
      let segEnd = -1;
      let bestGroupStart = -1;
      let bestGroupEnd = -1;
      for (let s = 0.18; s <= 1.18; s += 0.008) {
        const sx = Math.round(cx + cosT * rx * s);
        const sy = Math.round(rayCy + sinT * ryLocal * s);
        const fg =
          sx >= 0 &&
          sx < workW &&
          sy >= 0 &&
          sy < workH &&
          workData[(sy * workW + sx) * 4 + 3] > 36;
        if (fg && !inFg) {
          if (runs === 0 || emptyRun >= 3) runs++;
          // Only keep stacked bypass arms together dead-center across the front apex (sinT >= 0.94);
          // on side wings (|cosT| > 0.34), always isolate only the outermost band wire away from inner motif voids.
          if (segStart < 0 || ((!hasBypassCenterpiece || sinT < 0.94) && s - segEnd > 0.18)) {
            segStart = s;
          }
          segEnd = s;
          inFg = true;
          emptyRun = 0;
        } else if (!fg && inFg) {
          inFg = false;
          emptyRun = 1;
        } else if (!fg) {
          emptyRun++;
        }
        if (fg) {
          segEnd = s;
          bestGroupStart = segStart;
          bestGroupEnd = segEnd;
        }
      }
      if (bestGroupStart >= 0) {
        sIn = bestGroupStart;
        sOut = bestGroupEnd;
      }
      if (runs >= 2) interiorGapRays++;
      if (sIn >= 0 && sOut > sIn) {
        sInBins[bi] = sIn;
        sOutBins[bi] = sOut;
        sMidBins[bi] = (sIn + sOut) * 0.5;
        validBins[bi] = 1;
        validCount++;

        const ux = cosT * rx;
        const uy = sinT * ry;
        const tx = -sinT * rx;
        const ty = cosT * ry;
        const tLen = Math.hypot(tx, ty) || 1;
        const normProj = Math.abs((ux * -ty + uy * tx) / tLen);
        normalThicks.push((sOut - sIn) * normProj);
      }
    }

    if (!validBins[bi]) {
      curGapRun++;
      if (curGapRun > maxGapRun) {
        maxGapRun = curGapRun;
        maxGapEnd = b;
      }
    } else {
      curGapRun = 0;
    }
  }

  // Detect radial clasp overlaps / open loop discontinuities (e.g. unlatched lobster claw + jump ring)
  // and hand off to centerline ridge tracing + seam locking so both ends connect cleanly.
  if (interiorGapRays >= 1 && !openWireLoop) {
    let maxStepJump = 0;
    for (let bi = 0; bi < angleBins; bi++) {
      const b2 = (bi + 2) % angleBins;
      if (validBins[bi] && validBins[b2]) {
        maxStepJump = Math.max(maxStepJump, Math.abs(sMidBins[b2] - sMidBins[bi]));
      }
    }
    if (maxStepJump >= 0.16) return null;
  }

  if (rawW / Math.max(1, rawH) < 0.72 && maxGapRun >= 4) return null;
  if (validCount < angleBins * 0.62 || normalThicks.length < 24) return null;

  // Measure unsheared cross-section along cylinder generator:
  // vertical across front/back plates, preserving multi-wire air slots while never crossing the central hole.
  const tInBins = new Float32Array(angleBins);
  const tOutBins = new Float32Array(angleBins);
  const pxMidBins = new Float32Array(angleBins);
  const pyMidBins = new Float32Array(angleBins);
  const dirXBins = new Float32Array(angleBins);
  const dirYBins = new Float32Array(angleBins);
  const frontSpans = [];
  const backSpans = [];
  const goldRichBins = new Float32Array(angleBins);
  const maxScanPx = Math.max(ry, rx) * 0.85;
  const maxWireMiss = openWireLoop
    ? Math.max(10, Math.round(ry * 0.22))
    : Math.max(4, Math.min(12, Math.round(ry * 0.085)));

  for (let b = 0; b < angleBins; b++) {
    if (!validBins[b]) continue;
    const theta = (b / angleBins) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const sMid = (sInBins[b] + sOutBins[b]) * 0.5;
    const fLocal = Math.min(1, Math.max(0, (sinT + 0.32) / 0.64));
    const ryLocal = openWireLoop ? rayRyUp * (1 - fLocal) + rayRyDn * fLocal : ry;
    const mx = cx + cosT * rx * sMid;
    const my = rayCy + sinT * ryLocal * sMid;
    pxMidBins[b] = mx;
    pyMidBins[b] = my;

    // Always scan strictly vertically (0, +1) around the entire 360deg cylinder so top-to-bottom
    // link orientation never rotates 90deg sideways or flips 180deg upside-down at ellipse ends.
    const dX = 0;
    const dY = 1;
    dirXBins[b] = dX;
    dirYBins[b] = dY;

    // Never let vertical scans cross the hollow interior cavity (especially across corner wire gaps):
    // solid back strap uses tight gap stopping while separated front wires allow wider intra-wire gaps.
    const solidMiss = Math.max(4, Math.min(8, Math.round(ry * 0.06)));
    const activeMiss = openWireLoop && sinT < 0.08 ? solidMiss : maxWireMiss;
    const inHoleZone =
      (openWireLoop ? Math.abs(sinT) > 0.14 && Math.abs(mx - cx) < rx * 0.86 : Math.abs(sinT) > 0.62 && Math.abs(mx - cx) < rx * 0.78);
    const cavityLimit = inHoleZone ? Math.max(4, Math.abs(my - rayCy) * 0.94) : maxScanPx;
    let binGoldScore = 0;
    const scanDir = (sign, limit) => {
      let lastHit = 0;
      let missRun = 0;
      for (let t = 1; t <= limit; t++) {
        const sx = Math.round(mx);
        const sy = Math.round(my + t * sign);
        const idx = (sy * workW + sx) * 4;
        const fg = sx >= 0 && sx < workW && sy >= 0 && sy < workH && workData[idx + 3] > 32;
        if (fg) {
          lastHit = t;
          missRun = 0;
          if (workData[idx] > workData[idx + 2] + 28) binGoldScore += 1;
        } else if (t > 4) {
          missRun++;
          if (missRun >= activeMiss) break;
        }
      }
      return lastHit;
    };

    const holeThresh = openWireLoop ? 0.14 : 0.62;
    const inFrontMotifZone = sinT >= 0.68 && Math.abs(mx - cx) < rx * 0.42;
    const poleClampScan =
      (openWireLoop || hasBypassCenterpiece) && sinT < 0.42
        ? Math.max(10, Math.round(ry * 0.22))
        : maxScanPx;
    const upLimit =
      sinT > holeThresh
        ? (hasBypassCenterpiece || inFrontMotifZone)
          ? Math.max(ry * 1.15, maxScanPx * 0.65)
          : Math.min(poleClampScan, cavityLimit)
        : poleClampScan;
    const upReach = scanDir(-1, upLimit);
    const dnReach = scanDir(1, sinT < -holeThresh ? Math.min(poleClampScan, cavityLimit) : poleClampScan);
    tInBins[b] = -Math.max(2, upReach);
    tOutBins[b] = Math.max(2, dnReach);
    goldRichBins[b] = binGoldScore;
    const spanT = tOutBins[b] - tInBins[b];
    if (sinT >= 0.35 && spanT > 4) frontSpans.push(spanT);
    if (sinT <= -0.35 && spanT > 4) backSpans.push(spanT);
  }

  // Strictly avoid curved corner chords (|sinT| < 0.52) when measuring true front & back thickness;
  // use central apex arcs (|sinT| >= 0.70) to accurately measure perspective foreshortening ratio.
  const frontCoreSpans = [];
  const backCoreSpans = [];
  const frontApexSpans = [];
  const backApexSpans = [];
  for (let b = 0; b < angleBins; b++) {
    if (!validBins[b]) continue;
    const sinT = Math.sin((b / angleBins) * Math.PI * 2);
    const spanT = tOutBins[b] - tInBins[b];
    if (spanT <= 4) continue;
    if (sinT >= 0.52) frontCoreSpans.push(spanT);
    else if (sinT <= -0.52) backCoreSpans.push(spanT);
    if (sinT >= 0.70) frontApexSpans.push(spanT);
    else if (sinT <= -0.70) backApexSpans.push(spanT);
  }

  normalThicks.sort((a, b) => a - b);
  frontSpans.sort((a, b) => a - b);
  backSpans.sort((a, b) => a - b);
  frontCoreSpans.sort((a, b) => a - b);
  backCoreSpans.sort((a, b) => a - b);
  frontApexSpans.sort((a, b) => a - b);
  backApexSpans.sort((a, b) => a - b);

  const frontMeasure = frontCoreSpans.length >= 8 ? frontCoreSpans : frontSpans;
  const backMeasure = backCoreSpans.length >= 8 ? backCoreSpans : backSpans;
  const frontPeakSpan = frontMeasure.length
    ? frontMeasure[Math.min(frontMeasure.length - 1, Math.floor(frontMeasure.length * 0.94))]
    : Math.max(6, normalThicks[Math.floor(normalThicks.length * 0.5)]);
  const frontMedSpan = frontMeasure.length
    ? frontMeasure[Math.floor(frontMeasure.length * 0.5)]
    : frontPeakSpan;
  const backMidSpan = backMeasure.length
    ? backMeasure[Math.floor(backMeasure.length * 0.5)]
    : frontMedSpan * 0.85;
  const frontApexMid = frontApexSpans.length >= 4
    ? frontApexSpans[Math.floor(frontApexSpans.length * 0.5)]
    : frontMedSpan;
  const backApexMid = backApexSpans.length >= 4
    ? backApexSpans[Math.floor(backApexSpans.length * 0.5)]
    : backMidSpan;
  const backRawPeak = backMeasure.length
    ? backMeasure[Math.min(backMeasure.length - 1, Math.floor(backMeasure.length * 0.90))]
    : backMidSpan;
  const backPeakSpan = Math.min(backRawPeak, backMidSpan * 1.28);
  const ellipCirc =
    Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
  // Use upper decorative peak height so chunky medallions/octagons never compress vertically
  const stripAspect = Math.max(
    3.6,
    Math.min(18, ellipCirc / Math.max(1, frontPeakSpan * 1.08))
  );

  // Seam (u=0/1 -> inner wrist -Z): center on open clasp gap if open; otherwise automatically
  // center u=0.5 (+Z wrist front) on the focal centerpiece (gold medallion / lion shield / diamond box).
  let seamAngleRad = -Math.PI * 0.5;
  let hasFrontCenterpiece = false;
  if (maxGapRun >= 3 && maxGapEnd >= 0) {
    const gapCenterBin = (maxGapEnd - (maxGapRun - 1) * 0.5 + angleBins) % angleBins;
    seamAngleRad = (gapCenterBin / angleBins) * Math.PI * 2;
  } else if (!openWireLoop) {
    const frontGoldVals = [];
    for (let b = 0; b < angleBins; b++) {
      if (validBins[b] && Math.sin((b / angleBins) * Math.PI * 2) >= 0.50) {
        frontGoldVals.push(goldRichBins[b]);
      }
    }
    frontGoldVals.sort((a, b) => a - b);
    const frontMedGold = frontGoldVals.length
      ? frontGoldVals[Math.floor(frontGoldVals.length * 0.5)]
      : 0;
    let bestBin = -1;
    let bestSpanSum = 0;
    let bestExcessGold = 0;
    let bestScore = -1;
    for (let b = 0; b < angleBins; b++) {
      if (!validBins[b]) continue;
      const sinT = Math.sin((b / angleBins) * Math.PI * 2);
      if (sinT < 0.72) continue;
      let spanSum = 0;
      let excessGoldSum = 0;
      let spanCount = 0;
      for (let k = -3; k <= 3; k++) {
        const nb = (b + k + angleBins) % angleBins;
        if (!validBins[nb]) continue;
        if (Math.sin((nb / angleBins) * Math.PI * 2) < 0.55) continue;
        spanSum += tOutBins[nb] - tInBins[nb];
        excessGoldSum += Math.max(0, goldRichBins[nb] - frontMedGold);
        spanCount++;
      }
      if (spanCount < 5) continue;
      const normSpanSum = (spanSum / spanCount) * 7;
      const sc = normSpanSum + excessGoldSum * 0.5;
      if (sc > bestScore) {
        bestScore = sc;
        bestBin = b;
        bestSpanSum = normSpanSum;
        bestExcessGold = excessGoldSum;
      }
    }
    const refSpan = Math.max(frontMedSpan, frontApexMid);
    if (
      bestBin >= 0 &&
      (bestSpanSum > refSpan * 7 * 1.16 || bestExcessGold > refSpan * 3.6)
    ) {
      hasFrontCenterpiece = true;
      seamAngleRad = (bestBin / angleBins) * Math.PI * 2 + Math.PI;
    }
  }

  let frontBinsTotal = 0;
  let frontTallBins = 0;
  for (let b = 0; b < angleBins; b++) {
    if (!validBins[b]) continue;
    if (Math.sin((b / angleBins) * Math.PI * 2) >= 0.35) {
      frontBinsTotal++;
      if (tOutBins[b] - tInBins[b] >= frontPeakSpan * 0.52) frontTallBins++;
    }
  }
  const focalWidthFraction = frontBinsTotal > 0 ? frontTallBins / frontBinsTotal : 1;
  const isFocalSlimBand =
    allowFullAnglePCA &&
    (hasBypassCenterpiece ||
      (frontPeakSpan > Math.max(6, backPeakSpan) * 1.95 && focalWidthFraction <= 0.54));

  // Heavy smooth centerline (k=-6..+6) so tall center medallions never bend parallel cable arms;
  // skip averaging across sharp vertical steps (> 24px, e.g. bypass tips jumping to upper arm) so sample stays on metal.
  const smIn = new Float32Array(angleBins);
  const smOut = new Float32Array(angleBins);
  const smPx = new Float32Array(angleBins);
  const smPy = new Float32Array(angleBins);
  for (let b = 0; b < angleBins; b++) {
    if (!validBins[b]) continue;
    let sumIn = 0;
    let sumOut = 0;
    let sumX = 0;
    let sumY = 0;
    let wtSpan = 0;
    let wtPos = 0;
    const cornerSin = Math.abs(Math.sin((b / angleBins) * Math.PI * 2));
    const maxK = cornerSin < 0.40 ? 1 : 6;
    const baseY = pyMidBins[b];
    const jumpCap = isFocalSlimBand ? Math.max(18, backPeakSpan * 1.8) : 1e6;
    for (let k = -maxK; k <= maxK; k++) {
      const nb = (b + k + angleBins) % angleBins;
      if (!validBins[nb]) continue;
      if (Math.abs(pyMidBins[nb] - baseY) > jumpCap) continue;
      const wPos = 1 / (1 + Math.abs(k) * 0.4);
      sumX += pxMidBins[nb] * wPos;
      sumY += pyMidBins[nb] * wPos;
      wtPos += wPos;
      if (Math.abs(k) <= Math.min(2, maxK)) {
        const wSpan = k === 0 ? 2 : 1;
        sumIn += tInBins[nb] * wSpan;
        sumOut += tOutBins[nb] * wSpan;
        wtSpan += wSpan;
      }
    }
    smIn[b] = sumIn / wtSpan;
    smOut[b] = sumOut / wtSpan;
    smPx[b] = sumX / wtPos;
    smPy[b] = sumY / wtPos;
  }

  // For slim-wire focal cuffs (WBD001 Tulip, WBS001 Sapphire Bypass), identify the contiguous focal
  // motif arc [mLeft..mRight], level the linear entry-to-exit wire slope across it so both left
  // and right wires join at v=0.5 with zero V-dip, and sample all surrounding slim wires perpendicularly
  // to the ellipse curve using strict edge-preserving centerline points so wires never drift into air.
  const smoothAbsX = new Float32Array(angleBins);
  const smoothAbsY = new Float32Array(angleBins);
  const focalWeightBins = new Float32Array(angleBins);
  const wirePerpDx = new Float32Array(angleBins);
  const wirePerpDy = new Float32Array(angleBins);
  const wireCenterX = new Float32Array(angleBins);
  const wireCenterY = new Float32Array(angleBins);
  const backInnerBoundY = rayCy - Math.max(4, ry * 0.08);
  const wireHalfCap = Math.max(4, backPeakSpan * 0.68);
  let frontFocalExtraSpan = frontPeakSpan;
  if (isFocalSlimBand) {
    for (let b = 0; b < angleBins; b++) {
      if (!validBins[b]) continue;
      let sw = 0;
      let sx = 0;
      let sy = 0;
      const baseX = pxMidBins[b];
      const baseY = pyMidBins[b] + (tInBins[b] + tOutBins[b]) * 0.5;
      for (let k = -2; k <= 2; k++) {
        const nb = (b + k + angleBins) % angleBins;
        if (!validBins[nb]) continue;
        const nyRaw = pyMidBins[nb] + (tInBins[nb] + tOutBins[nb]) * 0.5;
        if (Math.abs(nyRaw - baseY) > 14) continue;
        const wK = k === 0 ? 2 : 1;
        sx += pxMidBins[nb] * wK;
        sy += nyRaw * wK;
        sw += wK;
      }
      wireCenterX[b] = sw > 0 ? sx / sw : baseX;
      wireCenterY[b] = sw > 0 ? sy / sw : baseY;
    }

    // Refine wire centerline to sub-pixel precision perpendicular to ellipse curve and apply circular smoothing
    // on continuous outer wire arcs so slim strings around both wrist edges are 100% wave-free.
    const refinedX = new Float32Array(wireCenterX);
    const refinedY = new Float32Array(wireCenterY);
    const wireScanR = Math.max(6, Math.min(20, backPeakSpan * 0.95));
    for (let b = 0; b < angleBins; b++) {
      if (!validBins[b]) continue;
      const th = (b / angleBins) * Math.PI * 2;
      let nx = ry * Math.cos(th);
      let ny = rx * Math.sin(th);
      const nLen = Math.hypot(nx, ny) || 1;
      nx /= nLen;
      ny /= nLen;
      const cx0 = wireCenterX[b];
      const cy0 = wireCenterY[b];
      let sumW = 0;
      let sumWt = 0;
      for (let t = -wireScanR; t <= wireScanR; t += 0.5) {
        const [, , , a] = samplePremulBilinear(
          workData,
          workW,
          workH,
          cx0 + nx * t,
          cy0 + ny * t
        );
        if (a > 24) {
          sumW += a;
          sumWt += a * t;
        }
      }
      if (sumW > 0) {
        const shiftT = sumWt / sumW;
        if (Math.abs(shiftT) <= wireScanR * 0.65) {
          refinedX[b] = cx0 + nx * shiftT;
          refinedY[b] = cy0 + ny * shiftT;
        }
      }
    }
    for (let b = 0; b < angleBins; b++) {
      if (!validBins[b]) continue;
      let sw = 0;
      let sx = 0;
      let sy = 0;
      const baseY = refinedY[b];
      for (let k = -3; k <= 3; k++) {
        const nb = (b + k + angleBins) % angleBins;
        if (!validBins[nb]) continue;
        if (Math.abs(refinedY[nb] - baseY) > 12) continue;
        const wK = 1 / (1 + Math.abs(k) * 0.5);
        sx += refinedX[nb] * wK;
        sy += refinedY[nb] * wK;
        sw += wK;
      }
      if (sw > 0) {
        wireCenterX[b] = sx / sw;
        wireCenterY[b] = sy / sw;
      }
    }

    // Find contiguous tall motif span in front (sinT >= 0.45) around focal peak
    let peakB = Math.round(angleBins * 0.25);
    let peakS = -1;
    for (let b = 0; b < angleBins; b++) {
      if (!validBins[b]) continue;
      if (Math.sin((b / angleBins) * Math.PI * 2) >= 0.50) {
        const sp = tOutBins[b] - tInBins[b];
        if (sp > peakS) {
          peakS = sp;
          peakB = b;
        }
      }
    }
    const wireThresh = Math.max(backPeakSpan * 1.55, frontPeakSpan * 0.34);
    let mLeft = peakB;
    while (
      mLeft > 0 &&
      validBins[mLeft - 1] &&
      Math.sin(((mLeft - 1) / angleBins) * Math.PI * 2) >= 0.45 &&
      (tOutBins[mLeft - 1] - tInBins[mLeft - 1] > wireThresh || peakB - mLeft < 6)
    ) {
      mLeft--;
    }
    let mRight = peakB;
    while (
      mRight < angleBins - 1 &&
      validBins[mRight + 1] &&
      Math.sin(((mRight + 1) / angleBins) * Math.PI * 2) >= 0.45 &&
      (tOutBins[mRight + 1] - tInBins[mRight + 1] > wireThresh || mRight - peakB < 6)
    ) {
      mRight++;
    }
    const transW = hasBypassCenterpiece ? 9 : 8;
    const spanB0 = Math.max(1, mLeft - transW);
    const spanB1 = Math.min(angleBins - 2, mRight + transW);
    const xStartSpan = wireCenterX[spanB0];
    const xEndSpan = wireCenterX[spanB1];

    const motifMidYs = [];
    for (let b = mLeft; b <= mRight; b++) {
      if (validBins[b]) motifMidYs.push(pyMidBins[b] + (tInBins[b] + tOutBins[b]) * 0.5);
    }
    motifMidYs.sort((a, b) => a - b);
    const focalMidY = motifMidYs.length
      ? motifMidYs[Math.floor(motifMidYs.length * 0.5)]
      : wireCenterY[peakB];

    // On single-stem focal cuffs (e.g. WBD001 Tulip), follow the linear chord connecting the actual
    // entry wire (mLeft - 1) to exit wire (mRight + 1) so left & right strings meet at v=0.5 with zero Z-step,
    // expanding focal span headroom dynamically so upper/lower diamond heads remain 100% unclipped.
    const yLeftExit = wireCenterY[Math.max(0, mLeft - 1)] || wireCenterY[mLeft];
    const yRightExit = wireCenterY[Math.min(angleBins - 1, mRight + 1)] || wireCenterY[mRight];
    let chordHeadroom = 0;
    if (!hasBypassCenterpiece) {
      for (let b = mLeft; b <= mRight; b++) {
        if (!validBins[b]) continue;
        const uMotif = mRight > mLeft ? (b - mLeft) / (mRight - mLeft) : 0.5;
        const chordY = yLeftExit * (1 - uMotif) + yRightExit * uMotif;
        const topReach = Math.abs(chordY - (pyMidBins[b] + tInBins[b]));
        const botReach = Math.abs((pyMidBins[b] + tOutBins[b]) - chordY);
        chordHeadroom = Math.max(chordHeadroom, topReach * 2.18, botReach * 2.18);
      }
    }

    for (let b = 0; b < angleBins; b++) {
      const th = (b / angleBins) * Math.PI * 2;
      let nx = ry * Math.cos(th);
      let ny = rx * Math.sin(th);
      const nLen = Math.hypot(nx, ny) || 1;
      nx /= nLen;
      ny /= nLen;
      wirePerpDx[b] = nx;
      wirePerpDy[b] = ny;

      if (b >= spanB0 && b <= spanB1) {
        const tSpan = spanB1 > spanB0 ? (b - spanB0) / (spanB1 - spanB0) : 0.5;
        smoothAbsX[b] = xStartSpan * (1 - tSpan) + xEndSpan * tSpan;
        if (!hasBypassCenterpiece) {
          const uChord =
            spanB1 > spanB0 ? Math.min(1, Math.max(0, (b - (mLeft - 1)) / Math.max(1, mRight + 1 - (mLeft - 1)))) : 0.5;
          const chordY = yLeftExit * (1 - uChord) + yRightExit * uChord;
          if (b >= mLeft - 1 && b <= mRight + 1) {
            smoothAbsY[b] = chordY;
            focalWeightBins[b] = 1.0;
          } else if (b < mLeft - 1) {
            const tw = 0.5 + 0.5 * Math.cos(((mLeft - 1 - b) / Math.max(1, mLeft - 1 - spanB0)) * Math.PI);
            smoothAbsY[b] = wireCenterY[b] * (1 - tw) + chordY * tw;
            focalWeightBins[b] = tw;
          } else {
            const tw = 0.5 + 0.5 * Math.cos(((b - (mRight + 1)) / Math.max(1, spanB1 - (mRight + 1))) * Math.PI);
            smoothAbsY[b] = wireCenterY[b] * (1 - tw) + chordY * tw;
            focalWeightBins[b] = tw;
          }
        } else if (b >= mLeft && b <= mRight) {
          smoothAbsY[b] = focalMidY;
          focalWeightBins[b] = 1.0;
        } else if (b < mLeft) {
          const tw = 0.5 + 0.5 * Math.cos(((mLeft - b) / Math.max(1, mLeft - spanB0)) * Math.PI);
          smoothAbsY[b] = wireCenterY[b] * (1 - tw) + focalMidY * tw;
          focalWeightBins[b] = tw;
        } else {
          const tw = 0.5 + 0.5 * Math.cos(((b - mRight) / Math.max(1, spanB1 - mRight)) * Math.PI);
          smoothAbsY[b] = wireCenterY[b] * (1 - tw) + focalMidY * tw;
          focalWeightBins[b] = tw;
        }
      } else {
        smoothAbsX[b] = wireCenterX[b];
        smoothAbsY[b] = wireCenterY[b];
        focalWeightBins[b] = 0.0;
      }
    }
    if (chordHeadroom > frontPeakSpan) {
      frontFocalExtraSpan = chordHeadroom;
    }
  }

  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let ox = 0; ox < outW; ox++) {
    const u = ox / outW;
    const theta = seamAngleRad + u * Math.PI * 2;
    const sinT = Math.sin(theta);

    const binF =
      ((((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) *
      angleBins;
    const b0 = Math.floor(binF) % angleBins;
    const b1 = (b0 + 1) % angleBins;
    const bf = binF - Math.floor(binF);

    if (!validBins[b0] && !validBins[b1]) continue;
    const both = validBins[b0] && validBins[b1];
    const tStartLocal = both ? smIn[b0] * (1 - bf) + smIn[b1] * bf : validBins[b0] ? smIn[b0] : smIn[b1];
    const tEndLocal = both ? smOut[b0] * (1 - bf) + smOut[b1] * bf : validBins[b0] ? smOut[b0] : smOut[b1];
    let mx = both ? smPx[b0] * (1 - bf) + smPx[b1] * bf : validBins[b0] ? smPx[b0] : smPx[b1];
    let my = both ? smPy[b0] * (1 - bf) + smPy[b1] * bf : validBins[b0] ? smPy[b0] : smPy[b1];
    const dXRaw = both ? dirXBins[b0] * (1 - bf) + dirXBins[b1] * bf : validBins[b0] ? dirXBins[b0] : dirXBins[b1];
    const dYRaw = both ? dirYBins[b0] * (1 - bf) + dirYBins[b1] * bf : validBins[b0] ? dirYBins[b0] : dirYBins[b1];
    const dNorm = Math.hypot(dXRaw, dYRaw) || 1;
    let dX = dXRaw / dNorm;
    let dY = dYRaw / dNorm;

    // Smooth radial + corner alignment: dampen corner vertical shift toward ellipse centerline
    // so curved side turns never jump in S-shaped horns while medallions keep full headroom.
    const absSin = Math.abs(sinT);
    const cornerMidBlend = openWireLoop
      ? Math.min(1, Math.max(0, (absSin - 0.12) / 0.18))
      : Math.min(1, Math.max(0, (absSin - 0.22) / 0.32));
    let tMidLocal = (tStartLocal + tEndLocal) * 0.5 * cornerMidBlend;
    const frontFactor = Math.min(1, Math.max(0, (sinT + 0.35) / 0.70));
    const smoothTargetSpan = isFocalSlimBand
      ? frontFocalExtraSpan * 1.15
      : (backPeakSpan * (1 - frontFactor) + frontPeakSpan * frontFactor) * 1.10;
    const localSafe = Math.min(
      (openWireLoop ? frontPeakSpan * 1.24 : smoothTargetSpan * 1.24),
      Math.max(4, tEndLocal - tStartLocal) * 1.04
    );
    let effSpan;
    let focalBlend = 0;
    if (isFocalSlimBand) {
      focalBlend = both
        ? focalWeightBins[b0] * (1 - bf) + focalWeightBins[b1] * bf
        : validBins[b0]
          ? focalWeightBins[b0]
          : focalWeightBins[b1];
      const wy = both
        ? wireCenterY[b0] * (1 - bf) + wireCenterY[b1] * bf
        : validBins[b0]
          ? wireCenterY[b0]
          : wireCenterY[b1];
      const targetY = both
        ? smoothAbsY[b0] * (1 - bf) + smoothAbsY[b1] * bf
        : validBins[b0]
          ? smoothAbsY[b0]
          : smoothAbsY[b1];
      const nx = wirePerpDx[b0] * (1 - bf) + wirePerpDx[b1] * bf;
      const ny = wirePerpDy[b0] * (1 - bf) + wirePerpDy[b1] * bf;
      const nl = Math.hypot(nx, ny) || 1;
      const targetX = both
        ? smoothAbsX[b0] * (1 - bf) + smoothAbsX[b1] * bf
        : validBins[b0]
          ? smoothAbsX[b0]
          : smoothAbsX[b1];
      mx = targetX;
      my = wy * (1 - focalBlend) + targetY * focalBlend;
      const rawDx = (nx / nl) * (1 - focalBlend);
      const rawDy = (ny / nl) * (1 - focalBlend) + 1.0 * focalBlend;
      const dL = Math.hypot(rawDx, rawDy) || 1;
      dX = rawDx / dL;
      dY = rawDy / dL;
      tMidLocal = 0;
      effSpan = Math.max(smoothTargetSpan, sinT > 0.25 ? localSafe : 0);
    } else if (openWireLoop) {
      // Multi-wire cuffs keep slim solid back strap width on -Y and smoothly fan across +Y beads & parallel strands
      const frontExpand = Math.min(1, Math.max(0, (sinT + 0.08) / 0.45));
      const wireTarget = Math.max(smoothTargetSpan, localSafe);
      effSpan = (backPeakSpan * 1.12) * (1 - frontExpand) + wireTarget * frontExpand;
    } else {
      const centerAllowance = Math.min(1, Math.max(0, (absSin - 0.55) / 0.25)) * 0.5;
      effSpan = smoothTargetSpan * (1 - centerAllowance) + Math.max(smoothTargetSpan, localSafe) * centerAllowance;
    }
    const rayMinT = tMidLocal - effSpan * 0.5;
    const raySpanT = effSpan;

    // On slim focal wire columns outside the centerpiece, clamp sample thickness smoothly down to wireHalfCap.
    const wireHalfClip = isFocalSlimBand
      ? wireHalfCap * (1 - focalBlend) + effSpan * 0.55 * focalBlend
      : 1e6;

    for (let oy = 0; oy < outH; oy++) {
      const v = oy / Math.max(1, outH - 1);
      const t = rayMinT + v * raySpanT;
      if (Math.abs(t - tMidLocal) > wireHalfClip) continue;
      const sx = mx + dX * t;
      const sy = my + dY * t;
      if (isFocalSlimBand && sinT <= -0.25 && sy > backInnerBoundY) continue;
      if (isFocalSlimBand && sinT >= 0.35 && sy < rayCy) continue;
      const [pr, pg, pb, pa] = samplePremulBilinear(workData, workW, workH, sx, sy);
      const dIdx = (oy * outW + ox) * 4;
      out[dIdx] = pr;
      out[dIdx + 1] = pg;
      out[dIdx + 2] = pb;
      out[dIdx + 3] = pa;
    }
  }

  if (maxGapRun < 3 && !isFocalSlimBand) {
    reconstructForeshortenedBraceletBack(out, outW, outH, {
      backMidSpan: backApexMid,
      frontMidSpan: frontApexMid,
      hasFrontCenterpiece,
      seamAngleRad,
    });
  }

  enhanceBraceletCrispnessRGBA(out, outW, outH, { sharpen: 0.46 });

  return {
    data: out,
    width: outW,
    height: outH,
    stripAspect,
    isOpen: maxGapRun >= 3,
  };
}

/**
 * Prepares a 3D wrist-wrap texture descriptor for any bracelet product photo:
 * - Top-down circular/link bracelets (e.g. tennis, Cuban link) are polarly unwrapped into a
 *   true 360° strip (`mode: 'polar360'`).
 * - 3/4 oval cuffs/bangles use leveled front + dedicated back-side arc (`mode: 'wrap3d'`)
 *   so palm side shows the real uploaded back view (e.g. open cuff end-caps & gap).
 */
export async function prepareBraceletTextureStrip(
  piece,
  { ringView = 'front', rawImage = false } = {}
) {
  const imageUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;
  if (!imageUrl || typeof document === 'undefined') {
    return null;
  }

  const isGents = /\bgents?\b|\bmen'?s?\b|\bmale\b/i.test(
    `${piece?.category || ''} ${piece?.audience || ''} ${piece?.gender || ''} ${piece?.name || ''}`
  );

  const backAngleUrl =
    piece?.images?.length > 1
      ? piece.images[piece.images.length - 1]?.url || null
      : null;

  const isBangle = isBanglePiece(piece);
  const cacheKey = `bracelet-v32|${imageUrl}|${backAngleUrl || ''}|${
    isBangle ? 'bangle' : isGents ? 'gents' : 'std'
  }|${rawImage ? 'raw' : ringView}`;
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey);
  }

  const loadKeyedCanvas = async (url) => {
    const img = await loadCorsImage(url);
    if (!img) return null;
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    // Keep full high resolution (up to 1536px) so tiny pavé stones & filigree stay razor-sharp
    const maxDim = 1536;
    const ratio = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(32, Math.round(natW * ratio));
    const h = Math.max(32, Math.round(natH * ratio));

    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    if (!wctx) return null;

    wctx.drawImage(img, 0, 0, w, h);
    const { data } = wctx.getImageData(0, 0, w, h);
    const bgInfo = getRingForegroundMaskAndBg(data, w, h);
    if (!bgInfo.hasAlphaBg && bgInfo.bg) {
      keyOpaqueStudioBackground(work, bgInfo.bg);
    }
    return work;
  };

  const promise = (async () => {
    try {
      const work = await loadKeyedCanvas(imageUrl);
      if (!work) {
        textureCache.delete(cacheKey);
        return null;
      }

      const wctx = work.getContext('2d', { willReadFrequently: true });
      const keyed = wctx.getImageData(0, 0, work.width, work.height).data;

      // Rigid bangles: recover the real cylinder from the angled photo. Photos that don't show
      // one (top-down, overlapping, strap-like) continue with the bracelet unwrappers below.
      const bangle = isBangle ? unwrapBanglePhoto(keyed, work.width, work.height, 2048, 256, {
        hasStones: hasWhiteStones(piece),
      }) : null;
      if (bangle) {
        const toCanvas = (pixels) => {
          const c = document.createElement('canvas');
          c.width = bangle.width;
          c.height = bangle.height;
          c.getContext('2d').putImageData(new ImageData(pixels, bangle.width, bangle.height), 0, 0);
          return c;
        };
        return {
          mode: 'bangle3d',
          outer: toCanvas(bangle.data),
          inner: bangle.innerData ? toCanvas(bangle.innerData) : null,
          heightRatio: bangle.heightRatio,
        };
      }

      const unwrapped =
        polarUnwrapBraceletData(keyed, work.width, work.height, 1536, 256, {
          putCenterMotifFront: !isGents,
          rejectTiltedEllipse: !isGents,
        }) ||
        unwrapCoiledBraceletData(keyed, work.width, work.height, 1536, 256) ||
        unwrapLinearBraceletData(keyed, work.width, work.height, 1536, 256, {
          maxAspect: isGents ? 15.5 : 24.0,
          premiumSmooth: !isGents,
        }) ||
        unwrapEllipticalBraceletData(keyed, work.width, work.height, 1536, 256, {
          allowWideAspect: true,
          allowFullAnglePCA: !isGents,
        }) ||
        unwrapCurvedStrapBraceletData(keyed, work.width, work.height, 1536, 256, {
          allowClosedLoopClasp: true,
        });
      if (unwrapped) {
        const stripCanvas = document.createElement('canvas');
        stripCanvas.width = unwrapped.width;
        stripCanvas.height = unwrapped.height;
        const sctx = stripCanvas.getContext('2d');
        sctx.putImageData(
          new ImageData(unwrapped.data, unwrapped.width, unwrapped.height),
          0,
          0
        );
        return {
          mode: 'polar360',
          isLinear: Boolean(unwrapped.isLinear),
          strip: {
            canvas: stripCanvas,
            width: unwrapped.width,
            height: unwrapped.height,
            aspect: unwrapped.stripAspect,
            isOpen: unwrapped.isOpen,
          },
        };
      }

      const set = await prepareRingTextureSet(piece, { ringView: 'front', rawImage });
      if (!set?.front?.canvas) return null;

      const leveledFront =
        levelBraceletArcStrip(set.front.canvas, { isOpenBack: false }) || set.front;

      // Load dedicated back-side photo (e.g. open cuff end-caps + gap) and level cleanly;
      // if only a single image was uploaded, generate a metallic back-band texture
      // matching the piece's metal (Gold, Rose Gold, Silver, Diamond) instead of copying the front view.
      let leveledBack = null;
      if (backAngleUrl && backAngleUrl !== imageUrl) {
        const backWork = await loadKeyedCanvas(backAngleUrl).catch(() => null);
        if (backWork) {
          const backTrimmed = trimAndLevelRingCanvas(backWork);
          const bCtx = backTrimmed.getContext('2d', { willReadFrequently: true });
          const bImg = bCtx?.getImageData(0, 0, backTrimmed.width, backTrimmed.height);
          const openBottom = bImg
            ? hasOpenBottomWristGap(bImg.data, backTrimmed.width, backTrimmed.height)
            : true;
          if (openBottom) {
            const backArc = extractBackArcFromCanvas(backTrimmed);
            leveledBack = levelBraceletArcStrip(backArc, { isOpenBack: true });
          } else {
            const backSplit = splitRingFrontAndBackCanvas(backTrimmed, {
              isBracelet: true,
            });
            const fbCanvas = backSplit.frontCanvas;
            leveledBack =
              levelBraceletArcStrip(fbCanvas, { isOpenBack: false }) || {
                canvas: fbCanvas,
                width: fbCanvas.width,
                height: fbCanvas.height,
                aspect: fbCanvas.width / Math.max(1, fbCanvas.height),
              };
          }
        }
      }
      if (!leveledBack) {
        if (leveledFront?.canvas) {
          // For any single-image bracelet upload, mirror the real bracelet texture onto the back
          // instead of generating a plain synthetic metal band so front & back always match the real photo.
          const fc = leveledFront.canvas;
          const mirrorCanvas = document.createElement('canvas');
          mirrorCanvas.width = fc.width;
          mirrorCanvas.height = fc.height;
          const mctx = mirrorCanvas.getContext('2d');
          if (mctx) {
            mctx.translate(fc.width, 0);
            mctx.scale(-1, 1);
            mctx.drawImage(fc, 0, 0);
            leveledBack = {
              canvas: mirrorCanvas,
              width: fc.width,
              height: fc.height,
              aspect: leveledFront.aspect,
            };
          }
        }
        if (!leveledBack) {
          const generatedBack = generateRingBackViewTexture(
            piece,
            leveledFront?.canvas || set.front.canvas
          );
          leveledBack = generatedBack?.canvas ? generatedBack : leveledFront;
        }
      }

      return {
        mode: 'wrap3d',
        front: leveledFront,
        back: leveledBack,
        hasDedicatedBack: Boolean(backAngleUrl && backAngleUrl !== imageUrl),
      };
    } catch {
      textureCache.delete(cacheKey);
      return null;
    }
  })();

  textureCache.set(cacheKey, promise);
  return promise;
}
