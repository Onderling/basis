/**
 * A QUESTION ABOUT WHAT SOMEONE OFFERS, ON THE WIRE: a field on an ordinary 1:1 turn (`contact-msg`), so it passes the
 * contact door as any private turn does. A question carries `offeringAsk: { circleId, offering, id }`, an answer
 * `offeringAnswer: { id, verdict }`; both ride inside the seal whenever the turn is sealed.
 *
 * The door decides WHO may write; it knows nothing of offerings. What is here runs after its verdict and decides only
 * where a question LANDS: in the person's list (kept, one row on their own devices), or among their messages with a
 * remark saying why. Nothing different is sent back for either, so the asker cannot tell an offering that is hidden from
 * one that does not exist. A question the door could not let on at all (`dropped`) is told to its sender as not
 * delivered: that says nothing about the offering.
 *
 * The question goes to the member's address IN THAT CIRCLE and leaves as the asker's own address there, never over the
 * route two contacts share: that route names the persona, not the circle the offering is shown in.
 */
import { isDisclosed, isRequestable, getDisclosure } from '@onderling/agent-registry';
import { offeringKeyFor } from './offeringKey.js';
import { isPairCircleId } from './pairCircleId.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

const NAME_LENGTH = 128;
/** How many questions told "not delivered" this device remembers, so a repeat of one is not told again. */
const TOLD_KEPT = param({ key: 'basis.offeringAsks.undeliveredToldKept', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 500 });
const nameOf = (v) => (typeof v === 'string' && v.trim() && v.trim().length <= NAME_LENGTH ? v.trim() : null);
/** An offering's name on the wire: its key, however the sender wrote it. */
const keyOf = (v) => (typeof v === 'string' && v.trim() ? offeringKeyFor({ text: v }) : null);

/** The verdicts that travel; a decline only when the person chose to say it; `undelivered` from the door itself. */
const TOLD = Object.freeze(['accept', 'answer', 'decline', 'undelivered']);
/** Each verdict's line above the turn (`…questions.turn.<word>`). */
const LINE = Object.freeze({ accept: 'accepted', answer: 'answered', decline: 'declined', undelivered: 'undelivered' });

/** The question a turn carries, in its fixed shape; null when it carries none (or a malformed one). */
export function offeringAskOf(x) {
  const circleId = nameOf(x?.circleId); const offering = keyOf(x?.offering); const id = nameOf(x?.id);
  return circleId && offering && id ? { circleId, offering, id } : null;
}

/** The answer a turn carries, in its fixed shape; `offering` is this person's own record of what it was about. */
export function offeringAnswerOf(x) {
  const id = nameOf(x?.id); const offering = keyOf(x?.offering);
  return id && TOLD.includes(x?.verdict) ? { id, verdict: x.verdict, ...(offering ? { offering } : {}) } : null;
}

/** Both, for a turn being stored, carried to the person's other devices or read back: at most one of the two. */
export function offeringFieldsOf(turn) {
  const ask = offeringAskOf(turn?.offeringAsk);
  if (ask) return { offeringAsk: ask };
  const answer = offeringAnswerOf(turn?.offeringAnswer);
  return answer ? { offeringAnswer: answer } : {};
}

/** The same for the wire to someone else: an answer names the question by its id only. */
export function offeringFieldsOnWire(turn) {
  const f = offeringFieldsOf(turn);
  return f.offeringAnswer ? { offeringAnswer: { id: f.offeringAnswer.id, verdict: f.offeringAnswer.verdict } } : f;
}

/**
 * The line above such a turn in the thread, the same on every shell: `t(key, params)`. Null for any other turn.
 * @param {{origin?: string, offeringAsk?: object, offeringAnswer?: object}} turn  `origin` 'user' = mine
 */
export function offeringTurnLine(turn) {
  const f = offeringFieldsOf(turn);
  const K = 'circle.contacts.questions.turn';
  if (f.offeringAsk) return { key: `${K}.${turn?.origin === 'user' ? 'asked' : 'asks'}`, params: { offering: f.offeringAsk.offering } };
  if (!f.offeringAnswer?.offering) return null;
  return { key: `${K}.${LINE[f.offeringAnswer.verdict]}`, params: { offering: f.offeringAnswer.offering } };
}

