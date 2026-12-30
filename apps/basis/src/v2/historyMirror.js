/**
 * historyMirror — the personal history store's SINK: a sealed, incremental follower of the
 * device log plus a small snapshot head.
 *
 * The device log is the record; every store is a projection over it. This module adds NO second
 * authority — it is a follower that copies the log outward, batch by batch, into a sealed
 * DataSource (the pod first; any read/write/delete/list backend fits). Restore later hydrates
 * these batches back THROUGH the same verify-on-ingest gates a peer's statements pass, so a
 * tampered mirror can corrupt nothing — it can only fail to verify.
 *
 * Sealing is the SOURCE'S job, by construction: the caller hands a sealed DataSource (the same
 * seal-to-self mechanism the settings pod-sync uses — sealed to the agent's own network-derived
 * key, identical across the user's enrolled devices and re-derived by the phrase ceremony), so
 * nothing this module writes ever reaches the backend as plaintext.
 *
 * Layout under `prefix` (default `basis/history/`) — one LANE per enrolled device:
 *   log/<laneId>/batch-<n>.json  {n, firstSeq, lastSeq, entries:[…]} — append-only, never rewritten
 *   log/<laneId>/cursor.json     {batch, lastSeq, mark}               — replace-on-write, the resume point
 *   head.json                    {v, writtenAt, …snapshot()}          — replace-on-write, the non-log state
 *
 * Resumable: `start()` reads the lane's cursor and backfills every LIVE log entry with seq >
 * lastSeq (entries the log already pruned are honestly gone — the mirror is complete from the day
 * it is turned on). A failed flush keeps its buffer and retries on the next one; `status()` says so.
 *
 * The READ half (`hydrateHistory`) is the instant-restore ladder: merge every lane by entry id,
 * hydrate the RECENT window first (last N days OR the newest M entries per circle, whichever is
 * larger — conversations open live), then the long tail in the background (folds are
 * deterministic, so arrival order cannot change any outcome). Two gates: opening a sealed batch
 * (authenticated encryption under the owner's key, so a tampered or foreign mirror fails to OPEN),
 * and then each signed statement in it is checked as an arrival (`restoreCheckFor`, the rails' own
 * `checkEntry`) — the seal says a batch is the owner's, not that every statement in it is what its
 * author signed.
 */

import { isMirroredKind } from '@onderling/item-store';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { isHeldLine } from './deliveryState.js';
import { statementSupersedes } from './statementSupersedes.js';
import { DATA_MARK } from './dataMark.generated.js';

/** Mirror switch — ON by default; it runs only with a pod session, and a person can turn it off. */
export const HISTORY_MIRROR_PARAM_KEY = 'history.mirror';

/**
 * The pod backend for the mirror — the settings pod-sync's sibling: a sealed DataSource over the
 * user's own pod, sealed with the caller-supplied seal-to-self strategy. The shell supplies the
 * pod (fetch/podRoot); realAgent supplies the strategy; tests inject a memory `podSource`.
 * Not signed in / no strategy → null (the mirror simply doesn't run — honest degrade).
 */
export async function createHistoryPodMedium({ fetch, podRoot, strategy, podSource } = {}) {
  if ((typeof fetch !== 'function' && !podSource) || (!podRoot && !podSource)) return null;
  if (!strategy || typeof strategy.seal !== 'function' || typeof strategy.open !== 'function') return null;
  return createSealedPodDataSource({ podSource, fetch, podUrl: podRoot ?? 'mem://', strategy });
}

