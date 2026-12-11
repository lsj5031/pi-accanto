// Runs inside the attached page (injected with chrome.scripting.executeScript
// files: ['page-extract.js']). Defuddle extracts the article; the small amount
// of code below only reports image candidates and fetches the planned images
// with the page's own cookies.
// The core bundle omits Markdown conversion; the full bundle provides
// contentMarkdown and the math fallbacks.
import Defuddle from 'defuddle/full';

const LAZY_ATTRIBUTES = [
  'data-src', 'data-lazy-src', 'data-original', 'data-url', 'data-image',
  'data-echo', 'data-hi-res-src', 'data-full-src',
];
const LAZY_SRCSETS = ['data-srcset', 'data-lazy-srcset'];

function sameDocument(origin, url) {
  if (location.origin !== origin) return false;
  return !url?.startsWith('file:') || location.href === url;
}

function editableFields() {
  return [...document.querySelectorAll('textarea,input')]
    .filter(field => field instanceof HTMLTextAreaElement || ['text', 'search', 'url', 'email', 'tel'].includes(field.type))
    .slice(0, 30)
    .map(field => ({
      id: field.id,
      label: field.getAttribute('aria-label') ?? field.name,
      value: field.value.slice(0, 4000),
      focused: field === document.activeElement,
    }));
}

function imageCandidate(image) {
  const lazy = {};
  for (const attribute of [...LAZY_ATTRIBUTES, ...LAZY_SRCSETS]) {
    const value = image.getAttribute(attribute);
    if (value) lazy[attribute] = value;
  }
  return {
    src: image.getAttribute('src') || '',
    srcset: image.getAttribute('srcset') || '',
    lazySrcset: LAZY_SRCSETS.map(attribute => lazy[attribute]).find(Boolean) || '',
    lazy,
    alt: (image.getAttribute('alt') || '').slice(0, 300),
    width: Number(image.getAttribute('width')) || 0,
    height: Number(image.getAttribute('height')) || 0,
    hidden: image.getAttribute('aria-hidden') === 'true' || image.getAttribute('role') === 'presentation',
  };
}

// A PDF shown inside the page is a viewer, not text: say so, and point the
// reader at the PDF's own tab.
function embeddedPdfNotice() {
  return document.querySelector('embed[type="application/pdf"],object[type="application/pdf"],iframe[src$=".pdf"]')
    ? 'Embedded PDF viewer text is not included. Open the PDF\u2019s original URL in its own tab and attach it to read it.'
    : '';
}

function extract(origin, url, mode) {
  if (!sameDocument(origin, url)) return { error: 'The attached tab moved to another site or local file. Choose Use this page to attach it explicitly.' };
  if (document.contentType === 'application/pdf') return { error: 'This tab is a PDF. PDFs are read with inspect_tab.' };
  let parsed;
  try {
    parsed = new Defuddle(document, {
      url: location.href,
      separateMarkdown: true,
      markdown: false,
      useAsync: false,
      removeImages: mode === 'off',
      // Lazy images have no decoded size at parse time, so Defuddle's
      // small-image filter would drop real photos. The glue filters pixels
      // by declared size and the encoded result instead.
      removeSmallImages: false,
    }).parse();
  } catch (error) {
    parsed = null;
  }
  const markdown = typeof parsed?.contentMarkdown === 'string' ? parsed.contentMarkdown : '';
  if (!markdown.trim()) {
    return {
      title: document.title,
      url: location.href,
      markdown: document.body.innerText.slice(0, 4000),
      images: [],
      note: ['Article extraction found no content, so this is the visible page text without images.', embeddedPdfNotice()].filter(Boolean).join(' '),
      fields: editableFields(),
    };
  }
  let images = [];
  if (mode !== 'off') {
    const template = document.createElement('template');
    template.innerHTML = parsed.content || '';
    images = [...template.content.querySelectorAll('img')].slice(0, 40).map(imageCandidate);
  }
  return {
    title: parsed.title || document.title,
    url: location.href,
    markdown,
    images,
    note: embeddedPdfNotice(),
    fields: editableFields(),
  };
}

function toBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function encodeImage(blob, limits) {
  const bitmap = await createImageBitmap(blob);
  try {
    if (!bitmap.width || !bitmap.height) throw new Error('Empty image.');
    const scale = Math.min(1, limits.maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable.');
    context.drawImage(bitmap, 0, 0, width, height);
    let encoded;
    try {
      encoded = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
    } catch {
      encoded = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    }
    return { blob: encoded, width, height };
  } finally {
    bitmap.close?.();
  }
}

async function fetchImage(job, limits) {
  // Public CDNs answer Access-Control-Allow-Origin: * , which browsers
  // reject for credentialed requests. Same-origin images keep cookies;
  // cross-origin images try without credentials first, then with them for
  // cookie-gated hosts that send proper CORS headers.
  let sameOrigin = false;
  try { sameOrigin = new URL(job.url).origin === location.origin; } catch { sameOrigin = false; }
  const credentialModes = sameOrigin ? ['include'] : ['omit', 'include'];
  let response;
  let lastError;
  for (const credentials of credentialModes) {
    try {
      response = await fetch(job.url, {
        credentials,
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      break;
    } catch (error) {
      lastError = error;
      response = undefined;
    }
  }
  if (!response) throw lastError;
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!type.startsWith('image/') || type === 'image/svg+xml') throw new Error('Not a raster image.');
  const blob = await response.blob();
  if (!blob.size) throw new Error('Empty image.');
  if (blob.size > limits.maxImageBytes * 4) throw new Error('Image too large to decode.');
  const { blob: encoded, width, height } = await encodeImage(blob, limits);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  return {
    url: job.url,
    mime: encoded.type || 'image/webp',
    data: toBase64(bytes),
    bytes: bytes.byteLength,
    width,
    height,
  };
}

async function collectImages(origin, url, jobs, limits) {
  if (!sameDocument(origin, url)) return { images: [], error: 'The attached tab moved to another site or local file.' };
  const images = [];
  for (const job of Array.isArray(jobs) ? jobs.slice(0, 24) : []) {
    try {
      if (typeof job?.url !== 'string' || !/^https?:|^data:image\//i.test(job.url)) throw new Error('Unsupported image URL.');
      images.push(await fetchImage(job, limits));
    } catch (error) {
      images.push({ url: job?.url || '', error: String(error?.message || error).slice(0, 120) });
    }
  }
  return { images };
}

globalThis.__accantoDefuddleExtract = extract;
globalThis.__accantoCollectImages = collectImages;
