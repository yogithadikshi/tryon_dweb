import React, { useEffect, useMemo, useState } from 'react';
import { resolveImageUrl } from '../services/api';
import { splitEarringPairImage } from '../services/earringImageService';
import { splitMaangTikkaImage } from '../services/maangTikkaService';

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
  enhanceClarity = false,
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

  const resolvedImgUrl = useMemo(() => {
    if (!activeUrl) return null;
    if (!singleEarring) return activeUrl;
    if (isSplitting) return null;
    if (!splitResult) return activeUrl;
    if (splitResult.isPair) {
      return earSide === 'right' ? splitResult.rightUrl : splitResult.leftUrl;
    }
    return splitResult.singleUrl || activeUrl;
  }, [activeUrl, singleEarring, isSplitting, splitResult, earSide]);

  const clarityStyle = enhanceClarity
    ? {
        filter: 'brightness(1.16) contrast(1.13) saturate(1.15)',
        imageRendering: '-webkit-optimize-contrast',
      }
    : undefined;

  if (foldMaangTikka && resolvedImgUrl) {
    if (tikkaParts) {
      const chainPct = Math.round(
        Math.min(135, Math.max(55, (tikkaParts.chainHeightRatio / tikkaParts.pendantHeightRatio) * 100))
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
              bottom: '97%',
              left: '50%',
              transformOrigin: 'bottom center',
              transform: 'translateX(-50%) perspective(140px) rotateX(64deg) scaleY(0.52)',
              WebkitMaskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 42%, rgba(0,0,0,0.72) 72%, rgba(0,0,0,0) 100%)',
              maskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 42%, rgba(0,0,0,0.72) 72%, rgba(0,0,0,0) 100%)',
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
            style={clarityStyle}
            className="w-full h-full object-contain object-top select-none"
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
          style={{ ...clarityStyle, clipPath: 'inset(52% 0 0 0)' }}
          className="w-full h-full object-contain object-top select-none"
        />
      </div>
    );
  }

  if (singleEarring && isSplitting) {
    return <span className={`${className} inline-block pointer-events-none select-none`} aria-hidden="true" />;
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
