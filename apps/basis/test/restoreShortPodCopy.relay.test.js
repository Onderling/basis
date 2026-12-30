/**
 * A RESTORE FROM A POD COPY THAT IS GENUINE BUT OLD: the pod's history reads fine, yet the lost phone signed once more
 * after that copy (a statement within the mirror's flush delay, or a host serving an earlier copy). The member who got
 * that statement is online.
 *
 *   1  the phone mirrors its history; the pod copy is taken there (the copy the restore will read)
 *   2  the phone signs one more membership statement (Bea made admin); Bea holds it; the phone is lost
 *   3  a new phone restored from the phrase reads the OLD copy ("read"), and retires the old phone: it waits the answer
 *      window for Bea's catch-up, takes the newer head she brings, and chains from it: no address has two statements
 *      off one parent, on either device
 *
 * Red while the pod's read lifted the hold at once: the retire chained from the copy's older head and forked the
 * person's address against the statement Bea held.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, createCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

let CIRCLE;
const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });

function podFor(map) {
  return {
    async read(uri) { if (!map.has(uri)) { const e = new Error('404'); e.status = 404; throw e; } return { content: map.get(uri) }; },
    async write(uri, body) { map.set(uri, String(body)); },
    async delete(uri) { map.delete(uri); },
    async list(pre) {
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
const provisionOver = (map) => async (strategy) => createSealedPodDataSource({ podSource: podFor(map), podUrl: 'mem://', strategy });

/** Two statements of one address off one parent on the membership lane: the fork the members' devices answer. */
function forksIn(node, circleId) {
  const seen = new Map(); const forks = [];
  for (const st of node.agent.membershipRail.storedStatements(circleId) ?? []) {
    const b = st?.body; if (!b?.author || !b?.hash) continue;
    const key = `${b.author}|${b.parentHash ?? ''}`;
    const set = seen.get(key) ?? new Set(); set.add(b.hash); seen.set(key, set);
    if (set.size === 2) forks.push(key);
  }
  return forks;
}
const kindsIn = (node, circleId) => (node.agent.membershipRail.storedStatements(circleId) ?? []).map((s) => s?.body?.kind);

describe('a restore from a pod copy that is genuine but old', () => {
  let relay; let phone; let bea; let newPhone; let phrase; let file;
  const pod = new Map();
  let oldCopy = null;
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const beaRef = {}; const newRef = {};
  const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-short', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(pod),
    } });
    bea = await bootRealAgentNode('bea-short', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    beaRef.node = bea;
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { setId: (id) => { CIRCLE = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    // 1 · the history is on the pod: this is the copy the restore will read
    const flushed = await until(async () => {
      await phone.agent.callSkill('household', 'flushHistoryMirror', {});
      return [...pod.keys()].some((k) => k.endsWith('basis/history/head.json')) ? true : null;
    }, { timeout: 20_000, step: 250 });
    expect(flushed, `the phone's history never reached the pod: ${[...pod.keys()].join(' ')}`).toBe(true);
    oldCopy = new Map(pod);
    // 2 · one more statement by the phone, which Bea holds and the copy does not
    const bePub = bea.agent.circleSelf?.(CIRCLE)?.webid ?? bea.pubKey;
    expect((await phone.agent.callSkill('pinboard', 'setMemberRole', { groupId: CIRCLE, memberWebid: bePub, role: 'admin' }))?.error ?? null).toBeNull();
    const beaHas = await until(async () => (kindsIn(bea, CIRCLE).includes('role') ? true : null), { timeout: 20_000, step: 250 });
    expect(beaHas, `Bea never got the role statement: ${kindsIn(bea, CIRCLE).join(' ')}`).toBe(true);
    await teardown(phone);
    phone = null;
  }, 240_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('3 · the old copy reads fine; the retire waits for Bea, takes her newer head, and forks nothing', async () => {
    const pre = await bootRealAgentNode('new-short-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-short', { agentOpts: {
      ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(oldCopy),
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
    // the pod read answered: the old copy came back whole
    await until(async () => (newPhone.agent.restoreHoldStatus?.()?.answer === 'read' ? true : null), { timeout: 20_000, step: 250 });
    let r = null;
    const done = await until(async () => {
      r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE] });
      return r?.ok ? true : null;
    }, { timeout: 60_000, step: 500 });
    expect(done, `the retire never went through: ${JSON.stringify(r)}`).toBe(true);
    // the newer head reached the new phone, and the revoke reached Bea
    const both = await until(async () => (kindsIn(newPhone, CIRCLE).includes('role') && kindsIn(bea, CIRCLE).includes('address-revoke') ? true : null), { timeout: 30_000, step: 250 });
    expect(both, `new phone: ${kindsIn(newPhone, CIRCLE).join(' ')} · Bea: ${kindsIn(bea, CIRCLE).join(' ')}`).toBe(true);
    expect(forksIn(newPhone, CIRCLE), 'the new phone holds two statements of one address off one parent').toEqual([]);
    expect(forksIn(bea, CIRCLE), 'Bea holds two statements of one address off one parent').toEqual([]);
  }, 240_000);
});

