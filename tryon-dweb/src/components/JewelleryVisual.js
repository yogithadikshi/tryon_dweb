import React, { useEffect, useState } from 'react';

/**
 * Displays a product's uploaded image when available, automatically falling back
 * to the category/metal SVG if no image exists or the URL fails to load.
 */
export default function JewelleryVisual({
  piece,
  className = 'w-14 h-14',
  singleEarring = false,
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const imageUrl = piece?.primaryImageUrl || piece?.images?.[0]?.url || null;

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl, piece?.id]);

  if (imageUrl && !imgFailed) {
    return (
      <img
        src={imageUrl}
        alt={piece?.name || 'Jewellery piece'}
        onError={() => setImgFailed(true)}
        draggable={false}
        className={`${className} object-contain select-none`}
      />
    );
  }

  if (singleEarring && piece?.renderSingleEarringSvg) {
    return piece.renderSingleEarringSvg(className);
  }

  return piece?.renderSvg ? piece.renderSvg(className) : null;
}
