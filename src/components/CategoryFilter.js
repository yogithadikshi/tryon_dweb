import React from 'react';
import { AUDIENCE_CATEGORIES } from '../data/jewellery';

export default function CategoryFilter({
  selectedAudience,
  selectedSubcategory,
  onSelectAudience,
  onSelectSubcategory,
  compact = false,
}) {
  const currentAudience =
    AUDIENCE_CATEGORIES.find((a) => a.id === selectedAudience) || AUDIENCE_CATEGORIES[0];

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Audience Tabs: Women's | Men's */}
      <div className="inline-flex rounded-full bg-[#050F21] p-1 border border-white/10">
        {AUDIENCE_CATEGORIES.map((aud) => {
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

        {currentAudience.subcategories.map((sub) => {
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
    </div>
  );
}
