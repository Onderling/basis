/**
 * A PERSONA'S NKN CLIENT FOLLOWS THE ONE READER (decision 2026-12-03, "NKN per persona, switched on by the person").
 *
 * `refresh()` reads the person's choices and asks `isNknOnForPersona`: on → the client is started (once), off → it is
 * stopped. While a period keeps it on, a timer looks again when that period ends, so an hour's NKN stops after the hour
 * with no one touching it. Choices not known yet (read before the content key: null) change nothing. A start that
 * fails leaves it not running; the next look tries again.
 *
 * The agent owns the client and hands `start` / `stop`; this decides only WHEN. One per persona.
 */
import { isNknOnForPersona } from './nknSwitch.js';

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
 */
export function followNkn({ personaId, read, start, stop, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) } = {}) {
  let running = false;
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
    if (verdict.on && !running) {
      try { await start(); running = true; } catch { running = false; }
    } else if (!verdict.on && running) {
      running = false;
      try { await stop(); } catch { /* stopped as far as this goes */ }
    }
    if (verdict.on && verdict.until !== null && !ended) {
      timer = setTimer(() => refresh(), Math.min(Math.max(0, verdict.until - t), MAX_WAIT_MS));
    }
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
  // one look at a time: two at once could each make a follower for a new persona
  function refresh() {
    chain = chain.then(lookAll, lookAll);
    return chain;
  }
  async function lookAll() {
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
    await chain.catch(() => {});
    const all = [...followers.values()];
    followers.clear();
    await Promise.all(all.map((e) => e.f.stop()));
  }
  return { refresh, stop, running: () => [...followers].filter(([, e]) => e.f.running()).map(([pid]) => pid) };
}
