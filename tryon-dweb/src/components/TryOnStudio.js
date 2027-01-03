import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUDIENCE_CATEGORIES,
  filterJewelleryPieces,
} from '../data/jewellery';
import {
  EARRING_PLACEMENTS,
  STACK_ALIGN_RANGE,
  STACK_BASE_RANGE,
  STACK_COUNTS,
  STACK_GAP_RANGE,
  getDefaultEarringPlacement,
  normalizeEarringStack,
  supportsEarringPlacement,
} from '../data/earringPlacements';
import { resolveEarringPlacementAnchors } from '../services/earringPlacementService';
import {
  FINGER_OPTIONS,
  getFaceFinder,
  getFaceLandmarker,
  getHandLandmarker,
  getPoseLandmarker,
  setTrackedSubjects,
  createHandednessStabilizer,
  smoothAnchors,
  smoothBraceletPose,
  createWristMotionPredictor,
  smoothRingPose,
} from '../services/mediapipeTryOn';
import {
  canPlaceNecklaceOnBody,
  computePlacements,
  describePlacements,
  getDetectionNeeds,
  getNeckTierRank,
  getPieceWearSlot,
  getPieceZone,
  isTrackableZone,
} from '../services/placementEngine';
import {
  analysisInRegion,
  analyzePortrait,
  cropPhoto,
  findPeople,
  fromRegion,
  regionAround,
  getCloseUpRegion,
} from '../services/portraitAnalysisService';
import {
  MAX_LIVE_PEOPLE,
  buildPeople,
  choosePrimaryPerson,
  createSubjectTracker,
  hasLandmarks,
  measureHand,
  pickSubjectHands,
} from '../services/subjectTracker';
import { getMediaTransform } from '../services/mediaTransform';
import { renderTryOnPhoto } from '../services/saveTryOnService';
import { resolveImageUrl } from '../services/api';
import { drapeNecklaceImage } from '../services/necklaceDrapeService';
import JewelleryVisual from './JewelleryVisual';
import MaangTikkaOverlay from './MaangTikkaOverlay';
import CameraDenoiseCanvas from './CameraDenoiseCanvas';
import RingTryOnCanvas from './RingTryOnCanvas';
import StudioCollectionPanel from './StudioCollectionPanel';
import StudioToolbar, { StudioIcon, ToolButton } from './StudioToolbar';
import { isBanglePiece } from '../services/bangleAssetService';

// Serialize physical camera open/close across React StrictMode double-mounts and rapid view switches
let cameraAcquisitionChain = Promise.resolve();

// Hold the last good pose this many frames so brief tracking gaps (e.g. an edge-on hand) don't blink
const HAND_HOLD_FRAMES = 10;
// Frames the number of people must stay the same before the models look for just that many
const SAME_PEOPLE_FRAMES = 15;
const LOST_PEOPLE_FRAMES = 15;
// Looking for more people may take at most about this share of the time
const FIND_FACES_INTERVAL_MS = 500;
const FIND_FACES_TIME_SHARE = 0.05;
// A wearer whose face is narrower than this share of the frame is followed in a zoomed area
const ZOOM_BELOW = 0.1;
const ZOOM_SIDE = 640;
// How often bodies are read only to tell whose hand is whose
const BODY_CHECK_MS = 500;
const BODY_CHECK_CROWD_MS = 150;
const MAX_LIVE_HANDS = 4;
// With the wearer out of sight this long, nothing is shown
const WEARER_GONE_MS = 600;

/** Where to put a person's number: above the head, in percent of the stage. */
function getMarkerPosition(head, { mediaW, mediaH, boxW, boxH, mirrored, objectFit }) {
  const t = getMediaTransform(mediaW, mediaH, boxW, boxH, objectFit);
  const x = ((head.x * t.scale + t.offsetX) / boxW) * 100;
  const y = (((head.y - head.size * 1.15) * t.scale + t.offsetY) / boxH) * 100;
  const headY = ((head.y * t.scale + t.offsetY) / boxH) * 100;
  const px = mirrored ? 100 - x : x;
  if (px < 0 || px > 100 || headY < 0 || headY > 100) return { x: null, y: null };
  return { x: px, y: Math.max(13, y) };
}

// Room for a floating panel beside the person, and for one on each side
const isWideScreen = () => window.innerWidth >= 1024;
const fitsBothPanels = () => window.innerWidth >= 1280;

// Men's jewellery is only for men and women's only for women
function isPieceForWearer(piece, wearer) {
  return !wearer || !piece?.audience || piece.audience === wearer;
}

