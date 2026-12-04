// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A held circle asks again when someone in it is heard (heldCircleHeard.js), once per quiet window, and only while it
 * is held; the agent's inbound path hands it every frame that names a circle (realAgent `routedOnPeerMessage`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHeldCircleAsk } from '../../src/v2/heldCircleHeard.js';

describe('a held circle asks again when someone in it is heard', () => {
  it('asks a held circle once per window; never an answered circle, never when the device is not held', async () => {
    let t = 0; let deviceHeld = true;
    const heldCircles = new Set(['c1']);
    const asked = [];
    const h = createHeldCircleAsk({
      held: () => deviceHeld,
      heldOf: async (ids) => ids.filter((c) => heldCircles.has(c)),
      lanes: () => ['membership', 'governance'],
      ask: (c, lanes) => { asked.push([c, lanes]); },
      quietMs: 1000, now: () => t,
    });
    expect(await h.heard('c1')).toBe(true);
    expect(await h.heard('c1')).toBe(false);          // the same window: one ask
    expect(await h.heard('c2')).toBe(false);          // not held there
    t = 1500;
    expect(await h.heard('c1')).toBe(true);           // the next window
    heldCircles.delete('c1'); t = 3000;
    expect(await h.heard('c1')).toBe(false);          // answered meanwhile
    deviceHeld = false; heldCircles.add('c1'); t = 5000;
    expect(await h.heard('c1')).toBe(false);          // the hold lifted everywhere
    expect(asked).toEqual([['c1', ['membership', 'governance']], ['c1', ['membership', 'governance']]]);
  });

  it('the agent hands it every inbound frame that names a circle, before the shell router', () => {
    const src = readFileSync(fileURLToPath(new URL('../../src/core/agent/realAgent.js', import.meta.url)), 'utf8');
    const at = src.indexOf('const verdict = onPeerMessage?.(env);');
    expect(at).toBeGreaterThan(0);
    expect(src.slice(at - 600, at)).toMatch(/heldCircleAsk\.heard\(/);
  });
});
