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
  ambientLight = null,
  drapeNecklace = false,
  fitNosePin = false,
  noseSide = 'right',
  enhanceClarity = false,
  tightCrop = false,
  chainFlexPct = 104,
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
  const [isSplittingTikka, setIsSplittingTikka] = useState(false);
  const [drapeState, setDrapeState] = useState({ sourceUrl: null, parts: null });
  const [nosePinParts, setNosePinParts] = useState(null);
  const [isPreparingNosePin, setIsPreparingNosePin] = useState(false);
  const [trimmedUrl, setTrimmedUrl] = useState(null);
  const candidateKey = `${piece?.id ?? ''}|${candidateUrls.join('|')}`;

  useEffect(() => {
    setFailedCount(0);
  }, [candidateKey]);

  const activeUrl = candidateUrls[failedCount] || null;
  const drapeParts =
    drapeNecklace && activeUrl && drapeState.sourceUrl === activeUrl
      ? drapeState.parts
      : null;
  const isPreparingDrape = Boolean(
    drapeNecklace && activeUrl && drapeState.sourceUrl !== activeUrl
  );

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
      setIsSplittingTikka(false);
      return undefined;
    }

    setIsSplittingTikka(true);
    splitMaangTikkaImage(activeUrl).then((parts) => {
      if (!cancelled) {
        if (parts) {
          setTikkaParts(parts);
        }
        setIsSplittingTikka(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeUrl, foldMaangTikka]);

  useEffect(() => {
    let cancelled = false;

    if (!drapeNecklace || !activeUrl) {
      return undefined;
    }

    drapeNecklaceImage(activeUrl, { isChain: isGentsChainItem }).then((parts) => {
      if (!cancelled) {
        setDrapeState({ sourceUrl: activeUrl, parts: parts || null });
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
    if (foldMaangTikka) {
      const b = ambientLight?.brightness ?? 0.94;
      const c = ambientLight?.contrast ?? 1.05;
      const s = ambientLight?.saturate ?? 0.98;
      const sx = ambientLight?.shadowOffsetX ?? 0.35;
      return {
        filter: `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)}) saturate(${s.toFixed(
          2
        )}) drop-shadow(0px 0.8px 1.1px rgba(24,14,7,0.58)) drop-shadow(${sx.toFixed(
          1
        )}px 1.6px 2.6px rgba(28,16,8,0.28))`,
      };
    }

    if (drapeNecklace) {
      const catLower = (piece?.category || '').toLowerCase();
      const audLower = (piece?.audience || '').toLowerCase();
      const metalLower = (piece?.metal || '').toLowerCase();
      const isGentsChain =
        catLower.includes('gents') ||
        catLower.includes('chain') ||
        audLower === 'mens';

      if (isGentsChain) {
        const ambFactor = Math.min(1.06, Math.max(0.88, ambientLight?.brightness ?? 0.96));
        if (metalLower.includes('silver')) {
          return {
            filter: `brightness(${(1.12 * ambFactor).toFixed(2)}) contrast(1.20) saturate(0.82) hue-rotate(-6deg) drop-shadow(0px 1.2px 1.6px rgba(10,10,12,0.34))`,
          };
        }
        if (metalLower.includes('diamond')) {
          return {
            filter: `brightness(${(0.92 * ambFactor).toFixed(2)}) contrast(1.28) saturate(1.12) drop-shadow(0px 0px 2px rgba(255,255,255,0.35)) drop-shadow(0px 1.2px 1.6px rgba(12,12,16,0.40))`,
          };
        }
        if (metalLower.includes('rose')) {
          return {
            filter: `brightness(${(0.84 * ambFactor).toFixed(2)}) contrast(1.22) saturate(1.34) drop-shadow(0px 1.2px 1.6px rgba(28,12,6,0.42))`,
          };
        }
        // Gold Gents Chain: rich, deeper 22K gold
        return {
          filter: `brightness(${(0.86 * ambFactor).toFixed(2)}) contrast(1.24) saturate(1.32) drop-shadow(0px 1.2px 1.6px rgba(24,14,2,0.42))`,
        };
      }

      const b = Math.max(1.08, (ambientLight?.brightness ?? 0.98) * 1.14);
      const s = Math.min(1.16, Math.max(0.98, (ambientLight?.saturate ?? 1.0) * 1.08));
      return {
        filter: `brightness(${b.toFixed(2)}) contrast(1.16) saturate(${s.toFixed(
          2
        )}) drop-shadow(0px 1.2px 1.8px rgba(20,10,3,0.34))`,
      };
    }

    const base = enhanceClarity
      ? {
          filter: 'brightness(1.16) contrast(1.13) saturate(1.15)',
          imageRendering: '-webkit-optimize-contrast',
        }
      : {};

    if (!singleEarring || !activeEarringMeta?.aspect) {
      return Object.keys(base).length ? base : undefined;
    }

    // Align the earring's actual piercing post (center for studs, top stud for drops) with TryOnStudio's ear anchor (50% 9%)
    const hFrac = Math.min(1, 1 / (1.5 * Math.max(0.35, activeEarringMeta.aspect)));
    const postYFrac = hFrac * (activeEarringMeta.anchorYRatio ?? 0.11);
    const targetY = 0.09;
    const shiftPct = (targetY - postYFrac) * 100;
    const studScale = activeEarringMeta.isStud ? 'scale(0.38) ' : '';
    return {
      ...base,
      transformOrigin: `50% ${(targetY * 100).toFixed(0)}%`,
      transform: `${studScale}translateY(${shiftPct.toFixed(1)}%)`,
    };
  }, [
    enhanceClarity,
    foldMaangTikka,
    drapeNecklace,
    ambientLight,
    singleEarring,
    activeEarringMeta,
    piece?.category,
    piece?.audience,
    piece?.metal,
    drapeParts?.isClosedChain,
  ]);

  const isGentsChainItem = useMemo(() => {
    const c = (piece?.category || '').toLowerCase();
    const a = (piece?.audience || '').toLowerCase();
    return c.includes('gents') || c.includes('chain') || a === 'mens';
  }, [piece?.category, piece?.audience]);

  if (
    (singleEarring && isSplitting) ||
    (foldMaangTikka && isSplittingTikka) ||
    (drapeNecklace && (isPreparingDrape || (isGentsChainItem && activeUrl && !drapeParts?.url))) ||
    (fitNosePin && isPreparingNosePin)
  ) {
    return <span className={`${className} inline-block pointer-events-none select-none`} aria-hidden="true" />;
  }

  if (foldMaangTikka && resolvedImgUrl) {
    if (tikkaParts) {
      // chainFlexPct is the chain height as a percentage of the pendant height (e.g. 104 = chain is 104% of pendant height).
      // The container is split: chain on top (overflows upward into hair), pendant on bottom (at the hairline).
      const pendantHeightPct = 100 / (1 + chainFlexPct / 100); // pendant's share of total height
      const chainHeightPct = 100 - pendantHeightPct;           // chain's share of total height
      return (
        <div className={`${className} relative select-none flex flex-col`}>
          {/* Chain — sits above the hairline, running up into the hair parting */}
          <img
            src={tikkaParts.chainUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{
              ...clarityStyle,
              height: `${chainHeightPct.toFixed(1)}%`,
              width: '100%',
              objectFit: 'contain',
              objectPosition: 'bottom center',
              flexShrink: 0,
            }}
            className="select-none pointer-events-none"
          />
          {/* Pendant — hangs below the hairline on the forehead */}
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
              height: `${pendantHeightPct.toFixed(1)}%`,
              width: '100%',
              objectFit: 'contain',
              objectPosition: 'top center',
              flexShrink: 0,
            }}
            className="select-none pointer-events-none"
          />
        </div>
      );
    }

    // Fallback when canvas split is unavailable: show full image, clip the upper chain portion
    return (
      <div className={`${className} relative select-none`}>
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
          }}
          className="w-full h-full object-contain object-top select-none"
        />
      </div>
    );
  }

  if (drapeNecklace && drapeParts?.url) {
    const aspect =
      drapeParts.aspect ||
      drapeParts.width / Math.max(1, drapeParts.height) ||
      1;
    const isChainLoop = Boolean(drapeParts.isClosedChain);
    const openingFitScale = isChainLoop
      ? Math.min(1.08, Math.max(1.00, 0.94 / Math.max(0.72, drapeParts.innerOpeningRatio || 0.86)))
      : Math.min(1.24, Math.max(1.02, 0.86 / Math.max(0.46, drapeParts.innerOpeningRatio || 0.66)));
    const widthPct = Math.round(openingFitScale * 100);
    // Keep upper U ends nestled smoothly around both neck curves below the chin,
    // compensating downward for tall hanging bottom pendants so collar never rides into the jaw.
    const targetTopAnchor = isChainLoop
      ? Math.min(0.48, Math.max(0.44, 0.42 * aspect))
      : Math.min(0.50, Math.max(0.24, 0.39 * aspect));
    const verticalLiftPct = ((isChainLoop ? 0.42 : 0.44) - targetTopAnchor) * 100;
    return (
      <div className={`${className} flex items-start justify-center overflow-visible select-none`}>
        <img
          src={drapeParts.url}
          alt={piece?.name || 'Necklace'}
          onError={() => {
            setDrapeState({ sourceUrl: activeUrl, parts: null });
            setFailedCount((prev) => prev + 1);
          }}
          draggable={false}
          style={{
            ...clarityStyle,
            width: `${widthPct}%`,
            height: 'auto',
            maxWidth: 'none',
            transform: isChainLoop
              ? `translateY(${verticalLiftPct.toFixed(1)}%) scale(1.00, 0.98)`
              : `translateY(${verticalLiftPct.toFixed(1)}%)`,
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

  if (foldMaangTikka && piece?.renderSvg) {
    return (
      <span
        className="inline-block pointer-events-none select-none"
        style={{ clipPath: 'inset(48% 0 0 0)' }}
      >
        {piece.renderSvg(className)}
      </span>
    );
  }

  return piece?.renderSvg ? piece.renderSvg(className) : null;
}
