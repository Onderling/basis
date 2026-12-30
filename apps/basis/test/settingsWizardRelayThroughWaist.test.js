// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE PHONE SETTINGS WIZARD SETS THE CONNECTION POINT THROUGH THE WAIST (ledger L1272). Its relay save and clear were a
 * copy of the shared `set-relay` op done on the transport from the screen, in English, and kept the address under
 * 'relay/url', a key boot never reads: a point set there was gone after a restart. Now both call `set-relay`, which
 * checks the address, keeps it under the key boot reads, connects and words each outcome. `src/rn/**` cannot render
 * under vitest, so the wizard is pinned as source text (as rnWizardsFollowTheme.test.js does).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/rn/wizards/settingsWizardModal.js', import.meta.url), 'utf8');

describe('the phone settings wizard and its connection point', () => {
  it('saves and clears through the shared set-relay op', () => {
    expect(src).toMatch(/callSkill\('basis', 'set-relay', args\)/);
    expect(src).toMatch(/runSetRelay\(\{ url: relayInput\.trim\(\) \}\)/);
    expect(src).toMatch(/runSetRelay\(\{ clear: true \}/);
  });
  it('never drives the transport or the vault itself', () => {
    expect(src).not.toMatch(/agent\??\.relay\??\.(connect|disconnect)\(/);
    expect(src).not.toMatch(/agent\??\.vault/);
    expect(src).not.toMatch(/'relay\/url'/);
  });
});
