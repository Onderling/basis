// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * MY ASK'S ROW SAYS WHAT I ASKED, AND AN ANSWER COUNTS AS HEARD. A walk on two phones found the asker reading "Your ask,
 * heard by 0" above an answer to it, and not the question's own words. The row is decided once, in the shared model
 * (`myAsks[].line`): the words asked, heard by at least everyone who answered, the minutes left. Both shells paint it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createNearbyScreen } from '../../src/v2/nearbyScreen.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const T0 = 1_000_000;

describe('my ask\'s row', () => {
  const ask = { id: 'k1', text: 'Wie heeft een ladder?', createdAt: T0, expiresAt: T0 + 10 * 60_000 };
  const model = (entry) => {
    const screen = createNearbyScreen({ myAsks: () => [entry], now: () => T0 + 60_000, t: (k) => k });
    screen.open();
    return screen.model().myAsks[0];
  };

  it('names the question in its own words, and the minutes it still stands', () => {
    const row = model({ ask, heard: 2, answers: [] });
    expect(row.line).toEqual({ key: 'circle.nearbyScreen.my_ask_row', vars: { text: 'Wie heeft een ladder?', heard: 2, min: 9 } });
    for (const bundle of [en, nl]) expect(bundle.nearbyScreen.my_ask_row.text).toContain('{{text}}');
  });

  it('an answer proves it was heard: never "heard by 0" above an answer', () => {
    const row = model({ ask, heard: 0, answers: [{ from: 'room-b', text: 'ik' }, { from: 'room-c', text: 'ik ook' }, { from: 'room-b', text: 'nog een' }] });
    expect(row.line.vars.heard).toBe(2);
  });

  it('both shells paint the model\'s line, and compute none of their own', () => {
    const web = read('../../web/v2/circleNearby.js');
    const mobile = read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js');
    for (const src of [web, mobile]) {
      expect(src.includes("'circle.nearbyScreen.my_ask_row'")).toBe(false);
      expect(/e\.line\.key,\s*e\.line\.vars/.test(src)).toBe(true);
    }
  });
});
