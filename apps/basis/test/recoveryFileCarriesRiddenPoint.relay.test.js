/**
 * THE RECOVERY FILE NAMES THE POINT A CIRCLE RIDES, also one added by hand after the circle was made (phone walks
 * 2026-12-05: circles made on a phone with no connection point recorded none, so the file carried none and the
 * restored phone had nobody to reach). A device up on NKN alone makes a circle, then takes a relay up (what Add on
 * the connection points does), and exports: the file's membership record names that relay.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity, Bootstrap } from '@onderling/core';
import { circleMembershipsOf } from '@onderling/agent-registry';
import { bootRealAgentNode, createCircle, teardown, until } from './support/pairRealAgents.js';
import { startJourneyRelay } from './support/testRelay.js';
import { openRecoveryFile, createRegistryPodMedium } from '../src/v2/registryCarrier.js';
import { settingsSealStrategyForIdentity } from '../src/v2/sharedCopyOpener.js';

function makeFakeNkn({ address = 'app.fake.ridden' } = {}) {
  const instance = {
    addr: address, sends: [],
    handlers: { connect: [], message: [], error: [] },
    on(event, cb) { (this.handlers[event] ??= []).push(cb); },
    async send(to, payload) { this.sends.push({ to, payload }); },
    close() {},
  };
  return { Client: function () { queueMicrotask(() => { for (const cb of instance.handlers.connect) cb(); }); return instance; } };
}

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

let RIDDEN;
let RIDDEN_POD;   // the circle ids, as the helper mints them

describe('the recovery file carries the point a circle rides', () => {
  let relay; let A; let B;
  afterAll(async () => { await teardown(A, B); await relay?.close?.(); });

  it('a circle made with no point, a point added after: the file names it', async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('A-ridden');
    const nknLib = makeFakeNkn();
    const onPeerMessage = (env) => A._routerRef.fn?.(env);
    await A.agent.connectPeerTransport({ nknLib, onPeerMessage });
    await createCircle(A, { setId: (id) => { RIDDEN = id; }, name: 'Ridden' });
    // the point added by hand: set-relay connects again, with the relay
    await A.agent.connectPeerTransport({ nknLib, onPeerMessage, relayUrl: relay.url, awaitRelayReady: true });

    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const seal = settingsSealStrategyForIdentity(await AgentIdentity.fromSeed(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('recovery-seal'), new VaultMemory()));
    const exported = await A.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    const body = openRecoveryFile({ strategy: seal, file: exported.file });
    const rec = circleMembershipsOf((body.agents ?? []).find((a) => a?.agentId === 'default'))[RIDDEN];
    expect(rec, 'the circle is in the file').toBeTruthy();
    expect(rec.relays, 'the file names the point the circle rides').toEqual([relay.url]);
  }, 120_000);

  it('the pod\'s registry copy names it too (a restore from the pod, not the file)', async () => {
    const pod = memoryPodSource();
    let strategy = null;
    B = await bootRealAgentNode('B-ridden', { agentOpts: { provisionRegistryMedium: async (s) => { strategy = s; return createRegistryPodMedium({ podSource: pod, strategy: s }); } } });
    const nknLib = makeFakeNkn({ address: 'app.fake.ridden-b' });
    const onPeerMessage = (env) => B._routerRef.fn?.(env);
    await B.agent.connectPeerTransport({ nknLib, onPeerMessage });
    await createCircle(B, { setId: (id) => { RIDDEN_POD = id; }, name: 'Ridden pod' });
    await B.agent.connectPeerTransport({ nknLib, onPeerMessage, relayUrl: relay.url, awaitRelayReady: true });
    // a registry write after the point came up: the pod copy goes up again
    await B.agent.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: RIDDEN_POD, handle: 'bee' });
    expect(strategy, 'the pod medium was provisioned').toBeTruthy();
    const medium = await createRegistryPodMedium({ podSource: pod, strategy });
    let rec = null;
    await until(async () => {
      for (const key of pod.store.keys()) {
        let body = null;
        try { const raw = await medium.read(key); body = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { body = null; }
        const found = circleMembershipsOf((body?.agents ?? []).find((a) => a?.agentId === 'default'))?.[RIDDEN_POD];
        if (found?.relays?.length) { rec = found; return true; }
      }
      return null;
    }, { timeout: 10_000, step: 100 }).catch(() => null);
    expect(rec?.relays, 'the pod copy names the point the circle rides').toEqual([relay.url]);
  }, 120_000);
});
