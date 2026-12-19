import React, { useEffect, useRef, useState } from 'react';
import catalogRing from '../assets/catalog-ring.png';
import mensIcon from '../assets/mens-icon.png';
import womensIcon from '../assets/womens-icon.png';

function WomensGoldIcon({ isActive }) {
  return (
    <span
      className="gold-nav-icon-wrap womens-icon-wrap w-9 h-9 sm:w-10 sm:h-10"
      data-active={isActive ? 'true' : 'false'}
      aria-hidden="true"
    >
      <img
        src={womensIcon}
        alt=""
        className="womens-icon-img w-full h-full object-contain select-none"
        draggable={false}
      />

      <svg
        viewBox="0 0 100 100"
        fill="none"
        className="womens-hover-overlay pointer-events-none absolute inset-0 w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id="womensHairWaveGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFE1B8" stopOpacity="0" />
            <stop offset="32%" stopColor="#FFD8A6" stopOpacity="0.38" />
            <stop offset="50%" stopColor="#FFF7DE" stopOpacity="0.82" />
            <stop offset="68%" stopColor="#F7BE84" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#FFE1B8" stopOpacity="0" />
          </linearGradient>
          <clipPath id="womensHairWaveClip">
            <path d="M 48 8 C 32 10 22 25 20 42 C 14 55 17 70 28 79 L 36 74 C 28 63 29 48 34 32 C 39 21 47 17 53 18 C 60 19 66 28 69 40 C 71 50 69 57 74 62 C 79 54 78 38 71 26 C 65 14 58 8 48 8 Z" />
          </clipPath>
        </defs>

        {/* Warm curved highlight sweeping along the hair waves */}
        <g clipPath="url(#womensHairWaveClip)" style={{ mixBlendMode: 'screen' }}>
          <rect
            x="10"
            y="8"
            width="72"
            height="28"
            rx="14"
            fill="url(#womensHairWaveGrad)"
            className="womens-hair-shimmer"
          />
        </g>

        {/* Pendant 4-point star twinkle */}
        <path
          d="M 50.5 64.5 L 52.1 71.4 L 59 73 L 52.1 74.6 L 50.5 81.5 L 48.9 74.6 L 42 73 L 48.9 71.4 Z"
          fill="#FFF8DC"
          className="womens-pendant-sparkle"
        />

        {/* Soft glints on left and right earrings */}
        <path
          d="M 35.5 39.5 L 36.6 43.9 L 41 45 L 36.6 46.1 L 35.5 50.5 L 34.4 46.1 L 30 45 L 34.4 43.9 Z"
          fill="#FFF8DC"
          className="womens-earring-glint womens-earring-glint--left"
        />
        <path
          d="M 65.5 39.5 L 66.6 43.9 L 71 45 L 66.6 46.1 L 65.5 50.5 L 64.4 46.1 L 60 45 L 64.4 43.9 Z"
          fill="#FFF8DC"
          className="womens-earring-glint womens-earring-glint--right"
        />
      </svg>
    </span>
  );
}

