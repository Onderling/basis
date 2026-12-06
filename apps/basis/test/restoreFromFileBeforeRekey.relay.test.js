/**
 * A RESTORE FROM A RECOVERY FILE MADE BEFORE A RE-KEY (phone walk 2026-12-06).
 *
 * A re-key moves the person's per-circle addresses to the next epoch; every member then holds the new address and
 * keeps the old one as retired. A recovery file written before that re-key still names the old epoch. On the walk the
 * restored phone came back at the old epoch: it spoke from retired addresses (the member refused every statement:
 * "the key is not on its roster") and listened at them (the member's lines went to the new address), so the history
 * ask never answered and the retire waited for it forever.
 *
 *   1  the phone and Bea share a circle; the phone exports its recovery file
 *   2  the phone retires its other devices: a re-key, the phone moves to the next epoch, Bea admits the new address
 *   3  the phone is lost; a new phone is restored with the phrase and the OLDER file, Bea online
 *   4  the new phone's retire finds the epoch Bea holds, goes through and re-keys above it; a line goes both ways
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, createCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

const CIRCLE = 'thuis-file-before-rekey';
const ALONE = 'alleen-file-before-rekey';   // the person alone: lifted by one tap, then moved with the persona
const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });

/** The addresses Bea's roster holds for the person: the primary one and the retired ones. */
async function personRowAtBea(bea, personAddresses) {
  const members = (await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [];
  return members.find((m) => [m.circleAddress, ...(m.circleAddresses ?? []), ...(m.retiredAddresses ?? []).map((r) => r?.address)]
    .some((a) => personAddresses.has(a))) ?? null;
}

describe('a restore from a recovery file made before a re-key', () => {
  let relay; let phone; let bea; let newPhone; let phrase; let file; let before; let after;
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const beaRef = {}; const newRef = {};
  const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-rk', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    bea = await bootRealAgentNode('bea-rk', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    beaRef.node = bea;
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { groupId: CIRCLE, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    await createCircle(phone, { groupId: ALONE, name: 'Alleen' });
    await bindCircleAddresses([phone], ALONE);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    // 1 · the file, at the first epoch
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    before = phone.agent.circleAddressFor(CIRCLE);
    // 2 · a re-key after the file: the phone moves on, Bea admits the new address and retires the old one
    const r = await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE] });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    after = phone.agent.circleAddressFor(CIRCLE);
    expect(after, 'the retire did not move the phone to the next epoch').not.toBe(before);
    const moved = await until(async () => {
      const row = await personRowAtBea(bea, new Set([before, after]));
      return row && (row.circleAddress === after || (row.circleAddresses ?? []).includes(after))
        && (row.retiredAddresses ?? []).some((x) => x?.address === before) ? true : null;
    }, { timeout: 30_000, step: 250 });
    expect(moved, 'Bea never moved the person to the new address').toBe(true);
    // 3 · the phone is lost
    await teardown(phone);
    phone = null;
  }, 300_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('the restored phone finishes the retire, re-keys above the members\' epoch, and a line goes both ways', async () => {
    const pre = await bootRealAgentNode('new-rk-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-rk', { agentOpts: { ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log(), restoreAnswerWaitMs: 3000 }, verifyChatBinding: productionBinding(newRef) });
    newRef.node = newPhone;
    await newPhone.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => newPhone._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await newPhone.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([newPhone], [CIRCLE, ALONE]);
    await consumeEnrollOffer({
      agent: newPhone.agent,
      callSkill: (app, op, args) => newPhone.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => newPhone.agent.sendPeerMessage(to, payload, opts),
      storage,
      contentPulls: (circleId, address) => newPhone.chatCatchUp.requestFrom(address, circleId),
    });
    // the circle the person was alone in is lifted by the one tap, before the retire moves the persona
    expect((await newPhone.agent.callSkill('household', 'confirmAloneInCircles', { circleId: ALONE }))?.ok, 'the alone circle was not lifted').toBe(true);
    // the retire finds the epoch Bea holds (the phrase is in hand there), finishes, and re-keys above it
    let r = null;
    const done = await until(async () => {
      r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE] });
      return r?.ok ? true : null;
    }, { timeout: 90_000, step: 1000 });
    expect(done, `the retire never went through: ${JSON.stringify(r)}`).toBe(true);
    const now = newPhone.agent.circleAddressFor(CIRCLE);
    expect([before, after], 'the retire did not re-key above the epoch Bea held').not.toContain(now);
    const admitted = await until(async () => {
      const row = await personRowAtBea(bea, new Set([before, after, now]));
      return row && (row.circleAddress === now || (row.circleAddresses ?? []).includes(now)) ? true : null;
    }, { timeout: 30_000, step: 250 });
    expect(admitted, 'Bea never admitted the restored phone\'s new address').toBe(true);
    // the alone circle moved with the persona: a line there is signed by the address it presents, which its row holds
    await sendCircleChat(newPhone, { groupId: ALONE, msgId: 'alone-1', text: 'nog steeds van mij' });
    const aloneNow = newPhone.agent.circleAddressFor(ALONE);
    const aloneLine = await until(async () => (newPhone.chatRail.storedStatements(ALONE) ?? []).find((st) => st?.body?.payload?.text === 'nog steeds van mij') ?? null, { timeout: 15_000, step: 250 });
    expect(aloneLine, 'the line in the alone circle was not stored').toBeTruthy();
    expect(aloneLine.body.author, 'the alone circle signed from another address than it presents').toBe(aloneNow);
    // a line both ways
    const textsIn = (node) => (node.chatRail.storedStatements(CIRCLE) ?? []).map((st) => st?.body?.payload?.text).filter(Boolean);
    await sendCircleChat(newPhone, { groupId: CIRCLE, msgId: 'restored-1', text: 'weer terug' });
    expect(await until(async () => (textsIn(bea).includes('weer terug') ? true : null), { timeout: 30_000, step: 250 }), 'the restored phone\'s line never reached Bea').toBe(true);
    await sendCircleChat(bea, { groupId: CIRCLE, msgId: 'bea-1', text: 'welkom terug' });
    expect(await until(async () => (textsIn(newPhone).includes('welkom terug') ? true : null), { timeout: 30_000, step: 250 }), 'Bea\'s line never reached the restored phone').toBe(true);
  }, 240_000);
});
