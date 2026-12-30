/**
 * basis v2 — the two ways a message is GIVEN UP ON, and what the bubble should say when it happens.
 *
 * Two different facts, deliberately reported by two hooks:
 *
 *   • `onHoldDropped`  — it never left this device. The local hold queue kept it for a peer that never
 *                        came back, hit its TTL or a cap, and let it go.
 *   • `onUndelivered`  — it DID leave. It waited at the relay, and the relay's TTL or a cap ended it.
 *
 * They do NOT end at the same state (docs/decisions.md 2026-07-29, its addition of 2026-11-26). Only the first is
 * this device's own knowledge, so only it lands on `failed`. The second is the relay's word: the bubble keeps its
 * rung and the delivery map holds a side fact (`setRelayGaveUp`) that the shared presentation turns into a retry
 * hint beside it; a later real receipt clears the hint.
 *
 * And their twin, the good news: `onHeldSent` — a message the hold queue kept went out after all (a flush sent it).
 * A bubble waiting on that hold ("this persona has no connection yet") moves on to `maybe-received`, the state any
 * message that left this device rests in; without it, a wait would be shown for ever after the message had gone.
 *
 * ── Why this is shared code and not two lines in each shell ──────────────────────────────────────────
 * It WAS two lines in one shell. Mobile consumed both hooks from 2026-07-31; web consumed neither, so on
 * web a message the system had given up on kept its optimistic state indefinitely. Nobody noticed because
 * nothing fails when a report has no listener — the message simply keeps looking fine.
 *
 * That is the repo's most-repeated defect (invariant 2: an empty grep on the other shell is a FINDING),
 * and it matters more here than usual: web is the surface we are shipping first, so the shell that could
 * not say what happened to your message was the one people were going to use.
 *
 * The shells inject their delivery map and their logger; the rule lives once.
 */

import { HOLD_LET_GO } from './deliveryState.js';

/** The state a message this device itself let go of lands in. Terminal, and the bubble renders it with a retry. */
const GAVE_UP = 'failed';
/** The state a held message lands in once it has gone out: it left this device; nobody has told us more. */
const LEFT = 'maybe-received';

/**
 * Build the two give-up consumers over a delivery-state map.
 *
 * @param {object} a
 * @param {{set: (msgId: string, state: string) => void, get?: (msgId: string) => (string|null),
 *   setRelayGaveUp?: (msgId: string, reason: string|null) => void}} a.deliveryMap
 * @param {(message: string) => void} [a.onWarn]  defaults to console.warn
 * @returns {{onHoldDropped: Function, onUndelivered: Function, onHeldSent: Function}}
 */
export function makeGiveUpConsumers({ deliveryMap, onWarn = null } = {}) {
  const warn = typeof onWarn === 'function' ? onWarn : (m) => console.warn(m);

  /** Mark, then report. The mark is what the person sees; the log is for us. */
  const giveUp = (msgId, line, reason = null) => {
    if (!msgId) return;
    // A map that throws must not take the reporting path down with it — the warn below is then the only
    // record that anything happened, which is exactly when it is most needed.
    try { deliveryMap?.set?.(msgId, GAVE_UP, reason ? { reason } : undefined); } catch { /* reported below regardless */ }
    warn(line);
  };

  return {
    /** It never left this device. */
    onHoldDropped: ({ msgId, reason, addr, ageMs } = {}) => giveUp(
      msgId,
      `[delivery] gave up on ${String(msgId)} → ${String(addr ?? '?').slice(0, 16)}… `
      + `(${reason}${Number.isFinite(ageMs) ? `, held ${Math.round(ageMs / 1000)}s` : ''})`,
      reason === 'peer-unreachable' ? null : HOLD_LET_GO,   // an address given up on: told again when it shows life
    ),

    /** It was held, and has now gone out. Only a message the map knows (a bubble) moves; a control send has none. */
    onHeldSent: ({ msgId } = {}) => {
      if (!msgId) return;
      try { if (deliveryMap?.get?.(msgId) != null) deliveryMap.set(msgId, LEFT); } catch { /* the message went regardless */ }
    },

    /**
     * It left, waited at the relay, and the relay gave up. The line says WHAT was lost: a message the delivery map
     * knows is a person's own (a bubble); anything else is lane traffic (a statement, a receipt) that catch-up can bring
     * again. With the kind and the recipient's first characters, from the transport's own memory of its send.
     */
    onUndelivered: ({ msgId, reason, to = null, subtype = null } = {}) => {
      if (!msgId) return;
      let bubble = false;
      try { bubble = deliveryMap?.get?.(msgId) != null; } catch { bubble = false; }
      // The relay's word, not this device's knowledge (docs/decisions.md 2026-07-29, its addition of 2026-11-26): it
      // never sets `failed` and never moves the ladder. A bubble keeps its rung and gets the retry hint beside it.
      if (bubble) { try { deliveryMap.setRelayGaveUp?.(msgId, reason ?? 'unknown'); } catch { /* reported below regardless */ } }
      warn(
        `[delivery] relay gave up on ${String(msgId)} (${reason ?? 'unknown'}) · ${bubble ? 'bubble' : 'control'}`
        + `${subtype ? ` · ${subtype}` : ''}${to ? ` → ${String(to).slice(0, 8)}…` : ''}`,
      );
    },
  };
}
