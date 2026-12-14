// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A TYPED RECOVERY PHRASE DOES NOT OUTLIVE THE WIZARD (ledger L1485, Fable by adb on the Samsung 2026-12-11): the
 * phone's restore wizard is a modal that stays mounted and is only hidden, so Cancel, the back button and a tap
 * outside left the 24 words in its state, and opening it again showed them ("47 word(s)" once a second phrase was
 * typed behind them). However the sheet is left, the phrase and everything typed with it go back to the fresh state.
 *
 * The web wizard builds a fresh state every time it opens (`renderRestoreFromMnemonicWizard` → `initialState()`),
 * so it has no such hole; this pins both. `src/rn/**` cannot render under vitest, so the phone half is pinned as
 * source text, as rnWizardsFollowTheme.test.js does.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { initialState } from '../src/core/wizards/restoreFromMnemonicState.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('the restore wizard forgets a typed phrase when it is left', () => {
  it('the fresh state holds no phrase', () => {
    expect(initialState().mnemonic).toBe('');
  });

  it('phone: the modal goes back to the fresh state whenever it is hidden, whichever way it was left', () => {
    const src = read('../src/rn/wizards/restoreFromMnemonicWizardModal.js');
    expect(src, 'the modal never resets its state when it is hidden').toMatch(/useEffect\(\(\) => \{\s*if \(!visible\) setState\(initialState\(\)\);\s*\}, \[visible\]\)/);
  });

  it('web: every open renders from a fresh state', () => {
    const src = read('../src/web/wizards/restoreFromMnemonicWizard.js');
    expect(src).toMatch(/export function renderRestoreFromMnemonicWizard\(opts\) \{[\s\S]{0,200}const state = initialState\(\);/);
  });
});
