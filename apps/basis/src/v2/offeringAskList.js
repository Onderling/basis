/**
 * QUESTIONS ABOUT WHAT YOU OFFER, as the Contacts section shows them on every shell: the rows from
 * `pinboard:listOfferingAsks` (one own-store row per question; the answer is its state), who asked named as this
 * device knows them in that circle, and the acts a row still has. An answer is one call of `decideOfferingAsk`.
 *
 * A question whose sender THIS device blocks is left out here, by the list's reader: a block is per device, so the
 * row may well exist (it came from the person's other device).
 */

const QUESTIONS = 'circle.contacts.questions';

/** What a person can still do with a question in each state. Declining is two acts: say so to who asked, or quietly. */
const ACTS = Object.freeze({ open: ['accept', 'answer', 'decline-told', 'decline'], accepted: ['answer'], answered: [], declined: [] });

/**
 * @param {Array<object>} asks  as `listOfferingAsks` returns them
 * @param {object} [o]
 * @param {(circleId: string, who: string) => string|null} [o.nameOf]  the asker's name in that circle, as this device
 *   shows it; null when it has none
 * @param {(circleId: string) => string|null} [o.circleNameOf]
 * @param {Iterable<string>} [o.blocked]  who this device blocks
 * @returns {Array<{id: string, from: string, name: string|null, circle: string|null, offering: string, text: string,
 *   label: string, state: string, stateLabel: string|null, answer: string|null, acts: string[]}>}
 *   `label` is the locale key of the "who asked" line: paint `t(label, { name, circle })`
 */
export function offeringAskRows(asks = [], { nameOf = null, circleNameOf = null, blocked = [] } = {}) {
  const hidden = new Set(blocked ?? []);
  const said = (fn, ...a) => { try { const v = typeof fn === 'function' ? fn(...a) : null; return typeof v === 'string' && v.trim() ? v.trim() : null; } catch { return null; } };
  return (Array.isArray(asks) ? asks : [])
    .filter((a) => a && typeof a.id === 'string' && typeof a.from === 'string' && a.from && typeof a.circleId === 'string' && !hidden.has(a.from))
    .map((a) => {
      const state = Object.prototype.hasOwnProperty.call(ACTS, a.state) ? a.state : 'open';
      const name = said(nameOf, a.circleId, a.from);
      const circle = said(circleNameOf, a.circleId);
      return {
        id: a.id, from: a.from, name, circle,
        offering: String(a.offering ?? ''), text: String(a.text ?? ''),
        label: `${QUESTIONS}.${name ? (circle ? 'from' : 'from_name') : (circle ? 'from_unnamed' : 'from_unknown')}`,
        state, stateLabel: state === 'open' ? null : `${QUESTIONS}.state.${state}`,
        answer: state === 'answered' && typeof a.answer === 'string' && a.answer ? a.answer : null,
        acts: [...ACTS[state]],
      };
    });
}

/**
 * The rows for the persona shown, read through the waist: the questions, this device's block list, and each asker's
 * name in the circle they asked in (the name they chose there, from that circle's roster on this device; `nameOf`
 * replaces that reader). Never throws: no questions readable = no rows; no block list readable = nobody left out; no
 * roster readable = "someone".
 */
export async function loadOfferingAskRows({ callSkill, persona = null, nameOf = null, circleNameOf = null } = {}) {
  let asks = [];
  try { asks = (await callSkill('pinboard', 'listOfferingAsks', persona ? { persona } : {}))?.asks ?? []; } catch { return []; }
  if (!Array.isArray(asks) || !asks.length) return [];
  let blocked = [];
  try { blocked = (await callSkill('basis', 'muted', {}))?.peers ?? []; } catch { blocked = []; }
  let named = nameOf;
  if (typeof named !== 'function') {
    const rosters = new Map();
    for (const circleId of new Set(asks.map((a) => a?.circleId).filter((c) => typeof c === 'string' && c))) {
      try { rosters.set(circleId, (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []); } catch { rosters.set(circleId, []); }
    }
    named = (circleId, who) => (rosters.get(circleId) ?? []).find((m) => m?.webid === who)?.handle ?? null;
  }
  return offeringAskRows(asks, { nameOf: named, circleNameOf, blocked })
    .map((r) => (notTold.has(r.id) ? { ...r, noteLabel: 'circle.contacts.questions.not_told' } : r));
}

// answers given on this device since it started that could not be sent (the asker is no longer in that circle, or this
// device has no way out): the answer stands on the row, and the row says it did not reach them
const notTold = new Set();

/**
 * The person's answer to one question: accept, answer (with words), decline and say so, or decline quietly.
 * @returns {Promise<{ok: boolean, told?: false, reason?: string}>}  `told: false` = kept, not sent
 */
export async function answerOfferingAsk({ callSkill, id, verdict, text = '', persona = null } = {}) {
  if (typeof callSkill !== 'function' || typeof id !== 'string' || !id) return { ok: false, reason: 'not-composed' };
  try {
    const r = await callSkill('pinboard', 'decideOfferingAsk', { id, verdict, ...(text ? { text } : {}), ...(persona ? { persona } : {}) });
    if (r?.ask && r.told === false) notTold.add(id); else notTold.delete(id);
    if (r?.ask) return r.told === false ? { ok: true, told: false } : { ok: true };
    return { ok: false, reason: r?.error ?? 'no-answer' };
  } catch (e) { return { ok: false, reason: e?.message ?? 'failed' }; }
}

/**
 * "People may ask me" about one offering in one circle, through the waist. Refused for an offering not shown there.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function setMayAsk({ callSkill, personaId = 'default', circleId, key, on } = {}) {
  try {
    const r = await callSkill('agents', 'setProfileDisclosure', { id: personaId, contextId: circleId, key, requestable: on === true });
    return r?.ok === false ? { ok: false, reason: r.reason ?? 'refused' } : { ok: true };
  } catch (e) { return { ok: false, reason: e?.message ?? 'failed' }; }
}
