/**
 * A RESTORE FROM THE POD REACHES THE CIRCLE'S OTHER MEMBERS (Frits, 2026-12-25: the pod copy carries each circle's member
 * list by default, sealed). Before, the pod copy carried a circle's rules rows only, and the pod's restore made no offer
 * to anyone: the circle came back named, with nobody to reach. The file did, the pod did not.
 *
 *   1  the phone and Bea share a circle over a relay; the phone is signed in to its pod, and is lost
 *   2  a wiped phone restores from the phrase; "Finishing your restore" asks its status first, then the person signs in
 *      to the pod (the shells' order)
 *   3  the stashed offer names Bea in that circle, the shell's consume runs as the shells compose it, and Bea's line
 *      reaches the restored phone
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { createRegistryPodMedium, REGISTRY_TOUCH_DELAY_MS } from '../src/v2/registryCarrier.js';
import { pendingEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { createConnectionPoints, takeUpPoint } from '../src/v2/connectionPoints.js';

let CIRCLE;
const NO_FALLBACK = { allowAddressFallback: false };
const log = () => new EventLog({ initial: [], muted: [] });
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const textsIn = (node, cid) => node.chatRail.storedStatements(cid).map((st) => st?.body?.payload?.text).filter(Boolean);

function memoryPodSource(store = new Map()) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  return {
    store,
    async read(uri) { if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { store.set(uri, String(content)); return {}; },
    async delete(uri) { store.delete(uri); },
    async list() { return { entries: [...store.keys()] }; },
  };
}
function makeFakeNkn({ address = 'app.fake.pod-members' } = {}) {
  const instance = {
    addr: address, sends: [],
    handlers: { connect: [], message: [], error: [] },
    on(event, cb) { (this.handlers[event] ??= []).push(cb); },
    async send(to, payload) { this.sends.push({ to, payload }); },
    close() {},
  };
  return { Client: function () { queueMicrotask(() => { for (const cb of instance.handlers.connect) cb(); }); return instance; } };
}
/** the pod as a session gives it: none until `session.on` */
const podOpts = (pod, session) => ({
  registryBackend: createMemoryBackend(),
  provisionRegistryMedium: async (strategy) => (session.on ? createRegistryPodMedium({ podSource: pod, strategy }) : null),
});
/** the pod copy has settled: its bytes unchanged over three of the copy's own upload waits */
async function podSettled(pod) {
  let last = null; let same = 0;
  for (let i = 0; i < 40 && same < 3; i += 1) {
    await new Promise((r) => setTimeout(r, REGISTRY_TOUCH_DELAY_MS));
    const now = JSON.stringify([...pod.store.entries()]);
    same = (now === last && pod.store.size > 0) ? same + 1 : 0;
    last = now;
  }
}

describe('a restore from the pod reaches the circle\'s other members', () => {
  let relay; let phone; let bea; let newPhone; let phrase;
  const pod = memoryPodSource();
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-pm', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), ...podOpts(pod, { on: true }), deviceLog: log() } });
    bea = await bootRealAgentNode('bea-pm', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { setId: (id) => { CIRCLE = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    await podSettled(pod);
    await teardown(phone);
    phone = null;
  }, 240_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('the pod\'s offer names Bea in the circle, the consume reaches her, and her line reaches the restored phone', async () => {
    const pre = await bootRealAgentNode('new-pm-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true });
    await teardown(pre);
    const session = { on: false };
    const storage = memStorage();
    newPhone = await bootRealAgentNode('new-pm', { agentOpts: { ...NO_FALLBACK, ...vaults, ...podOpts(pod, session), enrollOfferStorage: storage, deviceLog: log() } });
    const nknLib = makeFakeNkn();
    const onPeerMessage = (env) => newPhone._routerRef.fn?.(env);
    await newPhone.agent.connectPeerTransport({ nknLib, onPeerMessage });   // NKN only: no relay yet, as a wiped phone
    // the shells' order: the finish screen asks the status first, then the person signs in to the pod
    await newPhone.agent.callSkill('household', 'restoreStatus', {});
    session.on = true;
    expect((await newPhone.agent.callSkill('household', 'podSessionReady', {}))?.ok).toBe(true);

    const offer = await until(() => pendingEnrollOffer(storage).then((o) => (o?.circles?.length ? o : null)), { timeout: 10_000, step: 200 });
    expect(offer?.circles?.map((c) => c.id) ?? [], 'the pod brought the circle with its members: the offer names it').toEqual([CIRCLE]);
    expect([offer.circles[0].address, ...(offer.circles[0].others ?? [])], 'and Bea in it').toContain(bea.pubKey);

    let saved = null;
    const points = createConnectionPoints({ initial: [], save: () => {} });
    const register = () => bindCircleAddresses([newPhone], CIRCLE).catch(() => null);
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

    expect(newPhone.agent.relay?.url ?? null, 'the circle\'s point is the restored phone\'s relay').toBe(relay.url);
    await bindCircleAddresses([newPhone, bea], CIRCLE);
    await sendCircleChat(bea, { groupId: CIRCLE, msgId: 'pm-1', text: 'hallo teruggekomen telefoon' });
    expect(await until(() => (textsIn(newPhone, CIRCLE).includes('hallo teruggekomen telefoon') ? true : null), { timeout: 20_000, step: 250 }),
      'Bea\'s line reached the phone the pod restored').toBe(true);
  }, 240_000);
});
