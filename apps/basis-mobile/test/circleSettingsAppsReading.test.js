// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The phone's Circle settings read a circle's apps (`policy.apps`) through the one shared reading (circleCatalogueScope.js):
 * unset is every circle app, an explicit empty list is none, the same on both shells (the web read an empty list as all,
 * the phone as none). `src/screens/**` cannot be rendered under vitest, so the reading is pinned as source text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleSettingsScreen.js', import.meta.url)), 'utf8');

describe('a circle\'s apps in Circle settings', () => {
  it('are read through the shared reading, never from policy.apps by hand', () => {
    const byHand = src.split('\n').filter((l) => /working\.apps/.test(l) && !/^\s*\/\//.test(l));
    expect(byHand, 'policy.apps read by hand').toEqual([]);
    expect(src).toMatch(/circleAppsOn\(working\)/);
    expect(src).toMatch(/circleAppsNarrowing\(working\)/);
  });
});