function MensGoldIcon({ isActive }) {
  return (
    <span
      className="gold-nav-icon-wrap mens-icon-wrap w-9 h-9 sm:w-10 sm:h-10"
      data-active={isActive ? 'true' : 'false'}
      aria-hidden="true"
    >
      <img
        src={mensIcon}
        alt=""
        className="mens-icon-img w-full h-full object-contain select-none"
        draggable={false}
      />

      <svg
        viewBox="0 0 100 100"
        fill="none"
        className="mens-hover-overlay pointer-events-none absolute inset-0 w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id="mensCollarGleamGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFE566" stopOpacity="0" />
            <stop offset="36%" stopColor="#FFE885" stopOpacity="0.48" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="64%" stopColor="#FFE885" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#FFE566" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="mensHairTopGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFD76E" stopOpacity="0" />
            <stop offset="34%" stopColor="#FFE88F" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#FFFBE6" stopOpacity="0.92" />
            <stop offset="66%" stopColor="#FFE88F" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FFD76E" stopOpacity="0" />
          </linearGradient>
          <clipPath id="mensCollarClip">
            <path d="M 35 55 L 48 67 L 52 67 L 65 55 L 84 67 L 80 86 Q 50 93 20 86 L 16 67 Z" />
          </clipPath>
          <clipPath id="mensHairTopClip">
            <path d="M 28 29 Q 27 11 49 8 Q 71 10 72 29 Q 60 22 49 23 Q 38 22 28 29 Z" />
          </clipPath>
        </defs>

        {/* Crisp diagonal metallic gleam across shirt collar & button */}
        <g clipPath="url(#mensCollarClip)" style={{ mixBlendMode: 'screen' }}>
          <rect
            x="32"
            y="50"
            width="24"
            height="46"
            fill="url(#mensCollarGleamGrad)"
            className="mens-collar-gleam"
          />
        </g>

        {/* Top hair highlight shift following collar gleam */}
        <g clipPath="url(#mensHairTopClip)" style={{ mixBlendMode: 'screen' }}>
          <rect
            x="34"
            y="5"
            width="26"
            height="28"
            fill="url(#mensHairTopGrad)"
            className="mens-hair-top-highlight"
          />
        </g>
      </svg>
    </span>
  );
}

function CatalogBookLines({ side }) {
  const xStart = side === 'left' ? 21 : 54;
  const rows = [
    { y: 23, w: 18 },
    { y: 28, w: 22 },
    { y: 33, w: 20 },
    { y: 38, w: 23 },
    { y: 43, w: 16 },
  ];

  return (
    <g stroke="#8F5509" strokeWidth="2" strokeLinecap="round" opacity="0.92">
      {rows.map((row) => (
        <line
          key={`${side}-${row.y}`}
          x1={xStart}
          y1={row.y}
          x2={xStart + row.w}
          y2={row.y - 0.8}
        />
      ))}
    </g>
  );
}

function CatalogFlippingLeaf({ className, gradId }) {
  return (
    <span className={`catalog-flip-page ${className}`}>
      <svg viewBox="0 0 50 72" fill="none" className="block w-full h-full overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="30%" x2="100%" y2="70%">
            <stop offset="0%" stopColor="#D69C33" />
            <stop offset="30%" stopColor="#FCE7A6" />
            <stop offset="76%" stopColor="#FFF5D1" />
            <stop offset="100%" stopColor="#E4B14A" />
          </linearGradient>
        </defs>
        <path
          d="M 0 23 Q 14 12 32 14 L 35 50 Q 16 49 0 59 Z"
          fill={`url(#${gradId})`}
          stroke="#7A4405"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <g stroke="#8F5509" strokeWidth="2" strokeLinecap="round" opacity="0.95">
          <line x1="5" y1="23" x2="24" y2="21.5" />
          <line x1="5" y1="28" x2="27" y2="26.5" />
          <line x1="5" y1="33" x2="25" y2="31.5" />
          <line x1="5" y1="38" x2="28" y2="36.5" />
          <line x1="5" y1="43" x2="21" y2="42" />
        </g>
      </svg>
    </span>
  );
}

