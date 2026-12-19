const analysisCache = new Map();
const textureSetCache = new Map();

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

        const isCoolMetal = /silver|platinum|white/i.test(metalText);
        let metalHex = fallback.metalHex;
        if (!isCoolMetal && warmCount > 25) {
          const rawR = warmR / warmCount;
          const rawG = warmG / warmCount;
          const rawB = warmB / warmCount;
          const lift = Math.max(1.08, 228 / Math.max(120, rawR));
          metalHex = rgbToHex(
            Math.min(246, rawR * lift),
            Math.min(212, rawG * lift),
            Math.min(165, rawB * Math.max(1.02, lift * 0.92))
          );
        } else if (isCoolMetal || coolCount > warmCount * 2) {
          metalHex = '#EAEFF6';
        }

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

function loadImageWithCors(imageUrl) {
  return new Promise((resolve) => {
    if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    let objectUrl = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const cleanup = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };

    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = () => {
      cleanup();
      resolve(null);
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
}

function extractRingCropCanvas(img) {
  if (!img) return null;
  try {
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const maxDim = 512;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(16, Math.round(natW * scale));
    const h = Math.max(16, Math.round(natH * scale));

    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const ctx = work.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const corners = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4,
    ];
    const whiteOpaqueCorners = corners.filter(
      (ci) =>
        data[ci + 3] > 240 &&
        data[ci] > 240 &&
        data[ci + 1] > 240 &&
        data[ci + 2] > 240
    ).length;
    const hasOpaqueWhiteBg = whiteOpaqueCorners >= 3;

    if (hasOpaqueWhiteBg) {
      for (let i = 0; i < data.length; i += 4) {
        const minC = Math.min(data[i], data[i + 1], data[i + 2]);
        if (minC > 242) {
          data[i + 3] = 0;
        } else if (minC > 224) {
          data[i + 3] = Math.min(
            data[i + 3],
            Math.round(((242 - minC) / 18) * 255)
          );
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 32) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return null;

    // Estimate tilt between left-third and right-third centroids (auto-levels diagonal ring photos)
    const spanX = maxX - minX + 1;
    let lSumY = 0;
    let lCnt = 0;
    let rSumY = 0;
    let rCnt = 0;
    let lSumX = 0;
    let rSumX = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (data[(y * w + x) * 4 + 3] > 48) {
          if (x < minX + spanX * 0.35) {
            lSumX += x;
            lSumY += y;
            lCnt++;
          } else if (x > maxX - spanX * 0.35) {
            rSumX += x;
            rSumY += y;
            rCnt++;
          }
        }
      }
    }

    let sourceCanvas = work;
    if (lCnt > 12 && rCnt > 12) {
      const tiltRad = Math.atan2(
        rSumY / rCnt - lSumY / lCnt,
        Math.max(4, rSumX / rCnt - lSumX / lCnt)
      );
      const tiltDeg = (tiltRad * 180) / Math.PI;
      if (Math.abs(tiltDeg) >= 7 && Math.abs(tiltDeg) <= 38) {
        const rotCanvas = document.createElement('canvas');
        rotCanvas.width = w;
        rotCanvas.height = h;
        const rCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
        if (rCtx) {
          rCtx.translate(w / 2, h / 2);
          rCtx.rotate(-tiltRad);
          rCtx.drawImage(work, -w / 2, -h / 2);
          sourceCanvas = rotCanvas;
          const rData = rCtx.getImageData(0, 0, w, h).data;
          minX = w;
          maxX = -1;
          minY = h;
          maxY = -1;
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              if (rData[(y * w + x) * 4 + 3] > 32) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX <= minX || maxY <= minY) return null;
        }
      }
    }

    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    const outCtx = out.getContext('2d');
    if (!outCtx) return null;
    outCtx.drawImage(sourceCanvas, minX, minY, cw, ch, 0, 0, cw, ch);

    return {
      canvas: out,
      width: cw,
      height: ch,
      aspect: Math.min(0.72, Math.max(0.24, ch / cw)),
    };
  } catch {
    return null;
  }
}

/**
 * Prepares tightly cropped front (and optional back) ring textures directly from
 * the selected SQL Server ProductImages so the 3D ring wraps the exact ring design.
 */
export async function prepareRingTextureSet(piece) {
  const frontUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;
  const backUrl =
    piece?.images?.length >= 3 && piece.images[2]?.url !== frontUrl
      ? piece.images[2]?.url || null
      : null;

  const cacheKey = `${piece?.id ?? ''}|${frontUrl ?? ''}|${backUrl ?? ''}`;
  if (textureSetCache.has(cacheKey)) {
    return textureSetCache.get(cacheKey);
  }

  const promise = (async () => {
    if (!frontUrl) return null;
    const [frontImg, backImg] = await Promise.all([
      loadImageWithCors(frontUrl),
      backUrl ? loadImageWithCors(backUrl) : Promise.resolve(null),
    ]);
    const front = extractRingCropCanvas(frontImg);
    if (!front) return null;
    const back = extractRingCropCanvas(backImg);
    return { front, back };
  })();

  textureSetCache.set(cacheKey, promise);
  return promise;
}
