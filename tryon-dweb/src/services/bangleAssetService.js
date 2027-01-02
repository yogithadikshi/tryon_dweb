/**
 * Turns an ordinary angled product photo of a rigid bangle (bangle, kada, kangan) into flat
 * textures for a real 3D ring.
 *
 * Such a photo shows two different surfaces at once: the near half's OUTSIDE and, above it,
 * the far half's INSIDE. The bangle is a cylinder, so its outline is two half ellipses joined
 * by straight sides. Fitting that outline gives the tilt, the radius and the band height, and
 * each surface can then be sampled separately. Only photographed pixels are ever used.
 */

const BANGLE_WORDS = /\b(?:bangles?|kadas?|kangans?|valayal|chooda|chura)\b/i;

/** Rigid bangles, by category or name. Chain/link bracelets keep their own pipeline. */
export function isBanglePiece(piece) {
  if (!piece) return false;
  return BANGLE_WORDS.test(`${piece.category || ''} ${piece.name || ''}`);
}

const STONE_WORDS = /diamond|stone|pearl|polki|kundan|crystal|zircon|\bcz\b|\bad\b/i;

/** Pieces whose white areas may be stones rather than holes. */
export function hasWhiteStones(piece) {
  return STONE_WORDS.test(`${piece?.name || ''} ${piece?.metalType || ''} ${piece?.metal || ''} ${piece?.description || ''}`);
}

const FIT_MAX_DIM = 420;
const ALPHA_MIN = 60;
const PLAIN_GOLD_SHARE = 0.85;
// The last degrees at each side are squashed into a couple of photo pixels. They are skipped by
// stretching their neighbours, increasingly towards the sides, so the front keeps its true scale
const EDGE_SKIP_RAD = (17 * Math.PI) / 180;

function labelComponents(mask, w, h) {
  const labels = new Int32Array(w * h);
  const comps = [];
  const stack = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || labels[i]) continue;
    const comp = { id: comps.length + 1, area: 0, x0: w, x1: 0, y0: h, y1: 0 };
    comps.push(comp);
    labels[i] = comp.id;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop();
      const x = p % w;
      const y = (p - x) / w;
      comp.area++;
      comp.x0 = Math.min(comp.x0, x);
      comp.x1 = Math.max(comp.x1, x);
      comp.y0 = Math.min(comp.y0, y);
      comp.y1 = Math.max(comp.y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] && !labels[q]) {
            labels[q] = comp.id;
            stack.push(q);
          }
        }
      }
    }
  }
  return { labels, comps };
}

/** Largest bangle plus anything stacked with it; a second bangle lying apart is left out. */
function selectBangleComponents(comps) {
  const sorted = [...comps].sort((a, b) => b.area - a.area);
  const main = sorted[0];
  if (!main) return new Set();
  const keep = new Set([main.id]);
  const size = (c) => (c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1);
  sorted.slice(1).forEach((c) => {
    const ox = Math.min(c.x1, main.x1) - Math.max(c.x0, main.x0) + 1;
    const oy = Math.min(c.y1, main.y1) - Math.max(c.y0, main.y0) + 1;
    if (ox > 0 && oy > 0 && (ox * oy) / size(c) > 0.4) keep.add(c.id);
  });
  return keep;
}

function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    list.forEach((p) => {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    });
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.reverse())];
}

