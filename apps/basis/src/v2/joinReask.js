/**
 * A JOIN WHOSE ADMIN DID NOT ANSWER IS ASKED AGAIN, BY THE JOINER'S DEVICE ITSELF.
 *
 * A joiner's redeem goes to the one admin the invite names. When no answer comes (her device was off, or her answer was
 * lost on the way), the admin may already count the joiner in while the joiner holds nothing of the circle. Nobody else
 * may answer for her: only an admin admits. Until 2026-12-31 the joiner then only read "try again later", and only a
 * second tap by the person joined them.
 *
 * So the device asks again on its own, with a growing wait (`JOIN_REASK_FIRST_MS`, doubled up to `JOIN_REASK_MAX_MS`),
 * until the invite ends (its `expiresAt`; an invite that names none: `JOIN_REASK_HORIZON_MS`). The admin answers a
 * repeat by the same joiner, with the same code, as a repeat: the join she already signed rides back with it
 * (groupRedeem.js), and no new admission is written. What is asked again is the person's own join, as they asked it
 * (joinGroupState.js `finalSubmit`). It ends when a try joins, when a try is refused for any other reason than the
 * admin's silence, or when the person's own try joins first (`cancel`).
 *
 * Kept for this run of the app only: a restart forgets it, and the person's own try still works as before.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The first wait before a join the admin did not answer is asked again. */
export const JOIN_REASK_FIRST_MS = param({ key: 'join.reask.firstMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });
/** The longest wait between two asks: each wait doubles up to this. */
export const JOIN_REASK_MAX_MS = param({ key: 'join.reask.maxMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 15 * 60_000 });
/** How long a join is asked again when its invite names no end. */
export const JOIN_REASK_HORIZON_MS = param({ key: 'join.reask.horizonMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 24 * 60 * 60_000 });

/** What a try says: joined or refused for good (`done`), or the admin was silent again (`again`). */
export const REASK = Object.freeze({ DONE: 'done', AGAIN: 'again' });

/**
 * @param {object} [a]
 * @param {() => number} [a.now]
 * @param {number} [a.firstMs]
 * @param {number} [a.maxMs]
 * @param {number} [a.horizonMs]
 * @param {{info?: Function, warn?: Function}} [a.logger]
 */
export function createJoinReask({
  now = Date.now, firstMs = Number(JOIN_REASK_FIRST_MS), maxMs = Number(JOIN_REASK_MAX_MS),
  horizonMs = Number(JOIN_REASK_HORIZON_MS), logger = console,
} = {}) {
  const pending = new Map();   // key → { run, until, delay, timer, running }
  const schedule = (key, p) => {
    const wait = Math.max(0, Math.min(p.delay, p.until - now()));
    p.timer = setTimeout(() => { tick(key).catch(() => { /* one try; the next is scheduled or it ended */ }); }, wait);
    p.timer?.unref?.();   // never what keeps a node process alive
  };
  const tick = async (key) => {
    const p = pending.get(key);
    if (!p) return;
    if (now() > p.until) { pending.delete(key); logger.info?.(`[join-reask] ${key.slice(0, 16)}: the invite ended, no more asks`); return; }
    p.running = true;
    let said = REASK.AGAIN;
    try { said = (await p.run()) ?? REASK.AGAIN; } catch { said = REASK.AGAIN; }
    p.running = false;
    if (pending.get(key) !== p) return;   // cancelled (or kept anew) while the try ran
    if (said === REASK.DONE || now() >= p.until) { pending.delete(key); return; }
    p.delay = Math.min(p.delay * 2, maxMs);
    schedule(key, p);
  };
  return {
    /**
     * Ask this join again later. A join already kept for the key keeps its wait and takes the newer `run`.
     * @param {string} key   one join: the circle, the code, the persona
     * @param {() => Promise<'done'|'again'>} run   one try
     * @param {{until?: number|null}} [o]   when the invite ends
     * @returns {boolean} kept (false: no key, no run, or the invite ended already)
     */
    keep(key, run, { until = null } = {}) {
      if (typeof key !== 'string' || !key || typeof run !== 'function') return false;
      const end = Number.isFinite(until) ? until : now() + horizonMs;
      if (end <= now()) return false;
      const had = pending.get(key);
      if (had) { had.run = run; had.until = end; return true; }
      const p = { run, until: end, delay: firstMs, timer: null, running: false };
      pending.set(key, p);
      schedule(key, p);
      return true;
    },
    /** The person's own try joined first (or they gave up): no more asks for this join. */
    cancel(key) {
      const p = pending.get(key);
      if (!p) return;
      try { clearTimeout(p.timer); } catch { /* gone */ }
      pending.delete(key);
    },
    has: (key) => pending.has(key),
    size: () => pending.size,
    /** Stop every ask (the agent stops). */
    stop() { for (const k of [...pending.keys()]) this.cancel(k); },
  };
}

/** The one key a join is kept under: the circle, the code, the persona it is joined as. */
export const joinReaskKey = (invite, persona = null) =>
  (typeof invite?.groupId === 'string' && invite.groupId && typeof invite?.code === 'string' && invite.code
    ? `${invite.groupId}|${invite.code}|${typeof persona === 'string' && persona ? persona : 'default'}` : null);
