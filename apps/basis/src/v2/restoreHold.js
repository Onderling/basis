/**
 * restoreHold — a restored device does not sign as an address that already has history until it holds that history.
 *
 * A restored device re-derives the person's address keys from the phrase. Every statement it signs in a circle is
 * chained to that address's previous statement (its `parentHash`), as this device's own log knows it. Before the
 * history came back, the log knows nothing, so the statement chains from nothing (or from an old head) — and the
 * address then has two statements off one parent: the fork every member's device answers by distrusting the address
 * ("your key signed two different versions of your history"). That is what the walks of 2026-11-29/30 left behind on
 * the phone (the restore listed 0 entries, the retire signed anyway).
 *
 * So the device HOLDS: while it is restored and no history read has ANSWERED, nothing is signed as an address the
 * registry says had history in that circle before the restore. The answer has three outcomes, and only two lift:
 *   - `read`  — the pod gave the history back, its tail included: sign, from the real heads;
 *   - `empty` — the pod answered and holds no mirror: sign;
 *   - `failed` — the read threw, or the pod's head is there while its log listed nothing: keep holding, read again.
 * A circle this device founded or joined after the restore has no earlier history: it is never held.
 *
 * The hold says why and what lifts it (signing in to the pod, coming back online); it never drops a person's act in
 * silence — what was held is tried again when it lifts (`onLift`). More ways to lift it (the catch-up answer from the
 * other members, an explicit choice) are one more `lift(reason)` call each.
 */

/** The code an act answers with while the hold is on; the shells word it (`circle.history_hold.*`). */
export const HISTORY_LOADING = 'history-loading';

/** The answers that lift the hold. */
const LIFTING = new Set(['read', 'empty']);

/**
 * @param {object} o
 * @param {boolean} o.held  this device was restored and no answer has lifted the hold yet (a mark from an earlier start)
 * @param {(circleId: string) => Promise<boolean>} o.hadHistory  whether the self's address in this circle had history
 *        before the restore (the registry's membership, dated before it). Unknown → true: holding is the safe side.
 * @param {{info?: Function}} [o.logger]
 */
export function createRestoreHold({ held = false, hadHistory = async () => true, logger = console } = {}) {
  let on = held === true;
  let lastAnswer = null;
  let liftedBy = on ? null : 'not-restored';
  const listeners = new Set();
  let waiters = [];

  function lift(reason) {
    if (!on) return false;
    on = false;
    liftedBy = String(reason || 'lifted');
    logger.info?.(`[restore-hold] lifted: ${liftedBy}`);
    const w = waiters; waiters = [];
    for (const resolve of w) resolve(true);
    for (const cb of listeners) { try { Promise.resolve(cb(liftedBy)).catch(() => {}); } catch { /* a listener never wedges the lift */ } }
    return true;
  }

  return {
    /** The history read's answer: `read` / `empty` lift the hold; `failed` (or anything else) keeps it. */
    answer(outcome) {
      lastAnswer = outcome;
      if (LIFTING.has(outcome)) return lift(`answer:${outcome}`);
      if (on) logger.info?.(`[restore-hold] still held: the history read answered ${outcome}`);
      return false;
    },
    /** One more way the hold lifts (a later catch-up answer, a choice): named, so the log says which. */
    lift,
    /** Whether a statement may be chained as this device's self in `circleId` now. */
    async mayChain(circleId) {
      if (!on) return true;
      try { return !(await hadHistory(circleId)); } catch { return false; }
    },
    /** The circles of `circleIds` that are held now. */
    async heldOf(circleIds) {
      if (!on) return [];
      const out = [];
      for (const c of circleIds ?? []) if (!(await this.mayChain(c))) out.push(c);
      return out;
    },
    /** Resolves true when the hold lifts, false after `ms` (never rejects). */
    whenLifted(ms = 0) {
      if (!on) return Promise.resolve(true);
      return new Promise((resolve) => {
        waiters.push(resolve);
        if (ms > 0) {
          const t = setTimeout(() => { waiters = waiters.filter((w) => w !== resolve); resolve(false); }, ms);
          t?.unref?.();
        }
      });
    },
    /** Called with the reason when the hold lifts: what was held is tried again there. */
    onLift(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    status() { return { held: on, answer: lastAnswer, liftedBy }; },
  };
}
