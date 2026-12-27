/**
 * THE PERSON'S YES FOR A CONNECTION'S ACT. A connected program's call to an act heavier than the ceiling the person
 * gave it (`connectionCeilingRefusal` says `needs-yes`) does not run: it is held here, on the device that took the
 * call, and asked as a card in the person's own "+" ("<program> wants to: <act>. Yes / No"). The yes runs the held
 * call as the self that granted it, with the arguments the door let through (the op's declared ones); a no, a newer
 * request from the same program, or no answer within the step-up's ten minutes drops it. The program hears the outcome
 * the way a screen does (the `step-up` peer subtype, `{outcome, op}`).
 *
 * The holder is the household bot's (`stepUp.js`), keyed by (person, asker): the program asks as its own key, so a
 * /bevestig in the bot chat never answers its card and its card never answers the bot's question. Held in memory: a
 * restart drops the request, and the next start closes its card and tells the program `expired` (`sweep`).
 *
 * The answer is `assistant-screen-approve` (one op row, `/bevestig`), answered here for this device's cards; only the
 * person's own shell reaches it, never a door and never a connection (it is on the door's never list).
 */
import { createStepUp } from './stepUp.js';
import { createBotThreads, memoryThreadStore } from './botThreads.js';
import { plusThreadId } from './plusThread.js';
import { opDescription } from './opDescriptions.js';

/** The op that answers a held request: the bot's /bevestig, answered on this device for its own cards. */
export const CONNECTION_YES_APP = 'assistant';
export const CONNECTION_YES_OP = 'assistant-screen-approve';

/** How a card's answer is typed or tapped: `ja <id>` / `nee <id>` (the bot's words), or yes/no. */
const YES = /^(ja|yes|on)$/i;
const NO = /^(nee|no|off)$/i;

/** How far back the start looks for cards a restart left open. */
const SWEEP_TURNS = 200;

/**
 * @param {object} a
 * @param {object} a.deviceLog  this device's log: the "+" thread's turns are kept there
 * @param {() => string[]} a.selfKeys  the chat keys of the selves this device runs: a card goes into the "+" thread of the
 *   self that granted the program (its issuer); a restart's open cards are looked for in each
 * @param {(viewPubKey: string, o: {outcome: string, op?: string}) => Promise<void>|void} a.tell  tells the program
 * @param {(req: {app: string, op: string, args: object}, held: {actAs: string, viewPubKey: string}) => Promise<object>} a.run
 *   runs the held call as the granting self
 * @param {(held: {issuer: string, tokenId: string}) => Promise<boolean>|boolean} a.stillGranted  is its grant still live?
 * @param {Function} a.t  the person's words
 * @param {object} [a.threads]  the "+" threads both shells paint and set the memory of (`botThreads.js`): with memory
 *   off no card is kept, so nothing is held. Absent: threads of its own over the log.
 * @param {(circleId: string) => Promise<string|null>|string|null} [a.circleNameOf]  the circle's name on the card
 * @param {object} [a.clock]  `{now, setTimer, makeId}` for the holder (tests)
 */