/** Centroid and major-axis angle of a filled convex polygon. */
function polygonAxis(hull) {
  let area = 0;
  let mx = 0;
  let my = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  hull.forEach(([x0, y0], i) => {
    const [x1, y1] = hull[(i + 1) % hull.length];
    const c = x0 * y1 - x1 * y0;
    area += c / 2;
    mx += ((x0 + x1) * c) / 6;
    my += ((y0 + y1) * c) / 6;
    sxx += ((x0 * x0 + x0 * x1 + x1 * x1) * c) / 12;
    syy += ((y0 * y0 + y0 * y1 + y1 * y1) * c) / 12;
    sxy += ((x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * c) / 24;
  });
  if (Math.abs(area) < 1) return null;
  mx /= area;
  my /= area;
  return {
    cx: mx,
    cy: my,
    angle:
      0.5 * Math.atan2(2 * (sxy / area - mx * my), sxx / area - mx * mx - (syy / area - my * my)),
  };
}

/** Least-squares y = c + b * s */
function fitLine(samples) {
  const n = samples.length;
  const ms = samples.reduce((t, p) => t + p[0], 0) / n;
  const my = samples.reduce((t, p) => t + p[1], 0) / n;
  let num = 0;
  let den = 0;
  samples.forEach(([s, y]) => {
    num += (s - ms) * (y - my);
    den += (s - ms) * (s - ms);
  });
  const b = den > 1e-9 ? num / den : 0;
  const c = my - b * ms;
  const rms = Math.sqrt(samples.reduce((t, [s, y]) => t + (y - c - b * s) ** 2, 0) / n);
  return { b, c, rms };
}

/**
 * Fits the cylinder outline. Returned lengths are in source-photo pixels, in a frame rotated so
 * +x runs along the widest direction and +y points to the half nearest the camera.
 * Returns null for anything that is not an angled view of a closed bangle.
 */
export function fitBanglePhoto(data, w, h, { flipWalls = false } = {}) {
  const step = Math.max(1, Math.max(w, h) / FIT_MAX_DIM);
  const sw = Math.floor(w / step);
  const sh = Math.floor(h / step);
  if (sw < 24 || sh < 24) return null;
  const mask = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = (Math.floor((y + 0.5) * step) * w + Math.floor((x + 0.5) * step)) * 4;
      if (data[i + 3] > ALPHA_MIN) mask[y * sw + x] = 1;
    }
  }
  const { labels, comps } = labelComponents(mask, sw, sh);
  const keep = selectBangleComponents(comps);
  const points = [];
  for (let y = 0; y < sh; y++) {
    let first = -1;
    let last = -1;
    for (let x = 0; x < sw; x++) {
      if (!keep.has(labels[y * sw + x])) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first >= 0) points.push([first, y], [last, y]);
  }
  if (points.length < 24) return null;

  const hull = convexHull(points);
  const axis = polygonAxis(hull);
  if (!axis) return null;
  // atan2 gives (-90, 90] degrees, so a photo taken from above keeps its near side at the bottom
  const cos = Math.cos(axis.angle);
  const sin = Math.sin(axis.angle);
  const local = hull.map(([x, y]) => [
    (x - axis.cx) * cos + (y - axis.cy) * sin,
    -(x - axis.cx) * sin + (y - axis.cy) * cos,
  ]);
  const minX = Math.min(...local.map((p) => p[0]));
  const maxX = Math.max(...local.map((p) => p[0]));
  const radius = (maxX - minX) / 2;
  const midX = (maxX + minX) / 2;
  if (radius < 12) return null;

  // Ornaments make the edge wavy; the convex outline passes over them
  const lower = [];
  const upper = [];
  for (let k = -18; k <= 18; k++) {
    const t = (k / 18) * 0.93;
    const x = midX + t * radius;
    let lo = -Infinity;
    let hi = Infinity;
    for (let i = 0; i < local.length; i++) {
      const p = local[i];
      const q = local[(i + 1) % local.length];
      if ((p[0] - x) * (q[0] - x) > 0 || p[0] === q[0]) continue;
      const y = p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
      lo = Math.max(lo, y);
      hi = Math.min(hi, y);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    const s = Math.sqrt(1 - t * t);
    lower.push([s, lo]);
    upper.push([s, hi]);
  }
  if (lower.length < 20) return null;
  const near = fitLine(lower);
  const far = fitLine(upper);
  const openness = (near.b - far.b) / 2 / radius; // sine of the camera's height above the band
  if (near.rms > radius * 0.07 || far.rms > radius * 0.07) return null;
  // Flat on (a strap, or no visible opening) or looking straight through it (only the edge shows)
  if (openness < 0.05 || openness > 0.88) return null;

  const inMask = (x, y) => {
    const px = Math.round(axis.cx + x * cos - y * sin);
    const py = Math.round(axis.cy + x * sin + y * cos);
    return px >= 0 && py >= 0 && px < sw && py < sh && keep.has(labels[py * sw + px]);
  };
  // Opaque depth of each wall, measured inwards from the outline until the first clear gap
  const wallDepth = (sign) => {
    const depths = [];
    for (let k = -12; k <= 12; k++) {
      const t = (k / 12) * 0.6;
      const s = Math.sqrt(1 - t * t);
      const x = midX + t * radius;
      const edge = sign > 0 ? near.c + near.b * s : far.c + far.b * s;
      const limit = (near.c - far.c + (near.b - far.b) * s) * 0.96;
      let depth = 0;
      let gap = 0;
      const maxGap = Math.max(3, radius * 0.07);
      for (let d = 0; d < limit && gap <= maxGap; d++) {
        if (inMask(x, edge - sign * d)) {
          depth = d;
          gap = 0;
        } else gap++;
      }
      // Running on to the opposite rim means the two walls overlap here: no measurement
      if (depth < limit * 0.85) depths.push(depth);
    }
    return depths.sort((a, b) => a - b);
  };
  const nearDepths = wallDepth(1);
  const farDepths = wallDepth(-1);
  const openingVisible = nearDepths.length > 6 && farDepths.length > 6;
  const rank = (list, share) => list[Math.floor((list.length - 1) * share)] || 0;
  // A few large stones on a thin wire: the band is as tall as the stones
  const isThinWire = (list) =>
    rank(list, 1) < radius * 0.55 &&
    (rank(list, 0.25) < rank(list, 1) * 0.35 || rank(list, 0.87) * 1.5 < rank(list, 1));
  const pick = (list) => (isThinWire(list) ? rank(list, 1) * 1.04 : rank(list, 0.87));

  // A bangle photographed standing up can lean either way, so either wall may be the outside
  const steep = Math.abs(Math.sin(axis.angle)) > 0.6;
  const flipped = steep && openingVisible && flipWalls;
  let bandPx = near.c - far.c;
  if (openingVisible) {
    bandPx = Math.max(bandPx, Math.min(pick(flipped ? farDepths : nearDepths), Math.max(0, bandPx) + radius * 0.35));
  }
  bandPx = Math.max(bandPx, radius * 0.05);
  if (bandPx > radius * 1.5) return null;

  const dir = flipped ? -1 : 1;
  const edges = flipped
    ? { nearC: -far.c, nearB: -far.b, farC: -near.c, farB: -near.b }
    : { nearC: near.c, nearB: near.b, farC: far.c, farB: far.b };
  return {
    cx: axis.cx * step + step / 2,
    cy: axis.cy * step + step / 2,
    cos: cos * dir,
    sin: sin * dir,
    midX: midX * dir * step,
    radius: radius * step,
    bandPx: bandPx * step,
    nearC: edges.nearC * step,
    nearB: edges.nearB * step,
    farC: edges.farC * step,
    farB: edges.farB * step,
    openness,
    thinWire: openingVisible && isThinWire(nearDepths),
    wallsAmbiguous: steep && openingVisible,
    // True band height relative to the radius, with the camera's tilt removed
    heightRatio: bandPx / Math.max(0.82, Math.sqrt(1 - openness * openness)) / radius,
    insideVisible: openingVisible && (near.b - far.b) * 0.8 > bandPx,
    step,
    keep,
    labels,
    sw,
    sh,
  };
}

