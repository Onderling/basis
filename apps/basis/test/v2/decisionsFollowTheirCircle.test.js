// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * AN OPEN DECISIONS SCREEN FOLLOWS ITS CIRCLE, ON BOTH SHELLS. A proposal or a vote from another device must paint
 * without leaving the screen (seen on two phones, 2026-11-27: 18 to 40 s, nothing, until back and in again). The agent
 * says a governance statement in its log is a change to the circle (governanceLandingIsACircleChange.test.js); this pins
 * that each shell's Decisions screen listens to that one feed, not to a hook of its own. The lists seam in
 * shell-seams.mjs matches the same call anywhere in a shell's files, so it cannot tell this screen apart.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('an open Decisions screen follows its circle', () => {
  it('web: showGovernance follows the agent\'s change feed for its circle', () => {
    const src = read('../../web/v2/circleApp.js');
    const start = src.indexOf('async function showGovernance(');
    expect(start, 'showGovernance moved').toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n}\n', start));
    expect(body).toMatch(/followCircleChanges\(\{[^}]*onCircleChanged:\s*circleHouseholdAgent\?\.onCircleChanged/);
    expect(src, 'the old per-shell re-render hook is back').not.toMatch(/_govRerender/);
  });

  it('phone: the Decisions screen follows the feed the launcher hands it', () => {
    const screen = read('../../../basis-mobile/src/screens/v2/CircleGovernanceScreen.js');
    expect(screen).toMatch(/followCircleChanges\(\{/);
    const launcher = read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js');
    const at = launcher.indexOf('<CircleGovernanceScreen');
    expect(at).toBeGreaterThan(-1);
    expect(launcher.slice(at, launcher.indexOf('/>', at)), 'the launcher hands the screen no change feed').toMatch(/onCircleChanged=\{/);
  });
});
