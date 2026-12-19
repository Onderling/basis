/**
 * A KEY OF THE CIRCLE THAT REACHES THE KEY OWNER LATE. A restored owner took version 1 from a member who was behind, put
 * Bea out (which made a version 2), and then the circle's own older version 2 arrived, which Bea holds. Members seal
 * under the lower named of the two: by chance Bea's. The owner's round rotates once, above both. And where each admin
 * has a key file of their own (no pod), a key that reaches nobody who is out is taken into the file, never answered with
 * another rotation: two admins would go on above each other for ever.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { readKeyChain, openAcrossKeyChain, makeOpener, buildKeyEvent, generateGroupKey, keyIdOf } from '@onderling/pod-client';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, memberSealingPubKey, until, teardown } from './support/pairRealAgents.js';
import { openSealed, newPod } from './support/restoredOwner.js';
import { strategyFromKeyLog } from '../src/v2/keyEventStore.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

const settle = () => new Promise((r) => setTimeout(r, 1200));

describe('a key that reaches the key owner late', () => {
  let relay; const nodes = []; let anna; let people;
  const boot = async (name) => {
    const ref = {};
    const n = await bootRealAgentNode(name, {
      agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) },
      verifyChatBinding: rosterBindingVerifier((a, o, x) => ref.node.agent.callSkill(a, o, x)),
    });
    ref.node = n; nodes.push(n); return n;
  };
  const circle = async (name) => {
    const { groupId: G } = await createCircle(anna, { name });
    for (const [handle, n] of Object.entries(people)) await joinExistingCircle(anna, n, { groupId: G, handle });
    await bindCircleAddresses(nodes, G);
    return G;
  };
  const opens = (n, G) => makeOpener(n.agent.circleSealingKeyPairFor(G).privateKey);
  const reads = (n, G, text) => { try { return openAcrossKeyChain(text, readKeyChain(n.keyEventStore.list(G), { groupId: G, opener: opens(n, G) })); } catch { return null; } };
  const sealAt = (n, G, text) => strategyFromKeyLog({ events: n.keyEventStore.list(G), groupId: G, posture: 'p2', privateKey: n.agent.circleSealingKeyPairFor(G).privateKey }).seal(text);
  const file = (p) => p.controlAgent.keyStore.read();
  const round = (n, G) => n.circleControlAgentRouter.audienceRound(G);

  beforeAll(async () => {
    relay = await startJourneyRelay();
    anna = await boot('anna'); people = { bea: await boot('bea'), dan: await boot('dan') };
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  }, 60_000);
  afterAll(async () => { await teardown(...nodes).catch(() => {}); await relay?.close?.(); });

  it('one that a removed member holds: the round rotates once above it, whichever of the two has the lower name', async () => {
    const { bea, dan } = people; const G = await circle('Huis');
    const p = await openSealed(anna, G, { vault: new VaultMemory(), pod: newPod() });
    const beaKey = memberSealingPubKey(bea, G);
    await anna.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey });
    expect(await until(() => (dan.keyEventStore.list(G).some((e) => e.version === 2) ? true : null), { timeout: 15_000, step: 100 })).toBe(true);
    let version = (await file(p)).version;
    const seen = [];
    for (let i = 0; i < 10; i += 1) {
      // half of them with a lower name than the owner's own key at that version, half with a higher one
      const mine = keyIdOf(opens(anna, G)((await file(p)).sealed));
      let groupKey; do { groupKey = generateGroupKey(); } while ((keyIdOf(groupKey) < mine) !== (i % 2 === 0));
      const late = buildKeyEvent({ groupId: G, version, groupKey, recipients: [memberSealingPubKey(anna, G), beaKey, memberSealingPubKey(dan, G)] });
      // a signed statement of an admin, landing at the members as any key does; Bea holds it already
      bea.keyEventStore.record(G, late);
      const statement = await anna.agent.keyEmit(G, late);
      await anna.agent.callSkill('pinboard', 'broadcastCircleKeyStatement', { groupId: G, event: statement, msgId: `key:${statement.body.hash}`, ts: Date.now() });
      expect(await until(() => (dan.keyEventStore.list(G).some((e) => e.keyId === late.keyId) ? true : null), { timeout: 15_000, step: 20 }), `late key ${i} did not reach Dan`).toBe(true);
      expect(await until(() => (dan.keyEventStore.list(G).some((e) => e.version === version + 1) ? true : null), { timeout: 15_000, step: 50 }), `no rotation after late key ${i}`).toBe(true);
      await round(anna, G); await round(anna, G);
      const text = await sealAt(dan, G, `na ${i}`);
      seen.push(reads(bea, G, text));
      expect(reads(anna, G, text)).toBe(`na ${i}`);
      version += 1;
      expect((await file(p)).version, 'once, not twice').toBe(version);
    }
    expect(seen, 'what the removed member reads of it').toEqual(Array(10).fill(null));
  }, 120_000);

  it('a co-admin without a pod: their rotation is taken into the other\'s file; two at the same moment come to rest', async () => {
    const { bea, dan } = people; const G = await circle('Tuin');
    const pa = await openSealed(anna, G, { vault: new VaultMemory(), pod: newPod() });
    expect((await anna.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: dan.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
    expect(await until(async () => ((await dan.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === dan.pubKey)?.role === 'admin' ? true : null), { timeout: 15_000, step: 100 })).toBe(true);
    const pd = await openSealed(dan, G, { vault: new VaultMemory(), pod: newPod() });
    const keyIn = async (n, p) => { const f = await file(p); return `${f.version}:${keyIdOf(opens(n, G)(f.sealed))}`; };
    expect(await keyIn(dan, pd), 'the co-admin\'s file starts from the circle\'s key').toBe(await keyIn(anna, pa));

    // a normal rotation by the co-admin
    const gone = memberSealingPubKey(bea, G);
    await pd.controlAgent.revokeRecipient({ publicKey: gone, policy: 'graceful' });
    await settle(); await round(anna, G); await round(dan, G); await settle();
    expect((await file(pa)).version, 'taken, not answered with another').toBe(2);
    expect(await keyIn(anna, pa)).toBe(await keyIn(dan, pd));

    // both at once
    await Promise.all([pa, pd].map((p) => p.controlAgent.revokeRecipient({ publicKey: p.controllerPublicKey, policy: 'graceful' })));
    await settle();
    const versions = [];
    for (let i = 0; i < 5; i += 1) { await round(anna, G); await round(dan, G); await settle(); versions.push((await file(pa)).version, (await file(pd)).version); }
    expect(new Set(versions), 'they come to rest at the version both made').toEqual(new Set([3]));
    expect(await keyIn(anna, pa), 'on one key').toBe(await keyIn(dan, pd));
    const sealed = await sealAt(anna, G, 'samen');
    expect(reads(dan, G, sealed)).toBe('samen');
  }, 90_000);
});
