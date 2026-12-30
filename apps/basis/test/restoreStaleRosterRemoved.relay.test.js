/**
 * A RESTORED MEMBER LIST IS AS OLD AS ITS COPY — and a person removed since must not hear from the restored phone.
 *
 * Frits, 2026-11-30, saying yes to the pod carrying member lists: "they can be outdated though at the day of
 * restoration". The copy (the recovery file, or the pod's registry copy: one snapshot function) is written at one
 * moment; what happened in the circle after it arrives as signed statements once ONE member answers. This walk
 * measures the gap BEFORE that: Anna's copy still names Cas, Cas was removed after the copy, Anna's phone is gone,
 * Bea (the only member left) is offline, and Anna restores and writes. Does Cas receive what she writes, readable?
 *
 * The restore's hold answers it: Anna's line is kept unsigned until a member answered, and Bea's answer carries Cas's
 * removal, so the line is signed and sent to Bea alone. (Red while the harness's chat lane did not ask the hold: it
 * signed and sent what the shells hold, which made this walk report a leak the product does not have.)
 *
 * Over a real relay, the shells' own consume; the copy is the recovery file (the same `circleSnapshotsOf` rows the
 * pod copy carries with its member-list switch on).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses,
  sendCircleChat, until, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { EventLog } from '../src/eventLog.js';

// every node gets its DEVICE LOG, as the shells hand it: without it no membership statement fans (a removal reaches nobody)
const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
};

let HUIS;
const AFTER = 'geschreven na het herstel';

const chatIn = (node, circleId) => node.chatRail.storedStatements(circleId)
  .map((s) => s?.body?.payload?.text)
  .filter(Boolean);

describe('a restore from an old copy does not write to a person removed since', () => {
  let relay; let anna; let bea; let cas; let annaAgain; let file; let receivedBefore;
  const newPhoneVaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  // what the new phone keeps on its disk, so it can be closed and opened again
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-roster-'));
  const newPhoneDisk = {
    ...newPhoneVaults, hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), ...log(),
    pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') }, householdPersistDb: { path: path.join(dir, 'household-state.json') },
  };
  const openNewPhone = async (label) => {
    const node = await bootRealAgentNode(label, { agentOpts: newPhoneDisk });
    await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
    return node;
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    anna = await bootRealAgentNode('anna', {
      agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), ...log() },
    });
    bea = await bootRealAgentNode('bea', { agentOpts: log() });
    cas = await bootRealAgentNode('cas', { agentOpts: log() });
    await connectNodesOverRelay([anna, bea, cas], { relayUrl: relay.url });

    // Anna founds Huis; Bea and Cas join.
    await pairCircle(anna, bea, { setId: (id) => { HUIS = id; }, name: 'Huis', handle: 'bea' });
    await joinExistingCircle(anna, cas, { groupId: HUIS, handle: 'cas' });
    await bindCircleAddresses([anna, bea, cas], HUIS);
    await Promise.all([anna, bea, cas].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: HUIS })));

    // THE COPY, written while Cas is still in.
    const exported = await anna.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    expect(exported.rosters?.[HUIS], 'the copy names Bea and Cas').toBe(2);
    file = exported.file;
    const phrase = (await anna.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;

    // AFTER the copy: Anna removes Cas.
    const removed = await anna.agent.callSkill('pinboard', 'removeMember', { groupId: HUIS, memberWebid: cas.pubKey });
    expect(removed?.error ?? null, JSON.stringify(removed)).toBe(null);
    const gone = await until(async () => {
      const r = await anna.agent.callSkill('pinboard', 'listGroupMembers', { groupId: HUIS });
      return (r?.members ?? []).some((m) => m.webid === cas.pubKey) ? null : true;
    }, { timeout: 15_000, step: 200 });
    expect(gone, 'Cas is still on Anna\'s own list after the removal').toBe(true);
    // THE REMOVED PERSON'S OWN VIEW, while Anna is still online (named, not asserted: Fable's question 2)
    const casDrops = await until(async () => {
      const r = await cas.agent.callSkill('pinboard', 'listGroupMembers', { groupId: HUIS });
      return (r?.members ?? []).some((m) => m.webid === cas.pubKey) ? null : true;
    }, { timeout: 15_000, step: 300 });
    const beaDrops = await until(async () => {
      const r = await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: HUIS });
      return (r?.members ?? []).some((m) => m.webid === cas.pubKey) ? null : true;
    }, { timeout: 15_000, step: 300 });
    console.info('[stale-roster] after the removal, with Anna online: Bea drops Cas:', beaDrops === true, '· Cas drops itself:', casDrops === true);

    // Anna's phone is gone; Bea, the one member who could heal the list, is offline.
    await teardown(anna);
    // Bea stays, off the relay: she comes back after the post, and her answer lifts the restored phone's hold
    await bea.agent.sa.relay.disconnect();
    expect(await until(() => (bea.agent.sa.relay.connected ? null : true), { timeout: 5000, step: 50 }), 'Bea is still connected').toBe(true);
    receivedBefore = cas.received.length;

    const pre = await bootRealAgentNode('anna2-pre', { agentOpts: newPhoneVaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true });
    await teardown(pre);
    annaAgain = await openNewPhone('anna2');
  }, 240_000);

  afterAll(async () => {
    await teardown(cas, annaAgain, bea);
    try { await relay?.close?.(); } catch { /* already down */ }
  });

  it('what Anna writes after the restore does not reach Cas, before or after the consume', async () => {
    const imported = await annaAgain.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([annaAgain], HUIS);
    const consumed = await consumeEnrollOffer({
      agent: annaAgain.agent,
      callSkill: (app, op, args) => annaAgain.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => annaAgain.agent.sendPeerMessage(to, payload, opts),
      storage,
      contentPulls: (circleId, address) => annaAgain.chatCatchUp.requestFrom(address, circleId),
    });
    // the restored list is as old as the copy: it still names Cas
    const listed = ((await annaAgain.agent.callSkill('pinboard', 'listGroupMembers', { groupId: HUIS }))?.members ?? []).map((m) => m.webid);
    expect(listed, 'the copy no longer names Cas: this walk measures nothing').toContain(cas.pubKey);
    expect(consumed.circles?.every((c) => c.ok), JSON.stringify(consumed.circles)).toBe(true);
    const signedByAnna = () => (annaAgain.chatRail.storedStatements(HUIS) ?? []).some((st) => st?.body?.payload?.text === AFTER);

    // 1 · held: nobody answered yet, so the post is kept unsigned and goes to nobody (the harness's lane asks the hold,
    //     as the agent's own lane does)
    expect(annaAgain.agent.restoreHoldStatus?.()?.held, 'the restored phone is not held').toBe(true);
    await sendCircleChat(annaAgain, { groupId: HUIS, msgId: 'after-1', text: AFTER });
    await new Promise((r) => setTimeout(r, 4_000));
    expect(signedByAnna(), 'the restored phone signed a line before its history answered').toBe(false);
    expect(chatIn(cas, HUIS), 'Cas, removed after the copy, holds what Anna wrote while held').not.toContain(AFTER);

    // …and the app is closed and opened again: the line is still there, still held, and still goes out below
    await teardown(annaAgain);
    annaAgain = await openNewPhone('anna2-again');
    await bindCircleAddresses([annaAgain], HUIS);
    await bindCircleAddressKeysFor({ agent: annaAgain.agent, circleId: HUIS });
    expect(annaAgain.agent.restoreHoldStatus?.()?.held, 'the restart lifted the hold').toBe(true);
    expect(signedByAnna(), 'the restart signed the held line').toBe(false);

    // 2 · Bea is back: her answer carries Cas's removal, and only then is the held line signed and sent
    await bea.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => bea._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([bea], HUIS);
    const lifted = await until(async () => {
      await annaAgain.agent.restoreAwaitAnswers?.([HUIS], ['membership', 'chat-message']).catch(() => null);
      return signedByAnna() ? true : null;
    }, { timeout: 60_000, step: 1000 });
    expect(lifted, `the held line was never signed after Bea answered: ${JSON.stringify(annaAgain.agent.restoreHoldStatus?.())}`).toBe(true);
    const annaList = ((await annaAgain.agent.callSkill('pinboard', 'listGroupMembers', { groupId: HUIS }))?.members ?? []).map((m) => m.webid);
    expect(annaList, 'the restored phone still lists Cas after Bea answered').not.toContain(cas.pubKey);
    expect(await until(async () => (chatIn(bea, HUIS).includes(AFTER) ? true : null), { timeout: 20_000, step: 250 }), 'the held line never reached Bea').toBe(true);
    await new Promise((r) => setTimeout(r, 3_000));
    const fromAnnaNow = cas.received.slice(receivedBefore);
    expect(chatIn(cas, HUIS), 'Cas holds what Anna wrote after the restore').not.toContain(AFTER);
    expect(JSON.stringify(fromAnnaNow), 'Cas received the post-restore text in the clear').not.toContain(AFTER);
  }, 120_000);
});
