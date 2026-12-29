/**
 * THE CONTACT THREAD HEADER WITHOUT A LOCK IN THE NORMAL CASE (Frits 2026-12-28): nothing when messages are sealed to
 * the person, one plain line ("Locked to one of their devices") with its explanation behind a tap in the weaker case.
 * Silence now means the strong case, so a status the app could not read shows the weaker line, never nothing; the
 * strong case stays findable in words on a tap on the contact's name.
 */
import { describe, it, expect } from 'vitest';
import { contactSealMark, contactSealUnknown } from '../../src/v2/contactSealMark.js';

describe('the contact thread header', () => {
  it('sealed to the person: no line in the header, the words behind a tap on the name', () => {
    const m = contactSealMark({ sealed: 'person' });
    expect(m.header).toBeNull();
    expect(m.nameKey).toBe('circle.contacts.sealed_person');
  });
  it('sealed to a device: one plain line, its explanation behind a tap, no lock glyph', () => {
    const m = contactSealMark({ sealed: 'device' });
    expect(m.header).toEqual({ key: 'circle.contacts.sealed_device', explainKey: 'circle.contacts.sealed_device_explain' });
    expect(m.nameKey).toBe('circle.contacts.sealed_device');
  });
  it('a status that could not be read shows the weaker line, never nothing', () => {
    expect(contactSealUnknown().header?.key).toBe('circle.contacts.sealed_device');
    expect(contactSealMark(null).header?.key).toBe('circle.contacts.sealed_device');
  });
});