export function createHistoryMirror({
  eventLog,
  source,
  snapshot = null,
  prefix = 'basis/history/',
  laneId = 'root',
  skip = null,
  filter = null,
  // what the person's own record keeps: each kind declares it (`mirrored`, entryKinds; docs/decisions.md 2026-11-13).
  // The conversation with the assistant and what was heard nearby stay out; a test may stand in for an older mirror.
  keeps = (e) => isMirroredKind(e?.type),
  // the data version this mirror is written under (`DATA_MARK`: the declared data breaks, on every host); written into
  // the head AND every batch, so a restore on another data version refuses the mirror whole and, once a newer release
  // writes on into the same place, still skips the older batches (`hydrateHistory`'s `mark`). null: no mark (a test)
  mark = null,
  onFlush = null,
  batchMax = 50,
  flushMs = 2000,
  now = Date.now,
  logger = console,
} = {}) {
  if (!eventLog || typeof eventLog.subscribe !== 'function') throw new Error('createHistoryMirror: an event log with subscribe() is required');
  if (!source || typeof source.read !== 'function' || typeof source.write !== 'function') throw new Error('createHistoryMirror: a DataSource-shaped source is required');

  // Every ENROLLED DEVICE mirrors its own log into its own LANE (`log/<laneId>/…`): lanes never
  // clobber each other's batch numbering, and each device's cursor is meaningful only against its
  // own local seqs (seq is per-instance and never travels). Restore merges all lanes by entry id.
  // `skip` (a Set of entry ids) excludes what restore just hydrated — those entries came FROM the
  // mirror, so backfilling them into this device's lane would only duplicate storage.
  // `filter` (a predicate over entries) makes this a PARTIAL lane — the remote surface's
  // per-view "edition": only entries the grant's sections cover are ever written, so combined
  // with a recipient-widened seal the lane discloses exactly the granted slice and nothing else.
  const lane      = `${prefix}log/${laneId}/`;
  const cursorUri = `${lane}cursor.json`;
  const headUri   = `${prefix}head.json`;
  const batchUri  = (n) => `${lane}batch-${n}.json`;

  let buffer = [];          // entries awaiting flush, ascending seq
  let cursor = { batch: 0, lastSeq: 0 };
  let unsubscribe = null;
  let timer = null;
  let flushing = null;      // in-flight flush promise (serialises flushes)
  let lastFlushAt = null;
  let lastError = null;
  let mirrored = 0;

  async function readCursor() {
    try {
      const raw = await source.read(cursorUri);
      const c = raw ? JSON.parse(raw) : null;
      // a cursor of another data version (or none named) keeps its batch number, never its seq: the log it counted is
      // of the older release, so everything this one's log holds is written again, under this mark
      if (c && Number.isFinite(c.batch) && Number.isFinite(c.lastSeq)) cursor = { batch: c.batch, lastSeq: (mark == null || c.mark === mark) ? c.lastSeq : 0 };
    } catch (err) {
      // An unreadable cursor is treated as absent — batches dedupe by seq on restore, so the worst
      // case is a re-mirrored overlap, never a gap.
      logger.warn?.('[history-mirror] cursor unreadable — starting from the live log', err?.message ?? err);
    }
  }

  async function doFlush() {
    if (buffer.length === 0) return;
    const entries = buffer;
    buffer = [];
    const n = cursor.batch + 1;
    const batch = { n, firstSeq: entries[0].seq, lastSeq: entries[entries.length - 1].seq, ...(mark != null ? { mark } : {}), entries };
    try {
      await source.write(batchUri(n), JSON.stringify(batch));
      cursor = { batch: n, lastSeq: batch.lastSeq };
      await source.write(cursorUri, JSON.stringify({ ...cursor, ...(mark != null ? { mark } : {}) }));
      mirrored += entries.length;
      lastFlushAt = now();
      lastError = null;
      // Observer only, AFTER the batch durably landed — the remote surface's re-pull nudge hangs
      // here (a reader can now fetch something new). Never allowed to fail the flush.
      try { onFlush?.({ laneId, batch: n, entries: entries.length }); } catch { /* observer */ }
      await writeHead();   // the head is small; refreshing it per flush keeps restore's step 1 current
    } catch (err) {
      // Put the entries back IN FRONT of anything appended meanwhile — order stays ascending, and
      // the next flush retries the same batch number (the cursor never advanced).
      buffer = entries.concat(buffer);
      lastError = err?.message ?? String(err);
      logger.warn?.('[history-mirror] flush failed — will retry', lastError);
    }
  }

  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    // Serialise: a flush that starts while one is in flight queues behind it.
    flushing = (flushing ?? Promise.resolve()).then(doFlush, doFlush);
    return flushing;
  }

  function onAppend(entry) {
    if (!entry || !Number.isFinite(entry.seq) || entry.seq <= cursor.lastSeq) return;
    if (!keeps(entry) || isHeldLine(entry)) return;   // a line kept back goes once it is signed (a new seq)
    if (filter && !filter(entry)) return;
    buffer.push(entry);
    if (buffer.length >= batchMax) flush();
    else if (!timer) timer = setTimeout(flush, flushMs);
  }

  async function writeHead() {
    if (typeof snapshot !== 'function') return;
    try {
      const head = { v: 1, writtenAt: now(), ...(await snapshot()), ...(mark != null ? { mark } : {}) };
      await source.write(headUri, JSON.stringify(head));
    } catch (err) {
      lastError = err?.message ?? String(err);
      logger.warn?.('[history-mirror] head write failed', lastError);
    }
  }

  return {
    /** Read the cursor, backfill the live log past it, and follow appends. */
    async start() {
      await readCursor();
      // The log's read surface is query() (most-recent-first); mirror ascending.
      const backlog = (typeof eventLog.query === 'function' ? eventLog.query() : [])
        .filter((e) => Number.isFinite(e?.seq) && e.seq > cursor.lastSeq && !(skip?.has?.(e.id))
          && keeps(e) && !isHeldLine(e) && (!filter || filter(e)))
        .sort((a, b) => a.seq - b.seq);
      buffer = backlog.concat(buffer);
      unsubscribe = eventLog.subscribe(onAppend);
      await writeHead();
      if (buffer.length) await flush();
      return this;
    },

    /** Stop following; one final flush so nothing buffered is lost. */
    async stop() {
      unsubscribe?.();
      unsubscribe = null;
      await flush();
    },

    flush,
    writeHead,

    /** For the my-data "mirror healthy" row (M3). */
    status: () => ({ mirrored, pending: buffer.length, lastFlushAt, lastError, cursor: { ...cursor } }),
  };
}

