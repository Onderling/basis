/**
 * OfferingAsks — questions members of my circles put to me about what I offer: `offering-ask` rows on the person's
 * OWN-DEVICES store, beside the message requests and built the same way (one module holding rows the door hands it).
 *
 * Why the own store and not the circle's: a circle's store syncs to every member, so a row there would show all of
 * them that Ann asked Bram. One row per question, written AS the self it is for, so it rides that self's own-devices
 * lane only. Accept, answer and decline are state ON that row; nothing here writes to a circle (no task, no post, no
 * roster field) and nothing here sends anything.
 *
 * The row id comes from (the self, the circle, who asked, the asker's own id for the question), so the person's phone
 * and box write the SAME row and a repeat is that row. At most ONE open question per member per offering: a second
 * one updates the first row. A question after a closed one is a new row.
 *
 * THE OTHER SIDE, what this person asked someone else, is a row of the same type with `to` on it: the address in that
 * circle the question was sent to. An answer is taken only when such a row is open and comes from that address; taking
 * it closes the row. It is a row and not a list in memory, so it holds after a restart and on the person's other device.
 *
 * What decides that a question MAY be kept (is the sender a member of that circle, is the offering shown and may it be
 * asked about) is not here: this module keeps what it is handed, by basis's `offeringAskTurn.js` behind the contact door.
 */

import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { OFFERING_ASK_STATES } from '@onderling/item-types';

/** How much of a question's text, and of an answer's, is kept. */
export const OFFERING_ASK_TEXT_MAX_BYTES = param({ key: 'pinboard.offeringAskTextMaxBytes', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2000 });
/** An offering is named by its key: the first characters of its text (`offeringKeyFor`). */
export const OFFERING_ASK_KEY_LENGTH = 40;

/** What the person can do with a question, and the state each leaves it in ('decline' is quiet; 'decline-told' is told to who asked). */
export const OFFERING_ASK_VERDICTS = Object.freeze({ accept: 'accepted', answer: 'answered', 'decline-told': 'declined', decline: 'declined' });

const ASK = 'offering-ask';
const bytesOf = (s) => new TextEncoder().encode(String(s ?? '')).length;
/** The longest prefix of `s` within `max` bytes, never cutting a character in two. */
const cutTo = (s, max) => {
  if (bytesOf(s) <= max) return s;
  let out = ''; let n = 0;
  for (const ch of s) { const b = bytesOf(ch); if (n + b > max) break; out += ch; n += b; }
  return out;
};
/** Plain text: control characters out (a line break stays a space), trimmed, cut to the bound. */
// eslint-disable-next-line no-control-regex
const plain = (s) => cutTo(String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(), OFFERING_ASK_TEXT_MAX_BYTES);
const named = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

/** A row as the module returns it. */
function view(row) {
  return {
    id: row.id, self: row.self, from: row.from, circleId: row.circleId, offering: row.offering, askId: row.askId,
    text: row.text ?? '', askedAt: row.askedAt ?? null,
    state: OFFERING_ASK_STATES.includes(row.state) ? row.state : 'open',
    ...(typeof row.answer === 'string' ? { answer: row.answer } : {}),
    ...(Number.isFinite(row.decidedAt) ? { decidedAt: row.decidedAt } : {}),
  };
}

/**
 * @param {object} [args]
 * @param {() => Promise<object>|object} args.store  the own-devices store (the contact book's, `contacts.ownStore`)
 * @param {(persona: string|null) => ({id: string, writer: string}|null)} [args.selfFor]  which self a persona names;
 *   null when this device does not hold that self
 * @param {() => number} [args.now]
 */