/**
 * Pierced gold designs are often cut out with their holes still filled by the white studio
 * background. Clears those white pockets so the skin shows through. Only done on plain gold:
 * on anything with white stones or pale metal, white can be part of the design.
 */
export function clearWhitePiercings(data, w, h) {
  let opaque = 0;
  let coloured = 0;
  const white = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] < ALPHA_MIN) continue;
    opaque++;
    const max = Math.max(data[o], data[o + 1], data[o + 2]);
    const min = Math.min(data[o], data[o + 1], data[o + 2]);
    if (max - min > max * 0.3) coloured++;
    // Softened by image scaling, small holes are off-white: pale, far less yellow than gold
    if (min >= 205 && max - min < max * 0.17) white[i] = 1;
  }
  if (!opaque || coloured / opaque < PLAIN_GOLD_SHARE) return 0;
  const { labels, comps } = labelComponents(white, w, h);
  const cleared = new Uint8Array(w * h);
  let count = 0;
  for (let i = 0; i < w * h; i++) {
    if (white[i] && comps[labels[i] - 1].area >= 3) {
      cleared[i] = 1;
      data[i * 4 + 3] = 0;
      count++;
    }
  }
  if (!count) return 0;
  // Edge pixels are metal mixed with white: turn the white share into transparency
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (cleared[i] || data[i * 4 + 3] < ALPHA_MIN) continue;
      const near1 = cleared[i - 1] || cleared[i + 1] || cleared[i - w] || cleared[i + w];
      const near2 = cleared[i - 2] || cleared[i + 2] || cleared[i - 2 * w] || cleared[i + 2 * w];
      if (!near1 && !near2) continue;
      const o = i * 4;
      const max = Math.max(data[o], data[o + 1], data[o + 2]);
      const min = Math.min(data[o], data[o + 1], data[o + 2]);
      const share = Math.min(1, Math.max(0, 1 - (max - min) / (max * 0.55)));
      data[o + 3] = Math.round(data[o + 3] * (1 - share));
      const metal = Math.max(0.25, 1 - share);
      for (let k = 0; k < 3; k++) data[o + k] = (data[o + k] - 255 * (1 - metal)) / metal;
    }
  }
  return count;
}

