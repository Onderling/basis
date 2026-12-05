/**
 * NKN for one contact, as the thread shows it: the period, an ended one said, and the question on opening a contact
 * whose card names NKN only while NKN is off for them.
 */
import { describe, it, expect } from 'vitest';
import { contactNknState, isNknOnlyContact, contactNknArgs, CONTACT_NKN_ASK, nknSettingsState, nknSettingsArgs } from '../../src/v2/contactNkn.js';

const view = (contacts = {}) => ({ known: true, runsNkn: true, contacts });
const nknOnly = { webid: 'k', nknAddr: 'a'.repeat(64), points: [] };
const both = { webid: 'k', nknAddr: 'a'.repeat(64), points: ['wss://relay.test'] };

describe('NKN for a contact, in the thread', () => {
  it('a contact whose card names NKN only, NKN off: the thread asks', () => {
    expect(isNknOnlyContact(nknOnly)).toBe(true);
    expect(contactNknState({ row: nknOnly, contactId: 'k', view: view() })).toMatchObject({ choice: 'off', on: false, nknOnly: true, ask: true });
  });

  it('switched on: no question, the period shown; ran out: said as ended, and asked again', () => {
    expect(contactNknState({ row: nknOnly, contactId: 'k', view: view({ k: { on: true, period: 'day', until: 5, ended: false } }) })).toMatchObject({ choice: 'day', ask: false, until: 5 });
    expect(contactNknState({ row: nknOnly, contactId: 'k', view: view({ k: { on: false, period: 'hour', until: 1, ended: true } }) })).toMatchObject({ choice: 'off', ended: true, ask: true });
  });

  it('a contact on a connection point too: the switch, no question', () => {
    expect(contactNknState({ row: both, contactId: 'k', view: view() })).toMatchObject({ nknOnly: false, ask: false });
  });

  it('nothing to switch: no NKN address on their card, the box, or a view not known', () => {
    expect(contactNknState({ row: { webid: 'k', points: ['wss://relay.test'] }, contactId: 'k', view: view() })).toBeNull();
    expect(contactNknState({ row: nknOnly, contactId: 'k', view: { known: false, runsNkn: false } })).toBeNull();
    expect(contactNknState({ row: nknOnly, contactId: 'k', view: null })).toBeNull();
  });

  it('the question offers an hour, a day or a week; a pick is the op\'s args', () => {
    expect(CONTACT_NKN_ASK).toEqual(['hour', 'day', 'week']);
    expect(contactNknArgs({ contactId: 'k', choice: 'week' })).toEqual({ scope: 'contact', contactId: 'k', period: 'week' });
    expect(contactNknArgs({ contactId: 'k', choice: 'off', persona: 'p2' })).toEqual({ scope: 'contact', contactId: 'k', period: 'off', persona: 'p2' });
    expect(contactNknArgs({ contactId: 'k', choice: 'forever' })).toBeNull();
  });
});

describe('the connection points screen\'s NKN section', () => {
  it('this profile always, my own devices, and nobody-can-reach from the one view', () => {
    const v = { known: true, runsNkn: true, persona: { on: true, period: 'always' }, ownDevices: { on: false, period: 'day', ended: true }, nobodyCanReach: false };
    expect(nknSettingsState(v)).toEqual({ personaAlways: true, ownDevices: 'off', ownDevicesEnded: true, nobodyCanReach: false });
    expect(nknSettingsState({ known: false, runsNkn: false })).toBeNull();
  });
  it('a switch is the op\'s args; anything else is nothing', () => {
    expect(nknSettingsArgs({ scope: 'persona', choice: 'always' })).toEqual({ scope: 'persona', period: 'always' });
    expect(nknSettingsArgs({ scope: 'persona', choice: 'day' })).toBeNull();
    expect(nknSettingsArgs({ scope: 'ownDevices', choice: 'week', persona: 'p2' })).toEqual({ scope: 'ownDevices', period: 'week', persona: 'p2' });
  });
});
