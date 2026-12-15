/**
 * A RESTORED DEVICE'S EPOCH SEEK THAT WAS CUT OFF.
 *
 * While its history is held, a restored device asks its members from later epochs of its circle root, in a ceremony
 * (restoreEpochSeek.js). Nobody may be there to answer, and the app may be closed in the middle. The device must not
 * come back at an epoch it was only trying: no member knows that address, and nothing it says or hears gets through.
 *
 *   1  the phone and Bea share a circle; the phone re-keys once, then exports its recovery file (the file is current)
 *   2  a new phone is restored from it; Bea hears nothing (away), so the retire seeks later epochs
 *   3a the app is closed while it seeks: at its next start it stands where it stood before the seek
 *   3b a phone that was left at a tried epoch: its next retire finds Bea at the LOWER epoch, and a line goes both ways
 *   3c nobody answered the first press; the pod then lifts the hold and Bea is back: the second press searches again, and
 *      does not retire from the address Bea retired
 *   3d nobody answers, and the pod's history names the later epoch: the retire goes from there, with Bea still away, and
 *      she admits the phone when she is back; also where the phone's own row shows the address it came back at live
 *   3e even that address is retired by this phone's own lane: the retire signs nothing and says so
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveCircleRoot } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { MEMBERSHIP_LANE } from '../src/v2/membershipManifest.js';
import { KEY_LANE } from '../src/v2/keyManifest.js';

const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

/** The phone and Bea, one re-key behind them; the phone is lost and a new one restored from its current file.
 *  `answerWaitMs`: shortened only where nobody answers. Where Bea does, the app's own window holds: on a
 *  busy machine her answer takes longer than a shortened one. */
async function restoredPhone({ answerWaitMs = undefined, fileBeforeRekey = false } = {}) {
  const relay = await startJourneyRelay();
  const beaRef = {}; const newRef = {};
  const phone = await bootRealAgentNode('phone-sc', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
  const bea = await bootRealAgentNode('bea-sc', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
  beaRef.node = bea;
  await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
  const { groupId: circle } = await pairCircle(phone, bea, { name: 'Thuis', handle: 'bea' });
  await bindCircleAddresses([phone, bea], circle);
  const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  const before = phone.agent.circleAddressFor(circle);
  const older = fileBeforeRekey ? await phone.agent.callSkill('household', 'exportRecoveryFile', {}) : null;
  expect((await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [circle] }))?.ok).toBe(true);
  const held = phone.agent.circleAddressFor(circle);   // the address Bea holds for the person
  expect(held, 'the re-key did not move the phone').not.toBe(before);
  const liveAtBea = async () => ((await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? [])
    .filter((m) => m.webid === phone.pubKey).flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]).filter(Boolean);
  expect(await until(async () => { const live = await liveAtBea(); return live.includes(held) && !live.includes(before) ? true : null; }, { timeout: 30_000, step: 250 }), 'Bea never moved the person to the new address').toBe(true);
  const exported = older ?? await phone.agent.callSkill('household', 'exportRecoveryFile', {});
  expect(exported.ok, JSON.stringify(exported)).toBe(true);
  await teardown(phone);

  const opts = {
    agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(), restoreAnswerWaitMs: answerWaitMs },
    verifyChatBinding: productionBinding(newRef),
  };
  const pre = await bootRealAgentNode('new-sc-pre', { agentOpts: { ownerRootVault: opts.agentOpts.ownerRootVault, chatVault: opts.agentOpts.chatVault } });
  expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
  await teardown(pre);
  // Bea is away: what is sent to her waits, and reaches her when she is back
  const hears = bea._routerRef.fn;
  const waiting = [];
  bea._routerRef.fn = (env) => { waiting.push(env); };
  const start = async (label) => {
    const node = await bootRealAgentNode(label, opts);
    newRef.node = node;
    await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
    return node;
  };
  const node = await start('new-sc');
  const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
  expect(imported.ok, imported.error).toBe(true);
  const storage = memStorage();
  expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
  await bindCircleAddresses([node], [circle]);
  await consumeEnrollOffer({
    agent: node.agent, callSkill: (app, op, args) => node.agent.callSkill(app, op, args),
    sendPeerMessage: (to, payload, o) => node.agent.sendPeerMessage(to, payload, o), storage,
    contentPulls: (circleId, address) => node.chatCatchUp.requestFrom(address, circleId),
  });
  const started = node.agent.circleAddressFor(circle);
  expect(node.agent.restoreHeld(), 'the restored phone is not held').toBe(true);
  return { circle, relay, bea, node, start, phrase, started, held, beaBack: () => { bea._routerRef.fn = hears; for (const env of waiting.splice(0)) hears(env); } };
}

