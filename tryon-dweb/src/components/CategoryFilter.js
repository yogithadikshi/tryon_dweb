import React from 'react';
import {
  ALL_SUBCATEGORIES,
  AUDIENCE_CATEGORIES,
  getSubcategoriesForAudience,
} from '../data/jewellery';

export default function CategoryFilter({
  selectedAudience,
  selectedSubcategory,
  selectedMetal = 'All',
  onSelectAudience,
  onSelectSubcategory,
  onSelectMetal,
  audienceOptions = AUDIENCE_CATEGORIES,
  subcategoriesByAudience = null,
  metalOptions = [],
  includeAllAudience = false,
  compact = false,
  showEarSubcategories = false,
  earSubcategories = [],
  selectedEarSubcategoryId = null,
  onSelectEarSubcategory = null,
  earSubcategoriesLoading = false,
  earSubcategoriesError = '',
  onRetryEarSubcategories = null,
}) {
  const baseOptions =
    audienceOptions && audienceOptions.length > 0
      ? audienceOptions
      : AUDIENCE_CATEGORIES;

  const options = includeAllAudience
    ? [
        {
          id: 'all',
          label: 'All Collections',
          subcategories:
            (subcategoriesByAudience && subcategoriesByAudience.all) ||
            ALL_SUBCATEGORIES,
        },
        ...baseOptions,
      ]
    : baseOptions;

  const currentAudience =
    options.find((a) => a.id === selectedAudience) || options[0];

  const subcategories =
    (subcategoriesByAudience && subcategoriesByAudience[currentAudience.id]) ||
    currentAudience.subcategories ||
    getSubcategoriesForAudience(currentAudience.id);

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Audience Tabs: All Collections (optional) | Women's | Men's */}
      <div className="inline-flex flex-wrap rounded-full bg-[#050F21] p-1 border border-white/10">
        {options.map((aud) => {
          const isActive = aud.id === currentAudience.id;
          return (
            <button
              key={aud.id}
              type="button"
              onClick={() => onSelectAudience(aud.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                isActive
                  ? 'gold-shimmer-btn shadow-[0_0_16px_rgba(229,202,138,0.35)]'
                  : 'text-[#CBD5E1] hover:text-white'
              }`}
            >
              <span className="relative z-10">{aud.label}</span>
            </button>
          );
        })}
      </div>

      {/* Subcategory Pills */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onSelectSubcategory('All')}
          className={`rounded-full px-3 py-1 text-[11px] font-medium border transition ${
            selectedSubcategory === 'All'
              ? 'bg-gold-400/20 border-gold-300 text-gold-200'
              : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
          }`}
        >
          All
        </button>

        {subcategories.map((sub) => {
          const isActive = selectedSubcategory === sub;
          return (
            <button
              key={sub}
              type="button"
              onClick={() => onSelectSubcategory(sub)}
              className={`rounded-full px-3 py-1 text-[11px] font-medium border transition ${
                isActive
                  ? 'bg-gold-400/20 border-gold-300 text-gold-200'
                  : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
              }`}
            >
              {sub}
            </button>
          );
        })}
      </div>

      {/* Dynamic Female Earrings Subcategories (e.g. Helix, Upper Lobe, Lobe) */}
      {showEarSubcategories && onSelectEarSubcategory && (
        <div
          aria-label="Female Earrings Subcategories"
          className="pt-2 mt-1 border-t border-white/15 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-[0.16em] text-gold-300 font-semibold">
              Earring Placement Styles
            </span>
            {earSubcategoriesLoading && (
              <span className="text-[11px] text-gold-200 animate-pulse">
                Loading styles...
              </span>
            )}
          </div>

          {earSubcategoriesError ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-rose-950/50 border border-rose-400/35 px-3 py-2 text-xs text-rose-100">
              <span>{earSubcategoriesError}</span>
              {onRetryEarSubcategories && (
                <button
                  type="button"
                  onClick={onRetryEarSubcategories}
                  className="rounded-full bg-white/15 hover:bg-white/25 px-3 py-0.5 text-[11px] font-semibold text-white transition"
                >
                  Retry
                </button>
              )}
            </div>
          ) : earSubcategoriesLoading && earSubcategories.length === 0 ? (
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3].map((sk) => (
                <div
                  key={sk}
                  className="h-9 w-28 rounded-xl bg-white/10 animate-pulse"
                />
              ))}
            </div>
          ) : earSubcategories.length > 0 ? (
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSelectEarSubcategory(null)}
                className={`rounded-xl px-3.5 py-2 text-left text-xs font-semibold border transition ${
                  selectedEarSubcategoryId === null
                    ? 'gold-shimmer-btn border-gold-300 shadow-[0_0_16px_rgba(229,202,138,0.32)]'
                    : 'bg-[#050F21]/80 border-white/15 text-slate-200 hover:border-gold-300/60 hover:text-white'
                }`}
              >
                <span className="relative z-10 block">All Earrings</span>
              </button>

              {earSubcategories.map((sub) => {
                const isActive = selectedEarSubcategoryId === sub.subCategoryId;
                return (
                  <button
                    key={sub.subCategoryId}
                    type="button"
                    onClick={() => onSelectEarSubcategory(sub.subCategoryId)}
                    className={`rounded-xl px-3.5 py-2 text-left border transition ${
                      isActive
                        ? 'gold-shimmer-btn border-gold-300 shadow-[0_0_16px_rgba(229,202,138,0.35)]'
                        : 'bg-[#050F21]/80 border-white/15 text-white hover:border-gold-300/60 hover:bg-[#081A36]'
                    }`}
                  >
                    <span className="relative z-10 block text-xs font-semibold leading-tight">
                      {sub.subCategoryName}
                    </span>
                    {!compact && sub.description && (
                      <span
                        className={`relative z-10 block text-[10px] mt-0.5 leading-snug ${
                          isActive ? 'text-[#091933]/85 font-medium' : 'text-[#B7C3D7]'
                        }`}
                      >
                        {sub.description}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      )}

      {/* Metal Type Pills (from /api/metal-types when available) */}
      {onSelectMetal && metalOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] uppercase tracking-[0.14em] text-[#C8B99B] mr-1">
            Metal:
          </span>
          {['All', ...metalOptions].map((metal) => {
            const isActive = selectedMetal === metal;
            return (
              <button
                key={metal}
                type="button"
                onClick={() => onSelectMetal(metal)}
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium border transition ${
                  isActive
                    ? 'bg-white/15 border-gold-300 text-white'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                }`}
              >
                {metal}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