function CatalogGoldIcon({ isActive }) {
  return (
    <span
      className="gold-nav-icon-wrap w-9 h-9 sm:w-10 sm:h-10"
      data-active={isActive ? 'true' : 'false'}
      aria-hidden="true"
    >
      <img
        src={catalogRing}
        alt=""
        className="gold-nav-icon-img block w-full h-full shrink-0 object-contain select-none"
        draggable={false}
      />

      {/* Open golden book inside ring with one-by-one flipping pages */}
      <span
        className="catalog-book-stage"
        style={{ left: '15%', right: '15%', top: '26%', bottom: '20%' }}
      >
        <svg viewBox="0 0 100 72" fill="none" className="gold-nav-icon-img block w-full h-full overflow-visible">
          <defs>
            <linearGradient id="catalogCoverGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#A65E05" />
              <stop offset="25%" stopColor="#E9B23E" />
              <stop offset="50%" stopColor="#9E5604" />
              <stop offset="75%" stopColor="#EEBC4B" />
              <stop offset="100%" stopColor="#A65E05" />
            </linearGradient>
            <linearGradient id="catalogLeftPageGrad" x1="0%" y1="40%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#E7B84F" />
              <stop offset="45%" stopColor="#FCE9AA" />
              <stop offset="82%" stopColor="#F4D076" />
              <stop offset="100%" stopColor="#C98D26" />
            </linearGradient>
            <linearGradient id="catalogRightPageGrad" x1="0%" y1="50%" x2="100%" y2="40%">
              <stop offset="0%" stopColor="#C98D26" />
              <stop offset="20%" stopColor="#F4D076" />
              <stop offset="60%" stopColor="#FCE9AA" />
              <stop offset="100%" stopColor="#E5B44B" />
            </linearGradient>
          </defs>

          {/* Outer gold hardcover base & central spine */}
          <path
            d="M 4 56 L 9 20 L 14 20 L 11 55 Q 30 52 46 61 Q 50 65 54 61 Q 70 52 89 55 L 86 20 L 91 20 L 96 56 L 95 60 Q 73 57 54 65 Q 50 69 46 65 Q 27 57 5 60 Z"
            fill="url(#catalogCoverGrad)"
            stroke="#753F04"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Left & right fanned lower page edges */}
          <path
            d="M 8 54 L 12 18 Q 31 16 49 24 L 50 59 Q 31 50 8 54 Z"
            fill="#DCAC44"
            stroke="#7A4405"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M 92 54 L 88 18 Q 69 16 51 24 L 50 59 Q 69 50 92 54 Z"
            fill="#DCAC44"
            stroke="#7A4405"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M 11 52 L 15 17" stroke="#8C530A" strokeWidth="1.4" />
          <path d="M 89 52 L 85 17" stroke="#8C530A" strokeWidth="1.4" />

          {/* Static left & right open book pages */}
          <path
            d="M 15 50 L 18 14 Q 36 12 50 23 L 50 59 Q 34 49 15 50 Z"
            fill="url(#catalogLeftPageGrad)"
            stroke="#7A4405"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M 50 23 Q 64 12 82 14 L 85 50 Q 66 49 50 59 Z"
            fill="url(#catalogRightPageGrad)"
            stroke="#7A4405"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          <CatalogBookLines side="left" />
          <CatalogBookLines side="right" />
        </svg>

        {/* Three staggered turning pages flipping one by one */}
        <CatalogFlippingLeaf className="catalog-flip-page--1" gradId="catalogFlipGrad1" />
        <CatalogFlippingLeaf className="catalog-flip-page--2" gradId="catalogFlipGrad2" />
        <CatalogFlippingLeaf className="catalog-flip-page--3" gradId="catalogFlipGrad3" />
      </span>
    </span>
  );
}

function useTapPulse(durationMs = 1150) {
  const [tapped, setTapped] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const triggerTap = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setTapped(false);
    // Double-rAF ensures CSS animation restarts cleanly on consecutive taps
    requestAnimationFrame(() => {
      setTapped(true);
      timerRef.current = setTimeout(() => setTapped(false), durationMs);
    });
  };

  return [tapped, triggerTap];
}

function OuterGoldenRing() {
  return (
    <img
      src={catalogRing}
      alt=""
      className="gold-nav-icon-img block w-full h-full shrink-0 object-contain select-none"
      draggable={false}
    />
  );
}

