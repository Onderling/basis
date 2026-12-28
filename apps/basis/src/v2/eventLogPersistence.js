/**
 * eventLogPersistence — the DEVICE LOG survives a reload (the durability slice of the content re-root).
 *
 * Under the one-log convergence the EventLog is the source of truth — yet both shells constructed it
 * in-memory only, so every reload wiped it and the legacy chat store quietly stayed the real record (the
 * inverse of the decided hierarchy). This module closes that: load the persisted snapshot at boot →
 * `eventLog.hydrate(...)` → late-bind a DEBOUNCED save via `eventLog.setPersist(...)`. Order matters:
 * hydrate BEFORE setPersist, so hydration never echoes into storage.
 *
 * The log's own `persist` contract is the whole event array as one value. Until 2026-09-24 that is also how it
 * was STORED, and that shape had a ceiling: on Android one AsyncStorage row is read back through a ~2 MB cursor
 * window, and a read past it returns EMPTY rather than throwing — the next save then writes that emptiness back.
 * Chat is `record` retention (it never drops), so the log walked toward that ceiling on its own. Bytes were
 * already kept out (`attachmentBlobStore`); a face's 4 KB thumb per change brought the day closer (L120).
 * `backendSnapshotIo` now stores the array in SEGMENTS (see its note): the contract the log sees is unchanged,
 * every row stays small, and an append rewrites only the newest segment. The file shape (`fileSnapshotIo`, the
 * box) stays one file — a file has no cursor window. Saving is BEST-EFFORT: a failing storage medium degrades
 * the app to the old in-memory behaviour (logged loudly once), it never breaks an append.
 */

import { trackPendingSave, trackRunningSave, onePerFile } from '@onderling/local-store';

/** Debounce a snapshot sink: bursts of appends coalesce into one trailing write. */
function debounced(save, ms) {
  let timer = null;
  let last = null;
  let warned = false;
  const flush = () => {
    timer = null;
    const events = last;
    last = null;
    return trackRunningSave(Promise.resolve(save(events)).catch((err) => {
      if (!warned) {
        warned = true;   // once — a broken medium would otherwise warn on every keystroke
        console.warn('[device-log] persist failed — the log is running in-memory this session:', err?.message ?? err);
      }
    }));
  };
  let untrack = null;
  const flushNow = () => { if (timer) { clearTimeout(timer); timer = null; } untrack = null; return flush(); };
  return (events) => {
    last = events;
    if (timer) clearTimeout(timer);
    // tracked while it waits: a shell flushes it at once when the page or the app goes away
    untrack?.();
    untrack = trackPendingSave(flushNow);
    timer = setTimeout(() => { untrack?.(); untrack = null; flush(); }, ms);
    if (typeof timer?.unref === 'function') timer.unref();
    // The log chains on the persist result — honour its promise contract (errors surface in flush).
    return Promise.resolve();
  };
}

/**
 * Load the snapshot, hydrate the log, and wire the debounced save.
 *
 * @param {object} a
 * @param {{ hydrate: Function, setPersist: Function }} a.eventLog
 * @param {{ load: () => Promise<object[]|null>, save: (events: object[]) => Promise<void> }} a.io
 * @param {number} [a.debounceMs]
 * @param {(r: {name: string, kind: string, reason: string}) => void} [a.onNotReadable]  a stored log this build cannot
 *   read: said here, and no save is attached (nothing is written over it)
 * @returns {Promise<{ hydrated: number, notReadable?: string }>}
 */
