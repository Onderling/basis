/**
 * A POD HOST WITHHOLDS THE NEWEST HISTORY FROM A RESTORING DEVICE (L1299 scenario 4b, Fable's ruling 2026-12-01).
 *
 * The pod host serves the history mirror as it stood earlier: every batch and the head genuine and sealed to the
 * person's phrase, only the batches after a certain point left out. The restored device's read answers `read`, which
 * lifts the restore's hold everywhere (restoreHold.js `LIFTING`), so the next act chains from the OLDER head while an
 * honest member already holds a newer statement by the same address: two statements off one parent. The retire ceremony
 * names where the old address stopped (`upTo`, the newest head the restored device knew), so once the retirement is
 * whole on a member's device the old address binds its own chain up to that cut and not the withheld statement after
 * it: nobody is disputed, and the fork is left in the raw log only.
 *
 *   1  the phone mirrors its history to the pod; the host keeps a copy of the pod as it stands then
 *   2  the phone says one more thing on the circle's membership lane (a `member-props`); Bea holds it
 *   3  the phone is lost; Bea is away; a new phone restores with the phrase and is served the OLD copy
 *   4  the read answers, the hold lifts, the retire signs; Bea comes back and receives it
 *
 * The setup asserts that end state on Bea (the revoke's parent is the withheld statement's parent; the old address binds
 * up to the cut and no further; nobody disputed), and the two `test.fails` pins read the raw log, which
 * still holds the fork, so they fail for that reason only. Not a fix: what a pod host may do to a person who restores is Frits's to weigh, with how a restore that reads as a stolen key is answered.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { inAuthorChainUpTo } from '../src/v2/authorChainCut.js';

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

const membership = (node) => node.agent.membershipRail.storedStatements(CIRCLE) ?? [];
const ofKind = (node, kind) => membership(node).filter((s) => s?.body?.kind === kind);
/** The parents an author has two or more statements off, on the membership lane as `node` holds it. */
function forkedParents(node, author) {
  const byParent = new Map();
  for (const s of membership(node)) {
    const b = s?.body; if (b?.author !== author || !b?.hash) continue;
    const set = byParent.get(b.parentHash ?? '') ?? new Set(); set.add(b.hash); byParent.set(b.parentHash ?? '', set);
  }
  return [...byParent].filter(([, set]) => set.size > 1).map(([p]) => p);
}

