/**
 * A ceremony that did what it could and says what is left — a revoke from a device without the general persona — ends
 * as DONE with its own line, never as a failure with a retry (retrying would do the same part again and nothing more).
 */
import { describe, it, expect } from 'vitest';
import { ceremonyOutcomeText, ceremonyFinished } from '../../src/v2/ceremonyOutcome.js';
import { restoreFinishOutcome } from '../../src/v2/restoreFinishView.js';
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const t = (key) => key.split('.').slice(1).reduce((o, k) => o?.[k], nl)?.text ?? key.split('.').slice(1).reduce((o, k) => o?.[k], nl) ?? key;

describe('a partial ceremony', () => {
  it('is finished, like ok — and a failure is not', () => {
    expect(ceremonyFinished('ok')).toBe(true);
    expect(ceremonyFinished('partial')).toBe(true);
    expect(ceremonyFinished('wrong-phrase')).toBe(false);
    expect(ceremonyFinished(null)).toBe(false);
  });
  it('says what is left, in its own words', () => {
    const line = ceremonyOutcomeText({ keyPrefix: 'revoke', outcome: 'partial', t });
    expect(line).toMatch(/algemene persona/);
    expect(line).not.toBe('circle.revoke.outcome_partial');
  });
  it('a key that was not renewed is its own line, behind both doors; a circle left out comes first', () => {
    for (const keyPrefix of ['revoke', 'replace']) {
      expect(ceremonyOutcomeText({ keyPrefix, outcome: 'partial', out: { undone: ['person-key:default'] }, t })).toMatch(/sleutel kon niet overal worden vernieuwd/);
    }
    expect(ceremonyOutcomeText({ keyPrefix: 'revoke', outcome: 'partial', out: { undone: ['general-circles', 'person-key:p-1'] }, t })).toMatch(/algemene persona/);
  });
  it('a removal that waits for this device to catch up never says every circle refuses the device, at any door', () => {
    for (const out of [{ rekey: { behindIn: ['c1'] } }, { rekey: { ok: true }, personaRekeys: { 'p-1': { behindIn: ['c2'] } } }]) {
      for (const keyPrefix of ['revoke', 'replace']) {
        expect(ceremonyOutcomeText({ keyPrefix, outcome: 'ok', out, t })).toBe(nl.revoke.not_finished);
      }
      expect(ceremonyOutcomeText({ keyPrefix: 'revoke', outcome: 'partial', out, t }), 'beside what is left elsewhere').toMatch(/algemene persona[^]*nog niet klaar/);
      expect(restoreFinishOutcome({ produces: { intent: 'lost' }, steps: { retire: { outcome: 'ok', out } } }).messageKey).toBe('circle.revoke.not_finished');
    }
    expect(ceremonyOutcomeText({ keyPrefix: 'revoke', outcome: 'ok', out: { rekey: { ok: true } }, t })).toBe(nl.revoke.done);
  });
});
