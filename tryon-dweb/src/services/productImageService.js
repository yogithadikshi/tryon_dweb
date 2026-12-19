import { API_BASE_URL, productImagesApi, resolveImageUrl } from './api';

export { API_BASE_URL, resolveImageUrl };

export const uploadProductImages = (productId, files, options) =>
  productImagesApi.upload(productId, files, options);

export const getProductImages = (productId) =>
  productImagesApi.getByProduct(productId);

export const setPrimaryImage = (productId, imageId) =>
  productImagesApi.setPrimary(productId, imageId);

export const deleteProductImage = (productId, imageId) =>
  productImagesApi.remove(productId, imageId);