export function createOfferingAsks({ store, selfFor = null, now = Date.now } = {}) {
  if (typeof store !== 'function') throw new TypeError('offering asks: store required (the own-devices store)');
  const getStore = async () => store();
  const self = (persona) => (typeof selfFor === 'function' ? selfFor(persona ?? null) : { id: 'default', writer: 'me' });
  const allRows = async () => (await (await getStore()).listByType?.(ASK)) ?? [];
  const rowsOf = async (selfId) => (await allRows()).filter((r) => r?.self === selfId && !r.to);    // asked OF this self
  const sentOf = async (selfId) => (await allRows()).filter((r) => r?.self === selfId && !!r.to);   // asked BY this self
  const sentView = (row) => ({ ...view(row), to: row.to });
  const askRowId = (selfId, circleId, from, askId) => `${ASK}:${selfId}:${circleId}:${from}:${askId}`;

  // ONE WRITE AT A TIME PER SELF (a keep reads the self's open questions first)
  const turnsOf = new Map();
  const inTurn = (key, fn) => {
    const run = (turnsOf.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
    const settled = run.catch(() => {});
    turnsOf.set(key, settled);
    settled.then(() => { if (turnsOf.get(key) === settled) turnsOf.delete(key); });
    return run;
  };

  /**
   * Can a question for this self, or one by it, be kept on this device now: is the self held here, does the store open?
   * Asked before something is decided on the strength of a row that is not written yet.
   */
  async function ready({ persona = null } = {}) {
    const me = self(persona);
    if (!me) return false;
    try { await rowsOf(me.id); return true; } catch { return false; }
  }

  /**
   * Keep one question for this self. Whether it may be kept is the caller's to have checked.
   * @returns {Promise<{kept: true, ask: object} | {kept: false, reason: string}>}
   */
  async function keep({ from, circleId, offering, askId, text = '', ts = null, persona = null } = {}) {
    const who = named(from); const circle = named(circleId); const what = named(offering); const qid = named(askId);
    if (!who) return { kept: false, reason: 'no-sender' };
    if (!circle) return { kept: false, reason: 'no-circle' };
    if (!what) return { kept: false, reason: 'no-offering' };
    if (!qid) return { kept: false, reason: 'no-id' };
    const me = self(persona);
    if (!me) return { kept: false, reason: 'no-self' };
    const key = what.slice(0, OFFERING_ASK_KEY_LENGTH);
    const askedAt = Number.isFinite(ts) ? ts : now();
    return inTurn(me.id, async () => {
      const mine = await rowsOf(me.id);
      const id = askRowId(me.id, circle, who, qid);
      // the same question again is its own row; else an OPEN question of this member on this offering is the one updated
      const before = mine.find((r) => r.id === id)
        ?? mine.find((r) => r.state === 'open' && r.from === who && r.circleId === circle && r.offering === key)
        ?? null;
      if (before && before.state !== 'open') return { kept: true, ask: view(before) };   // answered already: left as it is
      // an earlier question that arrives late does not put its words back over the newer one
      if (before && before.askId !== qid && (before.askedAt ?? 0) > askedAt) return { kept: true, ask: view(before) };
      const row = await (await getStore()).put({
        ...(before ? { createdAt: before.createdAt, createdBy: before.createdBy } : {}),
        type: ASK, id: before?.id ?? id, self: me.id, from: who, circleId: circle, offering: key, askId: qid,
        text: plain(text), askedAt, state: 'open',
      }, { by: me.writer });
      return { kept: true, ask: view(row) };
    });
  }

  /** This self's questions: the open ones first, then the newest. */
  async function list({ persona = null, state = null } = {}) {
    const me = self(persona);
    if (!me) return [];
    return (await rowsOf(me.id)).map(view)
      .filter((a) => !state || a.state === state)
      .sort((a, b) => ((a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1)) || ((b.askedAt ?? 0) - (a.askedAt ?? 0)));
  }

  async function get(id, { persona = null } = {}) {
    const me = self(persona);
    if (!me) return null;
    const r = (await rowsOf(me.id)).find((x) => x.id === id);
    return r ? view(r) : null;
  }

  /**
   * The person's answer, as state on the row: accept, answer (with words) or decline. From open; an accepted question
   * may still be answered; a closed one is left as it is.
   * @returns {Promise<{ok: true, ask: object} | {ok: false, reason: string}>}
   */
  async function decide(id, { verdict, text = '', persona = null } = {}) {
    const state = Object.prototype.hasOwnProperty.call(OFFERING_ASK_VERDICTS, verdict) ? OFFERING_ASK_VERDICTS[verdict] : null;
    const me = self(persona);
    if (!me) return { ok: false, reason: 'no-self' };
    return inTurn(me.id, async () => {
      const r = (await rowsOf(me.id)).find((x) => x.id === id);
      if (!r) return { ok: false, reason: 'no-such-question' };
      if (!state) return { ok: false, reason: 'unknown-verdict' };
      const answer = state === 'answered' ? plain(text) : null;
      if (state === 'answered' && !answer) return { ok: false, reason: 'no-text' };
      if (!(r.state === 'open' || (r.state === 'accepted' && state === 'answered'))) return { ok: false, reason: 'already-decided' };
      const row = await (await getStore()).put({ ...r, state, ...(answer ? { answer } : {}), decidedAt: now() }, { by: me.writer });
      return { ok: true, ask: view(row) };
    });
  }

  /**
   * Note a question this self puts to someone: `to` is their address in that circle. An open question to the same
   * address about the same offering is the one updated, as it is on their side.
   * @returns {Promise<{kept: true, ask: object} | {kept: false, reason: string}>}
   */
  async function noteSent({ to, circleId, offering, askId, text = '', persona = null } = {}) {
    const whom = named(to); const circle = named(circleId); const what = named(offering); const qid = named(askId);
    if (!whom || !circle || !what || !qid) return { kept: false, reason: 'invalid' };
    const me = self(persona);
    if (!me) return { kept: false, reason: 'no-self' };
    const key = what.slice(0, OFFERING_ASK_KEY_LENGTH);
    return inTurn(me.id, async () => {
      const before = (await sentOf(me.id)).find((r) => r.state === 'open' && r.to === whom && r.circleId === circle && r.offering === key) ?? null;
      const row = await (await getStore()).put({
        ...(before ? { createdAt: before.createdAt, createdBy: before.createdBy } : {}),
        type: ASK, id: before?.id ?? `${ASK}:${me.id}:sent:${circle}:${qid}`, self: me.id, from: me.writer, to: whom, circleId: circle,
        offering: key, askId: qid, text: plain(text), askedAt: now(), state: 'open',
      }, { by: me.writer });
      return { kept: true, ask: sentView(row) };
    });
  }

  /** What this self asked others, newest first. */
  async function sent({ persona = null } = {}) {
    const me = self(persona);
    if (!me) return [];
    return (await sentOf(me.id)).map(sentView).sort((a, b) => (b.askedAt ?? 0) - (a.askedAt ?? 0));
  }

  /**
   * An answer arrived: the question it answers, closed by it; null when there is none (nothing asked under that id, not
   * from the address it was sent to, or closed already). An accepted question may still be answered. The same answer
   * again finds its question: my other device closed the row first.
   * @returns {Promise<object|null>}
   */
  async function takeAnswer({ askId, fromAddr, verdict, text = '' } = {}) {
    // `undelivered`: the door on their side could not let the question on, so it never reached them
    const state = { accept: 'accepted', answer: 'answered', decline: 'declined', undelivered: 'undelivered' }[verdict] ?? null;
    if (!state || !named(askId) || !named(fromAddr)) return null;
    const its = (r) => !!r?.to && r.askId === askId && r.to === fromAddr;
    const found = (await allRows()).find(its);
    if (!found) return null;
    return inTurn(found.self, async () => {
      const r = (await sentOf(found.self)).find(its);
      if (!r) return null;
      const answer = state === 'answered' ? plain(text) : null;
      if (r.state === state && (r.answer ?? null) === answer) return sentView(r);
      if (!(r.state === 'open' || (r.state === 'accepted' && state === 'answered'))) return null;
      return sentView(await (await getStore()).put({ ...r, state, ...(answer ? { answer } : {}), decidedAt: now() }, { by: r.createdBy }));
    });
  }

  return { ready, keep, list, get, decide, noteSent, sent, takeAnswer };
}