describe('a restored device served a history mirror with the newest batches withheld (L1299 4b)', () => {
  let relay; let phone; let bea; let newPhone; let phrase; let file;
  let props = null;           // the phone's statement the host withholds
  const pod = new Map();
  let served = null;          // the pod as the host keeps it, before that statement
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const beaRef = {}; const newRef = {};
  const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));
  const flushed = async (node) => until(async () => {
    await node.agent.callSkill('household', 'flushHistoryMirror', {});
    return [...pod.keys()].some((k) => /log\/[^/]+\/batch-\d+\.json$/.test(k)) && [...pod.keys()].some((k) => k.endsWith('basis/history/head.json')) ? true : null;
  }, { timeout: 20_000, step: 250 });

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone-wh', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(pod),
    } });
    bea = await bootRealAgentNode('bea-wh', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    beaRef.node = bea;
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await pairCircle(phone, bea, { setId: (id) => { CIRCLE = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([phone, bea], CIRCLE);
    await sendCircleChat(phone, { groupId: CIRCLE, msgId: 'wh-1', text: 'voor de kopie' });
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    file = exported.file;
    expect(await flushed(phone), `the phone's history never reached the pod: ${[...pod.keys()].join(' ')}`).toBe(true);
    served = new Map(pod);   // 1 · the host's copy
    // 2 · one more statement by the phone's address on the membership lane, which Bea receives
    const before = new Set(ofKind(phone, 'member-props').map((s) => s.body.hash));
    await phone.agent.emitMemberProps({ circleIds: [CIRCLE], props: { displayName: 'Na de kopie' } });
    props = ofKind(phone, 'member-props').find((s) => !before.has(s.body.hash))?.body ?? null;
    expect(props, 'the phone signed no member-props').toBeTruthy();
    expect(await until(async () => (ofKind(bea, 'member-props').some((s) => s.body.hash === props.hash) ? true : null), { timeout: 20_000, step: 250 }),
      'Bea never received the phone\'s member-props').toBe(true);
    await phone.agent.callSkill('household', 'flushHistoryMirror', {});   // the real pod moves on; the host serves `served`
    await teardown(phone);
    phone = null;
    // 3 · Bea is away while the new phone restores, so no catch-up can correct the head
    await bea.agent.sa.relay.disconnect();
    expect(await until(() => (bea.agent.sa.relay.connected ? null : true), { timeout: 5000, step: 50 }), 'Bea is still connected').toBe(true);
  }, 240_000);
  afterAll(async () => { await teardown(phone, bea, newPhone); await relay?.close?.(); });

  it('setup: the served copy is genuine, the read lifts the hold, the retire signs, and Bea receives it', async () => {
    const pre = await bootRealAgentNode('new-wh-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    newPhone = await bootRealAgentNode('new-wh', { agentOpts: {
      ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log(),
      provisionHistoryMirror: provisionOver(served),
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
    // the hold lifted on the pod's answer, not on a member's: the served copy read as a whole history
    const lifted = await until(async () => (newPhone.agent.restoreHoldStatus().held ? null : newPhone.agent.restoreHoldStatus()), { timeout: 30_000, step: 250 });
    expect(lifted?.liftedBy, JSON.stringify(newPhone.agent.restoreHoldStatus())).toBe('answer:read');
    expect(membership(newPhone).some((s) => s.body.hash === props.hash), 'the withheld statement reached the new phone anyway').toBe(false);
    const r = await newPhone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [CIRCLE] });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const revokes = ofKind(newPhone, 'address-revoke').filter((s) => s.body.author === props.author);
    expect(revokes.length, 'the retire signed no revoke by the phone\'s address').toBeGreaterThan(0);
    // 4 · Bea comes back and catches up
    await bea.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => bea._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([bea], CIRCLE);
    const hashes = new Set(revokes.map((s) => s.body.hash));
    const received = await until(async () => {
      try { await bea.chatCatchUp?.requestFrom?.(newPhone.agent.circleAddressFor(CIRCLE), CIRCLE); } catch { /* best effort */ }
      return ofKind(bea, 'address-revoke').some((s) => hashes.has(s.body.hash)) ? true : null;
    }, { timeout: 30_000, step: 500 });
    expect(received, 'Bea never received the retire').toBe(true);
    // The fork itself (so the pins below fail for this reason and no other): the revoke chains from the withheld
    // statement's own parent.
    expect(revokes.some((s) => s.body.parentHash === props.parentHash), 'the revoke did not chain from the older head').toBe(true);
    // THE END STATE ON BEA, once the retirement is whole there: the retire, signed by the new address, names where the
    // old address stopped (`upTo`), and Bea's roster carries that cut. Waited on by asking again, never by a sleep: a
    // landing clears the roster window at the waist, but the binding verifier's own short memo of that read is not
    // cleared by it yet, so the first reads after the landing can still answer from before it.
    // two revokes leave the phone, and each comes on its own: this one can land a moment after the one awaited above
    const retire = await until(() => ofKind(bea, 'address-revoke').find((s) => s.body.subject === props.author && typeof s.body.payload?.upTo === 'string') ?? null, { timeout: 30_000, step: 100 });
    expect(retire, 'Bea holds no retirement of the old address that names where it stopped').toBeTruthy();
    const cut = retire.body.payload.upTo;
    const whole = await until(async () => {
      const members = (await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE, spineless: true }))?.members ?? [];
      const row = members.find((m) => (m.webid ?? m.ref) === props.payload.authorRef);
      if (!(row?.retiredAddresses ?? []).some((r) => r.address === props.author && r.upTo === cut)) return null;
      const read = await bea.agent.membershipRail.readVerifiedBodies(CIRCLE);
      return read.bodies.some((b) => b.hash === props.hash) ? null : read;
    }, { timeout: 10_000, step: 100 });
    expect(whole, 'Bea\'s read never reached the retirement: the withheld statement still binds to the old address').toBeTruthy();
    // the old address binds exactly its own chain up to the cut: every statement of it there, and nothing after
    const byHash = new Map(membership(bea).map((s) => [s.body.hash, s.body]));
    const upToCut = membership(bea).filter((s) => s.body.author === props.author && inAuthorChainUpTo((h) => byHash.get(h) ?? null, props.author, cut, s.body.hash));
    expect(upToCut.length, 'the old address has no statement up to its cut on Bea\'s lane').toBeGreaterThan(0);
    const bound = new Set(whole.bodies.map((b) => b.hash));
    expect(upToCut.filter((s) => !bound.has(s.body.hash)).map((s) => s.body.kind), 'a statement the old address signed before its cut no longer binds').toEqual([]);
    expect(bound.has(props.hash), 'the withheld statement, after the cut, still binds').toBe(false);
    expect([...whole.disputed], 'Bea holds someone as disputed').toEqual([]);
  }, 240_000);

  // L1299 (4b): proves a withheld newest batch lets a restored device's first act chain from an older head (a fork)
  it.fails('L1299 4b: the retire chains from the newest head the person signed', () => {
    const revokes = ofKind(newPhone, 'address-revoke').filter((s) => s.body.author === props.author);
    expect(revokes.some((s) => s.body.parentHash === props.hash)).toBe(true);
  });

  // L1299 (4b): proves an honest member then holds two heads for the person's address (the fork members distrust)
  it.fails('L1299 4b: Bea holds one head for the person\'s address', () => {
    expect(forkedParents(bea, props.author)).toEqual([]);
  });

  // AFTER THE FORK: the person, an admin on Bea's roster, changes the circle's rules from the new address.
  const RULES_AFTER_FORK = 'Na de vork: andere afspraken';
  let rulesOnBea = null;
  it('after the fork, setup: the person is an admin on Bea\'s roster, changes the rules from the new address, and Bea applies it', async () => {
    const members = (await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [];
    const admins = members.filter((m) => m.role === 'admin');
    expect(admins.map((m) => m.webid ?? m.ref), `the person is not an admin on Bea's roster: ${JSON.stringify(members)}`).toContain(props.payload.authorRef);
    const edited = await newPhone.agent.callSkill('pinboard', 'editGroupRules', {
      groupId: CIRCLE, rules: { name: 'Thuis', purpose: RULES_AFTER_FORK, agreements: RULES_AFTER_FORK, version: 1 },
    });
    expect(edited?.version, `the person could not change the rules on their own device: ${JSON.stringify(edited)}`).toBe(2);
    // Bea's doc as her device holds it (the `rules` field is the circle's display name here; the text is in `doc`)
    const purposeOnBea = async () => String((await bea.agent.callSkill('pinboard', 'getGroupRules', { groupId: CIRCLE }))?.doc?.purpose ?? '');
    rulesOnBea = await until(async () => ((await purposeOnBea()) === RULES_AFTER_FORK ? 'applied' : null), { timeout: 20_000, step: 250 }) ?? 'not applied';
    expect(rulesOnBea, 'Bea did not apply the rules change the new address signed').toBe('applied');
  }, 60_000);

  // AS DECIDED (2026-12-06): a fork counts against the KEY that forked, and the retire ceremony's new address is
  // clean, so the rules change above, signed by the new address, counts. What the old key signs after its fork does not
  // count: forkedKeyRulesChange.test.js holds that for a rules change, forkedKeyRosterActs.test.js for the roster's acts.
  it('after the fork: the new address is not named as forked, and its rules change counts', async () => {
    expect(rulesOnBea).toBe('applied');
    const { forkedKeys } = await bea.agent.membershipRail.readVerifiedBodies(CIRCLE);
    const oldKey = props.author;
    const newKey = newPhone.agent.circleAddressFor?.(CIRCLE) ?? null;
    expect(newKey && newKey !== oldKey, 'the new phone has no address of its own in the circle').toBe(true);
    expect([...forkedKeys.keys()], 'the new address is named as forked').not.toContain(newKey);
  });
});
