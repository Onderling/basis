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
