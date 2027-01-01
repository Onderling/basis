/**
 * The old 'household' bucket is gone: an op that names no circle, with no circle open, is refused, never put in a store
 * that belongs to no circle. Two things live here, both shared by every shell (web, phone and the box):
 *
 *  - `circleRequired(tr)`: the one refusal such an op gets, with its code and its line.
 *  - `moveHouseholdBucketOnce(…)`: on a person's node (never a household bot: its rows live in its own minted
 *    circle), the rows an older version left in the bucket move ONCE into the person's own store, the bucket
 *    is dropped, and a mark keeps a second start from doing it again (Frits 2026-12-27, "ok yes move").
 */

/** The bucket's id, as older versions wrote it. Read only by the move below; nothing writes under it any more. */
export const LEGACY_BUCKET_ID = 'household';

/** The refusal's code: the call named no circle and none is open. */
export const CIRCLE_REQUIRED = 'circle-required';

/** The mark on the device's plain marker vault that the bucket was moved (or found empty). */
export const BUCKET_MOVED_KEY = 'household-bucket-moved';

/**
 * The refusal an op gets when it names no circle and none is open.
 * @param {(key: string) => string} tr   the call's translator
 */
export function circleRequired(tr) {
  return { ok: false, code: CIRCLE_REQUIRED, error: typeof tr === 'function' ? tr('circle.circle_required') : CIRCLE_REQUIRED };
}

import { addChildTo } from '@onderling/item-store';
import { schema } from '@onderling/item-types';

/** The household's own nouns: household words, never Basis item types. Their rows become entries of the personal list. */
export const HOUSEHOLD_NOUNS = Object.freeze(['shopping', 'errand', 'repair', 'schedule']);

/** The personal list the moved rows of a household noun go into: the general self's; a persona's is `…:<its key>`. */
export const PERSONAL_LIST_ID = 'household-moved';

/** The personal list of one self in the own store: the general self's is `PERSONAL_LIST_ID`, a persona's `…:<its key>`. */
export const personalListIdOf = (writer, general) => (writer && writer !== general ? `${PERSONAL_LIST_ID}:${writer}` : PERSONAL_LIST_ID);

/** That list, made (as that self, under `listName`) when it is not there yet; its id. The move and a claim's mirror share it. */
export async function ensurePersonalList(own, { writer = null, general = null, listName = 'My things' } = {}) {
  const id = personalListIdOf(writer, general);
  if (!(await own.get(id))) await own.put({ id, type: 'list', text: listName, ...(writer ? { createdBy: writer } : {}) }, { by: writer ?? undefined });
  return id;
}

const isDictionaryType = (type) => { try { return typeof type === 'string' && !!schema(type); } catch { return false; } };

/**
 * Move what an older version left in the 'household' bucket into the person's own store, once.
 *
 * The persona wall holds: a row one of THIS person's personas made (`personaSelves`) moves as that persona, to its own
 * place (its own lane; a household noun into its own personal list, made by it). A persona that does not run on this
 * device at this start: its rows wait in the bucket (no mark; the next start tries again). Every other row (another
 * person's, 'unknown') moves AS the general self (`self`), so it never rides this lane as theirs; who made it is kept as
 * `madeBy`. A row of a dictionary type keeps its id and its shape. A row of
 * a household noun (`HOUSEHOLD_NOUNS`), or of a type the dictionary does not hold, becomes an entry of ONE personal list
 * (`listName`, Frits 2026-12-27): its words (none: the old noun), its done-state and its date kept, the old noun only as
 * `kind`. A demo copy (`isDemo`) is dropped, as the demo sweep drops it.
 *
 * The bucket goes whole (its rows, its log entries, its peer roster) only when every row on the backing was handled:
 * a row the list cannot read (a sealed row that does not open, a malformed one) is never seen here, so the rows on the
 * backing are counted and must match. Otherwise the rows handled are taken out of the bucket one by one and the rest
 * stays. The mark is set only after the bucket is verified empty; a row of a dictionary type the own store refuses, a
 * row left unread, a failing own store or a failing forget: no mark, the next start tries again. Never throws.
 *
 * @param {object} a
 * @param {{peek: Function, forget: Function, count: Function}} a.stores   the household service's circle stores
 * @param {() => Promise<object>} a.ownStore    the person's own store (built on first use)
 * @param {{get: Function, set: Function}} a.markerVault
 * @param {string|null} [a.self]   the general self's key: the rows' `createdBy` in the own store
 * @param {() => Promise<Array<{key: string, here: boolean}>>} [a.personaSelves]   this person's personas: key, runs here
 * @param {string} [a.listName]   the personal list's name, in the person's words
 * @param {(row: object) => boolean} [a.isDemo]
 * @param {(circleId: string) => unknown} [a.forgetLog]   the device log's `forgetCircle`
 * @param {(circleId: string) => Promise<unknown>} [a.forgetPeers]   drops the bucket's persisted peer roster
 * @param {{info: Function, warn: Function}} [a.logger]
 * @returns {Promise<{ran: boolean, moved: number, listed: number, refused: number, dropped: number, left?: number}>}
 */
export async function moveHouseholdBucketOnce(a) {
  return moveBucketOnce({ ...a, bucketId: LEGACY_BUCKET_ID, markKey: BUCKET_MOVED_KEY, tag: 'household-bucket' });
}

/**
 * The same move for any store nobody joined that an older version wrote into (the 'household' bucket above, pinboard's
 * old home group in pinboardHomeGroup.js): `bucketId` names it, `markKey` is its mark, `tag` its log name, and
 * `dropRow` says which rows are the bucket's own bookkeeping (dropped with it, counted as `dropped`). Never throws.
 * @param {object} a   as `moveHouseholdBucketOnce`, plus `{ bucketId, markKey, tag, dropRow? }`
 */