/** Bilinear sample with premultiplied alpha; pixels of other, separate bangles count as clear. */
function samplePhoto(data, w, h, x, y, fit, out) {
  out[0] = out[1] = out[2] = out[3] = 0;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return;
  const lx = Math.min(fit.sw - 1, Math.floor(x / fit.step));
  const ly = Math.min(fit.sh - 1, Math.floor(y / fit.step));
  const label = fit.labels[ly * fit.sw + lx];
  if (label && !fit.keep.has(label)) return;
  const fx = x - x0;
  const fy = y - y0;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const o = ((y0 + j) * w + x0 + i) * 4;
      const k = (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * data[o + 3];
      out[0] += data[o] * k;
      out[1] += data[o + 1] * k;
      out[2] += data[o + 2] * k;
      out[3] += k;
    }
  }
  if (out[3] > 0) {
    out[0] /= out[3];
    out[1] /= out[3];
    out[2] /= out[3];
  }
}

/**
 * Unwraps an angled bangle photo into 360-degree strips. u = 0.5 is the photographed front,
 * u = 0.25 / 0.75 are its left and right sides. A single photo cannot show the far outside, so
 * that half repeats the photographed half mirrored, which joins without a seam at both sides.
 * `inner` is the photographed inside wall, or null when the photo does not show all of it.
 */
export function unwrapBanglePhoto(srcData, w, h, outW = 2048, outH = 256, { hasStones = false } = {}) {
  const data = new Uint8ClampedArray(srcData);
  const fit = fitBanglePhoto(data, w, h);
  if (!fit) return null;
  if (!hasStones) clearWhitePiercings(data, w, h);
  const strips = unwrapFittedPhoto(data, w, h, fit, outW, outH);
  if (!fit.wallsAmbiguous) return strips;
  // Stones and polished detail are set facing outwards: the livelier wall is the outside
  const flippedFit = fitBanglePhoto(new Uint8ClampedArray(srcData), w, h, { flipWalls: true });
  const flipped = flippedFit && unwrapFittedPhoto(data, w, h, flippedFit, outW, outH);
  if (!strips || !flipped) return strips || flipped;
  return measureSparkle(flipped.data, outW, outH) > measureSparkle(strips.data, outW, outH)
    ? flipped
    : strips;
}

