/**
 * THE QUESTION BEFORE SENDING, as both shells paint it: the card's words, and the row on a persona's card in Mij with
 * what is sent without asking (`_send.unasked` in @onderling/agent-registry sentUnasked.js): the kinds of value a company's
 * model gets, and the places a line the person typed goes to. Each line is taken off by one tap. A shell paints what it is handed and calls what `remove` says.
 */
import { SEND_KINDS, sentUnaskedFor, sentUnaskedTo } from '@onderling/agent-registry';

// each key written out, so a reader of the code (and the locale parity lint) finds them
const KIND_KEYS = Object.freeze({
  iban: 'circle.vandaag.plus_send_kind_iban',
  bsn: 'circle.vandaag.plus_send_kind_bsn',
  phone: 'circle.vandaag.plus_send_kind_phone',
  email: 'circle.vandaag.plus_send_kind_email',
});
const HOW_KEYS = Object.freeze({ written: 'circle.mij.sent_unasked_written', without: 'circle.mij.sent_unasked_without' });

/**
 * The words of the card.
 * @param {{found: Array<{kind: string, value: string}>, kinds: string[], host: string|null}} card  the door's `askSend`
 * @param {{t: Function}} o
 */
export function sendCardWords(card, { t }) {
  return {
    question: card.host ? t('circle.vandaag.plus_send_ask', { host: card.host }) : t('circle.vandaag.plus_send_ask_unnamed'),
    found: card.found.map((f) => t('circle.vandaag.plus_send_found', { value: f.value, kind: t(KIND_KEYS[f.kind]) })),
    limit: t('circle.vandaag.plus_send_limit'),
    // in the order they are offered; `how` goes back to the door's `answerSend`
    answers: [
      { how: 'without', label: t('circle.vandaag.plus_send_without') },
      { how: 'written', label: t('circle.vandaag.plus_send_written') },
      { how: 'no', label: t('circle.vandaag.plus_send_no') },
    ],
    remember: t('circle.vandaag.plus_send_remember'),
  };
}

/** One line of the row: the kind and how it goes, or the place and that a typed line goes there. */
export const sentUnaskedLine = (e, { t }) => (e.howKey === 'circle.mij.sent_unasked_to'
  ? t(e.howKey, { name: e.name || t('circle.screens.untitled') }) : `${t(e.kindKey)}: ${t(e.howKey)}`);

/**
 * A persona's row; `null` when nothing is on its list.
 * @param {{id: string, properties?: object}} persona @param {{general?: object|null}} [o]
 */
export function sentUnaskedRow(persona = {}, { general = null } = {}) {
  const byId = { ...(general?.id ? { [general.id]: general } : {}), ...(persona?.id ? { [persona.id]: persona } : {}) };
  const kinds = sentUnaskedFor((id) => byId[id] ?? null, persona?.id, { defaultProfileId: general?.id ?? null });
  const entries = SEND_KINDS.filter((k) => kinds[k]).map((k) => ({
    kind: k,
    kindKey: KIND_KEYS[k],
    howKey: HOW_KEYS[kinds[k]],
    remove: { app: 'agents', opId: 'setSentUnasked', args: { id: persona.id, kind: k, how: 'ask' } },
  }));
  const places = sentUnaskedTo((id) => byId[id] ?? null, persona?.id, { defaultProfileId: general?.id ?? null });
  for (const [ref, name] of Object.entries(places)) {
    entries.push({ kind: ref, name, howKey: 'circle.mij.sent_unasked_to', remove: { app: 'agents', opId: 'setSentUnasked', args: { id: persona.id, to: ref, how: 'ask' } } });
  }
  return entries.length ? { labelKey: 'circle.mij.sent_unasked', removeKey: 'circle.mij.sent_unasked_remove', entries } : null;
}
