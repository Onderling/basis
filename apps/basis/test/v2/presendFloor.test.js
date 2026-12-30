/**
 * The pre-send floor — a contact that declares `redact: 'pre-send'` gets the participant's text
 * redacted ON THIS DEVICE before anything leaves it. The floor is a property of the CONTACT (its
 * card declares it), never of one bot's code: basis runs @onderling/redaction with the platform
 * default ruleset, or with the ruleset the card ships as data.
 */
import { describe, it, expect } from 'vitest';
import { presendFloorFor, applyPresendFloor, PRESEND_DEFAULT_CONFIG } from '../../src/v2/presendFloor.js';

describe('presendFloorFor — what a contact record declares', () => {
  it('is null for a contact that declares nothing (a person, a bot without the flag)', () => {
    expect(presendFloorFor(null)).toBeNull();
    expect(presendFloorFor({ pubKey: 'x' })).toBeNull();
    expect(presendFloorFor({ pubKey: 'x', redact: 'post-receipt' })).toBeNull();
  });
  it("'pre-send' as a bare string → the platform default ruleset", () => {
    const cfg = presendFloorFor({ pubKey: 'x', redact: 'pre-send' });
    expect(cfg).toBe(PRESEND_DEFAULT_CONFIG);
  });
  it('an object with mode pre-send and its own rules → the declared rules (data from the card)', () => {
    const cfg = presendFloorFor({ redact: { mode: 'pre-send', rules: [{ type: 'code', pattern: 'X-\\d+' }], placeholders: { code: '[code]' } } });
    expect(cfg.rules).toHaveLength(1);
    expect(applyPresendFloor('ticket X-42 please', cfg).text).toBe('ticket [code] please');
  });
});

describe('applyPresendFloor — the default ruleset', () => {
  it('redacts a BSN (11-proef), an IBAN, a Dutch phone number and an e-mail address', () => {
    const r = applyPresendFloor('bel 06 12345678, bsn 123456782, NL91ABNA0417164300, mail jan@example.org', PRESEND_DEFAULT_CONFIG);
    expect(r.text).not.toMatch(/123456782|0417164300|jan@example\.org|12345678/);
    expect(r.hits.map((h) => h.type).sort()).toEqual(['bsn', 'email', 'iban', 'phone']);
  });
  it('leaves an ordinary sentence alone and reports no hits', () => {
    const r = applyPresendFloor('de wachtlijst is te lang', PRESEND_DEFAULT_CONFIG);
    expect(r).toEqual({ text: 'de wachtlijst is te lang', hits: [] });
  });
  it('keeps a nine-digit number that fails the 11-proef (not a BSN)', () => {
    expect(applyPresendFloor('order 123456789', PRESEND_DEFAULT_CONFIG).text).toBe('order 123456789');
  });
});

describe('applyPresendFloor — phone numbers: Dutch mobile and landline, and international', () => {
  const types = (text) => applyPresendFloor(text, PRESEND_DEFAULT_CONFIG).hits.map((h) => h.type);
  const HIT = [
    // Dutch mobile
    '06 12345678', '06-12345678', '0612345678', '06 1234 5678', '06-12 34 56 78', '+31 6 12345678', '+31612345678', '0031 6 1234 5678',
    // Dutch landline: two-, three- and four-digit area codes, with or without spaces, dashes or brackets
    '010-1234567', '020 123 4567', '0201234567', '0592-123456', '0592 12 34 56', '(020) 1234567', '+31 (0)20 123 4567', '088 1234567',
    // international: any country code, a + or a 00 prefix
    '+44 20 7946 0958', '+32 470 12 34 56', '+33 1 23 45 67 89', '+49 30 12345678', '0049 30 12345678', '+1 (555) 123-4567', '+351 912 345 678',
  ];
  for (const n of HIT) {
    it(`redacts "${n}" as one phone number`, () => {
      const r = applyPresendFloor(`bel me op ${n} morgen`, PRESEND_DEFAULT_CONFIG);
      expect(r.text).toBe('bel me op [phone] morgen');
      expect(r.hits).toEqual([{ type: 'phone', value: n }]);
    });
  }

  const MISS = [
    // dates and times
    'op 24-12-2026', 'op 2026-12-24', 'op 01-02-2026 13 uur', 'om 09:30', 'om 13.45 uur', 'op 24/12/2026',
    // amounts
    '€ 1.250,00', '€ 0,95', 'EUR 1.250.000', '+5 punten', 'versie 2.0.1',
    // a postcode with a house number
    '1012 AB 12', '3011AB 120',
    // order and tracking numbers
    'bestelnummer 1234567890', 'order 302-1234567-1234567', 'track & trace 3SABCD1234567890', 'zending JVGL01234567890123',
    // an IBAN with a typo (fails its check, so it is not an IBAN either; it must not turn into a phone)
    'NL91 ABNA 0417 1643 01',
  ];
  for (const t of MISS) {
    it(`leaves "${t}" alone`, () => {
      expect(applyPresendFloor(t, PRESEND_DEFAULT_CONFIG)).toEqual({ text: t, hits: [] });
    });
  }

  it('a BSN stays a BSN and a phone number stays a phone: neither takes the other, none fires twice', () => {
    expect(types('bsn 123456782')).toEqual(['bsn']);
    // 123456782 passes the 11-proef on its own: inside an international number it is part of the phone
    expect(types('bel +32 123456782')).toEqual(['phone']);
    expect(types('bsn 123456782, bel 020 123 4567')).toEqual(['phone', 'bsn']);
    expect(types('NL91 ABNA 0417 1643 00')).toEqual(['iban']);
  });

  it('two numbers in one line are two hits, not one glued together', () => {
    const r = applyPresendFloor('06 12345678 of 020 123 4567', PRESEND_DEFAULT_CONFIG);
    expect(r.text).toBe('[phone] of [phone]');
  });
});
