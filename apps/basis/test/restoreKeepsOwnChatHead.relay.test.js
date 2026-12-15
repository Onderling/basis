/**
 * A RESTORE FROM THE POD KNOWS THE PERSON'S OWN LAST LINE. Both shells write a line into the log first and sign it right
 * after, so the pod's mirror holds both copies of it. The restore takes the signed one: the next line written on the new
 * phone builds on the last line the members hold, and nobody sees two versions of the person's history.
 *
 *   1  the phone sends two lines as the shells do; Bea holds them; they are mirrored; the phone is lost, and Bea is away
 *   2  a new phone, restored from the phrase and the file, reads the pod; the person writes a line
 *   3  that line builds on the second one, and Bea's device holds one chain
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { broadcastCircleFanOut } from '@onderling/kring-host';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { createAppDeliveryMap } from '../src/v2/deliveryState.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';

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

/** A line as both shells send it: into the log first, unsigned, and signed by the fan that follows. */
async function writeLine(node, deviceLog, msgId, text) {
  const ts = Date.now();
  deviceLog.append({ id: msgId, type: 'chat-message', ts, actor: 'me', payload: { circleId: CIRCLE, text } });
  await broadcastCircleFanOut({
    rawCallSkill: (app, op, args) => node.agent.callSkill(app, op, args), circleId: CIRCLE, msgId, text, ts, deliveryStateMap: createAppDeliveryMap(),
    signStatement: (c, m) => node.chatRail.signEntry(c, m),
  });
}
const lines = (node) => node.chatRail.storedStatements(CIRCLE).map((s) => s.body);
const lineOf = (node, msgId) => lines(node).find((b) => b.subject === msgId) ?? null;

describe('a restore from the pod, and the person writes on', () => {
  let relay; let phone; let bea; let newPhone;
  const pod = new Map(); const phoneLog = log(); const newLog = log();
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  let phrase; let file; let second;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-head', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: phoneLog,
      provisionHistoryMirror: provisionOver(pod),
    } });
    bea = await bootRealAgentNode('bea-head', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { setId: (id) => { CIRCLE = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    await writeLine(phone, phoneLog, 'one', 'een');
    await writeLine(phone, phoneLog, 'two', 'twee');
    expect(await until(async () => (lineOf(bea, 'two') ? true : null), { timeout: 20_000, step: 100 }), 'Bea never got the second line').toBe(true);
    second = lineOf(bea, 'two').hash;
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    const flushed = await until(async () => {
      await phone.agent.callSkill('household', 'flushHistoryMirror', {});
      return [...pod.keys()].some((k) => k.endsWith('basis/history/head.json')) ? true : null;
    }, { timeout: 20_000, step: 250 });
    expect(flushed, 'the history never reached the pod').toBe(true);
    await teardown(phone); phone = null;
    await teardown(bea);   // away: nobody but the pod answers the new phone. What she holds stays readable here.
  }, 240_000);

  it('the next line builds on the last one the members hold', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('new-head-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase, file })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-head', { agentOpts: {
      ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: newLog, restoreAnswerWaitMs: 2_000, provisionHistoryMirror: provisionOver(pod),
    } });
    await newPhone.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => newPhone._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await newPhone.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([newPhone], CIRCLE);
    await consumeEnrollOffer({
      agent: newPhone.agent, callSkill: (app, op, args) => newPhone.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => newPhone.agent.sendPeerMessage(to, payload, opts),
      storage, contentPulls: (circleId, address) => newPhone.chatCatchUp.requestFrom(address, circleId),
    });
    expect(await until(async () => (newPhone.agent.restoreHoldStatus().held === false ? true : null), { timeout: 60_000, step: 250 }), 'the pod never lifted the hold').toBe(true);

    expect.soft(newLog.query({}).filter((e) => ['one', 'two'].includes(e.id)).map((e) => [e.id, !!e.payload?.statement?.sig]).sort(), 'the lines came back, signed').toEqual([['one', true], ['two', true]]);
    await writeLine(newPhone, newLog, 'three', 'drie');
    const third = lineOf(newPhone, 'three');
    expect(third?.author, 'the same address writes on').toBe(lineOf(bea, 'two').author);
    const parents = [...lines(bea), third].filter((b) => b.author === third.author).map((b) => b.parentHash ?? null);
    expect.soft(parents.length - new Set(parents).size, 'two lines of one address off one parent: a fork').toBe(0);
    expect(third.parentHash).toBe(second);
  }, 240_000);
});
