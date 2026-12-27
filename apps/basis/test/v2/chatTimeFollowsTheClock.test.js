// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A Dutch circle chat said "11:22 PM" (exploratory walk, 2026-10-08): the web bubble formatted its time with the
 * BROWSER's locale (`toLocaleTimeString([])`), not the app's — an English browser painted 12-hour times into a Dutch
 * screen. Bubble times now use `timeWords`, the household's clock every other line already uses ("23:22").
 * The same walk found the nl chat filter saying "Agents" between Dutch chips; nl says "Bots" (the word the Dutch copy
 * uses everywhere else).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { timeWords } from '../../src/v2/whenWords.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('the chat bubble time follows the household clock, not the browser', () => {
  const VIEW = read('../../web/v2/circleView.js');
  const LINE = read('../../src/v2/chatLine.js');
  it('a bubble\'s time is the shared grey line\'s (chatLine.js), with timeWords, never the browser locale', () => {
    // since the filled chat (2026-12-27) the time is a part of chatLineFoot, which both shells paint
    expect(LINE).toMatch(/timeWords\(row\.ts\)/);
    expect(LINE).not.toMatch(/toLocaleTimeString/);
    expect(VIEW).toMatch(/chatLineFoot\(row, \{/);
    expect(VIEW).not.toMatch(/toLocaleTimeString\(\[\]/);
  });
  it('timeWords is 24-hour whatever the runtime locale', () => {
    expect(timeWords(Date.UTC(2026, 9, 8, 23, 22), { tz: 'UTC' })).toBe('23:22');
  });
});
