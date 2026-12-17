import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  filterJewelleryPieces,
  getTryOnZoneForCategory,
} from '../data/jewellery';
import {
  FINGER_OPTIONS,
  computeFaceAnchors,
  computeHandAnchors,
  computeRing3DPose,
  getFaceLandmarker,
  getHandLandmarker,
  isFaceZone,
  isHandZone,
  smoothAnchors,
  smoothRingPose,
} from '../services/mediapipeTryOn';
import CategoryFilter from './CategoryFilter';
import JewelleryVisual from './JewelleryVisual';
import RingTryOnCanvas from './RingTryOnCanvas';

export default function TryOnStudio({
  mode, // 'camera' | 'capture' | 'upload' | 'try-on'
  isFullScreen = false,
  pieces = [],
  catalogLoading = false,
  apiError = '',
  onRetryCatalog,
  audienceOptions,
  subcategoriesByAudience,
  metalOptions = [],
  selectedAudience,
  selectedSubcategory,
  selectedMetal = 'All',
  searchQuery = '',
  onSelectAudience,
  onSelectSubcategory,
  onSelectMetal,
  onResetFilters,
  selectedPiece,
  onSelectPiece,
  uploadedImage,
  onRequestUpload,
  onClose,
}) {
  const videoRef = useRef(null);
  const imageRef = useRef(null);
  const streamRef = useRef(null);
  const stageRef = useRef(null);
  const ringCanvasRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const smoothedAnchorsRef = useRef(null);
  const smoothedRingPoseRef = useRef(null);

  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [snapshotUrl, setSnapshotUrl] = useState(null);
  const [autoTrack, setAutoTrack] = useState(true);
  const [selectedFinger, setSelectedFinger] = useState('ring');
  const [trackingStatus, setTrackingStatus] = useState('Standby');
  const [trackedAnchors, setTrackedAnchors] = useState(null);
  const [ringPose, setRingPose] = useState(null);
  const [activeImageUrl, setActiveImageUrl] = useState(null);

  const [manualOffset, setManualOffset] = useState({ x: 0, y: 0 });
  const [overlayPos, setOverlayPos] = useState(
    selectedPiece?.defaultPos || { x: 50, y: 58, scale: 1 }
  );
  const [scaleMultiplier, setScaleMultiplier] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const activeMode = uploadedImage
    ? 'upload'
    : snapshotUrl
    ? 'snapshot'
    : mode === 'camera' || mode === 'capture'
    ? mode
    : 'preview';

  const tryOnZone = useMemo(
    () =>
      selectedPiece?.tryOnZone ||
      getTryOnZoneForCategory(selectedPiece?.category || ''),
    [selectedPiece]
  );

  // Sync defaults when selectedPiece changes
  useEffect(() => {
    if (selectedPiece?.defaultPos) {
      setOverlayPos(selectedPiece.defaultPos);
      setManualOffset({ x: 0, y: 0 });
      setScaleMultiplier(1);
      setRotation(0);
      smoothedAnchorsRef.current = null;
      smoothedRingPoseRef.current = null;
      setTrackedAnchors(null);
      setRingPose(null);
    }
    setActiveImageUrl(selectedPiece?.primaryImageUrl || null);
  }, [selectedPiece]);

  // Reset ring pose smoothing when switching fingers
  useEffect(() => {
    smoothedRingPoseRef.current = null;
    setManualOffset({ x: 0, y: 0 });
  }, [selectedFinger]);

  const effectivePiece = useMemo(() => {
    if (!selectedPiece) return null;
    if (!activeImageUrl || activeImageUrl === selectedPiece.primaryImageUrl) {
      return selectedPiece;
    }
    return { ...selectedPiece, primaryImageUrl: activeImageUrl };
  }, [selectedPiece, activeImageUrl]);

  // Camera stream lifecycle
  useEffect(() => {
    const wantsCamera =
      (mode === 'camera' || mode === 'capture') && !uploadedImage && !snapshotUrl;
    if (!wantsCamera) {
      return undefined;
    }

    let cancelled = false;
    setCameraError('');
    setCameraReady(false);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Live camera is unavailable in this browser. Upload a portrait to try on jewellery.'
      );
      return undefined;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.onloadeddata = () => {
            if (!cancelled) {
              setCameraReady(true);
            }
          };
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError(
            'Camera access was declined or no camera was detected. Upload a photo instead.'
          );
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

  // MediaPipe live tracking loop for webcam video
  useEffect(() => {
    const isLiveVideo =
      (activeMode === 'camera' || activeMode === 'capture') &&
      cameraReady &&
      !cameraError;

    if (!autoTrack || !isLiveVideo || tryOnZone === 'manual') {
      if (!autoTrack) {
        setTrackingStatus('Manual Adjust Mode');
        setTrackedAnchors(null);
        setRingPose(null);
      } else if (tryOnZone === 'manual') {
        setTrackingStatus('Drag to Position');
        setTrackedAnchors(null);
        setRingPose(null);
      }
      return undefined;
    }

    let cancelled = false;
    let rafId = null;
    lastVideoTimeRef.current = -1;
    setTrackingStatus('Initializing MediaPipe…');

    async function startTracking() {
      try {
        const useHand = isHandZone(tryOnZone);
        const landmarker = useHand
          ? await getHandLandmarker('VIDEO')
          : await getFaceLandmarker('VIDEO');

        if (cancelled) return;
        setTrackingStatus(
          useHand
            ? 'Show hand in camera to auto-fit'
            : 'Center face in camera to auto-fit'
        );

        const tick = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const stage = stageRef.current;

          if (
            video &&
            stage &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.currentTime !== lastVideoTimeRef.current
          ) {
            lastVideoTimeRef.current = video.currentTime;
            const box = stage.getBoundingClientRect();
            const result = landmarker.detectForVideo(video, performance.now());

            let computed = null;
            if (useHand && result?.landmarks?.[0]) {
              if (tryOnZone === 'ring') {
                const handedness =
                  result?.handednesses?.[0]?.[0]?.categoryName || null;
                const rawPose = computeRing3DPose(result.landmarks[0], {
                  fingerId: selectedFinger,
                  handedness,
                  mediaEl: video,
                  mediaW: video.videoWidth,
                  mediaH: video.videoHeight,
                  boxW: box.width,
                  boxH: box.height,
                  mirrored: true,
                });
                if (rawPose) {
                  const smoothedPose = smoothRingPose(
                    smoothedRingPoseRef.current,
                    rawPose
                  );
                  smoothedRingPoseRef.current = smoothedPose;
                  setRingPose(smoothedPose);
                  setTrackingStatus(smoothedPose.trackedLabel);
                }
              } else {
                computed = computeHandAnchors(result.landmarks[0], tryOnZone, {
                  mediaW: video.videoWidth,
                  mediaH: video.videoHeight,
                  boxW: box.width,
                  boxH: box.height,
                  mirrored: true,
                });
              }
            } else if (!useHand && result?.faceLandmarks?.[0]) {
              computed = computeFaceAnchors(
                result.faceLandmarks[0],
                tryOnZone,
                {
                  mediaW: video.videoWidth,
                  mediaH: video.videoHeight,
                  boxW: box.width,
                  boxH: box.height,
                  mirrored: true,
                  category: selectedPiece?.category || '',
                }
              );
            }

            if (tryOnZone !== 'ring') {
              if (computed && computed.anchors?.length) {
                const smoothed = smoothAnchors(
                  smoothedAnchorsRef.current,
                  computed.anchors
                );
                smoothedAnchorsRef.current = smoothed;
                setTrackedAnchors(smoothed);
                setTrackingStatus(computed.trackedLabel);
              } else {
                setTrackingStatus(
                  useHand
                    ? 'Show hand in camera to auto-fit'
                    : 'Center face in camera to auto-fit'
                );
              }
            } else if (!result?.landmarks?.[0]) {
              setTrackingStatus('Show hand in camera to fit 3D ring');
            }
          }

          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
      } catch {
        if (!cancelled) {
          setTrackingStatus('MediaPipe offline · Manual Mode');
          setTrackedAnchors(null);
          setRingPose(null);
        }
      }
    }

    startTracking();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeMode, cameraReady, cameraError, autoTrack, tryOnZone, selectedPiece?.category, selectedFinger]);

  // MediaPipe static image detection for uploaded portrait or captured snapshot
  useEffect(() => {
    const displayImage = uploadedImage || snapshotUrl;
    if (!autoTrack || !displayImage || tryOnZone === 'manual') {
      if (!autoTrack) {
        setRingPose(null);
      }
      return undefined;
    }

    let cancelled = false;
    const imgEl = imageRef.current;
    if (!imgEl) return undefined;

    const runImageDetect = async () => {
      if (!imgEl.complete || imgEl.naturalWidth === 0 || !stageRef.current) return;
      try {
        setTrackingStatus('Detecting landmarks…');
        const useHand = isHandZone(tryOnZone);
        const landmarker = useHand
          ? await getHandLandmarker('IMAGE')
          : await getFaceLandmarker('IMAGE');
        if (cancelled) return;

        const box = stageRef.current.getBoundingClientRect();
        const result = landmarker.detect(imgEl);
        let computed = null;
        if (useHand && result?.landmarks?.[0]) {
          if (tryOnZone === 'ring') {
            const handedness =
              result?.handednesses?.[0]?.[0]?.categoryName || null;
            const pose = computeRing3DPose(result.landmarks[0], {
              fingerId: selectedFinger,
              handedness,
              mediaEl: imgEl,
              mediaW: imgEl.naturalWidth,
              mediaH: imgEl.naturalHeight,
              boxW: box.width,
              boxH: box.height,
              mirrored: false,
            });
            if (!cancelled) {
              if (pose) {
                setRingPose(pose);
                setTrackingStatus(pose.trackedLabel);
              } else {
                setRingPose(null);
                setTrackingStatus('No hand landmark found · Drag manually');
              }
            }
            return;
          }
          computed = computeHandAnchors(result.landmarks[0], tryOnZone, {
            mediaW: imgEl.naturalWidth,
            mediaH: imgEl.naturalHeight,
            boxW: box.width,
            boxH: box.height,
            mirrored: false,
          });
        } else if (!useHand && result?.faceLandmarks?.[0]) {
          computed = computeFaceAnchors(result.faceLandmarks[0], tryOnZone, {
            mediaW: imgEl.naturalWidth,
            mediaH: imgEl.naturalHeight,
            boxW: box.width,
            boxH: box.height,
            mirrored: false,
            category: selectedPiece?.category || '',
          });
        }

        if (!cancelled) {
          if (computed && computed.anchors?.length) {
            setTrackedAnchors(computed.anchors);
            setTrackingStatus(computed.trackedLabel);
          } else {
            setTrackedAnchors(null);
            setRingPose(null);
            setTrackingStatus('No landmark found · Drag manually');
          }
        }
      } catch {
        if (!cancelled) {
          setTrackingStatus('MediaPipe offline · Drag manually');
          setTrackedAnchors(null);
          setRingPose(null);
        }
      }
    };

    if (imgEl.complete && imgEl.naturalWidth > 0) {
      runImageDetect();
    } else {
      imgEl.onload = runImageDetect;
    }

    return () => {
      cancelled = true;
    };
  }, [uploadedImage, snapshotUrl, autoTrack, tryOnZone, selectedPiece?.category, selectedFinger]);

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

  const handleSaveComposite = () => {
    const stage = stageRef.current;
    const sourceEl = imageRef.current || videoRef.current;
    if (!stage || !sourceEl) return;

    const rect = stage.getBoundingClientRect();
    const outW = Math.max(1, Math.round(rect.width * (window.devicePixelRatio || 1)));
    const outH = Math.max(1, Math.round(rect.height * (window.devicePixelRatio || 1)));
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    const srcW = sourceEl.naturalWidth || sourceEl.videoWidth || outW;
    const srcH = sourceEl.naturalHeight || sourceEl.videoHeight || outH;
    const coverScale = Math.max(outW / srcW, outH / srcH);
    const drawW = srcW * coverScale;
    const drawH = srcH * coverScale;
    const drawX = (outW - drawW) / 2;
    const drawY = (outH - drawH) / 2;

    if (!displayImage) {
      ctx.save();
      ctx.translate(outW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(sourceEl, drawX, drawY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(sourceEl, drawX, drawY, drawW, drawH);
    }

    if (ringCanvasRef.current && tryOnZone === 'ring') {
      ctx.drawImage(ringCanvasRef.current, 0, 0, outW, outH);
    }

    const link = document.createElement('a');
    link.download = `dikshi-tryon-${selectedPiece?.itemCode || 'ring'}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
  };

  const handlePointerMove = (e) => {
    if (!isDragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const pointerX = Math.min(94, Math.max(6, ((e.clientX - rect.left) / rect.width) * 100));
    const pointerY = Math.min(94, Math.max(6, ((e.clientY - rect.top) / rect.height) * 100));

    if (autoTrack && tryOnZone === 'ring' && ringPose) {
      setManualOffset({
        x: pointerX - ringPose.xPct,
        y: pointerY - ringPose.yPct,
      });
    } else if (autoTrack && trackedAnchors?.length) {
      const primary = trackedAnchors[0];
      setManualOffset({
        x: pointerX - primary.x,
        y: pointerY - primary.y,
      });
    } else {
      setOverlayPos((prev) => ({ ...prev, x: pointerX, y: pointerY }));
    }
  };

  const wrapperClass = isFullScreen
    ? 'fixed inset-0 z-50 bg-[#050F21]/95 backdrop-blur-md flex flex-col'
    : 'max-w-[1360px] mx-auto px-5 sm:px-10 pt-4 sm:pt-5 pb-8';

  const displayImage = uploadedImage || snapshotUrl;
  const filteredPieces = filterJewelleryPieces(pieces, {
    audience: selectedAudience,
    category: selectedSubcategory,
    metal: selectedMetal,
    search: searchQuery,
  });

  // Render either live MediaPipe anchors (1 or 2 ears) or manual position fallback
  const activeOverlays =
    autoTrack && trackedAnchors?.length
      ? trackedAnchors.map((anchor) => ({
          key: anchor.key,
          x: anchor.x + manualOffset.x,
          y: anchor.y + manualOffset.y,
          scale: anchor.scale * scaleMultiplier,
          rotation: anchor.rotation + rotation,
          singleEarring: tryOnZone === 'earrings',
        }))
      : [
          {
            key: 'manual',
            x: overlayPos.x,
            y: overlayPos.y,
            scale: overlayPos.scale * scaleMultiplier,
            rotation,
            singleEarring: false,
          },
        ];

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
            MediaPipe AI tracks your face, ears, nose, neck, and hand landmarks automatically—or drag to fine-tune.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(isFaceZone(tryOnZone) || isHandZone(tryOnZone)) && (
            <button
              type="button"
              onClick={() => setAutoTrack((prev) => !prev)}
              className={`rounded-full px-4 py-2 text-xs font-semibold border transition ${
                autoTrack
                  ? 'bg-[#091933] text-gold-300 border-gold-400/60'
                  : isFullScreen
                  ? 'bg-white/10 text-white border-white/20'
                  : 'bg-white text-[#091933] border-[#091933]/20'
              }`}
            >
              {autoTrack ? 'MediaPipe AI: ON' : 'MediaPipe AI: OFF'}
            </button>
          )}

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

          {isFullScreen ? (
            <button
              type="button"
              onClick={onClose}
              className="gold-shimmer-btn rounded-full px-5 py-2 text-xs sm:text-sm font-semibold shadow-[0_0_20px_rgba(229,202,138,0.35)] hover:brightness-105 transition"
            >
              <span className="relative z-10">Exit Mirror</span>
            </button>
          ) : (
            onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-full px-4 py-2 text-xs sm:text-sm font-semibold border border-[#091933]/20 text-[#091933] bg-white hover:bg-ivory-200 transition"
              >
                ← Back to Collection
              </button>
            )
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
                ref={imageRef}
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

            {/* 3D Ring WebGL Renderer (with finger occlusion & lighting) OR 2D Tracked Overlay(s) */}
            {effectivePiece && tryOnZone === 'ring' ? (
              <RingTryOnCanvas
                piece={effectivePiece}
                ringPose={autoTrack ? ringPose : null}
                manualOffset={manualOffset}
                scaleMultiplier={scaleMultiplier}
                rotationOffset={rotation}
                fallbackPos={overlayPos}
                canvasRefExternal={ringCanvasRef}
                onPointerDown={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
              />
            ) : (
              effectivePiece &&
              activeOverlays.map((ov) => (
                <div
                  key={ov.key}
                  role="presentation"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  style={{
                    left: `${ov.x}%`,
                    top: `${ov.y}%`,
                    transform: `translate(-50%, -50%) scale(${ov.scale}) rotate(${ov.rotation}deg)`,
                  }}
                  className="absolute cursor-grab active:cursor-grabbing drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)] touch-none"
                  title="Drag to fine-tune position"
                >
                  <JewelleryVisual
                    piece={effectivePiece}
                    singleEarring={ov.singleEarring}
                    className={
                      ov.singleEarring
                        ? 'w-16 h-24 sm:w-20 sm:h-28 pointer-events-none'
                        : 'w-36 h-36 sm:w-44 sm:h-44 pointer-events-none'
                    }
                  />
                </div>
              ))
            )}

            {/* Top Overlay Badges */}
            <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-full bg-[#091933]/85 backdrop-blur px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-gold-300 border border-white/10">
                  <span className="w-2 h-2 rounded-full bg-gold-300 animate-pulse" />
                  {selectedPiece?.name}
                </span>

                {(cameraReady || displayImage) && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#050F21]/80 backdrop-blur px-3 py-1.5 text-[10.5px] font-medium text-emerald-300 border border-emerald-400/25">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    {trackingStatus}
                  </span>
                )}
              </div>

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
                    <>
                      <button
                        type="button"
                        onClick={handleSaveComposite}
                        className="gold-shimmer-btn rounded-full px-4 py-1.5 text-xs font-semibold shadow"
                      >
                        <span className="relative z-10">Save Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSnapshotUrl(null)}
                        className="rounded-full px-4 py-1.5 text-xs font-medium bg-[#091933]/90 text-white border border-white/20"
                      >
                        Retake
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Product Gallery Strip (when backend product has multiple images) */}
          {selectedPiece?.images?.length > 1 && (
            <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 mr-1 shrink-0">
                Angles:
              </span>
              {selectedPiece.images.map((img) => {
                const active = (activeImageUrl || selectedPiece.primaryImageUrl) === img.url;
                return (
                  <button
                    key={img.imageId}
                    type="button"
                    onClick={() => setActiveImageUrl(img.url)}
                    className={`w-12 h-12 rounded-lg overflow-hidden border transition shrink-0 bg-[#091933] ${
                      active ? 'border-gold-400 ring-2 ring-gold-300/40' : 'border-slate-300/50 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={img.url}
                      alt={selectedPiece.name}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-full h-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}

          {/* Fit Controls */}
          <div className="mt-4 rounded-2xl bg-[#091933] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4 border border-white/10">
            {tryOnZone === 'ring' && (
              <div className="flex flex-wrap items-center gap-1.5 w-full pb-3 border-b border-white/10">
                <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 mr-1.5 font-semibold">
                  Finger:
                </span>
                {FINGER_OPTIONS.map((f) => {
                  const isActive = selectedFinger === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFinger(f.id)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition border ${
                        isActive
                          ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                          : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                      }`}
                    >
                      <span className="relative z-10">{f.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <label className="flex items-center gap-3 text-xs sm:text-sm text-slate-200">
              <span>Size</span>
              <input
                type="range"
                min="0.5"
                max="1.8"
                step="0.05"
                value={scaleMultiplier}
                onChange={(e) => setScaleMultiplier(parseFloat(e.target.value))}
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
                setManualOffset({ x: 0, y: 0 });
                setScaleMultiplier(1);
                setRotation(0);
              }}
              className="text-xs font-medium text-gold-300 hover:text-gold-400 transition"
            >
              Reset Position
            </button>
          </div>

          {/* Selected Product Details Card */}
          {!isFullScreen && selectedPiece && (
            <div className="mt-4 rounded-2xl bg-[#091933] text-white p-4 border border-white/10 flex flex-wrap sm:flex-nowrap items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-[#050F21] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                <JewelleryVisual piece={effectivePiece} className="w-14 h-14" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-gold-300 font-semibold">
                    {selectedPiece.gender} · {selectedPiece.category} · {selectedPiece.metal || selectedPiece.metalType}
                  </span>
                  {selectedPiece.itemCode && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/10 text-gold-200">
                      {selectedPiece.itemCode}
                    </span>
                  )}
                </div>
                <p className="font-sans text-base font-bold text-white truncate mt-0.5">
                  {selectedPiece.name}
                </p>
                {selectedPiece.description && (
                  <p className="text-xs text-[#B7C3D7] line-clamp-2 mt-0.5">
                    {selectedPiece.description}
                  </p>
                )}
                {selectedPiece.primaryImageUrl && (
                  <p className="text-[10.5px] text-slate-400 mt-1">
                    Loaded from SQL Server image record · Transparent PNG ready for MediaPipe live try-on.
                  </p>
                )}
              </div>
            </div>
          )}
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
              includeAllAudience
              selectedAudience={selectedAudience}
              selectedSubcategory={selectedSubcategory}
              selectedMetal={selectedMetal}
              onSelectAudience={onSelectAudience}
              onSelectSubcategory={onSelectSubcategory}
              onSelectMetal={onSelectMetal}
              audienceOptions={audienceOptions}
              subcategoriesByAudience={subcategoriesByAudience}
              metalOptions={metalOptions}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3 overflow-y-auto pr-1">
            {catalogLoading && pieces.length === 0 ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  Loading jewellery catalogue…
                </p>
                <p className="text-xs text-[#B7C3D7]">
                  Fetching products and images from SQL Server API.
                </p>
              </div>
            ) : apiError && pieces.length === 0 ? (
              <div className="rounded-xl bg-white/[0.04] border border-rose-400/30 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  Backend API Unavailable
                </p>
                <p className="text-xs text-rose-200 mb-3">{apiError}</p>
                {onRetryCatalog && (
                  <button
                    type="button"
                    onClick={onRetryCatalog}
                    className="rounded-full px-4 py-1.5 text-xs font-semibold bg-gold-400/20 border border-gold-300 text-gold-200 hover:bg-gold-400/30 transition"
                  >
                    Retry Connection
                  </button>
                )}
              </div>
            ) : filteredPieces.length === 0 ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  No matching jewellery found
                </p>
                <p className="text-xs text-[#B7C3D7] mb-3">
                  Try clearing your search or adjusting category or metal filters.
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
                    <div className="w-14 h-14 rounded-lg bg-[#050F21] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                      <JewelleryVisual piece={piece} className="w-12 h-12" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] uppercase tracking-[0.14em] text-gold-300">
                        {piece.category}
                      </span>
                      <p className="text-sm font-semibold text-white truncate">{piece.name}</p>
                      <p className="text-xs text-[#B7C3D7] truncate">{piece.karat}</p>
                      {piece.price && (
                        <p className="text-xs font-medium text-gold-300 mt-1">{piece.price}</p>
                      )}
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
