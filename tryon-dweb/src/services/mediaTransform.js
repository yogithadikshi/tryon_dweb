/**
 * How a video frame or photo is laid out in the stage. Every measurement in both modes goes
 * through this, so live video (cover, mirrored) and photos (contain) share one geometry.
 */
export function getMediaTransform(mediaW, mediaH, boxW, boxH, objectFit = 'cover') {
  const fit = objectFit === 'contain' ? Math.min : Math.max;
  const scale = fit(boxW / mediaW, boxH / mediaH);
  const renderedW = mediaW * scale;
  const renderedH = mediaH * scale;
  return {
    scale,
    renderedW,
    renderedH,
    offsetX: (boxW - renderedW) / 2,
    offsetY: (boxH - renderedH) / 2,
  };
}
