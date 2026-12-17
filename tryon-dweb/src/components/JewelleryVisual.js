import React, { useEffect, useMemo, useState } from 'react';
import { resolveImageUrl } from '../services/api';

/**
 * Displays a product's SQL Server image (primaryImageUrl first, then any
 * available images in order), falling back to the category/metal SVG only
 * when no database image exists or every image URL fails to load.
 */
export default function JewelleryVisual({
  piece,
  className = 'w-14 h-14',
  singleEarring = false,
}) {
  const candidateUrls = useMemo(() => {
    const raw = [
      piece?.primaryImageUrl,
      ...(piece?.images || []).map((img) => img?.url || resolveImageUrl(img?.imagePath)),
    ].filter(Boolean);
    return Array.from(new Set(raw));
  }, [piece?.primaryImageUrl, piece?.images]);

  const [failedCount, setFailedCount] = useState(0);
  const candidateKey = `${piece?.id ?? ''}|${candidateUrls.join('|')}`;

  useEffect(() => {
    setFailedCount(0);
  }, [candidateKey]);

  const activeUrl = candidateUrls[failedCount] || null;

  if (activeUrl) {
    return (
      <img
        src={activeUrl}
        alt={piece?.name || 'Jewellery piece'}
        onError={() => setFailedCount((prev) => prev + 1)}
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
