/**
 * "Find a setting" shows a section by the `labelKey` the manifest declares for it; the painters show a name of their
 * own. This pins the agreement (both layers hold the name): each declared section's painter, on web AND on the phone,
 * paints its declared name, so a result never says a word the page that opens does not.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basisManifest } from '../../manifest.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
function painterBodies(src) {
  const start = src.indexOf('const painters = {');
  const end = src.indexOf('\n  };\n', start);
  const block = src.slice(start, end);
  const heads = [...block.matchAll(/^ {4}'([a-z0-9-]+)': \(\) =>/gm)];
  return Object.fromEntries(heads.map((m, i) => [m[1], block.slice(m.index, i + 1 < heads.length ? heads[i + 1].index : block.length)]));
}
const SHELLS = {
  web: painterBodies(read('../../web/v2/circleMyData.js')),
  mobile: painterBodies(read('../../../basis-mobile/src/screens/v2/CircleMyDataScreen.js')),
};
// a web painter that hands its section to a shared renderer: the name is that renderer's
const DELEGATED = { web: { assistant: read('../../web/v2/userLlmSettings.js') } };

const sections = basisManifest.settingsGroups.flatMap((g) => g.sections ?? []);

describe('a settings section is found by the name its page shows', () => {
  it('the probe reads sections', () => { expect(sections.length).toBeGreaterThan(20); });
  for (const [shell, bodies] of Object.entries(SHELLS)) {
    it(`${shell}: every painter paints its declared labelKey`, () => {
      const off = sections.filter((s) => {
        const src = `${bodies[s.id] ?? ''}${DELEGATED[shell]?.[s.id] ?? ''}`;
        return !src.includes(`'${s.labelKey}'`);
      }).map((s) => `${s.id}: ${s.labelKey}`);
      expect(off).toEqual([]);
    });
  }
});