/** Share of bright detail in the front half of a strip. */
function measureSparkle(strip, w, h) {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 0; y < h; y += 3) {
    for (let x = Math.round(w * 0.32); x < w * 0.68; x += 3) {
      const o = (y * w + x) * 4;
      if (strip[o + 3] < 128) continue;
      const lum = strip[o] * 0.3 + strip[o + 1] * 0.59 + strip[o + 2] * 0.11;
      sum += lum;
      sumSq += lum * lum;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return mean * 0.5 + Math.sqrt(Math.max(0, sumSq / n - mean * mean));
}

function cleanDarkEdgeFringe(strip, outW, outH) {
  const copy = new Uint8ClampedArray(strip);
  for (let y = 1; y < outH - 1; y++) {
    for (let x = 1; x < outW - 1; x++) {
      const i = (y * outW + x) * 4;
      const a = copy[i + 3];
      if (a === 0 || a >= 215) continue;
      // Only treat exterior cutout pixels adjacent to transparent air (never interior gemstones)
      const hasAir =
        copy[(y * outW + x - 1) * 4 + 3] < 24 ||
        copy[(y * outW + x + 1) * 4 + 3] < 24 ||
        copy[((y - 1) * outW + x) * 4 + 3] < 24 ||
        copy[((y + 1) * outW + x) * 4 + 3] < 24;
      if (!hasAir) continue;
      const maxC = Math.max(copy[i], copy[i + 1], copy[i + 2]);
      const minC = Math.min(copy[i], copy[i + 1], copy[i + 2]);
      if (maxC < 96 && maxC - minC < 32) {
        // Borrow clean metal colour from bright opaque neighbour or fade faint halo out
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= outH) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = (x + dx + outW) % outW;
            const ni = (ny * outW + nx) * 4;
            if (copy[ni + 3] >= 220 && Math.max(copy[ni], copy[ni + 1], copy[ni + 2]) >= 105) {
              sr += copy[ni];
              sg += copy[ni + 1];
              sb += copy[ni + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          strip[i] = Math.round(sr / cnt);
          strip[i + 1] = Math.round(sg / cnt);
          strip[i + 2] = Math.round(sb / cnt);
        } else if (a < 130) {
          strip[i + 3] = 0;
        }
      }
    }
  }
}

function dilateTransparentBorderRGB(strip, outW, outH, passes = 3) {
  const tmp = new Uint8ClampedArray(strip.length);
  for (let pass = 0; pass < passes; pass++) {
    tmp.set(strip);
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const i = (y * outW + x) * 4;
        if (tmp[i + 3] > 28) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= outH) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = (x + dx + outW) % outW;
            const ni = (ny * outW + nx) * 4;
            const na = tmp[ni + 3];
            if (na > 28 || (pass > 0 && (tmp[ni] | tmp[ni + 1] | tmp[ni + 2]) > 0)) {
              sr += tmp[ni];
              sg += tmp[ni + 1];
              sb += tmp[ni + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          strip[i] = Math.round(sr / cnt);
          strip[i + 1] = Math.round(sg / cnt);
          strip[i + 2] = Math.round(sb / cnt);
        }
      }
    }
  }
}

function findBangleTilePeriod(strip, outW, outH, startCol, endCol) {
  const span = endCol - startCol;
  const minP = Math.max(20, Math.floor(span * 0.16));
  const maxP = Math.min(span - 16, Math.floor(span * 0.56));
  if (maxP <= minP) return { period: 0, score: Infinity };

  let bestP = 0;
  let bestScore = Infinity;
  const pad = Math.min(12, Math.floor(span * 0.04));
  for (let p = minP; p <= maxP; p += 2) {
    let err = 0;
    let cnt = 0;
    for (let x = startCol + pad; x < endCol - pad - p; x += 3) {
      for (let y = 4; y < outH - 4; y += 4) {
        const i0 = (y * outW + x) * 4;
        const i1 = (y * outW + x + p) * 4;
        const a0 = strip[i0 + 3];
        const a1 = strip[i1 + 3];
        if (a0 < 40 && a1 < 40) continue;
        const dr = strip[i0] - strip[i1];
        const dg = strip[i0 + 1] - strip[i1 + 1];
        const db = strip[i0 + 2] - strip[i1 + 2];
        const da = (a0 - a1) * 1.3;
        err += Math.sqrt((dr * dr + dg * dg + db * db + da * da) * 0.25);
        cnt++;
      }
    }
    if (cnt > 24) {
      const score = err / cnt;
      if (score < bestScore) {
        bestScore = score;
        bestP = p;
      }
    }
  }
  return { period: bestP, score: bestScore };
}