export async function wireEventLogPersistence({ eventLog, io, debounceMs = 400, onNotReadable = null } = {}) {
  if (!eventLog || typeof eventLog.hydrate !== 'function' || typeof eventLog.setPersist !== 'function') {
    throw new Error('wireEventLogPersistence: an eventLog with hydrate + setPersist is required');
  }
  if (!io || typeof io.load !== 'function' || typeof io.save !== 'function') {
    throw new Error('wireEventLogPersistence: an io with load + save is required');
  }
  let hydrated = 0;
  try {
    const events = await io.load();
    if (Array.isArray(events) && events.length) hydrated = eventLog.hydrate(events);
  } catch (err) {
    // A STORED LOG THIS BUILD CANNOT READ IS NEVER SAVED OVER. The boot goes on with an empty log in memory — never a
    // broken boot — but no save is attached: the first append would otherwise write new segments over the old ones, a
    // manifest naming only those, and sweep every row it did not name (the whole record). Said once, in the log and
    // through `onNotReadable` (the device's one notice); a later build that reads it, or the person's start-over,
    // replaces it.
    const reason = err?.reason ?? 'read-failed';
    console.warn(`[device-log] the stored log is not readable by this build (${reason}) — kept as it is, nothing saved over it:`, err?.message ?? err);
    try { onNotReadable?.({ name: 'device-log', kind: 'messages', reason }); } catch { /* a report never breaks the boot */ }
    return { hydrated: 0, notReadable: reason };
  }
  eventLog.setPersist(debounced(io.save, debounceMs));
  return { hydrated };
}

const REF = 'device-log/events.json';

/**
 * The most JSON one SEGMENT may hold. Android's AsyncStorage reads a row through a ~2 MB cursor window and
 * returns EMPTY past it (see the module note); sealing and base64 grow a value by ~⅓ before it lands. 256 KB of
 * plain JSON per row keeps every segment far under the window with that growth included, and small enough that
 * rewriting the newest one on every append is cheap.
 */
export const SEGMENT_MAX_CHARS = 256 * 1024;
const SEGMENT_MAX_EVENTS = 2000;

/** A cheap content hash, so an unchanged segment is recognised without a byte compare against storage. */
function hashOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0') + ':' + text.length;
}

/** Cut an OLDEST-first list into segments by size and count. Old segments stay byte-stable across saves. */
function segment(oldestFirst) {
  const segments = [];
  let cur = []; let curChars = 1;   // "[" … "]"
  for (const e of oldestFirst) {
    const t = JSON.stringify(e);
    if (cur.length && (curChars + t.length + 1 > SEGMENT_MAX_CHARS || cur.length >= SEGMENT_MAX_EVENTS)) {
      segments.push(cur); cur = []; curChars = 1;
    }
    cur.push(t); curChars += t.length + 1;
  }
  if (cur.length || segments.length === 0) segments.push(cur);
  return segments.map((parts) => '[' + parts.join(',') + ']');
}

/**
 * Snapshot io over a StorageBackend (`put(key, bytes)` / `get(key) → {bytes}|null` / `list(prefix)` /
 * `delete(key)`) — the web AND mobile shape (`pickWebBackend`: IndexedDB when available; the AsyncStorage
 * adapter on the phone; in-memory under SSR/tests).
 *
 * THE LOG IS STORED IN SEGMENTS (L120). The log's own contract is unchanged — `save(events)` gets the whole
 * newest-first array, `load()` returns it — but underneath the array is cut, OLDEST first, into segments of at most
 * `SEGMENT_MAX_CHARS`, each its own row under `<ref>/seg/NNNN`, with a MANIFEST at `<ref>` naming them in order
 * with a hash each. Why: one value for the whole log walked toward Android's cursor window, past which the read
 * returns empty and the next save writes that emptiness back — silent loss of the record. Cutting from the oldest
 * end means an append changes only the newest segment; a save compares hashes and rewrites only what moved.
 *
 * The write order is the safety: segments first, the manifest last, so a save that dies mid-way leaves the
 * previous manifest pointing at the previous segments (a new segment nobody names is harmless). A segment that
 * will not parse loses ITSELF — the loader warns and keeps the rest, in order — never the whole log.
 *
 * MIGRATION: a `<ref>` that holds an ARRAY is the old single-value snapshot; it loads as before and the next save
 * writes it as segments and replaces the array with the manifest. No flag, no second key.
 */
