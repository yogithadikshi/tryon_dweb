import React, { useEffect, useMemo, useRef, useState } from 'react';
import heroEmeraldGem from '../assets/hero-emerald-gem.png';
import heroGoldCradle from '../assets/hero-gold-cradle.png';

const TOTAL_TIMELINE_MS = 3800;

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

export default function OpeningShowcase({ onComplete }) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const elapsedRef = useRef(0);
  const rafRef = useRef(null);
  const lastTickRef = useRef(null);
  const completedRef = useRef(false);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      elapsedRef.current = TOTAL_TIMELINE_MS;
      setElapsedMs(TOTAL_TIMELINE_MS);
      if (!completedRef.current && onComplete) {
        completedRef.current = true;
        const t = window.setTimeout(() => onComplete(), 1200);
        return () => window.clearTimeout(t);
      }
      return undefined;
    }

    const tick = (now) => {
      if (lastTickRef.current == null) {
        lastTickRef.current = now;
      }
      const dt = Math.min(120, now - lastTickRef.current) * 1.15;
      lastTickRef.current = now;

      const next = Math.min(TOTAL_TIMELINE_MS, elapsedRef.current + dt);
      elapsedRef.current = next;
      setElapsedMs(next);

      if (next < TOTAL_TIMELINE_MS) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      lastTickRef.current = null;
    };
  }, [onComplete]);

  // After the pendant + chains attach, slide cleanly upward to bring the collection to the top
  useEffect(() => {
    if (completedRef.current || elapsedMs < TOTAL_TIMELINE_MS) {
      return undefined;
    }
    completedRef.current = true;
    const timer = window.setTimeout(() => {
      onComplete?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [elapsedMs, onComplete]);

  // --- Computed Choreography Values inside 1000 x 562.5 coordinate plane (overflow-visible spanning full screen) ---
  // Stage 0 ("CUT TO BE SEEN."): 0ms - 2100ms
  const s0CutProgress = easeOutCubic(elapsedMs / 1000);
  const s0ChainProgress = easeInOutCubic((elapsedMs - 450) / 1200);
  const s0FadeOut = 1 - easeInOutCubic((elapsedMs - 1750) / 380);

  // Stage 1 ("SET IN GOLD."): 2100ms - 4150ms
  const s1In = easeInOutCubic((elapsedMs - 2000) / 420);
  const s1GemDrop = easeOutCubic((elapsedMs - 2450) / 720);
  const s1LeftRightChain = easeInOutCubic((elapsedMs - 2950) / 850);

  const basketOpacity = s1In;
  const basketX = 500;
  const basketY = 318;
  const basketScale = 1.18;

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
    // Stage 1: Sapphire hovers above 3/4 gold cradle pedestal, then drops cleanly inside the 4 prongs
    const hoverY = 158;
    const seatedCradleY = basketY - 12 * basketScale;
    gemY = lerp(hoverY, seatedCradleY, s1GemDrop);
    gemX = basketX;
    gemRotate = lerp(82, 90, s1GemDrop);
    const dropFrac = clamp01(s1GemDrop);
    gemScaleX = lerp(1.06, 0.88, dropFrac);
    gemScaleY = lerp(0.84, 0.92, dropFrac);
    gemScale = lerp(1.16, basketScale * 0.96, s1GemDrop * 0.65);
  }

  // Stage 0 full-screen sweeping S-curve gold chain (edge-to-edge across viewport)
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

  // Stage 1 Necklace Chains: enter smoothly from far screen edges and attach flush onto left & right sides of pendant cradle
  const hookOffsetX = 73 * basketScale;
  const hookY = basketY - 6 * basketScale;

  const reverseLeftCurve = [
    [
      { x: -460, y: 155 },
      { x: -90, y: 215 },
      { x: 250, y: 296 },
      { x: basketX - hookOffsetX, y: hookY },
    ],
  ];
  const reverseRightCurve = [
    [
      { x: 1460, y: 155 },
      { x: 1090, y: 215 },
      { x: 750, y: 296 },
      { x: basketX + hookOffsetX, y: hookY },
    ],
  ];

  const attachProgress = clamp01(s1LeftRightChain);
  const neckLinksLeft = useMemo(
    () => (elapsedMs >= 2900 ? sampleChainLinks(reverseLeftCurve, attachProgress, 10.5) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.round(attachProgress * 120), elapsedMs >= 2900]
  );
  const neckLinksRight = useMemo(
    () => (elapsedMs >= 2900 ? sampleChainLinks(reverseRightCurve, attachProgress, 10.5) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [Math.round(attachProgress * 120), elapsedMs >= 2900]
  );

  return (
    <section
      aria-label="DIKSHI Editorial Opening Showcase"
      className="relative w-full min-h-[calc(100vh-72px)] flex flex-col justify-between overflow-hidden bg-transparent select-none"
    >
      <div className="relative flex-1 w-full max-w-[1680px] mx-auto px-4 sm:px-10 pt-5 pb-4 sm:pt-7 sm:pb-6 flex flex-col justify-between">
        {/* Main Animated Visual Stage (text-free editorial jewel showcase) */}
        <div className="relative flex-1 flex flex-col items-center justify-center min-h-[420px] sm:min-h-[520px]">
          {/* Central 16:9 Choreographed Composition Frame */}
          <div className="relative w-full max-w-[920px] aspect-[16/9] mx-auto flex items-center justify-center">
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

                {/* Clip paths isolating ONLY front prong posts, rounded claw tips, curved mid-gallery bar & bottom base */}
                <clipPath id="cradleFrontProngsClip">
                  <circle cx="74" cy="28" r="32" />
                  <circle cx="488" cy="28" r="32" />
                  <circle cx="60" cy="288" r="28" />
                  <circle cx="502" cy="288" r="28" />
                  <polygon points="30,292 86,292 142,585 96,585" />
                  <polygon points="476,292 532,292 466,585 420,585" />
                  <polygon points="96,386 190,401 281,406 372,401 466,386 456,454 370,466 281,470 192,466 106,454" />
                  <rect x="86" y="544" width="390" height="72" />
                </clipPath>
              </defs>

              {/* Soft Studio Pedestal Shadow */}
              <ellipse
                cx="500"
                cy="428"
                rx={lerp(116, 102, basketOpacity)}
                ry="18"
                fill="url(#studioFloorShadow)"
                opacity="0.92"
              />

              {/* Layer 1: 3/4 4-Prong Gold Pedestal Cradle Rear Half */}
              {basketOpacity > 0.01 && (
                <g
                  opacity={basketOpacity}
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

              {/* Layer 3: Front 4-Prong Cradle Claw Posts & Mid-Bar Occlusion */}
              {basketOpacity > 0.01 && (
                <g
                  opacity={basketOpacity}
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

              {/* Stage 0: Sweeping 18K Gold Cable Chain crossing the sapphire */}
              {stage0ChainLinks.length > 0 && (
                <g
                  opacity={s0FadeOut}
                  style={{ filter: 'drop-shadow(0 5px 5px rgba(40,30,12,0.16))' }}
                >
                  {stage0ChainLinks.map((lnk) => (
                    <GoldChainLink key={`s0-${lnk.key}`} link={lnk} scale={1.65} />
                  ))}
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

              {/* Stage 1: Symmetric Left & Right Gold Chain attaching directly to left & right sides of pendant */}
              {(neckLinksLeft.length > 0 || neckLinksRight.length > 0) && (
                <g style={{ filter: 'drop-shadow(0 6px 6px rgba(45,32,14,0.14))' }}>
                  {neckLinksLeft.map((lnk) => (
                    <GoldChainLink key={`nl-${lnk.key}`} link={lnk} scale={1.42} />
                  ))}
                  {neckLinksRight.map((lnk) => (
                    <GoldChainLink key={`nr-${lnk.key}`} link={lnk} scale={1.42} />
                  ))}

                  {/* Open Circular Gold Jump Rings interlocking onto left & right pendant rims */}
                  {neckLinksLeft.length > 1 && (
                    <circle
                      cx={neckLinksLeft[neckLinksLeft.length - 1].x}
                      cy={neckLinksLeft[neckLinksLeft.length - 1].y}
                      r="7.8"
                      fill="none"
                      stroke="url(#heroChainGold)"
                      strokeWidth="2.7"
                    />
                  )}
                  {neckLinksRight.length > 1 && (
                    <circle
                      cx={neckLinksRight[neckLinksRight.length - 1].x}
                      cy={neckLinksRight[neckLinksRight.length - 1].y}
                      r="7.8"
                      fill="none"
                      stroke="url(#heroChainGold)"
                      strokeWidth="2.7"
                    />
                  )}
                </g>
              )}
            </svg>
          </div>
        </div>
      </div>
    </section>
  );
}
