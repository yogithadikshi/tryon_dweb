import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isExcludedCategoryName, normalizeBackendProduct } from '../data/jewellery';
import {
  categoriesApi,
  genderCategoriesApi,
  gendersApi,
  metalTypesApi,
  productImagesApi,
  productsApi,
  resolveImageUrl,
} from '../services/api';
import JewelleryVisual from './JewelleryVisual';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const VIEW_LABELS = ['Front View', 'Side View', 'Back View'];

function validateImageFiles(fileList) {
  const files = Array.from(fileList || []);
  const invalid = [];
  const valid = [];

  files.forEach((file) => {
    const extOk = ALLOWED_IMAGE_EXT_RE.test(file.name || '');
    const typeOk = !file.type || ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase());
    if (!extOk || !typeOk) {
      invalid.push(`${file.name}: only JPG, JPEG, PNG, or WebP files are allowed.`);
      return;
    }
    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      invalid.push(`${file.name}: file size must be between 1 byte and 5 MB.`);
      return;
    }
    valid.push(file);
  });

  return { valid, invalid };
}

function getViewLabel(index, existingCount = 0) {
  return VIEW_LABELS[existingCount + index] || `View ${existingCount + index + 1}`;
}

function PreviewBustSvg() {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="w-10 h-10 text-[#9c99c8]/75"
    >
      {/* Dashed neck/bust silhouette */}
      <path
        d="M23 11C23 9.5 24 8 26 8H38C40 8 41 9.5 41 11V17C41 21 44 24 50 26C52 26.7 53 28.5 52.5 31L49 48C48.5 51 46 53 43 53H21C18 53 15.5 51 15 48L11.5 31C11 28.5 12 26.7 14 26C20 24 23 21 23 17V11Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="3 2.5"
      />
      {/* Necklace outline */}
      <path
        d="M21 19C23.5 27.5 40.5 27.5 43 19"
        stroke="#d8d5ff"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <circle cx="24.5" cy="24.2" r="1.2" fill="#d8d5ff" />
      <circle cx="28" cy="26" r="1.2" fill="#d8d5ff" />
      <path
        d="M32 25.8L34.2 29.2L32 32.5L29.8 29.2L32 25.8Z"
        stroke="#e5e1ff"
        strokeWidth="1.2"
        fill="rgba(229,225,255,0.22)"
      />
      <circle cx="36" cy="26" r="1.2" fill="#d8d5ff" />
      <circle cx="39.5" cy="24.2" r="1.2" fill="#d8d5ff" />
    </svg>
  );
}

const TABS = [
  { id: 'products', label: 'Products & Images' },
  { id: 'genders', label: 'Genders' },
  { id: 'categories', label: 'Categories' },
  { id: 'mappings', label: 'Gender-Category Mappings' },
  { id: 'metals', label: 'Metal Types' },
];

