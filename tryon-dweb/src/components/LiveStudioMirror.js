import React from 'react';

function SparkleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className="w-5 h-5 text-gold-400"
      aria-hidden="true"
    >
      <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
    </svg>
  );
}

export default function LiveStudioMirror({
  onOpenCamera,
  onCapturePhoto,
  onUploadClick,
  onBrowseCollection,
}) {
  return (
    <section className="relative max-w-[1360px] mx-auto px-5 sm:px-10 pt-4 sm:pt-5 pb-6">
      {/* Section Heading Row */}
      <div className="mb-3.5 sm:mb-4">
        <h1 className="font-sans text-[30px] sm:text-[40px] font-bold tracking-[-0.02em] leading-[1.15] text-[#091933]">
          <span>Your Live </span>
          <span className="font-bold gold-shimmer-text bg-clip-text text-transparent pr-1">
            Try-On Studio
          </span>
        </h1>
      </div>

      {/* Main Dark Navy Mirror Card */}
      <div className="relative overflow-hidden rounded-[22px] mirror-radial-bg border border-[#1E3B6E]/65 shadow-[0_24px_65px_rgba(9,25,51,0.28)] py-14 sm:py-16 md:py-20 px-6">
        {/* Concentric Decorative Mirror Rings */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="w-[390px] h-[390px] sm:w-[490px] sm:h-[490px] rounded-full border border-dashed border-white/[0.11]" />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="w-[260px] h-[260px] sm:w-[330px] sm:h-[330px] rounded-full border border-white/[0.07]" />
        </div>

        {/* Center Content */}
        <div className="relative z-10 flex flex-col items-center text-center max-w-[540px] mx-auto">
          {/* Gold Sparkle Circle Badge */}
          <div className="w-14 h-14 rounded-full border border-gold-300/50 bg-[#0E2448]/75 flex items-center justify-center mb-7 shadow-[0_0_32px_rgba(231,202,130,0.24)]">
            <SparkleIcon />
          </div>

          {/* Card Heading */}
          <h2 className="font-sans text-[28px] sm:text-[34px] md:text-[38px] font-bold text-white tracking-[-0.02em] leading-tight mb-4">
            Step Into the Full-Screen Mirror
          </h2>

          {/* Card Subtitle */}
          <p className="text-[14.5px] sm:text-[15.5px] text-[#B7C3D7] leading-[1.65] max-w-[465px] mb-9">
            Select pieces from the Collection above, then enter the full-screen Live
            Studio using your camera, a snapshot, or an uploaded portrait.
          </p>

          {/* Primary Action Row */}
          <div className="flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={onOpenCamera}
              className="gold-shimmer-btn inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-[14px] font-semibold shadow-[0_0_30px_rgba(229,202,138,0.48)] hover:brightness-105 active:scale-[0.98] transition"
            >
              <span className="relative z-10">Open Full-Screen Live Camera</span>
              <span aria-hidden="true" className="relative z-10">→</span>
            </button>

            <button
              type="button"
              onClick={onCapturePhoto}
              className="rounded-full px-6 py-3.5 text-[14px] font-medium text-white bg-white/[0.06] border border-white/15 hover:bg-white/[0.12] hover:border-white/25 transition"
            >
              Capture Photo
            </button>

            <button
              type="button"
              onClick={onUploadClick}
              className="rounded-full px-6 py-3.5 text-[14px] font-medium text-white bg-white/[0.06] border border-white/15 hover:bg-white/[0.12] hover:border-white/25 transition"
            >
              Upload Photo
            </button>
          </div>

          {/* Secondary Centered Row */}
          <div className="mt-4">
            <button
              type="button"
              onClick={onBrowseCollection}
              className="rounded-full px-7 py-3 text-[13.5px] font-medium text-[#DBD7CE] bg-white/[0.04] border border-[#C9A86A]/35 hover:border-[#C9A86A]/70 hover:text-white transition"
            >
              Browse Collection
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