export function backendSnapshotIo(backend, ref = REF) {
  const dec = new TextDecoder();
  const segKey = (i) => `${ref}/seg/${String(i).padStart(4, '0')}`;
  // STORED AS TEXT, NOT AS BYTES (ledger L619): every backend keeps a string as it is (the sealing backend's string tag
  // round-trips it). Written as TextEncoder bytes, a segment was spelled out as base64 by the sealing backend and read
  // back through base64 and the phone's TextDecoder, a JavaScript polyfill: ~1.9 s of a cold start for a 2 MB log on
  // the seeded Samsung. A row written as bytes before this still reads (the decode below), and the next save writes it
  // again as text even when its content did not change, so the cost is paid once.
  const readAsBytes = new Set();
  const readText = async (key) => {
    const rec = await backend.get(key);
    if (!rec || rec.bytes == null) return null;
    if (typeof rec.bytes === 'string') return rec.bytes;
    readAsBytes.add(key);
    return dec.decode(rec.bytes);
  };
  let known = null;   // the manifest as last written/read by THIS io: [{key, hash}] — the diff's left-hand side
  return {
    async load() {
      const head = await readText(ref);
      if (head == null) {
        // ABSENT, OR THERE AND NOT OPENED? A sealing backend answers null for a manifest it could not open (another
        // key, another store's row) just as for none. Taken for "none", the first save wrote segment 0 over the old
        // log's oldest segment before the manifest write was refused: the record lost from the front. So a manifest
        // that reads null while its row is listed is a log this build cannot read, and the caller attaches no save.
        // That includes a sealed manifest read before this device has its content key (the sealing backend answers
        // null for it too): it reads as not-opened, that run saves nothing over it, and a later start with the key
        // reads it as before.
        if (typeof backend.list === 'function') {
          let listed = [];
          try { listed = await backend.list(ref); } catch { /* a listing that fails proves nothing either way */ }
          if (Array.isArray(listed) && listed.includes(ref)) {
            throw Object.assign(new Error('device-log: the stored manifest is there but could not be opened'), { reason: 'not-opened' });
          }
        }
        return null;
      }
      let parsed;
      try { parsed = JSON.parse(head); }
      catch (err) { throw Object.assign(new Error(`device-log: manifest does not parse (${err?.message ?? err})`), { reason: 'unparseable' }); }
      if (Array.isArray(parsed)) { known = null; return parsed; }               // the legacy single value
      if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.segments)) {
        const reason = parsed && typeof parsed === 'object' && typeof parsed.v === 'number' && parsed.v !== 1 ? 'version' : 'shape';
        throw Object.assign(new Error('device-log: manifest not understood'), { reason });
      }
      const out = [];   // oldest first while reading
      for (const seg of parsed.segments) {
        const t = await readText(seg.key);
        if (t == null) { console.warn(`[device-log] segment missing, skipped: ${seg.key}`); continue; }
        try { out.push(...JSON.parse(t)); }
        catch (err) { console.warn(`[device-log] segment unreadable, skipped: ${seg.key} — ${err?.message ?? err}`); }
      }
      known = parsed.segments.map((s) => ({ key: s.key, hash: readAsBytes.has(s.key) ? null : s.hash }));   // a bytes row: rewritten as text
      out.reverse();   // the log's snapshot is newest-first
      return out;
    },
    async save(events) {
      const texts = segment([...events].reverse());
      const next = texts.map((t, i) => ({ key: segKey(i), hash: hashOf(t), count: JSON.parse(t).length }));
      // segments first: only the ones whose content moved
      for (let i = 0; i < texts.length; i += 1) {
        const prev = known?.[i];
        if (prev && prev.key === next[i].key && prev.hash === next[i].hash) continue;
        await backend.put(next[i].key, texts[i]);   // as TEXT: see the note above `readText`
      }
      // the manifest last — the switch
      await backend.put(ref, JSON.stringify({ v: 1, segments: next, total: events.length }));
      // then the rows no manifest names any more (a shrunk log after retention pruned it)
      const stale = (known ?? []).slice(texts.length);
      for (const s of stale) { try { await backend.delete?.(s.key); } catch { /* best-effort */ } }
      if (!known && typeof backend.list === 'function') {   // first segmented save on a store: sweep any leftovers
        try {
          const named = new Set(next.map((n) => n.key));
          for (const k of await backend.list(`${ref}/seg/`)) if (!named.has(k)) await backend.delete?.(k);
        } catch { /* best-effort */ }
      }
      known = next.map((n) => ({ key: n.key, hash: n.hash }));
    },
  };
}

