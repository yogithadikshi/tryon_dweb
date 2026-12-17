import React from 'react';
import mensGoldIcon from '../assets/mens-gold-icon.png';
import womensGoldIcon from '../assets/womens-gold-icon.png';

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

/**
 * Circular metallic gold navigation emblem with a masked golden shine sweep
 * traveling across the portrait details.
 */
function GoldSweepNavIcon({ src, isActive }) {
  const maskStyle = {
    WebkitMaskImage: `url(${src})`,
    maskImage: `url(${src})`,
  };

  return (
    <span
      className={`relative inline-flex items-center justify-center w-10 h-10 sm:w-[42px] sm:h-[42px] gold-emblem group-hover:scale-[1.05] ${
        isActive ? 'gold-emblem--active scale-[1.04]' : ''
      }`}
    >
      <img
        src={src}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="w-full h-full object-contain select-none"
      />
      <span aria-hidden="true" className="gold-emblem-sweep" style={maskStyle} />
    </span>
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
    { id: 'womens', label: "Women's", iconSrc: womensGoldIcon },
    { id: 'mens', label: "Men's", iconSrc: mensGoldIcon },
    { id: 'catalog-admin', label: 'Catalog' },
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
              const isIcon = Boolean(item.iconSrc);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-label={item.label}
                  title={isIcon ? item.label : undefined}
                  className={`relative transition-colors focus:outline-none whitespace-nowrap ${
                    isIcon
                      ? 'group inline-flex items-center justify-center p-0.5 rounded-full focus-visible:ring-2 focus-visible:ring-gold-300/70'
                      : `py-2 text-[14px] sm:text-[14.5px] tracking-wide ${
                          isActive
                            ? 'text-white font-semibold'
                            : 'text-[#CBD5E1] hover:text-white font-normal'
                        }`
                  }`}
                >
                  {isIcon ? (
                    <GoldSweepNavIcon src={item.iconSrc} isActive={isActive} />
                  ) : (
                    item.label
                  )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 right-0 h-[2px] rounded-full gold-shimmer-bar ${
                        isIcon ? '-bottom-1' : '-bottom-0.5'
                      }`}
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
