import React from 'react';
import {
  JEWELLERY_COLLECTION,
  filterJewelleryPieces,
} from '../data/jewellery';
import CategoryFilter from './CategoryFilter';
import JewelleryVisual from './JewelleryVisual';

export default function CollectionModal({
  isOpen,
  pieces = JEWELLERY_COLLECTION,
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
  onSelectPiece,
  onTryNow,
  onClose,
}) {
  if (!isOpen) return null;

  const filteredPieces = filterJewelleryPieces(pieces, {
    audience: selectedAudience,
    category: selectedSubcategory,
    metal: selectedMetal,
    search: searchQuery,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="collection-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050F21]/85 backdrop-blur-sm"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-[22px] mirror-radial-bg border border-[#1E3B6E] shadow-[0_28px_80px_rgba(0,0,0,0.5)] p-6 sm:p-8 text-white">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-400 mb-1">
              DIKSHI Curated Atelier
            </p>
            <h2
              id="collection-modal-title"
              className="font-sans text-2xl sm:text-3xl font-bold tracking-[-0.02em]"
            >
              Select a Piece to Try On
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white transition"
          >
            Close
          </button>
        </div>

        {/* Women's / Men's, Subcategories & Metal Type */}
        <div className="mb-5">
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
          />
        </div>

        {/* Filtered Pieces Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 overflow-y-auto pr-1">
          {filteredPieces.length === 0 ? (
            <div className="sm:col-span-2 rounded-2xl bg-white/[0.04] border border-white/10 p-6 text-center">
              <p className="text-base font-semibold text-white mb-1">
                No matching jewellery found
              </p>
              <p className="text-xs text-[#B7C3D7] mb-4">
                Try clearing your search or adjusting category or metal filters.
              </p>
              {onResetFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="rounded-full px-5 py-2 text-xs font-semibold bg-gold-400/20 border border-gold-300 text-gold-200 hover:bg-gold-400/30 transition"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            filteredPieces.map((piece) => {
              const isSelected = selectedPiece?.id === piece.id;
              return (
                <div
                  key={piece.id}
                  onClick={() => onSelectPiece(piece)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPiece(piece);
                    }
                  }}
                  className={`cursor-pointer rounded-2xl p-4 border transition flex items-center gap-4 ${
                    isSelected
                      ? 'bg-[#102A52] border-gold-300 shadow-[0_0_24px_rgba(229,202,138,0.24)]'
                      : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="w-20 h-20 rounded-xl bg-[#050F21] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                    <JewelleryVisual piece={piece} className="w-16 h-16" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] uppercase tracking-[0.18em] text-gold-300">
                      {piece.category}
                    </span>
                    <h3 className="font-sans text-lg font-semibold text-white truncate">
                      {piece.name}
                    </h3>
                    <p className="text-xs text-[#B7C3D7] truncate">{piece.karat}</p>
                    {piece.price && (
                      <p className="text-sm font-semibold text-gold-400 mt-1.5">{piece.price}</p>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-6 py-2.5 text-sm font-medium bg-white/[0.06] border border-white/15 hover:bg-white/10 transition"
          >
            Done
          </button>
          <button
            type="button"
            onClick={onTryNow}
            className="gold-shimmer-btn rounded-full px-7 py-2.5 text-sm font-semibold shadow-[0_0_26px_rgba(229,202,138,0.38)] hover:brightness-105 transition"
          >
            <span className="relative z-10">Try Selected Piece →</span>
          </button>
        </div>
      </div>
    </div>
  );
}
