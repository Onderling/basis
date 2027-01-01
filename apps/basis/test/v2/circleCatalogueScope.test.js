import { describe, it, expect } from 'vitest';
import { scopeCatalogueToApps } from '../../src/v2/circleCatalogueScope.js';
import { buildToolDescriptors } from '../../src/v2/interpretCommand.js';

function makeCatalogue() {
  const ch = { chat: { hint: 'x' } };                       // every real op has a chat surface
  const opsById = new Map([
    ['me',           { op: { id: 'me', verb: 'list', surfaces: ch },     appOrigin: 'basis' }],
    ['transportMode',{ op: { id: 'transportMode', surfaces: ch },        appOrigin: 'basis' }],
    ['addTask',      { op: { id: 'addTask', verb: 'add', surfaces: ch }, appOrigin: 'tasks' }],
    ['addItem',      { op: { id: 'addItem', verb: 'add', surfaces: ch }, appOrigin: 'household' }],
    ['markReturned', { op: { id: 'markReturned', surfaces: ch },         appOrigin: 'pinboard' }],
  ]);
  const commandMenu = [
    { command: '/me',      opId: 'me',      appOrigin: 'basis' },
    { command: '/addtask', opId: 'addTask', appOrigin: 'tasks' },
    { command: '/add',     opId: 'addItem', appOrigin: 'household' },
  ];
  return { opsById, commandMenu, replyShapeFor: () => null, appOrigins: ['basis', 'tasks', 'household', 'pinboard'] };
}

describe('scopeCatalogueToApps (Part D — catalogue scoping)', () => {
  it('default scope drops basis infra ops (keeps the circle apps)', () => {
    const c = scopeCatalogueToApps(makeCatalogue());
    expect([...c.opsById.keys()].sort()).toEqual(['addItem', 'addTask', 'markReturned']);
    expect(c.opsById.has('me')).toBe(false);
    expect(c.opsById.has('transportMode')).toBe(false);
  });

  it('an explicit apps list narrows further', () => {
    expect([...scopeCatalogueToApps(makeCatalogue(), ['household']).opsById.keys()]).toEqual(['addItem']);
  });

  it('filters the commandMenu by appOrigin too', () => {
    expect(scopeCatalogueToApps(makeCatalogue()).commandMenu.map((e) => e.opId)).toEqual(['addTask', 'addItem']);
  });

  it('unset apps falls back to the default scope (an explicit empty list is none: below)', () => {
    const c = scopeCatalogueToApps(makeCatalogue(), undefined);
    expect(c.opsById.has('me')).toBe(false);
    expect(c.opsById.has('addTask')).toBe(true);
  });

  it('preserves catalogue helpers + returns non-catalogue input unchanged', () => {
    expect(typeof scopeCatalogueToApps(makeCatalogue()).replyShapeFor).toBe('function');
    expect(scopeCatalogueToApps(null)).toBe(null);
    const x = { foo: 1 };
    expect(scopeCatalogueToApps(x)).toBe(x);
  });

  it('the scoped catalogue yields an LLM tool list WITHOUT the infra ops (the device-run /me fix)', () => {
    const ids = buildToolDescriptors(scopeCatalogueToApps(makeCatalogue())).map((t) => t.id);
    expect(ids).not.toContain('me');
    expect(ids).not.toContain('transportMode');
    expect(ids).toContain('addTask');
    expect(ids).toContain('addItem');
  });
});

describe('one reading of a circle\'s apps (policy.apps), for every shell', () => {
  it('unset is every circle app; an explicit empty list is none; a list narrows', async () => {
    const { circleAppsOn, circleAppsNarrowing } = await import('../../src/v2/circleCatalogueScope.js');
    const { DEFAULT_CIRCLE_ORIGINS } = await import('../../src/v2/circleSources.js');
    for (const policy of [{}, { apps: null }, null]) {
      expect(circleAppsOn(policy), JSON.stringify(policy)).toEqual(DEFAULT_CIRCLE_ORIGINS);
      expect(circleAppsNarrowing(policy), JSON.stringify(policy)).toBe(null);
    }
    // the admin switched every app off: nothing widens it back to all
    expect(circleAppsOn({ apps: [] })).toEqual([]);
    expect(circleAppsNarrowing({ apps: [] })).toEqual([]);
    expect(circleAppsOn({ apps: ['tasks', 'lists'] })).toEqual(['tasks', 'lists']);
    // the catalogue scope reads it the same way
    expect([...scopeCatalogueToApps(makeCatalogue(), []).opsById.values()]).toEqual([]);
    expect([...scopeCatalogueToApps(makeCatalogue(), undefined).opsById.values()].map((e) => e.appOrigin).sort()).toEqual(['household', 'pinboard', 'tasks']);
  });
});

describe('the bot catalogue\'s app scope (circleCatalogueApps, web and phone)', () => {
  it('unset: every circle app and the extension mappings; []: none; a list: only those of them', async () => {
    const { circleCatalogueApps } = await import('../../src/v2/circleCatalogueScope.js');
    const { DEFAULT_CIRCLE_ORIGINS } = await import('../../src/v2/circleSources.js');
    expect(circleCatalogueApps(null)).toEqual(DEFAULT_CIRCLE_ORIGINS);
    expect(circleCatalogueApps({ apps: null }, ['ext1'])).toEqual([...DEFAULT_CIRCLE_ORIGINS, 'ext1']);
    // the web once read [] as all and fell back to all when nothing matched: both are none now
    expect(circleCatalogueApps({ apps: [] }, ['ext1'])).toEqual([]);
    expect(circleCatalogueApps({ apps: ['basis'] })).toEqual([]);
    expect(circleCatalogueApps({ apps: ['tasks', 'ext1'] }, ['ext1'])).toEqual(['tasks', 'ext1']);
    // what the bot and the slash-suggest then hold
    const scoped = (policy) => [...scopeCatalogueToApps(makeCatalogue(), circleCatalogueApps(policy)).opsById.keys()].sort();
    expect(scoped({})).toEqual(['addItem', 'addTask', 'markReturned']);
    expect(scoped({ apps: [] })).toEqual([]);
    expect(scoped({ apps: ['tasks'] })).toEqual(['addTask']);
    expect(scopeCatalogueToApps(makeCatalogue(), circleCatalogueApps({ apps: [] })).commandMenu).toEqual([]);
  });
});
