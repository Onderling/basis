/**
 * "Stop sharing" on a SEALED circle WITH a pod (L2149). Both admin screens stop a whole share: they name the item and
 * the two circles, no recipient (a `shared-ref` keeps no list of who was granted). The canonical revoke takes one
 * WebID per grant, so with nobody named it threw and the admin read "Un-share failed: revoke-failed." while the share
 * and its pod grant stayed. The stop now takes its audience from the GRANT: who holds access on the item now (the pod's
 * record, asked for everyone the share granted and the other circle's members now), less the source circle's own
 * members (they keep the item as members; revoking them would rotate the key away from its own circle).
 */
import { describe, it, expect } from 'vitest';
import { makeCircleShareEnforcement } from '@onderling/item-store';
import { createCanonicalShare, generateKeypair, unwrapGroupKey } from '@onderling/pod-client';
import { makeResourceUriResolver, sharedRefResourceUri } from '@onderling/pod-onboarding/resourceUri';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { shareItemAcrossCircles, revokeItemShare, stopShareWords, circleMemberWebids } from '../../src/v2/circleShare.js';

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
function memKeyStore() {
  let stored = null;
  return { read: async () => stored, write: async (r) => { stored = r; }, current: () => stored };
}

const resourceUriFor = sharedRefResourceUri(makeResourceUriResolver({ podUri: 'https://pod.example/' }));
const sealed = async () => ({ sharePosture: 'canonical', storagePosture: 'p2' });
// the roster answers as the pinboard's listGroupMembers gives them (what both shells read)
const rosters = { A: { members: [{ webid: 'did:alice' }] }, B: { members: [{ webid: 'did:bob' }, { webid: 'did:carol' }, { webid: 'did:alice' }] } };
const membersOf = async (id) => circleMemberWebids(rosters[id]);

async function sharedSealedWithPod({ recipients = ['did:bob', 'did:carol', 'did:alice'] } = {}) {
  const svc = makeCircleLists();
  const resolveService = async () => svc;
  const controllerKey = generateKeypair();
  const alice = generateKeypair();
  const bob = generateKeypair();
  const carol = generateKeypair();
  const keyOf = { 'did:bob': bob.publicKey, 'did:carol': carol.publicKey, 'did:alice': alice.publicKey };
  const sharing = fakeSharing();
  const keyStore = memKeyStore();
  const canonicalShare = createCanonicalShare({ sharing, keyStore, controllerKey, resourceUriFor });
  const enforcement = makeCircleShareEnforcement({ sharing, resourceUriFor, open: (t) => t, canonicalShare, currentRecipients: () => [alice.publicKey] });
  const enforcementFor = async () => enforcement;
  const src = await svc.createList('A', 'geheim', 'alice');
  // the web share grants the other circle's members (circleApp shareItemIntoCircle resolves them from its roster)
  const made = await shareItemAcrossCircles({
    resolveService, enforcementFor, policyOf: sealed, itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'alice',
    recipients, recipientKeys: recipients.map((w) => keyOf[w]),
  });
  expect(made.ok, `the share is made (${made.error})`).toBe(true);
  const uri = resourceUriFor({ sourceCircle: 'A', sourceId: src.id });
  return { svc, resolveService, enforcementFor, sharing, keyStore, alice, bob, carol, itemId: src.id, uri };
}

