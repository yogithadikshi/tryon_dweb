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
        pageSize: 8,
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
            className="lg:col-span-4 rounded-2xl bg-[#091933] text-white p-5 border border-white/10 shadow-lg space-y-3.5 h-fit"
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

            <div className="rounded-xl bg-[#050F21] border border-white/15 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#C8B99B]">
                  7. Upload Images (Front / Side / Back)
                </label>
                <div className="inline-flex rounded-full bg-[#091933] p-0.5 border border-white/10">
                  <button
                    type="button"
                    onClick={() => setFormRemoveBg(true)}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                      formRemoveBg
                        ? 'bg-gold-400 text-[#091933]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Remove BG
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormRemoveBg(false)}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                      !formRemoveBg
                        ? 'bg-gold-400 text-[#091933]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Don&apos;t Remove BG
                  </button>
                </div>
              </div>

              {editingProductId && (
                <div className="space-y-2 pb-1">
                  <p className="text-[11px] font-semibold text-gold-300">
                    Existing Product Images ({productImages.length})
                  </p>
                  {productImages.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No uploaded images yet. Select file(s) below and click Update Product.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      {productImages.map((img, idx) => {
                        const isBroken = Boolean(brokenImageIds[img.imageId]);
                        return (
                          <div
                            key={img.imageId}
                            className={`rounded-xl p-2 border ${
                              img.isPrimary
                                ? 'border-gold-300 bg-[#102A52]'
                                : 'border-white/15 bg-white/[0.03]'
                            }`}
                          >
                            <div className="h-24 rounded-lg bg-[#091933] flex items-center justify-center overflow-hidden p-1.5">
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
                            <p className="text-[10px] text-gold-300 font-semibold mt-1 truncate">
                              {getViewLabel(idx)}
                            </p>
                            <div className="flex items-center justify-between gap-1 mt-1">
                              {img.isPrimary ? (
                                <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-gold-400 text-[#091933] font-bold">
                                  Primary
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleSetPrimaryImage(img.imageId)}
                                  className="text-[10px] text-gold-200 underline disabled:opacity-50"
                                >
                                  Make Primary
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteImage(img.imageId)}
                                className="text-[10px] text-rose-300 hover:underline disabled:opacity-50"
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

              <input
                ref={formUploadInputRef}
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  handleQueueFiles(e.target.files, 'form');
                  e.target.value = '';
                }}
                className="w-full text-xs text-slate-200 file:mr-3 file:rounded-full file:border-0 file:bg-gold-400 file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-[#091933]"
              />

              {formFilePreviews.length > 0 && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {formFilePreviews.map((preview, idx) => {
                    const isPrimary = idx === formPrimaryIndex;
                    return (
                      <div
                        key={`${preview.name}-${idx}`}
                        className={`rounded-lg p-1.5 border text-center ${
                          isPrimary
                            ? 'border-gold-300 bg-[#102A52]'
                            : 'border-white/10 bg-white/[0.03]'
                        }`}
                      >
                        <img
                          src={preview.url}
                          alt={preview.name}
                          className="w-full h-14 object-contain rounded bg-[#091933]"
                        />
                        <p className="text-[9.5px] font-semibold text-gold-300 mt-1 truncate">
                          {preview.viewLabel}
                        </p>
                        <p className="text-[9px] text-slate-400">{preview.sizeKb} KB</p>
                        <div className="flex items-center justify-between gap-1 mt-1">
                          <button
                            type="button"
                            onClick={() => setFormPrimaryIndex(idx)}
                            className={`text-[9.5px] px-1.5 py-0.5 rounded ${
                              isPrimary
                                ? 'bg-gold-400 text-[#091933] font-bold'
                                : 'text-gold-200 underline'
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
          <div className="lg:col-span-8 space-y-5">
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
                    return (
                    <div
                      key={p.productId}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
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
                          <p className="text-xs text-slate-600 mt-0.5">
                            {p.gender} · {p.category} · {p.metalType} · {p.images?.length || 0} image(s)
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onTryProduct?.(p)}
                          className="rounded-full px-3 py-1 text-xs font-semibold bg-[#091933] text-gold-300"
                        >
                          Try On
                        </button>
                        <button
                          type="button"
                          onClick={() => openImageManager(p, { scroll: true })}
                          className="rounded-full px-3 py-1 text-xs font-medium bg-ivory-200 text-[#091933]"
                        >
                          Images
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
                    );
                  })
                )}
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                <span>
                  Page {pagination.pageNumber} of {Math.max(1, pagination.totalPages)} (
                  {pagination.totalRecords} total)
                </span>
                <div className="flex gap-2">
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

            {/* Product Images Manager Panel */}
            {imageManagerProduct && (
              <div
                ref={imageDrawerRef}
                className="rounded-2xl bg-[#091933] text-white p-5 border border-white/10 shadow-lg space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.16em] text-gold-300">
                      ProductImages API
                    </p>
                    <h3 className="text-base font-bold">
                      Images for {imageManagerProduct.productName} ({imageManagerProduct.itemCode})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setImageManagerProduct(null)}
                    className="rounded-full px-3 py-1 text-xs bg-white/10 hover:bg-white/20"
                  >
                    Close
                  </button>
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

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {productImages.map((img, idx) => {
                    const isBroken = Boolean(brokenImageIds[img.imageId]);
                    const viewTag = getViewLabel(idx);
                    return (
                      <div
                        key={img.imageId}
                        className={`rounded-xl p-3 border ${
                          img.isPrimary
                            ? 'bg-[#102A52] border-gold-300'
                            : 'bg-white/[0.04] border-white/10'
                        }`}
                      >
                        <div className="h-32 sm:h-36 rounded-lg bg-[#050F21] flex items-center justify-center overflow-hidden mb-2 p-2 text-center">
                          {isBroken ? (
                            <span className="text-[10px] text-amber-200">
                              Image file missing on server
                            </span>
                          ) : (
                            <img
                              src={resolveImageUrl(img.imagePath)}
                              alt={imageManagerProduct.productName}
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
                        <p className="text-[11px] text-slate-300 truncate mb-2">
                          {viewTag} · {img.imagePath}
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
              </div>
            )}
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
