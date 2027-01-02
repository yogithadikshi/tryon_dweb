import React from 'react';

const ICONS = {
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5',
  scan: 'M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M9 10h.01M15 10h.01M9 14.5c1.8 1.6 4.2 1.6 6 0',
  upload: 'M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3M12 15V4M7.5 8.5L12 4l4.5 4.5',
  camera: 'M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  video: 'M4 7h10a1 1 0 011 1v8a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zM15 11l6-3.5v9L15 13',
  save: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M4 19h16',
  retake: 'M4 12a8 8 0 108-8 8 8 0 00-6 2.7L4 9M4 4v5h5',
  zoom: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20.5 20.5L16 16M8.5 11h5',
  adjust: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM9 19.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  gem: 'M7 4h10l4 5.5L12 21 3 9.5 7 4zM3 9.5h18M9 9.5L12 21l3-11.5L12 4 9 9.5z',
  back: 'M15 5l-7 7 7 7',
  chevron: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
};

export function StudioIcon({ name, className = 'w-5 h-5' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** One toolbar action: icon above a short label. `primary` is the one gold action. */
export function ToolButton({ icon, children, active = false, primary = false, ...props }) {
  const look = primary
    ? 'gold-shimmer-btn shadow-[0_0_20px_rgba(229,202,138,0.3)] hover:brightness-105'
    : active
      ? 'bg-white/[0.12] text-gold-300'
      : 'text-white/85 hover:bg-white/10 hover:text-white';
  return (
    <button
      type="button"
      className={`shrink-0 flex flex-col items-center justify-center gap-1 rounded-2xl w-[68px] sm:w-auto sm:min-w-[68px] h-[58px] px-1 sm:px-2.5 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 ${look}`}
      {...props}
    >
      <span className="relative z-10 flex">
        <StudioIcon name={icon} />
      </span>
      <span className="relative z-10 text-[10px] sm:text-[10.5px] font-medium leading-[1.1] text-center sm:whitespace-nowrap">
        {children}
      </span>
    </button>
  );
}

/** Floating bar at the bottom centre; scrolls sideways when the screen is too narrow. */
export default function StudioToolbar({ children }) {
  return (
    <div className="pointer-events-none absolute inset-x-2 sm:inset-x-3 bottom-4 z-30 flex justify-center">
      <div
        role="toolbar"
        aria-label="Try-on controls"
        className="studio-glass pointer-events-auto flex items-center gap-0.5 sm:gap-1 overflow-x-auto rounded-[22px] p-1.5 max-w-full xl:max-w-[calc(100vw-680px)]"
      >
        {children}
      </div>
    </div>
  );
}