export function createConnectionYes({ deviceLog, selfKeys, tell, run, stillGranted, t, threads: given = null, circleNameOf = () => null, clock = {} }) {
  const threads = given ?? createBotThreads({ eventLog: deviceLog, store: memoryThreadStore() });
  // a request's details, by (person, asker, id): two programs can be given the same short id
  const meta = new Map();   // key → { issuer, tokenId, person, what }
  const metaKey = (person, asker, id) => `${person}\u0000${asker}\u0000${String(id ?? '').toUpperCase()}`;
  // a card, and its closing turn, are in the "+" thread of the self that granted the program
  const close = (issuer, held, outcome) => {
    threads.memory.remember(plusThreadId(issuer), 'assistant', t(`circle.mydata.connection_yes_${outcome}`, { what: held.what ?? '' }), { held: { id: held.id, asker: held.asker, outcome } });
  };
  const stepUp = createStepUp({
    ...clock,
    ask: async (person, q, { asker }) => ({ ok: threads.memory.remember(plusThreadId(q.issuer), 'assistant', q.text, { held: { id: q.id, asker, person, op: q.op, what: q.what } }) }),
    // the program hears it; a card dropped without an answer (expired, replaced) is closed in the thread too
    tell: async (viewPubKey, o, req) => {
      if (req && (o.outcome === 'expired' || o.outcome === 'replaced')) {
        const k = metaKey(req.person, req.asker, req.id);
        const m = meta.get(k);
        meta.delete(k);
        if (m) close(m.issuer, { id: req.id, asker: req.asker, what: m.what }, o.outcome);
      }
      await tell(viewPubKey, o);
    },
  });

  return {
    /**
     * Hold a connection's call and ask the person. `{ok: true, pending: true, id}` is what the program hears now;
     * `{ok: false, ...}` when the card could not be put in the "+" (its memory is off): nothing runs.
     * @param {{person: string, asker: string, issuer: string, tokenId: string, program: string, app: string, op: string, args: object, what: string}} h
     */
    async hold({ person, asker, issuer, tokenId, program, app, op, args, what }) {
      // the card says what will happen: the act, where it lands, and what the program filled in
      const circleId = typeof args?.circleId === 'string' && args.circleId ? args.circleId : null;
      const circle = circleId ? ((await circleNameOf(circleId)) ?? t('circle.mydata.connection_yes_circle_unnamed')) : null;
      const details = heldArgsSummary(args, opDescription(app, op)?.params);
      const words = {
        program: program ?? t('circle.mydata.connection_yes_program_unnamed'), what,
        where: circle ? t('circle.mydata.connection_yes_card_where', { circle }) : '',
        details: details ? t('circle.mydata.connection_yes_card_details', { details }) : '',
      };
      const question = (id) => ({ id, issuer, op, what, text: t('circle.mydata.connection_yes_card', { ...words, id }) });
      const r = await stepUp.hold(person, { app, op, args, viewPubKey: asker, asker }, question);
      if (!r.ok) return { ok: false, error: 'not-asked', refusal: { layer: 'consent', code: 'not-asked' } };
      meta.set(metaKey(person, asker, r.id), { issuer, tokenId, person, what });
      return { ok: true, pending: true, id: r.id };
    },

    /**
     * The person's answer to a card: `answer` is `ja <id>` / `nee <id>`, `asker` the program the card names, `person`
     * the self it was held for. Only the person's own shell calls it (a local call: no door's person, no connection).
     */
    async approve({ answer, asker, person } = {}, ctx = {}) {
      if (ctx?.via || (typeof ctx?.caller === 'string' && ctx.caller)) return { ok: false, error: { code: 'not-private', message: t('circle.mydata.connection_yes_not_here') } };
      const [word, id] = String(answer ?? '').trim().split(/\s+/);
      const yes = YES.test(word ?? '') ? true : NO.test(word ?? '') ? false : null;
      if (yes === null || !id) return { ok: false, error: { code: 'invalid-argument', message: t('circle.mydata.connection_yes_usage') } };
      const r = await stepUp.answer(person, yes, id, { isPrivate: true, asker });
      if (!r.ok) {
        const reason = r.reason === 'expired' || r.reason === 'replaced' ? r.reason : 'nothing';
        return { ok: false, error: { code: r.reason, message: t(`circle.mydata.connection_yes_${reason}`, { what: '' }) } };
      }
      const held = { id: String(id).toUpperCase(), asker };
      const m = meta.get(metaKey(person, asker, held.id));
      meta.delete(metaKey(person, asker, held.id));
      held.what = m?.what;
      if (r.declined) { if (m) close(m.issuer, held, 'declined'); return { ok: true, message: t('circle.mydata.connection_yes_declined', { what: held.what ?? '' }) }; }
      // a grant ended while the card waited runs nothing
      if (!m || !(await stillGranted({ issuer: m.issuer, tokenId: m.tokenId }))) {
        await stepUp.done(r.req, false);
        if (m) close(m.issuer, held, 'failed');
        return { ok: false, error: { code: 'not-granted', message: t('circle.mydata.connection_yes_failed', { what: '' }) } };
      }
      let out;
      try { out = await run(r.req, { actAs: m.issuer, viewPubKey: asker }); } catch (e) { out = { ok: false, error: e?.message ?? String(e) }; }
      finally { r.req.args = null; }
      const ok = out?.ok !== false && !out?.error;
      await stepUp.done(r.req, ok);
      close(m.issuer, held, ok ? 'done' : 'failed');
      return out;
    },

    /**
     * At start: a card a restart left open (asked, never answered or closed) is closed and its program told `expired`.
     * The request itself went with the restart, so a late tap on it runs nothing.
     */
    async sweep() {
      for (const key of selfKeys?.() ?? []) await sweepThread(key);
    },
  };

  async function sweepThread(issuer) {
      const turns = threads.memory.turns(plusThreadId(issuer), SWEEP_TURNS);
      const closed = new Set(turns.filter((x) => x.held?.outcome).map((x) => `${x.held.asker}\u0000${x.held.id}`));
      for (const x of turns) {
        const h = x.held;
        if (!h || h.outcome || closed.has(`${h.asker}\u0000${h.id}`)) continue;
        closed.add(`${h.asker}\u0000${h.id}`);
        close(issuer, h, 'expired');
        try { await tell(h.asker, { outcome: 'expired', ...(h.op ? { op: h.op } : {}) }); } catch { /* the program hears nothing more */ }
      }
  }
}

/**
 * Whether a turn of the "+" thread is a card still waiting for the person's answer (both shells paint its Yes/No):
 * it asks (`held` without an outcome) and no later turn closed it.
 * @param {{held?: object}} turn  @param {Array<{held?: object}>} turns  the thread, oldest first
 */
export function heldCardOpen(turn, turns = []) {
  const h = turn?.held;
  if (!h?.id || h.outcome) return false;
  return !turns.some((x) => x?.held?.outcome && x.held.id === h.id && x.held.asker === h.asker);
}

/** What a tap on a card's Yes or No calls: the one op, for the card it names. */
export function heldCardAnswer(held, yes) {
  return { app: CONNECTION_YES_APP, op: CONNECTION_YES_OP, args: { answer: `${yes ? 'ja' : 'nee'} ${held.id}`, asker: held.asker, person: held.person } };
}

/** How many of the held arguments the card names, and how long each value may be. */
const SUMMARY_ARGS = 4;
const SUMMARY_VALUE = 40;

/**
 * What the program filled in, for the card: the held arguments but the circle (the card names that by its name), each
 * `<the op's word for it>: value`, short. An argument the op has no word for is left out (`lint-op-descriptions` has
 * every declared one worded), so a raw argument name never reaches the person. Null when there is nothing to say.
 * @param {object} args
 * @param {Record<string, string>} [words]  the op's parameter words (`opDescription(app, op).params`)
 */
export function heldArgsSummary(args, words = {}) {
  const rows = Object.entries(args ?? {})
    .filter(([k, v]) => k !== 'circleId' && typeof words?.[k] === 'string' && v != null && v !== '' && typeof v !== 'object')
    .slice(0, SUMMARY_ARGS)
    .map(([k, v]) => { const w = String(v).replace(/\s+/g, ' ').trim(); return `${words[k]}: ${w.length > SUMMARY_VALUE ? `${w.slice(0, SUMMARY_VALUE - 1)}…` : w}`; });
  return rows.length ? rows.join(', ') : null;
}
