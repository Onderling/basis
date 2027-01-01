// @reads-source: this test reads the locale files as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE FIRST OPEN's words: what Basis is under the title, and a restore line that says what the app does today (Settings,
 * Recovery, Restore), on web as on the phone, from one model (src/v2/firstOpen.js). The old words sent a person to a
 * chat command and promised a restore "in a future update" that exists already. @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderFirstOpen } from '../web/v2/firstOpen.js';
import { FIRST_OPEN_WORDS } from '../src/v2/firstOpen.js';

const loc = (l) => JSON.parse(readFileSync(resolve(__dirname, `../src/locales/circle.${l}.json`), 'utf8'));
const textOf = (d, key) => key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], d);
const said = (d, key) => { const v = textOf(d, key); return typeof v === 'string' ? v : v?.text; };

describe('the first open says what Basis is and where a recovery phrase goes', () => {
  it('web paints the title, what Basis is, the lead, the doors and the restore line, in that order', () => {
    const el = renderFirstOpen(document.createElement('div'), { t: (k) => k, onDoor: () => {} });
    const texts = [...el.querySelectorAll('h1, p, button')].map((n) => n.textContent);
    expect(texts[0]).toBe(FIRST_OPEN_WORDS.titleKey);
    expect(texts[1]).toBe(FIRST_OPEN_WORDS.aboutKey);
    expect(texts[2]).toBe(FIRST_OPEN_WORDS.leadKey);
    expect(texts.at(-1)).toBe(FIRST_OPEN_WORDS.restoreHintKey);
  });

  for (const l of ['en', 'nl']) {
    it(`${l}: every key the model names has words, and none of them is the old chat route`, () => {
      const d = loc(l);
      for (const key of Object.values(FIRST_OPEN_WORDS)) expect(said(d, key), key).toBeTruthy();
      const all = JSON.stringify(d.firstRun);
      expect(all).not.toMatch(/restore-from-mnemonic|← chat|future update|latere update/);
    });

    it(`${l}: the restore line names the labels the person will see on the way`, () => {
      const d = loc(l);
      const hint = said(d, FIRST_OPEN_WORDS.restoreHintKey);
      for (const key of ['circle.firstOpen.continue', 'circle.settings_home.title', 'circle.settings_home.recovery', 'circle.mydata.restore']) {
        expect(hint, key).toContain(said(d, key));
      }
    });
  }
});
