/**
 * stepUp — a request that waits for the person's yes: a screen's, asked in their private chat with the household bot,
 * and a connected program's, asked as a card in their own "+" on the device that took the call.
 *
 * What admits people, removes them or changes what they may do (the ops declaring `stepUp: 'private-door'`) reaches the
 * admin's screen, but a screen's call does not run it: the door's call holds it here and asks in the person's private
 * chat ("Scherm 'laptop' wil Bert uit het huishouden halen. Ja / Nee"). The yes runs it as the person; no, a newer
 * request, or no answer within ten minutes drops it. The screen is told either way, by outcome only — the words are
 * the screen's own (the answer itself, an invite link say, is said in the private chat, not on the screen).
 *
 * One request per (person, asker), held in memory: the bot asks as one asker (its private chat holds one question at a
 * time), a program as its own key. An answer looks only under the asker it names, so a /bevestig in the bot chat never
 * answers a program's card, nor a card the bot's question. A restart drops a pending request (the asker then hears
 * nothing more, or `expired` where its door says so), which is the safe side of "no answer drops it".
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long a request waits for the yes. */
export const STEP_UP_TTL_MS = param({ key: 'assistant.stepUpTtlMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60 * 1000 });

/** The peer-message subtype an asker hears its request's outcome as: `{outcome, op}`. */
export const STEP_UP_SUBTYPE = 'step-up';
/** What can become of a held request (on a screen each a `circle.connectScreen.stepup_<outcome>` line). */
export const STEP_UP_OUTCOMES = Object.freeze(['done', 'declined', 'expired', 'replaced', 'failed']);

/** What can become of a request on the screen's side alone: no word from the bot within its own ten minutes. */
export const STEP_UP_UNANSWERED = 'unanswered';

// a request's id: four characters a person can compare at a glance (no 0/O, 1/I)
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = () => { const b = new Uint8Array(4); globalThis.crypto.getRandomValues(b); return [...b].map((x) => ID_ALPHABET[x % ID_ALPHABET.length]).join(''); };

/** The asker the household bot's questions are held under: its private chat, one question at a time. */
export const STEP_UP_PRIVATE_CHAT = 'private-chat';

/**
 * @param {object} a
 * @param {(person: string, q: {text: string, buttons: Array<{id: string, label: string}>}) => Promise<{ok: boolean}>} a.ask
 *   the question, to the person's door for that asker
 * @param {(viewPubKey: string, o: {outcome: string, op?: string}, req: object) => Promise<void>|void} a.tell  tells whoever asked
 * @param {() => number} [a.now]
 * @param {(fn: Function, ms: number) => any} [a.setTimer]
 * @param {() => string} [a.makeId]
 */
export function createStepUp({ ask, tell, now = Date.now, makeId = newId, setTimer = (fn, ms) => { const h = setTimeout(fn, ms); h?.unref?.(); return h; } }) {
  const pending = new Map();   // (person, asker) → { id, app, op, args, viewPubKey, until, timer }
  const gone = new Map();      // (person, asker) → Map(id → 'replaced' | 'expired'): a late tap on an old question is told why
  const keyOf = (person, asker) => `${person}\u0000${asker ?? STEP_UP_PRIVATE_CHAT}`;
  // never awaited: a screen that does not greet back must not hold the person's reply (the 23 s handshake ladder)
  // the request itself rides third (its id and asker), for a door that closes its own card; the wire carries `{outcome, op}` only
  const told = (req, outcome) => { Promise.resolve().then(() => tell?.(req.viewPubKey, { outcome, op: req.op }, req)).catch(() => { /* the asker hears nothing; the person sees the door */ }); };
  const forget = (key, req, why) => {
    const m = gone.get(key) ?? new Map();
    m.set(req.id, why);
    while (m.size > 8) m.delete(m.keys().next().value);
    gone.set(key, m);
  };
  const drop = (key) => { const req = pending.get(key); if (req) { clearTimeout(req.timer); pending.delete(key); } return req ?? null; };

  return {
    /**
     * Hold a request and ask; `question(id)` words it with the request's id (its buttons carry it). A newer request
     * of the same asker replaces the one before, whose asker is told.
     * @returns {Promise<{ok: boolean, id?: string, reason?: string}>}
     */
    async hold(person, { app = 'assistant', op, args, viewPubKey, asker = STEP_UP_PRIVATE_CHAT }, question) {
      const key = keyOf(person, asker);
      const before = drop(key);
      if (before) { forget(key, before, 'replaced'); await told(before, 'replaced'); }
      let id = makeId();
      while (gone.get(key)?.has(id)) id = makeId();
      const req = { id, person, app, op, args: { ...(args ?? {}) }, viewPubKey, asker, until: now() + STEP_UP_TTL_MS, timer: null };
      req.timer = setTimer(() => { if (pending.get(key) === req) { pending.delete(key); forget(key, req, 'expired'); told(req, 'expired'); } }, STEP_UP_TTL_MS);
      pending.set(key, req);
      const asked = await ask(person, typeof question === 'function' ? question(id) : question, { asker });
      if (!asked?.ok) { drop(key); return { ok: false, reason: asked?.reason ?? 'not-reachable' }; }
      return { ok: true, id };
    },

    /**
     * The person's answer to the request with this id, from that asker's door only (`isPrivate`: the bot's private
     * chat, or the own "+" of the device holding it). `{ok: true, req}` for a yes the caller now runs (and then reports
     * with `done`), `{ok: true, declined: true}` for a no, or `{ok: false, reason}` (not-private, no-id, replaced,
     * expired, nothing-pending). An answer that names another request, or another asker's, runs nothing and leaves the
     * waiting one waiting.
     */
    async answer(person, yes, id, { isPrivate = false, asker = STEP_UP_PRIVATE_CHAT } = {}) {
      if (!isPrivate) return { ok: false, reason: 'not-private' };
      const want = String(id ?? '').trim().toUpperCase();
      if (!want) return { ok: false, reason: 'no-id' };
      const key = keyOf(person, asker);
      const req = pending.get(key);
      if (!req || req.id !== want) return { ok: false, reason: gone.get(key)?.get(want) ?? 'nothing-pending' };
      drop(key);
      if (now() > req.until) { forget(key, req, 'expired'); await told(req, 'expired'); return { ok: false, reason: 'expired' }; }
      if (!yes) { await told(req, 'declined'); return { ok: true, declined: true }; }
      return { ok: true, req };
    },
    /** The outcome of a request the caller ran after the yes. */
    done: (req, ok) => told(req, ok ? 'done' : 'failed'),
  };
}
