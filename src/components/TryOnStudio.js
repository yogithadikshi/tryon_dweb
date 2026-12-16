import React, { useEffect, useRef, useState } from 'react';
import {
  JEWELLERY_COLLECTION,
  filterJewelleryPieces,
} from '../data/jewellery';
import CategoryFilter from './CategoryFilter';

export default function TryOnStudio({
  mode, // 'camera' | 'capture' | 'upload' | 'try-on'
  isFullScreen = false,
  selectedAudience,
  selectedSubcategory,
  selectedMetal = 'All',
  searchQuery = '',
  onSelectAudience,
  onSelectSubcategory,
  onResetFilters,
  selectedPiece,
  onSelectPiece,
  uploadedImage,
  onRequestUpload,
  onClose,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const stageRef = useRef(null);

  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [snapshotUrl, setSnapshotUrl] = useState(null);
  const [overlayPos, setOverlayPos] = useState(
    selectedPiece?.defaultPos || { x: 50, y: 58, scale: 1 }
  );
  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const activeMode = uploadedImage
    ? 'upload'
    : snapshotUrl
    ? 'snapshot'
    : mode === 'camera' || mode === 'capture'
    ? mode
    : 'preview';

  useEffect(() => {
    if (selectedPiece?.defaultPos) {
      setOverlayPos(selectedPiece.defaultPos);
      setRotation(0);
    }
  }, [selectedPiece]);

  useEffect(() => {
    const wantsCamera = (mode === 'camera' || mode === 'capture') && !uploadedImage && !snapshotUrl;
    if (!wantsCamera) {
      return undefined;
    }

    let cancelled = false;
    setCameraError('');
    setCameraReady(false);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera is unavailable in this browser. Upload a portrait to try on jewellery.');
      return undefined;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setCameraReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Camera access was declined or no camera was detected. Upload a photo instead.');
        }
      });

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [mode, uploadedImage, snapshotUrl]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !cameraReady) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setSnapshotUrl(canvas.toDataURL('image/png'));
  };

  const handlePointerMove = (e) => {
    if (!isDragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = Math.min(92, Math.max(8, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(92, Math.max(8, ((e.clientY - rect.top) / rect.height) * 100));
    setOverlayPos((prev) => ({ ...prev, x, y }));
  };

  const wrapperClass = isFullScreen
    ? 'fixed inset-0 z-50 bg-[#050F21]/95 backdrop-blur-md flex flex-col'
    : 'max-w-[1360px] mx-auto px-5 sm:px-10 pt-4 sm:pt-5 pb-8';

  const displayImage = uploadedImage || snapshotUrl;
  const filteredPieces = filterJewelleryPieces(JEWELLERY_COLLECTION, {
    audience: selectedAudience,
    category: selectedSubcategory,
    metal: selectedMetal,
    search: searchQuery,
  });

  return (
    <div className={wrapperClass}>
      {/* Header Bar inside Studio */}
      <div
        className={`flex flex-wrap items-center justify-between gap-4 ${
          isFullScreen ? 'px-6 sm:px-10 py-4 border-b border-white/10 bg-[#091933]' : 'mb-4'
        }`}
      >
        <div>
          <h1
            className={`font-sans text-[26px] sm:text-[34px] font-bold tracking-[-0.02em] leading-tight ${
              isFullScreen ? 'text-white' : 'text-[#091933]'
            }`}
          >
            <span>Virtual </span>
            <span className="font-bold gold-shimmer-text bg-clip-text text-transparent pr-1">
              {isFullScreen ? 'Mirror Studio' : 'Try-On Atelier'}
            </span>
          </h1>
          <p className={`text-xs sm:text-sm mt-1 ${isFullScreen ? 'text-slate-300' : 'text-slate-600'}`}>
            Drag the selected piece onto your portrait or live mirror, then fine-tune scale and angle.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onRequestUpload}
            className={`rounded-full px-5 py-2 text-xs sm:text-sm font-medium border transition ${
              isFullScreen
                ? 'border-white/20 text-white bg-white/5 hover:bg-white/10'
                : 'border-[#091933]/20 text-[#091933] bg-white hover:bg-ivory-200'
            }`}
          >
            Upload Portrait
          </button>
          {isFullScreen && (
            <button
              type="button"
              onClick={onClose}
              className="gold-shimmer-btn rounded-full px-5 py-2 text-xs sm:text-sm font-semibold shadow-[0_0_20px_rgba(229,202,138,0.35)] hover:brightness-105 transition"
            >
              <span className="relative z-10">Exit Mirror</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-12 gap-6 ${
          isFullScreen ? 'flex-1 p-5 sm:p-8 overflow-y-auto' : ''
        }`}
      >
        {/* Mirror Viewport */}
        <div className="lg:col-span-8 flex flex-col">
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            onPointerUp={() => setIsDragging(false)}
            onPointerLeave={() => setIsDragging(false)}
            className="relative w-full aspect-[16/10] min-h-[340px] rounded-[22px] overflow-hidden mirror-radial-bg border border-[#1E3B6E]/65 shadow-[0_24px_65px_rgba(9,25,51,0.28)] select-none"
          >
            {/* Background Portrait / Camera Stream / Silhouette */}
            {displayImage ? (
              <img
                src={displayImage}
                alt="Uploaded portrait for jewellery try-on"
                className="w-full h-full object-cover"
              />
            ) : (activeMode === 'camera' || activeMode === 'capture') && !cameraError ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover -scale-x-100"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-center px-6">
                <div className="w-40 h-40 rounded-full border border-dashed border-white/15 flex items-center justify-center mb-5">
                  <svg viewBox="0 0 120 120" className="w-24 h-24 text-white/25" fill="none" aria-hidden="true">
                    <circle cx="60" cy="40" r="18" stroke="currentColor" strokeWidth="2" />
                    <path d="M26 102 C28 76, 92 76, 94 102" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </div>
                <p className="font-sans text-xl font-semibold text-white mb-2">
                  {cameraError ? 'Camera Unavailable' : 'Portrait Mirror Ready'}
                </p>
                <p className="text-sm text-[#B7C3D7] max-w-md mb-5">
                  {cameraError ||
                    'Preview jewellery directly on the mirror canvas, upload a portrait photo, or switch to live camera.'}
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={onRequestUpload}
                    className="gold-shimmer-btn rounded-full px-6 py-2.5 text-sm font-semibold shadow-[0_0_22px_rgba(229,202,138,0.35)]"
                  >
                    <span className="relative z-10">Upload Photo</span>
                  </button>
                </div>
              </div>
            )}

            {/* Draggable Jewellery Overlay */}
            {selectedPiece && (
              <div
                role="presentation"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                style={{
                  left: `${overlayPos.x}%`,
                  top: `${overlayPos.y}%`,
                  transform: `translate(-50%, -50%) scale(${overlayPos.scale}) rotate(${rotation}deg)`,
                }}
                className="absolute cursor-grab active:cursor-grabbing drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)] touch-none"
                title="Drag to position"
              >
                {selectedPiece.renderSvg('w-36 h-36 sm:w-44 sm:h-44 pointer-events-none')}
              </div>
            )}

            {/* Top Overlay Badge */}
            <div className="absolute top-4 left-4 right-4 flex items-center justify-between pointer-events-none">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#091933]/85 backdrop-blur px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-gold-300 border border-white/10">
                <span className="w-2 h-2 rounded-full bg-gold-300 animate-pulse" />
                {selectedPiece?.name}
              </span>

              {(cameraReady || snapshotUrl) && (
                <div className="pointer-events-auto flex items-center gap-2">
                  {!snapshotUrl ? (
                    <button
                      type="button"
                      onClick={handleCaptureFrame}
                      className="gold-shimmer-btn rounded-full px-4 py-1.5 text-xs font-semibold shadow"
                    >
                      <span className="relative z-10">Capture Snapshot</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSnapshotUrl(null)}
                      className="rounded-full px-4 py-1.5 text-xs font-medium bg-[#091933]/90 text-white border border-white/20"
                    >
                      Retake
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Fit Controls */}
          <div className="mt-4 rounded-2xl bg-[#091933] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4 border border-white/10">
            <label className="flex items-center gap-3 text-xs sm:text-sm text-slate-200">
              <span>Size</span>
              <input
                type="range"
                min="0.5"
                max="1.8"
                step="0.05"
                value={overlayPos.scale}
                onChange={(e) =>
                  setOverlayPos((prev) => ({ ...prev, scale: parseFloat(e.target.value) }))
                }
                className="accent-[#D4AF63]"
              />
            </label>

            <label className="flex items-center gap-3 text-xs sm:text-sm text-slate-200">
              <span>Angle</span>
              <input
                type="range"
                min="-35"
                max="35"
                step="1"
                value={rotation}
                onChange={(e) => setRotation(parseInt(e.target.value, 10))}
                className="accent-[#D4AF63]"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setOverlayPos(selectedPiece?.defaultPos || { x: 50, y: 58, scale: 1 });
                setRotation(0);
              }}
              className="text-xs font-medium text-gold-300 hover:text-gold-400 transition"
            >
              Reset Position
            </button>
          </div>
        </div>

        {/* Collection Picker Sidebar */}
        <div className="lg:col-span-4 rounded-[22px] bg-[#091933] text-white p-5 sm:p-6 border border-white/10 shadow-lg flex flex-col max-h-[620px]">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="font-sans text-xl font-bold tracking-[-0.01em]">Collection Pieces</h2>
            <span className="text-[11px] uppercase tracking-[0.16em] text-gold-300">
              {filteredPieces.length} Pieces
            </span>
          </div>

          <div className="mb-4">
            <CategoryFilter
              compact
              selectedAudience={selectedAudience}
              selectedSubcategory={selectedSubcategory}
              onSelectAudience={onSelectAudience}
              onSelectSubcategory={onSelectSubcategory}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3 overflow-y-auto pr-1">
            {filteredPieces.length === 0 ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  No matching jewellery found
                </p>
                <p className="text-xs text-[#B7C3D7] mb-3">
                  Try clearing your search or adjusting Gender, Category, or Metal filters.
                </p>
                {onResetFilters && (
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="rounded-full px-4 py-1.5 text-xs font-semibold bg-gold-400/20 border border-gold-300 text-gold-200 hover:bg-gold-400/30 transition"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              filteredPieces.map((piece) => {
                const isSelected = selectedPiece?.id === piece.id;
                return (
                  <button
                    key={piece.id}
                    type="button"
                    onClick={() => onSelectPiece(piece)}
                    className={`flex items-center gap-3.5 p-3 rounded-xl text-left border transition ${
                      isSelected
                        ? 'bg-[#102A52] border-gold-300/75 shadow-[0_0_22px_rgba(229,202,138,0.20)]'
                        : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-lg bg-[#050F21] border border-white/10 flex items-center justify-center shrink-0">
                      {piece.renderSvg('w-12 h-12')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] uppercase tracking-[0.14em] text-gold-300">
                        {piece.category}
                      </span>
                      <p className="text-sm font-semibold text-white truncate">{piece.name}</p>
                      <p className="text-xs text-[#B7C3D7] truncate">{piece.karat}</p>
                      <p className="text-xs font-medium text-gold-300 mt-1">{piece.price}</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
