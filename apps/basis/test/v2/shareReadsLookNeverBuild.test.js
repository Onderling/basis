/**
 * A SHARE READ LOOKS AT A CIRCLE'S STORE, IT NEVER BUILDS ONE. The agent builds (and caches) a circle's store on the first
 * `circleStoreFor`; the circle's pod medium is provisioned when the circle opens (`ensureCircleSync`), BEFORE it builds the
 * store there. A read that built the store first (the share lists, the share screen) left a pod circle's store over the
 * plain local backing. Reads now go through `peekStore` (the agent's `circleStorePeek`: null while not built); a write
 * opens the circle first and then builds, as before.
 */
import { describe, it, expect } from 'vitest';
import { circleListsOverAgent } from '../../src/v2/circleListsService.js';
import { listSharedResolved, listOutboundShares, writableStoreOf } from '../../src/v2/circleShare.js';
import { makeCircleLists } from '@onderling/kring-host/circleLists';

function fakeAgent() {
  const registry = makeCircleLists().stores;   // a plain in-memory store per circle
  const built = new Map(); const builds = []; const opened = [];
  return {
    builds, opened, built,
    circleStoreFor: (id) => { if (!built.has(id)) { builds.push(id); built.set(id, registry.getStore(id)); } return built.get(id); },
    circleStorePeek: (id) => built.get(id) ?? null,
    ensureCircleSync: async (id) => { opened.push(id); },
  };
}

describe('a share read never builds a circle store', () => {
  it('the shared items and the outbound shares of a circle not opened yet: nothing built, nothing listed', async () => {
    const agent = fakeAgent();
    const svc = circleListsOverAgent(() => agent);
    const resolveService = async () => svc;
    expect(await listSharedResolved({ resolveService, circleId: 'c-closed' })).toEqual([]);
    expect(await listOutboundShares({ resolveService, fromCircleId: 'c-own', circleIds: ['c-closed'] })).toEqual([]);
    expect(agent.builds, 'a read built a store before its circle was opened').toEqual([]);
  });

  it('a write opens the circle first, then builds its store', async () => {
    const agent = fakeAgent();
    const svc = circleListsOverAgent(() => agent);
    const store = await writableStoreOf(svc, 'c-w');
    expect(store).toBeTruthy();
    expect(agent.opened).toEqual(['c-w']);
    expect(agent.builds).toEqual(['c-w']);
  });
});