function findBestMirrorAxis(strip, outW, outH, searchStart, searchEnd) {
  const halfWin = 18;
  const s0 = Math.max(halfWin + 4, Math.floor(searchStart));
  const s1 = Math.min(outW - halfWin - 5, Math.ceil(searchEnd));
  let bestCol = Math.round((s0 + s1) * 0.5);
  let bestErr = Infinity;

  for (let c = s0; c <= s1; c += 1) {
    let err = 0;
    let cnt = 0;
    for (let k = 1; k <= halfWin; k += 2) {
      for (let y = 4; y < outH - 4; y += 4) {
        const iL = (y * outW + (c - k)) * 4;
        const iR = (y * outW + (c + k)) * 4;
        const aL = strip[iL + 3];
        const aR = strip[iR + 3];
        if (aL < 36 && aR < 36) continue;
        const dr = strip[iL] - strip[iR];
        const dg = strip[iL + 1] - strip[iR + 1];
        const db = strip[iL + 2] - strip[iR + 2];
        const da = (aL - aR) * 1.4;
        err += Math.sqrt((dr * dr + dg * dg + db * db + da * da) * 0.25);
        cnt++;
      }
    }
    if (cnt > 20) {
      const avgErr = err / cnt;
      if (avgErr < bestErr) {
        bestErr = avgErr;
        bestCol = c;
      }
    }
  }
  return bestCol;
}

/**
 * Replaces the horizontally squashed & mirrored left/right turn regions (around u=0.25 & u=0.75)
 * and unphotographed back half on patterned bangles using crisp undistorted motif tiling anchored at
 * natural motif symmetry/repeat boundaries inside the facing front core.
 */
