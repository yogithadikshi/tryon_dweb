import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header';
import JewelleryCollectionHome from './components/JewelleryCollectionHome';
import LiveStudioMirror from './components/LiveStudioMirror';
import TryOnStudio from './components/TryOnStudio';
import CollectionModal from './components/CollectionModal';
import CatalogAdmin from './components/CatalogAdmin';
import ParticleRays from './components/ParticleRays';
import {
  AUDIENCE_CATEGORIES,
  filterJewelleryPieces,
  isCategoryAllowedForAudience,
  isExcludedCategoryName,
  normalizeAudienceKey,
  normalizeBackendProduct,
} from './data/jewellery';
import {
  API_BASE_URL,
  categoriesApi,
  genderCategoriesApi,
  gendersApi,
  metalTypesApi,
  productsApi,
  subCategoriesApi,
} from './services/api';

function formatAudienceLabel(genderName) {
  const key = normalizeAudienceKey(genderName);
  if (key === 'womens') return "Women's";
  if (key === 'mens') return "Men's";
  return genderName;
}

export default function App() {
  const [activePage, setActivePage] = useState('collection'); // 'collection' | 'live-studio' | 'try-on' | 'catalog-admin'
  const [selectedAudience, setSelectedAudience] = useState('all');
  const [selectedSubcategory, setSelectedSubcategory] = useState('All');
  const [selectedMetal, setSelectedMetal] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Dynamic SQL Server catalog state via TryonBackend APIs
  const [catalogPieces, setCatalogPieces] = useState([]);
  const [rawGenderCategories, setRawGenderCategories] = useState([]);
  const [audienceOptions, setAudienceOptions] = useState(AUDIENCE_CATEGORIES);
  const [subcategoriesByAudience, setSubcategoriesByAudience] = useState(null);
  const [metalOptions, setMetalOptions] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  // Dynamic Female Earrings Subcategories (fetched from SQL Server via /api/subcategories/gender-category/{id})
  const [earringSubcategories, setEarringSubcategories] = useState([]);
  const [selectedEarringSubcategoryId, setSelectedEarringSubcategoryId] = useState(null);
  const [subcategoriesLoading, setSubcategoriesLoading] = useState(false);
  const [subcategoriesError, setSubcategoriesError] = useState('');
  const [subcategoriesRetryKey, setSubcategoriesRetryKey] = useState(0);
  const [subCategoryProducts, setSubCategoryProducts] = useState(null);
  const [subCategoryProductsLoading, setSubCategoryProductsLoading] = useState(false);
  const [subCategoryProductsError, setSubCategoryProductsError] = useState('');
  const [subCategoryProductsRetryKey, setSubCategoryProductsRetryKey] = useState(0);

  const [selectedPiece, setSelectedPiece] = useState(null);
  const [mirrorModalMode, setMirrorModalMode] = useState(null); // null | 'camera' | 'capture' | 'upload'
  const [hasPlayedOpeningShowcase, setHasPlayedOpeningShowcase] = useState(false);

  useEffect(() => {
    if (
      activePage !== 'collection' ||
      selectedAudience !== 'all' ||
      selectedSubcategory !== 'All' ||
      selectedMetal !== 'All' ||
      Boolean(searchQuery.trim())
    ) {
      setHasPlayedOpeningShowcase(true);
    }
  }, [activePage, selectedAudience, selectedSubcategory, selectedMetal, searchQuery]);
  const [uploadedImage, setUploadedImage] = useState(null);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const fileInputRef = useRef(null);

  const fetchBackendCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setApiError('');
    try {
      const [genders, categories, genderCategories, metalTypes, productsRes] = await Promise.all([
        gendersApi.getAll(),
        categoriesApi.getAll(),
        genderCategoriesApi.getAll(),
        metalTypesApi.getAll(),
        productsApi.getAll({ pageNumber: 1, pageSize: 100 }),
      ]);

      const activeCategoryIds = new Set(
        (categories || [])
          .filter((c) => c.isActive && !isExcludedCategoryName(c.categoryName))
          .map((c) => c.categoryId)
      );

      const activeGc = (genderCategories || []).filter(
        (gc) =>
          gc.isActive &&
          activeCategoryIds.has(gc.categoryId) &&
          !isExcludedCategoryName(gc.categoryName) &&
          isCategoryAllowedForAudience(gc.genderName, gc.categoryName)
      );
      setRawGenderCategories(activeGc);

      const subMap = { all: [] };
      activeGc.forEach((gc) => {
        const key = normalizeAudienceKey(gc.genderName);
        if (!subMap[key]) subMap[key] = [];
        if (!subMap[key].includes(gc.categoryName)) {
          subMap[key].push(gc.categoryName);
        }
        if (!subMap.all.includes(gc.categoryName)) {
          subMap.all.push(gc.categoryName);
        }
      });

      const activeGenders = (genders || []).filter((g) => g.isActive);
      const nextAudiences = activeGenders
        .map((g) => {
          const id = normalizeAudienceKey(g.genderName);
          return {
            id,
            genderId: g.genderId,
            label: formatAudienceLabel(g.genderName),
            subcategories: subMap[id] || [],
          };
        })
        // Put Women's before Men's to match existing navigation order
        .sort((a, b) => {
          if (a.id === 'womens') return -1;
          if (b.id === 'womens') return 1;
          return 0;
        });

      const normalizedProducts = (productsRes?.data || [])
        .filter((p) => !isExcludedCategoryName(p.category))
        .map((p) => normalizeBackendProduct(p, activeGc));

      setCatalogPieces(normalizedProducts);
      setSelectedPiece((prev) => {
        if (!prev) return null;
        const match = normalizedProducts.find(
          (item) => item.productId === prev?.productId || item.id === prev?.id
        );
        return match || null;
      });

      if (nextAudiences.length > 0) {
        setAudienceOptions(nextAudiences);
        setSubcategoriesByAudience(subMap);
      }

      const activeMetals = (metalTypes || [])
        .filter((m) => m.isActive)
        .map((m) => m.metalName);
      setMetalOptions(activeMetals);
    } catch (err) {
      setApiError(
        err?.message ||
          `Unable to reach TryonBackend API at ${API_BASE_URL}.`
      );
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBackendCatalog();
  }, [fetchBackendCatalog]);

  // Dynamically identify Female -> Earrings GenderCategoryId without hardcoding IDs or subcategory names
  const selectedFemaleEarringsGc = useMemo(() => {
    if (
      selectedAudience !== 'womens' ||
      (selectedSubcategory || '').trim().toLowerCase() !== 'earrings'
    ) {
      return null;
    }
    return (
      rawGenderCategories.find(
        (gc) =>
          normalizeAudienceKey(gc.genderName) === 'womens' &&
          (gc.categoryName || '').trim().toLowerCase() === 'earrings'
      ) || null
    );
  }, [selectedAudience, selectedSubcategory, rawGenderCategories]);

  useEffect(() => {
    if (!selectedFemaleEarringsGc) {
      setEarringSubcategories([]);
      setSelectedEarringSubcategoryId(null);
      setSubcategoriesLoading(false);
      setSubcategoriesError('');
      setSubCategoryProducts(null);
      setSubCategoryProductsLoading(false);
      setSubCategoryProductsError('');
      return undefined;
    }

    let cancelled = false;
    setSubcategoriesLoading(true);
    setSubcategoriesError('');

    subCategoriesApi
      .getByGenderCategory(selectedFemaleEarringsGc.genderCategoryId)
      .then((list) => {
        if (cancelled) return;
        const normalized = Array.isArray(list) ? list : list?.data || [];
        setEarringSubcategories(normalized);
      })
      .catch((err) => {
        if (cancelled) return;
        setEarringSubcategories([]);
        setSubcategoriesError(
          err?.message || 'Unable to load Earrings subcategories.'
        );
      })
      .finally(() => {
        if (!cancelled) setSubcategoriesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFemaleEarringsGc, subcategoriesRetryKey]);

  useEffect(() => {
    if (!selectedFemaleEarringsGc || selectedEarringSubcategoryId === null) {
      setSubCategoryProducts(null);
      setSubCategoryProductsLoading(false);
      setSubCategoryProductsError('');
      return undefined;
    }

    let cancelled = false;
    setSubCategoryProductsLoading(true);
    setSubCategoryProductsError('');

    productsApi
      .getBySubCategory(selectedEarringSubcategoryId)
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res) ? res : res?.data || [];
        const normalized = rows
          .filter((p) => !isExcludedCategoryName(p.category))
          .map((p) => normalizeBackendProduct(p, rawGenderCategories));
        setSubCategoryProducts(normalized);
      })
      .catch((err) => {
        if (cancelled) return;
        setSubCategoryProducts([]);
        setSubCategoryProductsError(
          err?.message || 'Unable to load products for selected subcategory.'
        );
      })
      .finally(() => {
        if (!cancelled) setSubCategoryProductsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedFemaleEarringsGc,
    selectedEarringSubcategoryId,
    rawGenderCategories,
    subCategoryProductsRetryKey,
  ]);

  const filteredPieces = useMemo(() => {
    if (selectedFemaleEarringsGc && selectedEarringSubcategoryId !== null) {
      return filterJewelleryPieces(subCategoryProducts || [], {
        audience: 'womens',
        category: 'All',
        metal: selectedMetal,
        search: searchQuery,
      });
    }
    return filterJewelleryPieces(catalogPieces, {
      audience: selectedAudience,
      category: selectedSubcategory,
      metal: selectedMetal,
      search: searchQuery,
    });
  }, [
    selectedFemaleEarringsGc,
    selectedEarringSubcategoryId,
    subCategoryProducts,
    catalogPieces,
    selectedAudience,
    selectedSubcategory,
    selectedMetal,
    searchQuery,
  ]);

  const handleSelectAudience = (audienceId) => {
    setSelectedAudience(audienceId);
    setSelectedSubcategory('All');
    setSelectedEarringSubcategoryId(null);
    setSelectedMetal('All');
    // Never keep a men's piece selected for women, or the other way round
    setSelectedPiece((prev) =>
      prev?.audience && audienceId !== 'all' && prev.audience !== audienceId ? null : prev
    );
  };

  const handleSelectSubcategory = (categoryName) => {
    setSelectedSubcategory(categoryName);
    setSelectedEarringSubcategoryId(null);
    setSubCategoryProducts(null);
    setSubCategoryProductsError('');
  };

  const handleSearchChange = (value) => {
    setSearchQuery(value);
    if (
      value.trim().length > 0 &&
      (activePage === 'live-studio' || activePage === 'catalog-admin') &&
      !collectionOpen &&
      !mirrorModalMode
    ) {
      setActivePage('collection');
    }
  };

  const handleResetFilters = () => {
    setSelectedAudience('all');
    setSelectedSubcategory('All');
    setSelectedEarringSubcategoryId(null);
    setSelectedMetal('All');
    setSearchQuery('');
  };

  const handleSelectPiece = (piece) => {
    setSelectedPiece(piece);
    if (piece?.audience) {
      setSelectedAudience(piece.audience);
    }
  };

  const handleTryProductFromCollection = (piece) => {
    if (!piece) return;
    if (uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
      setUploadedImage(null);
    }
    handleSelectPiece(piece);
    setSelectedSubcategory('All');
    setSelectedMetal('All');
    setCollectionOpen(false);
    setMirrorModalMode(null);
    setActivePage('try-on');
  };

  const handleTryProductFromAdmin = (rawProduct) => {
    const existing = catalogPieces.find(
      (item) => item.productId === rawProduct.productId
    );
    const targetPiece =
      existing || normalizeBackendProduct(rawProduct, rawGenderCategories);
    if (uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
      setUploadedImage(null);
    }
    handleSelectPiece(targetPiece);
    setMirrorModalMode(null);
    setActivePage('try-on');
  };

  const handleClearUploadedImage = () => {
    if (uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
      setUploadedImage(null);
    }
  };

  useEffect(() => {
    return () => {
      if (uploadedImage) {
        URL.revokeObjectURL(uploadedImage);
      }
    };
  }, [uploadedImage]);

  const handleOpenMirror = (mode) => {
    if (mode !== 'upload' && uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
      setUploadedImage(null);
    }
    setMirrorModalMode(mode);
  };

  const handleUploadClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (uploadedImage) {
      URL.revokeObjectURL(uploadedImage);
    }
    const nextUrl = URL.createObjectURL(file);
    setUploadedImage(nextUrl);
    if (activePage === 'live-studio') {
      setMirrorModalMode('upload');
    }
  };

  const handleHeaderTabSelect = (tabId) => {
    setMirrorModalMode(null);
    if (tabId === 'collection') {
      setSelectedAudience('all');
      setSelectedSubcategory('All');
      setSelectedMetal('All');
      setSelectedPiece(null);
      setActivePage('collection');
      return;
    }
    if (tabId === 'live-studio' || tabId === 'catalog-admin') {
      setSelectedPiece(null);
      setActivePage(tabId);
      return;
    }
    handleSelectAudience(tabId);
    setSelectedPiece(null);
    setActivePage('collection');
  };

  const activeHeaderTab =
    activePage === 'catalog-admin'
      ? 'catalog-admin'
      : activePage === 'live-studio' || activePage === 'try-on'
      ? 'live-studio'
      : selectedAudience === 'womens' || selectedAudience === 'mens'
      ? selectedAudience
      : null;

  return (
    <div className="relative min-h-screen bg-white text-[#091933] overflow-x-clip">
      {!mirrorModalMode && activePage !== 'try-on' && (
        <div
          aria-hidden="true"
          data-testid="corner-particle-rays"
          className="pointer-events-none fixed top-[72px] right-0 z-0 h-[600px] w-[min(100vw,860px)] overflow-hidden"
          style={{
            WebkitMaskImage:
              'radial-gradient(ellipse 88% 90% at 74% 8%, #000 45%, transparent 100%)',
            maskImage:
              'radial-gradient(ellipse 88% 90% at 74% 8%, #000 45%, transparent 100%)',
          }}
        >
          <ParticleRays
            color="#091933"
            particleColor="#C88E24"
            angle={0}
            spread={1}
            particleCount={12000}
            sparkle={2.6}
            rippleStrength={1}
            intro
            intensity={1.25}
            length={1}
            originX={0.72}
            rayCount={12}
            particleSize={1.25}
            speed={1}
            hoverRadius={0.18}
            rippleSpeed={1.55}
            introDuration={1.6}
            lightMode
          />
        </div>
      )}

      {/* The full-screen studio hides the website header and its space */}
      <div className={mirrorModalMode ? 'invisible' : undefined}>
        {activePage !== 'try-on' && (
          <Header
            activeTab={activeHeaderTab}
            onSelectTab={handleHeaderTabSelect}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
            onTryOnClick={() => {
              setSelectedPiece(null);
              handleOpenMirror('camera');
            }}
          />
        )}

        <main className="relative z-10">
          {activePage === 'collection' && (
            <JewelleryCollectionHome
              pieces={filteredPieces}
              totalCount={catalogPieces.length}
              catalogLoading={catalogLoading}
              apiError={apiError}
              onRetryCatalog={fetchBackendCatalog}
              audienceOptions={audienceOptions}
              subcategoriesByAudience={subcategoriesByAudience}
              metalOptions={metalOptions}
              selectedAudience={selectedAudience}
              selectedSubcategory={selectedSubcategory}
              selectedMetal={selectedMetal}
              searchQuery={searchQuery}
              onSelectAudience={handleSelectAudience}
              onSelectSubcategory={handleSelectSubcategory}
              onSelectMetal={setSelectedMetal}
              onResetFilters={handleResetFilters}
              showEarSubcategories={Boolean(selectedFemaleEarringsGc)}
              earSubcategories={earringSubcategories}
              selectedEarSubcategoryId={selectedEarringSubcategoryId}
              onSelectEarSubcategory={setSelectedEarringSubcategoryId}
              earSubcategoriesLoading={subcategoriesLoading}
              earSubcategoriesError={subcategoriesError}
              onRetryEarSubcategories={() =>
                setSubcategoriesRetryKey((prev) => prev + 1)
              }
              subCategoryProductsLoading={subCategoryProductsLoading}
              subCategoryProductsError={subCategoryProductsError}
              onRetrySubCategoryProducts={() =>
                setSubCategoryProductsRetryKey((prev) => prev + 1)
              }
              selectedPiece={selectedPiece}
              onTryProduct={handleTryProductFromCollection}
              skipOpeningOnMount={hasPlayedOpeningShowcase}
              onOpeningShowcaseDismissed={() => setHasPlayedOpeningShowcase(true)}
              onOpenLiveStudio={() => {
                setSelectedPiece(null);
                setActivePage('live-studio');
              }}
              onOpenTryOnMirror={() => {
                setSelectedPiece(null);
                handleOpenMirror('camera');
              }}
            />
          )}

          {activePage === 'live-studio' && (
            <LiveStudioMirror
              onOpenCamera={() => handleOpenMirror('camera')}
              onCapturePhoto={() => handleOpenMirror('capture')}
              onUploadClick={handleUploadClick}
              onBrowseCollection={() => setCollectionOpen(true)}
            />
          )}

          {activePage === 'try-on' && (
            <TryOnStudio
              mode={mirrorModalMode ? 'preview' : 'camera'}
              isFullScreen={false}
              pieces={catalogPieces}
              catalogLoading={catalogLoading}
              apiError={apiError}
              onRetryCatalog={fetchBackendCatalog}
              audienceOptions={audienceOptions}
              subcategoriesByAudience={subcategoriesByAudience}
              metalOptions={metalOptions}
              selectedAudience={selectedAudience}
              selectedSubcategory={selectedSubcategory}
              selectedMetal={selectedMetal}
              searchQuery={searchQuery}
              onSelectAudience={handleSelectAudience}
              onSelectSubcategory={handleSelectSubcategory}
              onSelectMetal={setSelectedMetal}
              onResetFilters={handleResetFilters}
              showEarSubcategories={Boolean(selectedFemaleEarringsGc)}
              earSubcategories={earringSubcategories}
              selectedEarSubcategoryId={selectedEarringSubcategoryId}
              onSelectEarSubcategory={setSelectedEarringSubcategoryId}
              earSubcategoriesLoading={subcategoriesLoading}
              earSubcategoriesError={subcategoriesError}
              onRetryEarSubcategories={() =>
                setSubcategoriesRetryKey((prev) => prev + 1)
              }
              subCategoryProducts={subCategoryProducts}
              subCategoryProductsLoading={subCategoryProductsLoading}
              subCategoryProductsError={subCategoryProductsError}
              onRetrySubCategoryProducts={() =>
                setSubCategoryProductsRetryKey((prev) => prev + 1)
              }
              selectedPiece={selectedPiece}
              onSelectPiece={handleSelectPiece}
              uploadedImage={uploadedImage}
              onRequestUpload={handleUploadClick}
              onClearUpload={handleClearUploadedImage}
              onClose={() => setActivePage('collection')}
            />
          )}

          {activePage === 'catalog-admin' && (
            <CatalogAdmin
              onCatalogMutated={fetchBackendCatalog}
              onTryProduct={handleTryProductFromAdmin}
            />
          )}
        </main>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Upload portrait photo"
      />

      {mirrorModalMode && (
        <TryOnStudio
          mode={mirrorModalMode}
          isFullScreen
          pieces={catalogPieces}
          catalogLoading={catalogLoading}
          apiError={apiError}
          onRetryCatalog={fetchBackendCatalog}
          audienceOptions={audienceOptions}
          subcategoriesByAudience={subcategoriesByAudience}
          metalOptions={metalOptions}
          selectedAudience={selectedAudience}
          selectedSubcategory={selectedSubcategory}
          selectedMetal={selectedMetal}
          searchQuery={searchQuery}
          onSelectAudience={handleSelectAudience}
          onSelectSubcategory={handleSelectSubcategory}
          onSelectMetal={setSelectedMetal}
          onResetFilters={handleResetFilters}
          showEarSubcategories={Boolean(selectedFemaleEarringsGc)}
          earSubcategories={earringSubcategories}
          selectedEarSubcategoryId={selectedEarringSubcategoryId}
          onSelectEarSubcategory={setSelectedEarringSubcategoryId}
          earSubcategoriesLoading={subcategoriesLoading}
          earSubcategoriesError={subcategoriesError}
          onRetryEarSubcategories={() => setSubcategoriesRetryKey((prev) => prev + 1)}
          subCategoryProducts={subCategoryProducts}
          subCategoryProductsLoading={subCategoryProductsLoading}
          subCategoryProductsError={subCategoryProductsError}
          onRetrySubCategoryProducts={() => setSubCategoryProductsRetryKey((prev) => prev + 1)}
          selectedPiece={selectedPiece}
          onSelectPiece={handleSelectPiece}
          uploadedImage={uploadedImage}
          onRequestUpload={handleUploadClick}
          onClearUpload={handleClearUploadedImage}
          onClose={() => setMirrorModalMode(null)}
        />
      )}

      <CollectionModal
        isOpen={collectionOpen}
        pieces={catalogPieces}
        catalogLoading={catalogLoading}
        apiError={apiError}
        onRetryCatalog={fetchBackendCatalog}
        audienceOptions={audienceOptions}
        subcategoriesByAudience={subcategoriesByAudience}
        metalOptions={metalOptions}
        selectedAudience={selectedAudience}
        selectedSubcategory={selectedSubcategory}
        selectedMetal={selectedMetal}
        searchQuery={searchQuery}
        onSelectAudience={handleSelectAudience}
        onSelectSubcategory={setSelectedSubcategory}
        onSelectMetal={setSelectedMetal}
        onResetFilters={handleResetFilters}
        selectedPiece={selectedPiece}
        onSelectPiece={handleSelectPiece}
        onClose={() => setCollectionOpen(false)}
        onTryNow={() => {
          setCollectionOpen(false);
          setActivePage('try-on');
        }}
      />
    </div>
  );
}
