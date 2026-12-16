/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY.
 *
 * The lost phone retired once after the recovery file was made. Bea took that re-key, Cas was away and still admits the
 * address from before it. Cas answers the restored phone too, and first; taken at their word, the phone retires to the
 * very epoch the lost phone holds, and says it is done.
 *
 *   1  the phone shares one circle with Bea and Cas, or one with each; it exports its file, then retires with Cas away
 *   2  a new phone is restored from that file; Cas is back, without what was sent meanwhile, and Bea answers a little later
 *   3  its retire must end above the epoch the lost phone holds, also where Cas answers at the epoch it already stands at
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveCircleRoot } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { pullCircleLanes } from '../src/v2/circleLanes.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

describe('a retire after a restore, with a member who missed the last re-key', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes.filter(Boolean)); try { await relay?.close?.(); } catch { /* */ } nodes = []; relay = null; });

  for (const [what, fileEpoch, together] of [
    ['in one circle, who answers where the phone already stands', 0, true],
    ['in one circle, who answers the search first', 3, true],
    ['in a circle of their own, who answers where the phone already stands', 0, false],
    ['in a circle of their own, who answers the search first', 3, false],
  ]) {
    it(`${what}: it does not move to the epoch the lost phone holds`, async () => {
      relay = await startJourneyRelay();
      const beaRef = {}; const casRef = {}; const newRef = {};
      const phone = await bootRealAgentNode('phone-mb', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
      const bea = await bootRealAgentNode('bea-mb', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
      const cas = await bootRealAgentNode('cas-mb', { verifyChatBinding: productionBinding(casRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
      nodes = [phone, bea, cas];
      beaRef.node = bea; casRef.node = cas;
      await connectNodesOverRelay([phone, bea, cas], { relayUrl: relay.url });
      const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
      if (fileEpoch) await phone.agent.persona('default').switchCircleRoot({ epoch: fileEpoch, seed: deriveCircleRoot(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), fileEpoch) });
      const { groupId: withBea } = await pairCircle(phone, bea, { name: 'Met Bea', handle: 'bea' });
      let withCas = withBea;
      if (together) expect((await joinExistingCircle(phone, cas, { groupId: withBea, handle: 'cas' })).joined?.ok).toBe(true);
      else withCas = (await pairCircle(phone, cas, { name: 'Met Cas', handle: 'cas' })).groupId;
      await bindCircleAddresses(together ? [phone, bea, cas] : [phone, bea], withBea);
      await bindCircleAddresses(together ? [phone, bea, cas] : [phone, cas], withCas);
      const circles = [withBea, withCas];
      const named = [...new Set(circles)];
      const liveAt = async (node, c) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]);
      const admits = (node, c, address) => until(async () => ((await liveAt(node, c)).includes(address) ? true : null), { timeout: 60_000, step: 250 });

      const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
      expect(exported.ok, JSON.stringify(exported)).toBe(true);
      const casHears = cas._routerRef.fn; const beaHears = bea._routerRef.fn;
      cas._routerRef.fn = () => {};   // away, and what is sent meanwhile is gone by the time they are back
      const older = phone.agent.circleAddressFor(withCas);
      expect((await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: named }))?.ok).toBe(true);
      const lost = { epoch: phone.agent.persona('default').circleRoot.epoch, addresses: circles.map((c) => phone.agent.circleAddressFor(c)) };
      expect(lost.epoch).toBe(fileEpoch + 1);
      expect(await admits(bea, withBea, lost.addresses[0]), 'Bea never took the re-key').toBe(true);
      await teardown(phone);
      nodes = [bea, cas];
      expect(await liveAt(cas, withCas), 'Cas is not behind').toContain(older);
      expect(await liveAt(cas, withCas), 'Cas is not behind').not.toContain(lost.addresses[1]);

      const opts = {
        agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() },
        verifyChatBinding: productionBinding(newRef),
      };
      const pre = await bootRealAgentNode('new-mb-pre', { agentOpts: { ownerRootVault: opts.agentOpts.ownerRootVault, chatVault: opts.agentOpts.chatVault } });
      expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
      await teardown(pre);
      const node = await bootRealAgentNode('new-mb', opts);
      newRef.node = node;
      nodes = [bea, cas, node];
      await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
      const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
      expect(imported.ok, imported.error).toBe(true);
      const storage = memStorage();
      expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
      await bindCircleAddresses([node], named);
      await consumeEnrollOffer({
        agent: node.agent, callSkill: (app, op, args) => node.agent.callSkill(app, op, args),
        sendPeerMessage: (to, payload, o) => node.agent.sendPeerMessage(to, payload, o), storage,
        contentPulls: (circleId, address) => node.chatCatchUp.requestFrom(address, circleId),
      });

      cas._routerRef.fn = casHears;
      bea._routerRef.fn = (env) => { setTimeout(() => beaHears(env), 1500); };   // there, and a little slower than Cas
      const r = await node.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: named });
      const now = { epoch: node.agent.persona('default').circleRoot.epoch, addresses: circles.map((c) => node.agent.circleAddressFor(c)) };
      console.info(`[behind] file ${fileEpoch}, lost phone ${lost.epoch}, the retire said ${JSON.stringify(r).slice(0, 300)} and stands at ${now.epoch}`);
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      expect(lost.addresses, 'the retire moved to the addresses the lost phone holds').not.toContain(now.addresses[0]);
      expect(now.epoch).toBe(lost.epoch + 1);
      expect(await admits(bea, withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
      if (!together) return;   // in a circle with nobody else, nothing tells Cas of the move they missed
      const callSkill = (app, op, args) => cas.agent.callSkill(app, op, args);
      const caught = await until(async () => {   // coming back, a shell asks the circle's lanes: Bea has the move Cas missed
        await pullCircleLanes({ membership: cas.membershipCatchUp, gov: cas.govCatchUp, key: cas.keyCatchUp, task: cas.itemsCatchUp, chat: cas.chatCatchUp }, withCas, { callSkill });
        return (await liveAt(cas, withCas)).includes(now.addresses[1]) ? true : null;
      }, { timeout: 60_000, step: 2000 });
      expect(caught, 'Cas, who was behind, never admitted the new phone').toBe(true);
    }, 400_000);
  }
});
