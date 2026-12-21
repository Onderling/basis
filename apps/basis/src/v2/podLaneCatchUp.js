/**
 * READING A LANE BACK FROM A CIRCLE'S POD. On a pod-only circle nothing is fanned, and on a pod-signal circle a member
 * who was away missed the refs: the circle's pod holds every signed statement a member wrote there (a lane's own rows,
 * `sealedMessageLog`). On each kick the reader range-queries the pod since just before the newest statement this device
 * landed on that lane, and hands every statement to the lane's rail, whose full gate (signature, chain, roster, removal)
 * judges it exactly as a fanned one. The pod is transport, never authority: a row with no signed statement is skipped.
 *
 * One reader for every lane the pod logs (chat, items): `lane` names the rows (`null` = chat's), `isLaneEntry` says which
 * landed entries set the watermark.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How far behind its newest landed entry the pod read-back starts again (idempotent ingest dedups the overlap). */
export const POD_CATCHUP_OVERLAP_MS = param({ key: 'chat.podCatchUpOverlapMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 60 * 60 * 1000 });
/** Pages the pod read-back reads per kick (the reader's page is 200 rows); the next kick reads on from where it landed. */
export const POD_CATCHUP_MAX_PAGES = param({ key: 'chat.podCatchUpMaxPages', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 50 });

/**
 * @param {object} a
 * @param {{ingest: Function}} a.rail          the lane's rail
 * @param {string|null} [a.lane]               the pod rows' lane (`null`: chat's rows)
 * @param {(e: object, circleId: string) => boolean} a.isLaneEntry  a landed entry of this lane, for this circle
 * @param {(circleId:string, q:{sinceTs:number, lane?:string})=>Promise<{items:object[], truncated:boolean}>} a.podReadSince
 *   the shared custody's sealed-pod range reader: one page forward from `sinceTs`, `truncated` when more rows follow
 * @param {(circleId:string)=>Promise<string>|string} [a.dataMoveFor]  the circle's data-move branch; absent → every
 *   listed circle is probed (a pod-less circle's reader just returns nothing)
 * @param {{query: Function}} a.eventLog       for the since-watermark
 */
export function makePodLaneCatchUp({ rail, lane = null, isLaneEntry, podReadSince, dataMoveFor = null, eventLog } = {}) {
  if (!rail || typeof podReadSince !== 'function' || typeof isLaneEntry !== 'function') return null;

  async function catchUpCircle(circleId) {
    if (typeof dataMoveFor === 'function') {
      try {
        const move = await dataMoveFor(circleId);
        if (move !== 'pod-only' && move !== 'pod-signal') return { ingested: 0 };
      } catch { return { ingested: 0 }; }
    }
    let sinceTs = 0;
    try {
      for (const e of eventLog?.query?.({}) ?? []) {
        if (isLaneEntry(e, circleId) && typeof e.ts === 'number' && e.ts > sinceTs) sinceTs = e.ts;
      }
    } catch { sinceTs = 0; }
    let ingested = 0;
    let from = Math.max(0, sinceTs - POD_CATCHUP_OVERLAP_MS);
    // page by page: the reader answers one page forward from `from`; read on from the last row's ts while more follow.
    // The watermark is the newest LANDED entry: a kick whose pages held only refused rows lands nothing, so the next kick
    // starts from the same watermark and reads those pages again (bounded by the page cap; no cursor kept).
    for (let page = 0; page < POD_CATCHUP_MAX_PAGES; page += 1) {
      let read;
      try { read = await podReadSince(circleId, { sinceTs: from, ...(lane ? { lane } : {}) }); }
      catch { return { ingested }; }
      const rows = read?.items ?? [];
      for (const row of rows) {
        const statement = row?.event;
        if (!statement?.body || !statement?.sig) continue;   // no signed statement: never taken from a pod
        try { const r = await rail.ingest(circleId, statement); if (r?.ok && !r.existed) ingested += 1; }
        catch { /* one bad row never blocks the rest */ }
      }
      const last = rows[rows.length - 1]?.ts;
      // done, or no progress (a full page of one ts): the next kick reads on from the newest landed entry
      if (!read?.truncated || !Number.isFinite(last) || last <= from) break;
      from = last;
    }
    return { ingested };
  }

  /** Kick every listed circle (the shells pass their live circle list). Best-effort per circle. */
  async function catchUpAll(circleIds) {
    let ingested = 0;
    for (const cid of (Array.isArray(circleIds) ? circleIds : [])) {
      if (typeof cid !== 'string' || !cid) continue;
      try { ingested += (await catchUpCircle(cid)).ingested; } catch { /* next circle */ }
    }
    return { ingested };
  }

  return { catchUpCircle, catchUpAll };
}

/**
 * Every lane a circle's pod logs, read back together: what the shells kick when a circle opens and when the app comes
 * back to the front (`podReadBack.js`). A lane whose reader is absent is skipped.
 * @param {Array<{catchUpCircle: Function}|null>} readers
 */
export function podReadBackLanes(readers) {
  const live = (readers ?? []).filter((r) => typeof r?.catchUpCircle === 'function');
  if (!live.length) return null;
  async function catchUpCircle(circleId) {
    let ingested = 0;
    for (const r of live) { try { ingested += (await r.catchUpCircle(circleId))?.ingested ?? 0; } catch { /* next lane */ } }
    return { ingested };
  }
  async function catchUpAll(circleIds) {
    let ingested = 0;
    for (const cid of (Array.isArray(circleIds) ? circleIds : [])) {
      if (typeof cid !== 'string' || !cid) continue;
      ingested += (await catchUpCircle(cid)).ingested;
    }
    return { ingested };
  }
  return { catchUpCircle, catchUpAll };
}
