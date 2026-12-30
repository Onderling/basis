/**
 * What a direct message to a contact is sealed to — as the thread header says it, on both shells.
 *
 * The truth is the agent's (`contactSeal.statusFor(webid)`: the same resolution the seal itself uses — my current
 * person key AND the contact's known key → sealed to the PERSON; otherwise the turn goes sealed to the device only,
 * as before). This module only projects that status onto the one locale key each shell paints; nothing here decides.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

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

/** How long the header waits for the status read before it says the weaker line (a shared circle's roster can hang). */
export const CONTACT_SEAL_READ_WAIT_MS = param({ key: 'contactSeal.statusReadWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 8000 });

/**
 * THE HEADER FOLLOWS THE STATUS READ, with a limit. Both shells paint `contactSealChecking()` first and then call this:
 * it paints `contactSealMark(status)` when the read lands, `contactSealUnknown()` when it fails or there is no reader,
 * and `contactSealUnknown()` too once the wait is over without an answer, so "Checking…" never stays up for good. A read
 * that lands after the wait still paints its answer. The returned stop ends it (the thread closed): nothing paints after.
 * @param {{ statusFor?: Function|null, peerAddr?: string|null, contactId?: string|null, paint: (mark: object) => void,
 *   waitMs?: number, setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} a
 * @returns {() => void} stop
 */
export function followContactSeal({ statusFor, peerAddr, contactId = null, paint, waitMs = CONTACT_SEAL_READ_WAIT_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let live = true;
  let landed = false;
  const show = (mark) => { if (live) paint(mark); };
  if (typeof statusFor !== 'function' || !peerAddr) { show(contactSealUnknown()); return () => { live = false; }; }
  const timer = setTimer(() => { if (!landed) show(contactSealUnknown()); }, waitMs);
  const land = (mark) => { landed = true; clearTimer(timer); show(mark); };
  Promise.resolve().then(() => statusFor(peerAddr, { contactId })).then((status) => land(contactSealMark(status)), () => land(contactSealUnknown()));
  return () => { live = false; clearTimer(timer); };
}
