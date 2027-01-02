import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { resolveImageUrl } from '../services/api';
import { drawMaangTikka, getMaangTikkaBounds } from '../services/headSurfaceService';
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
    const stage = canvas.offsetParent;
    const stageW = stage?.clientWidth;
    const stageH = stage?.clientHeight;
    if (!stageW || !stageH) return;
    const turn = (rotation * Math.PI) / 180;
    const look = { ...parts, frame: head, unitPx: (head.unitPct / 100) * stageW, sizeMultiplier };
    const joinX = (x / 100) * stageW;
    const joinY = (y / 100) * stageH;
    // Only as large as the jewel: shadows on a canvas the size of the screen slow the camera down
    const box = getMaangTikkaBounds({ ...look, rotation: turn });
    const left = Math.floor(Math.max(0, joinX + box.left));
    const top = Math.floor(Math.max(0, joinY + box.top));
    const width = Math.ceil((Math.min(stageW, joinX + box.right) - left) / 32) * 32;
    const height = Math.ceil((Math.min(stageH, joinY + box.bottom) - top) / 32) * 32;
    if (!(width > 0 && height > 0)) {
      canvas.width = 0;
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.round(width * dpr);
    const pxH = Math.round(height * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxW, pxH);
    ctx.setTransform(dpr, 0, 0, dpr, (joinX - left) * dpr, (joinY - top) * dpr);
    ctx.rotate(turn);
    ctx.imageSmoothingQuality = 'high';
    drawMaangTikka(ctx, look);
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
        className="pointer-events-none absolute max-w-none"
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
