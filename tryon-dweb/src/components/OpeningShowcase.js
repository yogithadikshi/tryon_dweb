import React, { useEffect, useMemo, useRef, useState } from 'react';
import heroEmeraldGem from '../assets/hero-emerald-gem.png';
import heroGoldBasket from '../assets/hero-gold-basket.png';
import heroGoldCradle from '../assets/hero-gold-cradle.png';
import heroModelNeck from '../assets/hero-model-neck.jpg';

const STAGES = [
  {
    id: 'cut',
    crumb: 'Cut to be Seen',
    headline: 'CUT TO BE SEEN.',
  },
  {
    id: 'set',
    crumb: 'Set in Gold',
    headline: 'SET IN GOLD.',
  },
  {
    id: 'wear',
    crumb: 'Made to Wear',
    headline: 'MADE TO WEAR.',
  },
];

// Stage start times (ms) for an organic ~7.2s editorial opening sequence
const STAGE_START_MS = [0, 2100, 5000];
const TOTAL_TIMELINE_MS = 7000;

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t) {
  const u = clamp01(t);
  return 1 - Math.pow(1 - u, 3);
}

function easeInOutCubic(t) {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Evaluate cubic Bezier point & tangent
function evalCubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const x =
    u * u * u * p0.x +
    3 * u * u * t * p1.x +
    3 * u * t * t * p2.x +
    t * t * t * p3.x;
  const y =
    u * u * u * p0.y +
    3 * u * u * t * p1.y +
    3 * u * t * t * p2.y +
    t * t * t * p3.y;
  const dx =
    3 * u * u * (p1.x - p0.x) +
    6 * u * t * (p2.x - p1.x) +
    3 * t * t * (p3.x - p2.x);
  const dy =
    3 * u * u * (p1.y - p0.y) +
    6 * u * t * (p2.y - p1.y) +
    3 * t * t * (p3.y - p2.y);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { x, y, angle };
}

// Sample uniform-ish links along a sequence of cubic curves
function sampleChainLinks(curves, progress, linkStep = 9.5) {
  if (progress <= 0.005) return [];
  const allPts = [];
  curves.forEach(([p0, p1, p2, p3]) => {
    const steps = 60;
    let prev = evalCubic(p0, p1, p2, p3, 0);
    let accum = 0;
    allPts.push({ ...prev, dist: 0 });
    for (let i = 1; i <= steps; i++) {
      const cur = evalCubic(p0, p1, p2, p3, i / steps);
      accum += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      allPts.push({ ...cur, dist: accum });
      prev = cur;
    }
  });

  // Normalize cumulative distance across segments
  let totalDist = 0;
  for (let i = 1; i < allPts.length; i++) {
    totalDist += Math.hypot(allPts[i].x - allPts[i - 1].x, allPts[i].y - allPts[i - 1].y);
    allPts[i].cum = totalDist;
  }
  if (allPts.length > 0) allPts[0].cum = 0;

  const targetLen = totalDist * clamp01(progress);
  const links = [];
  let cursor = 0;
  let linkIdx = 0;
  for (let d = 0; d <= targetLen; d += linkStep) {
    while (cursor < allPts.length - 1 && (allPts[cursor + 1].cum || 0) < d) {
      cursor++;
    }
    const pt = allPts[cursor];
    if (pt) {
      links.push({
        key: linkIdx,
        x: pt.x,
        y: pt.y,
        angle: pt.angle,
        flat: linkIdx % 2 === 0,
      });
      linkIdx++;
    }
  }
  return links;
}

function GoldChainLink({ link, scale = 1 }) {
  if (link.flat) {
    return (
      <g
        transform={`translate(${link.x.toFixed(1)}, ${link.y.toFixed(1)}) rotate(${link.angle.toFixed(1)}) scale(${scale})`}
      >
        <ellipse
          cx="0"
          cy="0"
          rx="6.6"
          ry="3.4"
          fill="none"
          stroke="url(#heroChainGold)"
          strokeWidth="2.35"
        />
        <path
          d="M -3.8 -2.0 Q 0 -3.4 3.8 -2.0"
          fill="none"
          stroke="#FFF7D6"
          strokeWidth="0.75"
          strokeLinecap="round"
          opacity="0.85"
        />
      </g>
    );
  }
  return (
    <g
      transform={`translate(${link.x.toFixed(1)}, ${link.y.toFixed(1)}) rotate(${link.angle.toFixed(1)}) scale(${scale})`}
    >
      <rect
        x="-4.9"
        y="-1.5"
        width="9.8"
        height="3.0"
        rx="1.5"
        fill="url(#heroChainGoldEdge)"
        stroke="#8C621B"
        strokeWidth="0.45"
      />
      <line
        x1="-3.0"
        y1="-0.5"
        x2="3.0"
        y2="-0.5"
        stroke="#FFF8DC"
        strokeWidth="0.6"
        strokeLinecap="round"
        opacity="0.8"
      />
    </g>
  );
}

