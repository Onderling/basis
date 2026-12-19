/**
 * AN OWNER OF A SEALED CIRCLE ON A POD WHO RESTORES ON A NEW PHONE can still put a member out with every device. The
 * recovery file brings the circle and its members back; whose key is whose was noted on the lost phone only. The key
 * file is on the pod, so every key in it is there and un-noted. The owner's round notes the ones a member's current
 * person key vouches for, and the removal takes them all.
 *
 * A real restore, over a relay: the file, the phrase, the import, the catch-up; a fresh vault; the producer, its seed
 * and its round composed as the web shell does.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { Bootstrap, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof, derivePersonKeySeed } from '@onderling/core';
import { PodClient, generateKeypair, sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { makeKeyEventLogSink } from '@onderling/kring-host/keyEventLogSink';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, memberSealingPubKey, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { MEMBERSHIP_LANE } from '../src/v2/membershipManifest.js';
import { KEY_LANE } from '../src/v2/keyManifest.js';
import { createCirclePodProducer, seedCircleRoster } from '../src/v2/circlePodProducer.js';
import { runKeyAudienceCheck } from '../src/v2/keyAudienceCheck.js';
import { selfMayEstablishKey, KEY_STATEMENT_BROADCAST } from '../src/v2/keyRail.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const binding = (ref) => rosterBindingVerifier((a, o, x) => ref.node.agent.callSkill(a, o, x));
/** The founder's producer, seed and round, as the web shell composes them (ensureCirclePodSeeded). */
async function openSealed(node, groupId, { vault, pod }) {
  const call = (a, o, x) => node.agent.callSkill(a, o, x);
  const keyEventLog = makeKeyEventLogSink({
    groupId, recordLocal: (e) => { node.keyEventStore.record(groupId, e); },
    emitStatement: (gid, e) => node.agent.keyEmit?.(gid ?? groupId, e) ?? null, statementSubtype: KEY_STATEMENT_BROADCAST,
    fanStatement: (gid, statement, only) => call('pinboard', 'broadcastCircleKeyStatement', { groupId: gid ?? groupId, event: statement, msgId: `key:${statement?.body?.hash}`, ts: Date.now(), ...(only ? { only } : {}) }),
    sendPeer: (addr, payload, opts) => node.agent.sendPeerMessage(addr, payload, opts), sendOptions: { hold: true, firstSendTimeoutMs: 0, retryDelays: [] },
    resolveRecipientAddrs: async () => [], resolveRecipientWebids: async () => (await call('pinboard', 'listGroupMembers', { groupId })).members.map((m) => m.webid),
  });
  const p = await createCirclePodProducer({
    circleId: groupId, storagePosture: 'p2', vault, generateKeypair, keyEventLog, circleRootUri: `pseudo-pod://shared/circles/${groupId}`,
    makePodClient: () => new PodClient({ podRoot: 'pseudo-pod://shared/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod: pod }),
    sealingKeyPair: node.agent.circleSealingKeyPairFor(groupId), sealingKeyPairNow: () => node.agent.circleSealingKeyPairFor(groupId),
    mayEstablish: () => selfMayEstablishKey({ callSkill: call, circleId: groupId, selfRef: node.agent.circleSelf?.(groupId)?.webid ?? node.pubKey }),
  });
  node.circlePods.set(groupId, p);
  await seedCircleRoster({ callSkill: call, circleId: groupId, router: node.circleControlAgentRouter, deriveSealingKey: sealingPublicKeyFromNetworkKey });
  await runKeyAudienceCheck({ circleId: groupId, producer: p, callSkill: call });
  return p;
}
const newPod = () => createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'shared' });

