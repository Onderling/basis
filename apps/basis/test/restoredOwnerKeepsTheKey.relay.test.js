/**
 * THE OWNER OF A SEALED CIRCLE RESTORES ON A NEW PHONE, AND THE CIRCLE KEEPS ITS KEY. The recovery file carries no
 * circle key. Without a pod the new phone found no key file and made a new version 1 beside the circle's own 1 and 2; the
 * next removal then made a second version 2, and a member who stayed could go on sealing under the old one, which the
 * removed member reads. It takes the key from its own key lane, once that answered. And with or without a pod, the new
 * phone's controller key was not in the key, so nobody could be let in: the owner's own address key lets it in.
 *
 * A real restore, over a relay (support/restoredOwner.js).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { generateKeypair, readKeyChain, openAcrossKeyChain, makeOpener } from '@onderling/pod-client';
import { memberSealingPubKey, until } from './support/pairRealAgents.js';
import { restoredOwnerCircle, openSealed, newPod } from './support/restoredOwner.js';
import { circleContentStrategy, strategyFromKeyLog } from '../src/v2/keyEventStore.js';

for (const withPod of [false, true]) describe(`an owner restored on a new phone, ${withPod ? 'the key file on a pod' : 'no pod'}`, () => {
  let c; let G; let again; let bea; let dan; let sealed; let oldText;
  const file = () => sealed.controlAgent.keyStore.read();
  const pairOf = (n) => n.agent.circleSealingKeyPairFor(G);
  const strategyAt = (node, producer) => circleContentStrategy({ producer, circleId: G, posture: 'p2', listEvents: () => node.keyEventStore.list(G) });
  const reads = (node, text) => {
    try { return openAcrossKeyChain(text, readKeyChain(node.keyEventStore.list(G), { groupId: G, opener: makeOpener(pairOf(node).privateKey) })); } catch { return null; }
  };

  beforeAll(async () => {
    c = await restoredOwnerCircle({
      others: ['cor', 'dan'],
      // Cor is put out before the loss, so the circle is at version 2
      beforeLoss: async ({ anna, people, G: g, first }) => {
        const strat = await circleContentStrategy({ producer: first, circleId: g, posture: 'p2', listEvents: () => anna.keyEventStore.list(g) });
        oldText = await strat.seal('voor het verlies');
        await anna.agent.callSkill('pinboard', 'removeMember', { groupId: g, memberWebid: people.cor.pubKey });
        for (const n of [people.bea, people.dan]) expect(await until(() => (n.keyEventStore.list(g).some((e) => e.version === 2) ? true : null), { timeout: 20_000, step: 100 })).toBe(true);
      },
    });
    ({ G, again, bea, dan } = c);
    sealed = await openSealed(again, G, { vault: new VaultMemory(), pod: withPod ? c.pod : newPod() });
  }, 120_000);
  afterAll(() => c?.close());

  it('its key file is the circle\'s own: version 2 with version 1 behind it, and no other key made', async () => {
    const f = await file();
    expect([f.version, ...(f.history ?? []).map((h) => h.version)]).toEqual([2, 1]);
    const keys = (res, priv) => [res, ...(res.history ?? [])].map((v) => makeOpener(priv)(v.sealed)).sort();
    expect(keys(f, pairOf(again).privateKey)).toEqual(keys(c.before, pairOf(again).privateKey));
    expect(new Set(dan.keyEventStore.list(G).map((e) => `${e.version}:${e.keyId}`)).size, 'and none was sent to a member').toBe(2);
    expect((await strategyAt(again, sealed)).open(oldText)).toBe('voor het verlies');
  });

  it('a new device can be let in, without a rotation', async () => {
    const fresh = generateKeypair().publicKey;
    expect(await sealed.controlAgent.grantRecipient({ publicKey: fresh })).toMatchObject({ granted: true });
    const f = await file();
    expect(f.recipients).toContain(fresh);
    expect(f.version).toBe(2);
  });

  it('a member put out after it cannot read what the others write', async () => {
    const r = await again.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey });
    expect(r).toMatchObject({ revoked: true, told: true });
    expect(await until(() => (dan.keyEventStore.list(G).some((e) => e.version === 3) ? true : null), { timeout: 20_000, step: 100 }), `Dan holds ${JSON.stringify(dan.keyEventStore.list(G).map((e) => e.version))}`).toBe(true);
    const f = await file();
    expect(c.beaKeys.filter((k) => f.recipients.includes(k)), 'neither of her devices is in the key').toEqual([]);
    expect(f.recipients).toContain(memberSealingPubKey(dan, G));
    const text = await strategyFromKeyLog({ events: dan.keyEventStore.list(G), groupId: G, posture: 'p2', privateKey: pairOf(dan).privateKey }).seal('na haar vertrek');
    expect(reads(dan, text)).toBe('na haar vertrek');
    expect(reads(bea, text), 'the removed member reads it').toBeNull();
  }, 40_000);
});
