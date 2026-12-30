/**
 * THE FEEDBACK CONTACT IS CALLED "FEEDBACK", FROM THE LOCALE (Frits 2026-12-22). Its card names the maker's device
 * ("Onderling"), which is also what the help bot and the app's own sender are called; so the person saw three
 * "Onderling"s. Every shell draws a contact's name through `nameShown` from the roster `loadContactRoster` reads: the
 * roster marks the row the build's feedback card names, and `nameShown` says the locale's word for it, whatever the
 * card says.
 */
import { describe, it, expect } from 'vitest';
import { encodeContactCard } from '../../../pinboard/src/lib/contactCard.js';
import { loadContactRoster } from '../../src/v2/contactsSource.js';
import { nameShown } from '../../src/v2/personLabel.js';
import { contactRowView } from '../../src/v2/listRows.js';

const FEEDBACK = 'https://id.example/onderling-feedback';
const CARD = `onderling-contact://${encodeContactCard({ webid: FEEDBACK, displayName: 'Onderling' })}`;
const t = (k) => (k === 'circle.feedback.contact_name' ? 'Feedback' : k);
const callSkill = async (app, op) => (op === 'listContacts'
  ? { contacts: [{ webid: FEEDBACK, displayName: 'Onderling' }, { webid: 'bb22', displayName: 'Bea' }] }
  : op === 'listGroupMembers' ? { members: [] } : op === 'listMyCircles' ? { circles: [] } : op === 'listSharedCards' ? { links: [] } : null);

describe('the feedback contact is named from the locale', () => {
  it('the roster marks the row the build card names, and only that one', async () => {
    const rows = await loadContactRoster({ peerGraph: null, agent: null, callSkill, feedbackCard: CARD });
    const fb = rows.find((r) => r.contactId === FEEDBACK);
    expect(fb?.feedback).toBe(true);
    expect(rows.find((r) => r.contactId === 'bb22')?.feedback).not.toBe(true);
  });
  it('the row and the thread header say the locale word, whatever the card says', async () => {
    const rows = await loadContactRoster({ peerGraph: null, agent: null, callSkill, feedbackCard: CARD });
    const fb = rows.find((r) => r.contactId === FEEDBACK);
    expect(nameShown(fb, t)).toBe('Feedback');
    expect(contactRowView(fb, {}, t).name).toBe('Feedback');
    expect(nameShown(rows.find((r) => r.contactId === 'bb22'), t)).toBe('Bea');
  });
  it('a build without a feedback card marks nothing', async () => {
    const rows = await loadContactRoster({ peerGraph: null, agent: null, callSkill, feedbackCard: null });
    expect(rows.some((r) => r.feedback === true)).toBe(false);
  });
});
