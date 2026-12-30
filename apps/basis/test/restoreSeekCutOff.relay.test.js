/**
 * A RESTORED DEVICE'S EPOCH SEEK THAT WAS CUT OFF.
 *
 * While its history is held, a restored device asks its members from later epochs of its circle root, in a ceremony
 * (restoreEpochSeek.js). Nobody may be there to answer, and the app may be closed in the middle. The device must not
 * come back at an epoch it was only trying: no member knows that address, and nothing it says or hears gets through.
 *
 *   1  the phone and Bea share a circle; the phone re-keys once, then exports its recovery file (the file is current)
 *   2  a new phone is restored from it; Bea hears nothing (away), so the retire seeks later epochs
 *   3a the app is closed while it seeks: it never moved, and at its next start it stands where it stood
 *   3a' nobody is there, not even her connection: the likeliest epochs in one window, the others in a second, no move, and no address it asked from is left open
 *   3b a phone that was left at a tried epoch: its next retire finds Bea at the LOWER epoch, and a line goes both ways
 *   3c nobody answered the first press; the pod then lifts the hold and Bea is back: the second press searches again, and
 *      does not retire from the address Bea retired
 *   3d nobody answers, and the pod's history names the later epoch: the retire goes from there, with Bea still away, and
 *      she admits the phone when she is back; also where the phone's own row shows the address it came back at live
 *   3e even that address is retired by this phone's own lane: the retire signs nothing and says so
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveCircleRoot } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { RelayTransport } from '@onderling/transports';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { MEMBERSHIP_LANE } from '../src/v2/membershipManifest.js';
import { KEY_LANE } from '../src/v2/keyManifest.js';
import { KEY_CATCHUP_SUBTYPES } from '../src/v2/keyRail.js';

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
  afterEach(async () => { await teardown(...[again, at?.node, at?.bea].filter(Boolean)); try { await at?.relay?.close?.(); } catch { /* */ } at = null; again = null; vi.restoreAllMocks(); });

  it('the app is closed while the seek tries a later epoch: the next start stands where the seek began', async () => {
    at = await restoredPhone({ answerWaitMs: 3000 });
    const { circle } = at;
    // CUT OFF: the search listens at the other epochs' addresses, and the app is closed there
    let cut; const reached = new Promise((res) => { cut = res; });
    at.node.agent.onCircleRootMoved(() => { cut(true); return new Promise(() => {}); });
    at.node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] }).catch(() => {});
    expect(await Promise.race([reached, new Promise((res) => { setTimeout(() => res(false), 60_000); })]), 'the retire never sought a later epoch').toBe(true);
    expect(at.node.agent.formerCircleAddressesFor(circle).length, 'the search listens nowhere else').toBeGreaterThan(1);
    expect(at.node.agent.circleAddressFor(circle), 'the phone moved while it only asked').toBe(at.started);
    await teardown(at.node);
    at.node = null;
    again = await at.start('new-sc-again');
    expect(again.agent.circleAddressFor(circle), 'the phone came back at an epoch it was only trying').toBe(at.started);
  }, 240_000);

  it('nobody is there: every epoch is asked in two windows, the phone never moves, and no address stays open', async () => {
    at = await restoredPhone({ answerWaitMs: 4000, fileBeforeRekey: true });
    const { circle, node, bea } = at;
    const hers = new Set([bea.pubKey, bea.agent.circleAddressFor(circle)]);   // her connection too: a phone that is off greets nobody
    const receive = RelayTransport.prototype._receive;
    vi.spyOn(RelayTransport.prototype, '_receive').mockImplementation(function take(env) { return hers.has(env?._to) ? undefined : receive.call(this, env); });
    const selves = () => [...node.agent.sa.selfIdentityAddresses].sort();
    const before = selves();
    const stood = new Set(); const open = new Set();
    node.agent.onCircleRootMoved(() => { stood.add(node.agent.circleAddressFor(circle)); for (const x of node.agent.formerCircleAddressesFor(circle)) open.add(x.address); });
    const t0 = Date.now();
    expect(await node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] })).toMatchObject({ ok: false, outcome: 'history-loading' });
    const took = Date.now() - t0;
    console.info(`[seek-time] nobody there, a window of 4000 ms: the press took ${took} ms`);
    expect(took, 'a wait per epoch again (seven windows)').toBeLessThan(6 * 4000);
    expect(open.size, 'not every epoch was listened at').toBeGreaterThanOrEqual(6);
    expect([...stood], 'the phone moved').toEqual([at.started]);
    expect(node.agent.formerCircleAddressesFor(circle)).toEqual([]);
    expect(selves(), 'an address it asked from stayed open').toEqual(before);
  }, 240_000);

  it('a member who is there is found in the first search', async () => {
    at = await restoredPhone({ fileBeforeRekey: true });
    const { circle, node } = at;
    at.beaBack();
    const stood = [];
    node.agent.onCircleRootMoved(() => { const a = node.agent.circleAddressFor(circle); if (stood.at(-1) !== a) stood.push(a); });
    const r = await node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] });
    expect(stood.slice(0, 2), `the first search did not find Bea: ${JSON.stringify(r)}`).toEqual([at.started, at.held]);
  }, 240_000);

  it('one question lost after the move is asked again in the same press', async () => {
    at = await restoredPhone({ fileBeforeRekey: true });
    const { circle, node, bea } = at;
    at.beaBack();
    // the search asks the membership lane alone: a key-lane question from the address Bea holds is sent after the move
    const hears = bea._routerRef.fn; const lost = [];
    bea._routerRef.fn = (env) => { if (!lost.length && env?.from === at.held && env?.payload?.subtype === KEY_CATCHUP_SUBTYPES.request) { lost.push(env.from); return undefined; } return hears(env); };
    const r = await node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] });
    expect(lost, 'no question was lost after the move').toHaveLength(1);
    expect(r?.ok, JSON.stringify(r)).toBe(true);
  }, 240_000);

  it('a member who answers after the window is found by the next search, not counted for this one', async () => {
    at = await restoredPhone({ answerWaitMs: 8000, fileBeforeRekey: true });
    const { circle, node } = at;
    const press = () => node.agent.callSkill('household', 'replaceDevice', { mnemonic: at.phrase, circleIds: [circle] });
    expect(await press()).toMatchObject({ ok: false, outcome: 'history-loading' });
    at.beaBack();   // what was asked while she was away reaches her now, and she answers it at addresses closed again
    await new Promise((res) => { setTimeout(res, 3000); });
    expect(node.agent.circleAddressFor(circle), 'a late answer moved the phone').toBe(at.started);
    const stood = [];
    node.agent.onCircleRootMoved(() => { stood.push(node.agent.circleAddressFor(circle)); });
    const r = await press();
    expect(stood, `the second search did not find Bea: ${JSON.stringify(r)}`).toContain(at.held);
  }, 300_000);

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
    const first = await press();
    expect(first, 'somebody answered while Bea was away').toMatchObject({ ok: false, outcome: 'history-loading' });
    // the held screen says whom it waits for, in that circle (Samsung walk 2026-12-17: it named nobody)
    expect(first.heldCircles?.[0]?.silent, JSON.stringify(first.heldCircles)).toHaveLength(1);
    expect(node.agent.circleAddressFor(circle), 'the search did not go back to where it began').toBe(at.started);
    // the pod's history read answers the lanes the ceremony waits on: no member said anything
    for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) node.agent.restoreCatchUpAnswered(circle, lane, null, null, node.agent.restoreAskId);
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
    for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) node.agent.restoreCatchUpAnswered(circle, lane, null, null, node.agent.restoreAskId);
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