// THE OTHER SIDE OF THE WINDOW: a restored solo founder. Nobody else is on the roster (this device's own row matches
// circleSelf's address), but the person's LOST phone is still listed among their own devices until the retire, and an
// own device with an address counts as someone who can answer (a live tablet would; the hold cannot tell it from the
// lost phone). So a restore nearly always waits ONE window, and the held act then goes through. A circle with no own
// device and nobody else on the roster is free at once (restoreHold.test.js: `hasOthers` false).
describe('a restored solo founder with a pod', () => {
  let relay; let phone; let newPhone; let phrase; let file;
  let SOLO;
  const WINDOW_MS = 3000;
  const pod = new Map();
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-solo', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(pod),
    } });
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { SOLO = id; }, name: 'Alleen', handle: 'ann' });
    await bindCircleAddresses([phone], SOLO);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    const flushed = await until(async () => {
      await phone.agent.callSkill('household', 'flushHistoryMirror', {});
      return [...pod.keys()].some((k) => k.endsWith('basis/history/head.json')) ? true : null;
    }, { timeout: 20_000, step: 250 });
    expect(flushed, 'the phone\'s history never reached the pod').toBe(true);
    await teardown(phone);
    phone = null;
  }, 240_000);
  afterAll(async () => { await teardown(phone, newPhone); await relay?.close?.(); });

  it('waits one window for the lost phone\'s row, then the retire goes through and forks nothing', async () => {
    const pre = await bootRealAgentNode('new-solo-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    // the window cannot start before this boot: the bound below counts from here (a poll that sees the read is late
    // under load, so it cannot say when the window began)
    const bootedFrom = Date.now();
    newPhone = await bootRealAgentNode('new-solo', { agentOpts: {
      ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(pod), restoreAnswerWaitMs: WINDOW_MS,
    } });
    await newPhone.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => newPhone._routerRef.fn?.(env), awaitRelayReady: true });
    // the recovery file brings the registry back: the circle is listed, so its address HAS history (else nothing holds it)
    const imported = await newPhone.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    await bindCircleAddresses([newPhone], SOLO);
    // a solo circle has no member to enroll from: the file's offer carries only its point then, stashed as the restore's
    // own (the agent stashes it so: `keepPoints`)
    const storage = memStorage();
    if (imported.bootstrap?.offer) expect((await stashEnrollOffer(storage, imported.bootstrap.offer, { keepPoints: true })).ok).toBe(true);
    if (imported.bootstrap?.offer) await consumeEnrollOffer({
      agent: newPhone.agent,
      callSkill: (app, op, args) => newPhone.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => newPhone.agent.sendPeerMessage(to, payload, opts),
      storage,
      contentPulls: (circleId, address) => newPhone.chatCatchUp.requestFrom(address, circleId),
    });
    await until(async () => (newPhone.agent.restoreHoldStatus?.()?.answer === 'read' ? true : null), { timeout: 20_000, step: 250 });
    expect(newPhone.agent.restoreHoldStatus().held, 'the window runs').toBe(true);
    expect(await newPhone.agent.restoreMayChain(SOLO, 'membership'), 'the lost phone is still listed as an own device').toBe(false);
    const freed = await until(async () => ((await newPhone.agent.restoreMayChain(SOLO, 'membership')) ? Date.now() : null), { timeout: WINDOW_MS * 3, step: 100 });
    expect(freed, 'the circle was never freed').toBeTruthy();
    expect(freed - bootedFrom, 'free only when the window ended').toBeGreaterThanOrEqual(WINDOW_MS);
    expect(newPhone.agent.restoreHoldStatus().held).toBe(false);
    const r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [SOLO] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(forksIn(newPhone, SOLO)).toEqual([]);
  }, 240_000);
});
