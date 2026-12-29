/**
 * THE CONTACT THREAD HEADER WITHOUT A LOCK IN THE NORMAL CASE (Frits 2026-12-28): nothing when messages are sealed to
 * the person, one plain line ("Locked to one of their devices") with its explanation behind a tap in the weaker case.
 * Silence now means the strong case, so a status the app could not read shows the weaker line, never nothing; the
 * strong case stays findable in words on a tap on the contact's name.
 */
import { describe, it, expect } from 'vitest';
import { contactSealMark, contactSealUnknown, contactSealChecking } from '../../src/v2/contactSealMark.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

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
  it('before the status read lands: a neutral line, never silence (silence is the strong case)', () => {
    const m = contactSealChecking();
    expect(m.level).toBe('checking');
    expect(m.header).toEqual({ key: 'circle.contacts.sealed_checking', explainKey: 'circle.contacts.sealed_checking_explain' });
    for (const [lang, d] of [['en', en], ['nl', nl]]) {
      for (const k of [m.header.key, m.header.explainKey]) expect(d.contacts?.[k.split('.').pop()]?.text, `${lang}: ${k}`).toBeTruthy();
    }
  });
});
