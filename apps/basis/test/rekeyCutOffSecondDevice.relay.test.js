/**
 * A REVOKE THAT IS CUT OFF, WITH A SECOND DEVICE THAT STAYS. The phone revokes the laptop and its app closes right after its
 * address moved: nothing is handed over, rotated or retired yet, and the phrase is gone. The next start finishes it in
 * order. The person's box takes the next root BEFORE the old address is retired (it stands at that address), and the
 * laptop is out. Bea is an admin too: her device rotates as well when it hears the retirement.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { openSealed, newPod } from './support/restoredOwner.js';
import { enrolFull } from './support/enrolFull.js';
import { strategyFromKeyLog } from '../src/v2/keyEventStore.js';

const log = () => new EventLog({ initial: [], muted: [] });

describe('a revoke cut off right after the move, with a second device that stays', () => {
  it('the next start hands the box the next root, rotates and retires the old address; the box goes on, the laptop reads nothing new', async () => {
    const relay = await startJourneyRelay(); const nodes = [];
    try {
      const disk = fs.mkdtempSync(path.join(os.tmpdir(), 'rekey-cut-'));
      const stays = {
        ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
        pinboardPersistDb: { path: path.join(disk, 'pinboard-state.json') }, householdPersistDb: { path: path.join(disk, 'household-state.json') },
      };
      const phone = await bootRealAgentNode('phone', { agentOpts: stays }); nodes.push(phone);
      const bea = await bootRealAgentNode('bea', { agentOpts: { deviceLog: log() } }); nodes.push(bea);
      await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
      const { groupId: G } = await createCircle(phone, { name: 'Huis' });
      await joinExistingCircle(phone, bea, { groupId: G, handle: 'bea' });
      await bindCircleAddresses([phone, bea], G);
      const vault = new VaultMemory();
      await openSealed(phone, G, { vault, pod: newPod() });
      expect(await until(() => (bea.keyEventStore.list(G).length ? true : null), { timeout: 15_000, step: 50 })).toBe(true);
      expect((await phone.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: bea.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
      const rowAt = async (node) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === phone.pubKey);
      const retiredAt = async (node, address) => !!(await rowAt(node))?.retiredAddresses?.some((r) => r.address === address);

      const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
      const box = await enrolFull({ A: phone, label: 'box', relay, circle: G, phrase }); nodes.push(box);
      const laptop = await enrolFull({ A: phone, label: 'laptop', relay, circle: G, phrase }); nodes.push(laptop);
      const old = phone.agent.circleAddressFor(G);
      expect([box, laptop].map((n) => n.agent.circleAddressFor(G)), 'three devices at one address').toEqual([old, old]);
      await openSealed(bea, G, { vault: new VaultMemory(), pod: newPod() });

      // CUT OFF: the first listener told of the move never answers
      let cut; const moved = new Promise((res) => { cut = res; });
      phone.agent.onCircleRootMoved(() => { cut(true); return new Promise(() => {}); });
      phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: [G] }).catch(() => {});
      expect(await Promise.race([moved, new Promise((res) => { setTimeout(() => res(false), 60_000); })]), 'the address moved').toBe(true);
      const now = phone.agent.circleAddressFor(G);
      expect(now).not.toBe(old);
      expect([box.agent.circleAddressFor(G), await retiredAt(bea, old)], 'nothing is handed over or retired yet').toEqual([old, false]);
      await teardown(phone);

      const again = await bootRealAgentNode('phone-again', { agentOpts: stays }); nodes.push(again);
      await again.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => again._routerRef.fn?.(env), awaitRelayReady: true });
      await bindCircleAddresses([again], G);
      expect(again.agent.circleAddressFor(G), 'the phone stands where it moved to').toBe(now);
      await openSealed(again, G, { vault, pod: newPod() });
      again.pullLanes?.(G);

      const got = {
        boxMoved: await until(() => (box.agent.circleAddressFor(G) === now ? true : null), { timeout: 30_000, step: 200 }) === true,
        retiredAtBea: await until(async () => ((await retiredAt(bea, old)) ? true : null), { timeout: 30_000, step: 200 }) === true,
        retiredAtBox: await until(async () => ((await retiredAt(box, old)) ? true : null), { timeout: 30_000, step: 200 }) === true,
      };
      expect(got).toEqual({ boxMoved: true, retiredAtBea: true, retiredAtBox: true });
      expect((await rowAt(bea)).circleAddresses, 'the person still has an address').toContain(now);

      const opens = (node, text) => { try { return strategyFromKeyLog({ events: node.keyEventStore.list(G), groupId: G, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(G).privateKey }).open(text); } catch { return null; } };
      const seals = (node) => { try { return strategyFromKeyLog({ events: node.keyEventStore.list(G), groupId: G, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(G).privateKey }).seal('daarna'); } catch { return null; } };
      // whoever seals last, everyone who stays reads it and the laptop does not
      const read = await until(() => {
        const texts = [again, box, bea].map(seals);
        return texts.every((t) => t && [again, box, bea].every((n) => opens(n, t) === 'daarna') && opens(laptop, t) === null) ? true : null;
      }, { timeout: 30_000, step: 300 });
      expect(read, 'the phone, the box and Bea read each other, the laptop none of it').toBe(true);
    } finally { await teardown(...nodes).catch(() => {}); await relay.close?.(); }
  }, 300_000);
});