/** Restore params — the recency window's two halves (whichever is larger wins, per circle). */
export const HISTORY_RECENCY_DAYS_KEY = 'history.restore.recencyDays';
export const HISTORY_RECENCY_MAX_KEY  = 'history.restore.maxPerCircle';

/** Parse `log/<lane>/batch-<n>.json` keys out of a backend listing (any nesting the backend reports). */
const BATCH_KEY_RE = /log\/([^/]+)\/batch-(\d+)\.json$/;

async function listBatchKeys(source, prefix, lanes = null, logger = console) {
  const keys = new Set();
  const seen = new Set();
  let failed = false;
  async function walk(p) {
    if (seen.has(p)) return;
    seen.add(p);
    let listed = [];
    // `containers: true`: a pod lists one level, and the lanes are sub-containers of `log/`.
    try { listed = (await source.list(p, { containers: true })) ?? []; }
    catch (err) { failed = true; logger.warn?.(`[history-restore] could not list ${p}`, err?.message ?? err); return; }
    for (const k of listed) {
      if (typeof k !== 'string') continue;
      const m = BATCH_KEY_RE.exec(k);
      if (m) { if (!lanes || lanes(m[1])) keys.add(k); }
      // A pod backend may list containers one level at a time — walk anything that looks deeper.
      else if (k.endsWith('/') && k !== p) await walk(k);
    }
  }
  await walk(`${prefix}log/`);
  return { keys: [...keys], failed };
}

