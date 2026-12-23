// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The phone's "Advanced" fold in Circle settings folds everything it names (alphaSurface.js ADVANCED_SETTINGS).
 *
 * The advanced policy axes (default view, LLM as a tool, agents, reveal policy, deciding time, …) were drawn below the
 * fold's button whether or not it was open, so a member saw the whole list at once; the web folds them in its
 * `<details>` (found walking the wake switch, 2026-12-22). `src/screens/**` cannot be rendered under vitest, so the
 * paint is pinned as source text: every place the screen picks what IS advanced also asks whether the fold is open.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleSettingsScreen.js', import.meta.url)), 'utf8');

describe('the Advanced fold in Circle settings', () => {
  it('every advanced pick is drawn only while the fold is open', () => {
    const picks = src.split('\n').filter((l) => /(?<!!)isAdvancedSetting\(/.test(l) && !/^\s*import /.test(l));
    expect(picks.length).toBeGreaterThan(0);
    for (const line of picks) expect(line, line.trim()).toMatch(/advancedOpen/);
  });
});