/** Why a question is among the messages: the refusal's code → the remark on the turn (`heldNote.js`). */
const REMARK = Object.freeze({
  'ask-other-circle': 'ask-elsewhere', 'ask-other-address': 'ask-elsewhere', 'not-a-member': 'ask-elsewhere',
  'offering-unknown': 'ask-unknown', 'offering-not-shown': 'ask-off', 'offering-not-askable': 'ask-off', 'ask-not-kept': 'ask-not-kept', 'ask-unsealed': 'ask-unsealed',
});

/**
 * The questions' two sides on one device. Every reader is the agent's own; nothing here is reachable by an op or a wire.
 *
 * @param {object} a
 * @param {() => object} a.asks                              the keeper of the rows (pinboard's `OfferingAsks`)
 * @param {(circleId: string) => string|null} a.myAddressIn  my address in a circle
 * @param {() => Promise<string[]>} a.myCircles              the circles I am in
 * @param {(circleId: string, who: string) => Promise<object|null>} a.memberIn  a member's roster row there, by address or person
 * @param {(circleId: string) => string} a.personaIn         which of my personas is in that circle
 * @param {(persona: string) => Promise<object>} a.driversOf  that persona's drivers, by property key
 * @param {(persona: string) => Promise<object|null>} a.policyOf  that persona's disclosure policy
 * @param {(offering: string) => string} a.acceptWords       the words an accept is sent with, in the person's language
 * @param {(offering: string) => string} a.declineWords      the same for a decline the person chose to say
 * @param {(offering: string) => string} [a.undeliveredWords] the words a question the door could not let on is told with
 * @param {(circleId: string, address: string) => Promise<boolean>} a.canSeal  can a turn be sealed to that member there
 * @param {(reason: string) => void} [a.refused]             one line in the refusal log
 * @param {() => string} [a.genId]
 * @param {() => number} [a.now]
 */
