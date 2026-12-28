/**
 * The own "+" whose own model refused or could not be reached says the provider's own reason and where the setting
 * is: Settings → Assistant → the endpoint (the section the model setting lives in), never Settings → Appearance, and
 * never a guess ("your key or your credit?") in place of what the provider answered.
 */
import { describe, it, expect } from 'vitest';
import { plusModelDownAnswer, ownModelSettingPath } from '../../src/assistant/plusDoor.js';
import { providerReason } from '../../src/v2/modelWatch.js';
import nl from '../../src/locales/circle.nl.json';
import en from '../../src/locales/circle.en.json';

const get = (bundle, key) => key.replace(/^circle\./, '').split('.').reduce((o, p) => o?.[p], bundle);
const textOf = (bundle, key) => { const v = get(bundle, key); return typeof v === 'string' ? v : v?.text; };
const tOf = (bundle) => (k, v) => { const s = textOf(bundle, k) ?? k; return v ? s.replace(/{{(\w+)}}/g, (_, n) => v[n] ?? '') : s; };
const unreachable = (error) => ({ reason: 'unreachable', error });

const VERSION_REFUSAL = Object.assign(new Error('cloud: 400 {"error":{"message":"The minimum client version is v1.46. Please upgrade the proxy","type":"invalid_request_error"}}'),
  { code: 'PROVIDER_ERROR', status: 400 });

describe('the provider\'s own reason', () => {
  it('is read from the answer\'s JSON, without the route label or the status', () => {
    expect(providerReason(VERSION_REFUSAL)).toBe('The minimum client version is v1.46. Please upgrade the proxy');
  });
  it('is the plain text when the answer is no JSON', () => {
    expect(providerReason(Object.assign(new Error('privatemode: 401 Connection error. (doing attest request: Unauthorized (status code: 401))'), { status: 401 })))
      .toBe('Connection error. (doing attest request: Unauthorized (status code: 401))');
  });
  it('is empty for no error', () => { expect(providerReason(null)).toBe(''); });
});

describe('the own "+" says it, and where the setting is', () => {
  for (const [lang, bundle] of [['nl', nl], ['en', en]]) {
    it(`${lang}: refused names the reason and Settings → Assistant, not Appearance, and guesses nothing`, () => {
      const t = tOf(bundle);
      const said = plusModelDownAnswer(unreachable(VERSION_REFUSAL), { t });
      expect(said).toContain('The minimum client version is v1.46');
      expect(said).toContain(t('circle.settings_home.assistant'));
      expect(said).not.toContain(t('circle.settings_home.appearance'));
      expect(said).not.toMatch(/credit|tegoed/i);
    });
    it(`${lang}: not reachable names the reason and the setting too`, () => {
      const t = tOf(bundle);
      const said = plusModelDownAnswer(unreachable(new Error('fetch failed: ECONNREFUSED')), { t });
      expect(said).toContain('ECONNREFUSED');
      expect(said).toContain(ownModelSettingPath({ t }));
    });
  }
  it('the way to the setting is the Assistant section of the settings', () => {
    const keys = [];
    ownModelSettingPath({ t: (k) => { keys.push(k); return k; } });
    expect(keys).toEqual(['circle.settings_home.title', 'circle.settings_home.assistant', 'circle.userLlm.title']);
  });
});
