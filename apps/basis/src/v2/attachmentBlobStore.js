import { storageName } from './storageRegister.js';   // every storage name from the one register
import { sealedKeyValue, onShellContentSeal } from './localStoreSeal.js';
/**
 * The attachment blob store — where a received file's BYTES live, which is never a snapshot.
 *
 * The three device stores (a circle's items, the device log, a contact's DM thread) are each persisted
 * as ONE serialised value per device. On Android that value is a single SQLite row behind a ~2 MB cursor
 * window, inside a database that defaults to 6 MB, and a read that exceeds the window does not throw to
 * the caller: the loader catches it and returns an EMPTY map, which the next debounced save then writes
 * back over the row. So a photo persisted inline does not merely fail to load — it takes the whole store
 * with it, silently and permanently. (Found 2026-09-03; the receive door shipped 09-02 was doing exactly
 * this, admitting 8 MB.)
 *
 * Hence the rule this module exists to keep: **a snapshot holds pointers, never bytes.** Each file's
 * payload is stored under its own key, in a medium that can hold it — IndexedDB on web (no per-value
 * ceiling worth naming), the filesystem on mobile (`attachmentBlobStoreRN.js`; per-key AsyncStorage
 * would NOT do, because one 4 MB value is still one oversized row).
 *
 * The surface is deliberately two methods, matching what `createAddressedDeliver` asks of it:
 *   put(id, dataB64) → store the payload under the file's id
 *   get(id)          → the payload, or null when it was never written / has been cleared
 *
 * Both are best-effort at the call site: a thread that shows a file card whose bytes are missing is
 * honest and recoverable; a thread that lost its messages is neither.
 */

const DB_NAME  = storageName('attachmentBlobs');
const STORE    = 'blobs';

/** Open (and create) the object store. Rejects when IndexedDB is unavailable — the caller degrades. */
function openDb(indexedDB) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error ?? new Error('indexedDB.open failed'));
  });
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror   = () => reject(req.error ?? new Error('indexedDB request failed'));
  });
}

/**
 * The web attachment blob store, over IndexedDB.
 *
 * @param {object} [a]
 * @param {IDBFactory} [a.indexedDB]  injected for tests; defaults to the global
 * @returns {{put: Function, get: Function}} — null-safe: with no IndexedDB, `put` is a no-op and `get`
 *   returns null, so the thread still works and simply has no bytes to show.
 */
export function createAttachmentBlobStore({ indexedDB = globalThis.indexedDB } = {}) {
  if (!indexedDB) return { put: async () => {}, get: async () => null, delete: async () => {} };
  let dbPromise = null;
  const db = () => (dbPromise ??= openDb(indexedDB));
  return {
    async put(id, dataB64) {
      if (!id || typeof dataB64 !== 'string' || !dataB64) return;
      try { await tx(await db(), 'readwrite', (os) => os.put(dataB64, String(id))); }
      catch { /* the turn persists regardless; the card renders from its description */ }
    },
    async get(id) {
      if (!id) return null;
      try { return await tx(await db(), 'readonly', (os) => os.get(String(id))); }
      catch { return null; }
    },
    // this device's copy only (a post deleted here): a failure leaves the sealed bytes, never a broken store
    async delete(id) {
      if (!id) return;
      try { await tx(await db(), 'readwrite', (os) => os.delete(String(id))); } catch { /* the copy stays, sealed */ }
    },
  };
}

/**
 * A blob store (this one on the web, `createAttachmentBlobStoreRN` on the phone) whose bytes are SEALED at rest with
 * the device's content key. Both shells build their store through this: a received file is a person's content as
 * much as the thread that points to it, which is sealed. The file's base64 is sealed as one value under its id, by
 * the same strict rule as every sealed key-value store: a put before the key WAITS for it (nothing is written plain),
 * and a stored file that will not open with this key reads as missing, never as its sealed text, and is not written
 * over.
 * @param {{put: Function, get: Function}} blobs
 * @returns {{put: Function, get: Function}} the same two methods; a failure costs the bytes, never the message
 */
