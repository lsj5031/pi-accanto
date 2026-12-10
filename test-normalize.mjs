import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_IMAGE_LIMITS, OMITTED, applyImagePlaceholders, budgetImages, chooseImageSource,
  collectPage, parseSrcset, pickSrcsetCandidate, planImages, resolveImageUrl,
} from './normalize.js';

const PAGE = 'https://example.com/blog/post/';

test('resolves page-relative, root-relative and protocol-relative image URLs', () => {
  assert.equal(resolveImageUrl('photo.png', PAGE), 'https://example.com/blog/post/photo.png');
  assert.equal(resolveImageUrl('/img/photo.png', PAGE), 'https://example.com/img/photo.png');
  assert.equal(resolveImageUrl('//cdn.example.net/photo.png', PAGE), 'https://cdn.example.net/photo.png');
  assert.equal(resolveImageUrl(' https://cdn.example.net/a.png ', PAGE), 'https://cdn.example.net/a.png');
  assert.equal(resolveImageUrl('../up.png?v=2', PAGE), 'https://example.com/blog/up.png?v=2');
});

test('drops sources the endpoint cannot fetch but keeps inline data images', () => {
  assert.equal(resolveImageUrl('blob:https://example.com/1234', PAGE), null);
  assert.equal(resolveImageUrl('javascript:alert(1)', PAGE), null);
  assert.equal(resolveImageUrl('about:blank', PAGE), null);
  assert.equal(resolveImageUrl('data:text/html,hi', PAGE), null);
  assert.equal(resolveImageUrl('data:image/png;base64,AAAA', PAGE), 'data:image/png;base64,AAAA');
  assert.equal(resolveImageUrl('', PAGE), null);
});

test('parses srcset without splitting CDN URLs that contain commas', () => {
  const candidates = parseSrcset('https://cdn.test/w_424,c_limit,f_webp/photo.jpg 1x, https://cdn.test/w_1600/photo.jpg 1600w');
  assert.deepEqual(candidates.map(candidate => candidate.url), [
    'https://cdn.test/w_424,c_limit,f_webp/photo.jpg',
    'https://cdn.test/w_1600/photo.jpg',
  ]);
  assert.equal(candidates[1].width, 1600);
});

test('picks the smallest srcset candidate at least as large as the target', () => {
  assert.equal(pickSrcsetCandidate('a.jpg 512w, b.jpg 1024w, c.jpg 2048w'), 'b.jpg');
  assert.equal(pickSrcsetCandidate('a.jpg 512w, b.jpg 768w'), 'b.jpg');
  assert.equal(pickSrcsetCandidate('a.jpg 1x, b.jpg 2x'), 'b.jpg');
  assert.equal(pickSrcsetCandidate('a.jpg, b.jpg'), 'b.jpg');
  assert.equal(pickSrcsetCandidate(''), '');
});

test('prefers srcset, then src, then lazy-load attributes', () => {
  assert.equal(chooseImageSource({ src: 'small.jpg', srcset: 'big.jpg 1600w' }, PAGE), 'https://example.com/blog/post/big.jpg');
  assert.equal(chooseImageSource({ src: '/photo.jpg' }, PAGE), 'https://example.com/photo.jpg');
  assert.equal(chooseImageSource({ src: 'data:image/gif;base64,R0lGOD', lazy: { 'data-src': '/lazy.jpg' } }, PAGE), 'https://example.com/lazy.jpg');
  assert.equal(chooseImageSource({ lazy: { 'data-srcset': '/lazy-800.jpg 800w' } }, PAGE), 'https://example.com/lazy-800.jpg');
});

test('planning drops tracking pixels, SVG icons, hidden images and duplicates', () => {
  const entries = planImages([
    { src: '/pixel.gif', width: 1, height: 1 },
    { src: '/icon.svg' },
    { src: '/hidden.jpg', hidden: true },
    { src: '/photo.jpg' },
    { src: '/photo.jpg' },
    { src: '/photo.jpg#again' },
  ], { baseUrl: PAGE, mode: 'smart' });
  assert.deepEqual(entries.map(entry => entry.reason), ['decorative', 'decorative', 'decorative', '', 'duplicate', 'duplicate']);
  assert.equal(entries.filter(entry => entry.keep).length, 1);
});

test('count cap keeps placeholders and marks the remainder as omitted', () => {
  const images = Array.from({ length: 13 }, (_, index) => ({ src: `/p${index}.jpg` }));
  const entries = planImages(images, { baseUrl: PAGE, mode: 'smart', limits: { ...DEFAULT_IMAGE_LIMITS, maxCount: 10 } });
  assert.equal(entries.filter(entry => entry.keep).length, 10);
  const over = entries.filter(entry => entry.reason === 'count');
  assert.equal(over.length, 3);
  assert.ok(over.every(entry => entry.placeholder === OMITTED));
});

