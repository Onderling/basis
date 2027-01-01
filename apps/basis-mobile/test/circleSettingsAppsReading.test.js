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

const screen = (name) => readFileSync(fileURLToPath(new URL(`../src/screens/v2/${name}`, import.meta.url)), 'utf8');
const code = (s) => s.split('\n').filter((l) => !/^\s*\/\//.test(l));

describe('a circle\'s apps in the phone\'s circle view and launcher', () => {
  it('the bot catalogue, the bot\'s tool list and the capability matrices go through the shared reading', () => {
    const detail = screen('CircleDetailScreen.js');
    const launcher = screen('CircleLauncherScreen.js');
    // the catalogue (slash-suggest and bot) is scoped by circleCatalogueApps, as on web
    expect(detail).toMatch(/scopeCatalogueToApps\(rawCatalogue, circleCatalogueApps\(policy\)\)/);
    // the bot's tool list: circleBotPolicy over the stored policy, which reads apps through circleAppsNarrowing
    expect(detail).toMatch(/circleBotPolicy\(storedCirclePolicy,/);
    for (const [name, s] of [['detail', detail], ['launcher', launcher]]) {
      const byHand = code(s).filter((l) => /\.apps\??\.length|Array\.isArray\([\w?.]*\.apps\)/.test(l));
      expect(byHand, `${name}: policy.apps read by hand`).toEqual([]);
      for (const l of code(s).filter((x) => /enabledApps:/.test(x))) expect(l, name).toMatch(/enabledApps: circleAppsNarrowing\(/);
    }
  });

  it('what the phone\'s reading gives for unset, [] and a list', async () => {
    const { circleBotPolicy } = await import('../../basis/src/v2/circleLlmEnv.js');
    const { circleCatalogueApps } = await import('../../basis/src/v2/circleCatalogueScope.js');
    const { DEFAULT_CIRCLE_ORIGINS } = await import('../../basis/src/v2/circleSources.js');
    const env = { policy: 'user', apps: ['household'] };
    expect(circleBotPolicy(null, env).apps).toEqual(['household']);
    expect(circleBotPolicy({ apps: null }, { policy: 'user', apps: [] }).apps).toBeUndefined();   // every app
    expect(circleBotPolicy({ apps: [] }, env).apps).toEqual([]);                                  // none
    expect(circleBotPolicy({ apps: ['tasks'] }, env).apps).toEqual(['tasks']);
    expect(circleCatalogueApps({})).toEqual(DEFAULT_CIRCLE_ORIGINS);
    expect(circleCatalogueApps({ apps: [] })).toEqual([]);
    expect(circleCatalogueApps({ apps: ['tasks'] })).toEqual(['tasks']);
  });
});