/**
 * What a HOST adds to its history mirror, from its options (the agent's `opts`): `historyMark`, the data version it
 * writes and reads under (`DATA_MARK`, the same on every host unless a test names another), and `historyHead` ({snapshot, restore}), what it keeps
 * beside the log in the mirror's head (a box: its thread rows' settings). `hydrateOpts` go to `hydrateHistory`,
 * `sinkOpts(base)` to `createHistoryMirror` with the agent's own head (`base`: the registry rows).
 * @param {{ historyMark?: string|null, historyHead?: { snapshot?: Function, restore?: Function }|null }} [opts]
 */
export function hostHistory(opts = {}) {
  const mark = opts?.historyMark ?? DATA_MARK;
  const head = opts?.historyHead ?? null;
  return {
    hydrateOpts: { mark, ...(typeof head?.restore === 'function' ? { restoreHead: head.restore } : {}) },
    sinkOpts: (base) => ({ mark, snapshot: async () => ({ ...((await head?.snapshot?.()) ?? {}), ...(await base()) }) }),
  };
}

/** The data version this code writes and reads its history under (one reading of the declared data breaks). */
export { DATA_MARK };

/** The restore hold's reading of an answer: a history of another data version gave nothing to read, as an empty pod. */
export const holdAnswerOf = (answer) => (answer === 'other-version' ? 'empty' : answer);

/**
 * The mirror's head as it reads back (`{v, writtenAt, …snapshot()}`), or null when there is none or it does not open.
 * @param {{read: Function}} source
 * @param {string} [prefix]
 */
export async function readHistoryHead(source, prefix = 'basis/history/') {
  try { const raw = await source.read(`${prefix}head.json`); return raw ? JSON.parse(raw) : null; }
  catch { return null; }
}

/**
 * Whether the pod holds a mirror at all: its head is written at every flush, so a head that reads back means a log
 * was written. A read that throws for any reason but "not there" is not an answer either way: null.
 */
async function headIsThere(source, prefix) {
  try { return (await source.read(`${prefix}head.json`)) != null; }
  catch (err) { return (err?.status === 404 || /not ?found|404/i.test(String(err?.message ?? ''))) ? false : null; }
}

/**
 * The instant-restore hydrate (the ladder's steps 2 + 3). Reads every lane's batches, merges the
 * entries by id, and hydrates the local device log in two phases:
 *   RECENT — per circle, everything inside the recency window (ts >= now − recencyDays) PLUS the
 *            newest maxPerCircle entries, whichever set is larger; awaited, so the caller knows
 *            when conversations are live.
 *   TAIL   — the rest, oldest last, in the background (`tailDone` resolves when it lands).
 *
 * `EventLog.hydrate` dedupes by id and restamps seq locally, so re-running is idempotent and a
 * half-restored device just continues. Returns the hydrated ids so the caller can hand them to
 * the sink's `skip` — what came FROM the mirror must not backfill into this device's lane.
 *
 * `admit` (from `restoreCheckFor`) is the arrival check: an entry it refuses never lands, and `refused` counts them.
 *
 * `answer` says what the pod answered: `read` (history came back), `empty` (no mirror on this pod), `failed` (the list
 * threw, or the head is there and the log listed nothing): a restored device signs as an address with history only
 * after `read` (tail landed) or `empty`.
 *
 * `other-version`: the mirror is of another data version than `mark`: its head names another mark, or none, or there is
 * no readable head beside its batches; or every batch carries another mark. Nothing of another mark lands; a batch of
 * another mark beside a head of this one (a newer release wrote on into the same place) is skipped, `otherBatches`.
 *
 * @returns {Promise<{answer:'read'|'empty'|'failed'|'other-version', recent:number, hydratedIds:Set<string>, tailDone:Promise<number>, refused:number}>}
 */
