// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE PHONE SAYS UNDER "YOUR PLACE" HOW COARSELY A CIRCLE MAY SEE THE PLACE, as the web does (its DOM test:
 * apps/basis/test/v2/placeCoarseness.dom.test.js). The editor hands the shared view model's `general.place` to
 * ProfileBasics, which paints it through the shared `coarsenessLine` (src/screens has no render coverage, so the
 * wiring is pinned in the source).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coarsenessLine } from '@onderling-app/basis';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(path.join(here, '..', 'src/screens/v2', f), 'utf8');

describe('the phone paints the place coarseness under "Your place"', () => {
  it('the editor hands general.place to ProfileBasics', () => {
    expect(src('CircleMijScreen.js')).toMatch(/<ProfileBasics\b[^>]*\bplace=\{model\.general\?\.place\b/);
  });

  it('ProfileBasics paints the shared coarsenessLine over that place\'s ladder, under the location title', () => {
    const basics = src('ProfileBasics.js');
    expect(basics).toMatch(/function ProfileBasics\(\{[^}]*\bplace\b/);
    const title = basics.indexOf("t('circle.profile.location')");
    const line = basics.indexOf('coarsenessLine(place?.ladder, t)');
    expect(line, 'painted').toBeGreaterThan(title);
    expect(basics).toMatch(/testID="profile-loc-coarseness"/);
  });

  it('the shared coarsenessLine reaches the phone through the basis index', () => {
    expect(typeof coarsenessLine).toBe('function');
  });
});
