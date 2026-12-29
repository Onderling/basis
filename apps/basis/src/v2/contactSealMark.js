/**
 * What a direct message to a contact is sealed to — as the thread header says it, on both shells.
 *
 * The truth is the agent's (`contactSeal.statusFor(webid)`: the same resolution the seal itself uses — my current
 * person key AND the contact's known key → sealed to the PERSON; otherwise the turn goes sealed to the device only,
 * as before). This module only projects that status onto the one locale key each shell paints; nothing here decides.
 */
export const CONTACT_SEAL_LEVEL = Object.freeze({ PERSON: 'person', DEVICE: 'device', CHECKING: 'checking' });

const KEY = Object.freeze({
  [CONTACT_SEAL_LEVEL.PERSON]: 'circle.contacts.sealed_person',
  [CONTACT_SEAL_LEVEL.DEVICE]: 'circle.contacts.sealed_device',
});

const EXPLAIN_DEVICE = 'circle.contacts.sealed_device_explain';

/**
 * What the thread paints. Silence means the strong case: sealed to the PERSON, the header holds no line at all, and the
 * words are behind a tap on the contact's name (`nameKey`). Sealed to a DEVICE only, one plain line and its explanation
 * behind a tap (`header`). A status that is not 'person' (unknown, not read) is the weaker case, so a failed read can
 * never pass for the strong one.
 * @param {{ sealed?: string } | null | undefined} status  the agent's `contactSeal.statusFor(webid)` result
 * @returns {{ level: 'person'|'device', key: string, nameKey: string, header: { key: string, explainKey: string } | null }}
 */
export function contactSealMark(status) {
  const level = status?.sealed === CONTACT_SEAL_LEVEL.PERSON ? CONTACT_SEAL_LEVEL.PERSON : CONTACT_SEAL_LEVEL.DEVICE;
  const key = KEY[level];
  return { level, key, nameKey: key, header: level === CONTACT_SEAL_LEVEL.PERSON ? null : { key, explainKey: EXPLAIN_DEVICE } };
}

/** The mark when the status could not be read (no seal resolution on this agent, or the read failed): the weaker case. */
export const contactSealUnknown = () => contactSealMark(null);

/**
 * The mark BEFORE the status read lands (it may read shared circles' rosters): a neutral line, never silence. Silence
 * is the strong case, so an empty header while the read is still out would claim it early. Both shells paint this
 * first and replace it with `contactSealMark(status)` or `contactSealUnknown()`.
 */
export const contactSealChecking = () => {
  const key = 'circle.contacts.sealed_checking';
  return { level: CONTACT_SEAL_LEVEL.CHECKING, key, nameKey: key, header: { key, explainKey: 'circle.contacts.sealed_checking_explain' } };
};
