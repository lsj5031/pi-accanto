// Chat history controls: per-chat deletion and full local erasure.
// These functions only touch stored data; they never contact a model or provider.
import { IndexedDbStorage } from '@earendil-works/pi-durable/storage/indexeddb';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { deleteArchive, importArchives, listArchives, getArchive } from './archives.js';
import { BACKUP_LIMITS, snapshotMessages, validateBackup } from './portable.js';
import { inspectPortableSource } from './backup-ui.js';

const TRANSCRIPTS = ['pi-tab-live-v1', 'pi-tab-prototype-v1'];
const ARCHIVES = 'accanto-portable-archives';
// Settings worth moving between installations. Credentials are deliberately
// excluded: a downloaded file must never carry a model or search key.
export const DATA_VERSION = 1;
const SETTINGS_KEYS = ['mode', 'modelConnection', 'searchProvider', 'companionHiddenSites'];

const existingDatabases = async () => new Set((await indexedDB.databases()).map(database => database.name).filter(Boolean));

// A conversation's transcript and attachments live in sibling databases.
function chatDatabases(id) {
  const bases = TRANSCRIPTS.map(prefix => (id === 'legacy' ? prefix : `${prefix}-${id}`));
  return [...bases, ...bases.map(base => `${base}-sources`)];
}

// Clear stores instead of deleting the database: the active panel holds an open
// connection, and a blocked deleteDatabase() would never settle.
async function clearDatabase(name) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => reject(new Error('Chat storage is busy. Close other Accanto panels and try again.'));
  });
  try {
    const stores = [...db.objectStoreNames];
    if (!stores.length) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      for (const store of stores) tx.objectStore(store).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not clear chat storage.'));
    });
  } finally { db.close(); }
}

async function clearChatStorage(id) {
  const present = await existingDatabases();
  for (const name of chatDatabases(id)) if (present.has(name)) await clearDatabase(name);
}

/** Remove one conversation: its catalog entry, transcript, sources and archived copy. */
export async function deleteChat(id) {
  if (typeof id !== 'string' || !id) throw new Error('Unknown conversation.');
  if (id.startsWith('archive-')) {
    await deleteArchive(id);
    return;
  }
  await clearChatStorage(id);
  await chrome.storage.session.remove(`composerDraft:${id}`);
  const result = await chrome.runtime.sendMessage({ type: 'conversation-remove', id });
  if (result?.error) throw new Error(result.error);
}

/** Erase every extension-local conversation, archive, draft and setting. */
export async function clearAllData() {
  for (const name of await existingDatabases()) await clearDatabase(name);
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
}

/** Build the versioned export: every chat plus the settings that are safe to move. */
export async function exportData(formats) {
  const { conversations = {} } = await chrome.storage.local.get('conversations');
  const databases = await existingDatabases();
  const chats = [];
  for (const meta of Object.values(conversations)) {
    const messages = snapshotMessages(await readChatMessages(meta.id, databases));
    chats.push({ id: meta.id, title: meta.title?.trim().slice(0, 200) || 'Conversation', updatedAt: meta.updatedAt || 0, messages });
  }
  for (const header of await listArchives()) {
    const record = await getArchive(header.id);
    if (record) chats.push({ id: record.id, title: record.title, archived: true, messages: record.messages, sources: record.sources });
  }
  const stored = await chrome.storage.local.get(SETTINGS_KEYS);
  const settings = validateSettings(stored, formats);
  const exportedAt = new Date().toISOString();
  const file = new Blob([JSON.stringify({ version: DATA_VERSION, exportedAt, chats, settings })], { type: 'application/json' });
  if (file.size > BACKUP_LIMITS.bytes) throw new Error('The export exceeds the 80 MiB import limit.');
  await validateChats(chats);
  return { file, exportedAt, count: chats.length };
}

function fail(message) { throw new Error(`${message} Nothing was changed.`); }

