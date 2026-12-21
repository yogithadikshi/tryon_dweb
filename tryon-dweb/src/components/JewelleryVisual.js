import React, { useEffect, useMemo, useState } from 'react';
import { resolveImageUrl } from '../services/api';
import {
  splitEarringPairImage,
  trimTransparentMarginUrl,
} from '../services/earringImageService';
import { splitMaangTikkaImage } from '../services/maangTikkaService';
import { drapeNecklaceImage } from '../services/necklaceDrapeService';
import { prepareNosePinImage } from '../services/nosePinService';

/**
 * Displays a product's SQL Server image (primaryImageUrl first, then any
 * available images in order), falling back to the category/metal SVG only
 * when no database image exists or every image URL fails to load.
 * When singleEarring is true (live ear try-on), splits two-earring pair
 * photos into separate left/right single-earring images automatically.
 */
export default function JewelleryVisual({
  piece,
  className = 'w-14 h-14',
  singleEarring = false,
  earSide = null,
  foldMaangTikka = false,
  drapeNecklace = false,
  fitNosePin = false,
  noseSide = 'right',
  enhanceClarity = false,
  tightCrop = false,
}) {
  const candidateUrls = useMemo(() => {
    const raw = [
      piece?.primaryImageUrl,
      ...(piece?.images || []).map((img) => img?.url || resolveImageUrl(img?.imagePath)),
    ].filter(Boolean);
    return Array.from(new Set(raw));
  }, [piece?.primaryImageUrl, piece?.images]);

  const [failedCount, setFailedCount] = useState(0);
  const [splitResult, setSplitResult] = useState(null);
  const [isSplitting, setIsSplitting] = useState(false);
  const [tikkaParts, setTikkaParts] = useState(null);
  const [drapeParts, setDrapeParts] = useState(null);
  const [nosePinParts, setNosePinParts] = useState(null);
  const [isPreparingNosePin, setIsPreparingNosePin] = useState(false);
  const [trimmedUrl, setTrimmedUrl] = useState(null);
  const candidateKey = `${piece?.id ?? ''}|${candidateUrls.join('|')}`;

  useEffect(() => {
    setFailedCount(0);
  }, [candidateKey]);

  const activeUrl = candidateUrls[failedCount] || null;

  useEffect(() => {
    let cancelled = false;
    setSplitResult(null);

    if (!singleEarring || !activeUrl) {
      setIsSplitting(false);
      return undefined;
    }

    setIsSplitting(true);
    splitEarringPairImage(activeUrl).then((result) => {
      if (!cancelled) {
        setSplitResult(result || null);
        setIsSplitting(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, singleEarring]);

  useEffect(() => {
    let cancelled = false;
    setTikkaParts(null);

    if (!foldMaangTikka || !activeUrl) {
      return undefined;
    }

    splitMaangTikkaImage(activeUrl).then((parts) => {
      if (!cancelled && parts) {
        setTikkaParts(parts);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, foldMaangTikka]);

  useEffect(() => {
    let cancelled = false;
    setDrapeParts(null);

    if (!drapeNecklace || !activeUrl) {
      return undefined;
    }

    drapeNecklaceImage(activeUrl).then((parts) => {
      if (!cancelled && parts) {
        setDrapeParts(parts);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, drapeNecklace]);

  useEffect(() => {
    let cancelled = false;
    setNosePinParts(null);

    if (!fitNosePin || !activeUrl) {
      setIsPreparingNosePin(false);
      return undefined;
    }

    setIsPreparingNosePin(true);
    prepareNosePinImage(activeUrl, noseSide).then((parts) => {
      if (!cancelled) {
        setNosePinParts(parts || null);
        setIsPreparingNosePin(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, fitNosePin, noseSide]);

  useEffect(() => {
    let cancelled = false;
    setTrimmedUrl(null);

    if (!tightCrop || singleEarring || foldMaangTikka || drapeNecklace || fitNosePin || !activeUrl) {
      return undefined;
    }

    trimTransparentMarginUrl(activeUrl).then((url) => {
      if (!cancelled && url) {
        setTrimmedUrl(url);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, tightCrop, singleEarring, foldMaangTikka, drapeNecklace, fitNosePin]);

  const resolvedImgUrl = useMemo(() => {
    if (!activeUrl) return null;
    if (!singleEarring) return trimmedUrl || activeUrl;
    if (isSplitting) return null;
    if (!splitResult) return activeUrl;
    if (splitResult.isPair) {
      return earSide === 'right' ? splitResult.rightUrl : splitResult.leftUrl;
    }
    return splitResult.singleUrl || activeUrl;
  }, [activeUrl, trimmedUrl, singleEarring, isSplitting, splitResult, earSide]);

  const activeEarringMeta = useMemo(() => {
    if (!singleEarring || !splitResult) return null;
    if (splitResult.isPair) {
      return earSide === 'right' ? splitResult.rightMeta : splitResult.leftMeta;
    }
    return splitResult.singleMeta || null;
  }, [singleEarring, splitResult, earSide]);

  const clarityStyle = useMemo(() => {
    const base = enhanceClarity
      ? {
          filter: 'brightness(1.16) contrast(1.13) saturate(1.15)',
          imageRendering: '-webkit-optimize-contrast',
        }
      : {};

    if (!singleEarring || !activeEarringMeta?.aspect) {
      return Object.keys(base).length ? base : undefined;
    }

    // Align the earring's actual piercing post (center for studs, top stud for drops) with TryOnStudio's 9% ear anchor
    const hFrac = Math.min(1, 1 / (1.5 * Math.max(0.35, activeEarringMeta.aspect)));
    const postYFrac = hFrac * (activeEarringMeta.anchorYRatio ?? 0.11);
    const shiftPct = (0.09 - postYFrac) * 100;
    const studScale = activeEarringMeta.isStud ? 'scale(0.58) ' : '';
    return {
      ...base,
      transformOrigin: '50% 9%',
      transform: `${studScale}translateY(${shiftPct.toFixed(1)}%)`,
    };
  }, [enhanceClarity, singleEarring, activeEarringMeta]);

  if (foldMaangTikka && resolvedImgUrl) {
    if (tikkaParts) {
      const chainPct = Math.round(
        Math.min(115, Math.max(55, (tikkaParts.chainHeightRatio / tikkaParts.pendantHeightRatio) * 100))
      );
      const chainWidthPct = Math.round(
        Math.min(100, Math.max(18, tikkaParts.chainWidthRatio * 100))
      );
      return (
        <div className={`${className} relative select-none`}>
          <img
            src={tikkaParts.chainUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{
              ...clarityStyle,
              height: `${chainPct}%`,
              width: `${chainWidthPct}%`,
              bottom: '88%',
              left: '50%',
              transformOrigin: 'bottom center',
              transform: 'translateX(-50%) perspective(140px) rotateX(64deg) scaleY(0.46)',
              WebkitMaskImage:
                'linear-gradient(to top, rgba(0,0,0,0.94) 16%, rgba(0,0,0,0.52) 50%, rgba(0,0,0,0) 100%)',
              maskImage:
                'linear-gradient(to top, rgba(0,0,0,0.94) 16%, rgba(0,0,0,0.52) 50%, rgba(0,0,0,0) 100%)',
            }}
            className="absolute object-contain object-bottom pointer-events-none select-none"
          />
          <img
            src={tikkaParts.pendantUrl}
            alt={piece?.name || 'Maang Tikka'}
            onError={() => {
              setTikkaParts(null);
              setFailedCount((prev) => prev + 1);
            }}
            draggable={false}
            style={{
              ...clarityStyle,
              transform: 'translateY(10%)',
            }}
            className="w-full h-[82%] object-contain object-top select-none"
          />
        </div>
      );
    }

    // Fallback fold when canvas split is unavailable: pin lower pendant flat & compress top chain
    return (
      <div className={`${className} relative select-none`}>
        <img
          src={resolvedImgUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            bottom: '94%',
            left: '50%',
            clipPath: 'inset(0 0 46% 0)',
            transformOrigin: '50% 54%',
            transform: 'translate(-50%, 46%) perspective(140px) rotateX(64deg) scaleY(0.52)',
            WebkitMaskImage:
              'linear-gradient(to top, rgba(0,0,0,1) 45%, rgba(0,0,0,0) 98%)',
            maskImage:
              'linear-gradient(to top, rgba(0,0,0,1) 45%, rgba(0,0,0,0) 98%)',
          }}
          className="absolute w-full h-full object-contain pointer-events-none select-none"
        />
        <img
          src={resolvedImgUrl}
          alt={piece?.name || 'Maang Tikka'}
          onError={() => {
            setTikkaParts(null);
            setFailedCount((prev) => prev + 1);
          }}
          draggable={false}
          style={{
            ...clarityStyle,
            clipPath: 'inset(52% 0 0 0)',
          }}
          className="w-full h-full object-contain object-top select-none"
        />
      </div>
    );
  }

  if ((singleEarring && isSplitting) || (fitNosePin && isPreparingNosePin)) {
    return <span className={`${className} inline-block pointer-events-none select-none`} aria-hidden="true" />;
  }

  if (drapeNecklace && drapeParts?.url) {
    const openingFitScale = Math.min(
      1.18,
      Math.max(0.84, 0.6 / Math.max(0.42, drapeParts.innerOpeningRatio || 0.62))
    );
    const widthPct = Math.round(openingFitScale * 100);
    const collarShiftPct = -(drapeParts.collarYRatio - 0.3) * 45;
    return (
      <div className={`${className} flex items-start justify-center overflow-visible select-none`}>
        <img
          src={drapeParts.url}
          alt={piece?.name || 'Necklace'}
          onError={() => {
            setDrapeParts(null);
            setFailedCount((prev) => prev + 1);
          }}
          draggable={false}
          style={{
            ...clarityStyle,
            width: `${widthPct}%`,
            height: 'auto',
            maxWidth: 'none',
            transform: `translateY(${collarShiftPct.toFixed(1)}%)`,
          }}
          className="shrink-0 object-contain select-none pointer-events-none"
        />
      </div>
    );
  }

  if (fitNosePin && nosePinParts?.url) {
    const isHoop = Boolean(nosePinParts.isHoop);
    const hoopShiftX = noseSide === 'left' ? '6%' : '-6%';
    const noseClarityStyle = {
      ...clarityStyle,
      filter: isHoop
        ? 'brightness(1.10) contrast(1.22) saturate(1.22)'
        : 'brightness(1.06) contrast(1.16) saturate(1.15)',
      transform: isHoop
        ? `translate(${hoopShiftX}, 14%) scale(1.36)`
        : 'scale(0.76)',
    };
    return (
      <div className={`${className} flex items-center justify-center select-none`}>
        <img
          src={nosePinParts.url}
          alt={piece?.name || 'Nose Pin'}
          onError={() => {
            setNosePinParts(null);
            setFailedCount((prev) => prev + 1);
          }}
          draggable={false}
          style={noseClarityStyle}
          className="w-full h-full object-contain select-none pointer-events-none"
        />
      </div>
    );
  }

  if (resolvedImgUrl) {
    return (
      <img
        src={resolvedImgUrl}
        alt={piece?.name || 'Jewellery piece'}
        onError={() => {
          setSplitResult(null);
          setFailedCount((prev) => prev + 1);
        }}
        draggable={false}
        style={clarityStyle}
        className={`${className} object-contain ${
          singleEarring ? 'object-top' : ''
        } select-none`}
      />
    );
  }

  if (singleEarring && piece?.renderSingleEarringSvg) {
    return piece.renderSingleEarringSvg(className);
  }

  return piece?.renderSvg ? piece.renderSvg(className) : null;
}