describe('an owner restored on a new phone, the key file on the pod', () => {
  let relay; let bea; let cor; let again; let G; let sealed; let beaKeys; const nodes = [];
  const boot = async (name, opts = {}) => {
    const ref = {}; const n = await bootRealAgentNode(name, { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(), ...opts }, verifyChatBinding: binding(ref) });
    ref.node = n; nodes.push(n); return n;
  };
  const rowAt = async (node, w) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === w);
  const file = () => sealed.controlAgent.keyStore.read();

  beforeAll(async () => {
    relay = await startJourneyRelay();
    const anna = await boot('anna'); bea = await boot('bea'); cor = await boot('cor');
    await connectNodesOverRelay([anna, bea, cor], { relayUrl: relay.url });
    ({ groupId: G } = await createCircle(anna, { name: 'Huis' }));
    await joinExistingCircle(anna, bea, { groupId: G, handle: 'bea' });
    await joinExistingCircle(anna, cor, { groupId: G, handle: 'cor' });
    await bindCircleAddresses([anna, bea, cor], G);
    const pod = newPod();
    const first = await openSealed(anna, G, { vault: new VaultMemory(), pod });
    // Bea's second device, announced to the owner with a word of her person key
    const version = (await until(async () => (await rowAt(anna, bea.pubKey))?.personKey ?? null, { timeout: 20_000, step: 200 })).version;
    const beaPhrase = (await bea.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const personKey = { version, seed: derivePersonKeySeed(Bootstrap.fromMnemonic(beaPhrase).deriveAgentSeed('default'), version) };
    const seed = new Uint8Array(32).fill(77); const address = deriveCircleAddress(seed, G);
    await anna._routerRef.fn({
      from: bea.agent.circleAddressFor(G), to: anna.agent.circleAddressFor(G), ts: Date.now(),
      payload: { subtype: 'circle-address-announce', circleId: G, msgId: 'second', ts: Date.now(), announcements: [{
        memberWebid: bea.pubKey, circleId: G, circleAddress: address, circleAddressProof: signCircleLinkFromSeed(seed, G, G, address, bea.pubKey), memberProof: signMemberProof(personKey, G, address, bea.pubKey),
      }] },
    });
    beaKeys = [memberSealingPubKey(bea, G), sealingPublicKeyFromNetworkKey(address)];
    const held = await first.controlAgent.keyStore.read();
    expect(beaKeys.map((k) => held.recipients.includes(k)), 'both her devices hold the key before the loss').toEqual([true, true]);
    const phrase = (await anna.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const exported = await anna.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(anna);

    // the new phone: the phrase, a second start, the file, the catch-up
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('anna-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    again = await boot('anna-again', vaults);
    await again.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => again._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await again.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([again], G);
    await consumeEnrollOffer({
      agent: again.agent, callSkill: (a, o, x) => again.agent.callSkill(a, o, x), sendPeerMessage: (to, p, o) => again.agent.sendPeerMessage(to, p, o),
      storage, contentPulls: (c, a) => again.chatCatchUp.requestFrom(a, c),
    });
    expect(await until(async () => ((await rowAt(again, bea.pubKey))?.vouchedAddresses?.length === 2 ? true : null), { timeout: 20_000, step: 200 }), 'both her addresses are on the restored roster').toBe(true);
    // a restored phone signs nothing in a circle before its history there answered (restoreHold.js): a removal waits for it
    expect(await until(() => ([MEMBERSHIP_LANE, KEY_LANE].every((l) => again.agent.restoreHoldStatus()?.answered?.[G]?.includes(l)) ? true : null), { timeout: 30_000, step: 100 }), 'the circle answered the restored phone').toBe(true);
    sealed = await openSealed(again, G, { vault: new VaultMemory(), pod });
  }, 120_000);
  afterAll(async () => { await teardown(...nodes).catch(() => {}); await relay?.close?.(); });

  it('after opening the circle the owner knows whose the keys in the file are', async () => {
    expect(beaKeys.map((k) => sealed.keyHolders.of(k))).toEqual([bea.pubKey, bea.pubKey]);
    expect((await file()).version, 'and no key was made or rotated for it').toBe(1);
  });

  it('removing her takes both her devices out, in one rotation; the member who stays keeps the key', async () => {
    const r = await again.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey });
    expect(r, 'the removal was signed, not held').toMatchObject({ revoked: true, told: true });
    const held = async () => { const f = await file(); return beaKeys.filter((k) => f.recipients.includes(k)).length; };
    expect(await until(async () => ((await held()) === 0 ? true : null), { timeout: 8_000, step: 100 }), `${await held()} of her 2 keys still in the file`).toBe(true);
    expect((await file()).version).toBe(2);
    expect((await file()).recipients).toContain(memberSealingPubKey(cor, G));
  }, 30_000);
});