export async function moveBucketOnce(a) {
  try { return await moveOnce(a); } catch (err) {
    a?.logger?.warn?.(`[${a?.tag ?? 'bucket'}] the move failed, the next start tries again: ${err?.message ?? err}`);
    return { ran: false, moved: 0, listed: 0, refused: 0, dropped: 0 };
  }
}

async function moveOnce({ stores, ownStore, markerVault, bucketId, markKey, tag, dropRow = () => false, self = null, personaSelves = async () => [], listName = 'My things', isDemo = () => false, forgetLog = null, forgetPeers = null, logger = console }) {
  const none = { ran: false, moved: 0, listed: 0, refused: 0, dropped: 0 };
  if (!stores || !markerVault || typeof ownStore !== 'function') return none;
  try { if (await markerVault.get(markKey)) return none; } catch { return none; }
  let rows = [];
  let onBacking = 0;
  try {
    rows = ((await stores.peek(bucketId).list()) ?? []).filter((row) => row && typeof row === 'object');
    onBacking = await stores.count(bucketId);
  } catch (err) {
    logger?.warn?.(`[${tag}] the old bucket could not be read, the move waits for the next start: ${err?.message ?? err}`);
    return none;
  }
  const personas = new Map();
  try { for (const p of (await personaSelves()) ?? []) if (typeof p?.key === 'string' && p.key) personas.set(p.key, !!p.here); } catch (err) {
    logger?.warn?.(`[${tag}] this person's personas could not be read, the move waits for the next start: ${err?.message ?? err}`);
    return none;
  }
  let own = null;
  if (rows.length) {
    try { own = await ownStore(); } catch (err) {
      logger?.warn?.(`[${tag}] the own store could not be opened, the move waits for the next start: ${err?.message ?? err}`);
      return none;
    }
  }
  // who a row moves as: its persona (when it is this person's), else the general self
  const writerOf = (row) => (personas.has(row.createdBy) ? row.createdBy : self);
  const asWriter = (row, w) => ({ ...row, ...(w ? { createdBy: w } : {}), madeBy: row.madeBy ?? row.createdBy ?? null });
  const listsMade = new Set();
  const personalList = async (w) => {
    const id = personalListIdOf(w, self);
    if (!listsMade.has(id)) await ensurePersonalList(own, { writer: w, general: self, listName });
    listsMade.add(id);
    return id;
  };
  const asListItem = (row, w) => ({
    id: row.id, type: 'list-item', text: String(row.text ?? row.title ?? row.body ?? '').trim() || String(row.type ?? listName),
    completedAt: row.completedAt ?? null, ...(row.dueAt ? { dueAt: row.dueAt } : {}), kind: row.type ?? null,
    ...(w ? { createdBy: w } : {}), madeBy: row.createdBy ?? null, ...(row.createdAt ? { createdAt: row.createdAt } : {}),
  });
  let moved = 0; let listed = 0; let refused = 0; let dropped = 0; let waiting = 0;
  const handled = [];
  for (const row of rows) {
    if (isDemo(row) || dropRow(row)) { dropped += 1; handled.push(row.id); continue; }
    // a persona that does not run here: its own place is not reachable this start, the row waits
    if (personas.get(row.createdBy) === false) { waiting += 1; continue; }
    const w = writerOf(row);
    const toList = HOUSEHOLD_NOUNS.includes(row.type) || !isDictionaryType(row.type);
    try {
      if (toList) { await addChildTo(own, await personalList(w), asListItem(row, w)); listed += 1; } else await own.put(asWriter(row, w), { by: w ?? undefined });
      moved += 1;
      handled.push(row.id);
    } catch (err) {
      // a row of a dictionary type the own store refuses is never turned into something else: it stays, said
      refused += 1;
      logger?.warn?.(`[${tag}] a "${row.type ?? '?'}" row stays behind in the old bucket (the own store does not take it): ${err?.message ?? err}`);
    }
  }
  const left = onBacking - handled.length;
  let gone = false;
  if (!refused && !waiting && left === 0) {
    try { await stores.forget(bucketId); gone = (await stores.count(bucketId)) === 0; } catch { gone = false; }
    if (gone) {
      try { forgetLog?.(bucketId); } catch { /* the log's entries for it are only references */ }
      try { await forgetPeers?.(bucketId); } catch { /* a roster of a bucket nothing reads */ }
      try { await markerVault.set(markKey, new Date().toISOString()); } catch { /* the next start finds the bucket empty */ }
    }
  }
  if (!gone) {
    // what moved leaves the bucket now, so a later start does not move it twice; what was refused or unread stays
    const bucket = stores.peek(bucketId);
    for (const id of handled) { try { await bucket.delete(id, { sync: false }); } catch { /* the next start sees it again */ } }
    if (left - waiting - refused > 0) logger?.warn?.(`[${tag}] ${left - waiting - refused} row(s) in the old bucket could not be read: they stay, and the next start tries again`);
    if (waiting) logger?.info?.(`[${tag}] ${waiting} row(s) of a persona that does not run here wait in the old bucket`);
  }
  if (rows.length || left) logger?.info?.(`[${tag}] moved ${moved} row(s) to the own store (${listed} into the personal list)${refused ? `, ${refused} left behind` : ''}${dropped ? `, ${dropped} dropped (demo copies, the bucket's own bookkeeping)` : ''}${gone ? '' : ', the bucket stays for the next start'}`);
  return { ran: true, moved, listed, refused, dropped, ...(waiting ? { waiting } : {}), ...(left > 0 ? { left } : {}) };
}