function reconstructPatternedBangleTurns(strip, outW, outH) {
  const coreStart = Math.round(outW * 0.37);
  const coreEnd = Math.round(outW * 0.63);
  if (coreEnd - coreStart < 64) return false;

  // Skip flat/solid single-colour textures (keeps synthetic drawBangle exact mirror intact)
  const colMeans = [];
  const colFill = (x0, x1) => {
    let fg = 0;
    let tot = 0;
    for (let x = Math.round(x0); x < Math.round(x1); x += 2) {
      for (let y = Math.round(outH * 0.14); y < Math.round(outH * 0.86); y += 2) {
        tot++;
        if (strip[(y * outW + x) * 4 + 3] > 60) fg++;
      }
    }
    return tot > 0 ? fg / tot : 0;
  };
  for (let x = coreStart; x < coreEnd; x += 4) {
    let lSum = 0;
    let cnt = 0;
    for (let y = 4; y < outH - 4; y += 3) {
      const i = (y * outW + x) * 4;
      if (strip[i + 3] > 60) {
        lSum += strip[i] * 0.299 + strip[i + 1] * 0.587 + strip[i + 2] * 0.114;
        cnt++;
      }
    }
    if (cnt > 2) colMeans.push(lSum / cnt);
  }
  if (colMeans.length < 12) return false;
  const meanCol = colMeans.reduce((s, v) => s + v, 0) / colMeans.length;
  const stdCol = Math.sqrt(colMeans.reduce((s, v) => s + (v - meanCol) ** 2, 0) / colMeans.length);
  if (stdCol < 5) return false;

  const srcCopy = new Uint8ClampedArray(strip);
  const { period, score } = findBangleTilePeriod(srcCopy, outW, outH, coreStart, coreEnd);
  const useWholeFrontPeriodic = period >= 20 && score < 38;

  // Detect unique dense centerpiece medallions (e.g. GBA001 3-fan centerpiece vs open dot lattice flanks)
  const fillCenter = colFill(outW * 0.44, outW * 0.56);
  const fillFlanks = (colFill(outW * 0.365, outW * 0.425) + colFill(outW * 0.575, outW * 0.635)) * 0.5;
  const hasCenterMedallion = !useWholeFrontPeriodic && fillCenter - fillFlanks > 0.08;

  let keepStart;
  let keepEnd;
  let leftStart;
  let leftEnd;
  let rightStart;
  let rightEnd;

  if (hasCenterMedallion) {
    // Keep unique centerpiece intact at front and repeat clean flanking lattice across sides & back
    keepStart = Math.round(outW * 0.37);
    keepEnd = Math.round(outW * 0.63);
    leftStart = findBestMirrorAxis(srcCopy, outW, outH, outW * 0.365, outW * 0.395);
    leftEnd = findBestMirrorAxis(srcCopy, outW, outH, outW * 0.405, outW * 0.435);
    rightStart = findBestMirrorAxis(srcCopy, outW, outH, outW * 0.565, outW * 0.595);
    rightEnd = findBestMirrorAxis(srcCopy, outW, outH, outW * 0.605, outW * 0.635);
    if (leftEnd - leftStart < 18) { leftStart = Math.round(outW * 0.37); leftEnd = Math.round(outW * 0.43); }
    if (rightEnd - rightStart < 18) { rightStart = Math.round(outW * 0.57); rightEnd = Math.round(outW * 0.63); }
  } else {
    // Repeating motif bangle (floral/stone, filigree, marquise, etc.): snap tile joins directly to natural motif centers
    const symL = findBestMirrorAxis(srcCopy, outW, outH, outW * 0.415, outW * 0.475);
    const symR = findBestMirrorAxis(srcCopy, outW, outH, outW * 0.525, outW * 0.585);
    keepStart = useWholeFrontPeriodic ? coreStart : symL;
    keepEnd = useWholeFrontPeriodic ? coreEnd : symR;
    leftStart = keepStart;
    leftEnd = keepEnd;
    rightStart = keepStart;
    rightEnd = keepEnd;
  }

  const pingPong = (dist, s0, s1, fromEnd) => {
    const span = Math.max(1, s1 - s0 - 1);
    const cycle = 2 * span;
    const mod = ((dist % cycle) + cycle) % cycle;
    const step = mod <= span ? mod : cycle - mod;
    return fromEnd ? s1 - 1 - step : s0 + step;
  };

  const samplePeriodicSide = (dist, s0, s1, p, fadeW, isRight) => {
    const k = ((dist % p) + p) % p;
    if (isRight) {
      const xA = s1 - p + k;
      const xWrap = xA - p;
      if (fadeW > 0 && k >= p - fadeW && xWrap >= s0) {
        const w = 0.5 - 0.5 * Math.cos(((k - (p - fadeW)) / fadeW) * Math.PI);
        return { x0: xA, x1: xWrap, w1: w };
      }
      return { x0: xA, x1: xA, w1: 0 };
    }
    const xA = s0 + p - 1 - k;
    const xWrap = xA + p;
    if (fadeW > 0 && k >= p - fadeW && xWrap < s1) {
      const w = 0.5 - 0.5 * Math.cos(((k - (p - fadeW)) / fadeW) * Math.PI);
      return { x0: xA, x1: xWrap, w1: w };
    }
    return { x0: xA, x1: xA, w1: 0 };
  };

  const pR = useWholeFrontPeriodic ? period : 0;
  const pL = useWholeFrontPeriodic ? period : 0;
  const fR = pR ? Math.min(12, Math.floor(pR * 0.16)) : 0;
  const fL = pL ? Math.min(12, Math.floor(pL * 0.16)) : 0;
  const totalBack = outW - (keepEnd - keepStart);

  for (let x = 0; x < outW; x++) {
    if (x >= keepStart && x < keepEnd) continue;
    const distRight = x >= keepEnd ? x - keepEnd : outW - keepEnd + x;
    const distLeft = x < keepStart ? keepStart - 1 - x : keepStart - 1 + (outW - x);

    const rSamp = pR
      ? samplePeriodicSide(distRight, rightStart, rightEnd, pR, fR, true)
      : { x0: pingPong(distRight, rightStart, rightEnd, true), x1: 0, w1: 0 };
    if (!pR) rSamp.x1 = rSamp.x0;
    const lSamp = pL
      ? samplePeriodicSide(distLeft, leftStart, leftEnd, pL, fL, false)
      : { x0: pingPong(distLeft, leftStart, leftEnd, false), x1: 0, w1: 0 };
    if (!pL) lSamp.x1 = lSamp.x0;

    // Gentle cosine crossfade only right at u=0/1 back midpoint (12px join when pingPong, 48px when periodic)
    const seamPos = distRight / Math.max(1, totalBack);
    const blendSpan = Math.min(0.14, (pR ? 48 : 16) / Math.max(1, totalBack));
    const t = Math.min(1, Math.max(0, (seamPos - (0.5 - blendSpan)) / Math.max(0.001, blendSpan * 2)));
    const wRight = 0.5 + 0.5 * Math.cos(t * Math.PI);
    const wLeft = 1 - wRight;

    for (let y = 0; y < outH; y++) {
      const dst = (y * outW + x) * 4;
      const ir0 = (y * outW + rSamp.x0) * 4;
      const ir1 = (y * outW + rSamp.x1) * 4;
      const il0 = (y * outW + lSamp.x0) * 4;
      const il1 = (y * outW + lSamp.x1) * 4;
      for (let c = 0; c < 4; c++) {
        const vr = srcCopy[ir0 + c] * (1 - rSamp.w1) + srcCopy[ir1 + c] * rSamp.w1;
        const vl = srcCopy[il0 + c] * (1 - lSamp.w1) + srcCopy[il1 + c] * lSamp.w1;
        strip[dst + c] = Math.round(vr * wRight + vl * wLeft);
      }
    }
  }
  return true;
}

