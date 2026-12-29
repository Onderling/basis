/**
 * THE CONTACT THREAD HEADER WITHOUT A LOCK IN THE NORMAL CASE (Frits 2026-12-28): nothing when messages are sealed to
 * the person, one plain line ("Locked to one of their devices") with its explanation behind a tap in the weaker case.
 * Silence now means the strong case, so a status the app could not read shows the weaker line, never nothing; the
 * strong case stays findable in words on a tap on the contact's name.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { contactSealMark, contactSealUnknown, contactSealChecking, followContactSeal, CONTACT_SEAL_READ_WAIT_MS } from '../../src/v2/contactSealMark.js';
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

// THE STATUS READ HAS A LIMIT (L2091, from the #2215 review): a read that hangs (a shared circle's roster that never
// answers) kept "Checking how this is locked…" up for good. After the register's wait the header falls back to the
// weaker line; a read that lands later still paints its answer.
describe('following the seal status', () => {
  afterEach(() => { vi.useRealTimers(); });
  const never = () => new Promise(() => {});
  it('a read that never lands: the weaker line after the wait, not "checking" for good', async () => {
    vi.useFakeTimers();
    const painted = [];
    followContactSeal({ statusFor: never, peerAddr: 'cor', contactId: 'cor', paint: (m) => painted.push(m.level) });
    await vi.advanceTimersByTimeAsync(CONTACT_SEAL_READ_WAIT_MS - 1);
    expect(painted, 'nothing before the wait is over').toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(painted).toEqual(['device']);
  });
  it('the wait is a registered parameter, a few seconds', () => {
    expect(CONTACT_SEAL_READ_WAIT_MS).toBeGreaterThanOrEqual(1000);
    expect(CONTACT_SEAL_READ_WAIT_MS).toBeLessThanOrEqual(30_000);
  });
  it('a read that lands in time paints its answer once, and the wait paints nothing after it', async () => {
    vi.useFakeTimers();
    const painted = [];
    const seen = [];
    followContactSeal({ statusFor: async (a, o) => { seen.push([a, o]); return { sealed: 'person' }; }, peerAddr: 'cor', contactId: 'cor@p', paint: (m) => painted.push(m.level) });
    await vi.advanceTimersByTimeAsync(CONTACT_SEAL_READ_WAIT_MS * 2);
    expect(painted).toEqual(['person']);
    expect(seen, 'the thread\'s contact id goes with the read').toEqual([['cor', { contactId: 'cor@p' }]]);
  });
  it('a read that lands after the wait still paints its answer', async () => {
    vi.useFakeTimers();
    const painted = [];
    let land;
    followContactSeal({ statusFor: () => new Promise((r) => { land = r; }), peerAddr: 'cor', paint: (m) => painted.push(m.level) });
    await vi.advanceTimersByTimeAsync(CONTACT_SEAL_READ_WAIT_MS);
    land({ sealed: 'person' });
    await vi.advanceTimersByTimeAsync(0);
    expect(painted).toEqual(['device', 'person']);
  });
  it('a failed read, or no reader: the weaker line at once', async () => {
    const painted = [];
    followContactSeal({ statusFor: async () => { throw new Error('x'); }, peerAddr: 'cor', paint: (m) => painted.push(m.level) });
    followContactSeal({ statusFor: null, peerAddr: 'cor', paint: (m) => painted.push(m.level) });
    await new Promise((r) => setTimeout(r, 0));
    expect(painted).toEqual(['device', 'device']);
  });
  it('stopped (the thread closed): nothing is painted after', async () => {
    vi.useFakeTimers();
    const painted = [];
    const stop = followContactSeal({ statusFor: never, peerAddr: 'cor', paint: (m) => painted.push(m.level) });
    stop();
    await vi.advanceTimersByTimeAsync(CONTACT_SEAL_READ_WAIT_MS * 2);
    expect(painted).toEqual([]);
  });
});