describe('stop sharing a sealed circle with a pod (L2149)', () => {
  it('the stop button (no recipient named) takes the share back: the grant, the key and the pointer go', async () => {
    const { svc, resolveService, enforcementFor, sharing, keyStore, alice, bob, itemId, uri } = await sharedSealedWithPod();
    const r = await revokeItemShare({ resolveService, enforcementFor, policyOf: sealed, membersOf, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r, `the stop answers ${r.error}`).toMatchObject({ ok: true });
    expect(stopShareWords(r, { itemId, toCircleId: 'B' }).key).toBe('circle.share.revoked');
    expect(sharing.has(uri, 'did:bob'), 'bob\'s pod grant is gone').toBe(false);
    expect(() => unwrapGroupKey(keyStore.current(), bob.privateKey), 'bob cannot open the new key').toThrow();
    expect(unwrapGroupKey(keyStore.current(), alice.privateKey), 'the source circle keeps it').toBeTruthy();
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'the pointer is gone').toHaveLength(0);
  });

  it('a member of both circles is not revoked: they keep the item as a member of its own circle', async () => {
    const { resolveService, enforcementFor, sharing, itemId, uri } = await sharedSealedWithPod();
    await revokeItemShare({ resolveService, enforcementFor, policyOf: sealed, membersOf, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(sharing.has(uri, 'did:alice')).toBe(true);
  });

  it('a member who LEFT the other circle since the share loses the grant too: the stop asks the grant, not the roster', async () => {
    const { resolveService, enforcementFor, sharing, keyStore, carol, itemId, uri } = await sharedSealedWithPod();
    expect(sharing.has(uri, 'did:carol'), 'carol holds the grant').toBe(true);
    const afterCarolLeft = async (id) => (id === 'B' ? ['did:bob', 'did:alice'] : membersOf(id));
    const r = await revokeItemShare({ resolveService, enforcementFor, policyOf: sealed, membersOf: afterCarolLeft, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r.ok, r.error).toBe(true);
    expect(sharing.has(uri, 'did:carol'), 'carol\'s pod grant is gone').toBe(false);
    expect(() => unwrapGroupKey(keyStore.current(), carol.privateKey), 'carol cannot open the new key').toThrow();
  });

  it('a pod grant that cannot be read refuses, and the share stays', async () => {
    const { svc, resolveService, enforcementFor, sharing, itemId, uri } = await sharedSealedWithPod();
    const enf = await enforcementFor();
    const unreadable = async () => ({ ...enf, grantHoldersOf: async () => { throw new Error('pod down'); } });
    const r = await revokeItemShare({ resolveService, enforcementFor: unreadable, policyOf: sealed, membersOf, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r).toMatchObject({ ok: false, error: 'no-audience' });
    expect(sharing.has(uri, 'did:bob')).toBe(true);
    expect(await svc.stores.getStore('B').listByType('shared-ref')).toHaveLength(1);
  });

  it('when nobody outside the source circle holds the grant, only the pointer had to go', async () => {
    const { svc, resolveService, enforcementFor, keyStore, itemId } = await sharedSealedWithPod({ recipients: ['did:alice'] });
    const before = keyStore.current().version;
    const same = async () => ['did:alice'];
    const r = await revokeItemShare({ resolveService, enforcementFor, policyOf: sealed, membersOf: same, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r.ok).toBe(true);
    expect(keyStore.current().version, 'no key turn for nobody').toBe(before);
    expect(await svc.stores.getStore('B').listByType('shared-ref')).toHaveLength(0);
  });

  it('a roster that cannot be read refuses, and the share and its grant stay', async () => {
    const { svc, resolveService, enforcementFor, sharing, itemId, uri } = await sharedSealedWithPod();
    for (const unread of [undefined, async () => { throw new Error('agent down'); }, async (id) => (id === 'A' ? null : ['did:bob'])]) {   // the source roster must be read
      const r = await revokeItemShare({ resolveService, enforcementFor, policyOf: sealed, membersOf: unread, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
      expect(r).toMatchObject({ ok: false, error: 'no-audience' });
    }
    expect(sharing.has(uri, 'did:bob')).toBe(true);
    expect(await svc.stores.getStore('B').listByType('shared-ref')).toHaveLength(1);
  });

  it('a named recipient is still revoked alone (a member leaving, /unshareitem)', async () => {
    const { resolveService, enforcementFor, sharing, itemId, uri } = await sharedSealedWithPod();
    const r = await revokeItemShare({ resolveService, enforcementFor, policyOf: sealed, membersOf, itemId, fromCircleId: 'A', toCircleId: 'B', recipient: 'did:bob' });
    expect(r.ok).toBe(true);
    expect(sharing.has(uri, 'did:bob')).toBe(false);
    expect(sharing.has(uri, 'did:alice')).toBe(true);
  });
});
