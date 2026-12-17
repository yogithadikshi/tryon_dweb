
const API_BASE_URL = "https://localhost:5143";

// Upload multiple images
export const uploadProductImages = async (productId, files) => {
    const formData = new FormData();

    Array.from(files).forEach((file) => {
        formData.append("files", file);
    });

    const response = await fetch(
        `${API_BASE_URL}/api/products/${productId}/images`,
        {
            method: "POST",
            body: formData
        }
    );

    if (!response.ok) {
        throw new Error(await response.text());
    }

    return await response.json();
};

// Fetch product images
export const getProductImages = async (productId) => {
    const response = await fetch(
        `${API_BASE_URL}/api/products/${productId}/images`
    );

    if (!response.ok) {
        throw new Error("Failed to fetch images");
    }

    return await response.json();
};

// Set primary image
export const setPrimaryImage = async (productId, imageId) => {
    const response = await fetch(
        `${API_BASE_URL}/api/products/${productId}/images/${imageId}/primary`,
        { method: "PUT" }
    );

    if (!response.ok) {
        throw new Error("Failed to set primary image");
    }

    return await response.json();
};

// Delete image
export const deleteProductImage = async (productId, imageId) => {
    const response = await fetch(
        `${API_BASE_URL}/api/products/${productId}/images/${imageId}`,
        { method: "DELETE" }
    );

    if (!response.ok) {
        throw new Error("Failed to delete image");
    }
};
