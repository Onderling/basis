/**
 * WHAT A DEVICE OF THE OWNER STILL OPENS AFTER IT WAS PUT OUT: nothing sealed later, with any key it ever held. Every
 * device used to make a random second key per circle and keep it in its vault; it stood in the circle's key without a
 * name, so no retire could take it out, and a lost phone could read on. Every sealing key the device's vault ever got is
 * tried here, and the one of its address.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { makeOpener, readKeyChain, openAcrossKeyChain } from '@onderling/pod-client';
import { EventLog } from '../src/eventLog.js';
import { bootRealAgentNode, connectNodesOverRelay, bindCircleAddresses, memberSealingPubKey, until, teardown } from './support/pairRealAgents.js';
import { restoredOwnerCircle, openSealed, newPod } from './support/restoredOwner.js';
import { strategyFromKeyLog } from '../src/v2/keyEventStore.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
/** A producer's vault that remembers every key pair written to it, also one deleted since. */
function watchedVault() {
  const vault = new VaultMemory(); const pairs = []; const set = vault.set.bind(vault);
  vault.set = async (k, v) => { try { const o = JSON.parse(v); if (o?.privateKey) pairs.push(o); } catch { /* no pair */ } return set(k, v); };
  return { vault, pairs };
}
const keysOf = (node, G, pairs) => [...new Set([node.agent.circleSealingKeyPairFor(G).privateKey, ...pairs.map((p) => p.privateKey)])];
/** How many of these keys open the file, and how many read what Dan seals now. */
async function reach(keys, { G, dan, producer }) {
  const f = await producer.controlAgent.keyStore.read(); const events = dan.keyEventStore.list(G);
  const text = await strategyFromKeyLog({ events, groupId: G, posture: 'p2', privateKey: dan.agent.circleSealingKeyPairFor(G).privateKey }).seal('daarna');
  const ok = (fn) => { try { return fn(); } catch { return false; } };
  return {
    file: keys.filter((k) => ok(() => !!makeOpener(k)(f.sealed))).length,
    dan: keys.filter((k) => ok(() => openAcrossKeyChain(text, readKeyChain(events, { groupId: G, opener: makeOpener(k) })) === 'daarna')).length,
  };
}
const moved = (producer, dan, G, version) => until(async () => ((await producer.controlAgent.keyStore.read()).version > version && dan.keyEventStore.list(G).some((e) => e.version > version) ? true : null), { timeout: 20_000, step: 100 });
const NOTHING = { file: 0, dan: 0 };