export default function OpeningShowcase({ onExploreClick, onComplete }) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const rafRef = useRef(null);
  const lastTickRef = useRef(null);
  const completedRef = useRef(false);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setElapsedMs(TOTAL_TIMELINE_MS);
      if (!completedRef.current && onComplete) {
        completedRef.current = true;
        const t = window.setTimeout(() => onComplete(), 1200);
        return () => window.clearTimeout(t);
      }
      return undefined;
    }

    if (isPaused) {
      lastTickRef.current = null;
      return undefined;
    }

    const tick = (now) => {
      if (lastTickRef.current == null) {
        lastTickRef.current = now;
      }
      const dt = Math.min(64, now - lastTickRef.current);
      lastTickRef.current = now;

      setElapsedMs((prev) => {
        if (prev >= TOTAL_TIMELINE_MS) {
          return TOTAL_TIMELINE_MS;
        }
        return Math.min(TOTAL_TIMELINE_MS, prev + dt);
      });

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      lastTickRef.current = null;
    };
  }, [isPaused, onComplete]);

  // After the opening sequence settles on "MADE TO WEAR.", pause briefly then trigger the slide-up reveal
  useEffect(() => {
    if (isPaused || completedRef.current || elapsedMs < TOTAL_TIMELINE_MS) {
      return undefined;
    }
    completedRef.current = true;
    const timer = window.setTimeout(() => {
      onComplete?.();
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [elapsedMs, isPaused, onComplete]);

  const activeStageIndex = useMemo(() => {
    if (elapsedMs >= STAGE_START_MS[2]) return 2;
    if (elapsedMs >= STAGE_START_MS[1]) return 1;
    return 0;
  }, [elapsedMs]);

  const jumpToStage = (idx) => {
    const clamped = Math.max(0, Math.min(STAGES.length - 1, idx));
    // Lock cleanly onto each iconic stage frame (Stage 1 shows exact cradle seating + incoming jump-ring chain ends)
    const targetOffsets = [1650, 3850, TOTAL_TIMELINE_MS];
    setElapsedMs(targetOffsets[clamped]);
    setIsPaused(true);
  };

  // --- Computed Choreography Values inside 1000 x 562.5 coordinate plane (with overflow-visible spanning full screen) ---
  // Model neck hollow / collar rest point: wornAnchorX = 476, wornAnchorY = 336

  // Stage 0 ("CUT TO BE SEEN."): 0ms - 2100ms
  const s0CutProgress = easeOutCubic(elapsedMs / 1000);
  const s0ChainProgress = easeInOutCubic((elapsedMs - 450) / 1200);
  const s0FadeOut = 1 - easeInOutCubic((elapsedMs - 1750) / 380);

  // Stage 1 ("SET IN GOLD."): 2100ms - 5000ms
  const s1In = easeInOutCubic((elapsedMs - 2000) / 420);
  const s1GemDrop = easeOutCubic((elapsedMs - 2450) / 720);
  const s1LeftRightChain = easeInOutCubic((elapsedMs - 3050) / 950);
  const s1Lift = easeInOutCubic((elapsedMs - 4050) / 850);

  // Stage 2 ("MADE TO WEAR."): 5000ms - 7000ms
  const s2ModelReveal = easeInOutCubic((elapsedMs - 4950) / 850);

  // Pendant & Model target center (aligned accurately to model's throat base / sternal hollow):
  const wornAnchorX = 476;
  const wornAnchorY = 336;

  // Basket mount position & scale: prominent 3D cradle during gem drop, seamlessly handing off to upright pendant basket as it lifts
  const basketOpacity = s1In;
  const cradleFade = 1 - clamp01((s1Lift - 0.05) / 0.55);
  const uprightFade = clamp01((s1Lift - 0.25) / 0.55);
  const basketX = lerp(500, wornAnchorX, Math.max(s1Lift * 0.45, s2ModelReveal));
  const basketY = lerp(318, wornAnchorY, Math.max(s1Lift * 0.35, s2ModelReveal));
  const stage1BasketScale = lerp(1.18, 1.02, s1Lift);
  const basketScale = lerp(stage1BasketScale, 0.50, s2ModelReveal);

  let gemX = 500;
  let gemY = 278;
  let gemScale = 1.65;
  let gemScaleX = 1;
  let gemScaleY = 1;
  let gemRotate = 0;

  if (elapsedMs < 2050) {
    // Stage 0: Bold oversized floating faceted sapphire gently straightens upright
    gemX = 500;
    gemY = lerp(290, 276, s0CutProgress);
    gemScale = lerp(1.48, 1.68, s0CutProgress);
    gemRotate = lerp(-14, 0, s0CutProgress);
  } else {
    // Stage 1 -> 3: Gem hovers above 3/4 cradle (angled sideways/foreshortened like reference),
    // drops snugly INSIDE the 4 prongs, then rotates upright as the necklace lifts onto the model.
    const hoverY = 158;
    const seatedCradleY = basketY - 12 * basketScale;
    const seatedY = lerp(seatedCradleY, basketY, uprightFade);
    gemY = lerp(hoverY, seatedY, s1GemDrop);
    gemX = basketX;
    // Cradle perspective: slightly rotated sideways oval look while dropping into 3/4 pedestal, straightening upright at lift
    const cradleRotate = lerp(90, 0, s1Lift);
    gemRotate = lerp(cradleRotate - 8, cradleRotate, s1GemDrop);
    const cradleGemScaleX = lerp(1.06, 0.88, s1DropEase(s1GemDrop));
    const cradleGemScaleY = lerp(0.84, 0.92, s1DropEase(s1GemDrop));
    gemScaleX = lerp(cradleGemScaleX, 1, s1Lift);
    gemScaleY = lerp(cradleGemScaleY, 1, s1Lift);
    gemScale = lerp(1.16, basketScale * 0.96, Math.max(s1GemDrop * 0.65, s1Lift));
  }

  function s1DropEase(v) {
    return clamp01(v);
  }

  // Stage 0 full-screen sweeping S-curve gold chain (edge-to-edge across the viewport)
  const stage0Curve = [
    [
      { x: -460, y: 78 },
      { x: -80, y: 125 },
      { x: 110, y: 315 },
      { x: 340, y: 332 },
    ],
    [
      { x: 340, y: 332 },
      { x: 565, y: 348 },
      { x: 960, y: 310 },
      { x: 1480, y: 428 },
    ],
  ];
  const stage0ChainLinks = useMemo(
    () => (elapsedMs < 2250 ? sampleChainLinks(stage0Curve, s0ChainProgress, 13.5) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.round(s0ChainProgress * 120), elapsedMs < 2250]
  );

  // Stage 1-3 Necklace V/U Loop Curves:
  // While in 3/4 cradle (s1Lift near 0), left & right chains enter symmetrically from screen edges with open jump rings
  // hovering beside the left & right side gallery loops of the pedestal mount (`basketX ± 118*scale`).
  // During s1Lift (0 -> 1), they hook cleanly onto the upright pendant bail and arc up overhead.
  const bailX = basketX;
  const bailY = basketY - 82 * basketScale;
  const cradleHookOffsetX = lerp(128 * basketScale, 5 * basketScale, s1Lift);
  const cradleHookY = lerp(basketY - 12 * basketScale, bailY, s1Lift);

  const topLeftStart = {
    x: lerp(-460, lerp(500, 372, s2ModelReveal), s1Lift),
    y: lerp(155, lerp(62, 198, s2ModelReveal), s1Lift),
  };
  const topRightStart = {
    x: lerp(1460, lerp(500, 574, s2ModelReveal), s1Lift),
    y: lerp(155, lerp(62, 196, s2ModelReveal), s1Lift),
  };

  const leftNeckCurve = [
    [
      { x: bailX - cradleHookOffsetX, y: cradleHookY },
      {
        x: lerp(175, lerp(345, 424, s2ModelReveal), Math.max(s1Lift, s2ModelReveal)),
        y: lerp(302, 266, s2ModelReveal),
      },
      {
        x: lerp(-120, lerp(312, 386, s2ModelReveal), s1Lift),
        y: lerp(215, lerp(100, 224, s2ModelReveal), s1Lift),
      },
      topLeftStart,
    ],
  ];

  const rightNeckCurve = [
    [
      { x: bailX + cradleHookOffsetX, y: cradleHookY },
      {
        x: lerp(825, lerp(655, 528, s2ModelReveal), Math.max(s1Lift, s2ModelReveal)),
        y: lerp(302, 266, s2ModelReveal),
      },
      {
        x: lerp(1120, lerp(688, 560, s2ModelReveal), s1Lift),
        y: lerp(215, lerp(100, 222, s2ModelReveal), s1Lift),
      },
      topRightStart,
    ],
  ];

  // Animate chain flying IN from outer edges toward the bail during Stage 1, then stay fully connected
  const attachProgress = clamp01(s1LeftRightChain);
  const reverseLeftCurve = [
    [
      topLeftStart,
      leftNeckCurve[0][2],
      leftNeckCurve[0][1],
      leftNeckCurve[0][0],
    ],
  ];
  const reverseRightCurve = [
    [
      topRightStart,
      rightNeckCurve[0][2],
      rightNeckCurve[0][1],
      rightNeckCurve[0][0],
    ],
  ];

  const neckLinksLeft = useMemo(
    () =>
      elapsedMs >= 3150
        ? sampleChainLinks(reverseLeftCurve, attachProgress, lerp(10.5, 7.5, s2ModelReveal))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.round(attachProgress * 100), Math.round(s1Lift * 60), Math.round(s2ModelReveal * 60), elapsedMs >= 3150]
  );
  const neckLinksRight = useMemo(
    () =>
      elapsedMs >= 3150
        ? sampleChainLinks(reverseRightCurve, attachProgress, lerp(10.5, 7.5, s2ModelReveal))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.round(attachProgress * 100), Math.round(s1Lift * 60), Math.round(s2ModelReveal * 60), elapsedMs >= 3150]
  );

  // Headline & Banner placement:
  const currentStage = STAGES[activeStageIndex];
  const isModelStage = activeStageIndex === 2;
  const claspOpacity = clamp01((s1Lift - 0.55) / 0.35) * (1 - clamp01(s2ModelReveal * 1.4));

  return (
    <section
      aria-label="DIKSHI Editorial Opening Showcase"
      className="relative w-full min-h-[calc(100vh-72px)] flex flex-col justify-between overflow-hidden border-b border-[#E7E2D8] select-none"
      style={{
        background:
          'radial-gradient(ellipse 85% 75% at 50% 42%, #FAF8F3 0%, #F4F0E7 62%, #ECE7DC 100%)',
      }}
    >
      {/* Subtle Studio Daylight Shadow Overlay (matches top-right soft window light in reference) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(125deg, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 45%, rgba(210,198,176,0.14) 100%)',
        }}
      />

      <div className="relative flex-1 w-full max-w-[1680px] mx-auto px-4 sm:px-10 pt-3 pb-4 sm:pt-4 sm:pb-6 flex flex-col justify-between">
        {/* Top Breadcrumb Trail (matches "Home > Atelier > Stage") */}
        <div className="flex items-center justify-between gap-4 mb-3 sm:mb-4">
          <nav aria-label="Showcase breadcrumb" className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#6B665D]">
            <button
              type="button"
              onClick={() => jumpToStage(0)}
              className="hover:text-[#1A1A1A] transition-colors"
            >
              Home
            </button>
            <span aria-hidden="true">&gt;</span>
            <button
              type="button"
              onClick={() => onExploreClick?.() || onComplete?.()}
              className="hover:text-[#1A1A1A] transition-colors"
            >
              DIKSHI Studio
            </button>
            <span aria-hidden="true">&gt;</span>
            <span className="text-[#1F1E1B] font-medium">{currentStage.crumb}</span>
          </nav>

          <button
            type="button"
            onClick={() => {
              completedRef.current = false;
              setElapsedMs(0);
              setIsPaused(false);
            }}
            className="text-[11px] font-medium tracking-[0.14em] uppercase text-[#6B665D] hover:text-[#1A1A1A] transition-colors"
            title="Replay opening sequence"
          >
            Replay ↺
          </button>
        </div>

        {/* Main Animated Editorial Stage */}
        <div className="relative flex-1 flex flex-col items-center justify-center min-h-[420px] sm:min-h-[520px]">
          {/* Top Editorial Headline */}
          <div className="relative z-20 text-center transition-all duration-500 mb-2.5">
            <h2
              key={currentStage.id}
              className="font-editorial text-[32px] sm:text-[46px] lg:text-[54px] font-medium tracking-[0.06em] text-[#181818] uppercase leading-tight"
            >
              {currentStage.headline}
            </h2>
          </div>

          {/* Central 16:9 Choreographed Composition Frame */}
          <div className="relative w-full max-w-[920px] aspect-[16/9] mx-auto flex items-center justify-center">
            {/* Stage 2-3 Sunlit Editorial Portrait Backdrop */}
            <div
              className="absolute inset-0 overflow-hidden shadow-[0_22px_55px_rgba(32,26,18,0.12)]"
              style={{
                opacity: s2ModelReveal,
                borderRadius: '4px',
              }}
            >
              <img
                src={heroModelNeck}
                alt="Editorial model wearing sapphire gold pendant necklace"
                className="w-full h-full object-cover object-center"
                draggable={false}
              />
              {/* Subtle warm vignette matching video portrait lighting */}
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'radial-gradient(ellipse 80% 75% at 50% 45%, rgba(255,255,255,0) 55%, rgba(45,32,18,0.14) 100%)',
                }}
              />
            </div>

            {/* Unified Interactive Layered Stage (1000 x 562.5 coordinate plane) */}
            <svg
              viewBox="0 0 1000 562.5"
              className="relative z-10 w-full h-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="heroChainGold" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#9E7121" />
                  <stop offset="35%" stopColor="#ECCB79" />
                  <stop offset="55%" stopColor="#FFF0B8" />
                  <stop offset="80%" stopColor="#C9993E" />
                  <stop offset="100%" stopColor="#855913" />
                </linearGradient>
                <linearGradient id="heroChainGoldEdge" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#FCE79D" />
                  <stop offset="50%" stopColor="#C9973B" />
                  <stop offset="100%" stopColor="#7C5312" />
                </linearGradient>
                <radialGradient id="studioFloorShadow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#1B1914" stopOpacity="0.28" />
                  <stop offset="55%" stopColor="#1B1914" stopOpacity="0.09" />
                  <stop offset="100%" stopColor="#1B1914" stopOpacity="0" />
                </radialGradient>

                {/* Clip paths isolating front half of 3/4 cradle (front posts, mid bar, bottom base & 4 corner tips) leaving trapezoid window open */}
                <clipPath id="cradleFrontProngsClip">
                  <circle cx="74" cy="28" r="32" />
                  <circle cx="488" cy="28" r="32" />
                  <polygon points="14,248 124,248 156,592 84,592" />
                  <polygon points="438,248 548,248 478,592 406,592" />
                  <polygon points="92,374 470,374 458,468 104,468" />
                  <rect x="86" y="544" width="390" height="72" />
                </clipPath>

                {/* Clip paths isolating ONLY the bail + 4 curved front claw tips for upright pendant mount */}
                <clipPath id="basketFrontProngsClip">
                  <rect x="205" y="0" width="115" height="156" />
                  <circle cx="105" cy="268" r="46" />
                  <circle cx="418" cy="268" r="46" />
                  <circle cx="105" cy="642" r="46" />
                  <circle cx="418" cy="642" r="46" />
                </clipPath>
              </defs>

              {/* Soft Studio Pedestal Shadow (visible when piece stands on ivory studio floor) */}
              <ellipse
                cx="500"
                cy="428"
                rx={lerp(116, 102, basketOpacity)}
                ry="18"
                fill="url(#studioFloorShadow)"
                opacity={(1 - s2ModelReveal) * 0.92}
              />

              {/* Layer 1A: 3/4 4-Prong Gold Pedestal Cradle Rear Half (matches exact reference mounting stage) */}
              {basketOpacity > 0.01 && cradleFade > 0.01 && (
                <g
                  opacity={basketOpacity * cradleFade}
                  transform={`translate(${basketX.toFixed(1)}, ${basketY.toFixed(1)}) scale(${basketScale.toFixed(4)})`}
                >
                  <image
                    href={heroGoldCradle}
                    x="-80"
                    y="-87"
                    width="160"
                    height="174"
                    preserveAspectRatio="xMidYMid meet"
                    style={{ filter: 'drop-shadow(0 12px 14px rgba(32,26,16,0.18))' }}
                  />
                </g>
              )}

              {/* Layer 1B: Upright Pendant Basket Rear Gallery (appears cleanly during necklace lift onto collarbone) */}
              {basketOpacity > 0.01 && uprightFade > 0.01 && (
                <g
                  opacity={basketOpacity * uprightFade}
                  transform={`translate(${basketX.toFixed(1)}, ${basketY.toFixed(1)}) scale(${basketScale.toFixed(4)})`}
                >
                  <image
                    href={heroGoldBasket}
                    x="-66"
                    y="-112"
                    width="132"
                    height="207"
                    preserveAspectRatio="xMidYMid meet"
                    style={{
                      filter:
                        s2ModelReveal > 0.1
                          ? 'drop-shadow(0 5px 8px rgba(42,24,10,0.28))'
                          : 'drop-shadow(0 10px 14px rgba(32,26,16,0.18))',
                    }}
                  />
                </g>
              )}

              {/* Layer 2: Photorealistic Faceted Deep Sapphire Oval Gem */}
              <g
                transform={`translate(${gemX.toFixed(1)}, ${gemY.toFixed(1)}) scale(${(gemScale * gemScaleX).toFixed(4)}, ${(gemScale * gemScaleY).toFixed(4)}) rotate(${gemRotate.toFixed(2)})`}
              >
                <image
                  href={heroEmeraldGem}
                  x="-54"
                  y="-74.6"
                  width="108"
                  height="149.2"
                  preserveAspectRatio="xMidYMid meet"
                  style={{
                    filter:
                      elapsedMs < 2050
                        ? 'drop-shadow(0 14px 16px rgba(10,20,48,0.24))'
                        : 'drop-shadow(0 3px 6px rgba(8,16,38,0.28))',
                  }}
                />
              </g>

              {/* Layer 3A: Front 4-Prong Cradle Claw Posts & Mid-Bar Occlusion */}
              {basketOpacity > 0.01 && cradleFade > 0.01 && (
                <g
                  opacity={basketOpacity * cradleFade}
                  transform={`translate(${basketX.toFixed(1)}, ${basketY.toFixed(1)}) scale(${basketScale.toFixed(4)})`}
                >
                  <svg x="-80" y="-87" width="160" height="174" viewBox="0 0 562 612" overflow="visible">
                    <g clipPath="url(#cradleFrontProngsClip)">
                      <image
                        href={heroGoldCradle}
                        x="0"
                        y="0"
                        width="562"
                        height="612"
                        preserveAspectRatio="none"
                      />
                    </g>
                  </svg>
                </g>
              )}

              {/* Layer 3B: Front Upright Gold Prong Claw Tips + Top Bail */}
              {basketOpacity > 0.01 && uprightFade > 0.01 && (
                <g
                  opacity={basketOpacity * uprightFade}
                  transform={`translate(${basketX.toFixed(1)}, ${basketY.toFixed(1)}) scale(${basketScale.toFixed(4)})`}
                >
                  <svg x="-66" y="-112" width="132" height="207" viewBox="0 0 523 819" overflow="visible">
                    <g clipPath="url(#basketFrontProngsClip)">
                      <image
                        href={heroGoldBasket}
                        x="0"
                        y="0"
                        width="523"
                        height="819"
                        preserveAspectRatio="none"
                      />
                    </g>
                  </svg>
                </g>
              )}

              {/* Stage 0: Sweeping 18K Gold Cable Chain crossing the emerald */}
              {stage0ChainLinks.length > 0 && (
                <g
                  opacity={s0FadeOut}
                  style={{ filter: 'drop-shadow(0 5px 5px rgba(40,30,12,0.16))' }}
                >
                  {stage0ChainLinks.map((lnk) => (
                    <GoldChainLink key={`s0-${lnk.key}`} link={lnk} scale={1.65} />
                  ))}
                  {/* Gold terminal end ring */}
                  {stage0ChainLinks.length > 2 && (
                    <circle
                      cx={stage0ChainLinks[stage0ChainLinks.length - 1].x}
                      cy={stage0ChainLinks[stage0ChainLinks.length - 1].y}
                      r="6"
                      fill="none"
                      stroke="url(#heroChainGold)"
                      strokeWidth="2.4"
                    />
                  )}
                </g>
              )}

              {/* Stage 1-3: Symmetric Left & Right Gold Chain attaching to pendant bail */}
              {(neckLinksLeft.length > 0 || neckLinksRight.length > 0) && (
                <g
                  style={{
                    filter:
                      s2ModelReveal > 0.1
                        ? 'drop-shadow(0 3px 4px rgba(55,32,12,0.32))'
                        : 'drop-shadow(0 6px 6px rgba(45,32,14,0.14))',
                  }}
                >
                  {neckLinksLeft.map((lnk, i) => (
                    <g
                      key={`nl-${lnk.key}`}
                      opacity={
                        s2ModelReveal > 0.1 && i < 3
                          ? lerp(1, (i + 1) / 4, s2ModelReveal)
                          : 1
                      }
                    >
                      <GoldChainLink link={lnk} scale={lerp(1.42, 0.76, s2ModelReveal)} />
                    </g>
                  ))}
                  {neckLinksRight.map((lnk, i) => (
                    <g
                      key={`nr-${lnk.key}`}
                      opacity={
                        s2ModelReveal > 0.1 && i < 3
                          ? lerp(1, (i + 1) / 4, s2ModelReveal)
                          : 1
                      }
                    >
                      <GoldChainLink link={lnk} scale={lerp(1.42, 0.76, s2ModelReveal)} />
                    </g>
                  ))}

                  {/* Open Circular Gold Jump Rings at tips of approaching chains (matches Set in Gold hook shot) */}
                  {cradleFade > 0.1 && neckLinksLeft.length > 1 && (
                    <circle
                      cx={neckLinksLeft[neckLinksLeft.length - 1].x}
                      cy={neckLinksLeft[neckLinksLeft.length - 1].y}
                      r="8.2"
                      fill="none"
                      stroke="url(#heroChainGold)"
                      strokeWidth="2.8"
                      opacity={cradleFade}
                    />
                  )}
                  {cradleFade > 0.1 && neckLinksRight.length > 1 && (
                    <circle
                      cx={neckLinksRight[neckLinksRight.length - 1].x}
                      cy={neckLinksRight[neckLinksRight.length - 1].y}
                      r="8.2"
                      fill="none"
                      stroke="url(#heroChainGold)"
                      strokeWidth="2.8"
                      opacity={cradleFade}
                    />
                  )}

                  {/* Gold Lobster Clasp at top center before fading behind the model's neck */}
                  {claspOpacity > 0.02 && (
                    <g opacity={claspOpacity} transform="translate(500, 62) scale(1.35)">
                      <ellipse cx="-8" cy="0" rx="3.2" ry="2.3" fill="none" stroke="url(#heroChainGold)" strokeWidth="1.7" />
                      <path
                        d="M -4 0 C -2 -4 6 -5 9 0 C 6 5 -2 4 -4 0 Z"
                        fill="url(#heroChainGold)"
                        stroke="#7B5212"
                        strokeWidth="0.7"
                      />
                      <circle cx="9.5" cy="0" r="2.8" fill="none" stroke="url(#heroChainGold)" strokeWidth="1.7" />
                    </g>
                  )}
                </g>
              )}
            </svg>

            {/* Pagination Dots Positioned Inside Bottom of Editorial Frame on Made to Wear stage */}
            <div
              className="absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 transition-all duration-300"
              style={{
                bottom: isModelStage ? '12px' : '8px',
              }}
              role="tablist"
              aria-label="Showcase steps"
            >
              {STAGES.map((st, idx) => {
                const isActive = idx === activeStageIndex;
                return (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={st.crumb}
                    onClick={() => jumpToStage(idx)}
                    className={`rounded-full transition-all duration-200 ${
                      isActive
                        ? isModelStage
                          ? 'w-2 h-2 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.45)]'
                          : 'w-2 h-2 bg-[#1A1A1A]'
                        : isModelStage
                        ? 'w-1.5 h-1.5 bg-white/55 hover:bg-white/90'
                        : 'w-1.5 h-1.5 bg-[#A8A296] hover:bg-[#5E594F]'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
