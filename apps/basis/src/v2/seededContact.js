/**
 * seededContact — a contact card the app ships with. Since 2026-11-03 (Frits) it is OFFERED, not seeded: the feedback door
 * calls `seedContactCard` on the person's own tap, and no shell calls it at boot (a removed contact stays removed).
 * The history below is how it began.
 *
 * The alpha's feedback path (Frits, 2026-09-09): feedback goes to Frits himself — his own account, on an
 * always-on device, added as an ordinary CONTACT in every fresh install. Not a bot, not a form: a person
 * in the Contacten list, reached the way any contact is, whose card was handed out with the app.
 *
 * The card is public information (the profile address, the key, a handle, where they can be found) and
 * rides a build-time variable beside the app-native relay: `VITE_SEEDED_CONTACT_CARD` on web,
 * `EXPO_PUBLIC_SEEDED_CONTACT_CARD` on mobile. On boot, when the card is set and the person is not yet
 * in the book, it goes in through the very path a scanned card takes (`addContactFromQr`) — so the
 * contact carries the card's address, name and points, and is a person, never a bot (a pinboard contact
 * is always a person: `contactsSource.js`). Absent or malformed ⇒ nothing happens, quietly: an install
 * without a seeded contact is not an error state.
 *
 * Idempotent by construction: the book is checked by the card's webid first, so a reboot adds nothing
 * and a person who REMOVED the contact keeps it removed for that launch — and only that launch, which
 * is recorded as a limitation (a removal that should stick needs a remembered "declined" mark).
 *
 * Pure — no DOM, no RN, no env read; each shell hands in its variable.
 */
import { CONTACT_CARD_PREFIX } from './addBot.js';
import { decodeContactCard } from './contactCardLink.js';
import { contactRowNamed } from './contactId.js';
import { bookRowsOf } from './contactsSource.js';

/** The card's webid, or null when the payload is not a readable contact card. */
export function seededContactWebid(payload) {
  if (typeof payload !== 'string' || !payload.startsWith(CONTACT_CARD_PREFIX)) return null;
  return decodeContactCard(payload.trim())?.webid ?? null;
}

/**
 * Add the seeded contact if the card is set and the person is not in the book yet.
 *
 * @param {object} a
 * @param {string|null|undefined} a.payload   the build-time card (`onderling-contact://…`), or nothing
 * @param {(app: string, op: string, args: object) => Promise<any>} a.callSkill   the waist
 * @returns {Promise<{seeded: boolean, reason?: string, webid?: string}>}
 */
export async function seedContactCard({ payload, callSkill } = {}) {
  const trimmed = typeof payload === 'string' ? payload.trim() : '';
  if (!trimmed) return { seeded: false, reason: 'no-card' };
  if (typeof callSkill !== 'function') return { seeded: false, reason: 'unwired' };
  const webid = seededContactWebid(trimmed);
  if (!webid) return { seeded: false, reason: 'malformed-card' };
  let present = false;
  try {
    const r = await callSkill('pinboard', 'listContacts', {});
    present = !!contactRowNamed(bookRowsOf(r), webid);   // the general persona's: the card is added as its contact
  } catch { present = false; }
  if (present) return { seeded: false, reason: 'already-known', webid };
  try {
    const r = await callSkill('pinboard', 'addContactFromQr', { payload: trimmed });
    if (r?.error) return { seeded: false, reason: r.error, webid };
    return { seeded: true, webid };
  } catch (err) {
    return { seeded: false, reason: err?.message ?? String(err), webid };
  }
}
