/**
 * A PERSONA'S NKN CLIENT FOLLOWS THE ONE READER (decision 2026-12-03, "NKN per persona, switched on by the person").
 *
 * `refresh()` reads the person's choices and asks `isNknOnForPersona`: on → the client is started (once), off → it is
 * stopped. While a period keeps it on, a timer looks again when that period ends, so an hour's NKN stops after the hour
 * with no one touching it. Choices not known yet (read before the content key: null) change nothing. A start that
 * fails leaves it not running and is tried again by itself after a wait that doubles up to a ceiling (NKN down at boot
 * with "always" on must not stay closed until an unrelated look); a success, an off or the end clears the retry.
 *
 * The agent owns the client and hands `start` / `stop`; this decides only WHEN. One per persona.
 */
import { isNknOnForPersona } from './nknSwitch.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The first wait before a failed NKN start is tried again; each further failure doubles it, up to the ceiling. */
export const NKN_START_RETRY_MS = param({ key: 'nkn.startRetryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 5_000 });
export const NKN_START_RETRY_MAX_MS = param({ key: 'nkn.startRetryMaxMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 300_000 });

// a timer never waits longer than this (setTimeout's limit is about 24.8 days); a longer period is looked at again then
const MAX_WAIT_MS = 24 * 24 * 3600_000;

/**
 * @param {object} a
 * @param {string} a.personaId
 * @param {() => Promise<object|null>} a.read      the stored choices (`sealedNknChoiceStore().read`)
 * @param {() => Promise<void>} a.start            open the persona's client
 * @param {() => Promise<void>} a.stop             close it
 * @param {() => number} [a.now]
 * @param {(fn: Function, ms: number) => any} [a.setTimer]
 * @param {(t: any) => void} [a.clearTimer]
 * @param {number} [a.retryMs]     the first wait after a failed start
 * @param {number} [a.retryMaxMs]  the longest wait
 */
export function followNkn({ personaId, read, start, stop, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t), retryMs = NKN_START_RETRY_MS, retryMaxMs = NKN_START_RETRY_MAX_MS } = {}) {
  let running = false;
  let nextRetryMs = retryMs;
  let timer = null;
  let ended = false;
  let chain = Promise.resolve();
  const clear = () => { if (timer !== null) { try { clearTimer(timer); } catch { /* defensive */ } timer = null; } };

  async function look() {
    if (ended) return;
    const choices = await read().catch(() => null);
    if (choices === null || choices === undefined) return;   // not known yet: change nothing
    const t = now();
    const verdict = isNknOnForPersona({ personaId, choices, now: t });
    clear();
    let retryIn = null;
    if (verdict.on && !running) {
      try { await start(); running = true; nextRetryMs = retryMs; } catch {
        running = false;
        retryIn = nextRetryMs;
        nextRetryMs = Math.min(nextRetryMs * 2, retryMaxMs);
      }
    } else if (!verdict.on) {
      nextRetryMs = retryMs;
      if (running) {
        running = false;
        try { await stop(); } catch { /* stopped as far as this goes */ }
      }
    }
    if (ended || !verdict.on) return;
    // the next look: a retry after a failed start, or the end of the period that keeps it on, whichever comes first
    const untilIn = verdict.until !== null ? Math.max(0, verdict.until - t) : null;
    const waits = [retryIn, untilIn].filter((x) => x !== null);
    if (waits.length) timer = setTimer(() => refresh(), Math.min(...waits, MAX_WAIT_MS));
  }

  /** Look again now (after a choice changed, at start, when the content key arrives). Calls run one after another. */
  function refresh() {
    chain = chain.then(look, look);
    return chain;
  }

  /** The end (the agent stops): the client stopped, no timer left. */
  async function stopAll() {
    ended = true;
    clear();
    await chain.catch(() => {});
    if (running) { running = false; try { await stop(); } catch { /* defensive */ } }
  }

  return { refresh, stop: stopAll, running: () => running };
}

/**
 * WHICH CLIENT a persona's NKN is: the ONE chooser for both shapes. The primary persona is the agent's main identity, so
 * its NKN is the router's slot (`peer.connect` / `peer.disconnect`; its sends take the router); every other persona opens
 * a client of its own (`peer.personas.add` / `remove`). Both at the persona's own seed (from its secret, `seedOf`): no
 * seed yet → no start (never a client nkn-sdk makes up, never one from a key).
 * @param {{sa: object, pid: string, primaryId: string, rt: object, seedOf: (rt: object) => any, nknLib: object, onPeerMessage?: Function}} a
 * @returns {{start: () => Promise<void>, stop: () => Promise<void>}}
 */
export function nknClientFor({ sa, pid, primaryId, rt, seedOf, nknLib, onPeerMessage = undefined }) {
  const router = pid === primaryId;
  return {
    async start() {
      const seed = seedOf(rt);
      if (!seed) throw new Error(`nkn: persona ${pid} has no NKN seed yet`);
      if (router) await sa.peer.connect({ nknLib, nknSeed: seed, ...(onPeerMessage ? { onPeerMessage } : {}) });
      else await sa.peer.personas.add(rt.chatId, { seed, nknLib });
    },
    async stop() {
      if (router) await sa.peer.disconnect();
      else await sa.peer.personas.remove(rt.chatId.pubKey);
    },
  };
}

/**
 * EVERY PERSONA ON THIS DEVICE FOLLOWS THE READER: one `followNkn` per persona, made the first time it is seen, stopped
 * when the persona is gone or its root moved (`versionOf`: the root's epoch; the seed, and so the address, follow it:
 * the new client opens at the new address, the old one closes). `refresh()` looks again for all (at connect, when the content key arrives, after a choice
 * or a persona changed); `stop()` ends them all.
 * @param {{personas: () => Array<[string, object]>, read: () => Promise<object|null>, clientFor: (pid: string, rt: object) => {start: Function, stop: Function}, now?: () => number, setTimer?: Function, clearTimer?: Function}} a
 */
export function followNknPersonas({ personas, read, clientFor, versionOf = () => null, now, setTimer, clearTimer }) {
  const followers = new Map();   // pid → { rt, version, f }
  let chain = Promise.resolve();
  let ended = false;   // after stop() a late look (a content key, a moved root) opens nothing
  // one look at a time: two at once could each make a follower for a new persona
  function refresh() {
    chain = chain.then(lookAll, lookAll);
    return chain;
  }
  async function lookAll() {
    if (ended) return;
    const present = new Map(personas());
    for (const [pid, e] of [...followers]) {
      const rt = present.get(pid);
      if (rt === e.rt && versionOf(rt) === e.version) continue;
      followers.delete(pid);
      await e.f.stop();              // gone, a new runtime under the same id, or its root moved: the old client closes
    }
    for (const [pid, rt] of present) {
      if (!followers.has(pid)) {
        const { start, stop } = clientFor(pid, rt);
        followers.set(pid, { rt, version: versionOf(rt), f: followNkn({ personaId: pid, read, start, stop, ...(now ? { now } : {}), ...(setTimer ? { setTimer } : {}), ...(clearTimer ? { clearTimer } : {}) }) });
      }
    }
    await Promise.all([...followers.values()].map((e) => e.f.refresh()));
  }
  async function stop() {
    ended = true;
    await chain.catch(() => {});
    const all = [...followers.values()];
    followers.clear();
    await Promise.all(all.map((e) => e.f.stop()));
  }
  return { refresh, stop, running: () => [...followers].filter(([, e]) => e.f.running()).map(([pid]) => pid) };
}