function unwrapFittedPhoto(data, w, h, fit, outW, outH) {

  const half = outW / 2;
  const px = [0, 0, 0, 0];
  const pad = 3 / outH; // clear rows at both rims keep the edges smooth
  const unwrap = (isInner) => {
    const out = new Uint8ClampedArray(outW * outH * 4);
    let opaque = 0;
    for (let c = 0; c < half; c++) {
      const t = ((c + 0.5) / half) * 2 - 1;
      const theta = Math.PI / 2 + t * (Math.PI / 2) - t * t * t * EDGE_SKIP_RAD;
      const lx = fit.midX - fit.radius * Math.cos(theta);
      const s = Math.sin(theta);
      const nearY = fit.nearC + fit.nearB * s;
      const farY = fit.farC + fit.farB * s;
      for (let r = 0; r < outH; r++) {
        const v = ((r + 0.5) / outH - pad) / (1 - 2 * pad); // 0 = top rim, 1 = bottom rim
        if (v < 0 || v > 1) continue;
        const ly = isInner ? farY + v * fit.bandPx : nearY - (1 - v) * fit.bandPx;
        // Around a thin wire the opposite side is visible too; each wall keeps to its own half
        if (fit.thinWire && (ly > (nearY + farY) / 2) === isInner) continue;
        samplePhoto(
          data, w, h,
          fit.cx + lx * fit.cos - ly * fit.sin,
          fit.cy + lx * fit.sin + ly * fit.cos,
          fit, px
        );
        if (px[3] < 8) continue;
        opaque++;
        const front = half / 2 + c;
        const back = (half / 2 - 1 - c + outW) % outW;
        [front, back].forEach((col) => {
          const o = (r * outW + col) * 4;
          out[o] = px[0];
          out[o + 1] = px[1];
          out[o + 2] = px[2];
          out[o + 3] = px[3];
        });
      }
    }
    cleanDarkEdgeFringe(out, outW, outH);
    if (!isInner) reconstructPatternedBangleTurns(out, outW, outH);
    dilateTransparentBorderRGB(out, outW, outH, 3);
    return { data: out, coverage: opaque / (half * outH) };
  };

  const outer = unwrap(false);
  if (outer.coverage < (fit.thinWire ? 0.04 : 0.12)) return null;
  // Overlapping or oddly cropped pieces leave the fitted band: let the caller fall back
  let missed = 0;
  for (let c = Math.round(outW * 0.34); c < outW * 0.66; c++) {
    let bottom = outH - 1;
    while (bottom > 0 && outer.data[(bottom * outW + c) * 4 + 3] < ALPHA_MIN) bottom--;
    if (bottom < outH * (fit.thinWire ? 0.08 : 0.55)) missed++;
  }
  if (missed > outW * 0.32 * 0.12) return null;
  const inner = fit.insideVisible ? unwrap(true) : null;
  return {
    data: outer.data,
    innerData: inner && inner.coverage > outer.coverage * 0.6 ? inner.data : null,
    width: outW,
    height: outH,
    heightRatio: fit.heightRatio,
    openness: fit.openness,
  };
}