function TryOnGoldIcon({ isTapped }) {
  return (
    <span
      className="relative inline-flex flex-col items-center"
      aria-hidden="true"
    >
      <span
        className="gold-nav-icon-wrap w-9 h-9 sm:w-10 sm:h-10"
        data-tapped={isTapped ? 'true' : 'false'}
      >
        <OuterGoldenRing />

        {/* Metallic gold AR try-on camera, aperture focus & sparkle */}
        <span className="absolute inset-[18%] block" style={{ zIndex: 2 }}>
          <svg viewBox="0 0 100 100" fill="none" className="gold-nav-icon-img block w-full h-full overflow-visible">
            <defs>
              <linearGradient id="tryOnBodyGrad" x1="15%" y1="15%" x2="88%" y2="88%">
                <stop offset="0%" stopColor="#FCE7A2" />
                <stop offset="35%" stopColor="#E6AF3C" />
                <stop offset="72%" stopColor="#B86F08" />
                <stop offset="100%" stopColor="#F0BD4F" />
              </linearGradient>
              <linearGradient id="tryOnLensRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFF5CE" />
                <stop offset="50%" stopColor="#DDA02E" />
                <stop offset="100%" stopColor="#8F5105" />
              </linearGradient>
              <radialGradient id="tryOnLensGlassGrad" cx="40%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#264C87" />
                <stop offset="65%" stopColor="#0C2144" />
                <stop offset="100%" stopColor="#061227" />
              </radialGradient>
            </defs>

            <g className="camera-press-group">
              {/* Camera body */}
              <path
                d="M 16 33 C 16 28.5 19.5 25 24 25 H 34 L 39 18 H 61 L 66 25 H 76 C 80.5 25 84 28.5 84 33 V 70 C 84 74.5 80.5 78 76 78 H 24 C 19.5 78 16 74.5 16 70 V 33 Z"
                fill="url(#tryOnBodyGrad)"
                stroke="#753F04"
                strokeWidth="2.8"
                strokeLinejoin="round"
              />

              {/* Top highlight strip */}
              <path
                d="M 41 21.5 H 59"
                stroke="#FFF4CC"
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity="0.85"
              />

              {/* Outer metallic lens bezel */}
              <circle
                cx="50"
                cy="52"
                r="18"
                fill="url(#tryOnLensRingGrad)"
                stroke="#753F04"
                strokeWidth="2.4"
              />

              {/* Deep navy mirror/camera lens ring (aperture focus contraction/expansion) */}
              <circle
                cx="50"
                cy="52"
                r="12.5"
                fill="url(#tryOnLensGlassGrad)"
                stroke="#FCE49A"
                strokeWidth="1.5"
                className="camera-aperture-ring"
              />

              {/* Center golden diamond sparkle inside lens */}
              <path
                d="M 50 43.5 L 52.3 49.7 L 58.5 52 L 52.3 54.3 L 50 60.5 L 47.7 54.3 L 41.5 52 L 47.7 49.7 Z"
                fill="#FFE9A3"
              />

              {/* Corner luxury sparkle */}
              <path
                d="M 84 14 L 86.4 20.6 L 93 23 L 86.4 25.4 L 84 32 L 81.6 25.4 L 75 23 L 81.6 20.6 Z"
                fill="#FFF0B8"
                stroke="#8C5208"
                strokeWidth="1.4"
                strokeLinejoin="round"
                className="camera-sparkle-star"
              />
            </g>
          </svg>
        </span>
      </span>

      {/* Curved golden serif "Try On" text hugging the bottom of the ring */}
      <svg
        viewBox="0 0 120 34"
        fill="none"
        className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-[calc(100%-4px)] w-[54px] sm:w-[60px] h-[16px] sm:h-[18px] overflow-visible"
      >
        <defs>
          <linearGradient id="tryOnLabelGoldGrad" x1="0%" y1="0%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="#FFF0B2" />
            <stop offset="28%" stopColor="#F1C653" />
            <stop offset="55%" stopColor="#FFF6CE" />
            <stop offset="80%" stopColor="#D79822" />
            <stop offset="100%" stopColor="#B8760C" />
          </linearGradient>
          <path id="tryOnCurvedLabelArc" d="M 14 2 A 58 58 0 0 0 106 2" />
        </defs>
        <text
          fill="url(#tryOnLabelGoldGrad)"
          stroke="#5C3203"
          strokeWidth="0.6"
          paintOrder="stroke"
          fontFamily="Georgia, 'Times New Roman', serif"
          fontSize="19.5"
          fontWeight="700"
          letterSpacing="1"
        >
          <textPath
            href="#tryOnCurvedLabelArc"
            startOffset="50%"
            textAnchor="middle"
          >
            Try On
          </textPath>
        </text>
      </svg>
    </span>
  );
}

