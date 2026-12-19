import React from 'react';
import CategoryFilter from './CategoryFilter';
import JewelleryVisual from './JewelleryVisual';

export default function JewelleryCollectionHome({
  pieces = [],
  totalCount = 0,
  catalogLoading = false,
  apiError = '',
  onRetryCatalog,
  audienceOptions,
  subcategoriesByAudience,
  metalOptions = [],
  selectedAudience,
  selectedSubcategory,
  selectedMetal = 'All',
  searchQuery = '',
  onSelectAudience,
  onSelectSubcategory,
  onSelectMetal,
  onResetFilters,
  selectedPiece,
  onTryProduct,
  onOpenLiveStudio,
}) {
  const hasActiveFilter =
    selectedAudience !== 'all' ||
    selectedSubcategory !== 'All' ||
    selectedMetal !== 'All' ||
    Boolean(searchQuery.trim());

  return (
    <section
      aria-label="Jewellery Collection Catalogue"
      className="max-w-[1440px] mx-auto px-5 sm:px-10 pt-7 sm:pt-9 pb-14"
    >
      {/* Collection Header Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#9C7A32] mb-1.5">
            DIKSHI Fine Jewellery · Live Try-On Ready
          </p>
          <h1 className="font-sans text-2xl sm:text-[34px] font-bold tracking-[-0.02em] text-[#091933] leading-tight">
            Signature Jewellery <span className="text-[#8B6926]">Collection</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Explore curated SQL Server catalogue pieces and launch live MediaPipe virtual try-on on any design.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#091933] text-gold-200 px-4 py-1.5 text-xs font-semibold tracking-wide border border-[#1E3B6E]">
            <span className="w-1.5 h-1.5 rounded-full bg-gold-300" />
            {catalogLoading && totalCount === 0
              ? 'Loading...'
              : `${pieces.length} ${pieces.length === 1 ? 'Piece' : 'Pieces'}`}
          </span>
          {onOpenLiveStudio && (
            <button
              type="button"
              onClick={onOpenLiveStudio}
              className="rounded-full bg-[#091933]/90 hover:bg-[#091933] text-white px-4 py-1.5 text-xs font-semibold border border-[#091933] transition"
            >
              Open Live Studio
            </button>
          )}
        </div>
      </div>

      {/* Navy-Blue & Gold Filter Panel */}
      <div className="rounded-2xl bg-[#091933] border border-[#1E3B6E] shadow-[0_14px_34px_rgba(9,25,51,0.16)] p-4 sm:p-5 mb-7 text-white">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <CategoryFilter
            selectedAudience={selectedAudience}
            selectedSubcategory={selectedSubcategory}
            selectedMetal={selectedMetal}
            onSelectAudience={onSelectAudience}
            onSelectSubcategory={onSelectSubcategory}
            onSelectMetal={onSelectMetal}
            audienceOptions={audienceOptions}
            subcategoriesByAudience={subcategoriesByAudience}
            metalOptions={metalOptions}
            includeAllAudience
          />

          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetFilters}
              className="rounded-full px-3.5 py-1.5 text-xs font-medium text-gold-300 hover:text-gold-200 bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 transition shrink-0"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Product Grid */}
      {catalogLoading && totalCount === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="rounded-2xl bg-[#091933] border border-[#1E3B6E] p-4 animate-pulse"
            >
              <div className="aspect-[4/3] rounded-xl bg-white/10 mb-4" />
              <div className="h-4 w-3/4 rounded bg-white/10 mb-2" />
              <div className="h-3 w-1/3 rounded bg-white/10 mb-4" />
              <div className="h-9 w-full rounded-full bg-white/10" />
            </div>
          ))}
        </div>
      ) : apiError && totalCount === 0 ? (
        <div className="rounded-2xl bg-[#091933] border border-rose-400/35 p-10 text-center text-white">
          <p className="text-lg font-semibold mb-1.5">Backend API Unavailable</p>
          <p className="text-sm text-rose-200 max-w-lg mx-auto mb-5">{apiError}</p>
          {onRetryCatalog && (
            <button
              type="button"
              onClick={onRetryCatalog}
              className="gold-shimmer-btn rounded-full px-6 py-2.5 text-xs font-semibold shadow"
            >
              <span className="relative z-10">Retry Connection</span>
            </button>
          )}
        </div>
      ) : pieces.length === 0 ? (
        <div className="rounded-2xl bg-[#091933] border border-[#1E3B6E] p-10 text-center text-white">
          <p className="text-lg font-semibold mb-1.5">No matching jewellery pieces found</p>
          <p className="text-sm text-[#B7C3D7] mb-5">
            Try clearing your search query or selecting another collection, category, or metal filter.
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="gold-shimmer-btn rounded-full px-6 py-2 text-xs font-semibold shadow"
          >
            <span className="relative z-10">Reset Filters</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {pieces.map((piece) => {
            const isSelected = selectedPiece?.id === piece.id;
            const metalLabel = piece.metal || piece.metalType || 'Gold';
            const genderLabel =
              piece.gender || (piece.audience === 'mens' ? 'Male' : 'Female');

            return (
              <article
                key={piece.id}
                className={`group rounded-2xl bg-[#091933] text-white border transition-all duration-200 flex flex-col overflow-hidden ${
                  isSelected
                    ? 'border-gold-300 shadow-[0_14px_34px_rgba(212,175,99,0.22)]'
                    : 'border-[#1E3B6E] hover:border-gold-300/70 hover:-translate-y-0.5 shadow-[0_10px_28px_rgba(9,25,51,0.16)]'
                }`}
              >
                {/* Clean Dark Studio Product Image Frame */}
                <div className="relative aspect-[4/3] bg-gradient-to-b from-[#0C2144] to-[#050F21] border-b border-white/10 p-4 flex items-center justify-center overflow-hidden">
                  <JewelleryVisual
                    piece={piece}
                    enhanceClarity
                    tightCrop
                    className="w-full h-full max-w-[190px] max-h-[160px] transition-transform duration-300 group-hover:scale-105"
                  />
                </div>

                {/* Product Metadata & Try On Action */}
                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-sans text-[17px] font-semibold text-white leading-snug line-clamp-2">
                      {piece.name}
                    </h2>
                    {piece.itemCode && (
                      <p className="text-[11px] font-medium tracking-[0.14em] uppercase text-gold-300 mt-1">
                        {piece.itemCode}
                      </p>
                    )}
                    <p className="text-xs text-[#B7C3D7] mt-1.5">
                      {genderLabel} <span className="text-white/30 mx-1">|</span>{' '}
                      {piece.category} <span className="text-white/30 mx-1">|</span>{' '}
                      {metalLabel}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onTryProduct(piece)}
                    className="gold-shimmer-btn w-full rounded-full py-2.5 px-4 text-xs font-semibold tracking-wide shadow-[0_6px_18px_rgba(212,175,99,0.28)] hover:brightness-105 active:scale-[0.98] transition inline-flex items-center justify-center gap-1.5"
                  >
                    <span className="relative z-10">Try On</span>
                    <span aria-hidden="true" className="relative z-10">→</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
