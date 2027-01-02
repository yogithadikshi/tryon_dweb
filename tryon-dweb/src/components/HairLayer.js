import React, { useEffect, useRef } from 'react';
import { getHairSegmenter } from '../services/mediapipeTryOn';
import { getMediaTransform } from '../services/mediaTransform';

const MASK_SIDE = 256;
// In live video finding the hair may take at most about this share of the time
const LIVE_MASK_INTERVAL_MS = 200;
const LIVE_MASK_TIME_SHARE = 0.08;
// After a quick movement, or when a necklace appears, wait until the picture is steady again
const STEADY_MS = 400;
// Above / below these shares of hair over a pendant, the necklace is worn over / under the hair
const PENDANT_COVERED = 0.65;
const PENDANT_CLEAR = 0.5;

/**
 * Redraws the wearer's own hair on top of the necklaces, so that hair lying over the neck and
 * shoulders covers them as it would in real life. Draws nothing when hair can't be detected, or
 * when it would hide a pendant: then the necklace is worn over the hair so the design stays visible.
 * `pendants` are { x, y, size }: position in percent of the stage, pendant size in pixels.
 */
export default function HairLayer({ mediaRef, mediaKey, live, zIndex, pendants = [] }) {
  const canvasRef = useRef(null);
  const pendantsRef = useRef(pendants);
  pendantsRef.current = pendants;
  const redrawRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return undefined;
    let cancelled = false;
    let rafId = null;
    let segmenter = null;
    let maskAt = -Infinity;
    let maskInterval = 0;
    let hasMask = false;
    let confidenceMap = null;
    let wornOverHair = false;
    let drawnTime = -1;
    let maskedPhoto = null;
    let pendantsAtMask = [];
    let pendantsBefore = [];
    let movedAt = -Infinity;
    const input = document.createElement('canvas');
    const inputCtx = input.getContext('2d', { willReadFrequently: true });
    const mask = document.createElement('canvas');
    const maskCtx = mask.getContext('2d');

    const updateMask = (media, mediaW, mediaH) => {
      const scale = MASK_SIDE / Math.max(mediaW, mediaH);
      const w = Math.max(1, Math.round(mediaW * scale));
      const h = Math.max(1, Math.round(mediaH * scale));
      if (input.width !== w || input.height !== h) {
        input.width = mask.width = w;
        input.height = mask.height = h;
      }
      inputCtx.drawImage(media, 0, 0, w, h);
      const result = segmenter.segment(input);
      const masks = result?.confidenceMasks || [];
      const hair = masks[masks.length - 1];
      hasMask = Boolean(hair);
      if (hair) {
        const confidence = hair.getAsFloat32Array();
        confidenceMap = { data: confidence.slice(), w: hair.width, h: hair.height };
        const image = maskCtx.createImageData(hair.width, hair.height);
        for (let i = 0; i < confidence.length; i++) {
          // Soft edge, without the faint haze around uncertain areas
          const t = Math.min(1, Math.max(0, (confidence[i] - 0.45) / 0.35));
          image.data[i * 4 + 3] = t * t * (3 - 2 * t) * 255;
        }
        if (mask.width !== hair.width || mask.height !== hair.height) {
          mask.width = hair.width;
          mask.height = hair.height;
        }
        maskCtx.putImageData(image, 0, 0);
      }
      result?.close?.();
    };

    const isPendantCovered = (t, boxW, boxH) => {
      const { data, w, h } = confidenceMap;
      const share = Math.max(
        0,
        ...pendantsRef.current.map(({ x, y, size }) => {
          const half = size / 2;
          let hits = 0;
          for (let i = 0; i < 64; i++) {
            const px = (x / 100) * boxW + (((i % 8) + 0.5) / 4 - 1) * half;
            const py = (y / 100) * boxH + ((Math.floor(i / 8) + 0.5) / 4) * half;
            const u = (px - t.offsetX) / t.renderedW;
            const col = Math.floor((live ? 1 - u : u) * w);
            const row = Math.floor(((py - t.offsetY) / t.renderedH) * h);
            if (col >= 0 && col < w && row >= 0 && row < h && data[row * w + col] > 0.55) hits++;
          }
          return hits / 64;
        })
      );
      wornOverHair = share > (wornOverHair ? PENDANT_CLEAR : PENDANT_COVERED);
      return wornOverHair;
    };

    /** Whether a necklace is further from where it was than `share` of its pendant's size. */
    const hasMoved = (earlier, share, boxW, boxH) =>
      pendantsRef.current.some(({ x, y, size }, i) => {
        const was = earlier[i];
        if (!was) return true;
        const dx = ((x - was.x) / 100) * boxW;
        const dy = ((y - was.y) / 100) * boxH;
        return Math.hypot(dx, dy) > size * share;
      });

    const draw = (now) => {
      const media = mediaRef.current;
      const mediaW = media?.videoWidth || media?.naturalWidth || 0;
      const mediaH = media?.videoHeight || media?.naturalHeight || 0;
      const ready = live ? media?.readyState >= 2 : media?.complete;
      const boxW = canvas.clientWidth;
      const boxH = canvas.clientHeight;
      if (!ready || !mediaW || !boxW || !boxH) return;
      if (live && media.currentTime === drawnTime) return;
      drawnTime = media.currentTime;
      if (live) {
        if (hasMoved(pendantsBefore, 0.25, boxW, boxH)) movedAt = now;
        pendantsBefore = pendantsRef.current;
      }
      const maskKey = `${media.currentSrc}|${mediaW}x${mediaH}`;
      if (live ? now - maskAt >= maskInterval : maskKey !== maskedPhoto) {
        maskAt = now;
        maskedPhoto = maskKey;
        const startedAt = performance.now();
        updateMask(media, mediaW, mediaH);
        pendantsAtMask = pendantsRef.current;
        maskInterval = Math.min(
          1000,
          Math.max(LIVE_MASK_INTERVAL_MS, (performance.now() - startedAt) / LIVE_MASK_TIME_SHARE)
        );
      }
      const dpr = Math.min(live ? 1 : 2, window.devicePixelRatio || 1);
      const pxW = Math.round(boxW * dpr);
      const pxH = Math.round(boxH * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pxW, pxH);
      if (!hasMask) return;
      const t = getMediaTransform(mediaW, mediaH, boxW, boxH, live ? 'cover' : 'contain');
      const covered = isPendantCovered(t, boxW, boxH);
      canvas.dataset.necklace = covered ? 'over-hair' : 'under-hair';
      if (covered) return;
      // The mask is a moment old: while the wearer moves fast it no longer fits
      if (live && (now - movedAt < STEADY_MS || hasMoved(pendantsAtMask, 0.4, boxW, boxH))) return;
      // Only around the necklaces
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.beginPath();
      pendantsRef.current.forEach(({ x, y, size }) => {
        // Whole pixels, or the edge of the area shows as a faint line
        const left = Math.round((x / 100) * boxW - size * 3.2);
        const top = Math.round((y / 100) * boxH - size * 7);
        ctx.rect(left, top, Math.round(size * 6.4), Math.round(size * 12));
      });
      ctx.clip();
      ctx.setTransform(live ? -dpr : dpr, 0, 0, dpr, live ? pxW : 0, 0);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(mask, t.offsetX, t.offsetY, t.renderedW, t.renderedH);
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(media, t.offsetX, t.offsetY, t.renderedW, t.renderedH);
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    };

    const safeDraw = (now) => {
      try {
        draw(now);
        return true;
      } catch {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return false;
      }
    };

    let observer = null;
    let media = null;
    const redraw = () => !cancelled && safeDraw(performance.now());
    getHairSegmenter().then((found) => {
      segmenter = found;
      if (cancelled || !segmenter) return;
      if (live) {
        const tick = (now) => {
          if (!cancelled && safeDraw(now)) rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return;
      }
      media = mediaRef.current;
      redrawRef.current = redraw;
      redraw();
      media?.addEventListener('load', redraw);
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(redraw);
        observer.observe(canvas);
      }
    });

    return () => {
      cancelled = true;
      redrawRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      media?.removeEventListener('load', redraw);
      observer?.disconnect();
    };
  }, [mediaRef, mediaKey, live]);

  // A photo is only drawn again when a necklace moves
  const pendantsKey = pendants.map((p) => [p.x, p.y, p.size].map(Math.round).join()).join(';');
  useEffect(() => {
    redrawRef.current?.();
  }, [pendantsKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-layer="hair"
      className="pointer-events-none absolute inset-0 w-full h-full"
      style={{ zIndex }}
    />
  );
}
