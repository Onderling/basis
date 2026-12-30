/**
 * THE RESTORE'S HOLD, IN THE FAILED ORDER OF THE PHONE WALKS (2026-11-29/30).
 *
 * A restored phone re-derives the person's address keys from the phrase. On the walks, its pod listed nothing (the
 * phone's pod client answered 0 without a throw), the person retired the old phone anyway, and every revoke chained
 * from nothing: a second statement off the parent the old phone had already used, which every member's device answers
 * with "your key signed two different versions of your history".
 *
 *   1  the phone mirrors its history to the pod; Bea and the phone share a circle; the phone is lost
 *   2  a new phone, restored with the phrase, whose pod lists NOTHING while the mirror's head is there, and Bea is
 *      offline, so no member's catch-up can answer either: the retire is refused with "history-loading" and nothing is
 *      signed in the circle; only the registry tombstone (no circle statement, it chains nowhere) is written at once
 *   3  the pod answers: the history comes back, the hold lifts, the retire signs, and every statement of every
 *      address chains from a distinct parent: no fork
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { HISTORY_LOADING } from '../src/v2/restoreHold.js';
import { DEVICE_DELEGATIONS_KEY } from '@onderling/agent-registry';

let CIRCLE;
const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });

/** The person's pod: a raw map behind a SolidPodSource shape; `down.on` makes its listing answer nothing (no throw). */
function podFor(map, down = { on: false }) {
  return {
    async read(uri) { if (!map.has(uri)) { const e = new Error('404'); e.status = 404; throw e; } return { content: map.get(uri) }; },
    async write(uri, body) { map.set(uri, String(body)); },
    async delete(uri) { map.delete(uri); },
    async list(pre) {
      if (down.on) return [];
      const out = new Set();
      for (const k of map.keys()) {
        if (!k.startsWith(pre) || k === pre) continue;
        const rest = k.slice(pre.length); const i = rest.indexOf('/');
        out.add(i < 0 ? k : pre + rest.slice(0, i + 1));
      }
      return [...out];
    },
  };
}
const provisionOver = (map, down) => async (strategy) => createSealedPodDataSource({ podSource: podFor(map, down), podUrl: 'mem://', strategy });

/** Two statements of one address off one parent, per lane of the circle: the fork the members' devices answer. */
function forksIn(node, circleId) {
  const seen = new Map(); const forks = [];
  for (const rail of [node.agent.membershipRail, node.chatRail].filter(Boolean)) {
    for (const st of rail.storedStatements(circleId) ?? []) {
      const b = st?.body; if (!b?.author || !b?.hash) continue;
      const key = `${rail.entryKind}|${b.author}|${b.parentHash ?? ''}`;
      const set = seen.get(key) ?? new Set(); set.add(b.hash); seen.set(key, set);
      if (set.size === 2) forks.push(key);
    }
  }
  return forks;
}
const revokesIn = (node, circleId) => (node.agent.membershipRail.storedStatements(circleId) ?? []).filter((s) => s?.body?.kind === 'address-revoke');
const delegationOf = async (node, deviceId) => {
  const props = (await node.agent.callSkill('agents', 'getProfileProperties', { id: 'default' }))?.properties ?? {};
  return (props[DEVICE_DELEGATIONS_KEY]?.value ?? props[DEVICE_DELEGATIONS_KEY] ?? {})[deviceId] ?? null;
};

