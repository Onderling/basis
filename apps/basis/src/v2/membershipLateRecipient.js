/**
 * membershipLateRecipient — a statement this device fanned is told again to a member whose address landed later.
 *
 * A device fans each membership statement it signs to the roster it holds at that moment. A short roster (a new point
 * that opened on a catch-up batch whose address rows were still being re-tried) leaves a member who never hears it, and
 * the fan has no second chance. So the device remembers, for a window, which addresses each of its own statements
 * reached; when the roster later holds an address that was not among them, it tells those statements again — the same
 * signed statement under the same message id, so every receiver that already holds it dedupes. A statement is kept for
 * the window, and beyond it while a member the fan had no address for still waits; otherwise the catch-up reconciles.
 *
 * Pure: the caller hands the retell (its broadcast) and reports the roster's addresses when the roster changes. A statement
 * of another lane (an item, a chat line) is remembered with its own retell — its lane's broadcast — beside the default one.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { MEMBERSHIP_BROADCAST } from './membershipRail.js';

/** How long a fanned statement is remembered for a late recipient (after that, the catch-up covers it). */
export const LATE_RECIPIENT_WINDOW_MS = param({ key: 'membership.lateRecipientWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60_000 });
/** How many membership statements are remembered per circle, the newest kept. */
export const LATE_RECIPIENT_KEEP_MEMBERSHIP = param({ key: 'membership.lateRecipientKeep', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 200 });
/** …and how many chat lines and items: fewer, as each is a fan of its own when an address comes back, and the member's
 *  catch-up brings the rest. Counted apart, so a busy chat never pushes out a removal or an address revoke. */
export const LATE_RECIPIENT_KEEP_CONTENT = param({ key: 'membership.lateRecipientKeepContent', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 50 });

/**
 * What the secure agent reports of an address it gave up on, handed to the memory below (made later than the agent, so by
 * reference): a held copy it dropped, and the address showing life.
 * @param {{current: object|null}} ref
 */
export const givenUpHooks = (ref) => ({
  onHeldRefused: (dropped) => { ref.current?.heldRefused(dropped).catch(() => { /* the catch-up remains */ }); },
  onAddressReinstated: (addr) => { ref.current?.reinstated(addr).catch(() => { /* the catch-up remains */ }); },
});

/**
 * @param {object} a
 * @param {(circleId: string) => Promise<object[]>} [a.rowsOf]  the circle's roster rows: whose address a dropped copy went to
 * @param {(circleId: string, statement: object) => Promise<any>} a.retell  the broadcast, as the fan sends it
 * @param {(payload: object) => (Function|null)} [a.retellOf]  another lane's own retell for a dropped copy of it; null: not one that is told again
 * @param {() => number} [a.now]
 * @param {number} [a.windowMs]
 * @returns {{ windowMs: number, noAddress: (circleId: string, webids: string[]) => void, unreachable: (circleId: string, rows: Array<{webid: string, addresses: string[]}>) => string[],
 *             holds: (circleId: string) => boolean, fanned: (circleId: string, statement: object, reached: string[]) => void,
 *             rosterAddresses: (circleId: string, addresses: string[]) => Promise<number> }}
 */
export function makeLateRecipientRetell({ retell, now = Date.now, windowMs = LATE_RECIPIENT_WINDOW_MS, keep = null, rowsOf = null, retellOf = null } = {}) {
  if (typeof retell !== 'function') throw new Error('makeLateRecipientRetell: `retell` is required');
  const byCircle = new Map();   // circleId → Array<{ statement, reached: Set<string>, at }>
  // members a fan had NO ADDRESS for (circleId → webid → since): past the window with still none, the person is told
  const missing = new Map();
  // a statement is kept for the window — and beyond it while a member the circle's fans had no address for still waits
  // (their address landing later must still bring them the statement); bounded per lane, newest kept
  const isContent = (e) => typeof e.retell === 'function';   // another lane's: it came with its own retell
  // `keep(circleId, msgId)`: the log says a recipient of this line still waits for an address — such a line is
  // kept whatever the window and the bound say; the log's projection decides its life (the hold's 24 h), not this memory
  const kept = (circleId, e) => {
    if (typeof keep !== 'function' || !e.msgId) return false;
    try { return keep(circleId, e.msgId) === true; } catch { return false; }
  };
  const prune = (circleId) => {
    const waiting = (missing.get(circleId)?.size ?? 0) > 0;
    const all = byCircle.get(circleId) ?? [];
    const held = all.filter((e) => kept(circleId, e));
    // …and while a copy refused to a given-up address still waits for that address to show life (`notReached`)
    const due = all.filter((e) => !held.includes(e) && (waiting || (e.refused?.size ?? 0) > 0 || now() - e.at <= windowMs));
    const keeps = new Set([...held, ...due.filter((e) => !isContent(e)).slice(-LATE_RECIPIENT_KEEP_MEMBERSHIP), ...due.filter(isContent).slice(-LATE_RECIPIENT_KEEP_CONTENT)]);
    const list = all.filter((e) => keeps.has(e));
    if (list.length) byCircle.set(circleId, list); else byCircle.delete(circleId);
    return list;
  };
  const memory = {
    /** The window this memory keeps (the caller schedules its own look once it has passed). */
    windowMs,
    /** The fan reached these current members nowhere: they have no circle address on this device's roster yet. */
    noAddress(circleId, webids = []) {
      if (typeof circleId !== 'string' || !circleId) return;
      const m = missing.get(circleId) ?? new Map();
      for (const w of webids ?? []) if (w && !m.has(w)) m.set(w, now());
      if (m.size) missing.set(circleId, m);
    },
    /**
     * The members of this circle the person should be told about: a fan had no address for them, the window passed,
     * and the roster rows given (`[{ webid, addresses }]`) still show none. A member whose address landed, or who is no
     * longer on the roster, is forgotten.
     */
    unreachable(circleId, rows = []) {
      const m = missing.get(circleId);
      if (!m) return [];
      const byWebid = new Map((rows ?? []).map((r) => [r?.webid, r]));
      const out = [];
      for (const [w, since] of [...m]) {
        const row = byWebid.get(w);
        if (!row || (row.addresses ?? []).length > 0) { m.delete(w); continue; }
        if (now() - since > windowMs) out.push(w);
      }
      if (!m.size) missing.delete(circleId);
      return out;
    },
    /** Whether any statement of this circle is still remembered (so the caller reads the roster only then). */
    holds(circleId) { return prune(circleId).length > 0; },
    /** `meta.msgId`: the line's id, so the log can keep it (`keep`) while a recipient waits for an address. */
    fanned(circleId, statement, reached = [], ownRetell = null, meta = null) {
      if (typeof circleId !== 'string' || !circleId || !statement?.body?.hash) return;
      const list = prune(circleId);
      // a retell passes the fan again: the statement is remembered once, with whom its first fan reached
      if (list.some((e) => e.statement?.body?.hash === statement.body.hash)) return;
      list.push({ statement, reached: new Set((reached ?? []).filter(Boolean)), at: now(), ...(typeof ownRetell === 'function' ? { retell: ownRetell } : {}), ...(typeof meta?.msgId === 'string' ? { msgId: meta.msgId } : {}) });
      byCircle.set(circleId, list);
    },
    /**
     * The fan's copies to these addresses came back `peer-unreachable`: the sender had given up on them (too many
     * deliveries unanswered) and REFUSED the copy, not held it. `[{ addr, webid }]`. Kept, past the window too, until the
     * address shows life (`reinstated`); a slow phone is real, and a revoke that never reaches her leaves a lost phone
     * admitted by her.
     */
    notReached(circleId, statement, refused = [], ownRetell = null) {
      if (typeof circleId !== 'string' || !circleId || !statement?.body?.hash) return;
      const list = byCircle.get(circleId) ?? [];
      let e = list.find((x) => x.statement?.body?.hash === statement.body.hash);
      if (!e && !refused?.some?.((r) => r?.addr)) return;
      if (!e) { e = { statement, reached: new Set(), at: now(), ...(typeof ownRetell === 'function' ? { retell: ownRetell } : {}) }; list.push(e); byCircle.set(circleId, list); }
      for (const r of refused ?? []) {
        if (!r?.addr) continue;
        // only `reinstated` tells it again: the address stays among those reached, so a roster that names it again is not
        // news (a refused copy counted as new there was told again at every roster read, refused again, without end)
        e.reached.add(r.addr);
        (e.refused ??= new Map()).set(r.addr, r.webid ?? null);
      }
    },
    /**
     * A copy (membership, or a content lane's `retellOf` knows) that was already HELD for an address is dropped as the sender gives up on it: the same as one
     * refused after that (`notReached`). The fan heard "held" for it, so only the sender's own report says it is gone.
     */
    async heldRefused({ addr, payload } = {}) {
      const own = payload?.subtype === MEMBERSHIP_BROADCAST ? null : (retellOf?.(payload) ?? null);
      if (!addr || (payload?.subtype !== MEMBERSHIP_BROADCAST && !own)) return;
      const { circleId, event } = payload;
      memory.notReached(circleId, event, [{ addr }], own);   // at once: the address may show life before the roster is read
      const row = ((await rowsOf?.(circleId)) ?? []).find((m) => [m?.circleAddress, ...(m?.circleAddresses ?? []), m?.webid].includes(addr));
      const e = (byCircle.get(circleId) ?? []).find((x) => x.statement?.body?.hash === event?.body?.hash);
      if (row?.webid && e?.refused?.has(addr)) e.refused.set(addr, row.webid);
    },
    /** Whether a copy of this statement is still refused to someone. */
    stillRefused: (circleId, statement) => (byCircle.get(circleId) ?? []).some((e) => e.statement?.body?.hash === statement?.body?.hash && (e.refused?.size ?? 0) > 0),
    /** An address the sender had given up on shows life: every statement whose copy to it was refused is told again,
     *  to that member alone (`{ only: [webid] }`), once. */
    async reinstated(addr) {
      let told = 0;
      if (!addr) return told;
      for (const circleId of [...byCircle.keys()]) {
        for (const e of prune(circleId)) {
          if (!e.refused?.has(addr)) continue;
          const webid = e.refused.get(addr);
          e.refused.delete(addr);
          try { await (e.retell ?? retell)(circleId, e.statement, webid ? { only: [webid] } : {}); told += 1; } catch { /* the catch-up remains */ }
        }
      }
      return told;
    },
    /**
     * The roster's member addresses now; every remembered statement is told again to the members whose address is new to
     * it — to THEM, not to the circle (`webidsOf(addresses)` names them; the retell gets `{ only }`). A retell to the whole
     * circle made a join cost every member every remembered statement: the founder's fan grew with the square of the
     * circle and ran its socket over the relay's rate. Without `webidsOf` the retell goes to the circle, as before.
     */
    async rosterAddresses(circleId, addresses = [], { webidsOf = null } = {}) {
      let told = 0;
      for (const e of prune(circleId)) {
        const fresh = (addresses ?? []).filter((a) => a && !e.reached.has(a));
        if (!fresh.length) continue;
        for (const a of fresh) e.reached.add(a);
        const only = typeof webidsOf === 'function' ? [...new Set(webidsOf(fresh) ?? [])].filter(Boolean) : null;
        try { await (e.retell ?? retell)(circleId, e.statement, only?.length ? { only } : {}); told += 1; } catch { /* the catch-up remains */ }
      }
      return told;
    },
  };
  return memory;
}
