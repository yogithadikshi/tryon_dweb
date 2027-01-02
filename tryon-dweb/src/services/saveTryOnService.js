import { getMediaTransform } from './mediaTransform';

const MAX_OUTPUT_SIDE = 3200;

async function toDataUrl(url) {
  if (!url || url.startsWith('data:')) return url;
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** Copy of a node that looks the same outside the page: styles inlined, pictures embedded. */
async function freeze(node) {
  if (node.nodeType !== 1) return node.cloneNode(true);
  const style = window.getComputedStyle(node);
  let copy;
  if (node.tagName === 'CANVAS') {
    copy = document.createElement('img');
    copy.setAttribute('src', node.width && node.height ? node.toDataURL('image/png') : '');
  } else {
    copy = node.cloneNode(false);
    if (node.tagName === 'IMG') copy.setAttribute('src', await toDataUrl(node.currentSrc || node.src));
  }
  copy.removeAttribute('class');
  if (!(node instanceof SVGElement) || node.tagName.toLowerCase() === 'svg') {
    let css = '';
    for (let i = 0; i < style.length; i++) {
      css += `${style[i]}:${style.getPropertyValue(style[i])};`;
    }
    // Percentage-based insets were resolved to pixels above; page URLs must become local again
    copy.setAttribute('style', css.replace(/url\((["']?)[^"')]*#([\w-]+)\1\)/g, 'url(#$2)'));
  }
  const children = await Promise.all([...node.childNodes].map(freeze));
  children.forEach((child) => copy.appendChild(child));
  return copy;
}

/**
 * Picture of the photo or camera frame with every worn piece, at the photo's own resolution.
 * Layers are the stage children marked `data-try-on-layer`, so new categories are included.
 */
export async function renderTryOnPhoto(stage, mediaEl, { mirrored, objectFit }) {
  const boxW = stage.clientWidth;
  const boxH = stage.clientHeight;
  const mediaW = mediaEl.naturalWidth || mediaEl.videoWidth;
  const mediaH = mediaEl.naturalHeight || mediaEl.videoHeight;
  const t = getMediaTransform(mediaW, mediaH, boxW, boxH, objectFit);
  // Only the picture itself, without the empty bars beside it
  const x = Math.max(0, t.offsetX);
  const y = Math.max(0, t.offsetY);
  const w = Math.min(boxW, t.renderedW);
  const h = Math.min(boxH, t.renderedH);
  const scale = Math.min(
    Math.max(1 / t.scale, window.devicePixelRatio || 1),
    MAX_OUTPUT_SIDE / Math.max(w, h)
  );
  const out = document.createElement('canvas');
  out.width = Math.round(w * scale);
  out.height = Math.round(h * scale);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
  ctx.save();
  if (mirrored) {
    ctx.translate(boxW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(mediaEl, t.offsetX, t.offsetY, t.renderedW, t.renderedH);
  ctx.restore();

  const layers = [...stage.querySelectorAll('[data-try-on-layer]')];
  const root = document.createElement('div');
  root.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  root.setAttribute('style', `position:relative;width:${boxW}px;height:${boxH}px;overflow:hidden`);
  (await Promise.all(layers.map(freeze))).forEach((layer) => root.appendChild(layer));
  const markup = new XMLSerializer().serializeToString(root);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${out.width}" height="${out.height}" viewBox="${x} ${y} ${w} ${h}">` +
    `<foreignObject x="0" y="0" width="${boxW}" height="${boxH}">${markup}</foreignObject></svg>`;
  const picture = new Image();
  await new Promise((resolve, reject) => {
    picture.onload = resolve;
    picture.onerror = reject;
    picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  await picture.decode?.().catch(() => {});
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(picture, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