function SearchGoldIcon({ isActive, isTapped }) {
  return (
    <span
      className="gold-nav-icon-wrap w-9 h-9 sm:w-10 sm:h-10"
      data-active={isActive ? 'true' : 'false'}
      data-tapped={isTapped ? 'true' : 'false'}
      aria-hidden="true"
    >
      <OuterGoldenRing />

      {/* Metallic gold magnifying glass with figure-8 scan, handle tap, zoom & lens glint */}
      <span className="absolute inset-[20%] block" style={{ zIndex: 2 }}>
        <svg viewBox="0 0 100 100" fill="none" className="gold-nav-icon-img block w-full h-full overflow-visible">
          <defs>
            <linearGradient id="searchGoldRingGrad" x1="15%" y1="15%" x2="88%" y2="88%">
              <stop offset="0%" stopColor="#FFF5CE" />
              <stop offset="35%" stopColor="#F0BC4D" />
              <stop offset="72%" stopColor="#B86F08" />
              <stop offset="100%" stopColor="#FCE7A2" />
            </linearGradient>
            <radialGradient id="searchLensGlassGrad" cx="38%" cy="34%" r="68%">
              <stop offset="0%" stopColor="#2A5494" />
              <stop offset="68%" stopColor="#0C2144" />
              <stop offset="100%" stopColor="#061227" />
            </radialGradient>
          </defs>

          <g className="search-scan-group">
            <g className="search-handle-tap-group">
              {/* Handle outer dark outline + metallic gold core */}
              <path
                d="M 59 59 L 78 78"
                stroke="#753F04"
                strokeWidth="14"
                strokeLinecap="round"
              />
              <path
                d="M 59 59 L 78 78"
                stroke="url(#searchGoldRingGrad)"
                strokeWidth="9.5"
                strokeLinecap="round"
              />
              <path
                d="M 61 59 L 76 74"
                stroke="#FFF4CC"
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.85"
              />

              {/* Magnifier lens bezel */}
              <circle
                cx="44"
                cy="44"
                r="21"
                fill="url(#searchGoldRingGrad)"
                stroke="#753F04"
                strokeWidth="2.8"
              />

              {/* Glass interior */}
              <circle
                cx="44"
                cy="44"
                r="14"
                fill="url(#searchLensGlassGrad)"
                stroke="#FCE49A"
                strokeWidth="1.5"
              />

              {/* Glass highlight arc */}
              <path
                d="M 35 39 A 10 10 0 0 1 46 34"
                stroke="#FFF6D6"
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity="0.85"
              />
            </g>
          </g>
        </svg>
      </span>
    </span>
  );
}