function validateSettings(settings = {}, { modelApis, searchOrigins }) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) fail('Invalid settings block.');
  const { mode, searchProvider, modelConnection, companionHiddenSites } = settings;
  const clean = {};
  if (mode !== undefined) {
    if (!['live', 'scripted'].includes(mode)) fail('Invalid model mode.');
    clean.mode = mode;
  }
  if (searchProvider !== undefined) {
    if (typeof searchProvider !== 'string' || !Object.hasOwn(searchOrigins, searchProvider)) fail('Unknown search provider.');
    clean.searchProvider = searchProvider;
  }
  if (modelConnection !== undefined) {
    if (!modelConnection || typeof modelConnection !== 'object') fail('Invalid model connection.');
    const { endpoint, modelId, api = 'openai-completions', imageInput = false } = modelConnection;
    const url = typeof endpoint === 'string' && URL.parse(endpoint);
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) fail('Invalid model endpoint.');
    if (typeof modelId !== 'string' || !modelId.trim() || typeof api !== 'string' || !Object.hasOwn(modelApis, api) || typeof imageInput !== 'boolean') fail('Invalid model configuration.');
    clean.modelConnection = { endpoint, modelId, api, imageInput };
  }
  if (companionHiddenSites !== undefined) {
    if (!Array.isArray(companionHiddenSites) || !companionHiddenSites.every(site => {
      const url = typeof site === 'string' && URL.parse(site);
      return url && ['http:', 'https:'].includes(url.protocol) && site === url.origin;
    })) fail('Invalid hidden companion sites.');
    clean.companionHiddenSites = companionHiddenSites;
  }
  return clean;
}

async function validateChats(chats) {
  const conversations = chats.map(chat => {
    if (!chat || typeof chat.title !== 'string' || !chat.title.trim() || chat.title.length > 200) fail('A chat in that export has no usable title.');
    if (!Array.isArray(chat.messages)) fail('A chat in that export has no message list.');
    if (chat.sources !== undefined && !Array.isArray(chat.sources)) fail('A chat in that export has an invalid source list.');
    return { title: chat.title, messages: chat.messages, sources: chat.sources || [] };
  });
  // The portable validator owns message blocks, image decoding and size limits.
  return validateBackup({ format: 'pi-accanto-archive', version: 1, conversations }, inspectPortableSource, 10000).catch(() => fail('Chat data exceeds the import limits or contains unsupported content.'));
}

/** Parse and validate an import file. Throws before anything is written. */
export async function readDataFile(text, formats) {
  let value;
  try { value = JSON.parse(text); } catch { fail('That file is not valid JSON.'); }
  if (value?.version !== DATA_VERSION || !Array.isArray(value.chats)) fail(`That file is not a version ${DATA_VERSION} Pi Accanto chat export.`);
  const settings = validateSettings(value.settings, formats);
  const backup = await validateChats(value.chats);
  return { backup, settings, chats: backup.conversations };
}

/** Import a validated file. Chats arrive as read-only archives, so nothing is overwritten silently. */
export async function importData({ backup, settings }, { replace = false } = {}) {
  if (!replace) return importArchives(backup);
  const previous = await chrome.storage.local.get(SETTINGS_KEYS);
  const newKeys = Object.keys(settings);
  // Reserve space for replacement settings before erasing anything. The archive
  // transaction rolls back its clears as well as its inserts on a write failure.
  if (newKeys.length) await chrome.storage.local.set(settings);
  try {
    await importArchives(backup, { replace: true });
  } catch (error) {
    await chrome.storage.local.remove(newKeys.filter(key => !Object.hasOwn(previous, key)));
    await chrome.storage.local.set(previous);
    throw error;
  }
  for (const name of await existingDatabases()) if (name !== ARCHIVES) await clearDatabase(name);
  const keys = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(keys).filter(key => !Object.hasOwn(settings, key)));
  await chrome.storage.session.clear();
}

/** Read a conversation's stored messages without an open panel harness. */
async function readChatMessages(id, present) {
  const entries = [];
  for (const base of TRANSCRIPTS.map(prefix => (id === 'legacy' ? prefix : `${prefix}-${id}`))) {
    if (!present.has(base)) continue;
    const storage = await IndexedDbStorage.open(base);
    try {
      const conversations = await storage.scanConversations({}, 1, undefined, BACKGROUND_CONTEXT);
      const conversationId = conversations.items[0]?.id;
      if (!conversationId) continue;
      let cursor;
      do {
        const page = await storage.scanEntries({ conversationId, order: 'ascending' }, 256, cursor, BACKGROUND_CONTEXT);
        entries.push(...page.items);
        cursor = page.next;
      } while (cursor);
    } finally { await storage.close(BACKGROUND_CONTEXT); }
  }
  return entries;
}