/** Snapshot io over a plain FILE — the node shape, for a device that runs on a machine rather than in
 *  an app. Written whole and replaced, like the other two: the log is one snapshot, not an append file,
 *  so a half-written save is a corrupt snapshot the loader must survive. It does: a load that throws
 *  degrades to an empty log rather than a broken boot. The write goes to a temporary neighbour first and
 *  is renamed over the target, which on every filesystem this runs on is atomic — so a process killed
 *  mid-save leaves the previous snapshot intact instead of a truncated one. */
/** A `{getItem, setItem, removeItem}` store over one JSON file — the node shape of the shells' plain
 *  storage (localStorage, AsyncStorage), for what a device on a machine stashes between two starts:
 *  the add-a-device offer that waits out the enrol ceremony. Same write discipline as the snapshot io. */
export function fileKeyValueStorage(filePath) {
  const read = async () => {
    const { readFile } = await import('node:fs/promises');
    try { const v = JSON.parse(await readFile(filePath, 'utf8')); return (v && typeof v === 'object') ? v : {}; }
    catch (err) { if (err?.code === 'ENOENT') return {}; throw err; }
  };
  const write = async (map) => {
    const { writeFile, rename, mkdir } = await import('node:fs/promises');
    const dir = filePath.slice(0, filePath.lastIndexOf('/'));
    if (dir) await mkdir(dir, { recursive: true }).catch(() => { /* it usually exists */ });
    const tmp = `${filePath}.tmp`;
    await writeFile(tmp, JSON.stringify(map), { mode: 0o600 });
    await rename(tmp, filePath);
  };
  return {
    getItem: (key) => onePerFile(filePath, async () => (await read())[key] ?? null),
    setItem: (key, value) => onePerFile(filePath, async () => { const m = await read(); m[key] = String(value); await write(m); }),
    removeItem: (key) => onePerFile(filePath, async () => { const m = await read(); delete m[key]; await write(m); }),
    // listed like AsyncStorage, so a store that reseals its own keys at the start can find them
    getAllKeys: () => onePerFile(filePath, async () => Object.keys(await read())),
  };
}

export function fileSnapshotIo(filePath) {
  return {
    async load() {
      const { readFile } = await import('node:fs/promises');
      let text;
      try { text = await readFile(filePath, 'utf8'); }
      catch (err) { if (err?.code === 'ENOENT') return null; throw err; }
      try { return JSON.parse(text); }
      catch (err) { throw Object.assign(new Error(`device-log: file does not parse (${err?.message ?? err})`), { reason: 'unparseable' }); }
    },
    save(events) {
      return onePerFile(filePath, async () => {
        const { writeFile, rename, mkdir } = await import('node:fs/promises');
        const dir = filePath.slice(0, filePath.lastIndexOf('/'));
        if (dir) await mkdir(dir, { recursive: true }).catch(() => { /* it usually exists */ });
        const tmp = `${filePath}.tmp`;
        await writeFile(tmp, JSON.stringify(events), { mode: 0o600 });
        await rename(tmp, filePath);
      });
    },
  };
}

