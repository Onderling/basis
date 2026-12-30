/**
 * A MEMBER WHO JOINED AFTER THE FOUNDER'S RECOVERY FILE stays in line through the founder's restore, read across a relay.
 *
 * Noor founds a circle alone and saves her recovery file; Bea joins after it. Noor's phone is lost while Bea is away.
 * The new phone, restored from the phrase and that file, knows nobody else in the circle (the file lists Noor alone),
 * so the screen offers the circle as one she was alone in, and she takes it. A circle restored from a file is never
 * taken as complete: when Bea comes back and asks the new phone for what she missed, the phone asks her back for the
 * membership lane and folds what chains from its creation. Measured before the fix: no line crossed either way, before
 * the retire or after it, and after the retire Bea never learned Noor's new address.
 *
 * The circle is kept as restored from a file until a member's own statement has landed there. So it also holds when the app was
 * closed between the restore and Bea's return, and when a stranger answered the ask-back first, with nothing.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';
import { sendBypassingTheGate } from '../../e2e-journeys/journeys/_app.mjs';
import { HISTORY_LOADING } from '../src/v2/restoreHold.js';

const NO_FALLBACK = { allowAddressFallback: false };
const log = () => new EventLog({ initial: [], muted: [] });

async function restoreFrom({ phrase, file, relay, label }) {
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory() };
  const pre = await bootRealAgentNode(`${label}-pre`, { agentOpts: vaults });
  expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
  await teardown(pre);
  const agentOpts = { ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log() };
  const node = await bootRealAgentNode(label, { agentOpts });
  await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
  const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file });
  expect(imported.ok, imported.error).toBe(true);
  node.bootedWith = agentOpts;   // what this device keeps over a restart
  return node;
}

const members = async (node, S) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: S }))?.members ?? [];
const textsIn = (node, S) => (node.chatRail.storedStatements(S) ?? []).map((st) => st?.body?.payload?.text).filter(Boolean);

describe('a member who joined after the founder\'s recovery file', () => {
  let relay; let phone; let bea; let fresh; let zed;
  afterEach(async () => { await teardown(...[phone, bea, fresh, zed].filter(Boolean)); await relay?.close?.(); phone = null; bea = null; fresh = null; zed = null; });

  it('stays in line both ways after the founder restores from that file alone, before the retire and after it', () => walk(), 300_000);
  it('…also when the app was closed between the restore and her return', () => walk({ restart: true }), 300_000);
  it('…also when a stranger answered the ask-back first, with nothing', () => walk({ strangerFirst: true }), 300_000);

  async function walk({ restart = false, strangerFirst = false } = {}) {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('noor-lost', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
    } });
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    let S = null;
    await createCircle(phone, { setId: (id) => { S = id; }, name: 'Samen' });
    await bindCircleAddresses([phone], S);
    const noor = (await phone.agent.callSkill('pinboard', 'whoAmI', {}))?.webid;
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);

    // Bea joins AFTER the file: the restored phone will know nothing of her
    bea = await bootRealAgentNode('bea', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    await connectNodesOverRelay([bea], { relayUrl: relay.url });
    await joinExistingCircle(phone, bea, { groupId: S, handle: 'bea' });
    await bindCircleAddresses([phone, bea], S);
    const lostAddress = phone.agent.circleAddressFor(S);
    const noorOnBea = async () => (await members(bea, S)).find((m) => m.webid === noor) ?? null;
    expect(await until(async () => ((await noorOnBea())?.circleAddress === lostAddress ? true : null), { timeout: 30_000, step: 250 }),
      'Bea never held Noor at the phone\'s address').toBe(true);
    await sendCircleChat(phone, { groupId: S, msgId: 'm-before', text: 'voor het verlies' });
    expect(await until(async () => (textsIn(bea, S).includes('voor het verlies') ? true : null), { timeout: 30_000, step: 250 })).toBe(true);

    // the phone is lost; Bea is away while Noor restores and answers that she was alone
    await bea.agent.sa.relay.disconnect();
    await teardown(phone); phone = null;
    fresh = await restoreFrom({ phrase, file: exported.file, relay, label: 'noor-new' });
    await bindCircleAddresses([fresh], S);   // as a shell registers its circle addresses at connect
    const held = await fresh.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase });
    expect(held.outcome, JSON.stringify(held)).toBe(HISTORY_LOADING);
    const tap = await fresh.agent.callSkill('household', 'confirmAloneInCircles', { circleId: S });
    expect(tap, JSON.stringify(tap)).toMatchObject({ ok: true, lifted: [S] });

    if (restart) {
      const { bootedWith } = fresh;
      await teardown(fresh);
      fresh = await bootRealAgentNode('noor-new', { agentOpts: bootedWith });
      fresh.bootedWith = bootedWith;
      await fresh.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => fresh._routerRef.fn?.(env), awaitRelayReady: true });
      await bindCircleAddresses([fresh], S);
    }
    if (strangerFirst) {
      // Zed was never in this circle: he asks Noor's phone for its members, is asked back, and answers that he holds nothing
      zed = await bootRealAgentNode('zed', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
      await connectNodesOverRelay([zed], { relayUrl: relay.url });
      const noorAddress = fresh.agent.circleAddressFor(S);
      let answered = 0;
      const live = zed._routerRef.fn;
      zed._routerRef.fn = (env) => {
        if (env?.payload?.subtype !== MEMBERSHIP_CATCHUP_SUBTYPES.request) return live?.(env);
        answered += 1;
        return sendBypassingTheGate(zed, noorAddress, { subtype: MEMBERSHIP_CATCHUP_SUBTYPES.batch, circleId: S, statements: [], asker: env.payload.asker }, { reason: 'a stranger answers for a circle that is not theirs' });
      };
      await sendBypassingTheGate(zed, noorAddress, { subtype: MEMBERSHIP_CATCHUP_SUBTYPES.request, circleId: S }, { reason: 'a stranger asks for a circle that is not theirs' });
      expect(await until(() => (answered > 0 ? true : null), { timeout: 20_000, step: 200 }), 'Zed was never asked back: this proves nothing').toBe(true);
      await new Promise((res) => { setTimeout(res, 2_000); });
      expect((await members(fresh, S)).length, 'Zed is nobody here').toBe(1);
    }

    // Bea is back. Does she get the second creation, and what does her device show for Noor?
    await bea.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => bea._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([bea], S);
    // what a shell's start queue does at connect: each lane asks the members it knows (here Noor, at the address Bea holds)
    const kick = async () => { for (const lane of ['chatCatchUp', 'membershipCatchUp']) { try { await bea[lane]?.requestFrom?.(lostAddress, S); } catch { /* best effort */ } } };
    await kick();

    // a line each way before the retire
    await sendCircleChat(fresh, { groupId: S, msgId: 'm-mid-noor', text: 'na het herstel' });
    await sendCircleChat(bea, { groupId: S, msgId: 'm-mid-bea', text: 'hoor je mij' });
    const midToBea = await until(async () => { await kick(); return textsIn(bea, S).includes('na het herstel') ? true : null; }, { timeout: 30_000, step: 1000 });
    const midToNoor = await until(async () => (textsIn(fresh, S).includes('hoor je mij') ? true : null), { timeout: 30_000, step: 250 });
    expect({ 'Noor to Bea': midToBea === true, 'Bea to Noor': midToNoor === true }, 'before the retire').toEqual({ 'Noor to Bea': true, 'Bea to Noor': true });

    // the retire
    const done = await fresh.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase });
    expect(done.ok, JSON.stringify(done)).toBe(true);
    const finalAddress = fresh.agent.circleAddressFor(S);
    await bindCircleAddresses([fresh], S);
    const healed = await until(async () => ((await noorOnBea())?.circleAddress === finalAddress ? true : null), { timeout: 30_000, step: 500 });
    expect(healed, 'Bea never learned the address Noor retired to').toBe(true);

    await sendCircleChat(fresh, { groupId: S, msgId: 'm-after-noor', text: 'weer terug' });
    await sendCircleChat(bea, { groupId: S, msgId: 'm-after-bea', text: 'welkom terug' });
    const afterToBea = await until(async () => (textsIn(bea, S).includes('weer terug') ? true : null), { timeout: 30_000, step: 250 });
    const afterToNoor = await until(async () => (textsIn(fresh, S).includes('welkom terug') ? true : null), { timeout: 30_000, step: 250 });
    expect({ 'Noor to Bea': afterToBea === true, 'Bea to Noor': afterToNoor === true }, 'after the retire').toEqual({ 'Noor to Bea': true, 'Bea to Noor': true });
  }
});
