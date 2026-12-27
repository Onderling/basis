/**
 * The old 'household' bucket is gone: an op that names no circle, with no circle open, is refused, never put in a store
 * that belongs to no circle. Two things live here, both shared by every shell (web, phone and the box):
 *
 *  - `circleRequired(tr)`: the one refusal such an op gets, with its code and its line.
 *  - `moveHouseholdBucketOnce(…)`: on a person's node (never a household bot: its rows move into its own circle,
 *    `householdAtBoot`), the rows an older version left in the bucket move ONCE into the person's own store, the bucket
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

/**
 * Move what an older version left in the 'household' bucket into the person's own store, once.
 *
 * Each row keeps its id and its maker (`createdBy`), so it rides the own lane of the self that made it (a row nobody
 * of a persona made is the default's). A row of a type the dictionary does not hold (the household's shopping, errand,
 * repair and schedule rows: household nouns, never Basis item types) becomes an item of ONE personal list of its maker
 * (`listName`): its words, its done-state and its date kept, the old noun only as `kind` (Frits 2026-12-27). A demo
 * copy (`isDemo`) is dropped, as the demo sweep drops it. Then the bucket goes whole (its rows, its log entries, its
 * peer roster) and the mark is set. A row that cannot go anywhere (not even as a list item) stays, said, and keeps the
 * bucket; nothing is dropped unasked. An unreadable mark: nothing is done this start.
 *
 * @param {object} a
 * @param {{peek: Function, forget: Function, count: Function}} a.stores   the household service's circle stores
 * @param {() => Promise<object>} a.ownStore    the person's own store (built on first use)
 * @param {{get: Function, set: Function}} a.markerVault
 * @param {string} [a.listName]   the personal list's name, in the person's words
 * @param {(row: object) => boolean} [a.isDemo]
 * @param {(circleId: string) => unknown} [a.forgetLog]   the device log's `forgetCircle`
 * @param {(circleId: string) => Promise<unknown>} [a.forgetPeers]   drops the bucket's persisted peer roster
 * @param {{info: Function, warn: Function}} [a.logger]
 * @returns {Promise<{ran: boolean, moved: number, listed: number, refused: number, dropped: number}>}
 */
export async function moveHouseholdBucketOnce({ stores, ownStore, markerVault, listName = 'My things', isDemo = () => false, forgetLog = null, forgetPeers = null, logger = console }) {
  const none = { ran: false, moved: 0, listed: 0, refused: 0, dropped: 0 };
  if (!stores || !markerVault || typeof ownStore !== 'function') return none;
  try { if (await markerVault.get(BUCKET_MOVED_KEY)) return none; } catch { return none; }
  let rows = [];
  try { rows = (await stores.peek(LEGACY_BUCKET_ID).list()) ?? []; } catch (err) {
    logger?.warn?.(`[household-bucket] the old bucket could not be read, the move waits for the next start: ${err?.message ?? err}`);
    return none;
  }
  let moved = 0;
  let listed = 0;
  let refused = 0;
  let dropped = 0;
  const bucket = stores.peek(LEGACY_BUCKET_ID);
  const own = rows.length ? await ownStore() : null;
  // the personal list of each maker, made on the first row it takes (its id from the maker: a sibling device moving its
  // own copy of the bucket makes the same list, not a second one)
  const lists = new Map();
  const listOf = async (by) => {
    const id = `household-moved:${by ?? 'unknown'}`;
    if (!lists.has(id)) {
      if (!(await own.get(id))) await own.put({ id, type: 'list', text: listName }, { by: by ?? undefined });
      lists.set(id, id);
    }
    return id;
  };
  const asListItem = (row) => ({
    id: row.id, type: 'list-item', text: String(row.text ?? row.title ?? row.body ?? ''), completedAt: row.completedAt ?? null,
    ...(row.dueAt ? { dueAt: row.dueAt } : {}), kind: row.type, createdBy: row.createdBy, ...(row.createdAt ? { createdAt: row.createdAt } : {}),
  });
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (isDemo(row)) { dropped += 1; continue; }
    try { await own.put(row, { by: row.createdBy ?? undefined }); moved += 1; } catch {
      try { await addChildTo(own, await listOf(row.createdBy), asListItem(row)); moved += 1; listed += 1; } catch (err) {
        refused += 1;
        logger?.warn?.(`[household-bucket] a "${row.type ?? '?'}" row stays behind in the old bucket (the own store does not take it): ${err?.message ?? err}`);
      }
    }
  }
  // nothing left: the bucket goes whole, with its log entries and its roster; a row that could go nowhere keeps it
  if (!refused) {
    try { await stores.forget(LEGACY_BUCKET_ID); } catch { return { ran: false, moved, listed, refused, dropped }; }
    try { forgetLog?.(LEGACY_BUCKET_ID); } catch { /* the log's entries for it are only references */ }
    try { await forgetPeers?.(LEGACY_BUCKET_ID); } catch { /* a roster of a bucket nothing reads */ }
  } else {
    for (const row of rows) {
      if (!row) continue;
      try { if (isDemo(row) || await own.get(row.id)) await bucket.delete(row.id, { sync: false }); } catch { /* read by nothing */ }
    }
  }
  try { await markerVault.set(BUCKET_MOVED_KEY, new Date().toISOString()); } catch { /* the next start moves what is left */ }
  if (rows.length) logger?.info?.(`[household-bucket] moved ${moved} row(s) to the own store (${listed} into the personal list)${refused ? `, ${refused} left behind` : ''}${dropped ? `, ${dropped} demo copies dropped` : ''}`);
  return { ran: true, moved, listed, refused, dropped };
}
