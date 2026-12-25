/**
 * WHAT GOES TO A COMPANY'S MODEL WITHOUT ASKING, per persona: the one list behind every "do not ask again". Today it
 * holds KINDS of value (`kinds`): a bank account, a citizen number, a phone number, an e-mail address, each with the
 * answer the person gave when they ticked the box, "as written" or "without it". A kind that is not on it is asked about.
 * Kept on the persona as `_send.unasked`, inherited from the default persona like any property. A machine key: only the
 * list's own op, which weighs as the person's control, writes it, so the "+" can never offer to change it.
 */
import { resolveProperty } from './profileProperties.js';

/** The profile property that holds the list. */
export const SENT_UNASKED_KEY = '_send.unasked';
/** The kinds of value the check on the device knows by their form. */
export const SEND_KINDS = Object.freeze(['iban', 'bsn', 'phone', 'email']);
/** What a kind on the list may say. */
export const SEND_HOWS = Object.freeze(['written', 'without']);

const clean = (kinds) => Object.fromEntries(SEND_KINDS.filter((k) => SEND_HOWS.includes(kinds?.[k])).map((k) => [k, kinds[k]]));

/**
 * The kinds on a persona's list: its own list, else the default persona's, else none. Anything unknown is dropped (and
 * so asked about).
 * @param {(id: string) => object|null} getProfile @param {string} personaId
 * @param {{ defaultProfileId?: string|null }} [opts]
 * @returns {Record<string, 'written'|'without'>}
 */
export function sentUnaskedFor(getProfile, personaId, { defaultProfileId = null } = {}) {
  return clean(resolveProperty(getProfile, personaId, SENT_UNASKED_KEY, { defaultProfileId })?.kinds);
}

/**
 * The list with one kind set, or taken off (`how` null). What else the list holds stays.
 * @param {object|null} list @param {string} kind @param {'written'|'without'|null} how
 * @returns {object|null} the new list, or null for a kind or an answer it does not know
 */
export function withSentUnasked(list, kind, how) {
  if (!SEND_KINDS.includes(kind) || !(how === null || SEND_HOWS.includes(how))) return null;
  const { [kind]: _gone, ...rest } = clean(list?.kinds);
  return { ...(list ?? {}), kinds: how ? { ...rest, [kind]: how } : rest };
}