describe('a restored device whose seek was cut off', () => {
  let at = null; let again = null;
  afterEach(async () => { await teardown(...[again, at?.node, at?.bea].filter(Boolean)); try { await at?.relay?.close?.(); } catch { /* */ } at = null; again = null; });

  it('the app is closed while the seek tries a later epoch: the next start stands where the seek began', async () => {
    at = await restoredPhone({ answerWaitMs: 3000 });
    const { circle } = at;
    // CUT OFF: the second epoch tried is told of, and the listener never answers (the app is closed there)
    let cut; const reached = new Promise((res) => { cut = res; });
    let told = 0;
    at.node.agent.onCircleRootMoved(() => { told += 1; if (told < 2) return null; cut(true); return new Promise(() => {}); });
    at.node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] }).catch(() => {});
    expect(await Promise.race([reached, new Promise((res) => { setTimeout(() => res(false), 60_000); })]), 'the retire never sought a later epoch').toBe(true);
    expect(at.node.agent.circleAddressFor(circle), 'the seek had not moved the phone').not.toBe(at.started);
    await teardown(at.node);
    at.node = null;
    again = await at.start('new-sc-again');
    expect(again.agent.circleAddressFor(circle), 'the phone came back at an epoch it was only trying').toBe(at.started);
  }, 240_000);

  it('a phone left at an epoch it only tried: the next retire finds the member at the lower epoch, and a line goes both ways', async () => {
    at = await restoredPhone();
    const { circle } = at;
    const { node, bea } = at;
    // as a seek cut off by an earlier build left a phone: above the epoch Bea holds, and written down
    const me = node.agent.persona('default');
    const left = me.circleRoot.epoch + 3;
    await me.switchCircleRoot({ epoch: left, seed: deriveCircleRoot(Bootstrap.fromMnemonic(at.phrase).deriveAgentSeed('default'), left) });
    await bindCircleAddresses([node], [circle]);
    at.beaBack();
    let r = null;
    const done = await until(async () => {
      r = await node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] });
      return r?.ok ? true : null;
    }, { timeout: 120_000, step: 1000 });
    expect(done, `the retire never found Bea: ${JSON.stringify(r)}`).toBe(true);
    const now = node.agent.circleAddressFor(circle);
    const live = async () => ((await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? []).flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]);
    expect(await until(async () => ((await live()).includes(now) ? true : null), { timeout: 30_000, step: 250 }), 'Bea never admitted the address the phone presents now').toBe(true);
    const textsIn = (n) => (n.chatRail.storedStatements(circle) ?? []).map((st) => st?.body?.payload?.text).filter(Boolean);
    await sendCircleChat(node, { groupId: circle, msgId: 'back-1', text: 'weer terug' });
    expect(await until(async () => (textsIn(bea).includes('weer terug') ? true : null), { timeout: 30_000, step: 250 }), 'the phone\'s line never reached Bea').toBe(true);
    await sendCircleChat(bea, { groupId: circle, msgId: 'bea-1', text: 'welkom terug' });
    expect(await until(async () => (textsIn(node).includes('welkom terug') ? true : null), { timeout: 30_000, step: 250 }), 'Bea\'s line never reached the phone').toBe(true);
  }, 300_000);

  it('a first press nobody answered, then the hold is lifted: the second press searches, and Bea admits the phone', async () => {
    at = await restoredPhone({ answerWaitMs: 8000 });   // a whole search finds nobody first; long enough for Bea's answer after
    const { circle, node, bea } = at;
    const press = () => node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] });
    expect(await press(), 'somebody answered while Bea was away').toMatchObject({ ok: false, outcome: 'history-loading' });
    expect(node.agent.circleAddressFor(circle), 'the search did not go back to where it began').toBe(at.started);
    // the pod's history read answers the lanes the ceremony waits on: no member said anything
    for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) node.agent.restoreCatchUpAnswered(circle, lane);
    at.beaBack();
    const r = await press();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const now = node.agent.circleAddressFor(circle);
    expect([at.started, at.held], 'the retire moved to an address the lost phone holds').not.toContain(now);
    const live = async () => ((await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? []).flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]);
    expect(await until(async () => ((await live()).includes(now) ? true : null), { timeout: 30_000, step: 250 }), 'the phone retired from an address Bea had retired: she never admitted its next one').toBe(true);
  }, 300_000);

  /** The pod's history read: Bea's copy of the membership lane lands here, oldest first, and the lanes are answered. */
  const podAnswers = async ({ rows = true } = {}) => {
    const { circle, node, bea } = at;
    if (rows) for (const st of [...bea.agent.membershipRail.storedStatements(circle)].reverse()) await node.agent.membershipRail.ingest(circle, st);
    for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) node.agent.restoreCatchUpAnswered(circle, lane);
  };
  const press = () => at.node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [at.circle] });
  const ownRow = async () => {
    const m = ((await at.node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: at.circle }))?.members ?? []).find((x) => x.webid !== at.bea.pubKey);
    const of = (list) => (list ?? []).map((a) => a?.address ?? a);
    return { live: [m?.circleAddress, ...of(m?.circleAddresses)], gone: of(m?.retiredAddresses) };
  };
  const beaAdmits = async (address) => until(async () => (((await at.bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: at.circle }))?.members ?? [])
    .flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]).includes(address) ? true : null), { timeout: 30_000, step: 250 });

  it('nobody answers, then the pod names the later epoch: the retire goes from there, and Bea admits the phone when she is back', async () => {
    at = await restoredPhone({ answerWaitMs: 1000, fileBeforeRekey: true });
    expect([...(await ownRow()).live, ...(await ownRow()).gone], 'the older file knew the later epoch').not.toContain(at.held);
    expect(await press()).toMatchObject({ ok: false, outcome: 'history-loading' });
    await podAnswers();
    const r = await press();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    at.beaBack();
    const now = at.node.agent.circleAddressFor(at.circle);
    expect([at.started, at.held], 'the retire moved to an address the lost phone holds').not.toContain(now);
    expect(await beaAdmits(now), 'the phone retired from an address Bea had retired').toBe(true);
  }, 300_000);

  it('the same where the phone\'s own row still shows the address it came back at live', async () => {
    at = await restoredPhone({ answerWaitMs: 1000 });
    expect((await ownRow()).live, 'the setup has no stale address live').toEqual(expect.arrayContaining([at.started, at.held]));
    expect(await press()).toMatchObject({ ok: false, outcome: 'history-loading' });
    await podAnswers({ rows: false });
    const r = await press();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    at.beaBack();
    const now = at.node.agent.circleAddressFor(at.circle);
    expect([at.started, at.held], 'the retire moved to an address the lost phone holds').not.toContain(now);
    expect(await beaAdmits(now), 'the phone retired from an address Bea had retired').toBe(true);
  }, 300_000);

  it('retired there too, by this phone\'s own lane: the retire signs nothing, and says which circle', async () => {
    at = await restoredPhone({ answerWaitMs: 1000 });
    expect(await press()).toMatchObject({ ok: false, outcome: 'history-loading' });
    await podAnswers({ rows: false });
    const { circle, node } = at;
    node.agent.membershipRail.ownAddressRetired = async (c) => c === circle;   // no road to it is known: the lane's word stands in
    // the join kept back while held is signed when the hold lifts, whatever the retire does
    const said = () => node.agent.membershipRail.storedStatements(circle).filter((x) => x.body.kind !== 'join').map((x) => x.body.hash).sort();
    const before = said();
    const r = await press();
    expect(r).toMatchObject({ ok: false, outcome: 'history-loading', held: 1, heldCircles: [{ id: circle, name: 'Thuis' }] });
    expect(r.tombstoned.length, JSON.stringify(r)).toBeGreaterThan(0);
    expect(said(), 'the refused retire signed something').toEqual(before);
  }, 300_000);
});
