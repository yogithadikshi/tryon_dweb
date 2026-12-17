import React from 'react';
import catalogRing from '../assets/catalog-ring.png';
import mensIcon from '../assets/mens-icon.png';
import womensIcon from '../assets/womens-icon.png';

function GoldNavIcon({ src, isActive }) {
  const maskStyle = {
    WebkitMaskImage: `url(${src})`,
    maskImage: `url(${src})`,
  };

  return (
    <span
      className="gold-nav-icon-wrap w-9 h-9 sm:w-10 sm:h-10"
      data-active={isActive ? 'true' : 'false'}
      aria-hidden="true"
    >
      <img
        src={src}
        alt=""
        className="gold-nav-icon-img w-full h-full object-contain select-none"
        draggable={false}
      />
      <span className="gold-nav-shine-mask" style={maskStyle}>
        <span className="gold-nav-shine-sweep" />
      </span>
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

const CATALOG_BOOK_MASK_SVG = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 72"><path fill="#000" d="M4 56L9 20L14 20L11 55Q30 52 46 61Q50 65 54 61Q70 52 89 55L86 20L91 20L96 56L95 60Q73 57 54 65Q50 69 46 65Q27 57 5 60Z"/><path fill="#000" d="M8 54L12 18Q31 16 49 24L50 59Q31 50 8 54Z"/><path fill="#000" d="M92 54L88 18Q69 16 51 24L50 59Q69 50 92 54Z"/><path fill="#000" d="M15 50L18 14Q36 12 50 23L50 59Q34 49 15 50Z"/><path fill="#000" d="M50 23Q64 12 82 14L85 50Q66 49 50 59Z"/></svg>'
);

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
  const catalogMaskUrl = `url(${catalogRing}), url("data:image/svg+xml,${CATALOG_BOOK_MASK_SVG}")`;
  const catalogMaskStyle = {
    WebkitMaskImage: catalogMaskUrl,
    maskImage: catalogMaskUrl,
    WebkitMaskPosition: 'center, 50% 56.5%',
    maskPosition: 'center, 50% 56.5%',
    WebkitMaskSize: 'contain, 70% 54%',
    maskSize: 'contain, 70% 54%',
    WebkitMaskRepeat: 'no-repeat, no-repeat',
    maskRepeat: 'no-repeat, no-repeat',
    zIndex: 6,
  };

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

      <span className="gold-nav-shine-mask" style={catalogMaskStyle}>
        <span className="gold-nav-shine-sweep" />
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
  const navItems = [
    { id: 'live-studio', label: 'Live Studio' },
    { id: 'womens', label: "Women's", icon: womensIcon },
    { id: 'mens', label: "Men's", icon: mensIcon },
    { id: 'catalog-admin', label: 'Catalog', renderIcon: (active) => <CatalogGoldIcon isActive={active} /> },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-[#091933] border-b border-white/10">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-10 min-h-[72px] py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-4">
        {/* Brand Logo */}
        <button
          type="button"
          onClick={() => onSelectTab('live-studio')}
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

        {/* Right-Aligned Navigation, Search Bar & Gold CTA Pill */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 sm:gap-6 lg:gap-8 ml-auto w-full md:w-auto justify-end">
          <nav aria-label="Primary" className="flex items-center gap-5 sm:gap-7 shrink-0">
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
                  {item.renderIcon ? (
                    item.renderIcon(isActive)
                  ) : item.icon ? (
                    <GoldNavIcon src={item.icon} isActive={isActive} />
                  ) : (
                    item.label
                  )}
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

          {/* Search Input Pill */}
          <div className="h-[38px] rounded-full bg-white px-3.5 flex items-center gap-2 border border-white/80 shadow-sm focus-within:ring-2 focus-within:ring-gold-300/70 w-full sm:w-[250px] lg:w-[285px] shrink">
            <SearchIcon />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder="Search jewellery (e.g., ring, necklace, earrings)"
              aria-label="Search jewellery"
              className="w-full min-w-0 bg-transparent text-[12.5px] text-[#091933] placeholder:text-[#64748B] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onTryOnClick}
            className="gold-shimmer-btn inline-flex items-center gap-1.5 rounded-full px-5 sm:px-7 py-2.5 text-[13.5px] font-semibold shadow-[0_0_26px_rgba(212,175,99,0.38)] hover:brightness-105 active:scale-[0.98] transition shrink-0 whitespace-nowrap"
          >
            <span className="relative z-10">Try On</span>
            <span aria-hidden="true" className="relative z-10">→</span>
          </button>
        </div>
      </div>
    </header>
  );
}
