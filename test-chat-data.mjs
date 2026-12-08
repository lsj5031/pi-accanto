import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { backgroundWorker, browserOptions, artifactDirectory } from './test/browser.mjs';

const artifacts = artifactDirectory('chat-data');
await mkdir(artifacts, { recursive: true });
const scratch = await mkdtemp(resolve(tmpdir(), 'accanto-chat-data-'));
let context;
try {
  const extension = resolve(scratch, 'extension');
  await cp('dist', extension, { recursive: true });
  await build({ stdin: { contents: `
    import { Harness, createRegistry } from '@earendil-works/pi-durable';
    import { IndexedDbStorage } from '@earendil-works/pi-durable/storage/indexeddb';
    import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
    import { fauxProvider, fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
    import { createModels } from '@earendil-works/pi-ai/models';
    export async function seed(database, text) {
      const faux = fauxProvider(); faux.setResponses([fauxAssistantMessage('Synthetic answer.')]);
      const models = createModels(); models.setProvider(faux.provider);
      const harness = await Harness.open(await IndexedDbStorage.open(database), { models, registry: createRegistry() }, context);
      const root = await harness.root(context);
      await root.configure({ model: { provider: faux.provider.id, modelId: faux.getModel().id } }, context);
      const run = await root.submit({ type: 'input', content: [{ type: 'text', text }] }, context);
      await run.wait(context); await harness.close(context);
    }
  `, resolveDir: process.cwd() }, bundle: true, define: { process: 'undefined' }, format: 'esm', platform: 'browser', outfile: resolve(extension, 'seed.js') });
  context = await chromium.launchPersistentContext(resolve(scratch, 'profile'), { ...browserOptions, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`], viewport: { width: 420, height: 900 } });
  await context.route(/^https?:/, route => route.abort());
  const worker = await backgroundWorker(context);
  await worker.evaluate(() => chrome.storage.local.set({ mode: 'scripted', apiKey: 'STORAGE-KEY-CANARY' }));
  const base = `chrome-extension://${new URL(worker.url()).host}/panel.html`;
  const setup = await context.newPage();
  await setup.goto(`${base}?settings=1`);
  await setup.locator('#installed-version').waitFor();
  const chats = { keep: { id: 'keep', title: 'Kept chat', updatedAt: 2 }, drop: { id: 'drop', title: 'Dropped chat', updatedAt: 1 } };
  await setup.evaluate(async chats => {
    await chrome.storage.local.set({ conversations: Object.fromEntries(Object.values(chats).map(chat => [chat.id, chat])) });
    const { seed } = await import('./seed.js');
    await seed('pi-tab-prototype-v1-keep', 'Kept question');
    await seed('pi-tab-live-v1-keep', 'Live question');
    await seed('pi-tab-prototype-v1-drop', 'Dropped question');
    await seed('pi-tab-live-v1', 'Earlier question');
  }, chats);
  await setup.close();

  const page = await context.newPage();
  page.on('dialog', dialog => dialog.accept());
  await page.goto(`${base}?conversation=keep&web=1`);
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Ready'));
  const other = await context.newPage();
  await other.goto(`${base}?conversation=drop&web=1`);
  await other.waitForFunction(() => document.getElementById('status').textContent.includes('Ready'));
  await page.locator('#history-menu > summary').click();
  await page.locator('.conversation-delete[data-delete=drop]').click();
  assert.equal(await page.locator('.conversation-delete[data-delete=drop]').textContent(), 'Confirm?', 'First click must only arm the delete');
  assert.ok((await worker.evaluate(() => chrome.storage.local.get('conversations'))).conversations.drop, 'Arming must not delete anything');
  await page.locator('.conversation-delete[data-delete=drop]').click();
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Close the other open chat panel'));
  assert.ok((await worker.evaluate(() => chrome.storage.local.get('conversations'))).conversations.drop);
  await other.close();
  await page.locator('.conversation-delete[data-delete=drop]').click();
  await page.locator('.conversation-delete[data-delete=drop]').click();
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Chat deleted'));
  assert.equal((await worker.evaluate(() => chrome.storage.local.get('conversations'))).conversations.drop, undefined, 'The catalog entry must be removed');
  const remaining = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('pi-tab-prototype-v1-drop');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const names = [...db.objectStoreNames];
      const tx = db.transaction(names, 'readonly');
      let pending = names.length, total = 0;
      for (const name of names) {
        const count = tx.objectStore(name).count();
        count.onsuccess = () => { total += count.result; if (--pending === 0) { db.close(); resolve(total); } };
        count.onerror = () => reject(count.error);
      }
      if (!names.length) { db.close(); resolve(0); }
    };
  }));
  assert.equal(remaining, 0, 'A deleted chat must leave no stored records');
  assert.ok((await page.locator('.conversation-delete').count()) === 1, 'Only the remaining chat stays listed');
  await page.screenshot({ path: resolve(artifacts, 'chat-deleted.png') });

  // Export, then import the same file back.
  const archiveCount = () => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('accanto-portable-archives', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const count = db.transaction('headers', 'readonly').objectStore('headers').count();
      count.onsuccess = () => { db.close(); resolve(count.result); };
      count.onerror = () => reject(count.error);
    };
  }));
  assert.equal(await archiveCount(), 0, 'No archives before import');
  await page.locator('#connection > summary').click();
  await worker.evaluate(async () => {
    const { conversations } = await chrome.storage.local.get('conversations');
    for (let i = 0; i < 20; i++) conversations[`extra-${i}`] = { id: `extra-${i}`, title: `Extra ${i}` };
    await chrome.storage.local.set({ conversations });
  });
  const downloaded = page.waitForEvent('download');
  await page.locator('#export-data').click();
  const exported = JSON.parse(await readFile(await (await downloaded).path(), 'utf8'));
  assert.equal(exported.version, 1);
  assert.match(exported.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(exported.chats.length, 21);
  assert.ok(!exported.chats.some(chat => chat.id === 'drop'));
  const kept = exported.chats.find(chat => chat.id === 'keep');
  assert.match(JSON.stringify(kept.messages), /Kept question/);
  assert.match(JSON.stringify(kept.messages), /Live question/);
  assert.equal(exported.settings.mode, 'scripted');
  assert.doesNotMatch(JSON.stringify(exported), /KEY-CANARY|apiKey/, 'Keys must never be exported');

  const importFile = buffer => ({ name: 'export.json', mimeType: 'application/json', buffer: Buffer.from(buffer) });
  await page.locator('#import-data').setInputFiles(importFile(JSON.stringify({ version: 2, chats: [] })));
  await page.waitForFunction(() => document.getElementById('data-status').textContent.includes('not a version 1'));
  assert.equal(await archiveCount(), 0, 'A foreign file must not import anything');
  const badSettings = { modelConnection: { api: 'unknown', endpoint: 'https://example.test/v1', modelId: 'fixture' } };
  await page.locator('#import-data').setInputFiles(importFile(JSON.stringify({ ...exported, settings: badSettings })));
  await page.waitForFunction(() => document.getElementById('data-status').textContent.includes('Invalid model configuration'));
  assert.ok(await page.locator('#import-preview').isHidden());
  await page.locator('#import-data').setInputFiles(importFile(JSON.stringify(exported)));
  await page.locator('#import-preview').waitFor({ state: 'visible' });
  assert.match(await page.locator('#import-summary').textContent(), /21 chats, 4 messages/);
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.locator('#merge-data').click()]);
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Ready'), null, { timeout: 15000 });
  assert.equal(await archiveCount(), 21, 'Merge must add the imported chat as an archive');
  assert.ok((await worker.evaluate(() => chrome.storage.local.get('conversations'))).conversations.keep, 'Merge must keep existing chats');

  await page.locator('#connection > summary').click();
  await page.locator('#import-data').setInputFiles(importFile(JSON.stringify(exported)));
  await page.locator('#import-preview').waitFor({ state: 'visible' });
  const before = await worker.evaluate(() => chrome.storage.local.get(null));
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function () {
      IDBObjectStore.prototype.add = add;
      throw new DOMException('Test write failure', 'QuotaExceededError');
    };
  });
  await page.locator('#replace-data').click();
  await page.waitForFunction(() => document.getElementById('data-status').textContent.includes('Could not import'));
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get(null)), before);
  assert.equal(await archiveCount(), 21, 'A failed replace must retain the previous archives');
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.locator('#replace-data').click()]);
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Ready'), null, { timeout: 15000 });
  assert.equal((await worker.evaluate(() => chrome.storage.local.get('conversations'))).conversations.keep, undefined, 'Replace must clear existing chats');
  assert.equal(await archiveCount(), 21, 'Replace must keep the imported chat');

  await page.locator('#connection > summary').click();
  await Promise.all([page.waitForNavigation(), page.locator('#delete-all-data').click()]);
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Connect your model'));
  const storage = await worker.evaluate(async () => ({
    local: await chrome.storage.local.get(null),
    session: await chrome.storage.session.get(null),
  }));
  assert.equal(storage.local.conversations.legacy, undefined, 'An empty legacy database must not recreate a chat');
  assert.equal(storage.local.mode, undefined, 'Clear all must drop stored settings');
  assert.equal(storage.local.modelConnection, undefined, 'Clear all must drop the model connection');
  assert.equal(storage.local.apiKey, undefined, 'Clear all must drop remembered keys');
  assert.deepEqual(Object.keys(storage.local.conversations || {}).filter(id => ['keep', 'drop'].includes(id)), [], 'Clear all must drop every saved chat');
  assert.deepEqual(Object.values(storage.session.tabConversations || {}).filter(id => ['keep', 'drop'].includes(id)), [], 'Clear all must drop the old tab map entries');
  // The reloaded panel legitimately starts one new empty chat, so only the
  // former chats' databases are checked here.
  const databases = await page.evaluate(() => indexedDB.databases().then(list => list.map(entry => entry.name)))
    .then(names => names.filter(name => /-(?:keep|drop)(?:-sources)?$/.test(name)));
  const total = await page.evaluate(async names => {
    let records = 0;
    for (const name of names) {
      records += await new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const stores = [...db.objectStoreNames];
          if (!stores.length) { db.close(); resolve(0); return; }
          const tx = db.transaction(stores, 'readonly');
          let pending = stores.length, sum = 0;
          for (const store of stores) {
            const count = tx.objectStore(store).count();
            count.onsuccess = () => { sum += count.result; if (--pending === 0) { db.close(); resolve(sum); } };
            count.onerror = () => reject(count.error);
          }
        };
      });
    }
    return records;
  }, databases);
  assert.equal(total, 0, 'Clear all must leave no stored records');
  console.log('chat data controls OK');
} finally {
  await context?.close();
  await rm(scratch, { recursive: true, force: true });
}