test('byte and size caps turn images into placeholders or drop them', () => {
  const budgeted = budgetImages([
    { url: pageUrl('/a.jpg'), data: 'AAA', bytes: 100, width: 800, height: 600 },
    { url: pageUrl('/b.jpg'), data: 'BBB', bytes: 100, width: 800, height: 600 },
    { url: pageUrl('/small.jpg'), data: 'CCC', bytes: 100, width: 40, height: 40 },
    { url: pageUrl('/big.jpg'), data: 'DDD', bytes: 100, width: 800, height: 600 },
  ], { ...DEFAULT_IMAGE_LIMITS, maxBytes: 200, maxImageBytes: 150 }, 'smart');
  assert.equal(budgeted[0].placeholder, '[[img:1]]');
  assert.equal(budgeted[1].placeholder, '[[img:2]]');
  assert.equal(budgeted[2].placeholder, null);
  assert.equal(budgeted[3].placeholder, OMITTED);
  assert.equal(budgeted[3].reason, 'bytes');
});

test('placeholders replace Markdown images in document order and keep linked images readable', () => {
  const markdown = [
    'Intro',
    '![Hero](/blog/post/hero.jpg)',
    'Text',
    '[![Chart](/blog/post/chart.png)](https://example.com/chart)',
    '![Again](/blog/post/hero.jpg)',
    '![Gone](/pixel.gif)',
    'Outro',
  ].join('\n\n');
  const entries = [
    { url: pageUrl('/blog/post/hero.jpg'), placeholder: '[[img:1]]' },
    { url: pageUrl('/blog/post/chart.png'), placeholder: '[[img:2]]' },
    { url: pageUrl('/blog/post/hero.jpg'), placeholder: null },
    { url: pageUrl('/pixel.gif'), placeholder: null },
  ];
  const result = applyImagePlaceholders(markdown, entries, PAGE);
  assert.ok(result.includes('[[img:1]]\n\nText'));
  assert.ok(result.includes('[[img:2]]'));
  assert.ok(!result.includes('!['));
  assert.ok(!result.includes('](/blog/post/'));
  assert.ok(!result.includes('[[[img:2]]]'));
});

test('unmatched and unmatched remote images become omitted rather than leaking URLs', () => {
  const result = applyImagePlaceholders('![x](https://remote.test/a.png)', [], PAGE);
  assert.equal(result, OMITTED);
});

test('collectPage runs one pipeline and aligns text placeholders with image blocks', async () => {
  const collectedJobs = [];
  const result = await collectPage({
    mode: 'smart',
    limits: { ...DEFAULT_IMAGE_LIMITS, maxCount: 2 },
    extract: async () => ({
      title: 'Post',
      url: PAGE,
      markdown: 'A\n\n![one](one.jpg)\n\nB\n\n![two](two.jpg)\n\nC\n\n![three](three.jpg)',
      images: [
        { src: 'one.jpg', alt: 'one' },
        { src: 'one.jpg', alt: 'duplicate' },
        { src: 'two.jpg', alt: 'two' },
        { src: 'three.jpg', alt: 'three' },
        { src: 'icon.svg', alt: '' },
      ],
      fields: [{ id: 'q', value: 'search' }],
    }),
    collect: async (jobs) => {
      collectedJobs.push(...jobs);
      return { images: jobs.map((job, index) => ({
        url: job.url, data: `data${index}`, mime: 'image/webp', bytes: 10, width: 800, height: 600,
      })) };
    },
  });
  // maxCount 2 stops before the third image is fetched; it keeps its placeholder.
  assert.deepEqual(collectedJobs.map(job => job.url), [pageUrl('one.jpg'), pageUrl('two.jpg')]);
  assert.equal(result.images.length, 2);
  assert.deepEqual(result.images.map(image => image.order), [1, 2]);
  assert.equal(result.stats.candidates, 5);
  assert.equal(result.stats.omitted, 1);
  assert.ok(result.markdown.includes('[[img:1]]'));
  assert.ok(result.markdown.includes('[[img:2]]'));
  assert.ok(result.markdown.includes(OMITTED), 'the third image is over the count cap');
  assert.equal(result.fields[0].value, 'search');
});

test('off mode never asks for images', async () => {
  let collected = false;
  const result = await collectPage({
    mode: 'off',
    extract: async () => ({ title: 'Post', url: PAGE, markdown: 'Text only', images: [{ src: 'a.jpg' }] }),
    collect: async () => { collected = true; return { images: [] }; },
  });
  assert.equal(collected, false);
  assert.deepEqual(result.images, []);
  assert.equal(result.markdown, 'Text only');
});

test('truncates very long page text and says so', async () => {
  const result = await collectPage({
    mode: 'off', maxChars: 20,
    extract: async () => ({ title: 'Post', url: PAGE, markdown: 'x'.repeat(50), images: [] }),
    collect: async () => ({ images: [] }),
  });
  assert.equal(result.truncated, true);
  assert.ok(result.markdown.startsWith('xxxxxxxxxxxxxxxxxxxx'));
  assert.ok(result.markdown.includes('[Page text truncated at 20 characters.]'));
});

function pageUrl(path) {
  return new URL(path, PAGE).href;
}