export function sealedBlobStore(blobs) {
  const kv = sealedKeyValue({
    getItem: (id) => blobs.get(id),
    setItem: (id, v) => blobs.put(id, v),
    removeItem: async (id) => { if (typeof blobs.delete === 'function') await blobs.delete(id); },
  }, { name: storageName('attachmentBlobs'), strict: true, waitForKey: true, kind: 'messages' });
  const keyArrives = () => new Promise((resolve) => { onShellContentSeal(resolve); });
  return {
    async put(id, dataB64) {
      if (!id || typeof dataB64 !== 'string' || !dataB64) return;
      try { await keyArrives(); await kv.setItem(String(id), dataB64); }
      catch { /* the turn persists regardless; the card renders from its description */ }
    },
    async get(id) {
      if (!id) return null;
      try { return (await kv.getItem(String(id))) ?? null; } catch { return null; }
    },
    // this device's copy only, where the store under it can forget one
    async delete(id) {
      if (!id) return;
      try { await kv.removeItem(String(id)); } catch { /* the copy stays, sealed */ }
    },
  };
}

// a key a member named: a plain name only, so it cannot reach outside the folder
const PLAIN_KEY = /^[A-Za-z0-9_-]{1,240}$/;   // under a filename's 255 bytes, with the ".tmp" neighbour

/**
 * THE BOX'S FILE STORE: the node twin of the web's IndexedDB store and the phone's filesystem store, one file per key
 * under `dir` (the box's data folder). A write goes to a neighbour and is renamed over the target, so a process killed
 * mid-write leaves the old file or none. A key that is not a plain name is neither written nor read. The node modules
 * load on first use, so the web bundle never asks for them. Wrap it in `sealedBlobStore`, as the shells do.
 *
 * A TOTAL ON ITS DISK (`maxTotalBytes`): every member of a circle can send the box files it keeps, so without one a
 * single member could fill the box's disk. After each put, while the folder holds more than the total, the oldest kept
 * file (by when it was written) is deleted first; the file just kept is never the one deleted, so one file over the
 * total alone still stays. A deleted file is still on the device of the member who posted it, who answers a tap.
 * @param {{dir: string, maxTotalBytes?: number|null}} o  no total (null): nothing is counted
 * @returns {{put: Function, get: Function, delete: Function}}
 */
export function createFileBlobStore({ dir, maxTotalBytes = null }) {
  if (typeof dir !== 'string' || !dir) throw new Error('createFileBlobStore: dir required');
  const fs = () => import('node:fs/promises');
  const at = (id) => `${dir}/${id}`;
  const keepWithinTotal = async (justKept) => {
    if (!Number.isFinite(maxTotalBytes) || maxTotalBytes <= 0) return;
    const { readdir, stat, rm } = await fs();
    const files = [];
    for (const name of await readdir(dir)) {
      if (!PLAIN_KEY.test(name)) continue;   // a write's ".tmp" neighbour is not a kept file
      try { const st = await stat(at(name)); if (st.isFile()) files.push({ name, size: st.size, at: st.mtimeMs }); } catch { /* gone meanwhile */ }
    }
    let total = files.reduce((n, f) => n + f.size, 0);
    files.sort((a, b) => a.at - b.at || (a.name < b.name ? -1 : 1));
    for (const f of files) {
      if (total <= maxTotalBytes) break;
      if (f.name === justKept) continue;
      await rm(at(f.name), { force: true });
      total -= f.size;
    }
  };
  return {
    async put(id, value) {
      if (!PLAIN_KEY.test(String(id ?? '')) || typeof value !== 'string') return;
      const { writeFile, rename, mkdir } = await fs();
      await mkdir(dir, { recursive: true, mode: 0o700 }).catch(() => { /* it usually exists */ });
      const tmp = `${at(id)}.tmp`;
      await writeFile(tmp, value, { mode: 0o600 });
      await rename(tmp, at(id));
      await keepWithinTotal(id);
    },
    async get(id) {
      if (!PLAIN_KEY.test(String(id ?? ''))) return null;
      const { readFile } = await fs();
      try { return await readFile(at(id), 'utf8'); } catch (err) { if (err?.code === 'ENOENT') return null; throw err; }
    },
    async delete(id) {
      if (!PLAIN_KEY.test(String(id ?? ''))) return;
      const { rm } = await fs();
      await rm(at(id), { force: true });
    },
  };
}