export default function CatalogAdmin({ onCatalogMutated, onTryProduct }) {
  const [activeTab, setActiveTab] = useState('products');
  const [banner, setBanner] = useState(null); // { type: 'success' | 'error', text }
  const [formNotice, setFormNotice] = useState(null); // { type: 'success' | 'error', text }
  const [busy, setBusy] = useState(false);

  // Reference datasets
  const [genders, setGenders] = useState([]);
  const [categories, setCategories] = useState([]);
  const [genderCategories, setGenderCategories] = useState([]);
  const [metalTypes, setMetalTypes] = useState([]);

  // Products state
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({
    pageNumber: 1,
    pageSize: 8,
    totalRecords: 0,
    totalPages: 1,
  });
  const [productFilters, setProductFilters] = useState({
    search: '',
    genderId: '',
    categoryId: '',
    pageNumber: 1,
    pageSize: 8,
  });
  const [editingProductId, setEditingProductId] = useState(null);
  const [productForm, setProductForm] = useState({
    genderId: '',
    categoryId: '',
    genderCategoryId: '',
    productName: '',
    itemCode: '',
    metalType: '',
    description: '',
  });
  const [formFiles, setFormFiles] = useState([]);
  const [formPrimaryIndex, setFormPrimaryIndex] = useState(0);
  const [formRemoveBg, setFormRemoveBg] = useState(true);
  const [isDragOverForm, setIsDragOverForm] = useState(false);
  const formUploadInputRef = useRef(null);

  // ProductImages drawer/panel state
  const [imageManagerProduct, setImageManagerProduct] = useState(null);
  const [productImages, setProductImages] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploadActionMode, setUploadActionMode] = useState(null); // 'remove' | 'keep' | null
  const [brokenImageIds, setBrokenImageIds] = useState({});
  const uploadInputRef = useRef(null);
  const editFormRef = useRef(null);
  const imageDrawerRef = useRef(null);

  const formFilePreviews = useMemo(
    () =>
      formFiles.map((file, idx) => ({
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        viewLabel: getViewLabel(idx),
        url: URL.createObjectURL(file),
      })),
    [formFiles]
  );

  useEffect(() => {
    return () => {
      formFilePreviews.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [formFilePreviews]);

  const selectedFilePreviews = useMemo(
    () =>
      selectedFiles.map((file, idx) => ({
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        viewLabel: getViewLabel(idx, productImages.length),
        url: URL.createObjectURL(file),
      })),
    [selectedFiles, productImages.length]
  );

  useEffect(() => {
    return () => {
      selectedFilePreviews.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [selectedFilePreviews]);

  // Genders form & preview categories
  const [editingGenderId, setEditingGenderId] = useState(null);
  const [genderName, setGenderName] = useState('');
  const [genderMappedCategories, setGenderMappedCategories] = useState(null);

  // Categories form
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [categoryForm, setCategoryForm] = useState({
    categoryName: '',
    description: '',
  });

  // GenderCategory mapping form
  const [mappingForm, setMappingForm] = useState({
    genderId: '',
    categoryId: '',
  });

  // MetalTypes form
  const [editingMetalId, setEditingMetalId] = useState(null);
  const [metalName, setMetalName] = useState('');

  const showSuccess = (text) => setBanner({ type: 'success', text });
  const showError = (err) =>
    setBanner({
      type: 'error',
      text: err?.message || 'Operation failed. Verify TryonBackend is running.',
    });

  const loadReferenceData = useCallback(async () => {
    try {
      const [gList, cList, gcList, mList] = await Promise.all([
        gendersApi.getAll(),
        categoriesApi.getAll(),
        genderCategoriesApi.getAll(),
        metalTypesApi.getAll(),
      ]);
      setGenders(gList || []);
      setCategories(cList || []);
      setGenderCategories(gcList || []);
      setMetalTypes(mList || []);
    } catch (err) {
      showError(err);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      const res = await productsApi.getAll({
        search: productFilters.search,
        genderId: productFilters.genderId ? Number(productFilters.genderId) : undefined,
        categoryId: productFilters.categoryId ? Number(productFilters.categoryId) : undefined,
        pageNumber: productFilters.pageNumber,
        pageSize: productFilters.pageSize || 8,
      });
      setProducts(res?.data || []);
      if (res?.pagination) {
        setPagination(res.pagination);
      }
    } catch (err) {
      showError(err);
    }
  }, [productFilters]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const refreshAll = async () => {
    await Promise.all([loadReferenceData(), loadProducts()]);
    onCatalogMutated?.();
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setProductForm({
      genderId: '',
      categoryId: '',
      genderCategoryId: '',
      productName: '',
      itemCode: '',
      metalType: '',
      description: '',
    });
    setFormFiles([]);
    setFormPrimaryIndex(0);
    if (formUploadInputRef.current) {
      formUploadInputRef.current.value = '';
    }
  };

  const handleQueueFiles = (fileList, target) => {
    const { valid, invalid } = validateImageFiles(fileList);
    if (invalid.length > 0) {
      const msg = invalid.join(' ');
      setBanner({ type: 'error', text: msg });
      if (target === 'form') {
        setFormNotice({ type: 'error', text: msg });
      }
    }
    if (target === 'form') {
      setFormFiles((prev) => [...prev, ...valid]);
    } else {
      setSelectedFiles((prev) => [...prev, ...valid]);
    }
  };

  // --- Product handlers ---
  const showFormFeedback = (type, text) => {
    setBanner({ type, text });
    setFormNotice({ type, text });
  };

  const handleProductSubmit = async (e) => {
    e.preventDefault();
    setFormNotice(null);

    const missingFields = [];
    if (!productForm.genderId) missingFields.push('Gender');
    if (!productForm.categoryId) missingFields.push('Category');
    if (!productForm.metalType.trim()) missingFields.push('Metal Type');
    if (!productForm.productName.trim()) missingFields.push('Product Name');
    if (!productForm.itemCode.trim()) missingFields.push('Item Code');

    if (missingFields.length > 0) {
      showFormFeedback(
        'error',
        `Please fill in required field(s): ${missingFields.join(', ')}.`
      );
      return;
    }

    if (!productForm.genderCategoryId) {
      showFormFeedback(
        'error',
        'Select a valid Gender and Category before saving the product.'
      );
      return;
    }

    setBusy(true);
    let createdDuringSubmit = false;
    let savedProductId = editingProductId;
    let savedSummary = {
      productId: editingProductId,
      productName: productForm.productName.trim(),
      itemCode: productForm.itemCode.trim(),
    };

    try {
      const payload = {
        genderCategoryId: Number(productForm.genderCategoryId),
        productName: productForm.productName.trim(),
        itemCode: productForm.itemCode.trim(),
        metalType: productForm.metalType.trim(),
        description: productForm.description.trim() || null,
      };

      if (editingProductId) {
        const updated = await productsApi.update(editingProductId, payload);
        savedProductId = updated?.productId || editingProductId;
        savedSummary = {
          productId: savedProductId,
          productName: updated?.productName || payload.productName,
          itemCode: updated?.itemCode || payload.itemCode,
        };
      } else {
        const created = await productsApi.create(payload);
        createdDuringSubmit = Boolean(created?.productId);
        savedProductId = created?.productId;
        savedSummary = {
          productId: savedProductId,
          productName: created?.productName || payload.productName,
          itemCode: created?.itemCode || payload.itemCode,
        };
      }

      if (savedProductId && formFiles.length > 0) {
        const uploaded = await productImagesApi.upload(savedProductId, formFiles, {
          removeBg: formRemoveBg,
        });
        const chosen = uploaded?.[formPrimaryIndex];
        if (chosen && !chosen.isPrimary) {
          await productImagesApi.setPrimary(savedProductId, chosen.imageId);
        }
        const imgs = await productImagesApi.getByProduct(savedProductId);
        setImageManagerProduct(savedSummary);
        setProductImages(imgs || []);
      }

      showFormFeedback(
        'success',
        editingProductId
          ? 'Product updated successfully.'
          : formFiles.length > 0
          ? formRemoveBg
            ? `Product created with ${formFiles.length} transparent PNG image(s) (background auto-removed).`
            : `Product created with ${formFiles.length} original image(s) (background kept).`
          : 'Product created successfully.'
      );
      resetProductForm();
      await refreshAll();
    } catch (err) {
      const errText =
        err?.message || 'Operation failed. Verify TryonBackend is running.';
      if (createdDuringSubmit && savedProductId) {
        // Prevent duplicate 409 ItemCode error if user fixes the image and clicks submit again
        setEditingProductId(savedProductId);
        setImageManagerProduct(savedSummary);
        await refreshAll();
        showFormFeedback(
          'error',
          `Product "${savedSummary.productName}" (${savedSummary.itemCode}) was created, but image upload failed: ${errText}. Adjust the image(s) and click Update Product.`
        );
      } else {
        showFormFeedback('error', errText);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivateProduct = async (productId) => {
    setBusy(true);
    try {
      await productsApi.remove(productId);
      showSuccess('Product deactivated.');
      if (imageManagerProduct?.productId === productId) {
        setImageManagerProduct(null);
      }
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- ProductImages handlers ---
  const openImageManager = async (product, { scroll = false } = {}) => {
    setImageManagerProduct(product);
    setProductImages(Array.isArray(product?.images) ? product.images : []);
    setSelectedFiles([]);
    setBrokenImageIds({});
    if (uploadInputRef.current) {
      uploadInputRef.current.value = '';
    }
    if (scroll) {
      setTimeout(() => {
        imageDrawerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
    try {
      const imgs = await productImagesApi.getByProduct(product.productId);
      setProductImages(imgs || []);
    } catch (err) {
      showError(err);
    }
  };

  const handleUploadImages = async (removeBg = true) => {
    if (!imageManagerProduct || selectedFiles.length === 0) return;
    setBusy(true);
    setUploadActionMode(removeBg ? 'remove' : 'keep');
    try {
      await productImagesApi.upload(imageManagerProduct.productId, selectedFiles, {
        removeBg,
      });
      setSelectedFiles([]);
      setBrokenImageIds({});
      if (uploadInputRef.current) {
        uploadInputRef.current.value = '';
      }
      const imgs = await productImagesApi.getByProduct(imageManagerProduct.productId);
      setProductImages(imgs || []);
      showSuccess(
        removeBg
          ? 'Background removed automatically & transparent PNG uploaded.'
          : 'Original image(s) uploaded without background removal.'
      );
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
      setUploadActionMode(null);
    }
  };

  const handleSetPrimaryImage = async (imageId) => {
    const targetProductId = imageManagerProduct?.productId || editingProductId;
    if (!targetProductId) return;
    setBusy(true);
    try {
      await productImagesApi.setPrimary(targetProductId, imageId);
      const imgs = await productImagesApi.getByProduct(targetProductId);
      setProductImages(imgs || []);
      showSuccess('Primary product image updated.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteImage = async (imageId) => {
    const targetProductId = imageManagerProduct?.productId || editingProductId;
    if (!targetProductId) return;
    setBusy(true);
    try {
      await productImagesApi.remove(targetProductId, imageId);
      const imgs = await productImagesApi.getByProduct(targetProductId);
      setProductImages(imgs || []);
      showSuccess('Product image removed.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- Genders handlers ---
  const handleGenderSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingGenderId) {
        await gendersApi.update(editingGenderId, { genderName });
        showSuccess('Gender updated.');
      } else {
        await gendersApi.create({ genderName });
        showSuccess('Gender created.');
      }
      setEditingGenderId(null);
      setGenderName('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleViewGenderCategories = async (gender) => {
    try {
      const list = await gendersApi.getCategories(gender.genderId);
      setGenderMappedCategories({ genderName: gender.genderName, items: list || [] });
    } catch (err) {
      showError(err);
    }
  };

  // --- Categories handlers ---
  const handleCategorySubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        categoryName: categoryForm.categoryName.trim(),
        description: categoryForm.description.trim() || null,
      };
      if (editingCategoryId) {
        await categoriesApi.update(editingCategoryId, payload);
        showSuccess('Category updated.');
      } else {
        await categoriesApi.create(payload);
        showSuccess('Category created.');
      }
      setEditingCategoryId(null);
      setCategoryForm({ categoryName: '', description: '' });
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- GenderCategory mapping handlers ---
  const handleMappingSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await genderCategoriesApi.create({
        genderId: Number(mappingForm.genderId),
        categoryId: Number(mappingForm.categoryId),
      });
      setMappingForm({ genderId: '', categoryId: '' });
      showSuccess('Gender-Category mapping saved.');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  // --- MetalTypes handlers ---
  const handleMetalSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingMetalId) {
        await metalTypesApi.update(editingMetalId, { metalName });
        showSuccess('Metal type updated.');
      } else {
        await metalTypesApi.create({ metalName });
        showSuccess('Metal type created.');
      }
      setEditingMetalId(null);
      setMetalName('');
      await refreshAll();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const activeGenders = genders.filter((g) => g.isActive);
  const activeCategories = categories.filter(
    (c) => c.isActive && !isExcludedCategoryName(c.categoryName)
  );
  const activeCategoryIds = new Set(activeCategories.map((c) => c.categoryId));
  const activeGenderCategories = genderCategories.filter(
    (gc) =>
      gc.isActive &&
      activeCategoryIds.has(gc.categoryId) &&
      !isExcludedCategoryName(gc.categoryName)
  );
  const formCategoriesForGender = productForm.genderId
    ? activeGenderCategories.filter(
        (gc) => String(gc.genderId) === String(productForm.genderId)
      )
    : [];

  const renderImageManagerPanel = () => {
    if (!imageManagerProduct) return null;
    return (
      <div
        ref={imageDrawerRef}
        className="mt-3 rounded-2xl bg-[#091933] text-white p-5 border border-gold-300/35 shadow-lg space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <p className="text-[11px] uppercase tracking-[0.16em] text-gold-300">
                ProductImages API
              </p>
              <span className="rounded-full bg-gold-400/20 border border-gold-300/50 px-2.5 py-0.5 text-[11px] font-semibold text-gold-200">
                Total Images: {productImages.length}
              </span>
            </div>
            <h3 className="text-base font-bold">
              Images for {imageManagerProduct.productName} ({imageManagerProduct.itemCode})
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {onTryProduct && (
              <button
                type="button"
                onClick={() => onTryProduct(imageManagerProduct)}
                className="rounded-full px-3.5 py-1 text-xs font-semibold bg-gold-400 text-[#091933] hover:brightness-105"
              >
                Try On
              </button>
            )}
            <button
              type="button"
              onClick={() => setImageManagerProduct(null)}
              className="rounded-full px-3 py-1 text-xs bg-white/10 hover:bg-white/20"
            >
              Close
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                handleQueueFiles(e.target.files, 'manager');
                e.target.value = '';
              }}
              className="text-xs text-slate-200 file:mr-3 file:rounded-full file:border-0 file:bg-gold-400 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-[#091933]"
            />
            <button
              type="button"
              disabled={busy || selectedFiles.length === 0}
              onClick={() => handleUploadImages(true)}
              className="gold-shimmer-btn rounded-full px-5 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <span className="relative z-10">
                {busy && uploadActionMode === 'remove'
                  ? 'Removing Background…'
                  : `Upload & Remove BG ${selectedFiles.length > 0 ? `(${selectedFiles.length})` : ''}`}
              </span>
            </button>
            <button
              type="button"
              disabled={busy || selectedFiles.length === 0}
              onClick={() => handleUploadImages(false)}
              className="rounded-full px-5 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/25 transition disabled:opacity-50"
            >
              {busy && uploadActionMode === 'keep'
                ? 'Uploading Original…'
                : `Upload Original (Don't Remove BG) ${selectedFiles.length > 0 ? `(${selectedFiles.length})` : ''}`}
            </button>
          </div>

          {selectedFilePreviews.length > 0 && (
            <div className="flex flex-wrap gap-2.5 pt-1">
              {selectedFilePreviews.map((preview, idx) => (
                <div
                  key={`${preview.name}-${idx}`}
                  className="w-24 rounded-xl bg-[#050F21] border border-gold-400/40 p-1.5 text-center"
                >
                  <img
                    src={preview.url}
                    alt={preview.name}
                    className="w-full h-14 object-contain rounded"
                  />
                  <p className="text-[10px] font-semibold text-gold-300 mt-1 truncate">
                    {preview.viewLabel}
                  </p>
                  <p className="text-[9.5px] text-gold-200 truncate">
                    {preview.name} ({preview.sizeKb} KB)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[10px] text-rose-300 hover:underline mt-0.5"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {productImages.length === 0 ? (
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 text-center text-xs text-slate-300">
            No uploaded images yet for {imageManagerProduct.productName} ({imageManagerProduct.itemCode}). Upload JPG, PNG, or WebP images above.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {productImages.map((img, idx) => {
              const isBroken = Boolean(brokenImageIds[img.imageId]);
              const viewTag = getViewLabel(idx);
              const fileName = (img.imagePath || '').split('/').pop() || img.imagePath;
              return (
                <div
                  key={img.imageId}
                  className={`rounded-xl p-3 border ${
                    img.isPrimary
                      ? 'bg-[#102A52] border-gold-300'
                      : 'bg-white/[0.04] border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="font-semibold text-gold-200">
                      #{idx + 1} · {viewTag}
                    </span>
                    <span className="font-mono text-[10px] text-slate-300 truncate max-w-[140px]">
                      {fileName}
                    </span>
                  </div>
                  <div className="h-32 sm:h-36 rounded-lg bg-[#050F21] flex items-center justify-center overflow-hidden mb-2 p-2 text-center">
                    {isBroken ? (
                      <span className="text-[10px] text-amber-200">
                        Image file missing on server
                      </span>
                    ) : (
                      <img
                        src={resolveImageUrl(img.imagePath)}
                        alt={`${imageManagerProduct.productName} - ${viewTag}`}
                        onError={() =>
                          setBrokenImageIds((prev) => ({ ...prev, [img.imageId]: true }))
                        }
                        style={{
                          filter: 'brightness(1.14) contrast(1.10) saturate(1.12)',
                        }}
                        className="w-full h-full object-contain"
                      />
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-300 truncate mb-2" title={img.imagePath}>
                    {img.imagePath}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    {img.isPrimary ? (
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gold-300">
                        Primary
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSetPrimaryImage(img.imageId)}
                        className="text-[11px] text-gold-300 underline"
                      >
                        Set Primary
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteImage(img.imageId)}
                      className="text-[11px] text-rose-300 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="max-w-[1360px] mx-auto px-5 sm:px-10 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-600 mb-1">
            TryonBackend Integration
          </p>
          <h1 className="font-sans text-[26px] sm:text-[34px] font-bold tracking-[-0.02em] text-[#091933]">
            Catalog &amp; Asset Manager
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Manage Genders, Categories, Gender-Category Mappings, Metal Types, Products, and Try-On Images.
          </p>
        </div>

        <button
          type="button"
          onClick={refreshAll}
          disabled={busy}
          className="rounded-full px-5 py-2 text-xs font-semibold bg-[#091933] text-white hover:bg-[#102A52] transition disabled:opacity-50"
        >
          Refresh API Data
        </button>
      </div>

      {banner && (
        <div
          role="alert"
          className={`mb-5 rounded-xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Module Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition border ${
                isActive
                  ? 'bg-[#091933] text-gold-300 border-[#091933] shadow'
                  : 'bg-white text-[#091933] border-[#E2D6BE] hover:bg-ivory-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. PRODUCTS & PRODUCT IMAGES */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Product Create / Edit Form */}
          <form
            ref={editFormRef}
            noValidate
            onSubmit={handleProductSubmit}
            className="lg:col-span-5 rounded-2xl bg-[#091933] text-white p-5 border border-white/10 shadow-lg space-y-3.5 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingProductId ? 'Edit Product' : 'Add New Product'}
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">1. Gender *</label>
                <select
                  required
                  aria-label="Product Gender"
                  value={productForm.genderId}
                  onChange={(e) =>
                    setProductForm((prev) => ({
                      ...prev,
                      genderId: e.target.value,
                      categoryId: '',
                      genderCategoryId: '',
                    }))
                  }
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="">Select Gender</option>
                  {activeGenders.map((g) => (
                    <option key={g.genderId} value={g.genderId}>
                      {g.genderName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">2. Category *</label>
                <select
                  required
                  aria-label="Product Category"
                  disabled={!productForm.genderId}
                  value={productForm.categoryId}
                  onChange={(e) => {
                    const selectedCatId = e.target.value;
                    const mapping = formCategoriesForGender.find(
                      (gc) => String(gc.categoryId) === selectedCatId
                    );
                    setProductForm((prev) => ({
                      ...prev,
                      categoryId: selectedCatId,
                      genderCategoryId: mapping ? String(mapping.genderCategoryId) : '',
                    }));
                  }}
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white disabled:opacity-50"
                >
                  <option value="">
                    {productForm.genderId ? 'Select Category' : 'Select Gender first'}
                  </option>
                  {formCategoriesForGender.map((gc) => (
                    <option key={gc.genderCategoryId} value={gc.categoryId}>
                      {gc.categoryName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">3. Metal Type *</label>
                <select
                  required
                  aria-label="Product Metal Type"
                  value={productForm.metalType}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, metalType: e.target.value }))
                  }
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                >
                  <option value="">Select Metal</option>
                  {metalTypes
                    .filter((m) => m.isActive)
                    .map((m) => (
                      <option key={m.metalTypeId} value={m.metalName}>
                        {m.metalName}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#C8B99B] mb-1">5. Item Code *</label>
                <input
                  required
                  maxLength={100}
                  value={productForm.itemCode}
                  onChange={(e) =>
                    setProductForm((prev) => ({ ...prev, itemCode: e.target.value }))
                  }
                  placeholder="e.g., WNE003"
                  className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#C8B99B] mb-1">4. Product Name *</label>
              <input
                required
                maxLength={200}
                value={productForm.productName}
                onChange={(e) =>
                  setProductForm((prev) => ({ ...prev, productName: e.target.value }))
                }
                placeholder="e.g., Bridal Kundan Necklace"
                className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#C8B99B] mb-1">6. Description</label>
              <textarea
                rows={2}
                value={productForm.description}
                onChange={(e) =>
                  setProductForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Optional product description"
                className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="relative pt-2 p-4 space-y-3.5">
              {/* Layer 1 (Back): Glowing gold diamond ring nestled along the top-right curve */}
              <svg
                viewBox="0 0 80 80"
                fill="none"
                aria-hidden="true"
                className="pointer-events-none absolute top-1.5 right-4 z-0 w-[68px] h-[68px] drop-shadow-[0_0_12px_rgba(250,214,120,0.68)]"
              >
                <defs>
                  <radialGradient id="ringGlowAura" cx="50%" cy="55%" r="50%">
                    <stop offset="0%" stopColor="#fde68a" stopOpacity="0.45" />
                    <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="goldBandGrad" x1="16" y1="26" x2="64" y2="70" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#fff3c4" />
                    <stop offset="45%" stopColor="#f5c962" />
                    <stop offset="100%" stopColor="#c78d24" />
                  </linearGradient>
                </defs>
                <circle cx="40" cy="44" r="34" fill="url(#ringGlowAura)" />
                <g transform="rotate(14 40 44)">
                  {/* Ring band */}
                  <circle cx="40" cy="51" r="18" stroke="url(#goldBandGrad)" strokeWidth="4.4" />
                  <circle cx="40" cy="51" r="15.8" stroke="#fff7d6" strokeOpacity="0.45" strokeWidth="0.9" />
                  {/* Diamond setting prongs & crown */}
                  <path
                    d="M27 25L33 15.5H47L53 25L40 35.5L27 25Z"
                    fill="#fef3c7"
                    fillOpacity="0.18"
                    stroke="url(#goldBandGrad)"
                    strokeWidth="2.1"
                    strokeLinejoin="round"
                  />
                  <path d="M27 25H53" stroke="#fde68a" strokeWidth="1.6" />
                  <path
                    d="M33 15.5L36.5 25L40 35.5L43.5 25L47 15.5"
                    stroke="#fef08a"
                    strokeWidth="1.25"
                    strokeLinejoin="round"
                  />
                  <path d="M36.5 25L40 15.5L43.5 25" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1.1" />
                </g>
              </svg>

              {/* Layer 2 (Middle): Sculpted navy-indigo card with dipped S-curve gold/violet border */}
              <svg
                viewBox="0 0 600 320"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-[1] w-full h-full drop-shadow-[0_0_16px_rgba(235,187,82,0.22)]"
              >
                <defs>
                  <linearGradient id="sec7CardFill" x1="0" y1="0" x2="600" y2="320" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#0d142c" />
                    <stop offset="55%" stopColor="#131936" />
                    <stop offset="100%" stopColor="#1c193b" />
                  </linearGradient>
                  <linearGradient id="sec7BorderGrad" x1="0" y1="0" x2="600" y2="320" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ffe59e" />
                    <stop offset="32%" stopColor="#e6b756" />
                    <stop offset="62%" stopColor="#b06be6" />
                    <stop offset="82%" stopColor="#ffe394" />
                    <stop offset="100%" stopColor="#f3be52" />
                  </linearGradient>
                </defs>
                {/* Sculpted card shape matching top-right S-curve cutout */}
                <path
                  d="M 4 24 Q 4 4 24 4 L 382 4 C 446 4 468 46 516 50 C 556 54 596 60 596 86 L 596 296 Q 596 316 576 316 L 24 316 Q 4 316 4 296 Z"
                  fill="url(#sec7CardFill)"
                  stroke="url(#sec7BorderGrad)"
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                />
                {/* Soft decorative silk wave along lower rim */}
                <path
                  d="M 6 268 C 120 306 230 278 360 300 C 470 318 545 292 594 268"
                  fill="none"
                  stroke="#f5cf72"
                  strokeOpacity="0.16"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {/* Header */}
              <div className="relative z-10 flex items-start gap-2.5 pr-16">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#f5cf72]/45 bg-[#251f33]/75 text-[#f5cf72]">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4">
                    <rect x="3" y="4" width="18" height="16" rx="2.5" />
                    <circle cx="9" cy="10" r="1.5" fill="currentColor" />
                    <path d="M4 17l5.2-5 3.8 3.6 2.6-2.4L20 17" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div>
                  <label className="block text-sm font-semibold tracking-wide text-white">
                    7. Upload Images (Front / Side / Back)
                  </label>
                  <span className="mt-1 block h-[2.5px] w-9 rounded-full bg-gradient-to-r from-[#fae19c] to-[#c7932c]" />
                </div>
              </div>

              {/* Centered Remove BG / Don't Remove BG Toggle Pills */}
              <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setFormRemoveBg(true)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition border ${
                    formRemoveBg
                      ? 'bg-gradient-to-b from-[#fae19c] via-[#e7b94f] to-[#c7932c] text-[#111528] border-[#ffe8a3] shadow-[0_0_16px_rgba(235,187,82,0.45)]'
                      : 'bg-[#1a1d3d]/85 text-slate-200 border-[#635e9c]/55 hover:border-[#f0c766]/65'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-3.5 h-3.5">
                    <path d="M15 4l5 5L8 21H3v-5L15 4z" strokeLinejoin="round" />
                    <path d="M12 7l5 5" />
                  </svg>
                  <span>Remove BG</span>
                  <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 opacity-90">
                    <path d="M12 2l1.6 4.4L18 8l-4.4 1.6L12 14l-1.6-4.4L6 8l4.4-1.6L12 2z" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setFormRemoveBg(false)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition border ${
                    !formRemoveBg
                      ? 'bg-gradient-to-b from-[#fae19c] via-[#e7b94f] to-[#c7932c] text-[#111528] border-[#ffe8a3] shadow-[0_0_16px_rgba(235,187,82,0.45)] font-bold'
                      : 'bg-[#1d2042]/90 text-slate-100 border-[#635e9c]/55 hover:border-[#f0c766]/65'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-3.5 h-3.5 text-[#a99df5]">
                    <rect x="3" y="4" width="18" height="16" rx="2.5" />
                    <circle cx="9" cy="10" r="1.5" fill="currentColor" />
                    <path d="M4 17l5-4.5 3.5 3.2 2.5-2.2L20 17" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>Don&apos;t Remove BG</span>
                </button>
              </div>

              {/* Hidden file input (kept accessible to Choose Files button & automated tests) */}
              <input
                ref={formUploadInputRef}
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                aria-label="Upload product images"
                onChange={(e) => {
                  handleQueueFiles(e.target.files, 'form');
                  e.target.value = '';
                }}
                className="sr-only"
              />

              {/* Split Body: Left Drag & Drop Zone | Right 3-Slot Preview */}
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch pt-0.5">
                {/* Left Column: Drag & Drop + Choose Files */}
                <div
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOverForm(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isDragOverForm) setIsDragOverForm(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                      setIsDragOverForm(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOverForm(false);
                    if (e.dataTransfer?.files?.length) {
                      handleQueueFiles(e.dataTransfer.files, 'form');
                    }
                  }}
                  className={`sm:col-span-6 rounded-xl border-2 border-dashed p-3.5 flex flex-col items-center justify-center text-center transition ${
                    isDragOverForm
                      ? 'border-[#fae19c] bg-[#262952]/90 shadow-[0_0_18px_rgba(245,207,114,0.3)]'
                      : 'border-[#d8b467]/75 bg-[#1b1e3d]/75 hover:border-[#f0c766]'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                    className="w-10 h-10 text-[#f5cf72] drop-shadow-[0_0_8px_rgba(245,207,114,0.45)]"
                  >
                    <path
                      d="M7 18a4.5 4.5 0 01-.5-8.97A5.5 5.5 0 0117.3 7.4 4.2 4.2 0 0117.5 18H7z"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path d="M12 16V10.5M9.5 12.8L12 10.2l2.5 2.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <p className="mt-1.5 text-xs sm:text-[13px] font-semibold text-white">
                    Drag &amp; Drop Images Here
                  </p>
                  <span className="my-1 text-[11px] text-slate-400">or</span>
                  <button
                    type="button"
                    onClick={() => formUploadInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-[#fae19c] via-[#e7b94f] to-[#c7932c] px-4 py-1.5 text-xs font-bold text-[#111528] shadow-[0_0_14px_rgba(235,187,82,0.4)] hover:brightness-105 transition border border-[#ffe8a3]"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                      <path
                        d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>Choose Files</span>
                  </button>
                  <p className="mt-2.5 text-[10px] text-slate-300">
                    Supports: JPG, PNG, WEBP &nbsp;|&nbsp; Max: 5 MB per image
                  </p>
                </div>

                {/* Right Column: Front / Side / Back Preview Slots */}
                <div className="sm:col-span-6 sm:border-l sm:border-white/10 sm:pl-3.5 flex flex-col justify-between">
                  <div className="flex items-center gap-1.5 mb-2">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      aria-hidden="true"
                      className="w-4 h-4 text-[#f5cf72]"
                    >
                      <path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6z" strokeLinejoin="round" />
                      <circle cx="12" cy="12" r="2.6" />
                    </svg>
                    <span className="text-xs sm:text-[13px] font-semibold text-white">Preview</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 my-auto">
                    {['Front', 'Side', 'Back'].map((slotName, idx) => {
                      const preview = formFilePreviews[idx];
                      const isPrimary = Boolean(preview) && idx === formPrimaryIndex;
                      return (
                        <div key={slotName} className="flex flex-col items-center gap-1.5">
                          <div
                            onClick={() => {
                              if (!preview) formUploadInputRef.current?.click();
                              else setFormPrimaryIndex(idx);
                            }}
                            title={
                              preview
                                ? `${preview.name} (${preview.sizeKb} KB) — click to set Primary`
                                : `Click to upload ${slotName} view`
                            }
                            className={`relative w-full aspect-square rounded-xl border flex items-center justify-center overflow-hidden p-1.5 transition cursor-pointer ${
                              isPrimary
                                ? 'border-[#f5cf72] bg-[#1d254c] shadow-[0_0_12px_rgba(245,207,114,0.35)]'
                                : preview
                                ? 'border-[#8a83cf]/70 bg-[#1c2042] hover:border-[#f5cf72]'
                                : 'border-[#5c5894]/60 bg-[#191d3b]/80 hover:border-[#f0c766]/65'
                            }`}
                          >
                            {preview ? (
                              <>
                                <img
                                  src={preview.url}
                                  alt={preview.name}
                                  className="w-full h-full object-contain"
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFormFiles((prev) => prev.filter((_, i) => i !== idx));
                                    setFormPrimaryIndex((prevIdx) =>
                                      prevIdx === idx ? 0 : prevIdx > idx ? prevIdx - 1 : prevIdx
                                    );
                                  }}
                                  aria-label={`Remove ${preview.name}`}
                                  className="absolute top-1 right-1 h-4 w-4 rounded-full bg-[#091933]/90 text-rose-300 text-[10px] leading-none flex items-center justify-center border border-white/15 hover:bg-rose-600 hover:text-white"
                                >
                                  ×
                                </button>
                                {isPrimary && (
                                  <span className="absolute top-1 left-1 rounded px-1 py-0.5 text-[7.5px] font-bold bg-gold-400 text-[#091933] leading-none">
                                    ★
                                  </span>
                                )}
                              </>
                            ) : (
                              <PreviewBustSvg />
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (preview) setFormPrimaryIndex(idx);
                              else formUploadInputRef.current?.click();
                            }}
                            className={`inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-[10px] font-medium border transition ${
                              isPrimary
                                ? 'bg-gold-400 text-[#091933] border-[#ffe8a3] font-bold'
                                : preview
                                ? 'bg-[#282b57] text-[#fae19c] border-[#f0c766]/50 hover:border-[#fae19c]'
                                : 'bg-[#222248]/90 text-slate-200 border-[#5c5894]/45 hover:border-[#f0c766]/60'
                            }`}
                          >
                            {isPrimary ? `${slotName} ★` : slotName}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {formFilePreviews.length > 3 && (
                    <div className="grid grid-cols-3 gap-2 pt-2">
                      {formFilePreviews.slice(3).map((preview, extraIdx) => {
                        const idx = extraIdx + 3;
                        const isPrimary = idx === formPrimaryIndex;
                        return (
                          <div
                            key={`${preview.name}-${idx}`}
                            className={`rounded-lg p-1 border text-center ${
                              isPrimary
                                ? 'border-gold-300 bg-[#102A52]'
                                : 'border-white/10 bg-white/[0.03]'
                            }`}
                          >
                            <img
                              src={preview.url}
                              alt={preview.name}
                              className="w-full h-11 object-contain rounded bg-[#091933]"
                            />
                            <p className="text-[9px] text-gold-300 mt-0.5 truncate">{preview.viewLabel}</p>
                            <div className="flex items-center justify-between gap-1 mt-0.5">
                              <button
                                type="button"
                                onClick={() => setFormPrimaryIndex(idx)}
                                className={`text-[8.5px] px-1 rounded ${
                                  isPrimary ? 'bg-gold-400 text-[#091933] font-bold' : 'text-gold-200 underline'
                                }`}
                              >
                                {isPrimary ? 'Primary' : 'Make Primary'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFormFiles((prev) => prev.filter((_, i) => i !== idx));
                                  setFormPrimaryIndex((prevIdx) =>
                                    prevIdx === idx ? 0 : prevIdx > idx ? prevIdx - 1 : prevIdx
                                  );
                                }}
                                className="text-[10px] text-rose-300"
                                aria-label={`Remove ${preview.name}`}
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {editingProductId && (
                <div className="relative z-10 space-y-2 border-t border-white/10 pt-2.5">
                  <p className="text-[11px] font-semibold text-gold-300">
                    Existing Product Images ({productImages.length})
                  </p>
                  {productImages.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No uploaded images yet. Select file(s) above and click Update Product.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      {productImages.map((img, idx) => {
                        const isBroken = Boolean(brokenImageIds[img.imageId]);
                        return (
                          <div
                            key={img.imageId}
                            className={`rounded-xl p-1.5 border ${
                              img.isPrimary
                                ? 'border-gold-300 bg-[#102A52]'
                                : 'border-white/15 bg-white/[0.03]'
                            }`}
                          >
                            <div className="h-20 rounded-lg bg-[#091933] flex items-center justify-center overflow-hidden p-1">
                              {isBroken ? (
                                <span className="text-[10px] text-amber-200 text-center">
                                  Image missing
                                </span>
                              ) : (
                                <img
                                  src={resolveImageUrl(img.imagePath)}
                                  alt={productForm.productName || 'Product'}
                                  onError={() =>
                                    setBrokenImageIds((prev) => ({
                                      ...prev,
                                      [img.imageId]: true,
                                    }))
                                  }
                                  style={{
                                    filter: 'brightness(1.14) contrast(1.10) saturate(1.12)',
                                  }}
                                  className="w-full h-full object-contain"
                                />
                              )}
                            </div>
                            <p className="text-[9.5px] text-gold-300 font-semibold mt-1 truncate">
                              {getViewLabel(idx)}
                            </p>
                            <div className="flex items-center justify-between gap-1 mt-1">
                              {img.isPrimary ? (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-gold-400 text-[#091933] font-bold">
                                  Primary
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSetPrimaryImage(img.imageId)}
                                  className="text-[9.5px] text-gold-200 underline disabled:opacity-50"
                                >
                                  Make Primary
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteImage(img.imageId)}
                                className="text-[9.5px] text-rose-300 hover:underline disabled:opacity-50"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {formNotice && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2 border ${
                  formNotice.type === 'success'
                    ? 'bg-emerald-950/70 border-emerald-400/40 text-emerald-200'
                    : 'bg-rose-950/70 border-rose-400/50 text-rose-200'
                }`}
              >
                <span>{formNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setFormNotice(null)}
                  className="text-[11px] font-semibold underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-60 disabled:cursor-wait"
              >
                <span className="relative z-10">
                  {busy
                    ? formFiles.length > 0
                      ? 'Uploading & Saving...'
                      : 'Saving...'
                    : editingProductId
                    ? 'Update Product'
                    : 'Create Product'}
                </span>
              </button>
              {editingProductId && (
                <button
                  type="button"
                  onClick={() => {
                    setFormNotice(null);
                    resetProductForm();
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10 hover:bg-white/20"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {/* Products List + Pagination + Image Manager */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl bg-white p-5 border border-[#E2D6BE] shadow-sm space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="search"
                  value={productFilters.search}
                  onChange={(e) =>
                    setProductFilters((prev) => ({
                      ...prev,
                      search: e.target.value,
                      pageNumber: 1,
                    }))
                  }
                  placeholder="Filter by product name or item code..."
                  className="flex-1 min-w-[200px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={productFilters.genderId}
                  onChange={(e) =>
                    setProductFilters((prev) => ({
                      ...prev,
                      genderId: e.target.value,
                      pageNumber: 1,
                    }))
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Genders</option>
                  {activeGenders.map((g) => (
                    <option key={g.genderId} value={g.genderId}>
                      {g.genderName}
                    </option>
                  ))}
                </select>
                <select
                  value={productFilters.categoryId}
                  onChange={(e) =>
                    setProductFilters((prev) => ({
                      ...prev,
                      categoryId: e.target.value,
                      pageNumber: 1,
                    }))
                  }
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Categories</option>
                  {activeCategories.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.categoryName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-slate-200">
                {products.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">
                    No products returned for the selected filters.
                  </p>
                ) : (
                  products.map((p) => {
                    const visualPiece = normalizeBackendProduct(p, genderCategories);
                    const isExpanded = imageManagerProduct?.productId === p.productId;
                    const rowImages = Array.isArray(p.images) ? p.images : [];
                    return (
                    <div
                      key={p.productId}
                      className={`py-3.5 transition ${isExpanded ? 'bg-ivory-100/70 -mx-2 px-2 rounded-xl' : ''}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={isExpanded}
                          aria-label={`Open full image list for ${p.productName}`}
                          onClick={() =>
                            isExpanded
                              ? setImageManagerProduct(null)
                              : openImageManager(p)
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              if (isExpanded) {
                                setImageManagerProduct(null);
                              } else {
                                openImageManager(p);
                              }
                            }
                          }}
                          className="cursor-pointer flex items-center gap-3.5 min-w-0 flex-1"
                        >
                          <div className="w-20 h-20 sm:w-24 sm:h-24 p-1.5 rounded-xl bg-[#091933] border border-[#E2D6BE] flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                            <JewelleryVisual
                              piece={visualPiece}
                              enhanceClarity
                              tightCrop
                              className="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono px-2 py-0.5 rounded bg-ivory-200 text-[#091933]">
                                {p.itemCode}
                              </span>
                              <p className="font-semibold text-sm text-[#091933]">
                                {p.productName}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <p className="text-xs text-slate-600">
                                {p.gender} · {p.category} · {p.metalType}
                              </p>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  isExpanded
                                    ? 'bg-[#091933] text-gold-300'
                                    : 'bg-ivory-200 text-[#091933]'
                                }`}
                              >
                                {rowImages.length} image(s) {isExpanded ? '▴' : '▾'}
                              </span>
                            </div>
                            {rowImages.length > 0 && (
                              <div className="flex items-center gap-1.5 mt-1.5">
                                {rowImages.slice(0, 4).map((thumb, idx) => (
                                  <img
                                    key={thumb.imageId || idx}
                                    src={resolveImageUrl(thumb.imagePath)}
                                    alt={`${p.productName} ${idx + 1}`}
                                    className={`w-7 h-7 rounded object-contain bg-[#091933] p-0.5 border ${
                                      thumb.isPrimary ? 'border-gold-400' : 'border-slate-300'
                                    }`}
                                  />
                                ))}
                                {rowImages.length > 4 && (
                                  <span className="text-[11px] font-semibold text-slate-500">
                                    +{rowImages.length - 4}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onTryProduct?.(p)}
                            className="rounded-full px-3 py-1 text-xs font-semibold bg-[#091933] text-gold-300"
                          >
                            Try On
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              isExpanded
                                ? setImageManagerProduct(null)
                                : openImageManager(p)
                            }
                            className={`rounded-full px-3 py-1 text-xs font-medium ${
                              isExpanded
                                ? 'bg-[#091933] text-gold-200'
                                : 'bg-ivory-200 text-[#091933]'
                            }`}
                          >
                            {isExpanded ? 'Hide Images' : `Images (${rowImages.length})`}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const matchedGc = activeGenderCategories.find(
                                (gc) => gc.genderCategoryId === p.genderCategoryId
                              );
                              setFormNotice(null);
                              setEditingProductId(p.productId);
                              setProductForm({
                                genderId: matchedGc ? String(matchedGc.genderId) : '',
                                categoryId: matchedGc ? String(matchedGc.categoryId) : '',
                                genderCategoryId: String(p.genderCategoryId),
                                productName: p.productName,
                                itemCode: p.itemCode,
                                metalType: p.metalType,
                                description: p.description || '',
                              });
                              openImageManager(p);
                              editFormRef.current?.scrollIntoView?.({
                                behavior: 'smooth',
                                block: 'start',
                              });
                            }}
                            className="rounded-full px-3 py-1 text-xs font-medium border border-slate-300"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeactivateProduct(p.productId)}
                            className="rounded-full px-3 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      {isExpanded && renderImageManagerPanel()}
                    </div>
                    );
                  })
                )}
              </div>

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-600">
                <span>
                  Page {pagination.pageNumber} of {Math.max(1, pagination.totalPages)} (
                  {pagination.totalRecords} total)
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5">
                    <span>Show:</span>
                    <select
                      aria-label="Products per page"
                      value={productFilters.pageSize}
                      onChange={(e) =>
                        setProductFilters((prev) => ({
                          ...prev,
                          pageSize: Number(e.target.value),
                          pageNumber: 1,
                        }))
                      }
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs bg-white"
                    >
                      <option value={8}>8</option>
                      <option value={25}>25</option>
                      <option value={100}>All (100)</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={pagination.pageNumber <= 1}
                    onClick={() =>
                      setProductFilters((prev) => ({
                        ...prev,
                        pageNumber: Math.max(1, prev.pageNumber - 1),
                      }))
                    }
                    className="rounded-full px-3 py-1 border border-slate-300 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={pagination.pageNumber >= pagination.totalPages}
                    onClick={() =>
                      setProductFilters((prev) => ({
                        ...prev,
                        pageNumber: prev.pageNumber + 1,
                      }))
                    }
                    className="rounded-full px-3 py-1 border border-slate-300 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>

            {/* Product Images Manager Panel fallback when active product is outside visible list page */}
            {imageManagerProduct &&
              !products.some((p) => p.productId === imageManagerProduct.productId) &&
              renderImageManagerPanel()}
          </div>
        </div>
      )}

      {/* 2. GENDERS */}
      {activeTab === 'genders' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleGenderSubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingGenderId ? 'Update Gender' : 'Add Gender'}
            </h2>
            <input
              required
              maxLength={50}
              value={genderName}
              onChange={(e) => setGenderName(e.target.value)}
              placeholder="e.g., Female, Male, Kids"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingGenderId ? 'Update' : 'Create'}
                </span>
              </button>
              {editingGenderId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingGenderId(null);
                    setGenderName('');
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 space-y-4">
            <div className="rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
              {genders.map((g) => (
                <div key={g.genderId} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-[#091933]">{g.genderName}</p>
                    <p className="text-xs text-slate-500">
                      ID #{g.genderId} · {g.isActive ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleViewGenderCategories(g)}
                      className="rounded-full px-3 py-1 text-xs bg-ivory-200 text-[#091933]"
                    >
                      Categories
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGenderId(g.genderId);
                        setGenderName(g.genderName);
                      }}
                      className="rounded-full px-3 py-1 text-xs border border-slate-300"
                    >
                      Edit
                    </button>
                    {g.isActive && (
                      <button
                        type="button"
                        onClick={async () => {
                          await gendersApi.remove(g.genderId);
                          showSuccess('Gender deactivated.');
                          await refreshAll();
                        }}
                        className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                      >
                        Deactivate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {genderMappedCategories && (
              <div className="rounded-2xl bg-[#091933] text-white p-4">
                <p className="text-xs text-gold-300 font-semibold mb-2">
                  Active Categories for {genderMappedCategories.genderName}:
                </p>
                <div className="flex flex-wrap gap-2">
                  {genderMappedCategories.items.length === 0 ? (
                    <span className="text-xs text-slate-300">No active mapped categories.</span>
                  ) : (
                    genderMappedCategories.items.map((item) => (
                      <span
                        key={item.genderCategoryId}
                        className="rounded-full px-3 py-1 text-xs bg-white/10 border border-white/15"
                      >
                        {item.categoryName}
                      </span>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. CATEGORIES */}
      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleCategorySubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingCategoryId ? 'Update Category' : 'Add Category'}
            </h2>
            <input
              required
              maxLength={100}
              value={categoryForm.categoryName}
              onChange={(e) =>
                setCategoryForm((prev) => ({ ...prev, categoryName: e.target.value }))
              }
              placeholder="Category name (e.g., Haram)"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <input
              maxLength={250}
              value={categoryForm.description}
              onChange={(e) =>
                setCategoryForm((prev) => ({ ...prev, description: e.target.value }))
              }
              placeholder="Description (optional)"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingCategoryId ? 'Update' : 'Create'}
                </span>
              </button>
              {editingCategoryId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCategoryId(null);
                    setCategoryForm({ categoryName: '', description: '' });
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {categories.map((c) => (
              <div key={c.categoryId} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-[#091933]">{c.categoryName}</p>
                  <p className="text-xs text-slate-500">
                    {c.description || 'No description'}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCategoryId(c.categoryId);
                      setCategoryForm({
                        categoryName: c.categoryName,
                        description: c.description || '',
                      });
                    }}
                    className="rounded-full px-3 py-1 text-xs border border-slate-300"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await categoriesApi.remove(c.categoryId);
                      showSuccess('Category deactivated.');
                      await refreshAll();
                    }}
                    className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                  >
                    Deactivate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. GENDER-CATEGORIES MAPPINGS */}
      {activeTab === 'mappings' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleMappingSubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">Map Gender &amp; Category</h2>
            <select
              required
              value={mappingForm.genderId}
              onChange={(e) =>
                setMappingForm((prev) => ({ ...prev, genderId: e.target.value }))
              }
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            >
              <option value="">Select Active Gender</option>
              {activeGenders.map((g) => (
                <option key={g.genderId} value={g.genderId}>
                  {g.genderName}
                </option>
              ))}
            </select>
            <select
              required
              value={mappingForm.categoryId}
              onChange={(e) =>
                setMappingForm((prev) => ({ ...prev, categoryId: e.target.value }))
              }
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            >
              <option value="">Select Active Category</option>
              {activeCategories.map((c) => (
                <option key={c.categoryId} value={c.categoryId}>
                  {c.categoryName}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
            >
              <span className="relative z-10">Create Mapping</span>
            </button>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {genderCategories.map((gc) => (
              <div
                key={gc.genderCategoryId}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-semibold text-sm text-[#091933]">
                    {gc.genderName} → {gc.categoryName}
                  </p>
                  <p className="text-xs text-slate-500">
                    Mapping #{gc.genderCategoryId} · {gc.isActive ? 'Active' : 'Inactive'}
                  </p>
                </div>
                {gc.isActive && (
                  <button
                    type="button"
                    onClick={async () => {
                      await genderCategoriesApi.remove(gc.genderCategoryId);
                      showSuccess('Mapping deactivated.');
                      await refreshAll();
                    }}
                    className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                  >
                    Deactivate
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. METAL TYPES */}
      {activeTab === 'metals' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <form
            onSubmit={handleMetalSubmit}
            className="md:col-span-4 rounded-2xl bg-[#091933] text-white p-5 space-y-3 h-fit"
          >
            <h2 className="text-lg font-bold">
              {editingMetalId ? 'Update Metal Type' : 'Add Metal Type'}
            </h2>
            <input
              required
              maxLength={100}
              value={metalName}
              onChange={(e) => setMetalName(e.target.value)}
              placeholder="e.g., Platinum, Gold, Silver"
              className="w-full rounded-xl bg-[#050F21] border border-white/15 px-3 py-2 text-sm text-white"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="gold-shimmer-btn rounded-full px-5 py-2 text-xs font-semibold"
              >
                <span className="relative z-10">
                  {editingMetalId ? 'Update' : 'Create'}
                </span>
              </button>
              {editingMetalId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMetalId(null);
                    setMetalName('');
                  }}
                  className="rounded-full px-4 py-2 text-xs bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="md:col-span-8 rounded-2xl bg-white p-5 border border-[#E2D6BE] divide-y divide-slate-200">
            {metalTypes.map((m) => (
              <div key={m.metalTypeId} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-sm text-[#091933]">{m.metalName}</p>
                  <p className="text-xs text-slate-500">ID #{m.metalTypeId}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMetalId(m.metalTypeId);
                      setMetalName(m.metalName);
                    }}
                    className="rounded-full px-3 py-1 text-xs border border-slate-300"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await metalTypesApi.remove(m.metalTypeId);
                      showSuccess('Metal type deactivated.');
                      await refreshAll();
                    }}
                    className="rounded-full px-3 py-1 text-xs text-rose-700 border border-rose-200"
                  >
                    Deactivate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