export async function hydrateHistory({
  source,
  eventLog,
  prefix = 'basis/history/',
  lanes = null,
  recencyDays = 30,
  maxPerCircle = 500,
  now = Date.now,
  logger = console,
  admit = null,
  // a mirror written before kinds declared it may hold what the record no longer keeps: never brought back
  keeps = (e) => isMirroredKind(e?.type),
  // the data version the reader runs (`createHistoryMirror`'s `mark`): a mirror whose head names another is refused
  // WHOLE, answer 'other-version', before anything lands (a half-hydrate across a data break is worse than none)
  mark = null,
  // what the host keeps beside the log, from the mirror's head (a box's thread rows): handed the head once the tail landed
  restoreHead = null,
} = {}) {
  if (!source || typeof source.list !== 'function') throw new Error('hydrateHistory: a DataSource-shaped source is required');
  const otherVersion = (otherMark) => {
    logger.warn?.(`[history-restore] this history was written under another data version (${otherMark ?? 'none'}, this one: ${mark}): nothing of it is read`);
    return { answer: 'other-version', recent: 0, hydratedIds: new Set(), tailDone: Promise.resolve(0), refused: 0, otherMark: otherMark ?? null };
  };
  // a head without a mark is another version too (a release before marks); a missing head is decided once the log is listed
  const markedHead = mark != null ? await readHistoryHead(source, prefix) : null;
  if (mark != null && markedHead && markedHead.mark !== mark) return otherVersion(markedHead.mark);
  if (!eventLog || typeof eventLog.hydrate !== 'function') throw new Error('hydrateHistory: an event log with hydrate() is required');

  // `lanes` (a predicate over lane ids) narrows which lanes hydrate: a paired view reads ONLY
  // its own lane (the others are sealed past it anyway — this just skips the noisy failed
  // opens); a restoring device may exclude view lanes (their entries are subsets, deduped by id
  // regardless, so this is efficiency, not a gate — the SEAL is the gate).
  const listing = await listBatchKeys(source, prefix, lanes, logger);
  const keys = listing.keys;
  // WHAT THE POD ANSWERED, before anything lands: a listing that failed, or one that shows no batch while the
  // mirror's head is there (a pod client that listed nothing without a throw), is no answer: nothing is hydrated,
  // and the caller holds what may not be signed without the history. No head and no batch is an empty pod.
  if (listing.failed || (keys.length === 0 && (await headIsThere(source, prefix)) !== false)) {
    if (!listing.failed) logger.warn?.('[history-restore] the mirror\'s head is there but its log listed nothing: not an answer');
    return { answer: 'failed', recent: 0, hydratedIds: new Set(), tailDone: Promise.resolve(0), refused: 0 };
  }
  // a log with no head that reads back cannot say its data version: not this one's
  if (mark != null && keys.length && !markedHead) return otherVersion(null);
  const byId = new Map();
  const otherCopies = [];   // an id the mirror holds more than once: which copy stands is decided once every batch is read
  const refusedIds = new Set();
  let otherBatches = 0;
  let firstOtherMark = null;
  let thisVersion = 0;
  for (const key of keys) {
    try {
      const batch = JSON.parse(await source.read(key));
      // a batch of another data version (an older release's, beside a head a newer one wrote) never lands
      if (mark != null && batch?.mark !== mark) { if (!otherBatches) firstOtherMark = batch?.mark ?? null; otherBatches += 1; continue; }
      thisVersion += 1;
      for (const e of (batch?.entries ?? []).filter((x) => keeps(x))) {
        if (!e || typeof e.id !== 'string' || !e.id) continue;
        // THE RESTORE IS AN ARRIVAL: a statement lands only if it verifies here, the check a peer's statement passes.
        // The seal proves the batch is the owner's; it does not prove each statement in it is what its author signed.
        let ok = true;
        if (typeof admit === 'function') { try { ok = admit(e) === true; } catch { ok = false; } }
        if (!ok) refusedIds.add(e.id);
        else if (byId.has(e.id)) otherCopies.push(e);
        else byId.set(e.id, e);
      }
    } catch (err) {
      // An unopenable batch is a FAILED gate (tampered, or sealed under a foreign key) — skip it
      // loudly; the rest of the mirror still restores.
      logger.warn?.(`[history-restore] batch unreadable — skipped: ${key}`, err?.message ?? err);
    }
  }

  // A line is written into the log first and signed right after, so the mirror holds it twice. THE SIGNED COPY STANDS,
  // wherever it is: without it a restored device does not know its own last statement, and the next one forks the chain.
  const bodyOf = (e) => (e?.payload?.statement?.sig ? e.payload.statement.body ?? null : null);
  let bodies = null;
  const allBodies = () => (bodies ??= [...byId.values(), ...otherCopies].map(bodyOf).filter((b) => b?.hash));
  for (const e of otherCopies) {
    const other = bodyOf(e); const kept = bodyOf(byId.get(e.id));
    if (!other) continue;
    // two signed by different authors: the id is the first one's, as at an arrival
    if (!kept || (other.author === kept.author && statementSupersedes(other, kept, allBodies))) byId.set(e.id, e);
  }

  if (otherBatches) {
    logger.warn?.(`[history-restore] ${otherBatches} batch${otherBatches === 1 ? '' : 'es'} of another data version not read (this one: ${mark})`);
    if (!thisVersion) return otherVersion(firstOtherMark);
  }
  if (refusedIds.size) logger.warn?.(`[history-restore] refused ${refusedIds.size} entr${refusedIds.size === 1 ? 'y' : 'ies'} that did not verify`);

  // Newest first, per the hydrate contract (it walks oldest→newest itself).
  const all = [...byId.values()].sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
  const cutoff = now() - recencyDays * 24 * 60 * 60 * 1000;
  const perCircle = new Map();
  const recentSet = new Set();
  for (const e of all) {
    const circle = typeof e.circleId === 'string' && e.circleId ? e.circleId : '';
    const rank = perCircle.get(circle) ?? 0;
    perCircle.set(circle, rank + 1);
    if ((e.ts ?? 0) >= cutoff || rank < maxPerCircle) recentSet.add(e.id);
  }
  const recentEntries = all.filter((e) => recentSet.has(e.id));
  const tailEntries   = all.filter((e) => !recentSet.has(e.id));

  const recent = eventLog.hydrate(recentEntries);
  const hydratedIds = new Set(byId.keys());

  // A real macrotask, not a microtask — the recent window must be OBSERVABLY live before the
  // tail lands (that is the ladder's promise), and the event loop gets a turn to paint.
  const tailDone = new Promise((resolve) => {
    setTimeout(() => {
      const n = eventLog.hydrate(tailEntries);
      if (n) logger.info?.(`[history-restore] tail landed: ${n} older entr${n === 1 ? 'y' : 'ies'}`);
      resolve(n);
    }, 0);
  });

  const tailThenHead = (keys.length && typeof restoreHead === 'function')
    ? tailDone.then(async (n) => {
      try { await restoreHead(await readHistoryHead(source, prefix)); }
      catch (err) { logger.warn?.('[history-restore] head not put back:', err?.message ?? err); }
      return n;
    })
    : tailDone;
  return { answer: keys.length ? 'read' : 'empty', recent, hydratedIds, tailDone: tailThenHead, refused: refusedIds.size, otherBatches };
}

