/**
 * A REAL RESTORE of the owner of a sealed circle: Anna founds it, Bea (two devices) and the others join; Anna's phone is
 * lost; a new phone gets the phrase, the recovery file and the catch-up, over a relay, with fresh vaults. The producer,
 * its seed and its round are composed as the web shell does (`openSealed`).
 */
import { expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultMemory } from '@onderling/vault';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { Bootstrap, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof, derivePersonKeySeed } from '@onderling/core';
import { PodClient, generateKeypair, sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { makeKeyEventLogSink } from '@onderling/kring-host/keyEventLogSink';
import { EventLog } from '../../src/eventLog.js';
import { startJourneyRelay } from './testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, memberSealingPubKey, until, teardown } from './pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../../src/v2/membershipRail.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';
import { KEY_LANE } from '../../src/v2/keyManifest.js';
import { createCirclePodProducer, seedCircleRoster } from '../../src/v2/circlePodProducer.js';
import { runKeyAudienceCheck } from '../../src/v2/keyAudienceCheck.js';
import { selfMayEstablishKey, keyLaneOf, KEY_STATEMENT_BROADCAST } from '../../src/v2/keyRail.js';


const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const binding = (ref) => rosterBindingVerifier((a, o, x) => ref.node.agent.callSkill(a, o, x));
/** The founder's producer, seed and round, as the web shell composes them (ensureCirclePodSeeded). */
export async function openSealed(node, groupId, { vault, pod, seeded = true, ...more }) {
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
    leftKeys: () => node.agent.sealingKeysLeftIn(groupId),
    mayEstablish: () => selfMayEstablishKey({ callSkill: call, circleId: groupId, selfRef: node.agent.circleSelf?.(groupId)?.webid ?? node.pubKey }),
    ...more,
    keyLane: keyLaneOf({ circleId: groupId, store: node.keyEventStore, rail: node.agent.keyRail, mayChain: node.agent.restoreMayChain, askFirst: node.agent.askKeyLaneFirst }),
  });
  node.circlePods.set(groupId, p);
  if (!seeded) return p;   // as a removal builds it, before the circle was opened: no seed and no round yet
  await seedCircleRoster({ callSkill: call, circleId: groupId, router: node.circleControlAgentRouter, deriveSealingKey: sealingPublicKeyFromNetworkKey });
  await runKeyAudienceCheck({ circleId: groupId, producer: p, callSkill: call });
  return p;
}
export const newPod = () => createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'shared' });

/**
 * @param {object} [a]
 * @param {string[]} [a.others]   who joins beside Bea
 * @param {(c: object) => Promise<any>} [a.beforeLoss]   what happens in the circle before the recovery file is made
 * @param {string[]} [a.lanes]   the lanes that must have answered the new phone
 * @param {boolean} [a.sealed]   false: a circle with no key at all
 * @param {object} [a.firstOpens]   what the old phone's `openSealed` is composed with besides
 */
export async function restoredOwnerCircle({ others = ['cor'], beforeLoss = null, lanes = [MEMBERSHIP_LANE, KEY_LANE], sealed = true, firstOpens = {} } = {}) {
  const relay = await startJourneyRelay(); const nodes = [];
  const close = async () => { await teardown(...nodes).catch(() => {}); await relay.close?.(); };
  const boot = async (name, opts = {}) => {
    const ref = {}; const n = await bootRealAgentNode(name, { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(), ...opts }, verifyChatBinding: binding(ref) });
    ref.node = n; nodes.push(n); return n;
  };
  try {
    const anna = await boot('anna'); const people = { bea: await boot('bea') };
    for (const name of others) people[name] = await boot(name);
    const { bea } = people; const all = [anna, ...Object.values(people)];
    await connectNodesOverRelay(all, { relayUrl: relay.url });
    const { groupId: G } = await createCircle(anna, { name: 'Huis' });
    for (const [handle, n] of Object.entries(people)) await joinExistingCircle(anna, n, { groupId: G, handle });
    await bindCircleAddresses(all, G);
    const rowAt = async (node, w) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === w);
    const pod = newPod();
    const first = sealed ? await openSealed(anna, G, { vault: new VaultMemory(), pod, ...firstOpens }) : null;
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
    const beaKeys = [memberSealingPubKey(bea, G), sealingPublicKeyFromNetworkKey(address)];
    const held = await first?.controlAgent.keyStore.read();
    if (first) expect(beaKeys.map((k) => held.recipients.includes(k)), 'both her devices hold the key before the loss').toEqual([true, true]);
    await beforeLoss?.({ anna, people, G, first, pod, relay });
    const before = await first?.controlAgent.keyStore.read();
    const phrase = (await anna.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const exported = await anna.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(anna);

    // the new phone: the phrase, a second start, the file, the catch-up
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const disk = fs.mkdtempSync(path.join(os.tmpdir(), 'restored-owner-'));
    const stays = {
      registryBackend: createMemoryBackend(), deviceLog: log(),
      pinboardPersistDb: { path: path.join(disk, 'pinboard-state.json') }, householdPersistDb: { path: path.join(disk, 'household-state.json') },
    };
    const pre = await bootRealAgentNode('anna-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    const again = await boot('anna-again', { ...vaults, ...stays });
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
    expect(await until(async () => ((await rowAt(again, people.bea.pubKey))?.vouchedAddresses?.length === 2 ? true : null), { timeout: 20_000, step: 200 }), 'both her addresses are on the restored roster').toBe(true);
    // a restored phone signs nothing in a circle before its history there answered (restoreHold.js): a removal waits for it
    expect(await until(() => (lanes.every((l) => again.agent.restoreHoldStatus()?.answered?.[G]?.includes(l)) ? true : null), { timeout: 30_000, step: 100 }), 'the circle answered the restored phone').toBe(true);
    /** The new phone's app closed, as it stands, and started again on the same storage. */
    const restart = async () => {
      await teardown(again);
      const next = await boot('anna-restarted', { ...vaults, ...stays });
      await next.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => next._routerRef.fn?.(env), awaitRelayReady: true });
      await bindCircleAddresses([next], G);
      return next;
    };
    return { relay, G, again, restart, ...people, beaKeys, pod, before, rowAt, close };
  } catch (err) { await close(); throw err; }
}