for (const withPod of [true, false]) describe(`a device of the owner that was put out, ${withPod ? 'the key file on a pod' : 'no pod'}`, () => {
  for (const cutOff of [false, true]) it(`a lost phone, after the retire${cutOff ? ' was cut off before the key changed, and the app started again' : ''} and after a later removal`, async () => {
    let phrase; let lost;
    const c = await restoredOwnerCircle({ others: ['dan'], beforeLoss: async ({ anna, G, pod }) => {
      phrase = (await anna.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
      const w = watchedVault(); await openSealed(anna, G, { vault: w.vault, pod: pod ?? newPod() });
      lost = keysOf(anna, G, w.pairs);
    } });
    try {
      const { G, bea, dan } = c; let { again } = c; let left = null; const vault = new VaultMemory(); const pod = withPod ? c.pod : newPod();
      let p = await openSealed(again, G, { vault, pod });
      expect((await reach(lost, { G, dan, producer: p })).file, 'before the retire it opens the key').toBeGreaterThan(0);
      const { version } = await p.controlAgent.keyStore.read();
      if (!cutOff) expect(await again.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase })).toMatchObject({ ok: true });
      else {
        // the address has moved, the key has not: the app hangs there, and is closed
        left = again.agent.circleAddressFor(G);
        const old = memberSealingPubKey(again, G); const closing = again; let reached = false;
        for (const op of ['grantRecipient', 'revokeRecipient', 'revokeRecipients', 'rotateAbove', 'takeLateKeys']) {
          const real = p.controlAgent[op];
          p.controlAgent[op] = (a) => { if (memberSealingPubKey(closing, G) === old) return real(a); reached = true; return new Promise(() => {}); };
        }
        again.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase }).catch(() => {});
        expect(await until(() => (reached ? true : null), { timeout: 20_000, step: 50 }), 'the address moved').toBe(true);
        const cut = await p.controlAgent.keyStore.read();
        expect([cut.recipients.includes(old), cut.recipients.includes(memberSealingPubKey(again, G))], 'the key lists the old address alone').toEqual([true, false]);
        again = await c.restart();
        p = await openSealed(again, G, { vault, pod: withPod ? pod : newPod() });
        expect((await p.controlAgent.keyStore.read()).recipients, 'the new address is let in at the start').toContain(memberSealingPubKey(again, G));
        again.pullLanes(G);   // a shell's start asks every circle's lanes; the key changes once they answered
      }
      expect(await moved(p, dan, G, version), 'the retire changes the key').toBe(true);
      expect(await reach(lost, { G, dan, producer: p }), 'after the retire').toEqual(NOTHING);
      // the retirement was cut off too: the start finishes it for the address this phone left, and the members hear it
      if (cutOff) for (const node of [again, dan]) {
        expect(await until(async () => ((await c.rowAt(node, again.pubKey))?.retiredAddresses?.some((r) => r.address === left) ? true : null), { timeout: 20_000, step: 100 }), 'the address left is retired').toBe(true);
        expect((await c.rowAt(node, again.pubKey)).circleAddresses, 'the one it is at now stands').toContain(again.agent.circleAddressFor(G));
      }
      const then = (await p.controlAgent.keyStore.read()).version;
      expect(await again.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey })).toMatchObject({ revoked: true });
      expect(await moved(p, dan, G, then)).toBe(true);
      expect(await reach(lost, { G, dan, producer: p }), 'after a later removal').toEqual(NOTHING);
    } finally { await c.close(); }
  }, 120_000);

  it('a second live device that was revoked', async () => {
    let after = null;
    // measured before any loss: the restore that would follow is not this test's
    await restoredOwnerCircle({ others: ['dan'], beforeLoss: async ({ anna, people: { dan }, G, first, pod, relay }) => {
      const phrase = (await anna.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
      const { uri } = await anna.agent.callSkill('household', 'buildEnrollOffer', {}); const storage = memStorage(); await stashEnrollOffer(storage, uri);
      const agentOpts = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), enrollOfferStorage: storage };
      const pre = await bootRealAgentNode('tablet-pre', { agentOpts });
      expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'tablet' })).ok).toBe(true); await teardown(pre);
      const tablet = await bootRealAgentNode('tablet', { agentOpts: { ...agentOpts, registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
      try {
        await connectNodesOverRelay([tablet], { relayUrl: relay.url }); await bindCircleAddresses([tablet], G);
        await consumeEnrollOffer({ agent: tablet.agent, callSkill: (a, o, x) => tablet.agent.callSkill(a, o, x), sendPeerMessage: (t, pl, o) => tablet.agent.sendPeerMessage(t, pl, o), storage });
        expect(await until(() => (tablet.keyEventStore.list(G).length ? true : null), { timeout: 15_000, step: 100 })).toBe(true);
        const w = watchedVault(); await openSealed(tablet, G, { vault: w.vault, pod: withPod ? pod : newPod() });
        const keys = keysOf(tablet, G, w.pairs);
        expect((await reach(keys, { G, dan, producer: first })).file, 'the live device opens the key').toBeGreaterThan(0);
        const { version } = await first.controlAgent.keyStore.read();
        expect(await anna.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: tablet.agent.persona('default').enrolledDevice?.deviceId, circleIds: [G] })).toMatchObject({ ok: true });
        expect(await moved(first, dan, G, version)).toBe(true);
        after = await reach(keys, { G, dan, producer: first });
      } finally { await teardown(tablet).catch(() => {}); }
      throw new Error('measured');
    } }).catch((err) => { if (err.message !== 'measured') throw err; });
    expect(after).toEqual(NOTHING);
  }, 120_000);
});
