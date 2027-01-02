import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap/dist/gsap';
import { ScrollTrigger } from 'gsap/dist/ScrollTrigger';
import AnimatedContent from './AnimatedContent';
import CategoryFilter from './CategoryFilter';
import JewelleryVisual from './JewelleryVisual';
import OpeningShowcase from './OpeningShowcase';
import ReflectiveCard from './ReflectiveCard';
import { resolveImageUrl } from '../services/api';
import filterShowcaseJewels from '../assets/filter-showcase-jewels.jpg';

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  gsap.registerPlugin(ScrollTrigger);
}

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
  showEarSubcategories = false,
  earSubcategories = [],
  selectedEarSubcategoryId = null,
  onSelectEarSubcategory = null,
  earSubcategoriesLoading = false,
  earSubcategoriesError = '',
  onRetryEarSubcategories = null,
  subCategoryProductsLoading = false,
  subCategoryProductsError = '',
  onRetrySubCategoryProducts = null,
  selectedPiece,
  onTryProduct,
  onOpenLiveStudio,
  onOpenTryOnMirror,
  skipOpeningOnMount = false,
  onOpeningShowcaseDismissed,
}) {
  const [detailPiece, setDetailPiece] = useState(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [introState, setIntroState] = useState(
    skipOpeningOnMount ? 'dismissed' : 'visible'
  ); // 'visible' | 'sliding-up' | 'dismissed'
  const [slideGeometry, setSlideGeometry] = useState({ top: 72, height: 800 });
  const [slideActive, setSlideActive] = useState(false);
  const curtainRef = useRef(null);
  const catalogueRef = useRef(null);
  const scrollTweenRef = useRef(null);
  const dismissTimerRef = useRef(null);
  const rafSlideRef = useRef(null);

  const stopAutoScroll = useCallback(() => {
    if (scrollTweenRef.current) {
      scrollTweenRef.current.kill();
      scrollTweenRef.current = null;
    }
  }, []);

  const scrollInstantY = useCallback((y) => {
    try {
      window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    } catch {
      window.scrollTo(0, y);
    }
  }, []);

  const safeSmoothScrollTop = useCallback(() => {
    stopAutoScroll();
    if (
      typeof window === 'undefined' ||
      typeof window.scrollTo !== 'function' ||
      /jsdom/i.test(window.navigator?.userAgent || '')
    ) {
      return;
    }
    try {
      const state = { y: window.scrollY || 0 };
      if (state.y <= 1) return;
      scrollTweenRef.current = gsap.to(state, {
        y: 0,
        duration: 0.65,
        ease: 'power3.out',
        onUpdate: () => scrollInstantY(state.y),
        onComplete: () => {
          scrollTweenRef.current = null;
          ScrollTrigger.refresh();
        },
      });
    } catch {
      // ignore
    }
  }, [stopAutoScroll, scrollInstantY]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      safeSmoothScrollTop();
    }
    const handlePageShow = (event) => {
      if (event.persisted && window.scrollY > 0) {
        safeSmoothScrollTop();
      }
    };
    const handleUserScrollIntent = () => stopAutoScroll();
    if (typeof window !== 'undefined') {
      window.addEventListener('pageshow', handlePageShow);
      window.addEventListener('wheel', handleUserScrollIntent, { passive: true });
      window.addEventListener('touchstart', handleUserScrollIntent, { passive: true });
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pageshow', handlePageShow);
        window.removeEventListener('wheel', handleUserScrollIntent);
        window.removeEventListener('touchstart', handleUserScrollIntent);
      }
      if (dismissTimerRef.current) {
        window.clearTimeout(dismissTimerRef.current);
      }
      if (rafSlideRef.current && typeof window !== 'undefined' && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafSlideRef.current);
      }
      stopAutoScroll();
    };
  }, [safeSmoothScrollTop, stopAutoScroll]);

  const triggerIntroSlideUp = useCallback(() => {
    setIntroState((prev) => {
      if (prev !== 'visible') return prev;
      stopAutoScroll();

      const rect = curtainRef.current?.getBoundingClientRect?.();
      const topPx = rect && rect.height > 0 ? Math.max(0, rect.top) : 72;
      const heightPx =
        rect && rect.height > 0
          ? rect.height
          : typeof window !== 'undefined' && window.innerHeight > 72
          ? window.innerHeight - 72
          : 760;

      if (typeof window !== 'undefined' && !/jsdom/i.test(window.navigator?.userAgent || '')) {
        scrollInstantY(0);
      }

      setSlideGeometry({ top: topPx, height: heightPx });
      setSlideActive(false);

      if (rafSlideRef.current && typeof window !== 'undefined' && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafSlideRef.current);
      }
      if (typeof window !== 'undefined' && window.requestAnimationFrame) {
        rafSlideRef.current = window.requestAnimationFrame(() => {
          rafSlideRef.current = window.requestAnimationFrame(() => {
            setSlideActive(true);
          });
        });
      } else {
        setSlideActive(true);
      }

      if (dismissTimerRef.current) {
        window.clearTimeout(dismissTimerRef.current);
      }
      dismissTimerRef.current = window.setTimeout(() => {
        setIntroState('dismissed');
        setSlideActive(false);
        onOpeningShowcaseDismissed?.();
        if (typeof window !== 'undefined' && !/jsdom/i.test(window.navigator?.userAgent || '')) {
          ScrollTrigger.refresh();
        }
      }, 900);
      return 'sliding-up';
    });
  }, [stopAutoScroll, scrollInstantY, onOpeningShowcaseDismissed]);

  const activeDetailPiece = useMemo(() => {
    if (!detailPiece) return null;
    return (
      pieces.find(
        (p) =>
          (detailPiece.productId && p.productId === detailPiece.productId) ||
          p.id === detailPiece.id
      ) || detailPiece
    );
  }, [pieces, detailPiece]);

  const detailImages = useMemo(() => {
    if (!activeDetailPiece) return [];
    const list = Array.isArray(activeDetailPiece.images)
      ? activeDetailPiece.images
      : [];
    if (list.length > 0) return list;
    if (activeDetailPiece.primaryImageUrl) {
      return [
        {
          imageId: 'primary',
          imagePath: activeDetailPiece.primaryImageUrl,
          isPrimary: true,
        },
      ];
    }
    return [];
  }, [activeDetailPiece]);

  const openPieceDetails = (piece) => {
    const imgs = Array.isArray(piece?.images) ? piece.images : [];
    const primaryIdx = imgs.findIndex((img) => img.isPrimary);
    setActiveImageIdx(primaryIdx >= 0 ? primaryIdx : 0);
    setDetailPiece(piece);
  };
  const activeEarSubcategory = useMemo(() => {
    if (!showEarSubcategories || selectedEarSubcategoryId === null) return null;
    return (
      earSubcategories.find(
        (sub) => sub.subCategoryId === selectedEarSubcategoryId
      ) || null
    );
  }, [showEarSubcategories, earSubcategories, selectedEarSubcategoryId]);

  const hasActiveFilter =
    selectedAudience !== 'all' ||
    selectedSubcategory !== 'All' ||
    selectedEarSubcategoryId !== null ||
    selectedMetal !== 'All' ||
    Boolean(searchQuery.trim());

  useEffect(() => {
    if (typeof window === 'undefined' || /jsdom/i.test(window.navigator?.userAgent || '')) {
      return undefined;
    }
    let raf2 = 0;
    const rafId = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        ScrollTrigger.refresh();
      });
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [pieces.length, selectedAudience, selectedSubcategory, selectedMetal, hasActiveFilter, introState]);

  const isSlidingUp = !hasActiveFilter && introState === 'sliding-up';
  const isIntroVisible = !hasActiveFilter && introState === 'visible';
  const slideTiming = 'transform 850ms cubic-bezier(0.22, 1, 0.36, 1)';

  return (
    <section
      aria-label="Jewellery Collection Catalogue"
      className="w-full overflow-x-clip"
    >
      {!hasActiveFilter && introState !== 'dismissed' && (
        <div
          ref={curtainRef}
          data-testid="opening-showcase-curtain"
          data-intro-state={introState}
          style={{
            position: 'fixed',
            top: isSlidingUp ? `${slideGeometry.top}px` : '72px',
            left: 0,
            right: 0,
            height: isSlidingUp ? `${slideGeometry.height}px` : 'calc(100vh - 72px)',
            zIndex: 30,
            transform:
              isSlidingUp && slideActive
                ? `translate3d(0, -${slideGeometry.height}px, 0)`
                : 'translate3d(0, 0, 0)',
            transition: isSlidingUp && slideActive ? slideTiming : 'none',
            willChange: isSlidingUp ? 'transform' : undefined,
            pointerEvents: isSlidingUp ? 'none' : undefined,
          }}
        >
          <OpeningShowcase onComplete={triggerIntroSlideUp} />
        </div>
      )}

      <div
        ref={catalogueRef}
        id="collection-catalogue"
        style={
          isSlidingUp
            ? {
                transform: slideActive
                  ? 'translate3d(0, 0, 0)'
                  : `translate3d(0, ${slideGeometry.height}px, 0)`,
                transition: slideActive ? slideTiming : 'none',
                willChange: 'transform',
                opacity: 1,
              }
            : isIntroVisible
            ? { opacity: 0, pointerEvents: 'none' }
            : undefined
        }
        className="max-w-[1440px] mx-auto px-5 sm:px-10 pt-7 sm:pt-9 pb-14"
      >
      <AnimatedContent
        distance={100}
        direction="vertical"
        duration={0.8}
        ease="power3.out"
        blur={0}
        stagger={0.08}
        threshold={0.1}
        trigger={hasActiveFilter || introState !== 'visible' ? 'mount' : 'scroll'}
        once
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
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {selectedAudience !== 'all' && (
            <span className="inline-flex items-center gap-2 rounded-full bg-[#091933] text-gold-200 px-4 py-1.5 text-xs font-semibold tracking-wide border border-[#1E3B6E]">
              <span className="w-1.5 h-1.5 rounded-full bg-gold-300" />
              {catalogLoading && totalCount === 0
                ? 'Loading...'
                : `${pieces.length} ${pieces.length === 1 ? 'Piece' : 'Pieces'}`}
            </span>
          )}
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
      <div className="relative overflow-hidden rounded-2xl bg-[#091933] border border-[#1E3B6E] shadow-[0_14px_34px_rgba(9,25,51,0.16)] p-4 sm:p-5 sm:min-h-[168px] mb-7 text-white">
        {/* Full-panel royal-blue silk satin backdrop covering the entire filter bar seamlessly */}
        <div
          aria-hidden="true"
          data-testid="filter-panel-jewels-blend"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src={filterShowcaseJewels}
            alt=""
            draggable={false}
            className="w-full h-full object-cover object-center select-none"
            style={{
              opacity: 0.96,
              filter: 'brightness(0.95) contrast(1.06) saturate(1.04)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(9,25,51,0.52) 0%, rgba(9,25,51,0.28) 38%, rgba(9,25,51,0.12) 72%, rgba(9,25,51,0.24) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(9,25,51,0.24) 0%, rgba(9,25,51,0.04) 50%, rgba(9,25,51,0.32) 100%)',
            }}
          />
        </div>

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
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
            showEarSubcategories={showEarSubcategories}
            earSubcategories={earSubcategories}
            selectedEarSubcategoryId={selectedEarSubcategoryId}
            onSelectEarSubcategory={onSelectEarSubcategory}
            earSubcategoriesLoading={earSubcategoriesLoading}
            earSubcategoriesError={earSubcategoriesError}
            onRetryEarSubcategories={onRetryEarSubcategories}
          />
        </div>
      </div>

      {showEarSubcategories && activeEarSubcategory && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5 px-4 py-2.5 rounded-xl bg-[#091933]/95 text-white border border-gold-300/35">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[10.5px] uppercase tracking-[0.14em] text-gold-300 font-semibold">
              Female → Earrings → {activeEarSubcategory.subCategoryName}
            </span>
            {activeEarSubcategory.description && (
              <span className="text-[#B7C3D7]">
                · {activeEarSubcategory.description}
              </span>
            )}
          </div>
          {onSelectEarSubcategory && (
            <button
              type="button"
              onClick={() => onSelectEarSubcategory(null)}
              className="text-[11px] font-medium text-gold-200 hover:text-gold-100 underline"
            >
              Show All Earrings
            </button>
          )}
        </div>
      )}
      </AnimatedContent>

      {/* Product Grid */}
      {(catalogLoading && totalCount === 0) || subCategoryProductsLoading ? (
        <div className="space-y-4">
          {subCategoryProductsLoading && activeEarSubcategory && (
            <p className="text-sm font-medium text-[#091933]">
              Loading {activeEarSubcategory.subCategoryName} earrings...
            </p>
          )}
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
        </div>
      ) : subCategoryProductsError ? (
        <div className="rounded-2xl bg-[#091933] border border-rose-400/35 p-10 text-center text-white">
          <p className="text-lg font-semibold mb-1.5">
            Unable to Load Subcategory Products
          </p>
          <p className="text-sm text-rose-200 max-w-lg mx-auto mb-5">
            {subCategoryProductsError}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {onRetrySubCategoryProducts && (
              <button
                type="button"
                onClick={onRetrySubCategoryProducts}
                className="gold-shimmer-btn rounded-full px-6 py-2.5 text-xs font-semibold shadow"
              >
                <span className="relative z-10">Retry</span>
              </button>
            )}
            {onSelectEarSubcategory && (
              <button
                type="button"
                onClick={() => onSelectEarSubcategory(null)}
                className="rounded-full bg-white/10 hover:bg-white/20 px-6 py-2.5 text-xs font-semibold text-white border border-white/20 transition"
              >
                Back to All Earrings
              </button>
            )}
          </div>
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
          <p className="text-lg font-semibold mb-1.5">
            {activeEarSubcategory
              ? `No ${activeEarSubcategory.subCategoryName} earrings available yet`
              : 'No matching jewellery pieces found'}
          </p>
          <p className="text-sm text-[#B7C3D7] mb-5">
            {activeEarSubcategory
              ? `Products assigned to the ${activeEarSubcategory.subCategoryName} subcategory will appear here.`
              : 'Try clearing your search query or selecting another collection, category, or metal filter.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {activeEarSubcategory && onSelectEarSubcategory && (
              <button
                type="button"
                onClick={() => onSelectEarSubcategory(null)}
                className="gold-shimmer-btn rounded-full px-6 py-2 text-xs font-semibold shadow"
              >
                <span className="relative z-10">View All Earrings</span>
              </button>
            )}
            <button
              type="button"
              onClick={onResetFilters}
              className={
                activeEarSubcategory
                  ? 'rounded-full bg-white/10 hover:bg-white/20 px-6 py-2 text-xs font-semibold text-white border border-white/20 transition'
                  : 'gold-shimmer-btn rounded-full px-6 py-2 text-xs font-semibold shadow'
              }
            >
              <span className="relative z-10">Reset Filters</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {pieces.map((piece, idx) => {
            const isSelected = selectedPiece?.id === piece.id;
            const metalLabel = piece.metal || piece.metalType || 'Gold';
            const genderLabel =
              piece.gender || (piece.audience === 'mens' ? 'Male' : 'Female');

            return (
              <AnimatedContent
                key={`${selectedAudience}-${selectedSubcategory}-${selectedMetal}-${piece.id}`}
                distance={100}
                direction="vertical"
                duration={0.8}
                ease="power3.out"
                blur={0}
                delay={(idx % 4) * 0.08}
                threshold={0.1}
                trigger={idx < 4 && (hasActiveFilter || introState !== 'visible') ? 'mount' : 'scroll'}
                once
                className="h-full"
              >
              <ReflectiveCard
                as="article"
                width="100%"
                height="100%"
                theme="dark"
                tint="#6C98E8"
                metalness={1}
                roughness={0.3}
                blurStrength={6}
                shine={1}
                glare={0.5}
                grayscale={1}
                warp={0.6}
                warpScale={1}
                bevel={3}
                tiltStrength={12}
                radius={16}
                enableTilt
                intro={false}
                className={`group rounded-2xl transition-all duration-200 ${
                  isSelected
                    ? 'ring-2 ring-gold-300 shadow-[0_14px_34px_rgba(212,175,99,0.28)]'
                    : 'hover:ring-1 hover:ring-gold-300/70'
                }`}
              >
                {/* Reflective Metallic Product Image Frame — click to open full image list */}
                <button
                  type="button"
                  onClick={() => openPieceDetails(piece)}
                  aria-label={`View all images for ${piece.name}`}
                  className="relative aspect-[4/3] w-full bg-[#061229]/45 border-b border-white/10 p-4 flex items-center justify-center overflow-hidden text-left"
                >
                  <JewelleryVisual
                    piece={piece}
                    enhanceClarity
                    tightCrop
                    className="w-full h-full max-w-[190px] max-h-[160px] transition-transform duration-300 group-hover:scale-105"
                  />
                </button>

                {/* Product Metadata & Try On Action */}
                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => openPieceDetails(piece)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openPieceDetails(piece);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <h2 className="font-sans text-[17px] font-semibold text-white leading-snug line-clamp-2 group-hover:text-gold-200 transition">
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

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openPieceDetails(piece)}
                      className="rounded-full py-2.5 px-3.5 text-xs font-semibold text-gold-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 transition shrink-0"
                    >
                      Image
                    </button>
                    <button
                      type="button"
                      onClick={() => onTryProduct(piece)}
                      className="gold-shimmer-btn flex-1 rounded-full py-2.5 px-4 text-xs font-semibold tracking-wide shadow-[0_6px_18px_rgba(212,175,99,0.28)] hover:brightness-105 active:scale-[0.98] transition inline-flex items-center justify-center gap-1.5"
                    >
                      <span className="relative z-10">Try On</span>
                      <span aria-hidden="true" className="relative z-10">→</span>
                    </button>
                  </div>
                </div>
              </ReflectiveCard>
              </AnimatedContent>
            );
          })}
        </div>
      )}

      {/* Full Image List Modal when opening a product card */}
      {detailPiece && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Product images for ${detailPiece.name}`}
          onClick={() => setDetailPiece(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050F21]/85 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-[#091933] border border-gold-300/40 shadow-[0_28px_80px_rgba(0,0,0,0.55)] p-5 sm:p-6 text-white overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  {detailPiece.itemCode && (
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-gold-400/20 text-gold-200 border border-gold-300/40">
                      {detailPiece.itemCode}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-gold-300">
                    Total Images: {detailImages.length}
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  {detailPiece.name}
                </h2>
                <p className="text-xs text-[#B7C3D7] mt-1">
                  {detailPiece.gender || (detailPiece.audience === 'mens' ? 'Male' : 'Female')} |{' '}
                  {detailPiece.category} | {detailPiece.metal || detailPiece.metalType || 'Gold'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailPiece(null)}
                className="rounded-full px-3.5 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 py-4 overflow-y-auto">
              {/* Active Image Large Preview */}
              <div className="md:col-span-6 rounded-xl bg-[#050F21] border border-white/10 p-4 flex flex-col items-center justify-center min-h-[240px]">
                {detailImages[activeImageIdx] ? (
                  <img
                    src={
                      detailImages[activeImageIdx].url ||
                      resolveImageUrl(
                        detailImages[activeImageIdx].imagePath,
                        detailImages[activeImageIdx].imageId
                      )
                    }
                    alt={`${activeDetailPiece.name} preview`}
                    style={{ filter: 'brightness(1.12) contrast(1.08) saturate(1.10)' }}
                    className="w-full max-h-[250px] object-contain"
                  />
                ) : (
                  <JewelleryVisual piece={activeDetailPiece} className="w-40 h-40" />
                )}
              </div>

              {/* Full List of All Product Images */}
              <div className="md:col-span-6 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-gold-300 mb-2.5">
                    Full Image List ({detailImages.length})
                  </h3>
                  {detailImages.length === 0 ? (
                    <p className="text-xs text-slate-300 rounded-xl bg-white/[0.04] border border-white/10 p-4">
                      No uploaded database images yet for this piece.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                      {detailImages.map((img, idx) => {
                        const isActive = idx === activeImageIdx;
                        const fileName =
                          (img.imagePath || '').split('/').pop() || img.imagePath;
                        return (
                          <button
                            key={img.imageId || idx}
                            type="button"
                            onClick={() => setActiveImageIdx(idx)}
                            className={`w-full rounded-xl p-2.5 border text-left flex items-center gap-3 transition ${
                              isActive
                                ? 'bg-[#102A52] border-gold-300'
                                : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                            }`}
                          >
                            <img
                              src={
                                img.url ||
                                resolveImageUrl(img.imagePath, img.imageId)
                              }
                              alt={`${activeDetailPiece.name} #${idx + 1}`}
                              className="w-12 h-12 rounded-lg bg-[#050F21] object-contain p-1 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-white">
                                  Image #{idx + 1}
                                </span>
                                {img.isPrimary && (
                                  <span className="text-[10px] font-semibold uppercase text-gold-300">
                                    Primary
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-slate-300 truncate">
                                {fileName}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const target = detailPiece;
                    setDetailPiece(null);
                    onTryProduct(target);
                  }}
                  className="gold-shimmer-btn w-full rounded-full py-2.5 px-5 text-xs font-semibold shadow"
                >
                  <span className="relative z-10">Try On This Piece →</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </section>
  );
}
