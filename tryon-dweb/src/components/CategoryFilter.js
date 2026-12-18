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
