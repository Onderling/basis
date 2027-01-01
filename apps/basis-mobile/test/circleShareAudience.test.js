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
import { signSpine, AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { deriveRoster } from '../../pinboard/src/lib/deriveRoster.js';
import { circleMemberWebids } from '../../basis/src/v2/circleShare.js';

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

function canonicalSetup() {
  const svc = makeCircleLists();
  const sharing = fakeSharing();
  let stored = null;
  const enforcement = buildCircleShareEnforcement({
    sharing, strategy: { open: (text) => text }, podRoot: POD_ROOT,
    controlAgent: { keyStore: { read: async () => stored, write: async (r) => { stored = r; } }, members: () => [] },
    idKey: generateKeypair(),
  });
  const base = { resolveService: async () => svc, enforcementFor: async () => enforcement, policyOf: () => ({ sharePosture: 'canonical' }) };
  return { svc, sharing, base };
}

describe('a share into another circle reaches that circle\'s members, on the phone', () => {
  it('one member without a sealing key refuses the WHOLE share: nobody granted, no ref written, the keyless one named', async () => {
    const { svc, sharing, base } = canonicalSetup();
    // did:nokey joined before sealing keys: the roster has no key for it; did:bob, BEFORE it, has one
    const roster = [{ webid: 'did:bob', sealingPublicKey: generateKeypair().publicKey }, { webid: 'did:nokey' }, { webid: 'did:cora', sealingPublicKey: generateKeypair().publicKey }];
    const src = await svc.createList('A', 'the plan', 'did:alice');
    const r = await shareItemIntoCircle({
      ...base,
      membersOf: async (id) => (id === 'B' ? ['did:bob', 'did:nokey', 'did:cora'] : ['did:alice']),
      rostersOf: async (id) => (id === 'B' ? [roster] : []),
      itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'did:alice',
    });
    expect(r?.ok).toBe(false);
    expect(r?.error).toBe('share-recipient-no-key');
    expect(r?.missing).toEqual(['did:nokey']);
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'no ref claims a grant').toEqual([]);
    const uri = resourceUriFor({ sourceCircle: 'A', sourceId: src.id });
    for (const who of ['did:bob', 'did:nokey', 'did:cora']) expect(sharing.has(uri, who), `${who} granted`).toBe(false);
  });

  it('a member who LEFT the other circle is not granted: the audience is its roster now (deriveRoster\'s exits)', async () => {
    const { svc, sharing, base } = canonicalSetup();
    const founder = await AgentIdentity.generate(new VaultMemory());
    const bea = await AgentIdentity.generate(new VaultMemory());
    const dan = await AgentIdentity.generate(new VaultMemory());
    const redemption = (id) => ({ type: 'membership-redemption', source: { groupId: 'B', redeemedBy: id.pubKey, signingPublicKey: id.pubKey } });
    const stmt = (id, kind, subject) => signSpine(id, { kind, circleId: 'B', subject }).body;
    // bea and dan joined B; dan left since
    const members = deriveRoster({
      redemptions: [redemption(bea), redemption(dan)],
      founderWebids: [founder.pubKey],
      spineStatements: [stmt(bea, 'join', bea.pubKey), stmt(dan, 'join', dan.pubKey), stmt(dan, 'leave', dan.pubKey)],
      foldAuthoritative: true,
    });
    const webids = circleMemberWebids(members);
    expect(webids).toContain(bea.pubKey);
    expect(webids).not.toContain(dan.pubKey);
    // a key row still naming dan (a stale roster) must not bring him back into the audience
    const roster = webids.map((w) => ({ webid: w, sealingPublicKey: generateKeypair().publicKey }))
      .concat([{ webid: dan.pubKey, sealingPublicKey: generateKeypair().publicKey }]);
    const src = await svc.createList('A', 'the plan', 'did:alice');
    const r = await shareItemIntoCircle({
      ...base,
      membersOf: async (id) => (id === 'B' ? circleMemberWebids(members) : ['did:alice']),
      rostersOf: async (id) => (id === 'B' ? [roster] : []),
      itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'did:alice',
    });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const [ref] = await svc.stores.getStore('B').listByType('shared-ref');
    expect(sharing.has(resourceUriFor(ref), bea.pubKey)).toBe(true);
    expect(sharing.has(resourceUriFor(ref), dan.pubKey), 'the one who left').toBe(false);
    expect(ref.grantedTo).not.toContain(dan.pubKey);
  });

  it('a named list is not widened to the other circle\'s members', async () => {
    const { svc, sharing, base } = canonicalSetup();
    const roster = [{ webid: 'did:bob', sealingPublicKey: generateKeypair().publicKey }, { webid: 'did:cora', sealingPublicKey: generateKeypair().publicKey }];
    const src = await svc.createList('A', 'the plan', 'did:alice');
    const r = await shareItemIntoCircle({
      ...base,
      membersOf: async (id) => (id === 'B' ? ['did:bob', 'did:cora'] : ['did:alice']),
      rostersOf: async (id) => (id === 'B' ? [roster] : []),
      recipients: ['did:cora'],
      itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'did:alice',
    });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const [ref] = await svc.stores.getStore('B').listByType('shared-ref');
    expect(sharing.has(resourceUriFor(ref), 'did:cora')).toBe(true);
    expect(sharing.has(resourceUriFor(ref), 'did:bob'), 'not named').toBe(false);
    expect(ref.grantedTo).toEqual(['did:cora']);
  });

  it('keys handed in without the people they belong to are refused, never paired with the roster by position', async () => {
    const { svc, sharing, base } = canonicalSetup();
    const src = await svc.createList('A', 'the plan', 'did:alice');
    const r = await shareItemIntoCircle({
      ...base,
      membersOf: async (id) => (id === 'B' ? ['did:bob', 'did:cora'] : ['did:alice']),
      rostersOf: async () => [],
      recipientKeys: [generateKeypair().publicKey, generateKeypair().publicKey],
      itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'did:alice',
    });
    expect(r).toEqual({ ok: false, error: 'share-keys-without-recipients' });
    expect(await svc.stores.getStore('B').listByType('shared-ref')).toEqual([]);
    const uri = resourceUriFor({ sourceCircle: 'A', sourceId: src.id });
    expect(sharing.has(uri, 'did:bob') || sharing.has(uri, 'did:cora')).toBe(false);
  });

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
