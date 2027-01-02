import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { resolveImageUrl } from '../services/api';
import { drawMaangTikka } from '../services/headSurfaceService';
import { splitMaangTikkaImage } from '../services/maangTikkaService';

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// undefined = still loading, null = the photo can't be split
function useTikkaParts(piece) {
  const url =
    piece?.primaryImageUrl ||
    (piece?.images || []).map((img) => img?.url || resolveImageUrl(img?.imagePath)).find(Boolean) ||
    null;
  const [state, setState] = useState({ url: null, parts: undefined });
  useEffect(() => {
    let cancelled = false;
    splitMaangTikkaImage(url)
      .then((split) =>
        split ? Promise.all([loadImage(split.chainUrl), loadImage(split.pendantUrl)]) : null
      )
      .then((images) => {
        if (cancelled) return;
        const [chain, pendant] = images || [];
        setState({ url, parts: chain && pendant ? { chain, pendant } : null });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);
  if (!url) return null;
  return state.url === url ? state.parts : undefined;
}

/**
 * Maang tikka worn on a tracked head: the pendant lies on the forehead and the chain follows
 * the curve of the head along the parting. Shows `fallback` when the photo can't be split.
 */
export default function MaangTikkaOverlay({
  piece,
  head,
  x,
  y,
  sizeMultiplier = 1,
  rotation = 0,
  opacity = 1,
  zIndex,
  shadowOffsetX = 0.35,
  onPointerDown,
  fallback,
}) {
  const parts = useTikkaParts(piece);
  const canvasRef = useRef(null);

  // Redraw with every tracked pose
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !parts) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.round(width * dpr);
    const pxH = Math.round(height * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxW, pxH);
    ctx.setTransform(dpr, 0, 0, dpr, (x / 100) * pxW, (y / 100) * pxH);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.imageSmoothingQuality = 'high';
    drawMaangTikka(ctx, {
      ...parts,
      frame: head,
      unitPx: (head.unitPct / 100) * width,
      sizeMultiplier,
    });
  });

  if (parts === undefined) return null;
  if (parts === null) return fallback;
  const unitPct = head.unitPct;
  return (
    <>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={piece?.name || 'Maang Tikka'}
        className="pointer-events-none absolute inset-0 w-full h-full"
        style={{
          zIndex,
          opacity,
          filter: `drop-shadow(0 0.8px 1.1px rgba(24,14,7,0.55)) drop-shadow(${shadowOffsetX.toFixed(1)}px 1.6px 2.6px rgba(28,16,8,0.28))`,
        }}
      />
      <div
        role="presentation"
        title={`Drag to fine-tune ${piece?.name}`}
        onPointerDown={onPointerDown}
        className="pointer-events-auto absolute cursor-grab active:cursor-grabbing touch-none"
        style={{
          left: `${x}%`,
          top: `${y}%`,
          width: `${unitPct * 4}%`,
          aspectRatio: '1 / 1.4',
          transform: 'translate(-50%, -20%)',
          zIndex,
        }}
      />
    </>
  );
}