describe('the restore\'s hold, in the failed order of the phone walks', () => {
  let relay; let phone; let bea; let newPhone; let phrase; let file; let oldPhoneId;
  const pod = new Map();
  const down = { on: true };
  const newPhoneVaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const beaRef = {}; const newRef = {};
  const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(pod, { on: false }),
    } });
    bea = await bootRealAgentNode('bea', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    beaRef.node = bea;
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { setId: (id) => { CIRCLE = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    await sendCircleChat(phone, { groupId: CIRCLE, msgId: 'pre-1', text: 'voordat de telefoon kwijtraakte' });
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    // the phone's history is on the pod before it is lost
    const flushed = await until(async () => {
      await phone.agent.callSkill('household', 'flushHistoryMirror', {});
      return [...pod.keys()].some((k) => /log\/[^/]+\/batch-\d+\.json$/.test(k)) && [...pod.keys()].some((k) => k.endsWith('basis/history/head.json')) ? true : null;
    }, { timeout: 20_000, step: 250 });
    expect(flushed, `the phone's history never reached the pod: ${[...pod.keys()].join(' ')}`).toBe(true);
    oldPhoneId = phone.agent.persona('default').enrolledDevice?.deviceId ?? null;
    await teardown(phone);
    phone = null;
    // Bea is away: no member can answer the new phone's catch-up, as for a person whose circles are all asleep
    await teardown(bea);
    bea = null;
  }, 240_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('2 · restored, the pod lists nothing: the retire is refused and nothing is signed', async () => {
    const pre = await bootRealAgentNode('new-phone-pre', { agentOpts: newPhoneVaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-phone', { agentOpts: {
      ...NO_FALLBACK, ...newPhoneVaults, registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(pod, down), podSessionRetryMs: 300,
    }, verifyChatBinding: productionBinding(newRef) });
    newRef.node = newPhone;
    await newPhone.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => newPhone._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await newPhone.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([newPhone], CIRCLE);
    await consumeEnrollOffer({
      agent: newPhone.agent,
      callSkill: (app, op, args) => newPhone.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => newPhone.agent.sendPeerMessage(to, payload, opts),
      storage,
      contentPulls: (circleId, address) => newPhone.chatCatchUp.requestFrom(address, circleId),
    });
    const r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE] });
    expect(r.outcome, JSON.stringify(r)).toBe(HISTORY_LOADING);
    expect(revokesIn(newPhone, CIRCLE), 'a revoke was signed while the history was not here').toHaveLength(0);
    expect(forksIn(newPhone, CIRCLE), 'the new phone forked an address while held').toEqual([]);
    // what does not chain went at once: the old phone is tombstoned on the person's registry
    if (oldPhoneId) expect((await delegationOf(newPhone, oldPhoneId))?.revoked, 'the old phone was not tombstoned on the registry').toBe(true);
    expect(r.tombstoned?.length ?? 0, JSON.stringify(r)).toBeGreaterThan(0);
  }, 240_000);

  it('3 · the pod answers: the history comes back, the retire signs from the real heads, no fork', async () => {
    down.on = false;   // the pod lists again; the hold's read is tried again on its own
    let r = null;
    const done = await until(async () => {
      r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE] });
      return r?.ok ? true : null;
    }, { timeout: 30_000, step: 500 });
    expect(done, `the retire never went through: ${JSON.stringify(r)}`).toBe(true);
    expect(revokesIn(newPhone, CIRCLE).length, 'the retire signed no revoke').toBeGreaterThan(0);
    expect(forksIn(newPhone, CIRCLE), 'an address has two statements off one parent').toEqual([]);
  }, 300_000);   // Bea is away, and every press of the retire asks at each address this phone may have had: about 150 s
});

/**
 * AN EMPTY POD IS NOT AN ANSWER for a circle the registry lists: the earlier phone had the mirror off, so the pod holds
 * nothing while Bea holds the address's chain. The retire waits for Bea's catch-up and then chains from the real head.
 * (Red when `empty` lifted the hold: the revokes were signed from nothing, and Bea's statements, once caught up, showed
 * the fork.)
 */
describe('the restore\'s hold, with the mirror off: an empty pod waits for a member', () => {
  let relay; let phone; let bea; let newPhone; let phrase; let file;
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const beaRef = {}; const newRef = {};
  const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));
  let CIRCLE2;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    // no pod medium: this phone never mirrored
    phone = await bootRealAgentNode('phone-off', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    bea = await bootRealAgentNode('bea-off', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    beaRef.node = bea;
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { setId: (id) => { CIRCLE2 = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE2);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    await teardown(phone);
    phone = null;
  }, 240_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('the pod is empty, Bea is online: the retire waits for her answer and forks nothing', async () => {
    const pre = await bootRealAgentNode('new-off-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-off', { agentOpts: {
      ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(new Map(), { on: false }),   // a pod that answers, and holds no mirror
    }, verifyChatBinding: productionBinding(newRef) });
    newRef.node = newPhone;
    await newPhone.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => newPhone._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await newPhone.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([newPhone], CIRCLE2);
    await consumeEnrollOffer({
      agent: newPhone.agent,
      callSkill: (app, op, args) => newPhone.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => newPhone.agent.sendPeerMessage(to, payload, opts),
      storage,
      contentPulls: (circleId, address) => newPhone.chatCatchUp.requestFrom(address, circleId),
    });
    const r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE2] });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    // the old phone's chain as Bea holds it is here (its `create`), so a fork against it would show
    const caughtUp = await until(async () => ((newPhone.agent.membershipRail.storedStatements(CIRCLE2) ?? []).some((s) => s?.body?.kind === 'create') ? true : null), { timeout: 20_000, step: 250 });
    expect(caughtUp, 'the old phone\'s statements never reached the new phone').toBe(true);
    expect(revokesIn(newPhone, CIRCLE2).length, 'the retire signed no revoke').toBeGreaterThan(0);
    expect(forksIn(newPhone, CIRCLE2), 'an address has two statements off one parent').toEqual([]);
  }, 240_000);
});
