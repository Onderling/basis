// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
// A back link looks the same everywhere (Frits 2026-12-27, phone walk: the Settings home said "← Circles" where a
// circle's screen said "‹ Circles"). One mark, BACK_MARK (src/v2/uiParts.js `backText`), on both shells: no back
// words in a locale start with another arrow, and no shell paints one of its own before a place's name.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BACK_MARK, backText } from '../../src/v2/uiParts.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const LOCALES = ['src/locales/circle.en.json', 'src/locales/circle.nl.json', 'src/locales/host.en.json', 'src/locales/host.nl.json', 'locales/en.json', 'locales/nl.json'];

function strings(obj, path = '', out = []) {
  if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) strings(v, path ? `${path}.${k}` : k, out);
  else if (typeof obj === 'string') out.push([path, obj]);
  return out;
}

describe('one back mark, both shells', () => {
  it('the shared back words are "‹ <place>"', () => {
    expect(BACK_MARK).toBe('‹');
    expect(backText('Circles')).toBe('‹ Circles');
  });

  it('no locale string starts with another arrow: a back link wears BACK_MARK', () => {
    for (const f of LOCALES) {
      const bad = strings(JSON.parse(read(`../../${f}`))).filter(([, s]) => /^\s*[←⟵⬅]/.test(s));
      expect(bad, f).toEqual([]);
    }
  });

  it('no shell paints its own arrow before a place\'s name', () => {
    for (const rel of ['../../web/v2/circleApp.js', '../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js']) {
      expect(read(rel), rel).not.toMatch(/`← \$\{/);
    }
  });
});
