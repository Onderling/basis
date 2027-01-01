/**
 * A STATEMENT REFUSED ONLY FOR ITS BINDING IS KEPT, AND TRIED AGAIN. A membership statement is verified at ingest: its
 * signature, its kind, and that its author key is bound to its member here (`circleEntryRail.js`, "unverifiable key-ref
 * binding"). The binding can be missing for a moment: the author's new address is on the trail a little after a
 * statement they signed with it (an address move, a re-key), or the roster read that judged it was a moment old. A
 * refused statement was not kept, and nothing sends it again, so an admin's role change or a removal could stay unseen
 * on a member's device until a later catch-up (a walk on a loaded machine, 2026-12-31: Bram never saw he was an admin).
 *
 * So a statement refused for that reason ONLY is held, per circle, and ingested again when the circle's membership
 * changes here (a statement landed, a governance decision landed). It lands then if it binds; it is held again if it
 * still does not bind; it is dropped for any other answer. Every other refusal (a bad signature, an undeclared kind)
 * is dropped at once, as before.
 *
 * BOUNDED, so a forger cannot fill it: at most `maxPerCircle` statements per circle (the oldest goes first), each for
 * at most `maxAgeMs`, one copy per statement hash. Holding grants nothing: a held statement is applied only by the
 * same ingest, with the same checks, when it verifies.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The one refusal a statement is held for: its key is not bound to its member here (yet). */
export const HELD_BINDING_REASON = 'unverifiable key-ref binding';

/** At most this many statements held per circle; a new one past it pushes out the oldest. */
export const HELD_BINDINGS_PER_CIRCLE = param({ key: 'membership.heldBindings.perCircle', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 32 });
/** How long a statement is held before it is dropped (ms): long enough for a move's statements to arrive. */
export const HELD_BINDING_MAX_AGE_MS = param({ key: 'membership.heldBindings.maxAgeMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60 * 1000 });

/**
 * @param {object} [a]
 * @param {number} [a.maxPerCircle]
 * @param {number} [a.maxAgeMs]
 * @param {() => number} [a.now]
 */
export function createHeldBindings({ maxPerCircle = HELD_BINDINGS_PER_CIRCLE, maxAgeMs = HELD_BINDING_MAX_AGE_MS, now = () => Date.now() } = {}) {
  const held = new Map();      // circleId → Map<hash, { statement, at }> (insertion order = oldest first)
  const running = new Map();   // circleId → the retry in flight
  const again = new Set();     // circles whose membership changed during a retry: one more pass after it

  const fresh = (circleId) => {
    const m = held.get(circleId);
    if (!m) return null;
    for (const [h, e] of m) if (now() - e.at >= maxAgeMs) m.delete(h);
    if (!m.size) { held.delete(circleId); return null; }
    return m;
  };

  /**
   * Keep a statement the ingest refused, when the refusal was its binding only. Answers whether it is held.
   * @param {string} circleId
   * @param {object} statement
   * @param {{ok?: boolean, reason?: string}|null} res  the ingest's answer
   */
  function keep(circleId, statement, res) {
    if (typeof circleId !== 'string' || !circleId || res?.ok !== false || res.reason !== HELD_BINDING_REASON) return false;
    const hash = statement?.body?.hash;
    if (typeof hash !== 'string' || !hash || !statement?.sig) return false;
    const m = held.get(circleId) ?? held.set(circleId, new Map()).get(circleId);
    if (m.has(hash)) return true;
    m.set(hash, { statement, at: now() });
    while (m.size > Math.max(1, maxPerCircle)) m.delete(m.keys().next().value);
    return true;
  }

  /**
   * Ingest the circle's held statements again (after its membership changed). One pass at a time per circle; a change
   * during a pass asks for one more. A statement leaves the hold when it lands, or when it is refused for any other
   * reason; still unbound, it stays (its age still counts from when it was first held).
   * @param {string} circleId
   * @param {(circleId: string, statement: object) => Promise<{ok?: boolean, reason?: string}>} ingest
   * @returns {Promise<number>} how many landed
   */
  function retry(circleId, ingest) {
    if (!fresh(circleId) || typeof ingest !== 'function') return Promise.resolve(0);
    if (running.has(circleId)) { again.add(circleId); return running.get(circleId); }
    // marked running BEFORE the first ingest is called: an ingest that asks again at once joins this pass
    const run = Promise.resolve().then(async () => {
      let landed = 0;
      do {
        again.delete(circleId);
        const m = fresh(circleId);
        if (!m) break;
        for (const [hash, e] of [...m]) {
          let res = null;
          try { res = await ingest(circleId, e.statement); } catch { res = null; }
          if (res?.ok) { m.delete(hash); landed += 1; continue; }
          if (res?.reason !== HELD_BINDING_REASON) m.delete(hash);
        }
        if (!m.size) held.delete(circleId);
      } while (again.has(circleId));
      return landed;
    }).finally(() => { running.delete(circleId); });
    running.set(circleId, run);
    return run;
  }

  return {
    keep,
    retry,
    /** How many statements are held for a circle now. */
    size(circleId) { return fresh(circleId)?.size ?? 0; },
  };
}
