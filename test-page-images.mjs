import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';
import { DEFAULT_IMAGE_LIMITS, OMITTED, collectPage } from './normalize.js';

const CRC_TABLE = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
const crc32 = (bytes) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
  return Buffer.concat([header, data, crc]);
};

// Minimal solid-colour PNG so the browser can decode real pixels.
function png(width, height, [red, green, blue]) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = y * stride + 1 + x * 3;
      raw[offset] = red; raw[offset + 1] = green; raw[offset + 2] = blue;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const filler = 'This paragraph exists so the extractor treats the article as the main content of the page. '
  .repeat(20);

const article = `<!doctype html><html><head><title>Image fixture</title></head><body>
<nav><img src="/photo.png" alt="navigation logo"></nav>
<article>
  <h1>Image fixture</h1>
  <p>${filler}</p>
  <img src="/photo.png" srcset="/photo.png 512w, /photo.png 1600w" alt="Hero photo">
  <p>${filler}</p>
  <img data-src="/lazy.png" alt="Lazy photo" width="300" height="200">
  <p>${filler}</p>
  <img src="__CDN__/cdn.png" alt="CDN photo" width="800" height="600">
  <p>${filler}</p>
  <img src="/tiny.png" width="1" height="1" alt="tracking">
  <img src="/icon.svg" alt="icon">
  <img src="/small.png" width="40" height="40" alt="small">
  <img src="/photo.png" alt="Duplicate hero">
  <p>${filler}</p>
</article></body></html>`;

test('Defuddle extraction and image collection run in one page pipeline', { timeout: 60000 }, async () => {
  // Cross-origin CDN with a wildcard CORS grant: credentialed fetches are
  // rejected by browsers, uncredentialed ones succeed (the pbs.twimg.com pattern).
  const cdnServer = createServer((request, response) => {
    if (request.url === '/cdn.png') {
      response.setHeader('Content-Type', 'image/png');
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.end(png(800, 600, [90, 200, 60]));
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((done) => cdnServer.listen(0, '127.0.0.1', done));
  const cdnOrigin = `http://localhost:${cdnServer.address().port}`;
  const server = createServer((request, response) => {
    if (request.url === '/article') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(article.replaceAll('__CDN__', cdnOrigin));
    } else if (request.url === '/photo.png') {
      response.setHeader('Content-Type', 'image/png');
      response.end(png(1600, 1000, [40, 90, 200]));
    } else if (request.url === '/lazy.png') {
      response.setHeader('Content-Type', 'image/png');
      response.end(png(300, 200, [20, 160, 90]));
    } else if (request.url === '/small.png') {
      response.setHeader('Content-Type', 'image/png');
      response.end(png(40, 40, [200, 120, 40]));
    } else if (request.url === '/tiny.png') {
      response.setHeader('Content-Type', 'image/png');
      response.end(png(1, 1, [0, 0, 0]));
    } else if (request.url === '/icon.svg') {
      response.setHeader('Content-Type', 'image/svg+xml');
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16"/></svg>');
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${origin}/article`);
    await page.addScriptTag({ path: 'dist/page-extract.js' });

    const run = (mode, limits = DEFAULT_IMAGE_LIMITS) => collectPage({
      mode,
      limits,
      extract: (nextMode) => page.evaluate((value) => globalThis.__accantoDefuddleExtract(location.origin, location.href, value), mode),
      collect: (jobs, nextLimits) => page.evaluate(([value, limit]) => globalThis.__accantoCollectImages(location.origin, location.href, value, limit), [jobs, nextLimits]),
    });

    const smart = await run('smart');
    assert.equal(smart.title, 'Image fixture');
    assert.ok(smart.markdown.includes('![') === false, 'markdown should not keep remote image URLs');
    assert.match(smart.markdown, /\[\[img:1\]\]/);
    assert.match(smart.markdown, /\[\[img:2\]\]/);
    assert.match(smart.markdown, /\[\[img:3\]\]/);
    // 1600px hero and 1600px duplicate are one image; the lazy image is the second.
    assert.equal(smart.images.length, 3);
    assert.deepEqual(smart.images.map(image => image.order), [1, 2, 3]);
    assert.equal(smart.images[0].mimeType, 'image/webp');
    assert.equal(smart.images[0].width, 1024);
    assert.equal(smart.images[0].height, 640);
    assert.equal(smart.images[1].alt, 'Lazy photo');
    assert.equal(smart.images[2].alt, 'CDN photo');
    assert.equal(smart.stats.failed, 0);
    assert.ok(smart.images.every(image => image.data.length > 100));

    const capped = await run('smart', { ...DEFAULT_IMAGE_LIMITS, maxCount: 1 });
    assert.equal(capped.images.length, 1);
    assert.ok(capped.markdown.includes(OMITTED));

    const all = await run('all');
    assert.ok(all.images.length >= 3, 'all mode keeps the small raster image');

    const off = await run('off');
    assert.deepEqual(off.images, []);
    assert.equal(off.markdown.includes('![Hero'), false);
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
    await new Promise((done) => cdnServer.close(done));
  }
});
