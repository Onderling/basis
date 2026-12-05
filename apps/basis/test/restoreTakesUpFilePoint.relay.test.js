/**
 * A RESTORE TAKES UP THE POINT THE RECOVERY FILE NAMES, on a phone that has none (phone walk 2026-12-05, Samsung): the
 * file named the circle's relay, and the restore's consume added it BESIDE nothing. No primary, so the circle addresses
 * were never registered on it ("address-not-held"), the points screen said "You have no connection points yet", and the
 * socket counted as a connection point, so the finish screen dropped its no-point line.
 *
 *   1  the phone and Bea share a circle over a relay; the phone exports its recovery file and is lost
 *   2  a new phone with NO relay (NKN only) restores from the phrase and that file, and the consume runs with the
 *      shell's `takeUpPoint` (connectionPoints.js), composed as the shells compose it
 *   3  the relay is the new phone's relay now, the points list names it as the circle's, and Bea's line reaches it
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { createConnectionPoints, takeUpPoint } from '../src/v2/connectionPoints.js';

const CIRCLE = 'thuis-file-point';
const NO_FALLBACK = { allowAddressFallback: false };
const log = () => new EventLog({ initial: [], muted: [] });
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const textsIn = (node, cid) => node.chatRail.storedStatements(cid).map((st) => st?.body?.payload?.text).filter(Boolean);

function makeFakeNkn({ address = 'app.fake.file-point' } = {}) {
  const instance = {
    addr: address, sends: [],
    handlers: { connect: [], message: [], error: [] },
    on(event, cb) { (this.handlers[event] ??= []).push(cb); },
    async send(to, payload) { this.sends.push({ to, payload }); },
    close() {},
  };
  return { Client: function () { queueMicrotask(() => { for (const cb of instance.handlers.connect) cb(); }); return instance; } };
}

describe('a restore takes up the point the recovery file names', () => {
  let relay; let phone; let bea; let newPhone; let phrase; let file;
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-fp', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    bea = await bootRealAgentNode('bea-fp', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { groupId: CIRCLE, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    await teardown(phone);
    phone = null;
  }, 240_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('the new phone with no relay takes the file\'s point up as its relay, lists it, and hears the circle', async () => {
    const pre = await bootRealAgentNode('new-fp-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-fp', { agentOpts: { ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log() } });
    const nknLib = makeFakeNkn();
    const onPeerMessage = (env) => newPhone._routerRef.fn?.(env);
    await newPhone.agent.connectPeerTransport({ nknLib, onPeerMessage });   // NKN only: no relay, as the walked phone
    expect(newPhone.agent.relay?.url ?? null, 'the new phone starts with no relay').toBe(null);

    const imported = await newPhone.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    expect(imported.bootstrap?.offer, 'the file brought an offer').toBeTruthy();
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);

    // the shell's composition: its points list, its saved relay setting, its set-relay (save + connect with the relay)
    let saved = null;
    const points = createConnectionPoints({ initial: [], save: () => {} });
    const register = () => bindCircleAddresses([newPhone], CIRCLE).catch(() => null);
    // bounded: a consume that cannot reach anyone keeps trying; what it took up by then is what is judged
    const consumed = consumeEnrollOffer({
      agent: newPhone.agent,
      callSkill: (app, op, args) => newPhone.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => newPhone.agent.sendPeerMessage(to, payload, opts),
      storage,
      registerCirclePresence: register,
      takeUpPoint: (url, circleId) => takeUpPoint(url, {
        circleId, points, saved, primaryUrl: newPhone.agent.relay?.url ?? null,
        setRelay: async (u) => { saved = u; await newPhone.agent.connectPeerTransport({ nknLib, onPeerMessage, relayUrl: u, awaitRelayReady: true }); await register(); return { ok: true }; },
        addRelay: (u) => newPhone.agent.addRelay(u, { awaitReady: true }),
        registerPresence: register,
      }),
    });
    await Promise.race([consumed, new Promise((r) => setTimeout(r, 60_000))]);

    expect(newPhone.agent.relay?.url ?? null, 'the file\'s point is the new phone\'s relay now').toBe(relay.url);
    expect(saved, 'and saved as the relay setting').toBe(relay.url);
    expect(points.pointsFor(CIRCLE).map((p) => p.url), 'the points list names it as the circle\'s').toEqual([relay.url]);
    await bindCircleAddresses([newPhone, bea], CIRCLE);
    await sendCircleChat(bea, { groupId: CIRCLE, msgId: 'fp-1', text: 'hallo nieuwe telefoon' });
    expect(await until(() => (textsIn(newPhone, CIRCLE).includes('hallo nieuwe telefoon') ? true : null), { timeout: 20_000, step: 250 }),
      'Bea\'s line reached the new phone over the file\'s point').toBe(true);
  }, 180_000);
});
