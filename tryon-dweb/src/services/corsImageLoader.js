/**
 * Loads an image cleanly for pixel inspection (canvas getImageData / cropping)
 * without colliding with cached non-CORS <img> elements rendered in the catalogue.
 */
export function loadCorsImage(imageUrl) {
  if (!imageUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let objectUrl = null;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const cleanup = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };

    img.onload = () => {
      cleanup();
      resolve(img);
    };

    img.onerror = () => {
      cleanup();
      resolve(null);
    };

    if (typeof fetch === 'function' && typeof URL?.createObjectURL === 'function') {
      fetch(imageUrl, { mode: 'cors', cache: 'no-store' })
        .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((blob) => {
          objectUrl = URL.createObjectURL(blob);
          img.src = objectUrl;
        })
        .catch(() => {
          img.src = imageUrl.includes('?') ? `${imageUrl}&cors=1` : `${imageUrl}?cors=1`;
        });
    } else {
      img.src = imageUrl.includes('?') ? `${imageUrl}&cors=1` : `${imageUrl}?cors=1`;
    }
  });
}