function DiamondLogo() {
  return (
    <svg
      viewBox="0 0 36 32"
      fill="none"
      className="w-8 h-7 text-gold-400 shrink-0"
      aria-hidden="true"
    >
      <polygon
        points="8,3 28,3 34,12 18,30 2,12"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <line x1="2" y1="12" x2="34" y2="12" stroke="currentColor" strokeWidth="1.3" />
      <polyline
        points="8,3 12,12 18,30 24,12 28,3"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <line x1="18" y1="3" x2="12" y2="12" stroke="currentColor" strokeWidth="1" opacity="0.7" />
      <line x1="18" y1="3" x2="24" y2="12" stroke="currentColor" strokeWidth="1" opacity="0.7" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className="w-4 h-4 text-[#475569] shrink-0"
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="1.7" />
      <path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export default function Header({
  activeTab,
  onSelectTab,
  searchQuery = '',
  onSearchChange,
  onTryOnClick,
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTapped, triggerSearchTap] = useTapPulse(1150);
  const [tryOnTapped, triggerTryOnTap] = useTapPulse(900);
  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);

  useEffect(() => {
    if (!searchOpen) return undefined;
    searchInputRef.current?.focus();

    const handlePointerDown = (event) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target)
      ) {
        setSearchOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [searchOpen]);

  const navItems = [
    { id: 'womens', label: "Women's", renderIcon: (active) => <WomensGoldIcon isActive={active} /> },
    { id: 'mens', label: "Men's", renderIcon: (active) => <MensGoldIcon isActive={active} /> },
    { id: 'catalog-admin', label: 'Catalog', renderIcon: (active) => <CatalogGoldIcon isActive={active} /> },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-[#091933] border-b border-white/10">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-10 min-h-[72px] py-2.5 flex items-center justify-between gap-4">
        {/* Brand Logo */}
        <button
          type="button"
          onClick={() => onSelectTab('collection')}
          className="flex items-center gap-3 text-left group focus:outline-none shrink-0"
        >
          <DiamondLogo />
          <div className="flex flex-col">
            <span className="font-sans text-[20px] sm:text-[22px] font-bold tracking-[0.12em] text-white leading-none">
              DIKSHI
            </span>
            <span className="text-[9px] sm:text-[9.5px] font-medium tracking-[0.26em] text-[#C8B99B] mt-1.5 leading-none uppercase">
              JEWELLERY TRYON
            </span>
          </div>
        </button>

        {/* Right-Aligned Navigation, Search Button & Try-On Icon */}
        <div className="flex items-center gap-3.5 sm:gap-5 lg:gap-7 ml-auto shrink-0">
          <nav aria-label="Primary" className="flex items-center gap-3.5 sm:gap-5 lg:gap-7 shrink-0">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              const isIcon = Boolean(item.icon || item.renderIcon);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-label={isIcon ? item.label : undefined}
                  title={isIcon ? item.label : undefined}
                  className={`relative inline-flex items-center justify-center ${
                    isIcon ? 'py-1 group' : 'py-2'
                  } text-[14px] sm:text-[14.5px] tracking-wide transition-colors focus:outline-none whitespace-nowrap ${
                    isActive
                      ? 'text-white font-semibold'
                      : 'text-[#CBD5E1] hover:text-white font-normal'
                  }`}
                >
                  {item.renderIcon ? item.renderIcon(isActive) : item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 -bottom-0.5 h-[2px] rounded-full gold-shimmer-bar"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Search Icon Button & Expandable Search Input */}
          <div ref={searchContainerRef} className="relative flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerSearchTap();
                setSearchOpen((prev) => !prev);
              }}
              aria-label="Search"
              title="Search"
              aria-expanded={searchOpen}
              className="group relative inline-flex items-center justify-center py-1 rounded-full focus:outline-none active:scale-[0.96] transition"
            >
              <SearchGoldIcon
                isActive={searchOpen || Boolean(searchQuery.trim())}
                isTapped={searchTapped}
              />
              {(searchOpen || Boolean(searchQuery.trim())) && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 -bottom-0.5 h-[2px] rounded-full gold-shimmer-bar"
                />
              )}
            </button>

            {searchOpen && (
              <div className="absolute right-0 top-[calc(100%+12px)] z-50 h-[42px] w-[min(86vw,310px)] rounded-full bg-white px-3.5 flex items-center gap-2 border border-[#D4AF63]/60 shadow-[0_14px_34px_rgba(9,25,51,0.35)] focus-within:ring-2 focus-within:ring-gold-300/70">
                <SearchIcon />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange?.(e.target.value)}
                  placeholder="Search jewellery (e.g., ring, necklace, earrings)"
                  aria-label="Search jewellery"
                  className="w-full min-w-0 bg-transparent text-[12.5px] text-[#091933] placeholder:text-[#64748B] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange?.('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="text-slate-400 hover:text-[#091933] text-sm font-semibold px-1 focus:outline-none"
                  >
                    ×
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerTryOnTap();
              onTryOnClick?.();
            }}
            aria-label="Try On"
            title="Try On"
            className="group relative inline-flex items-center justify-center py-1 rounded-full focus:outline-none shrink-0 active:scale-[0.96] transition"
          >
            <TryOnGoldIcon isTapped={tryOnTapped} />
          </button>
        </div>
      </div>
    </header>
  );
}
