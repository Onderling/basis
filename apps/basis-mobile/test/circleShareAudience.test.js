/**
 * WHO A SHARE INTO ANOTHER CIRCLE REACHES, ON THE PHONE AS ON WEB. A share names no one: it is for the other circle's
 * members, through the one shared decision (`shareAudience` in circleShare.js) both shells call. The phone used to hand
 * the share, and its stop, the viewer's own WebID: the item was then granted to the sharer alone, where web granted
 * the other circle's members.
 *
 * Through the phone's own wrapper (`circlePods.shareItemIntoCircle`) and the shared enforcement assembly, over a fake
 * ACP surface and an in-memory key store (as circleShareWiring.test.js).
 */
import { describe, it, expect } from 'vitest';
import { generateKeypair } from '@onderling/pod-client';
import { makeResourceUriResolver, sharedRefResourceUri } from '@onderling/pod-onboarding/resourceUri';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { buildCircleShareEnforcement } from '../../basis/src/v2/circleShareEnforcement.js';
import { shareItemIntoCircle } from '../src/core/circlePods.js';
import { shareOut, stopSharing, shareRowFrom } from '../src/core/circleShareScreen.js';

const POD_ROOT = 'https://pod.example/';
const resourceUriFor = sharedRefResourceUri(makeResourceUriResolver({ podUri: POD_ROOT }));

function fakeSharing() {
  const table = new Map();
  const key = (uri) => { if (!table.has(uri)) table.set(uri, new Set()); return table.get(uri); };
  return {
    has: (uri, agent) => key(uri).has(agent),
    async grant({ resourceUri, agent }) { key(resourceUri).add(agent); return { resourceUri, agent }; },
    async revoke({ resourceUri, agent }) { key(resourceUri).delete(agent); return { resourceUri, agent }; },
    async list({ resourceUri, agentsToQuery = [] }) {
      const set = key(resourceUri);
      return agentsToQuery.filter((a) => set.has(a)).map((agent) => ({ subject: 'agent', agent, modes: ['read'] }));
    },
  };
}

describe('a share into another circle reaches that circle\'s members, on the phone', () => {
  it('with nobody named, the phone grants every member of the other circle (as web does), not the sharer', async () => {
    const svc = makeCircleLists();
    const sharing = fakeSharing();
    let stored = null;
    const controllerKey = generateKeypair();
    // the other circle's pinboard roster, with each joiner's sealing key: where the phone reads the keys (as web)
    const roster = [{ webid: 'did:bob', sealingPublicKey: generateKeypair().publicKey }, { webid: 'did:cora', sealingPublicKey: generateKeypair().publicKey }];
    const enforcement = buildCircleShareEnforcement({
      sharing, strategy: { open: (text) => text }, podRoot: POD_ROOT,
      controlAgent: { keyStore: { read: async () => stored, write: async (r) => { stored = r; } }, members: () => [] },
      idKey: controllerKey,
    });
    const src = await svc.createList('A', 'the plan', 'did:alice');
    const r = await shareItemIntoCircle({
      resolveService: async () => svc, enforcementFor: async () => enforcement, policyOf: () => ({ sharePosture: 'canonical' }),
      membersOf: async (id) => (id === 'B' ? ['did:bob', 'did:cora'] : ['did:alice']),
      rostersOf: async (id) => (id === 'B' ? [roster] : []),
      itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'did:alice',
    });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const [ref] = await svc.stores.getStore('B').listByType('shared-ref');
    expect(sharing.has(resourceUriFor(ref), 'did:bob')).toBe(true);
    expect(sharing.has(resourceUriFor(ref), 'did:cora')).toBe(true);
    expect(sharing.has(resourceUriFor(ref), 'did:alice'), 'the sharer is not the audience').toBe(false);
  });

  it('the share screen hands neither the share nor its stop the viewer as recipient', async () => {
    const calls = [];
    const deps = {
      shareItemIntoCircle: async (a) => { calls.push(['share', a]); return { ok: true }; },
      unshareItemFromCircle: async (a) => { calls.push(['stop', a]); return { ok: true }; },
    };
    await shareOut({ itemId: 'i1', fromCircleId: 'A', toCircleId: 'B', by: 'did:alice', recipient: 'did:alice', deps });
    const row = shareRowFrom({ ref: { sourceCircle: 'A', sourceId: 'i1' }, item: { text: 'the plan' } });
    await stopSharing({ row, toCircleId: 'B', recipient: 'did:alice', deps });
    for (const [what, a] of calls) expect(a.recipient, `${what} names the viewer`).toBeUndefined();
  });
});
