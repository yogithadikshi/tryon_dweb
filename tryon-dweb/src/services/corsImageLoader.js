/**
 * Loads an image cleanly into a CORS-safe HTMLImageElement for Canvas pixel processing.
 * Fetches remote HTTP(S) URLs via CORS-mode Blob object URLs first so Chrome's
 * non-CORS homepage <img> cache never causes crossOrigin="anonymous" taint errors.
 */
export async function loadCorsImage(imageUrl) {
  if (!imageUrl || typeof Image === 'undefined') return null;

  const isRemoteHttp = /^https?:\/\//i.test(imageUrl);
  if (isRemoteHttp && typeof fetch === 'function' && typeof URL?.createObjectURL === 'function') {
    try {
      const response = await fetch(imageUrl, { mode: 'cors', cache: 'no-cache' });
      if (response && response.ok) {
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const blobImg = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = objectUrl;
        });
        URL.revokeObjectURL(objectUrl);
        if (blobImg) return blobImg;
      }
    } catch (_err) {
      // Fall through to direct crossOrigin Image load
    }
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}