async function loadPhoto(url) {
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
  return img;
}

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
  showEarSubcategories = false,
  earSubcategories,
  selectedEarSubcategoryId = null,
  onSelectEarSubcategory,
  earSubcategoriesLoading = false,
  earSubcategoriesError = '',
  onRetryEarSubcategories,
  subCategoryProducts = null,
  subCategoryProductsLoading = false,
  subCategoryProductsError = '',
  onRetrySubCategoryProducts,
  selectedPiece,
  onSelectPiece,
  uploadedImage,
  onRequestUpload,
  onClearUpload,
  onClose,
}) {
  const videoRef = useRef(null);
  const imageRef = useRef(null);
  const streamRef = useRef(null);
  const stageRef = useRef(null);
  const ringCanvasRef = useRef(null);
  const braceletCanvasRef = useRef(null);
  const denoiseCanvasRef = useRef(null);
  const lastVideoTimeRef = useRef(-1);
  const smoothedAnchorsByZoneRef = useRef({});
  const smoothedRingPoseRef = useRef(null);
  const smoothedBraceletsRef = useRef({});
  const missedHandFramesRef = useRef(0);
  const wristPredictorsRef = useRef(null);
  if (!wristPredictorsRef.current) {
    wristPredictorsRef.current = {
      left: createWristMotionPredictor(),
      right: createWristMotionPredictor(),
    };
  }
  const resetWristPredictors = () => {
    wristPredictorsRef.current.left.reset();
    wristPredictorsRef.current.right.reset();
  };
  const wristHandLostFramesRef = useRef(0);
  const lastNecklacePoseRef = useRef(null);
  const missedNecklacePoseFramesRef = useRef(0);
  const missedFramesByZoneRef = useRef({});
  const handednessRef = useRef(null);
  if (!handednessRef.current) handednessRef.current = createHandednessStabilizer();

  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [snapshotUrl, setSnapshotUrl] = useState(null);
  const [autoTrack, setAutoTrack] = useState(true);
  const [multiWear, setMultiWear] = useState(true);
  const [wornPieces, setWornPieces] = useState(() =>
    selectedPiece ? [selectedPiece] : []
  );
  const [pieceAdjustments, setPieceAdjustments] = useState({});
  const [selectedFinger, setSelectedFinger] = useState('ring');
  const [ringView, setRingView] = useState('front');
  const [braceletView, setBraceletView] = useState('front');
  const [bangleTurnDeg, setBangleTurnDeg] = useState(0);
  const [bangleSpinning, setBangleSpinning] = useState(false);
  const [selectedNoseSide, setSelectedNoseSide] = useState('auto'); // 'auto' | 'left' | 'right'
  const setTrackingStatus = () => {};
  const [trackedAnchorsByZone, setTrackedAnchorsByZone] = useState({});
  const [ringPose, setRingPose] = useState(null);
  const [braceletPoses, setBraceletPoses] = useState([]);
  const braceletPose = braceletPoses[0] || null;
  const [ankletPoses, setAnkletPoses] = useState([]);
  const smoothedAnkletsRef = useRef({});
  // Uploaded photos can be shown closer, so the jewellery is large enough to see
  const [closeUp, setCloseUp] = useState(true);
  const [photoView, setPhotoView] = useState(null); // { source, key, region, url }
  const photoRef = useRef({ source: null });
  // Who wears the jewellery when several people are in view
  const subjectTrackerRef = useRef(null);
  if (!subjectTrackerRef.current) subjectTrackerRef.current = createSubjectTracker();
  const [subjects, setSubjects] = useState(null); // { live, people, manual, paused }
  const [photoPick, setPhotoPick] = useState(null); // { source, id }
  const wearerInFrameRef = useRef(null);
  const snapshotWearerRef = useRef(null);
  // Set when the detection models can't load; pieces are then placed by hand
  const [trackingFailed, setTrackingFailed] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(isWideScreen);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [draggingPieceId, setDraggingPieceId] = useState(null);
  const [draggingAnchorKey, setDraggingAnchorKey] = useState(null);

  const activeMode = uploadedImage
    ? 'upload'
    : snapshotUrl
      ? 'snapshot'
      : mode === 'camera' || mode === 'capture'
        ? mode
        : 'preview';

  // Who is wearing the jewellery; null until the user picks Men or Women
  const wearer =
    selectedAudience && selectedAudience !== 'all'
      ? selectedAudience
      : selectedPiece?.audience || null;
  const wearerOptions = (audienceOptions?.length ? audienceOptions : AUDIENCE_CATEGORIES).filter(
    (option) => option.id !== 'all'
  );

  // The page behind must not scroll while the studio fills the screen
  useEffect(() => {
    const { style } = document.documentElement;
    const before = style.overflow;
    style.overflow = 'hidden';
    return () => {
      style.overflow = before;
    };
  }, []);

  // Switching between Men and Women takes off everything that belongs to the other one
  useEffect(() => {
    setWornPieces((prev) => {
      const allowed = prev.filter((p) => isPieceForWearer(p, wearer));
      return allowed.length === prev.length ? prev : allowed;
    });
  }, [wearer]);

  // Sync wornPieces when selectedPiece changes (keeps Necklace + Haram together line-by-line in Multi-Wear)
  useEffect(() => {
    if (!selectedPiece) return;
    const nextSlot = getPieceWearSlot(selectedPiece);
    setWornPieces((prev) => {
      if (!multiWear) {
        return [selectedPiece];
      }
      const existingIdx = prev.findIndex((p) => p.id === selectedPiece.id);
      if (existingIdx !== -1) {
        const next = [...prev];
        next[existingIdx] = selectedPiece;
        return next;
      }
      const sameSlotIdx = prev.findIndex((p) => getPieceWearSlot(p) === nextSlot);
      if (sameSlotIdx !== -1) {
        const next = [...prev];
        next[sameSlotIdx] = selectedPiece;
        return next;
      }
      return [...prev, selectedPiece];
    });
  }, [selectedPiece, multiWear]);

  const wornZones = useMemo(
    () => Array.from(new Set(wornPieces.map((p) => getPieceZone(p)))),
    [wornPieces]
  );
  const wornZonesKey = useMemo(
    () => [...wornZones].sort().join(','),
    [wornZones]
  );
  const wornCategoriesKey = useMemo(
    () =>
      wornPieces
        .map((p) => `${getPieceZone(p)}:${p.category || ''}`)
        .sort()
        .join('|'),
    [wornPieces]
  );

  const wornRingPiece = useMemo(
    () => wornPieces.find((p) => getPieceZone(p) === 'ring') || null,
    [wornPieces]
  );

  const wornBraceletPiece = useMemo(
    () => wornPieces.find((p) => getPieceZone(p) === 'bracelet') || null,
    [wornPieces]
  );
  const wornIsBangle = isBanglePiece(wornBraceletPiece);
  const wornIsBangleRef = useRef(false);
  wornIsBangleRef.current = wornIsBangle;

  const wornAnkletPiece = useMemo(
    () => wornPieces.find((p) => getPieceZone(p) === 'anklet') || null,
    [wornPieces]
  );

  const wornNosePiece = useMemo(
    () => wornPieces.find((p) => getPieceZone(p) === 'nosepin') || null,
    [wornPieces]
  );

  const getPiecePlacement = (piece) =>
    supportsEarringPlacement(piece)
      ? pieceAdjustments[piece.id]?.earringPlacement || getDefaultEarringPlacement(piece)
      : 'lobe';

  // The placement controls act on the selected earring, or on the first one worn
  const wornPlacementPiece =
    wornPieces.find((p) => p.id === selectedPiece?.id && supportsEarringPlacement(p)) ||
    wornPieces.find((p) => supportsEarringPlacement(p)) ||
    null;

  // Only placements above the lobe need the whole ear measured in the picture
  const analyzeEar = wornPieces.some((p) => getPiecePlacement(p) !== 'lobe');
  const analyzeEarRef = useRef(analyzeEar);
  analyzeEarRef.current = analyzeEar;

  const hasTrackableZone = useMemo(
    () => wornZones.some(isTrackableZone),
    [wornZones]
  );

  const getPieceAdj = (piece) => {
    if (!piece) {
      return {
        manualOffset: { x: 0, y: 0 },
        manualOffsetsByKey: {},
        overlayPos: { x: 50, y: 58, scale: 1 },
        scaleMultiplier: 1,
        rotation: 0,
        activeImageUrl: null,
      };
    }
    const saved = pieceAdjustments[piece.id] || {};
    return {
      manualOffset: saved.manualOffset || { x: 0, y: 0 },
      manualOffsetsByKey: saved.manualOffsetsByKey || {},
      overlayPos: saved.overlayPos || piece.defaultPos || { x: 50, y: 58, scale: 1 },
      scaleMultiplier: saved.scaleMultiplier ?? 1,
      rotation: saved.rotation ?? 0,
      activeImageUrl: saved.activeImageUrl ?? null,
    };
  };

  const updatePieceAdj = (pieceId, updater) => {
    if (!pieceId) return;
    setPieceAdjustments((prev) => {
      const current = prev[pieceId] || {};
      const patch = typeof updater === 'function' ? updater(current) : updater;
      return { ...prev, [pieceId]: { ...current, ...patch } };
    });
  };

  const activeAdj = getPieceAdj(selectedPiece);
  const activeImageUrl = activeAdj.activeImageUrl;
  const scaleMultiplier = activeAdj.scaleMultiplier;
  const rotation = activeAdj.rotation;

  // Pre-unwrap all chain/necklace product assets into drapeCache while studio opens
  // so clicking any chain switches immediately to the U-drape without showing raw studio photos.
  useEffect(() => {
    let cancelled = false;
    const chainUrls = (pieces || [])
      .filter((p) => getPieceZone(p) === 'necklace')
      .map(
        (p) =>
          p?.primaryImageUrl ||
          (p?.images || []).map((img) => img?.url || resolveImageUrl(img?.imagePath)).find(Boolean)
      )
      .filter(Boolean);

    if (chainUrls.length === 0) return undefined;

    const timer = window.setTimeout(async () => {
      for (const url of chainUrls) {
        if (cancelled) break;
        try {
          await drapeNecklaceImage(url);
        } catch {
          // ignore pre-warm failures
        }
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces]);

  const getEffectivePiece = (piece) => {
    if (!piece) return null;
    const imgUrl = pieceAdjustments[piece.id]?.activeImageUrl;
    if (!imgUrl || imgUrl === piece.primaryImageUrl) {
      return piece;
    }
    return { ...piece, primaryImageUrl: imgUrl };
  };

  // Reset ring pose smoothing when switching fingers or ring products
  useEffect(() => {
    smoothedRingPoseRef.current = null;
    if (wornRingPiece?.id) {
      updatePieceAdj(wornRingPiece.id, { manualOffset: { x: 0, y: 0 } });
    }
  }, [selectedFinger, wornRingPiece?.id]);

  useEffect(() => {
    setRingView('front');
  }, [wornRingPiece?.id]);

  useEffect(() => {
    smoothedBraceletsRef.current = {};
    resetWristPredictors();
    setBraceletView('front');
    setBangleTurnDeg(0);
    setBangleSpinning(false);
    if (wornBraceletPiece?.id) {
      updatePieceAdj(wornBraceletPiece.id, { manualOffset: { x: 0, y: 0 } });
    }
  }, [wornBraceletPiece?.id]);

  const handleToggleLayerPiece = (piece) => {
    if (!piece) return;
    const alreadyWorn = wornPieces.some((p) => p.id === piece.id);
    if (alreadyWorn) {
      handleRemoveWornPiece(piece);
      return;
    }
    if (!multiWear) {
      setMultiWear(true);
    }
    setWornPieces((prev) => {
      const pieceZone = getPieceZone(piece);
      if (pieceZone === 'ring' || pieceZone === 'bracelet') {
        // Only one 3D canvas renders per ring/bracelet slot; swap slot cleanly
        return [...prev.filter((p) => getPieceZone(p) !== pieceZone), piece];
      }
      return [...prev, piece];
    });
    onSelectPiece?.(piece);
  };

  const handleRemoveWornPiece = (pieceToRemove) => {
    if (!pieceToRemove) return;
    const zoneRemoved = getPieceZone(pieceToRemove);
    const remaining = wornPieces.filter((p) => p.id !== pieceToRemove.id);
    setWornPieces(remaining);
    if (selectedPiece?.id === pieceToRemove.id) {
      onSelectPiece?.(remaining[0] || null);
    }
    if (zoneRemoved === 'ring') {
      smoothedRingPoseRef.current = null;
      setRingPose(null);
    }
    if (zoneRemoved === 'bracelet') {
      smoothedBraceletsRef.current = {};
      resetWristPredictors();
      setBraceletPoses([]);
    }
  };

  const handleToggleMultiWear = () => {
    setMultiWear((prev) => {
      const next = !prev;
      if (!next && selectedPiece) {
        setWornPieces([selectedPiece]);
      }
      return next;
    });
  };

  // Camera stream lifecycle with progressive constraint fallback & clean hardware release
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
        'Live camera is unavailable in this browser context. Open on localhost/HTTPS or upload a portrait photo.'
      );
      return undefined;
    }

    const openCameraStream = async () => {
      // Yield one microtask so React StrictMode double-invocation cancels cleanly before touching hardware
      await Promise.resolve();
      if (cancelled) return null;

      const candidates = [
        {
          video: {
            facingMode: 'user',
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30, max: 60 },
          },
        },
        { video: { facingMode: 'user' } },
        { video: true },
      ];
      let lastErr = null;
      for (let i = 0; i < candidates.length; i++) {
        if (cancelled) return null;
        try {
          return await navigator.mediaDevices.getUserMedia(candidates[i]);
        } catch (err) {
          lastErr = err;
          const name = err?.name || '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
            throw err;
          }
        }
      }
      // If hardware camera was still releasing from a previous view, wait briefly and retry once
      if (lastErr?.name === 'NotReadableError' || lastErr?.name === 'TrackStartError') {
        await new Promise((r) => setTimeout(r, 320));
        if (!cancelled) {
          return navigator.mediaDevices.getUserMedia({ video: true });
        }
      }
      throw lastErr || new Error('Camera unavailable');
    };

    cameraAcquisitionChain = cameraAcquisitionChain
      .catch(() => { })
      .then(() => {
        if (cancelled) return null;
        return openCameraStream();
      })
      .then(async (stream) => {
        if (!stream) return;
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        // Optimize supported hardware camera controls (resolution, auto-exposure, white balance, focus)
        const videoTrack = stream.getVideoTracks?.()[0];
        if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
          try {
            const caps = typeof videoTrack.getCapabilities === 'function' ? videoTrack.getCapabilities() : {};
            const settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
            const nextConstraints = {};
            if (caps.width?.max && caps.height?.max && (settings.width || 0) < Math.min(1920, caps.width.max)) {
              nextConstraints.width = { ideal: Math.min(1920, caps.width.max) };
              nextConstraints.height = { ideal: Math.min(1080, caps.height.max) };
            }
            const adv = {};
            if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
              adv.exposureMode = 'continuous';
            }
            if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
              adv.whiteBalanceMode = 'continuous';
            }
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              adv.focusMode = 'continuous';
            }
            if (Object.keys(adv).length > 0) {
              nextConstraints.advanced = [adv];
            }
            if (Object.keys(nextConstraints).length > 0) {
              await videoTrack.applyConstraints(nextConstraints);
            }
          } catch {
            // Keep working with the stream defaults if the camera driver rejects optional constraints
          }
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (video) {
          const markReady = () => {
            if (!cancelled && (video.videoWidth > 0 || video.readyState >= 2)) {
              setCameraReady(true);
            }
          };
          video.muted = true;
          video.playsInline = true;
          video.disablePictureInPicture = true;
          video.onloadedmetadata = () => {
            video.play?.().catch(() => { });
            markReady();
          };
          video.onloadeddata = markReady;
          video.oncanplay = markReady;
          video.srcObject = stream;
          video.play?.().catch(() => { });
          if (video.readyState >= 2) {
            markReady();
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const name = err?.name || '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            setCameraError(
              'Camera permission was blocked. Allow camera access in your browser address bar, then click Retry Camera.'
            );
          } else if (name === 'NotReadableError' || name === 'TrackStartError') {
            setCameraError(
              'Camera is currently busy in another app or browser tab. Close the other camera app and click Retry Camera.'
            );
          } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            setCameraError(
              'No camera device was detected. Connect your webcam and click Retry Camera, or upload a photo instead.'
            );
          } else {
            setCameraError(
              'Could not start live camera. Click Retry Camera or upload a portrait photo instead.'
            );
          }
        }
      });

    const activeVideo = videoRef.current;
    return () => {
      cancelled = true;
      if (activeVideo && activeVideo.srcObject) {
        activeVideo.srcObject = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [mode, uploadedImage, snapshotUrl, cameraRetryKey]);

  // MediaPipe live tracking loop for webcam video (supports multiple worn ornaments simultaneously)
  useEffect(() => {
    const isLiveVideo =
      (activeMode === 'camera' || activeMode === 'capture') &&
      cameraReady &&
      !cameraError;

    if (!autoTrack || !isLiveVideo || !hasTrackableZone) {
      if (!autoTrack) {
        smoothedAnchorsByZoneRef.current = {};
        smoothedRingPoseRef.current = null;
        smoothedBraceletsRef.current = {};
        resetWristPredictors();
        setTrackedAnchorsByZone({});
        setRingPose(null);
        setBraceletPoses([]);
        setTrackingStatus('Manual Adjust Mode');
      } else if (wornZones.length > 0 && !hasTrackableZone) {
        smoothedAnchorsByZoneRef.current = {};
        smoothedRingPoseRef.current = null;
        smoothedBraceletsRef.current = {};
        resetWristPredictors();
        setTrackedAnchorsByZone({});
        setRingPose(null);
        setBraceletPoses([]);
        setTrackingStatus('Drag to Position');
      } else if (wornZones.length === 0) {
        setTrackedAnchorsByZone({});
        setRingPose(null);
        setBraceletPoses([]);
        setTrackingStatus('Select ornaments to try on');
      }
      return undefined;
    }

    let cancelled = false;
    let rafId = null;
    let lastFrameAt = null;
    const tracker = subjectTrackerRef.current;
    let peopleLimit = MAX_LIVE_PEOPLE;
    let handLimit = wornIsBangleRef.current ? 2 : 1;
    let sameCountFrames = 0;
    let lastCount = -1;
    let retryAt = 0;
    let switchingSubjects = false;
    let findFaces = null;
    let foundFacesAt = 0;
    let findFacesInterval = FIND_FACES_INTERVAL_MS;
    let zoom = null; // region of the frame the models look at; null = all of it
    let zoomCanvas = null;
    let bodies = null;
    let bodiesAt = -Infinity;
    let found = { status: 'searching', primary: null, people: [] };
    let wearerSeenAt = performance.now();
    let lastHand = null;
    let otherHandsUntil = 0;
    lastVideoTimeRef.current = -1;
    handednessRef.current.reset();
    smoothedAnchorsByZoneRef.current = {};
    missedFramesByZoneRef.current = {};
    setTrackingStatus('Initializing MediaPipe…');

    async function startTracking() {
      try {
        const activeZones = wornZonesKey ? wornZonesKey.split(',').filter(Boolean) : [];
        const needs = getDetectionNeeds(activeZones);
        const needsFace = needs.face;
        const needsHand = needs.hand;
        // Hands also need the body: it tells whose hand it is
        const needsPose = needs.body || needsHand;
        const everyFrame = needsFace || needs.body;

        await setTrackedSubjects(peopleLimit, handLimit);
        const [faceLandmarker, handLandmarker, poseLandmarker] = await Promise.all([
          needsFace ? getFaceLandmarker('VIDEO') : Promise.resolve(null),
          needsHand ? getHandLandmarker('VIDEO') : Promise.resolve(null),
          needsPose
            ? getPoseLandmarker('VIDEO').catch(() => null)
            : Promise.resolve(null),
        ]);

        if (cancelled) return;
        setTrackingStatus(
          activeZones.length > 1
            ? 'Show face, neck, or hand to auto-fit all ornaments'
            : needsHand
              ? 'Show hand in camera to auto-fit'
              : needs.fullBody
                ? 'Step back until your whole body is visible'
                : activeZones.includes('necklace')
                ? 'Show shoulders & neckline to auto-fit'
                : 'Center face in camera to auto-fit'
        );

        if (everyFrame) {
          getFaceFinder().then((finder) => {
            findFaces = finder;
          });
        }

        const lookFor = (people, hands) => {
          if (people === peopleLimit && hands === handLimit) return;
          peopleLimit = people;
          handLimit = hands;
          sameCountFrames = 0;
          switchingSubjects = true;
          setTrackedSubjects(people, hands)
            .catch(() => { })
            .finally(() => {
              switchingSubjects = false;
            });
        };

        // The models are fastest when told exactly how many people there are
        const updateLimits = (now, frameW) => {
          const measured = found.people.filter((p) => hasLandmarks(p.person));
          const count = measured.length;
          const minWearerHands = wornIsBangleRef.current ? 2 : 1;
          const hands =
            needsHand && (found.people.length > 1 || now < otherHandsUntil)
              ? MAX_LIVE_HANDS
              : minWearerHands;
          let people = peopleLimit;
          if (everyFrame) {
            sameCountFrames = count === lastCount ? sameCountFrames + 1 : 0;
            lastCount = count;
            const wearerMeasured = hasLandmarks(found.primary);
            if (peopleLimit === MAX_LIVE_PEOPLE) {
              if (count > 0 && wearerMeasured && sameCountFrames >= SAME_PEOPLE_FRAMES) people = count;
            } else if (
              (count < peopleLimit && sameCountFrames >= LOST_PEOPLE_FRAMES) ||
              (!wearerMeasured && count > 0) ||
              // Someone new is close enough to be measured too
              (now > retryAt &&
                !zoom &&
                found.people.some((p) => !hasLandmarks(p.person) && p.person.head.size > frameW * 0.08))
            ) {
              people = MAX_LIVE_PEOPLE;
              retryAt = now + 12000;
            }
          }
          lookFor(people, hands);
        };

        // Someone far away is too small for the models in the whole frame
        const updateZoom = (W, H) => {
          const head = found.primary?.head;
          if (!everyFrame || !head) {
            if (found.status !== 'tracking') zoom = null;
            return;
          }
          if (head.size > W * ZOOM_BELOW * 1.3) zoom = null;
          else if (zoom || (!hasLandmarks(found.primary) && head.size < W * ZOOM_BELOW)) {
            const fits =
              zoom &&
              Math.hypot(head.x - zoom.cx, head.y + head.size * 1.5 - zoom.cy) < head.size &&
              Math.abs(Math.log(head.size / zoom.head)) < 0.3;
            if (!fits) {
              const cy = head.y + head.size * 1.5;
              const side = head.size * (needs.fullBody ? 14 : 8);
              zoom = { ...regionAround(head.x, cy, side, W, H), cx: head.x, cy, head: head.size };
            }
          }
        };

        const getSource = (video) => {
          if (!zoom) return video;
          if (!zoomCanvas) zoomCanvas = document.createElement('canvas');
          const scale = ZOOM_SIDE / Math.max(zoom.w, zoom.h);
          const w = Math.round(zoom.w * scale);
          const h = Math.round(zoom.h * scale);
          if (zoomCanvas.width !== w || zoomCanvas.height !== h) {
            zoomCanvas.width = w;
            zoomCanvas.height = h;
          }
          zoomCanvas.getContext('2d').drawImage(video, zoom.x, zoom.y, zoom.w, zoom.h, 0, 0, w, h);
          return zoomCanvas;
        };

        let stageW = 0;
        let stageH = 0;
        const forgetPlacements = (keepHands) => {
          smoothedAnchorsByZoneRef.current = {};
          missedFramesByZoneRef.current = {};
          lastNecklacePoseRef.current = null;
          smoothedAnkletsRef.current = {};
          setTrackedAnchorsByZone((prev) => (Object.keys(prev).length ? {} : prev));
          setAnkletPoses((prev) => (prev.length ? [] : prev));
          if (keepHands) return;
          lastHand = null;
          handednessRef.current.reset();
          smoothedRingPoseRef.current = null;
          smoothedBraceletsRef.current = {};
          resetWristPredictors();
          wristHandLostFramesRef.current = 0;
          setRingPose(null);
          setBraceletPoses([]);
        };

        const tick = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const stage = stageRef.current;

          if (
            !switchingSubjects &&
            video &&
            stage &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.currentTime !== lastVideoTimeRef.current
          ) {
            lastVideoTimeRef.current = video.currentTime;
            const box = stage.getBoundingClientRect();
            if (box.width !== stageW || box.height !== stageH) {
              // Smoothing towards sizes from a different layout would leave the jewellery off
              stageW = box.width;
              stageH = box.height;
              smoothedAnchorsByZoneRef.current = {};
              smoothedAnkletsRef.current = {};
              lastNecklacePoseRef.current = null;
              smoothedRingPoseRef.current = null;
              smoothedBraceletsRef.current = {};
              resetWristPredictors();
            }
            const now = performance.now();
            const dtMs = lastFrameAt === null ? undefined : now - lastFrameAt;
            lastFrameAt = now;
            const W = video.videoWidth;
            const H = video.videoHeight;
            const source = getSource(video);
            const inFrame = (list) =>
              zoom ? (list || []).map((lm) => fromRegion(lm, zoom, W, H)) : list || [];
            const faceResult = faceLandmarker
              ? faceLandmarker.detectForVideo(source, now)
              : null;
            const handResult = handLandmarker
              ? handLandmarker.detectForVideo(source, now)
              : null;
            const faces = inFrame(faceResult?.faceLandmarks);
            const hands = inFrame(handResult?.landmarks);
            let heads = [];
            if (findFaces && now - foundFacesAt > findFacesInterval) {
              foundFacesAt = now;
              try {
                const startedAt = performance.now();
                heads = findFaces(video, W, H);
                findFacesInterval = Math.min(
                  1400,
                  Math.max(
                    FIND_FACES_INTERVAL_MS,
                    (performance.now() - startedAt) / FIND_FACES_TIME_SHARE
                  )
                );
              } catch {
                findFaces = null;
              }
            }
            // Necklaces, and bracelets without a visible hand, are placed on the body itself
            const readBody =
              poseLandmarker &&
              (needs.body ||
                (needs.bodyFallback && !wornIsBangleRef.current && !hands.length) ||
                now - bodiesAt > (found.people.length > 1 ? BODY_CHECK_CROWD_MS : BODY_CHECK_MS));
            if (readBody) {
              bodies = inFrame(poseLandmarker.detectForVideo(source, now)?.landmarks);
              bodiesAt = now;
            }

            const previousWearer = found.primaryId ?? null;
            if (needsFace || readBody) {
              found = tracker.update(
                buildPeople(faces, bodies, W, H, { attachOnly: !readBody, heads }),
                { now, W, H, media: video }
              );
            }
            const { primary } = found;
            const measured = hasLandmarks(primary);
            if (measured) wearerSeenAt = now;
            wearerInFrameRef.current = primary
              ? { x: primary.head.x / W, y: primary.head.y / H, manual: found.manual }
              : null;
            updateLimits(now, W);
            updateZoom(W, H);

            // From here on only the wearer's own landmarks are used
            const everyone = found.people.map((p) => p.person);
            const handIndices = pickSubjectHands(hands, everyone, primary, W, H, lastHand);
            const handIndex = handIndices[0] ?? -1;
            if (hands.length && handIndex === -1) otherHandsUntil = now + 3000;
            const faceLm = primary?.face || null;
            const handLm = hands[handIndex] || null;
            const handList = handIndices.map((idx) => hands[idx]).filter(Boolean);
            const poseLm = (readBody && primary?.body) || null;

            if (found.primaryId !== previousWearer && previousWearer !== null) {
              forgetPlacements(false);
            } else if (
              !measured &&
              ((found.status !== 'tracking' && everyone.length > 0) || now - wearerSeenAt > WEARER_GONE_MS)
            ) {
              forgetPlacements(Boolean(handLm) || everyone.length === 0);
            }
            if (handLm) {
              const hand = measureHand(handLm, W, H);
              if (lastHand && Math.hypot(hand.x - lastHand.x, hand.y - lastHand.y) > lastHand.size * 1.6) {
                // The other hand: start there instead of gliding across
                smoothedRingPoseRef.current = null;
                if (!wornIsBangleRef.current) {
                  smoothedBraceletsRef.current = {};
                  resetWristPredictors();
                }
                handednessRef.current.reset();
              }
              lastHand = hand;
            } else if (missedHandFramesRef.current >= HAND_HOLD_FRAMES) {
              lastHand = null;
            }
            const handedness = handLm
              ? handednessRef.current.update(
                handResult?.handednesses?.[handIndex]?.[0]?.categoryName || null
              )
              : null;

            const handednessList = handIndices.map((idx, pos) =>
              pos === 0
                ? handedness
                : handResult?.handednesses?.[idx]?.[0]?.categoryName || null
            );

            const view = {
              mediaEl: video,
              mediaW: video.videoWidth,
              mediaH: video.videoHeight,
              boxW: box.width,
              boxH: box.height,
              mirrored: true,
              objectFit: 'cover',
            };
            const landmarks = {
              face: faceLm,
              hand: handLm,
              hands: handList,
              handedness,
              handednessList,
              body: poseLm,
            };
            const paused = found.status === 'paused' && now - wearerSeenAt > WEARER_GONE_MS;
            const showPicker =
              everyone.length > 1 || (paused && (found.manual || everyone.length > 0));
            setSubjects((prev) =>
              showPicker
                ? {
                    live: true,
                    manual: found.manual,
                    paused,
                    people: found.people.map(({ id, number, isPrimary, person }) => ({
                      id,
                      number,
                      isPrimary,
                      ...getMarkerPosition(person.head, view),
                    })),
                  }
                : prev && null
            );

            // A necklace keeps its last good body reading through short gaps
            landmarks.neckBody = poseLm;
            if (activeZones.includes('necklace')) {
              if (canPlaceNecklaceOnBody(landmarks, wornPieces, view)) {
                lastNecklacePoseRef.current = poseLm;
                missedNecklacePoseFramesRef.current = 0;
              } else if (
                lastNecklacePoseRef.current &&
                missedNecklacePoseFramesRef.current < 16
              ) {
                missedNecklacePoseFramesRef.current += 1;
                landmarks.neckBody = lastNecklacePoseRef.current;
              } else {
                lastNecklacePoseRef.current = null;
              }
            }

            // Bangles wait for an actual visible hand in camera; never draw on body pose guesses alone.
            // For flexible bracelets, hold the last hand pose briefly before considering a body wrist.
            const allowBodyWrist =
              !wornIsBangleRef.current && wristHandLostFramesRef.current >= HAND_HOLD_FRAMES;
            if (handLm) {
              wristHandLostFramesRef.current = 0;
              missedHandFramesRef.current = 0;
            } else if (!activeZones.includes('ring')) missedHandFramesRef.current += 1;
            if (handLm) wristHandLostFramesRef.current = 0;
            else if (!allowBodyWrist) wristHandLostFramesRef.current += 1;

            const placed = computePlacements(landmarks, wornPieces, view, {
              fingerId: selectedFinger,
              noseSide: selectedNoseSide,
              analyzeEar: analyzeEarRef.current,
              allowBodyWrist,
            });

            // Video only: steady the computed positions over time
            if (placed.ringPose) {
              missedHandFramesRef.current = 0;
              smoothedRingPoseRef.current = smoothRingPose(
                smoothedRingPoseRef.current,
                placed.ringPose,
                dtMs
              );
              setRingPose(smoothedRingPoseRef.current);
            } else if (activeZones.includes('ring')) {
              missedHandFramesRef.current += 1;
              if (missedHandFramesRef.current >= HAND_HOLD_FRAMES) {
                smoothedRingPoseRef.current = null;
                setRingPose(null);
              }
            }

            if (activeZones.includes('bracelet')) {
              const held = smoothedBraceletsRef.current;
              const next = {};
              const rawList = placed.braceletPoses || [];
              ['left', 'right'].forEach((side) => {
                const raw = rawList.find((p) => p.side === side);
                const before = held[side];
                if (raw) {
                  const smoothedB = smoothBraceletPose(before?.rawPose || null, raw, dtMs);
                  const predicted = wornIsBangleRef.current
                    ? wristPredictorsRef.current[side].update(smoothedB, dtMs)
                    : smoothedB;
                  next[side] = {
                    missed: 0,
                    rawPose: smoothedB,
                    pose: { ...predicted, side },
                  };
                } else if (before && before.missed < HAND_HOLD_FRAMES) {
                  next[side] = { ...before, missed: before.missed + 1 };
                } else {
                  wristPredictorsRef.current[side].reset();
                }
              });
              smoothedBraceletsRef.current = next;
              setBraceletPoses(Object.values(next).map((entry) => entry.pose));
            }

            if (activeZones.includes('anklet')) {
              const held = smoothedAnkletsRef.current;
              const next = {};
              ['left', 'right'].forEach((side) => {
                const raw = placed.ankletPoses.find((p) => p.side === side);
                const before = held[side];
                if (raw) {
                  next[side] = {
                    missed: 0,
                    pose: { ...smoothBraceletPose(before?.pose || null, raw, dtMs), side },
                  };
                } else if (before && before.missed < HAND_HOLD_FRAMES) {
                  next[side] = { ...before, missed: before.missed + 1 };
                }
              });
              smoothedAnkletsRef.current = next;
              setAnkletPoses(Object.values(next).map((entry) => entry.pose));
            }

            const nextAnchorsMap = { ...smoothedAnchorsByZoneRef.current };
            let anchorsChanged = false;
            const slots = new Set(
              wornPieces
                .filter((p) => !['ring', 'bracelet', 'anklet', 'manual'].includes(getPieceZone(p)))
                .map(getPieceWearSlot)
            );
            slots.forEach((slot) => {
              const anchors = placed.anchorsBySlot[slot];
              if (anchors) {
                missedFramesByZoneRef.current[slot] = 0;
                const smoothed = smoothAnchors(
                  smoothedAnchorsByZoneRef.current[slot],
                  anchors,
                  dtMs
                );
                smoothedAnchorsByZoneRef.current[slot] = smoothed;
                nextAnchorsMap[slot] = smoothed;
                anchorsChanged = true;
              } else {
                const missed = (missedFramesByZoneRef.current[slot] || 0) + 1;
                missedFramesByZoneRef.current[slot] = missed;
                if (missed >= 18 && nextAnchorsMap[slot]) {
                  delete smoothedAnchorsByZoneRef.current[slot];
                  delete nextAnchorsMap[slot];
                  anchorsChanged = true;
                }
              }
            });

            if (anchorsChanged) {
              setTrackedAnchorsByZone(nextAnchorsMap);
            }

            if (paused && !placed.labels.length && (found.manual || everyone.length > 0)) {
              setTrackingStatus('Paused · The wearer is not in view');
            } else if (placed.labels.length > 0) {
              setTrackingStatus(describePlacements(placed));
            } else {
              setTrackingStatus(
                activeZones.length === 1 && activeZones[0] === 'ring'
                  ? 'Show hand in camera to fit 3D ring'
                  : activeZones.length === 1 && activeZones[0] === 'bracelet'
                    ? wornIsBangleRef.current
                      ? 'Show hand in camera to fit 3D bangle'
                      : 'Show wrist in camera to fit 3D bracelet'
                    : needsHand && !needsFace
                      ? 'Show hand in camera to auto-fit'
                      : needs.fullBody && !needsFace
                      ? 'Step back until your whole body is visible'
                      : 'Center face or body in camera to auto-fit'
              );
            }
          }

          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
      } catch {
        if (!cancelled) {
          setTrackingStatus('MediaPipe offline · Manual Mode');
          setTrackedAnchorsByZone({});
          setRingPose(null);
        }
      }
    }

    startTracking();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, cameraReady, cameraError, autoTrack, hasTrackableZone, wornZonesKey, wornCategoriesKey, selectedFinger, selectedNoseSide]);

  // MediaPipe static image detection for uploaded portrait or captured snapshot
  useEffect(() => {
    const displayImage = uploadedImage || snapshotUrl;
    if (!autoTrack || !displayImage || !hasTrackableZone) {
      if (!autoTrack) {
        setAnkletPoses([]);
        setRingPose(null);
        setBraceletPoses([]);
        setTrackedAnchorsByZone({});
      }
      return undefined;
    }

    let cancelled = false;
    const imgEl = imageRef.current;
    if (!imgEl) return undefined;
    const isCancelled = () => cancelled;

    const runImageDetect = async () => {
      if (!imgEl.complete || imgEl.naturalWidth === 0 || !stageRef.current) return;
      try {
        setTrackingFailed(false);
        const activeZones = wornZonesKey ? wornZonesKey.split(',').filter(Boolean) : [];
        const needs = getDetectionNeeds(activeZones);
        if (photoRef.current.source !== displayImage) {
          photoRef.current = { source: displayImage, original: null, people: null, bySubject: {} };
        }
        const photo = photoRef.current;
        const shown = photoView?.source === displayImage ? photoView : null;

        // People and body parts are always measured in the original photo, never in the close-up
        const loadOriginal = async () => {
          if (!photo.original) photo.original = await loadPhoto(displayImage);
          return photo.original;
        };
        const peopleKey = `${needs.face || needs.body}|${needs.hand || needs.body || needs.fullBody}`;
        if (photo.peopleKey !== peopleKey) {
          setTrackingStatus('Analysing photo…');
          const people = await findPeople(shown ? await loadOriginal() : imgEl, needs, {
            previous: photo.people,
            isCancelled,
          });
          if (!people || cancelled) return;
          photo.people = people;
          photo.peopleKey = peopleKey;
        }
        const people = photo.people.list;
        const size = { W: photo.width || imgEl.naturalWidth, H: photo.height || imgEl.naturalHeight };
        if (!shown) {
          photo.width = size.W;
          photo.height = size.H;
        }
        const picked =
          photoPick?.source === displayImage ? people.find((p) => p.id === photoPick.id) : null;
        // A snapshot stays on the person who wore the jewellery in the camera
        const seenWearer = displayImage === snapshotUrl && !photoPick ? snapshotWearerRef.current : null;
        const fromCamera =
          seenWearer &&
          people.find(
            ({ head }) =>
              Math.hypot(head.x - seenWearer.x * size.W, head.y - seenWearer.y * size.H) < head.size
          );
        const showingHands = people.filter((p) => p.showsHand);
        const subject =
          picked ||
          fromCamera ||
          choosePrimaryPerson(showingHands.length ? showingHands : people, size.W);
        const subjectKey = subject?.id ?? 'none';
        const mine = photo.bySubject[subjectKey] || (photo.bySubject[subjectKey] = {});

        const done = mine.analysis?.done || {};
        if (['face', 'hand', 'body', 'fullBody'].some((part) => needs[part] && !done[part])) {
          setTrackingStatus('Analysing photo…');
          const analysis = await analyzePortrait(shown ? await loadOriginal() : imgEl, needs, {
            previous: mine.analysis,
            people,
            subject,
            isCancelled,
          });
          if (!analysis || cancelled) return;
          mine.analysis = analysis;
        }

        const box = stageRef.current.getBoundingClientRect();
        const region =
          closeUp && !mine.noCloseUp
            ? getCloseUpRegion(mine.analysis, activeZones, box.width / box.height, {
                longNecklace: wornPieces.some((p) => getPieceWearSlot(p) === 'necklace-haram'),
              })
            : null;
        const viewKey = region ? [region.x, region.y, region.w, region.h].join() : 'full';
        if (viewKey !== (shown?.key || 'full')) {
          let url = null;
          if (region) {
            url = await cropPhoto(await loadOriginal(), region);
            if (cancelled) {
              if (url) URL.revokeObjectURL(url);
              return;
            }
          }
          if (url || !region) {
            // Runs again once the new framing is on screen
            setPhotoView(url ? { source: displayImage, key: viewKey, region, url } : null);
            return;
          }
          mine.noCloseUp = true;
        }

        const seen = analysisInRegion(mine.analysis, shown?.region);
        const placed = computePlacements(
          {
            face: seen.faceLm,
            hand: seen.handLm,
            hands: seen.hands,
            handedness: seen.handedness,
            handednessList: seen.handednessList,
            body: seen.poseLm,
          },
          wornPieces,
          {
            mediaEl: imgEl,
            mediaW: imgEl.naturalWidth,
            mediaH: imgEl.naturalHeight,
            boxW: box.width,
            boxH: box.height,
            mirrored: false,
            objectFit: 'contain',
          },
          { fingerId: selectedFinger, noseSide: selectedNoseSide, analyzeEar }
        );

        if (!cancelled) {
          const { x = 0, y = 0, w = size.W, h = size.H } = shown?.region || {};
          setSubjects(
            people.length > 1
              ? {
                  live: false,
                  manual: Boolean(picked),
                  paused: false,
                  people: people.map(({ id, number, head }) => ({
                    id,
                    number,
                    isPrimary: id === subject?.id,
                    ...getMarkerPosition(
                      { x: head.x - x, y: head.y - y, size: head.size },
                      { mediaW: w, mediaH: h, boxW: box.width, boxH: box.height, objectFit: 'contain' }
                    ),
                  })),
                }
              : null
          );
          setRingPose(placed.ringPose);
          setBraceletPoses(
            placed.braceletPoses?.length
              ? placed.braceletPoses
              : placed.braceletPose
                ? [placed.braceletPose]
                : []
          );
          setAnkletPoses(placed.ankletPoses);
          setTrackedAnchorsByZone(placed.anchorsBySlot);
          const missing = placed.missingParts.join(' & ');
          setTrackingStatus(
            [describePlacements(placed), missing && `Can't see the ${missing} in this photo`]
              .filter(Boolean)
              .join(' · ')
          );
        }
      } catch {
        if (!cancelled) {
          setTrackingFailed(true);
          setTrackingStatus('MediaPipe offline · Drag manually');
          setTrackedAnchorsByZone({});
          setRingPose(null);
          setBraceletPoses([]);
        }
      }
    };

    if (imgEl.complete && imgEl.naturalWidth > 0) {
      runImageDetect();
    } else {
      imgEl.onload = runImageDetect;
    }

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (!cancelled && imgEl.complete && imgEl.naturalWidth > 0) {
          runImageDetect();
        }
      });
      resizeObserver.observe(stageRef.current);
    }

    return () => {
      cancelled = true;
      if (resizeObserver) resizeObserver.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadedImage, snapshotUrl, autoTrack, hasTrackableZone, wornZonesKey, wornCategoriesKey, selectedFinger, selectedNoseSide, analyzeEar, closeUp, photoView, photoPick]);

  // Free each close-up once it is no longer shown
  useEffect(() => {
    const url = photoView?.url;
    return url ? () => URL.revokeObjectURL(url) : undefined;
  }, [photoView]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !cameraReady) return;
    const denoised = denoiseCanvasRef.current;
    const source = denoised && denoised.width > 0 ? denoised : video;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || source.width || 960;
    canvas.height = video.videoHeight || source.height || 720;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    // The snapshot is mirrored
    const wearerAt = wearerInFrameRef.current;
    snapshotWearerRef.current = wearerAt && { ...wearerAt, x: 1 - wearerAt.x };
    setPhotoPick(null);
    setSnapshotUrl(canvas.toDataURL('image/png'));
  };

  const handleSaveComposite = async () => {
    const stage = stageRef.current;
    const denoised = denoiseCanvasRef.current;
    const sourceEl =
      imageRef.current || (denoised && denoised.width > 0 ? denoised : videoRef.current);
    if (!stage || !sourceEl) return;
    try {
      const url = await renderTryOnPhoto(
        stage,
        sourceEl,
        displayImage
          ? { mirrored: false, objectFit: 'contain' }
          : { mirrored: true, objectFit: 'cover' }
      );
      const link = document.createElement('a');
      link.download = `dikshi-tryon-${selectedPiece?.itemCode || 'look'}.png`;
      link.href = url;
      link.click();
    } catch {
      setTrackingStatus('Could not save the photo · Please try again');
    }
  };

  const getPlacedAnchors = (piece, anchors) =>
    supportsEarringPlacement(piece)
      ? resolveEarringPlacementAnchors(
          anchors,
          getPiecePlacement(piece),
          pieceAdjustments[piece.id]?.earringStack
        )
      : anchors;

  const updateStack = (piece, change) => {
    updatePieceAdj(piece.id, (prev) => ({
      earringStack: change(normalizeEarringStack(prev.earringStack)),
    }));
  };

  // Arrange worn neck pieces (Choker -> Necklace/Chain -> Haram/Dollar) cleanly line by line
  const neckTierPieces = wornPieces
    .filter((p) => getPieceZone(p) === 'necklace')
    .sort((a, b) => {
      const rankDiff = getNeckTierRank(a) - getNeckTierRank(b);
      if (rankDiff !== 0) return rankDiff;
      return wornPieces.indexOf(a) - wornPieces.indexOf(b);
    });

  const getNeckTierLayout = (piece, anchorsForPiece = null) => {
    if (getPieceZone(piece) !== 'necklace' || neckTierPieces.length <= 1) {
      return { offsetY: 0, scaleMult: 1, lineNumber: 0 };
    }
    const neckIdx = neckTierPieces.findIndex((p) => p.id === piece.id);
    if (neckIdx <= 0) {
      return { offsetY: -1.2, scaleMult: 0.96, lineNumber: 1 };
    }
    const wearSlot = getPieceWearSlot(piece);
    const hasTrackedHaram = wearSlot === 'necklace-haram' && Boolean(anchorsForPiece?.length);
    const sameSlotBefore = neckTierPieces
      .slice(0, neckIdx)
      .filter((p) => getPieceWearSlot(p) === wearSlot).length;
    if (anchorsForPiece?.length) {
      const scaleRef = Math.max(0.75, Math.min(1.45, anchorsForPiece[0]?.scale || 1));
      if (hasTrackedHaram) {
        return {
          offsetY: (4.0 + sameSlotBefore * 10.5) * scaleRef,
          scaleMult: 1.06 + sameSlotBefore * 0.08,
          lineNumber: neckIdx + 1,
        };
      }
      return {
        offsetY: 11.5 * neckIdx * scaleRef,
        scaleMult: 1 + 0.08 * neckIdx,
        lineNumber: neckIdx + 1,
      };
    }
    const prevPiece = neckTierPieces[neckIdx - 1];
    const hasDistinctDefaultDrop =
      (piece.defaultPos?.y ?? 63) - (prevPiece?.defaultPos?.y ?? 63) >= 9;
    return {
      offsetY: hasDistinctDefaultDrop ? 3.5 * neckIdx : 11 * neckIdx,
      scaleMult: hasDistinctDefaultDrop ? 1 + 0.04 * neckIdx : 1 + 0.08 * neckIdx,
      lineNumber: neckIdx + 1,
    };
  };

  const handlePointerMove = (e) => {
    if (!isDragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const pointerX = Math.min(98, Math.max(2, ((e.clientX - rect.left) / rect.width) * 100));
    const pointerY = Math.min(96, Math.max(4, ((e.clientY - rect.top) / rect.height) * 100));

    const targetPiece =
      wornPieces.find((p) => p.id === draggingPieceId) || selectedPiece;
    if (!targetPiece) return;
    const targetZone = getPieceZone(targetPiece);
    const targetSlot = getPieceWearSlot(targetPiece);
    const targetAnchors = getPlacedAnchors(
      targetPiece,
      trackedAnchorsByZone[targetSlot] || trackedAnchorsByZone[targetZone]
    );
    const { offsetY: tierShiftY } = getNeckTierLayout(targetPiece, targetAnchors);

    if (autoTrack && targetZone === 'ring' && ringPose) {
      updatePieceAdj(targetPiece.id, {
        manualOffset: {
          x: pointerX - ringPose.xPct,
          y: pointerY - ringPose.yPct,
        },
      });
    } else if (autoTrack && targetZone === 'bracelet' && braceletPose) {
      updatePieceAdj(targetPiece.id, {
        manualOffset: {
          x: pointerX - braceletPose.xPct,
          y: pointerY - braceletPose.yPct,
        },
      });
    } else if (autoTrack && targetZone === 'anklet' && ankletPoses.length) {
      const grabbed = ankletPoses.find((p) => p.side === draggingAnchorKey) || ankletPoses[0];
      updatePieceAdj(targetPiece.id, {
        manualOffset: { x: pointerX - grabbed.xPct, y: pointerY - grabbed.yPct },
      });
    } else if (autoTrack && targetAnchors?.length) {
      const grabbedAnchor =
        (draggingAnchorKey &&
          targetAnchors.find((a) => a.key === draggingAnchorKey)) ||
        targetAnchors[0];
      if (targetAnchors.length > 1) {
        updatePieceAdj(targetPiece.id, (prev) => ({
          manualOffsetsByKey: {
            ...(prev.manualOffsetsByKey || {}),
            [grabbedAnchor.key]: {
              x: pointerX - grabbedAnchor.x,
              y: pointerY - (grabbedAnchor.y + tierShiftY),
            },
          },
        }));
      } else {
        updatePieceAdj(targetPiece.id, {
          manualOffset: {
            x: pointerX - grabbedAnchor.x,
            y: pointerY - (grabbedAnchor.y + tierShiftY),
          },
        });
      }
    } else {
      updatePieceAdj(targetPiece.id, (prev) => ({
        overlayPos: {
          ...(prev.overlayPos || targetPiece.defaultPos || { x: 50, y: 58, scale: 1 }),
          x: pointerX,
          y: pointerY - tierShiftY,
        },
      }));
    }
  };

  const displayImage = uploadedImage || snapshotUrl;
  const shownPhoto = photoView?.source === displayImage && autoTrack ? photoView.url : displayImage;
  const photoCanZoom = autoTrack && (Boolean(photoView) || !closeUp);
  // An earring style (Helix, Lobe, ...) has its own product list from the server
  const earStyleSelected =
    showEarSubcategories && wearer === 'womens' && selectedEarSubcategoryId !== null;
  const filteredPieces = useMemo(
    () =>
      wearer
        ? filterJewelleryPieces(earStyleSelected ? subCategoryProducts || [] : pieces, {
            audience: wearer,
            category: earStyleSelected ? 'All' : selectedSubcategory,
            metal: selectedMetal,
            search: searchQuery,
          })
        : [],
    [wearer, earStyleSelected, subCategoryProducts, pieces, selectedSubcategory, selectedMetal, searchQuery]
  );

  const handleResetStudioFilters = () => {
    onResetFilters?.();
    // Clearing the filters must not mix men's and women's jewellery again
    if (wearer) onSelectAudience?.(wearer);
  };

  // Everything the collection panel gets keeps its identity between tracking updates
  const latestActions = useRef({});
  latestActions.current = {
    reset: handleResetStudioFilters,
    select: onSelectPiece,
    toggleLayer: handleToggleLayerPiece,
  };
  const [panelActions] = useState(() => ({
    reset: () => latestActions.current.reset(),
    select: (piece) => latestActions.current.select?.(piece),
    toggleLayer: (piece) => latestActions.current.toggleLayer(piece),
  }));
  const collectionFilters = useMemo(
    () => ({
      selectedSubcategory,
      selectedMetal,
      onSelectAudience,
      onSelectSubcategory,
      onSelectMetal,
      audienceOptions,
      subcategoriesByAudience,
      metalOptions,
      showEarSubcategories,
      earSubcategories,
      selectedEarSubcategoryId,
      onSelectEarSubcategory,
      earSubcategoriesLoading,
      earSubcategoriesError,
      onRetryEarSubcategories,
    }),
    [
      selectedSubcategory, selectedMetal, onSelectAudience, onSelectSubcategory, onSelectMetal,
      audienceOptions, subcategoriesByAudience, metalOptions, showEarSubcategories, earSubcategories,
      selectedEarSubcategoryId, onSelectEarSubcategory, earSubcategoriesLoading,
      earSubcategoriesError, onRetryEarSubcategories,
    ]
  );

  // Smaller screens have room for one panel at a time
  const handleCollectionOpen = useCallback((open) => {
    setCollectionOpen(open);
    if (open && !fitsBothPanels()) setAdjustOpen(false);
  }, []);
  const handleToggleAdjust = () => {
    if (!adjustOpen && !fitsBothPanels()) setCollectionOpen(false);
    setAdjustOpen(!adjustOpen);
  };

  // Build live overlays for every worn non-ring/non-bracelet ornament simultaneously
  const activeOverlays = wornPieces.flatMap((wornPiece) => {
    const zone = getPieceZone(wornPiece);
    if (zone === 'ring' || zone === 'bracelet' || zone === 'anklet') return [];
    const wearSlot = getPieceWearSlot(wornPiece);
    const adj = getPieceAdj(wornPiece);
    const pieceVisual = getEffectivePiece(wornPiece);
    const zoneAnchors = autoTrack
      ? getPlacedAnchors(wornPiece, trackedAnchorsByZone[wearSlot] || trackedAnchorsByZone[zone])
      : null;
    const isFocused = wornPiece.id === selectedPiece?.id;
    const { offsetY: neckTierOffsetY, scaleMult: neckTierScaleMult } =
      getNeckTierLayout(wornPiece, zoneAnchors);

    if (zoneAnchors?.length) {
      return zoneAnchors.map((anchor) => {
        const keyOffset = adj.manualOffsetsByKey?.[anchor.key];
        const offset =
          zoneAnchors.length > 1
            ? keyOffset || adj.manualOffset
            : adj.manualOffset;
        return {
          key: `${wornPiece.id}-${anchor.key}`,
          anchorKey: anchor.key,
          isTracked: true,
          piece: wornPiece,
          pieceVisual,
          isFocused,
          x: anchor.x + (offset?.x || 0),
          y: anchor.y + neckTierOffsetY + (offset?.y || 0),
          scale: anchor.scale * neckTierScaleMult * adj.scaleMultiplier,
          rotation: anchor.rotation + adj.rotation,
          rotateX: anchor.rotateX || 0,
          rotateY: anchor.rotateY || 0,
          yawOffset: anchor.yawOffset || 0,
          faceJawContour: anchor.faceJawContour || null,
          opacity: anchor.opacity ?? 1,
          singleEarring: zone === 'earrings',
          foldMaangTikka: zone === 'maang-tikka',
          ambientLight: anchor.ambientLight ?? null,
          drapeNecklace: zone === 'necklace',
          fitNosePin: zone === 'nosepin',
          fitWaist: zone === 'waist',
          noseSide:
            anchor.noseSide ||
            (selectedNoseSide === 'left' ? 'left' : 'right'),
          earSide:
            anchor.key.startsWith('ear-left')
              ? 'left'
              : anchor.key.startsWith('ear-right')
                ? 'right'
                : null,
          maxEarringMm: anchor.maxEarringMm ?? null,
          earPlacement: supportsEarringPlacement(wornPiece) ? getPiecePlacement(wornPiece) : null,
          head: anchor.head ?? null,
          userScale: adj.scaleMultiplier,
          userRotation: adj.rotation,
          chainFlexPct: anchor.chainFlexPct ?? 104,
          chainLengthPx: anchor.chainLengthPx ?? null,
        };
      });
    }

    // Nothing is shown where the body part wasn't found, unless the user places it by hand
    if (activeMode !== 'preview' && autoTrack && !trackingFailed && isTrackableZone(zone)) {
      return [];
    }

    return [
      {
        key: `${wornPiece.id}-manual`,
        piece: wornPiece,
        pieceVisual,
        isFocused,
        x: adj.overlayPos.x,
        y: Math.min(94, adj.overlayPos.y + neckTierOffsetY),
        scale: adj.overlayPos.scale * neckTierScaleMult * adj.scaleMultiplier,
        rotation: adj.rotation,
        rotateX: 0,
        rotateY: 0,
        opacity: 1,
        singleEarring: zone === 'earrings' && activeMode !== 'preview',
        foldMaangTikka: zone === 'maang-tikka',
        drapeNecklace: zone === 'necklace',
        fitNosePin: zone === 'nosepin',
        noseSide: selectedNoseSide === 'left' ? 'left' : 'right',
        earSide: zone === 'earrings' && activeMode !== 'preview' ? 'left' : null,
        chainFlexPct: 104,
        chainLengthPx: null,
      },
    ];
  });

  return (
    <div className="studio-enter fixed inset-0 z-50 overflow-hidden bg-[#050F21] text-white">
      <h1 className="sr-only">{isFullScreen ? 'Virtual Mirror Studio' : 'Virtual Try-On Atelier'}</h1>

      <div
        ref={stageRef}
        aria-label="Virtual try-on stage"
        onPointerMove={handlePointerMove}
        onPointerUp={() => {
          setIsDragging(false);
          setDraggingPieceId(null);
          setDraggingAnchorKey(null);
        }}
        onPointerLeave={() => {
          setIsDragging(false);
          setDraggingPieceId(null);
          setDraggingAnchorKey(null);
        }}
        className="absolute inset-0 isolate overflow-hidden mirror-radial-bg select-none"
      >
        {/* Background Portrait / Camera Stream / Silhouette */}
        {displayImage && (
          // Fills the space beside a photo whose shape differs from the screen's
          <div
            aria-hidden="true"
            className="absolute -inset-10 bg-cover bg-center blur-2xl brightness-[0.4] saturate-[0.8]"
            style={{ backgroundImage: `url("${shownPhoto}")` }}
          />
        )}
        {displayImage ? (
          <img
            ref={imageRef}
            src={shownPhoto}
            alt="Uploaded portrait for jewellery try-on"
            onError={() => {
              // e.g. a file type the browser can't show: nothing may float over an empty screen
              setTrackedAnchorsByZone({});
              setRingPose(null);
              setBraceletPoses([]);
              setAnkletPoses([]);
              setTrackingStatus("This photo can't be opened · Try a JPG or PNG");
            }}
            className="relative w-full h-full object-contain text-transparent"
          />
        ) : (activeMode === 'camera' || activeMode === 'capture') && !cameraError ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              disablePictureInPicture
              className="w-full h-full object-cover -scale-x-100"
            />
            <CameraDenoiseCanvas
              videoRef={videoRef}
              canvasRefExternal={denoiseCanvasRef}
              active={cameraReady && !displayImage}
              className="pointer-events-none absolute inset-0 w-full h-full object-cover -scale-x-100"
            />
          </>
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
              {(mode === 'camera' || mode === 'capture') && (
                <button
                  type="button"
                  onClick={() => {
                    setCameraError('');
                    setCameraRetryKey((k) => k + 1);
                  }}
                  className="rounded-full px-6 py-2.5 text-sm font-semibold border border-gold-400/55 text-gold-300 bg-white/10 hover:bg-white/15 transition"
                >
                  Retry Camera
                </button>
              )}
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

        {/* 3D Ring & Bracelet WebGL Renderers (with finger/wrist occlusion & lighting) AND 2D Tracked Overlay(s) */}
        <div data-try-on-layer className="contents">
        {wornRingPiece && (() => {
          const ringAdj = getPieceAdj(wornRingPiece);
          const ringVisual = getEffectivePiece(wornRingPiece);
          const hasBackOrSideUpload =
            Boolean(ringAdj.activeImageUrl) &&
            ringAdj.activeImageUrl !== wornRingPiece.primaryImageUrl;
          return (
            <RingTryOnCanvas
              piece={ringVisual}
              ringPose={autoTrack ? ringPose : null}
              ringView={ringView}
              rawRingImage={hasBackOrSideUpload}
              rendererVersion="natural-3d-v2"
              hideWhenUntracked={autoTrack && activeMode !== 'preview'}
              manualOffset={ringAdj.manualOffset}
              scaleMultiplier={ringAdj.scaleMultiplier}
              rotationOffset={ringAdj.rotation}
              fallbackPos={ringAdj.overlayPos}
              canvasRefExternal={ringCanvasRef}
              onPointerDown={(e) => {
                e.preventDefault();
                let targetPiece = wornRingPiece;
                if (wornBraceletPiece && stageRef.current) {
                  const rect = stageRef.current.getBoundingClientRect();
                  const px = ((e.clientX - rect.left) / rect.width) * 100;
                  const py = ((e.clientY - rect.top) / rect.height) * 100;
                  const bAdj = getPieceAdj(wornBraceletPiece);
                  const rx = (autoTrack && ringPose ? ringPose.xPct : ringAdj.overlayPos.x) + (ringAdj.manualOffset?.x || 0);
                  const ry = (autoTrack && ringPose ? ringPose.yPct : ringAdj.overlayPos.y) + (ringAdj.manualOffset?.y || 0);
                  const bx = (autoTrack && braceletPose ? braceletPose.xPct : bAdj.overlayPos.x) + (bAdj.manualOffset?.x || 0);
                  const by = (autoTrack && braceletPose ? braceletPose.yPct : bAdj.overlayPos.y) + (bAdj.manualOffset?.y || 0);
                  if (Math.hypot(px - bx, py - by) < Math.hypot(px - rx, py - ry)) {
                    targetPiece = wornBraceletPiece;
                  }
                }
                onSelectPiece?.(targetPiece);
                setDraggingPieceId(targetPiece.id);
                setIsDragging(true);
              }}
            />
          );
        })()}

        {wornBraceletPiece && (() => {
          const bAdj = getPieceAdj(wornBraceletPiece);
          const bVisual = getEffectivePiece(wornBraceletPiece);
          const hasBackOrSideUpload =
            Boolean(bAdj.activeImageUrl) &&
            bAdj.activeImageUrl !== wornBraceletPiece.primaryImageUrl;
          const poses =
            autoTrack && braceletPoses.length
              ? wornIsBangle
                ? braceletPoses
                : [braceletPoses[0]]
              : [null];
          return poses.map((pose, idx) => (
            <RingTryOnCanvas
              key={pose?.side || (idx === 0 ? 'manual' : `manual-${idx}`)}
              variant="bracelet"
              piece={bVisual}
              ringPose={pose}
              ringView={wornIsBangle ? 'front' : braceletView}
              turnDeg={wornIsBangle ? bangleTurnDeg : 0}
              autoSpin={wornIsBangle && bangleSpinning}
              onTurnChange={setBangleTurnDeg}
              rawRingImage={hasBackOrSideUpload}
              rendererVersion="natural-3d-v2"
              hideWhenUntracked={autoTrack && activeMode !== 'preview'}
              manualOffset={bAdj.manualOffset}
              scaleMultiplier={bAdj.scaleMultiplier}
              rotationOffset={bAdj.rotation}
              fallbackPos={bAdj.overlayPos}
              canvasRefExternal={idx === 0 ? braceletCanvasRef : undefined}
              interactive={!wornRingPiece}
              onPointerDown={(e) => {
                e.preventDefault();
                onSelectPiece?.(wornBraceletPiece);
                setDraggingPieceId(wornBraceletPiece.id);
                setIsDragging(true);
              }}
            />
          ));
        })()}

        {wornAnkletPiece && (() => {
          const aAdj = getPieceAdj(wornAnkletPiece);
          const poses = autoTrack && ankletPoses.length ? ankletPoses : [null];
          return poses.map((pose) => (
            <RingTryOnCanvas
              key={pose?.side || 'manual'}
              variant="bracelet"
              piece={getEffectivePiece(wornAnkletPiece)}
              ringPose={pose}
              rendererVersion="natural-3d-v2"
              hideWhenUntracked={autoTrack && !trackingFailed && activeMode !== 'preview'}
              manualOffset={aAdj.manualOffset}
              scaleMultiplier={aAdj.scaleMultiplier}
              rotationOffset={aAdj.rotation}
              fallbackPos={aAdj.overlayPos}
              interactive={!wornRingPiece && !wornBraceletPiece}
              onPointerDown={(e) => {
                e.preventDefault();
                onSelectPiece?.(wornAnkletPiece);
                setDraggingPieceId(wornAnkletPiece.id);
                setDraggingAnchorKey(pose?.side || null);
                setIsDragging(true);
              }}
            />
          ));
        })()}

        {(() => {
          const jawContour = activeOverlays.find(
            (o) => o.drapeNecklace && Array.isArray(o.faceJawContour) && o.faceJawContour.length >= 12
          )?.faceJawContour;
          if (!jawContour) return null;
          return (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full"
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              style={{ zIndex: -1 }}
            >
              <defs>
                <filter id="jaw-mask-feather">
                  <feGaussianBlur stdDeviation="0.005" />
                </filter>
                <mask
                  id="face-neck-occlusion-mask"
                  maskUnits="objectBoundingBox"
                  maskContentUnits="objectBoundingBox"
                >
                  <rect x="0" y="0" width="1" height="1" fill="white" />
                  <polygon
                    points={jawContour
                      .map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`)
                      .join(' ')}
                    fill="black"
                    filter="url(#jaw-mask-feather)"
                  />
                </mask>
              </defs>
            </svg>
          );
        })()}

        {activeOverlays.map((ov) => {
          // Compensate scale for larger crisp high-res overlay containers so browsers downsample sharply instead of blurring up
          const hiResScale = ov.singleEarring
            ? ov.scale * 0.64
            : ov.foldMaangTikka
              ? ov.scale * 0.72
              : ov.drapeNecklace
                ? ov.scale * 0.89
                : ov.fitNosePin || ov.fitWaist
                  ? ov.scale
                  : ov.scale * 0.85;
          // Necklaces lie under the hair layer, everything else above it
          const zIndex = ov.drapeNecklace
            ? ov.isFocused ? 11 : 10
            : ov.isFocused ? 20 : 13;
          const rx = ov.rotateX || 0;
          const ry = ov.rotateY || 0;
          const yawVal = ov.yawOffset || 0;
          const turnStrength =
            ov.drapeNecklace && Math.abs(yawVal) > 0.17
              ? Math.min(1, (Math.abs(yawVal) - 0.17) / 0.24)
              : 0;
          const turnMaskGradient =
            turnStrength > 0.02
              ? yawVal > 0
                ? `linear-gradient(to right, #000 0%, #000 ${(
                  92 -
                  turnStrength * 36
                ).toFixed(1)}%, transparent ${(100 - turnStrength * 14).toFixed(1)}%)`
                : `linear-gradient(to left, #000 0%, #000 ${(
                  92 -
                  turnStrength * 36
                ).toFixed(1)}%, transparent ${(100 - turnStrength * 14).toFixed(1)}%)`
              : undefined;

          const overlayNode = (
            <div
              key={ov.drapeNecklace ? `${ov.key}-inner` : ov.key}
              role="presentation"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onSelectPiece?.(ov.piece);
                setDraggingPieceId(ov.piece.id);
                setDraggingAnchorKey(ov.anchorKey || null);
                setIsDragging(true);
              }}
              style={{
                left: `${ov.x}%`,
                top: `${ov.y}%`,
                opacity: ov.opacity ?? 1,
                zIndex,
                transition: 'opacity 100ms ease',
                // A promoted layer is drawn at its unscaled size and then enlarged, which
                // softens the design; a photo doesn't move, so it doesn't need one
                willChange: displayImage ? undefined : 'transform',
                WebkitMaskImage: turnMaskGradient,
                maskImage: turnMaskGradient,
                transformOrigin: ov.singleEarring
                  ? '50% 9%'
                  : ov.foldMaangTikka
                    ? (() => {
                      const cfp = ov.chainFlexPct ?? 104;
                      const chainPct = (cfp / (100 + cfp)) * 100;
                      return `50% ${chainPct.toFixed(1)}%`;
                    })()
                    : ov.drapeNecklace
                      ? '50% 62%'
                      : 'center center',
                transform: `perspective(560px) ${ov.singleEarring
                  ? 'translate(-50%, -9%)'
                  : ov.foldMaangTikka
                    ? (() => {
                      const cfp = ov.chainFlexPct ?? 104;
                      const chainPct = (cfp / (100 + cfp)) * 100;
                      return `translate(-50%, -${chainPct.toFixed(1)}%)`;
                    })()
                    : ov.drapeNecklace
                      ? 'translate(-50%, -62%)'
                      : 'translate(-50%, -50%)'
                  } rotateX(${rx}deg) rotateY(${ry}deg) scale(${hiResScale}) rotate(${ov.rotation}deg)`,
              }}
              className={`pointer-events-auto absolute cursor-grab active:cursor-grabbing ${ov.drapeNecklace
                ? 'drop-shadow-[0_2px_3px_rgba(24,12,2,0.45)]'
                : ov.fitNosePin || ov.foldMaangTikka
                  ? ''
                  : 'drop-shadow-[0_6px_14px_rgba(0,0,0,0.42)]'
                } touch-none`}
              title={`Drag to fine-tune ${ov.piece.name}`}
            >
              <JewelleryVisual
                piece={ov.pieceVisual}
                singleEarring={ov.singleEarring}
                earSide={ov.earSide}
                foldMaangTikka={ov.foldMaangTikka}
                ambientLight={ov.ambientLight}
                drapeNecklace={ov.drapeNecklace}
                fitNosePin={ov.fitNosePin}
                noseSide={ov.noseSide}
                chainFlexPct={ov.chainFlexPct ?? 104}
                maxEarringMm={ov.maxEarringMm}
                earPlacement={ov.earPlacement}
                enhanceClarity
                className={
                  ov.singleEarring
                    ? ov.isTracked
                      ? 'w-24 h-36 pointer-events-none'
                      : 'w-20 h-32 sm:w-24 sm:h-36 pointer-events-none'
                    : ov.foldMaangTikka
                      ? ov.isTracked
                        ? 'w-[74px] h-[160px] pointer-events-none'
                        : 'w-16 h-36 sm:w-[74px] sm:h-[160px] pointer-events-none'
                      : ov.drapeNecklace
                        ? ov.isTracked
                          ? 'w-52 pointer-events-none'
                          : 'w-44 sm:w-52 pointer-events-none'
                        : ov.fitNosePin
                          ? ov.isTracked
                            ? 'w-8 h-9 pointer-events-none'
                            : 'w-7 h-8 sm:w-8 sm:h-9 pointer-events-none'
                          : ov.isTracked
                            ? 'w-52 h-52 pointer-events-none'
                            : 'w-44 h-44 sm:w-52 sm:h-52 pointer-events-none'
                }
              />
            </div>
          );

          if (ov.foldMaangTikka && ov.head) {
            return (
              <MaangTikkaOverlay
                key={`${ov.key}-head`}
                piece={ov.pieceVisual}
                head={ov.head}
                x={ov.x}
                y={ov.y}
                sizeMultiplier={ov.userScale}
                rotation={ov.userRotation}
                opacity={ov.opacity ?? 1}
                zIndex={zIndex}
                shadowOffsetX={ov.ambientLight?.shadowOffsetX}
                onPointerDown={overlayNode.props.onPointerDown}
                fallback={overlayNode}
              />
            );
          }

          if (ov.drapeNecklace && Array.isArray(ov.faceJawContour) && ov.faceJawContour.length >= 12) {
            return (
              <div
                key={ov.key}
                className="pointer-events-none absolute inset-0"
                style={{
                  zIndex,
                  WebkitMask: 'url(#face-neck-occlusion-mask)',
                  mask: 'url(#face-neck-occlusion-mask)',
                }}
              >
                {overlayNode}
              </div>
            );
          }
          return overlayNode;
        })}

        </div>
      </div>

      {/* Selected jewellery and tracking status */}
      <div className="pointer-events-none absolute top-4 left-4 z-30 flex items-start gap-2.5 max-w-[calc(100%-172px)] lg:max-w-[380px]">
        {onClose && (
          <button
            type="button"
            aria-label={isFullScreen ? 'Exit Mirror' : 'Back to Collection'}
            title={isFullScreen ? 'Exit Mirror' : 'Back to Collection'}
            onClick={onClose}
            className="studio-glass pointer-events-auto shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-white hover:text-gold-300 transition"
          >
            <StudioIcon name="back" />
          </button>
        )}
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          <div className="studio-glass max-w-full rounded-[22px] px-4 min-h-[44px] py-1.5 flex flex-col justify-center">
            {selectedPiece ? (
              <>
                <p className="truncate text-[13px] font-semibold leading-tight">{selectedPiece.name}</p>
                <p className="truncate text-[11px] leading-tight mt-0.5 text-gold-300">
                  {[
                    selectedPiece.metal || selectedPiece.metalType,
                    wornPieces.length > 1 && `${wornPieces.length} ornaments worn`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </>
            ) : (
              <p className="text-[12.5px] leading-snug">Select a piece from Collection Pieces to try on</p>
            )}
          </div>
        </div>
      </div>

      {!wearer && (
        <div
          role="group"
          aria-label="Who is trying on?"
          className="studio-glass absolute bottom-[100px] left-1/2 -translate-x-1/2 z-30 w-max max-w-[92%] rounded-[22px] px-6 py-4 text-center"
        >
          <p className="text-sm font-semibold text-white mb-3">Who is trying on?</p>
          <div className="flex justify-center gap-2">
            {wearerOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-label={`Try on ${option.label} jewellery`}
                onClick={() => onSelectAudience?.(option.id)}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">{option.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}


      {/* Fit controls: at the left on large screens, a sheet above the toolbar on small ones */}
      <section
        id="studio-adjust-panel"
        aria-label="Adjust fit"
        className={`studio-glass absolute z-40 flex flex-col overflow-hidden rounded-[24px] transition-[opacity,transform,visibility] duration-300
          inset-x-3 bottom-[100px] max-h-[44vh]
          lg:right-auto lg:left-4 lg:w-[308px] lg:max-h-[calc(100vh-250px)] xl:bottom-4 xl:max-h-[calc(100vh-150px)] ${adjustOpen
            ? 'opacity-100 translate-y-0'
            : 'invisible opacity-0 translate-y-6'
          }`}
      >
        <div className="flex items-center justify-between pl-5 pr-3 pt-3 pb-2">
          <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Adjust Fit</h2>
          <button
            type="button"
            aria-label="Close fit controls"
            onClick={() => setAdjustOpen(false)}
            className="w-9 h-9 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 transition"
          >
            <StudioIcon name="close" className="w-[18px] h-[18px]" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-5 space-y-4">
          {/* Currently Worn Ornaments Bar (for multi-ornament try-on) */}
          {wornPieces.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 font-semibold mr-1">
                Wearing ({wornPieces.length}):
              </span>
              {wornPieces.map((wp) => {
                const isFocused = wp.id === selectedPiece?.id;
                const { lineNumber } = getNeckTierLayout(wp, null);
                return (
                  <div
                    key={wp.id}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-full pl-3 pr-1.5 py-1 text-xs border transition ${isFocused
                      ? 'bg-gold-300/[0.14] border-gold-300 text-gold-200 font-semibold'
                      : 'bg-white/[0.05] border-white/15 text-slate-200 hover:border-white/30'
                      }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPiece?.(wp)}
                      className="text-left min-w-0 truncate"
                    >
                      {lineNumber > 0 ? `Line ${lineNumber} · ` : ''}
                      {wp.category}: {wp.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${wp.name}`}
                      onClick={() => handleRemoveWornPiece(wp)}
                      className="shrink-0 w-5 h-5 rounded-full bg-white/10 hover:bg-rose-500/70 text-[11px] leading-none flex items-center justify-center"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              {wornPieces.length > 1 && selectedPiece && (
                <button
                  type="button"
                  onClick={() => setWornPieces([selectedPiece])}
                  className="ml-auto text-[11px] text-slate-300 hover:text-gold-300 underline"
                >
                  Keep Only Selected
                </button>
              )}
            </div>
          )}

          {/* Product Gallery Strip (when backend product has multiple images) */}
          {selectedPiece?.images?.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-300 mr-1 shrink-0">
                Angles:
              </span>
              {selectedPiece.images.map((img, idx) => {
                const active = (activeImageUrl || selectedPiece.primaryImageUrl) === img.url;
                return (
                  <button
                    key={img.imageId}
                    type="button"
                    onClick={() => {
                      updatePieceAdj(selectedPiece?.id, { activeImageUrl: img.url });
                      if (getPieceZone(selectedPiece) === 'ring') {
                        setRingView(idx === 0 ? 'front' : 'back');
                      }
                    }}
                    className={`w-12 h-12 rounded-lg overflow-hidden border transition shrink-0 bg-[#091933] ${active ? 'border-gold-400 ring-2 ring-gold-300/40' : 'border-slate-300/50 opacity-80 hover:opacity-100'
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
          <div className="flex flex-wrap items-center justify-between gap-4">
            {wornNosePiece && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pb-3 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 mr-1.5 font-semibold">
                    Nose Side:
                  </span>
                  {[
                    { id: 'left', label: 'Left' },
                    { id: 'right', label: 'Right' },
                  ].map((sideOpt) => {
                    const activeSide =
                      selectedNoseSide !== 'auto'
                        ? selectedNoseSide
                        : trackedAnchorsByZone.nosepin?.[0]?.noseSide || 'right';
                    const isActive = activeSide === sideOpt.id;
                    return (
                      <button
                        key={sideOpt.id}
                        type="button"
                        onClick={() => {
                          setSelectedNoseSide(sideOpt.id);
                          smoothedAnchorsByZoneRef.current.nosepin = null;
                          updatePieceAdj(wornNosePiece.id, {
                            manualOffset: { x: 0, y: 0 },
                          });
                          onSelectPiece?.(wornNosePiece);
                        }}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition border ${isActive
                          ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                          : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                          }`}
                      >
                        <span className="relative z-10">{sideOpt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {wornPlacementPiece && (() => {
              const placement = getPiecePlacement(wornPlacementPiece);
              const stack = normalizeEarringStack(
                pieceAdjustments[wornPlacementPiece.id]?.earringStack
              );
              const pillClass = (isActive) =>
                `rounded-full px-3 py-1 text-xs font-semibold transition border ${isActive
                  ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                  : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                }`;
              const setStackItem = (index, patch) =>
                updateStack(wornPlacementPiece, (prev) => ({
                  ...prev,
                  items: prev.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
                }));
              return (
                <div className="w-full pb-3 border-b border-white/10">
                  <div role="group" aria-label="Earring placement" className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 mr-1.5 font-semibold">
                      Ear Placement:
                    </span>
                    {EARRING_PLACEMENTS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={placement === option.id}
                        onClick={() => {
                          // Dragged offsets belong to the previous spot on the ear
                          updatePieceAdj(wornPlacementPiece.id, {
                            earringPlacement: option.id,
                            manualOffset: { x: 0, y: 0 },
                            manualOffsetsByKey: {},
                          });
                          onSelectPiece?.(wornPlacementPiece);
                        }}
                        className={pillClass(placement === option.id)}
                      >
                        <span className="relative z-10">{option.label}</span>
                      </button>
                    ))}
                  </div>

                  {placement === 'stacked-lobe' && (
                    <div className="mt-3 space-y-2">
                      <div role="group" aria-label="Number of stacked earrings" className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-200 mr-1.5">Earrings per ear</span>
                        {STACK_COUNTS.map((count) => (
                          <button
                            key={count}
                            type="button"
                            aria-pressed={stack.count === count}
                            onClick={() => updateStack(wornPlacementPiece, (prev) => ({ ...prev, count }))}
                            className={pillClass(stack.count === count)}
                          >
                            <span className="relative z-10">{count}</span>
                          </button>
                        ))}
                      </div>
                      {stack.items.slice(0, stack.count).map((item, i) => {
                        const gapRange = i === 0 ? STACK_BASE_RANGE : STACK_GAP_RANGE;
                        return (
                          <div key={i} className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-200">
                            <span className="w-16 font-semibold">Earring {i + 1}</span>
                            <label className="flex items-center gap-2">
                              <span>{i === 0 ? 'Height' : 'Spacing'}</span>
                              <input
                                type="range"
                                aria-label={`Earring ${i + 1} ${i === 0 ? 'height' : 'spacing'}`}
                                min={gapRange.min}
                                max={gapRange.max}
                                step={gapRange.step}
                                value={item.gap}
                                onChange={(e) => setStackItem(i, { gap: parseFloat(e.target.value) })}
                                className="accent-[#D4AF63]"
                              />
                            </label>
                            <label className="flex items-center gap-2">
                              <span>Alignment</span>
                              <input
                                type="range"
                                aria-label={`Earring ${i + 1} alignment`}
                                min={STACK_ALIGN_RANGE.min}
                                max={STACK_ALIGN_RANGE.max}
                                step={STACK_ALIGN_RANGE.step}
                                value={item.align}
                                onChange={(e) => setStackItem(i, { align: parseFloat(e.target.value) })}
                                className="accent-[#D4AF63]"
                              />
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {wornRingPiece && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pb-3 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 mr-1.5 font-semibold">
                    Finger:
                  </span>
                  {FINGER_OPTIONS.map((f) => {
                    const isActive = selectedFinger === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setSelectedFinger(f.id);
                          onSelectPiece?.(wornRingPiece);
                        }}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition border ${isActive
                          ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                          : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                          }`}
                      >
                        <span className="relative z-10">{f.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 mr-1 font-semibold">
                    View:
                  </span>
                  {[
                    { id: 'front', label: 'Front Side' },
                    { id: 'back', label: 'Back Side' },
                  ].map((v) => {
                    const active = ringView === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setRingView(v.id);
                          onSelectPiece?.(wornRingPiece);
                          updatePieceAdj(wornRingPiece.id, {
                            activeImageUrl: wornRingPiece.primaryImageUrl || null,
                          });
                        }}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition border ${active
                          ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                          : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                          }`}
                      >
                        <span className="relative z-10">{v.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {wornBraceletPiece && (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 font-semibold">
                    AI Wrist Fit
                  </span>
                  {autoTrack && braceletPose?.wristWidthPx ? (
                    <span className="text-[10.5px] font-medium px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/15 text-emerald-300">
                      Wrist: {braceletPose.wristWidthPx}px · Auto-Sized
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-[0.14em] text-gold-300 mr-1 font-semibold">
                    {wornIsBangle ? 'Bangle:' : 'Bracelet:'}
                  </span>
                  {[
                    { id: 'front', label: 'Front View' },
                    { id: 'back', label: 'Back View' },
                  ].map((v) => {
                    const viewDeg = v.id === 'back' ? 180 : 0;
                    const active = wornIsBangle
                      ? !bangleSpinning && bangleTurnDeg === viewDeg
                      : braceletView === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setBraceletView(v.id);
                          setBangleSpinning(false);
                          setBangleTurnDeg(viewDeg);
                          onSelectPiece?.(wornBraceletPiece);
                          // Keep primary asset selected so the 3D wrist model smoothly rotates
                          // between the real front and back reference images of the same bracelet.
                          updatePieceAdj(wornBraceletPiece.id, {
                            activeImageUrl: wornBraceletPiece.primaryImageUrl || null,
                          });
                        }}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition border ${active
                          ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                          : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                          }`}
                      >
                        <span className="relative z-10">{v.label}</span>
                      </button>
                    );
                  })}
                </div>
                {wornIsBangle && (
                  <div className="flex items-center gap-3 w-full text-xs sm:text-sm text-slate-200">
                    <span>Turn</span>
                    <input
                      type="range"
                      min="0"
                      max="360"
                      step="1"
                      value={bangleTurnDeg}
                      aria-label="Turn bangle"
                      onChange={(e) => {
                        setBangleSpinning(false);
                        setBangleTurnDeg(Number(e.target.value));
                      }}
                      className="accent-[#D4AF63] flex-1 min-w-0"
                    />
                    <span className="w-10 text-right tabular-nums">
                      {bangleSpinning ? '' : `${bangleTurnDeg}°`}
                    </span>
                    <button
                      type="button"
                      aria-pressed={bangleSpinning}
                      onClick={() => setBangleSpinning((on) => !on)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition border ${bangleSpinning
                        ? 'gold-shimmer-btn border-gold-300 text-[#091933]'
                        : 'bg-white/[0.04] border-white/15 text-slate-200 hover:border-white/30'
                        }`}
                    >
                      <span className="relative z-10">{bangleSpinning ? 'Stop 360°' : 'Play 360°'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <label className="flex w-full items-center gap-3 text-[13px] text-slate-200">
              <span className="w-10">Size</span>
              <input
                type="range"
                min="0.5"
                max="1.8"
                step="0.05"
                value={scaleMultiplier}
                onChange={(e) =>
                  updatePieceAdj(selectedPiece?.id, {
                    scaleMultiplier: parseFloat(e.target.value),
                  })
                }
                className="accent-[#D4AF63] flex-1 min-w-0"
              />
            </label>

            <label className="flex w-full items-center gap-3 text-[13px] text-slate-200">
              <span className="w-10">Angle</span>
              <input
                type="range"
                min="-35"
                max="35"
                step="1"
                value={rotation}
                onChange={(e) =>
                  updatePieceAdj(selectedPiece?.id, {
                    rotation: parseInt(e.target.value, 10),
                  })
                }
                className="accent-[#D4AF63] flex-1 min-w-0"
              />
            </label>

            <button
              type="button"
              onClick={() =>
                updatePieceAdj(selectedPiece?.id, {
                  overlayPos: selectedPiece?.defaultPos || { x: 50, y: 58, scale: 1 },
                  manualOffset: { x: 0, y: 0 },
                  manualOffsetsByKey: {},
                  earringStack: undefined,
                  scaleMultiplier: 1,
                  rotation: 0,
                })
              }
              className="text-xs font-medium text-gold-300 hover:text-gold-400 transition"
            >
              Reset Position
            </button>
          </div>

          {selectedPiece && (
            <div className="pt-4 border-t border-white/10 text-xs text-slate-300 space-y-1">
              <p>
                {[
                  selectedPiece.gender,
                  selectedPiece.category,
                  selectedPiece.metal || selectedPiece.metalType,
                  selectedPiece.itemCode,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {selectedPiece.description && <p className="leading-relaxed">{selectedPiece.description}</p>}
            </div>
          )}
        </div>
      </section>

      <StudioCollectionPanel
        open={collectionOpen}
        onOpenChange={handleCollectionOpen}
        pieces={filteredPieces}
        listLoading={earStyleSelected ? subCategoryProductsLoading : catalogLoading && pieces.length === 0}
        listError={earStyleSelected ? subCategoryProductsError : pieces.length === 0 ? apiError : ''}
        onRetry={earStyleSelected ? onRetrySubCategoryProducts : onRetryCatalog}
        onReset={onResetFilters ? panelActions.reset : undefined}
        wearer={wearer}
        filters={collectionFilters}
        selectedPiece={selectedPiece}
        wornPieces={wornPieces}
        multiWear={multiWear}
        onSelectPiece={panelActions.select}
        onToggleLayer={panelActions.toggleLayer}
      />

      <StudioToolbar>
        <ToolButton icon="layers" active={multiWear} onClick={handleToggleMultiWear}>
          {multiWear ? `Multi-Wear: ON (${wornPieces.length})` : 'Multi-Wear: OFF'}
        </ToolButton>
        {hasTrackableZone && (
          <ToolButton icon="scan" active={autoTrack} onClick={() => setAutoTrack((prev) => !prev)}>
            {autoTrack ? 'MediaPipe AI: ON' : 'MediaPipe AI: OFF'}
          </ToolButton>
        )}
        {displayImage ? (
          <ToolButton icon="save" primary onClick={handleSaveComposite}>
            Save Photo
          </ToolButton>
        ) : (
          cameraReady && (
            <ToolButton icon="camera" primary onClick={handleCaptureFrame}>
              Capture Snapshot
            </ToolButton>
          )
        )}
        {displayImage && !uploadedImage && (
          <ToolButton icon="retake" onClick={() => setSnapshotUrl(null)}>
            Retake
          </ToolButton>
        )}
        {displayImage && photoCanZoom && (
          <ToolButton icon="zoom" aria-pressed={closeUp} onClick={() => setCloseUp((prev) => !prev)}>
            {closeUp ? 'Show Full Photo' : 'Show Close-up'}
          </ToolButton>
        )}
        {uploadedImage && onClearUpload && (
          <ToolButton
            icon="video"
            onClick={() => {
              onClearUpload();
              setSnapshotUrl(null);
              setCameraError('');
              setCameraRetryKey((k) => k + 1);
            }}
          >
            Live Camera
          </ToolButton>
        )}
        <ToolButton icon="upload" onClick={onRequestUpload}>
          Upload Portrait
        </ToolButton>
        <ToolButton
          icon="adjust"
          active={adjustOpen}
          aria-expanded={adjustOpen}
          aria-controls="studio-adjust-panel"
          onClick={handleToggleAdjust}
        >
          Adjust
        </ToolButton>
      </StudioToolbar>
    </div>
  );
}
