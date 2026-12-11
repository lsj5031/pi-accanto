// Page normalisation shared by the preview panel and the model request.
// Defuddle does the extraction; this module only resolves image sources,
// drops decorative images, applies the count/byte caps and swaps each image
// for a positional placeholder so the text and the image blocks stay in sync.

export const IMAGE_MODES = Object.freeze(['off', 'smart', 'all']);
export const OMITTED = '[image omitted]';
export const DEFAULT_IMAGE_LIMITS = Object.freeze({
  maxCount: 10,
  maxBytes: 6 * 1024 * 1024,
  maxImageBytes: 2 * 1024 * 1024,
  maxEdge: 1024,
  minEdge: 64,
});

const LAZY_SOURCES = [
  'data-src', 'data-lazy-src', 'data-original', 'data-url', 'data-image',
  'data-echo', 'data-hi-res-src', 'data-full-src',
];
const LAZY_SRCSETS = ['data-srcset', 'data-lazy-srcset'];
const IMAGE_TOKEN = /!\[([^\]]*)\]\(\s*(<[^>]*>|[^()\s]+)((?:\s+"[^"]*")?\s*)\)/g;
const LINKED_PLACEHOLDER = /\[(\[\[img:\d+\]\]|\[image omitted\])\]\([^()\s]*\)/g;

export function resolveImageUrl(value, baseUrl) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (/^data:/i.test(raw)) return /^data:image\//i.test(raw) ? raw : null;
  if (/^(?:blob|about|javascript|filesystem):/i.test(raw)) return null;
  try {
    const url = new URL(raw, baseUrl);
    if (!/^https?:$/.test(url.protocol)) return null;
    // Fragments never reach the server; drop them so the same file dedupes.
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

// srcset candidates separate on commas, but CDN URLs may contain commas
// (for example `w_424,c_limit,f_webp`). Tokenise on whitespace and treat a
// width/density descriptor as the end of a candidate, like Defuddle does.
export function parseSrcset(value) {
  if (typeof value !== 'string' || !value.trim()) return [];
  const candidates = [];
  let parts = [];
  for (const token of value.trim().split(/\s+/)) {
    const descriptor = token.replace(/,$/, '');
    const width = descriptor.match(/^(\d+)(?:w|h)$/i);
    const density = descriptor.match(/^(\d*\.?\d+)x$/i);
    if (width || density) {
      const url = parts.join(' ').replace(/^,/, '').replace(/,$/, '').trim();
      parts = [];
      if (url) candidates.push({ url, width: width ? Number(width[1]) : 0, density: density ? Number(density[1]) : 1 });
    } else if (token.endsWith(',')) {
      const url = [...parts, token.slice(0, -1)].join(' ').trim();
      parts = [];
      if (url) candidates.push({ url, width: 0, density: 1 });
    } else {
      parts.push(token);
    }
  }
  const last = parts.join(' ').trim();
  if (last) candidates.push({ url: last, width: 0, density: 1 });
  return candidates;
}

export function pickSrcsetCandidate(srcset, targetWidth = 1024) {
  const candidates = parseSrcset(srcset);
  if (!candidates.length) return '';
  const sized = candidates.filter(candidate => candidate.width > 0);
  if (sized.length) {
    const enough = [...sized].filter(candidate => candidate.width >= targetWidth).sort((a, b) => a.width - b.width);
    if (enough.length) return enough[0].url;
    return [...sized].sort((a, b) => b.width - a.width)[0].url;
  }
  const dense = candidates.filter(candidate => candidate.density > 1);
  if (dense.length) return [...dense].sort((a, b) => b.density - a.density)[0].url;
  return candidates[candidates.length - 1].url;
}

export function chooseImageSource(image, baseUrl) {
  if (!image || typeof image !== 'object') return null;
  for (const srcset of [image.srcset, image.lazySrcset]) {
    const picked = resolveImageUrl(pickSrcsetCandidate(srcset), baseUrl);
    if (picked) return picked;
  }
  const direct = resolveImageUrl(image.src, baseUrl);
  // A data: src is usually a low-quality placeholder; the lazy attribute
  // carries the real file. Prefer that, but keep an inline image if alone.
  if (direct && !direct.startsWith('data:')) return direct;
  for (const attribute of LAZY_SOURCES) {
    const lazy = image.lazy?.[attribute] ?? image[attribute];
    const url = resolveImageUrl(lazy, baseUrl);
    if (url) return url;
  }
  for (const attribute of LAZY_SRCSETS) {
    const url = resolveImageUrl(pickSrcsetCandidate(image.lazy?.[attribute] ?? image[attribute]), baseUrl);
    if (url) return url;
  }
  return direct;
}

// Tracking pixels, SVG icons and elements a page hides from assistive
// technology are chrome, not article content. The "all" mode only relaxes
// the small-raster filter later; these stay out in every mode.
export function isDecorativeImage(image, url) {
  if (!image) return true;
  if (image.hidden) return true;
  const width = Number(image.width) || 0;
  const height = Number(image.height) || 0;
  if ((width > 0 && width <= 2) || (height > 0 && height <= 2)) return true;
  return /\.svg(?:$|[?#])/i.test(url) || /^data:image\/svg/i.test(url);
}

export function planImages(images, { baseUrl, mode = 'smart', limits = DEFAULT_IMAGE_LIMITS } = {}) {
  const entries = [];
  const seen = new Set();
  let slots = 0;
  for (const image of Array.isArray(images) ? images : []) {
    const alt = typeof image?.alt === 'string' ? image.alt.slice(0, 300) : '';
    if (mode === 'off') {
      entries.push({ url: null, alt, keep: false, reason: 'off', placeholder: null });
      continue;
    }
    const url = chooseImageSource(image, baseUrl);
    if (!url) {
      entries.push({ url: null, alt, keep: false, reason: 'unavailable', placeholder: null });
      continue;
    }
    if (seen.has(url)) {
      entries.push({ url, alt, keep: false, reason: 'duplicate', placeholder: null });
      continue;
    }
    if (isDecorativeImage(image, url)) {
      entries.push({ url, alt, keep: false, reason: 'decorative', placeholder: null });
      continue;
    }
    seen.add(url);
    if (slots >= limits.maxCount) {
      entries.push({ url, alt, keep: false, reason: 'count', placeholder: OMITTED });
      continue;
    }
    slots += 1;
    entries.push({ url, alt, keep: true, reason: '', slot: slots, width: image.width, height: image.height });
  }
  return entries;
}

function totalBytes(images) {
  return images.reduce((sum, image) => sum + (Number.isFinite(image?.bytes) ? image.bytes : 0), 0);
}

// Apply the byte budget after encoding, in document order, and number the
// images that survive. Over-budget images keep their place as
// "[image omitted]" so the model still knows something was there.
export function budgetImages(images, limits = DEFAULT_IMAGE_LIMITS, mode = 'smart') {
  let total = 0;
  let order = 0;
  return (Array.isArray(images) ? images : []).map(image => {
    if (!image?.data) {
      return { ...image, placeholder: image?.omitted ? OMITTED : null, reason: image?.error || 'unavailable' };
    }
    if (mode !== 'all' && (Number(image.width) < limits.minEdge || Number(image.height) < limits.minEdge)) {
      return { ...image, placeholder: null, reason: 'small' };
    }
    if (image.bytes > limits.maxImageBytes || total + image.bytes > limits.maxBytes) {
      return { ...image, placeholder: OMITTED, reason: 'bytes' };
    }
    total += image.bytes;
    order += 1;
    return { ...image, placeholder: `[[img:${order}]]`, order, accepted: true };
  });
}

export function applyImagePlaceholders(markdown, entries = [], baseUrl) {
  const byUrl = new Map();
  for (const entry of entries) {
    if (entry?.url && !byUrl.has(entry.url)) byUrl.set(entry.url, entry);
  }
  const used = new Set();
  let text = String(markdown ?? '').replace(IMAGE_TOKEN, (token, alt, rawSource) => {
    const source = rawSource.startsWith('<') ? rawSource.slice(1, -1) : rawSource;
    const url = resolveImageUrl(source, baseUrl);
    const entry = url ? byUrl.get(url) : undefined;
    if (!entry) return OMITTED;
    if (used.has(entry)) return '';
    used.add(entry);
    return entry.placeholder || '';
  });
  // A linked image becomes [placeholder](href); keep the placeholder only.
  text = text.replace(LINKED_PLACEHOLDER, '$1');
  return text;
}

// One pipeline for both the preview and the model request. `extract` runs in
// the page and returns Defuddle Markdown plus raw image candidates; `collect`
// fetches and re-encodes the planned images in the same page.
export async function collectPage({ extract, collect, mode = 'smart', limits = DEFAULT_IMAGE_LIMITS, signal, maxChars = 24000 } = {}) {
  if (!IMAGE_MODES.includes(mode)) throw new Error('Unknown page image mode.');
  signal?.throwIfAborted();
  const page = await extract(mode);
  signal?.throwIfAborted();
  if (!page || page.error) throw new Error(page?.error || 'Page extraction failed.');
  let markdown = typeof page.markdown === 'string' ? page.markdown : '';
  const truncated = markdown.length > maxChars;
  if (truncated) markdown = `${markdown.slice(0, maxChars)}\n\n[Page text truncated at ${maxChars} characters.]`;
  const base = {
    title: page.title || '',
    url: page.url || '',
    mode,
    note: page.note || '',
    fields: page.fields || [],
    truncated,
  };
  if (mode === 'off') {
    return { ...base, markdown, images: [], stats: { candidates: 0, attached: 0, omitted: 0, failed: 0, bytes: 0 } };
  }
  const plan = planImages(page.images, { baseUrl: page.url, mode, limits });
  const wanted = plan.filter(entry => entry.keep);
  const collected = wanted.length
    ? await collect(wanted.map(entry => ({ url: entry.url, alt: entry.alt })), limits)
    : { images: [] };
  signal?.throwIfAborted();
  const fetched = wanted.map((entry, index) => ({ ...entry, ...(collected.images?.[index] ?? { error: 'unavailable' }) }));
  const budgeted = budgetImages(fetched, limits, mode);
  // Keep document order: a rejected duplicate must not shadow the kept image.
  const bySlot = new Map(budgeted.map(entry => [entry.slot, entry]));
  const entries = plan.map(entry => (entry.keep ? bySlot.get(entry.slot) : entry));
  const images = entries
    .filter(entry => entry.placeholder?.startsWith('[[img:') && entry.data)
    .sort((a, b) => a.order - b.order)
    .map(entry => ({
      order: entry.order,
      data: entry.data,
      mimeType: entry.mime,
      width: entry.width,
      height: entry.height,
      alt: entry.alt,
      source: entry.url,
    }));
  return {
    ...base,
    markdown: applyImagePlaceholders(markdown, entries, page.url),
    images,
    stats: {
      candidates: plan.length,
      attached: images.length,
      omitted: entries.filter(entry => entry.placeholder === OMITTED).length,
      failed: entries.filter(entry => entry.keep && !entry.data && entry.placeholder !== OMITTED).length,
      bytes: totalBytes(images),
    },
  };
}
