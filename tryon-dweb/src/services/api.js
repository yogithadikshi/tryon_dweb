export const API_BASE_URL =
  process.env.REACT_APP_API_URL || 'http://localhost:5143';

export function resolveImageUrl(imagePath, cacheBustKey = null) {
  if (!imagePath) return null;
  if (/^(data:|blob:)/i.test(imagePath)) {
    return imagePath;
  }
  const baseUrl = /^https?:/i.test(imagePath)
    ? imagePath
    : `${API_BASE_URL}${imagePath.startsWith('/') ? imagePath : `/${imagePath}`}`;
  if (
    cacheBustKey === null ||
    cacheBustKey === undefined ||
    cacheBustKey === '' ||
    /[?&]v=/.test(baseUrl)
  ) {
    return baseUrl;
  }
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}v=${encodeURIComponent(String(cacheBustKey))}`;
}

async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData
    ? { ...(options.headers || {}) }
    : { 'Content-Type': 'application/json', ...(options.headers || {}) };

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return null;
  }

  const contentType = (response.headers?.get?.('content-type') || '').toLowerCase();
  let payload;
  if (contentType.includes('json')) {
    try {
      payload = await response.json();
    } catch {
      payload = typeof response.text === 'function' ? await response.text() : null;
    }
  } else {
    const rawText = typeof response.text === 'function' ? await response.text() : '';
    const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        payload = JSON.parse(trimmed);
      } catch {
        payload = rawText;
      }
    } else {
      payload = rawText;
    }
  }

  if (!response.ok) {
    let validationMessage = '';
    if (payload && typeof payload === 'object' && payload.errors && typeof payload.errors === 'object') {
      const firstErrors = Object.values(payload.errors).flat().filter(Boolean);
      if (firstErrors.length > 0) {
        validationMessage = String(firstErrors[0]);
      }
    }
    const errorMessage =
      (payload &&
        typeof payload === 'object' &&
        (payload.message || payload.detail || validationMessage || payload.title)) ||
      (typeof payload === 'string' && payload) ||
      `Request failed (${response.status})`;
    const error = new Error(errorMessage);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}

export const gendersApi = {
  getAll: () => request('/api/genders'),
  getById: (id) => request(`/api/genders/${id}`),
  create: (data) =>
    request('/api/genders', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) =>
    request(`/api/genders/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => request(`/api/genders/${id}`, { method: 'DELETE' }),
  getCategories: (id) => request(`/api/genders/${id}/categories`),
};

export const categoriesApi = {
  getAll: () => request('/api/categories'),
  getById: (id) => request(`/api/categories/${id}`),
  create: (data) =>
    request('/api/categories', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) =>
    request(`/api/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => request(`/api/categories/${id}`, { method: 'DELETE' }),
};

export const genderCategoriesApi = {
  getAll: () => request('/api/gender-categories'),
  create: (data) =>
    request('/api/gender-categories', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  remove: (id) => request(`/api/gender-categories/${id}`, { method: 'DELETE' }),
};

export const subCategoriesApi = {
  getAll: () => request('/api/subcategories'),
  getByGenderCategory: (genderCategoryId) =>
    request(`/api/subcategories/gender-category/${genderCategoryId}`),
  create: (data) =>
    request('/api/subcategories', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id, data) =>
    request(`/api/subcategories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  remove: (id) =>
    request(`/api/subcategories/${id}`, { method: 'DELETE' }),
};

export const metalTypesApi = {
  getAll: async () => {
    const res = await request('/api/metal-types');
    return Array.isArray(res) ? res : res?.data || [];
  },
  getById: (id) => request(`/api/metal-types/${id}`),
  create: (data) =>
    request('/api/metal-types', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) =>
    request(`/api/metal-types/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => request(`/api/metal-types/${id}`, { method: 'DELETE' }),
};

export const productsApi = {
  getAll: ({ search, genderId, categoryId, subCategoryId, pageNumber = 1, pageSize = 100 } = {}) => {
    const params = new URLSearchParams();
    if (search && search.trim()) params.set('search', search.trim());
    if (genderId) params.set('genderId', String(genderId));
    if (categoryId) params.set('categoryId', String(categoryId));
    if (subCategoryId) params.set('subCategoryId', String(subCategoryId));
    params.set('pageNumber', String(pageNumber));
    params.set('pageSize', String(pageSize));
    return request(`/api/products?${params.toString()}`);
  },
  getBySubCategory: (subCategoryId) =>
    request(`/api/products/subcategory/${subCategoryId}`),
  getById: (id) => request(`/api/products/${id}`),
  create: (data) =>
    request('/api/products', { method: 'POST', body: JSON.stringify(data) }),
  update: (id, data) =>
    request(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id) => request(`/api/products/${id}`, { method: 'DELETE' }),
};

export const productImagesApi = {
  getByProduct: (productId) => request(`/api/products/${productId}/images`),
  upload: (productId, files, { removeBg = true } = {}) => {
    const formData = new FormData();
    Array.from(files).forEach((file) => {
      formData.append('files', file);
    });
    const suffix = removeBg ? '' : '?removeBg=false';
    return request(`/api/products/${productId}/images${suffix}`, {
      method: 'POST',
      body: formData,
    });
  },
  setPrimary: (productId, imageId) =>
    request(`/api/products/${productId}/images/${imageId}/primary`, {
      method: 'PUT',
    }),
  remove: (productId, imageId) =>
    request(`/api/products/${productId}/images/${imageId}`, {
      method: 'DELETE',
    }),
};
