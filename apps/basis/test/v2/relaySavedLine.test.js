/**
 * What the Connection field says after a save, one choice both shells paint. The two-phone walk found an emptied
 * field saying "Connected via no connection point", and a placeholder reading ws://…:8787 while wss is required
 * off one's own machine.
 */
import { describe, it, expect } from 'vitest';
import { relaySavedLine, RELAY_URL_PLACEHOLDER } from '../../src/v2/relayPref.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };

describe('relaySavedLine', () => {
  it('a saved address: connected via it', () => {
    expect(relaySavedLine({ ok: true, effective: 'wss://relay.test' })).toEqual({ key: 'circle.mydata.relay_saved', vars: { url: 'wss://relay.test' } });
  });
  it('the field emptied: no connection point, never "connected via"', () => {
    expect(relaySavedLine({ ok: true, effective: '' })).toEqual({ key: 'circle.mydata.relay_cleared' });
    expect(relaySavedLine({ ok: true, effective: null, reload: true })).toEqual({ key: 'circle.mydata.relay_cleared' });
    expect(en.mydata.relay_cleared.text).not.toMatch(/connected via/i);
  });
  it('a host that applies at the next start says so', () => {
    expect(relaySavedLine({ ok: true, effective: 'wss://relay.test', reload: true })).toEqual({ key: 'circle.mydata.relay_saved_reload', vars: { url: 'wss://relay.test' } });
  });
  it('a failure says why', () => {
    expect(relaySavedLine({ ok: false, error: 'refused' })).toEqual({ key: 'circle.mydata.relay_error', vars: { msg: 'refused' } });
    expect(relaySavedLine(null)).toEqual({ key: 'circle.mydata.relay_error', vars: { msg: '' } });
  });
});

describe('the placeholder', () => {
  it('shows a secure address, no port of a developer machine', () => {
    expect(RELAY_URL_PLACEHOLDER).toMatch(/^wss:\/\//);
    expect(RELAY_URL_PLACEHOLDER).not.toMatch(/8787/);
  });
});
