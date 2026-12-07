// Chat history controls: per-chat deletion and full local erasure.
// These functions only touch stored data; they never contact a model or provider.
import { IndexedDbStorage } from '@earendil-works/pi-durable/storage/indexeddb';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

const TRANSCRIPTS = ['pi-tab-live-v1', 'pi-tab-prototype-v1'];
const ARCHIVES = 'accanto-portable-archives';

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

async function archiveOperation(mode, run) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(ARCHIVES, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('chats', { keyPath: 'id' });
      request.result.createObjectStore('headers', { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['chats', 'headers'], mode);
      let result;
      try { result = run(tx); } catch (error) { try { tx.abort(); } catch { /* Already aborted. */ } reject(error); return; }
      tx.oncomplete = () => resolve(result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not update archived chats.'));
    });
  } finally { db.close(); }
}

/** Remove one conversation: its catalog entry, transcript, sources and archived copy. */
export async function deleteChat(id) {
  if (typeof id !== 'string' || !id) throw new Error('Unknown conversation.');
  if (id.startsWith('archive-')) {
    await archiveOperation('readwrite', tx => { tx.objectStore('chats').delete(id); tx.objectStore('headers').delete(id); });
    return;
  }
  await clearChatStorage(id);
  const result = await chrome.runtime.sendMessage({ type: 'conversation-remove', id });
  if (result?.error) throw new Error(result.error);
}

/** Erase every extension-local conversation, archive, draft and setting. */
export async function clearAllData() {
  for (const name of await existingDatabases()) await clearDatabase(name);
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
}

/** Read a conversation's stored messages without an open panel harness. */
export async function readChatMessages(id) {
  const present = await existingDatabases();
  for (const base of TRANSCRIPTS.map(prefix => (id === 'legacy' ? prefix : `${prefix}-${id}`))) {
    if (!present.has(base)) continue;
    const storage = await IndexedDbStorage.open(base);
    try {
      const conversations = await storage.scanConversations({}, 1, undefined, BACKGROUND_CONTEXT);
      const conversationId = conversations.items[0]?.id;
      if (!conversationId) continue;
      const entries = [];
      let cursor;
      do {
        const page = await storage.scanEntries({ conversationId, order: 'ascending' }, 256, cursor, BACKGROUND_CONTEXT);
        entries.push(...page.items);
        cursor = page.next;
      } while (cursor);
      return entries;
    } finally { await storage.close(BACKGROUND_CONTEXT); }
  }
  return [];
}
