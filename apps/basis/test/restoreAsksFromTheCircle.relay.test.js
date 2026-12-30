/**
 * A RESTORED DEVICE ASKS THE MEMBERS FROM THE CIRCLE'S OWN ADDRESS. Its first requests for a circle's history went out as
 * the person, and a member serves a live address on the roster, never a person key: the membership statements stayed away
 * until a later connect asked again. Only another device of the person is asked as the person.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';


const opts = (more = {}) => ({ itemsLane: true, agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }), ...more } });
const binding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

describe('a device restored from the phrase and the file', () => {
  let relay; const nodes = [];
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('gets the membership statements from a member by its first requests', async () => {
    relay = await startJourneyRelay();
    const beaRef = {}; const newRef = {};
    const phone = await bootRealAgentNode('asks-phone', opts());
    const bea = await bootRealAgentNode('asks-bea', { ...opts(), verifyChatBinding: binding(beaRef) });
    beaRef.node = bea; nodes.push(bea);
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    const { groupId: circle } = await pairCircle(phone, bea, { name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], circle);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const { file } = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(await until(() => (bea.agent.membershipRail.storedStatements(circle).length ? true : null), { timeout: 20_000, step: 100 }), 'Bea holds no membership statement to serve').toBe(true);
    await teardown(phone);

    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('asks-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true });
    await teardown(pre);
    const restored = await bootRealAgentNode('asks-new', { ...opts(vaults), verifyChatBinding: binding(newRef) });
    newRef.node = restored; nodes.push(restored);
    await restored.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => restored._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await restored.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const m = new Map(); const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await consumeEnrollOffer({
      agent: restored.agent, callSkill: (a, o, x) => restored.agent.callSkill(a, o, x), storage,
      sendPeerMessage: (to, p, o) => restored.agent.sendPeerMessage(to, p, o),
      registerCirclePresence: (ids) => bindCircleAddresses([restored], ...(ids ?? [circle])),
    });
    expect(await until(() => (restored.agent.membershipRail.storedStatements(circle).length ? true : null), { timeout: 30_000, step: 250 }), 'no membership statement came from Bea').toBe(true);
  }, 240_000);
});
