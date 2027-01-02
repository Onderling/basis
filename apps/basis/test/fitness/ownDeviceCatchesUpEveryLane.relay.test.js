/**
 * A SIBLING THAT MISSED THE CARRY CATCHES UP AT CONNECT, IN EVERY LANE (decisions 2027-01-02, "own devices are asked
 * first, by device address, in every lane at every connect").
 *
 * The carry between a person's own devices (siblingCarry.js) is sent once. A box that was away longer than the relay keeps
 * a message, or whose receive failed, had only the connect pull left, and that asked other members only (the deny-wins
 * lanes) or the own row's circle addresses (the content lanes), which since one address per persona are the box's own.
 * In a circle of one person and two devices nobody else can answer: here the box must get every lane from the phone.
 *
 * Driven by the lane registry (`JOIN_PULL_LANES`): every lane needs a writer below and a rail to read, or this fails; so a
 * new lane is covered without anyone remembering. Production here: the real factory (phone + an enrolled box), the real
 * relay, the enrol offer and its consume, the lanes' own writes, the start pull (`pullLanes`, the same as the shells').
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { buildKeyEvent, generateGroupKey, generateKeypair } from '@onderling/pod-client';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, bindCircleAddresses, until, teardown } from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';
import { EventLog } from '../../src/eventLog.js';
import { JOIN_PULL_LANES } from '../../src/v2/circleLanes.js';

let X;
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

/** Each registered lane: where a node keeps it, and one write of the phone's on it. */
const LANES = {
  membership: { rail: (n) => n.agent.membershipRail, write: (p) => p.agent.callSkill('pinboard', 'rotateMyGroupCode', { groupId: X }) },
  gov: { rail: (n) => n.govRail, write: (p) => p.agent.callSkill('pinboard', 'editGroupRules', { groupId: X, rules: { name: 'Thuis', purpose: 'rust na tienen', agreements: 'rust na tienen', version: 1 } }) },
  key: { rail: (n) => n.agent.keyRail, write: async (p) => p.agent.keyEmit(X, buildKeyEvent({ groupId: X, version: 1, groupKey: generateGroupKey(), recipients: [generateKeypair().publicKey] })) },
  task: { rail: (n) => n.agent.itemsRail, write: (p) => p.agent.callSkill('tasks', 'addTask', { circleId: X, text: 'ramen lappen' }) },
  chat: { rail: (n) => n.chatRail, write: (p) => p.agent.chatEmit(X, { msgId: 'own-1', ts: Date.now(), text: 'thuis' }) },
};
const hashes = (rail) => new Set((rail?.storedStatements?.(X) ?? []).map((s) => s?.body?.hash).filter(Boolean));
const lacking = (lane, phone, box) => { const have = hashes(LANES[lane].rail(box)); return [...hashes(LANES[lane].rail(phone))].filter((h) => !have.has(h)); };

describe('a sibling that missed the carry catches up at connect, in every lane', () => {
  let relay; let phone; let box; let dropping = false;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { X = id; }, name: 'Thuis' });
    await bindCircleAddresses([phone], X);
    const offer = await phone.agent.callSkill('household', 'buildEnrollOffer', {});
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, offer.uri)).ok).toBe(true);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('box-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    box = await bootRealAgentNode('box', { agentOpts: { ...vaults, deviceLog: new EventLog({ initial: [], muted: [] }) } });
    await box.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => box._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([box], X);
    const consumed = await consumeEnrollOffer({
      agent: box.agent, callSkill: (a, o, x) => box.agent.callSkill(a, o, x),
      sendPeerMessage: (to, p, o) => box.agent.sendPeerMessage(to, p, o), storage,
    });
    expect(consumed.circles?.find((c) => c.circleId === X)?.ok, JSON.stringify(consumed)).toBe(true);
    expect(await until(async () => ((await phone.agent.ownDevicesIn(X)).length && (await box.agent.ownDevicesIn(X)).length ? true : null), { timeout: 20_000, step: 100 }), 'each knows the other in its device map').toBe(true);
    for (const n of [phone, box]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: X });
    // THE CARRY IS LOST while `dropping`: what the phone puts on the wire then goes nowhere and says it went out, as a send
    // to a box away longer than the relay keeps a message (nothing is held to send again)
    const peer = phone.agent.sa.peer;
    const orig = peer.sendTo.bind(peer);
    peer.sendTo = (to, env, o) => (dropping ? Promise.resolve({ delivered: true }) : orig(to, env, o));
  }, 240_000);

  afterAll(async () => { await teardown(phone, box); await relay?.close?.(); });

  it('every registered lane has a writer and a rail here', () => {
    expect(JOIN_PULL_LANES.filter((l) => !LANES[l]), 'a lane without a case here: add its write and its rail').toEqual([]);
  });

  it('the box, away while the phone wrote on every lane, holds all of it after its start pull', async () => {
    dropping = true;
    for (const lane of JOIN_PULL_LANES) await LANES[lane].write(phone);
    await new Promise((r) => { setTimeout(r, 1_500); });   // the carries went out, and were lost
    dropping = false;
    const missed = Object.fromEntries(JOIN_PULL_LANES.map((l) => [l, lacking(l, phone, box).length]));
    expect(JOIN_PULL_LANES.filter((l) => missed[l] === 0), `the box missed nothing on these lanes, the case proves nothing there: ${JSON.stringify(missed)}`).toEqual([]);
    await box.pullLanes(X);
    const caughtUp = await until(() => (JOIN_PULL_LANES.every((l) => lacking(l, phone, box).length === 0) ? true : null), { timeout: 30_000, step: 200 });
    const still = Object.fromEntries(JOIN_PULL_LANES.map((l) => [l, lacking(l, phone, box).length]));
    expect(caughtUp, `still missing on the box, per lane: ${JSON.stringify(still)}`).toBe(true);
  }, 90_000);
});
