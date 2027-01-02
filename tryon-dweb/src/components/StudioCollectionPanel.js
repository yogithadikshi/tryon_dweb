import React, { memo } from 'react';
import CategoryFilter from './CategoryFilter';
import JewelleryVisual from './JewelleryVisual';
import { StudioIcon } from './StudioToolbar';

/**
 * Floating list of jewellery over the camera view: at the right on large screens, a sheet above
 * the toolbar on small ones. Memoised, so live tracking never redraws the product cards.
 */
function StudioCollectionPanel({
  open,
  onOpenChange,
  pieces,
  listLoading,
  listError,
  onRetry,
  onReset,
  wearer,
  filters,
  selectedPiece,
  wornPieces,
  multiWear,
  onSelectPiece,
  onToggleLayer,
}) {
  return (
    <>
      <button
        type="button"
        aria-label="Show collection panel"
        aria-expanded={open}
        onClick={() => onOpenChange(true)}
        className={`studio-glass absolute top-4 right-4 z-30 flex items-center gap-2 h-11 rounded-full px-4 text-[13px] font-medium text-white transition-[opacity,visibility] duration-300 hover:text-gold-300 ${
          open ? 'invisible opacity-0' : 'opacity-100'
        }`}
      >
        <StudioIcon name="gem" className="w-[18px] h-[18px] text-gold-300" />
        Collection
      </button>

      <section
        aria-label="Jewellery collection"
        className={`studio-glass absolute z-40 flex flex-col overflow-hidden rounded-[24px] text-white transition-[opacity,transform,visibility] duration-300
          inset-x-3 bottom-[100px] h-[44vh]
          lg:left-auto lg:right-4 lg:top-4 lg:h-auto lg:w-[308px] xl:bottom-4 ${
            open
              ? 'opacity-100 translate-x-0 translate-y-0'
              : 'invisible opacity-0 translate-y-6 lg:translate-y-0 lg:translate-x-8'
          }`}
      >
        <div className="flex items-center justify-between gap-2 pl-5 pr-3 pt-3 pb-2.5">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2 className="text-[17px] font-semibold tracking-[-0.01em] whitespace-nowrap">
              Collection Pieces
            </h2>
            <span className="text-xs text-gold-300 tabular-nums">{pieces.length}</span>
          </div>
          <button
            type="button"
            aria-label="Minimize collection panel"
            onClick={() => onOpenChange(false)}
            className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 transition"
          >
            <StudioIcon name="chevron" className="w-[18px] h-[18px] rotate-90 lg:rotate-0" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
          {wearer && <CategoryFilter compact selectedAudience={wearer} {...filters} />}
          <div className="mt-3.5 grid grid-cols-1 gap-2.5">
            {listLoading ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  Loading jewellery catalogue…
                </p>
                <p className="text-xs text-[#B7C3D7]">
                  Fetching products and images.
                </p>
              </div>
            ) : listError ? (
              <div className="rounded-xl bg-white/[0.04] border border-rose-400/30 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  Backend API Unavailable
                </p>
                <p className="text-xs text-rose-200 mb-3">{listError}</p>
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="rounded-full px-4 py-1.5 text-xs font-semibold bg-gold-400/20 border border-gold-300 text-gold-200 hover:bg-gold-400/30 transition"
                  >
                    Retry Connection
                  </button>
                )}
              </div>
            ) : !wearer ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-5 text-center">
                <p className="text-sm font-medium text-white">
                  Choose Women's or Men's on the mirror to see matching jewellery.
                </p>
              </div>
            ) : pieces.length === 0 ? (
              <div className="rounded-xl bg-white/[0.04] border border-white/10 p-5 text-center">
                <p className="text-sm font-medium text-white mb-1">
                  No matching jewellery found
                </p>
                <p className="text-xs text-[#B7C3D7] mb-3">
                  Try clearing your search or adjusting category or metal filters.
                </p>
                {onReset && (
                  <button
                    type="button"
                    onClick={onReset}
                    className="rounded-full px-4 py-1.5 text-xs font-semibold bg-gold-400/20 border border-gold-300 text-gold-200 hover:bg-gold-400/30 transition"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              pieces.map((piece) => {
                const isSelected = selectedPiece?.id === piece.id;
                const isWorn = wornPieces.some((wp) => wp.id === piece.id);
                return (
                  <div
                    key={piece.id}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border transition ${isSelected
                      ? 'bg-gold-300/[0.14] border-gold-300/70'
                      : isWorn
                        ? 'bg-white/[0.09] border-gold-400/40'
                        : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPiece(piece)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="w-14 h-14 rounded-lg bg-[#050F21] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                        <JewelleryVisual piece={piece} className="w-12 h-12" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] uppercase tracking-[0.14em] text-gold-300">
                            {piece.category}
                          </span>
                          {isWorn && (
                            <span className="text-[9px] uppercase tracking-[0.1em] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                              Wearing
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-white truncate">{piece.name}</p>
                        <p className="text-xs text-[#B7C3D7] truncate">{piece.karat}</p>
                        {piece.price && (
                          <p className="text-xs font-medium text-gold-300 mt-1">{piece.price}</p>
                        )}
                      </div>
                    </button>
                    {multiWear && (
                      <button
                        type="button"
                        onClick={() => onToggleLayer(piece)}
                        aria-label={isWorn ? `Remove ${piece.name} from worn look` : `Layer ${piece.name} onto look`}
                        title={isWorn ? 'Remove from worn ornaments' : 'Add / layer with current ornaments'}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${isWorn
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200 hover:bg-rose-500/30 hover:border-rose-400/50 hover:text-rose-100'
                          : 'bg-white/10 border-white/20 text-gold-200 hover:bg-gold-400 hover:text-[#091933]'
                          }`}
                      >
                        {isWorn ? '✓' : '+'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    </>
  );
}

export default memo(StudioCollectionPanel);