/**
 * The restore's check, from the rails that hold the device log's signed lanes: an entry of a rail's lane lands only when
 * that rail's `checkEntry` passes (the statement verifies; a chat line shows the text that was signed); an entry of no
 * signed lane has no signature to check and lands. Each rail knows its own entry shape, so the knowledge stays there.
 *
 * @param {Array<{ entryKind: string, checkEntry: (entry: object) => boolean } | null>} rails
 * @returns {(entry: object) => boolean}
 */
export function restoreCheckFor(rails) {
  const byKind = new Map();
  for (const r of rails ?? []) {
    if (r && typeof r.entryKind === 'string' && typeof r.checkEntry === 'function') byKind.set(r.entryKind, r);
  }
  return (entry) => {
    const rail = byKind.get(entry?.type);
    return rail ? rail.checkEntry(entry) === true : true;
  };
}

/**
 * The EXPORT fold-in: a full-log export IS "mirror to a file" — the same sink, one shot, into an
 * in-memory archive, serialized to one JSON document (key → sealed body). No bespoke exporter:
 * whatever the sink writes is what the file holds, sealed exactly like the pod mirror, and
 * `archiveSource` feeds the SAME `hydrateHistory` door on the way back — an export is proven
 * restorable by construction.
 */

/** A SolidPodSource-shaped backing over a Map — the archive's in-memory body store. */
function archiveBacking(map = new Map()) {
  return {
    map,
    async read(uri) { if (!map.has(uri)) { const e = new Error('not-found'); e.status = 404; throw e; } return { content: map.get(uri) }; },
    async write(uri, body) { map.set(uri, String(body)); },
    async delete(uri) { map.delete(uri); },
    async list(prefix) { return [...map.keys()].filter((k) => k.startsWith(prefix)); },
  };
}

