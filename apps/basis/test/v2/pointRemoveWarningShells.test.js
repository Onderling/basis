// @reads-source
/**
 * THE REMOVE WARNING IS PAINTED, NOT BUILT, IN BOTH SHELLS (phone walk 2026-12-06): a point's "Removing this cuts
 * off: …" line named circles by their raw ids on the phone while the "Carries:" line above it named them. Both shells
 * now paint the strings of the one shared `pointRemoveImpactLines` (connectionPoints.js); this fails when a shell joins
 * the impact's circle ids into the warning itself again.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const SHELLS = {
  web: read('../../web/v2/circleConnectionPoints.js'),
  mobile: read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js'),
};

describe('the remove warning of a connection point, in every shell', () => {
  for (const [shell, src] of Object.entries(SHELLS)) {
    it(`${shell}: paints pointRemoveImpactLines, and joins no circle ids into the warning`, () => {
      expect(src, `${shell} does not call pointRemoveImpactLines`).toMatch(/pointRemoveImpactLines\(/);
      expect(src, `${shell} builds the warning from raw ids`).not.toMatch(/(losesReachability|stillReachable|cutOff|stillOk)\??\.join\(/);
      expect(src, `${shell} fills remove_cuts_off itself`).not.toMatch(/t\(\s*'circle\.nearbyScreen\.remove_(cuts_off|still_ok)'/);
    });
  }
});