export function createOfferingAskSides({ asks, myAddressIn, myCircles, memberIn, personaIn, driversOf, policyOf, acceptWords, declineWords, undeliveredWords = null, canSeal, refused = null, genId = null, now = Date.now } = {}) {
  for (const [k, fn] of Object.entries({ asks, myAddressIn, myCircles, memberIn, personaIn, driversOf, policyOf, acceptWords, declineWords, canSeal })) {
    if (typeof fn !== 'function') throw new TypeError(`offering asks: ${k} is required`);
  }
  let send = null;   // the contact channel's `sendTurn`, handed over when the shell composes the channel
  let notice = null;   // …and its `sendNotice`: sent, never stored as a turn
  const toldUndelivered = new Set();   // the questions already told "not delivered" (sender, circle, question id), oldest first
  const say = (reason) => { try { refused?.(reason); } catch { /* the log never breaks a turn */ } };
  const mkId = typeof genId === 'function' ? genId : () => `oa-${now()}-${Math.random().toString(36).slice(2, 10)}`;
  const addressIn = (circleId) => { try { return myAddressIn(circleId) ?? null; } catch { return null; } };

  /** Is this turn from a member of that circle, to my address there? The member's row, or the reason it is not. */
  async function fromMemberOf(circleId, { fromAddr, to }) {
    if (isPairCircleId(circleId) || !(await myCircles()).includes(circleId)) return { reason: 'ask-other-circle' };
    const mine = addressIn(circleId);
    if (!mine || to !== mine) return { reason: 'ask-other-address' };
    const row = await memberIn(circleId, fromAddr);
    return row?.webid ? { row } : { reason: 'not-a-member' };
  }

  /** May this offering be asked about there? Null when it may, else the reason. */
  async function whyNot(circleId, offering) {
    const persona = personaIn(circleId);
    const named = (d) => { const tags = Array.isArray(d.tags) ? d.tags.join(',') : String(d.tags ?? ''); return (d.text || tags) ? offeringKeyFor({ text: d.text, tags }) : null; };
    const mine = Object.entries((await driversOf(persona)) ?? {}).find(([, d]) => d?.kind === 'offering' && named(d) === offering);
    if (!mine) return 'offering-unknown';
    const policy = await policyOf(persona);
    // shown as a category only: its text is not shown there, so nobody can name it; one who does is guessing
    if (getDisclosure(policy, circleId, mine[0]).rung === 'category') return 'offering-unknown';
    // asking needs showing: a policy with questions on and showing off refuses too
    if (!isDisclosed(policy, circleId, mine[0])) return 'offering-not-shown';
    return isRequestable(policy, circleId, mine[0]) ? null : 'offering-not-askable';
  }

  /** Everything the list asks of a question: its sender's row there, or the reason it is not taken. */
  async function judge(ask, m) {
    // the circle and the offering are for two people: one that travelled readable is not taken (never an option)
    if (m.sealed !== true) return { reason: 'ask-unsealed' };
    const from = await fromMemberOf(ask.circleId, m);
    const reason = from.reason ?? await whyNot(ask.circleId, ask.offering);
    return reason ? { reason } : from;
  }

  /**
   * Is this turn a question from a member of the circle it names, to my address there? Asked by the door before it
   * counts a turn: no such question is one of a stranger's few turns a day, whether or not the list then takes it. A
   * turn that only says it is a question (no member there) is an ordinary message, and counts as one.
   */
  async function isMemberQuestion(m) {
    const ask = offeringAskOf(m?.offeringAsk);
    if (!ask) return false;
    try { return !!(await fromMemberOf(ask.circleId, m)).row; } catch { return false; }
  }

  /**
   * The door could not let a member's question on (`dropped`): tell its sender it was not delivered, at their address in
   * that circle, so an honest member is never left waiting. Nothing about the offering is in it.
   * @returns {Promise<boolean>} told
   */
  async function undelivered(m) {
    const ask = offeringAskOf(m?.offeringAsk);
    if (!ask || typeof notice !== 'function' || typeof undeliveredWords !== 'function') return false;
    try {
      const row = (await fromMemberOf(ask.circleId, m)).row;
      const to = typeof row?.circleAddress === 'string' && row.circleAddress ? row.circleAddress : null;
      if (!to) return false;
      // told once PER QUESTION: an earlier refused turn of theirs (another question, a plain turn) never silences this one
      const key = `${row.webid}|${ask.circleId}|${ask.id}`;
      if (toldUndelivered.has(key)) return false;
      // a question the list already holds (the first copy got in; this is a repeat, as after a restart) was delivered
      if (await heldAlready(row.webid, ask)) return false;
      toldUndelivered.add(key);   // marked while it goes, so two refusals at once send one notice
      if (toldUndelivered.size > TOLD_KEPT) toldUndelivered.delete(toldUndelivered.values().next().value);
      // a notice, not a turn: answering with a stored turn would count them as written to, and the door would let on
      // everything they send after it
      let res = null;
      try { res = await notice({ peerAddr: to, threadId: row.webid, inCircle: ask.circleId, text: undeliveredWords(ask.offering), offeringAnswer: { id: ask.id, verdict: 'undelivered', offering: ask.offering } }); } catch { res = null; }
      // a notice that did not go (unsealed, blocked, failed) does not use up the tell
      if (res?.delivered !== true) toldUndelivered.delete(key);
      return res?.delivered === true;
    } catch { return false; }
  }

  /** Does the person's list hold this question from this member already? Unreadable = no (they are told, not left waiting). */
  async function heldAlready(from, ask) {
    try {
      const rows = await asks().list({ persona: personaIn(ask.circleId) });
      return Array.isArray(rows) && rows.some((r) => r?.from === from && r?.circleId === ask.circleId && r?.askId === ask.id);
    } catch { return false; }
  }

  async function arrivedAsk(ask, m) {
    const from = await judge(ask, m);
    if (from.reason) return from.reason;
    const at = Number.isFinite(m.ts) ? Math.min(m.ts, now()) : now();   // a clock ahead of mine does not put it on top for good
    const r = await asks().keep({ from: from.row.webid, circleId: ask.circleId, offering: ask.offering, askId: ask.id, text: m.text, ts: at, persona: personaIn(ask.circleId) });
    return r?.kept ? null : 'ask-not-kept';
  }

  /**
   * A turn the door let on: what of its typed part is taken. A question is kept (the turn quotes it) or becomes a plain
   * message with a remark; an answer is taken only for a question of mine that is open and went to that very address.
   * @param {{fromAddr: string, to: string|null, text: string, sealed: boolean, ts?: number, offeringAsk?: object, offeringAnswer?: object}} m
   * @returns {Promise<{offeringAsk?: object, offeringAnswer?: object, held?: string}>} what the turn carries from here on
   */
  async function arrived(m) {
    const ask = offeringAskOf(m?.offeringAsk);
    if (ask) {
      let reason;
      try { reason = await arrivedAsk(ask, m); } catch { reason = 'ask-not-kept'; }
      if (!reason) return { offeringAsk: ask };
      say(reason);
      return { held: REMARK[reason] };
    }
    const answer = offeringAnswerOf(m?.offeringAnswer);
    if (!answer) return {};
    if (m.sealed !== true) { say('answer-unsealed'); return {}; }
    let row = null;
    try { row = await asks().takeAnswer({ askId: answer.id, fromAddr: m.fromAddr, verdict: answer.verdict, text: m.text }); } catch { row = null; }
    if (row) return { offeringAnswer: { ...answer, offering: row.offering } };
    say('answer-not-asked');
    return {};
  }

  /**
   * Ask a member about something they offer in a circle we share. The question is noted on this person's own devices
   * once it left: one that was refused on the way does not take the place of an open one.
   * @param {{circleId: string, who: string, offering: string, text: string}} q  `who`: the member, as the roster names them
   * @returns {Promise<{ok: true, id: string, messageId: string} | {ok: false, reason: string}>}  'unsealed': it cannot go
   *   privately to them now, so it did not go
   */
  async function ask({ circleId, who, offering, text } = {}) {
    if (typeof send !== 'function') return { ok: false, reason: 'not-composed' };
    const words = typeof text === 'string' ? text.trim() : '';
    if (!words) return { ok: false, reason: 'no-text' };
    const q = offeringAskOf({ circleId, offering, id: mkId() });
    if (!q) return { ok: false, reason: 'invalid' };
    const row = await memberIn(q.circleId, who);
    const to = typeof row?.circleAddress === 'string' && row.circleAddress ? row.circleAddress : null;
    if (!to || to === addressIn(q.circleId)) return { ok: false, reason: 'not-a-member' };
    if ((await canSeal(q.circleId, to).catch(() => false)) !== true) return { ok: false, reason: 'unsealed' };
    const persona = personaIn(q.circleId);
    // a question that cannot be noted here is not sent: its answer would find nothing
    if ((await asks().ready({ persona }).catch(() => false)) !== true) return { ok: false, reason: 'ask-not-kept' };
    const turn = send({ peerAddr: to, threadId: row.webid, text: words, inCircle: q.circleId, offeringAsk: q });
    const res = await turn.sent;
    if (res?.refused) return { ok: false, reason: res.refused };
    // it is on its way: a note that fails now does not make it unsent (its answer then arrives as a plain message)
    try { await asks().noteSent({ to, circleId: q.circleId, offering: q.offering, askId: q.id, text: words, persona }); }
    catch (err) { console.warn(`[offering ask] sent, but not noted here: ${err?.message ?? err}`); }
    return { ok: true, id: q.id, messageId: turn.messageId };
  }

  /**
   * Send the person's answer, once it is state on the row: an accept or an answer is a turn to the asker's address in
   * that circle; a decline only when the person chose to say so ('decline-told'), else nothing leaves.
   * @param {object} row  the question as `decide` left it
   * @param {{verdict?: string|null}} [o]  what the person chose
   * @returns {Promise<boolean|null>} sent (or waiting for them to be reachable), not sent; null = nothing to send
   */
  async function tell(row, { verdict: chosen = null } = {}) {
    const verdict = { accepted: 'accept', answered: 'answer', declined: chosen === 'decline-told' ? 'decline' : null }[row?.state] ?? null;
    if (!verdict) return null;
    if (typeof send !== 'function') return false;
    try {
      const to = (await memberIn(row.circleId, row.from))?.circleAddress ?? null;
      if (typeof to !== 'string' || !to) return false;   // no longer a member there
      const res = await send({
        peerAddr: to, threadId: row.from, inCircle: row.circleId,
        text: verdict === 'answer' ? row.answer : (verdict === 'accept' ? acceptWords : declineWords)(row.offering),
        offeringAnswer: { id: row.askId, verdict, offering: row.offering },
      }).sent;
      return !res?.refused;
    } catch { return false; }
  }

  return Object.freeze({
    arrived, ask, tell, isMemberQuestion, undelivered,
    /** What this person asked others, newest first. */
    sent: (o = {}) => asks().sent(o),
    sendWith: (fn, bare = null) => { send = typeof fn === 'function' ? fn : null; notice = typeof bare === 'function' ? bare : null; },
  });
}