/** The archive document format. */
const ARCHIVE_V = 1;

/**
 * One-shot export: run the sink over the LIVE device log into a sealed in-memory archive and
 * serialize it. `strategy` is the same seal-to-self the pod mirror uses — the file is opaque to
 * anyone but the owner, and a future install opens it with the phrase-restored identity.
 *
 * @returns {Promise<string>} the archive JSON (`{v, exportedAt, entries: {key: sealedBody}}`)
 */
export async function exportHistoryArchive({ eventLog, strategy, snapshot = null, laneId = 'export', now = Date.now } = {}) {
  if (!strategy) throw new Error('exportHistoryArchive: a seal strategy is required (never export unsealed)');
  const backing = archiveBacking();
  const sealed = createSealedPodDataSource({ podSource: backing, podUrl: 'mem://', strategy });
  const sink = createHistoryMirror({
    eventLog, source: sealed, snapshot, laneId,
    batchMax: 500, flushMs: 60_000, now,
  });
  await sink.start();   // backfills the whole live log, flushes, writes the head
  await sink.stop();
  return JSON.stringify({ v: ARCHIVE_V, exportedAt: now(), entries: Object.fromEntries(backing.map) });
}

/**
 * Open an archive document as a read-only DataSource — hand it (sealed) to `createSealedPodDataSource`
 * via `podSource`, or its sealed form directly to `hydrateHistory` after wrapping. Convenience:
 * `archiveSource(json, strategy)` returns the READY sealed source for `hydrateHistory`.
 */
export function archiveSource(json, strategy) {
  const doc = typeof json === 'string' ? JSON.parse(json) : json;
  if (!doc || typeof doc.entries !== 'object') throw new Error('archiveSource: not a history archive');
  const backing = archiveBacking(new Map(Object.entries(doc.entries)));
  return strategy ? createSealedPodDataSource({ podSource: backing, podUrl: 'mem://', strategy }) : backing;
}

/**
 * The my-data state line for the history mirror, as a translation key and its values — one choice both shells paint.
 * `needsSignIn`: the pod sign-in has expired (`podStatusLine`'s 'expired'): the mirror cannot run, and the line says
 * the same sentence as the pod line rather than "Turning on…" for ever.
 * @param {{ enabled: boolean, status: object|null, needsSignIn?: boolean }} a  the switch, the agent's
 *   `historyMirrorStatus()`, and whether the pod sign-in has expired
 * @returns {{ key: string, vars?: object }}
 */
export function historyStatusLine({ enabled, status, needsSignIn } = {}) {
  if (!enabled) return { key: 'circle.mydata.history_off' };
  if (needsSignIn) return { key: 'circle.mydata.pod_expired' };
  if (status?.needsPhrase) return { key: 'circle.mydata.history_needs_phrase' };
  if (status?.otherVersion) return { key: 'circle.mydata.history_other_version' };
  if (status?.lastError) return { key: 'circle.mydata.history_error', vars: { error: status.lastError } };
  if (status) return { key: 'circle.mydata.history_on', vars: { count: (status.mirrored ?? 0) + (status.pending ?? 0) } };
  return { key: 'circle.mydata.history_waiting' };
}
