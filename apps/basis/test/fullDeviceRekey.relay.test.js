/**
 * REVOKING A FULL DEVICE RE-KEYS THE PERSONA. Since one address per persona per circle, every full device of the person
 * holds the persona's circle root and presents its address; retiring the lost device's own derived addresses therefore
 * leaves it able to sign and open as the person. The ceremony closes that: the persona's circle root moves to the next
 * epoch, the new address is introduced in every circle, the group key rotates past the old address, the old address is
 * retired — and the revoked device, which only holds the old root, opens nothing sealed after it.
 */
import { describe, it, expect, afterAll, afterEach, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startJourneyRelay } from './support/testRelay.js';
import { onAnnouncementBuilt } from './support/watchAnnouncement.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses,
  sealCircleViaProducer, postSealed, readSealed, until, untilHoldsCurrentKey, memberSealingPubKey, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { EventLog } from '../src/eventLog.js';
import { MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { asAdversary, refusedAtSenderCheck } from './support/adversaryNode.js';
import { ceremonyCommitment, authorityPubKeyB64Of, signCeremonyReveal, ceremonyRevealFacts } from '@onderling/core';

let CIRCLE;
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

/** What a device's key lane holds and what its key store shows, for a failure message: author, version, recipients. */
async function keyLaneSeen(node, circle) {
  const { keyEventsFromRail } = await import('../src/v2/keyRail.js');
  const stored = (node.agent.keyRail.storedStatements?.(circle) ?? []).map((x) => `${String(x.body?.author).slice(0, 6)}:v${x.body?.payload?.event?.version}:to${(x.body?.payload?.event?.recipients ?? []).length}`);
  const verified = (await keyEventsFromRail(node.agent.keyRail, circle)).map((e) => `v${e.version}`);
  return `lane ${JSON.stringify(stored)}, verified ${JSON.stringify(verified)}, store ${JSON.stringify(node.keyEventStore.list(circle).map((e) => `v${e.version}`))}, presents ${String(node.agent.circleAddressFor(circle)).slice(0, 6)}`;
}

/** Another FULL device of Anna's, enrolled through the real offer (it holds her circle root), joined to `circle`. */
async function enrolFull({ A, label, relay, circle, phrase }) {
  const built = await A.agent.callSkill('household', 'buildEnrollOffer', {});
  expect(built.ok, JSON.stringify(built)).toBe(true);
  const storage = memStorage();
  expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const pre = await bootRealAgentNode(`${label}-pre`, { agentOpts: { ...vaults, enrollOfferStorage: storage } });
  expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label })).ok).toBe(true);
  await teardown(pre);
  const node = await bootRealAgentNode(label, { agentOpts: { ...vaults, enrollOfferStorage: storage, deviceLog: new EventLog({ initial: [], muted: [] }) } });
  await connectNodesOverRelay([node], { relayUrl: relay.url });
  await bindCircleAddresses([node], circle);
  const consumed = await consumeEnrollOffer({
    agent: node.agent, callSkill: (a, o, x) => node.agent.callSkill(a, o, x),
    sendPeerMessage: (to, p, o) => node.agent.sendPeerMessage(to, p, o), storage,
  });
  expect(consumed.circles?.find((c) => c.circleId === circle)?.ok, JSON.stringify(consumed)).toBe(true);
  return node;
}

/** Anna (phone + a FULL box, enrolled through the real offer) and Bea in one sealed circle; the phone is the point. */
async function setup(setId, { phoneOpts = {} } = {}) {
  const relay = await startJourneyRelay();
  const [A, B] = await Promise.all([
    // as a shell composes them: each with its device log (the membership lane rides it)
    bootRealAgentNode('A', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: new EventLog({ initial: [], muted: [] }), ...phoneOpts } }),
    bootRealAgentNode('B', { agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } }),
  ]);
  await connectNodesOverRelay([A, B], { relayUrl: relay.url });
  const { groupId: circle } = await createCircle(A, { setId, name: 'Re-key' });
  const joined = await joinExistingCircle(A, B, { groupId: circle, handle: 'bea' });
  expect(joined.joined?.ok, JSON.stringify(joined.joined)).toBe(true);
  await bindCircleAddresses([A, B], circle);
  await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: circle })));
  await sealCircleViaProducer({ admin: A, members: [B], groupId: circle });
  expect(await until(() => (B.keyEventStore.list(circle).length > 0 ? true : null), { timeout: 10000, step: 50 })).toBe(true);

  // the box: a FULL device of Anna's (enrolled through the real offer — it holds her circle root)
  const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  const A2 = await enrolFull({ A, label: 'A2', relay, circle, phrase });
  const oldAddr = A.agent.circleAddressFor(circle);
  expect(A2.agent.circleAddressFor(circle), 'the box is not a full device of Anna (another address)').toBe(oldAddr);
  return { relay, A, B, A2, phrase, oldAddr };
}

describe('revoking a full device re-keys the persona', () => {
  let relay; let A; let B; let A2; let phrase; let oldAddr;
  let revokedAt = 0;   // when the phone revoked the box (the backdating step stamps before it)
  afterAll(async () => { await teardown(A, B, A2); try { await relay?.close?.(); } catch { /* */ } });

  it('the phone revokes the box: a new persona address in the circle, the old one retired, and the box opens nothing sealed after', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { CIRCLE = id; }));

    const beaIngests = [];
    { const rail = B.agent.membershipRail; const orig = rail.ingest.bind(rail);
      rail.ingest = async (cid, st) => { const r = await orig(cid, st); beaIngests.push(`${st?.body?.kind}:${String(st?.body?.hash).slice(0, 6)}:${r?.ok ? 'ok' : r?.reason}`); return r; }; }
    const beaKeyIngests = [];
    { const rail = B.agent.keyRail; const orig = rail.ingest.bind(rail);
      rail.ingest = async (cid, st) => { const r = await orig(cid, st); beaKeyIngests.push(`${String(st?.body?.author).slice(0, 6)}:${r?.ok ? 'ok' : r?.reason}`); return r; }; }
    // the box will misbehave after its revoke (the backdating step below): it keeps what it knows of Bea now
    asAdversary(A2);
    expect(await A2.adversary.rememberCircle(CIRCLE), 'the box kept no key of Bea\'s: the backdating step proves nothing').toBeGreaterThan(0);
    revokedAt = Date.now();
    // the phone revokes the box
    const boxId = A2.agent.persona('default').enrolledDevice?.deviceId;
    expect(boxId, 'the box has no device id').toBeTruthy();
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: boxId, circleIds: [CIRCLE] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);

    // Anna presents a NEW address, and Bea's roster carries it — and no longer the old one
    expect(await until(() => (A.agent.circleAddressFor(CIRCLE) !== oldAddr ? true : null), { timeout: 20000, step: 200 }),
      'the phone still presents the address the revoked box holds').toBe(true);
    const newAddr = A.agent.circleAddressFor(CIRCLE);
    const annaOnBea = async () => (((await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? []).find((m) => m.webid === A.pubKey) ?? null);
    expect(await until(async () => { const row = await annaOnBea(); const set = [row?.circleAddress, ...(row?.circleAddresses ?? [])]; return set.includes(newAddr) && !set.includes(oldAddr) ? true : null; }, { timeout: 20000, step: 200 }),
      `Bea ingested ${JSON.stringify(beaIngests.slice(-8))}; Bea holds ${JSON.stringify((B.agent.membershipRail.storedStatements(CIRCLE) ?? []).map((x) => `${x.body.kind}:${x.body.hash.slice(0, 6)}`).slice(-6))}, verified-disputed ${JSON.stringify([...((await B.agent.membershipRail.readVerified(CIRCLE)).disputed ?? [])].map((d) => String(d).slice(0, 6)))}; Bea's row for Anna does not show the move: ${JSON.stringify((({ circleAddress: p, circleAddresses: set, retiredAddresses: gone } = {}) => ({ primary: p === newAddr ? 'NEW' : p === oldAddr ? 'OLD' : p, set: (set ?? []).map((a) => (a === newAddr ? 'NEW' : a === oldAddr ? 'OLD' : a.slice(0, 6))), retired: (gone ?? []).map((g) => (g?.address === oldAddr ? 'OLD' : String(g?.address).slice(0, 6))) }))(await annaOnBea() ?? {}))}`).toBe(true);
      const evs = A.keyEventStore.list(CIRCLE);
    // what Anna seals next: Bea reads it, the old root's key opens nothing
    const env = await postSealed({ admin: A, members: [B], groupId: CIRCLE, text: 'na de nieuwe sleutel' });
    const beaReads = await until(() => { try { return readSealed(B, env, CIRCLE) === 'na de nieuwe sleutel' ? true : null; } catch { return null; } }, { timeout: 15000, step: 200 });
    let why = null; try { readSealed(B, env, CIRCLE); } catch (e) { why = e?.message; }
    const beaSeen = beaReads ? '' : `; Bea: ${await keyLaneSeen(B, CIRCLE)}; the phone: ${await keyLaneSeen(A, CIRCLE)}`;
    expect(beaReads, `Bea cannot read after the re-key: Bea's key ingests ${JSON.stringify(beaKeyIngests)}, Bea's store ${JSON.stringify(B.keyEventStore.list(CIRCLE).map((e) => e.version))}, phone's ${JSON.stringify(A.keyEventStore.list(CIRCLE).map((e) => e.version))}; ${why}${beaSeen}`).toBe(true);
    const { Bootstrap, deriveCircleRoot, deriveCircleSeed, b64encode } = await import('@onderling/core');
    const { sealingKeyPairFromNetworkKey, readKeyChain, openAcrossKeyChain, open } = await import('@onderling/pod-client');
    const { keyEventsFromRail } = await import('../src/v2/keyRail.js');
    const oldRoot = deriveCircleRoot(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), 0);
    const boxPriv = sealingKeyPairFromNetworkKey(b64encode(deriveCircleSeed(oldRoot, CIRCLE))).privateKey;
    let boxChain = [];
    try { boxChain = readKeyChain(await keyEventsFromRail(A.agent.keyRail, CIRCLE), { groupId: CIRCLE, opener: (sealed) => open(sealed, boxPriv) }); } catch { boxChain = []; }
    let leaked = null;
    try { leaked = openAcrossKeyChain(env, boxChain); } catch { leaked = null; }
    expect(leaked, 'the revoked box\'s root opened a message sealed after the re-key').not.toBe('na de nieuwe sleutel');
  }, 240_000);

  it('the revoked box BACKDATES a line to before its revoke, signed with the retired address: Bea refuses it', async () => {
    // The writer's stamp is the box's to choose; Bea judges the line by where it lands in her own log, after the
    // retirement. Gates: Bea's sender check (the retired address is on no roster row any more), then the chat lane's
    // binding, which binds a retired address only for what landed before its retirement (retiredAddressCut).
    expect(revokedAt, 'the revoke step did not run').toBeGreaterThan(0);
    const before = revokedAt - 60_000;
    await refusedAtSenderCheck({
      receiver: B, circleId: CIRCLE, lane: 'backdated chat',
      send: () => A2.adversary.keepTalkingAfterRevoke({ circleId: CIRCLE, text: 'van voor de intrekking', msgId: 'box-backdated', ts: before }),
      isOurs: (p) => p?.msgId === 'box-backdated',
    });
    const texts = B.chatRail.storedStatements(CIRCLE).map((st) => st?.body?.payload?.text).filter(Boolean);
    expect(texts, 'Bea shows the revoked box\'s backdated line').not.toContain('van voor de intrekking');
  }, 90_000);
});

describe('a revoked device that gives the person a NEW address', () => {
  let relay; let A; let B; let A2; let phrase; let oldAddr;
  afterEach(async () => { await teardown(A, B, A2); try { await relay?.close?.(); } catch { /* */ } });

  /** The addresses Bea's row for Anna carries, the primary first. */
  const annaOnBea = async (circle) => {
    const row = ((await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? []).find((m) => m.webid === A.pubKey);
    return [...new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].map((x) => (typeof x === 'string' ? x : x?.address)).filter(Boolean))];
  };
  /** Anna's phone, Bea, and Anna's laptop, which keeps what it knows and mints its address. */
  const start = async () => {
    let circle;
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { circle = id; }));
    asAdversary(A2);
    expect(await A2.adversary.rememberCircle(circle), 'the laptop kept no key of Bea\'s: the case proves nothing').toBeGreaterThan(0);
    const envelope = A2.adversary.freshAddressEnvelope({ circleId: circle, member: A.pubKey });
    return { envelope, fresh: envelope.announcements[0].circleAddress, bea: B.agent.circleAddressFor(circle), circle };
  };
  const revoke = async (circle) => {
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: A2.agent.persona('default').enrolledDevice?.deviceId, circleIds: [circle] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
  };
  const beaFolded = (circle) => until(async () => { const set = await annaOnBea(circle); return set.includes(A.agent.circleAddressFor(circle)) && !set.includes(oldAddr) ? true : null; }, { timeout: 40000, step: 300 });

  /**
   * The phone revokes the laptop while Bea loses every membership statement (she hears the announced new address, not
   * the retirement of the old); `laptop`: it announces its own in that window. Then Bea asks for what she missed.
   */
  const beforeTheFold = async ({ laptop }) => {
    const { envelope, fresh, bea, circle: C } = await start();
    const route = B._routerRef.fn;
    let arrived = 0;
    B._routerRef.fn = (env) => {
      const p = env?.payload;
      if (p?.msgId === envelope.msgId) { arrived += 1; return route(env); }
      return p?.subtype === MEMBERSHIP_BROADCAST ? undefined : route(env);
    };
    const names = (set) => set.map((x) => (x === fresh ? 'LAPTOP' : x === oldAddr ? 'old' : x === A.agent.circleAddressFor(C) ? 'new' : '?'));
    let inWindow;
    try {
      await revoke(C);
      expect(A.agent.circleAddressFor(C), 'the re-key did not move the phone').not.toBe(oldAddr);
      expect(await annaOnBea(C), 'Bea already folded the retirement: no window').toContain(oldAddr);
      if (laptop) {
        await A2.adversary.sendFromOldAddress({ circleId: C, envelope, to: bea });
        expect(await until(() => (arrived > 0 ? true : null), { timeout: 20000, step: 200 }), 'the announcement never reached Bea: the case proves nothing').toBe(true);
      }
      await new Promise((r) => setTimeout(r, 2000));
      inWindow = names(await annaOnBea(C));
    } finally { B._routerRef.fn = route; }
    // Bea is back, and takes what it missed
    const folded = await until(async () => {
      try { await B.membershipCatchUp?.requestCircle(C, { callSkill: (a, o, x) => B.agent.callSkill(a, o, x) }); } catch { /* asked again */ }
      return (await annaOnBea(C)).includes(oldAddr) ? null : true;
    }, { timeout: 60000, step: 2000 });
    return { inWindow, folded, after: names(await annaOnBea(C)) };
  };

  it('the window without the laptop: a member that missed the retirement takes it at its catch-up', async () => {
    const got = await beforeTheFold({ laptop: false });
    expect(got, 'the rig does not recover on its own: the next case proves nothing').toEqual({ inWindow: ['new', 'old'], folded: true, after: ['new'] });
  }, 240_000);

  it('announced from the old address BEFORE the member folded the retirement: the member\'s row does not move', async () => {
    expect(await beforeTheFold({ laptop: true })).toEqual({ inWindow: ['new', 'old'], folded: true, after: ['new'] });
  }, 240_000);

  it('announced from the old address AFTER the member folded the retirement: refused at the sender check, the row does not move', async () => {
    const { envelope, fresh, bea, circle: C } = await start();
    await revoke(C);
    expect(await beaFolded(C), 'Bea never folded the retirement').toBe(true);
    const before = await annaOnBea(C);
    await refusedAtSenderCheck({
      receiver: B, circleId: C, lane: 'fresh address', isOurs: (p) => p?.msgId === envelope.msgId,
      send: () => A2.adversary.sendFromOldAddress({ circleId: C, envelope, to: bea }),
    });
    expect(await annaOnBea(C)).toEqual(before);
    expect(before).not.toContain(fresh);
  }, 240_000);

  it('given to the person while the laptop was still enrolled: once the member folds the revoke, the address is gone from the row', async () => {
    const { envelope, fresh, bea, circle: C } = await start();
    // before the revoke the laptop is one of Anna's devices: what it says, Bea takes (the stated limit)
    await A2.adversary.sendFromOldAddress({ circleId: C, envelope, to: bea });
    expect(await until(async () => ((await annaOnBea(C)).includes(fresh) ? true : null), { timeout: 20000, step: 300 }), 'Bea never took the laptop\'s address: the case proves nothing').toBe(true);
    await revoke(C);
    expect(await beaFolded(C), 'Bea never folded the retirement').toBe(true);
    await new Promise((r) => setTimeout(r, 2000));
    expect(await annaOnBea(C)).not.toContain(fresh);
  }, 240_000);

  it('…and a word it says for that address that the fold cannot verify (in a person-key statement it signs) keeps nothing', async () => {
    const { envelope, fresh, bea, circle: C } = await start();
    await A2.adversary.sendFromOldAddress({ circleId: C, envelope, to: bea });
    expect(await until(async () => ((await annaOnBea(C)).includes(fresh) ? true : null), { timeout: 20000, step: 300 }), 'Bea never took the laptop\'s address: the case proves nothing').toBe(true);
    // while still enrolled, it says the address again in a person-key statement of its own, at a version no key of
    // Anna's reaches: a word nothing can verify, and no reveal. TODAY BEA'S LANE ALREADY REFUSES THE STATEMENT (no
    // binding a person-key statement needs), so this walk was green before the fold's own rule too: it guards the
    // lane in front of the fold. The fold's rule (a word it cannot verify keeps nothing) is red-first in
    // pinboard deriveRosterVouchedAddress.test.js.
    const held = A2.agent.personKey();
    const { sent } = await A2.adversary.signAs({ circleId: C, rail: A2.agent.membershipRail, subtype: MEMBERSHIP_BROADCAST, kind: 'person-key', subject: A.pubKey,
      payload: { version: held.version, pubKey: held.pubKey, vouches: [{ address: fresh, memberProof: '99:x' }] }, as: A.pubKey, to: [bea] });
    expect(sent, 'the statement left nobody').toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 2000));
    await revoke(C);
    expect(await beaFolded(C), 'Bea never folded the retirement').toBe(true);
    await new Promise((r) => setTimeout(r, 2000));
    expect(await annaOnBea(C)).not.toContain(fresh);
  }, 240_000);
});

/**
 * Who may retire a member's address is the commitment on that member's row, and it comes only with the join that let
 * them in. A device of the person that says a commitment of its own, on an announcement, sets nothing: not even at a
 * member who just joined and has not yet heard the person's own.
 */
describe('a device that declares its OWN ceremony commitment for the person', () => {
  let relay; let A; let B; let A2; let oldAddr;
  afterEach(async () => { await teardown(A, B, A2); try { await relay?.close?.(); } catch { /* */ } });

  it('to a member who just joined and has heard no commitment yet: the laptop is first, and its retirement must not fold', async () => {
    let C;
    ({ relay, A, B, A2, oldAddr } = await setup((id) => { C = id; }));
    asAdversary(A2);
    const authority = new Uint8Array(crypto.getRandomValues(new Uint8Array(32)));
    const planted = ceremonyCommitment(authorityPubKeyB64Of(authority), C);
    const envelope = A2.adversary.freshAddressEnvelope({ circleId: C, member: A.pubKey, commitment: planted });
    const cato = await bootRealAgentNode('cato', { agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });
    try {
      await connectNodesOverRelay([cato], { relayUrl: relay.url });
      // Anna's own announcements do not reach Cato yet (an ordinary loss); everything else does
      const route = cato._routerRef.fn;
      let arrived = false; let lost = 0;
      cato._routerRef.fn = (env) => {
        const p2 = env?.payload;
        if (p2?.msgId === envelope.msgId) { arrived = true; return route(env); }
        if (p2?.subtype === 'circle-address-announce') { lost += 1; return undefined; }
        return route(env);
      };
      expect((await joinExistingCircle(A, cato, { groupId: C, handle: 'cato' })).joined.ok).toBe(true);
      await bindCircleAddresses([cato], C);
      await bindCircleAddressKeysFor({ agent: cato.agent, circleId: C });
      const addr = cato.agent.circleAddressFor(C);
      expect(await until(async () => ((await A2.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? []).some((m) => m.circleAddress === addr) || null, { timeout: 20000, step: 300 }), 'the laptop never learned of Cato').toBe(true);
      await bindCircleAddressKeysFor({ agent: A2.agent, circleId: C });
      const annaOnCato = async () => ((await cato.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? []).find((m) => m.webid === A.pubKey);
      const before = (await annaOnCato())?.ceremonyCommitment ?? null;
      await A2.agent.sendPeerMessage(addr, envelope, { circleId: C });
      await until(() => arrived || null, { timeout: 20000, step: 200 });
      await new Promise((r) => setTimeout(r, 3000));
      const held = (await annaOnCato())?.ceremonyCommitment ?? null;
      const reveal = signCeremonyReveal(authority, { circleId: C, kind: 'address-revoke', subject: oldAddr, authorRef: A.pubKey, facts: ceremonyRevealFacts({ kind: 'address-revoke', payload: {} }) });
      const { statement } = await A2.adversary.signAs({ circleId: C, rail: A2.agent.membershipRail, subtype: MEMBERSHIP_BROADCAST, kind: 'address-revoke', subject: oldAddr, payload: { by: A.pubKey, reveal }, as: A.pubKey, to: [addr] });
      const stored = await until(async () => ((cato.agent.membershipRail.storedStatements(C) ?? []).some((x) => x?.body?.hash === statement.body.hash) ? true : null), { timeout: 8000, step: 200 });
      await new Promise((r) => setTimeout(r, 2000));
      const row = await annaOnCato();
      const set = [...new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean))].map((x) => (x === oldAddr ? 'anna' : x === envelope.announcements[0].circleAddress ? 'LAPTOP' : '?'));
      console.info(`[new-member] ${JSON.stringify({ lost, arrived, before, held: held === planted ? 'LAPTOP' : held === A.agent.ceremonyCommitmentFor(C) ? 'anna' : held, stored: stored === true, annaRow: set })}`);
      expect(arrived, 'the announcement never reached Cato: the case proves nothing').toBe(true);
      expect(set).toContain('anna');
    } finally { await teardown(cato); }
  }, 240_000);
});

describe('a re-key run on a device that was not the point', () => {
  let C2;
  let relay; let A; let B; let A2; let phrase; let oldAddr;
  afterAll(async () => { await teardown(A, B, A2); try { await relay?.close?.(); } catch { /* */ } });

  it('the box revokes the phone — the point — after missing its newest statement: it takes the point, catches up, then re-keys; no fork', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C2 = id; }));
    const phoneId = A.agent.persona('default').enrolledDevice?.deviceId;
    await A2.agent.spinePoint?.requestFromSiblings?.();
    expect(await until(() => (A2.agent.spinePointClaim()?.deviceId === phoneId ? true : null), { timeout: 15000, step: 200 }), 'the box does not know the phone is the point').toBe(true);
    // the box holds the circle's statements so far (its create and join) before it is cut off: what the walk tests is a
    // box that misses the NEWEST one, not a box that never had any (a CI red: the box held none and re-keyed anyway)
    const heldBy = (node) => (node.agent.membershipRail.storedStatements(C2) ?? []).length;
    expect(await until(() => (heldBy(A2) >= 2 ? true : null), { timeout: 15000, step: 200 }), `the box never held the circle's statements: ${heldBy(A2)}`).toBe(true);
    // the box misses the phone's newest statement: no live fan or carry reaches it, only a catch-up can
    const prior = A2._routerRef.fn;
    A2._routerRef.fn = (env) => (env?.payload?.subtype === MEMBERSHIP_BROADCAST ? undefined : prior?.(env));
    try {
      expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: C2, memberWebid: B.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
      const annaStmts = (node) => (node.agent.membershipRail.storedStatements(C2) ?? []).filter((x) => x?.body?.author === oldAddr);
      const s1 = annaStmts(A).find((x) => x.body.kind === 'role')?.body?.hash;
      expect(s1, 'the phone signed nothing').toBeTruthy();
      expect(annaStmts(A2).some((x) => x.body.hash === s1), 'the box already held the newest statement').toBe(false);
      // …and Bea holds it: the box's catch-up asks her, and there is nobody else to get it from
      expect(await until(() => (annaStmts(B).some((x) => x.body.hash === s1) ? true : null), { timeout: 15000, step: 100 }), 'Bea never held the newest statement').toBe(true);

      const r = await A2.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: phoneId, circleIds: [C2] });
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      expect(A2.agent.spinePointClaim()?.deviceId, 'the box did not take the point').not.toBe(phoneId);
      expect(await until(() => (A2.agent.circleAddressFor(C2) !== oldAddr ? true : null), { timeout: 20000, step: 200 }), 'the box still presents the old address').toBe(true);
      const newAddr = A2.agent.circleAddressFor(C2);
      const annaOnBea = async () => (((await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C2 }))?.members ?? []).find((m) => m.webid === A.pubKey) ?? null);
      const moved = await until(async () => { const row = await annaOnBea(); const set = [row?.circleAddress, ...(row?.circleAddresses ?? [])]; return row?.circleAddress === newAddr && !set.includes(oldAddr) ? true : null; }, { timeout: 30000, step: 300 });
      if (!moved) {
        // THE PROBE for an intermittent CI red (2026-11-13, once with the items catch-up composed): what Bea HOLDS when
        // her row for Anna did not move, so the next red names its branch — no statement from the new address arrived,
        // it arrived and was refused, or it landed and the roster fold did not take it
        const short = (a) => (typeof a === 'string' ? a.slice(0, 8) : a);
        const stmts = (node) => (node.agent.membershipRail.storedStatements(C2) ?? []).map((x) => x?.body).filter(Boolean);
        const byAddr = (node, addr) => stmts(node).filter((b) => b.author === addr).map((b) => b.kind);
        const row = await annaOnBea();
        console.log('[rekey-probe]', JSON.stringify({
          bea: { fromNew: byAddr(B, newAddr), fromOld: byAddr(B, oldAddr), total: stmts(B).length, row: { circleAddress: short(row?.circleAddress), circleAddresses: (row?.circleAddresses ?? []).map(short) } },
          box: { fromNew: byAddr(A2, newAddr), total: stmts(A2).length },
          newAddr: short(newAddr), oldAddr: short(oldAddr),
        }));
      }
      expect(moved, `Bea's row for Anna did not move: ${JSON.stringify(await annaOnBea())}`).toBe(true);
      expect(annaStmts(A2).some((x) => x.body.hash === s1), 'the box re-keyed without catching up first').toBe(true);
      expect([...(await B.agent.membershipRail.readVerified(C2)).disputed], 'Anna forked her own key').not.toContain(A.pubKey);
      // the re-key waited for the catch-up (the box became the point): once it ran, the box holds a key at its NEW address
      // and seals with it, and Bea reads what it seals
      expect(await untilHoldsCurrentKey(A2, C2), `the box holds no key for its new address: rotated ${JSON.stringify(r?.rekey?.rotated)}, its versions ${JSON.stringify(A2.keyEventStore.list(C2).map((e) => e.version))}`).toBeTruthy();
      const env = await postSealed({ admin: A2, members: [B], groupId: C2, text: 'na het intrekken' });
      expect(await until(() => { try { return readSealed(B, env, C2) === 'na het intrekken' ? true : null; } catch { return null; } }, { timeout: 15000, step: 200 }), 'Bea cannot read what the box seals after its re-key').toBe(true);
    } finally { A2._routerRef.fn = prior; }
  }, 240_000);
});

describe('the surviving full devices take the next root', () => {
  let C3;
  let relay; let A; let B; let A2; let A3; let A4; let phrase; let oldAddr;
  afterAll(async () => { await teardown(A, B, A2, A3, A4); try { await relay?.close?.(); } catch { /* */ } });

  it('the phone revokes the laptop: the box (a survivor) moves to the new address and reads what comes next; the laptop does not', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C3 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C3, phrase });
    expect(A3.agent.circleAddressFor(C3), 'the laptop is not a full device of Anna').toBe(oldAddr);
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    // THE NEXT ROOT IS THE MOST SECRET THING ON THE WIRE (whoever holds it is the person in every circle until the next
    // re-key): no frame the relay sees during the hand-over carries its bytes, raw or encoded
    const frames = [];
    const stopTap = relay.tapFrames?.((raw) => frames.push(Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw))));
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C3] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const newAddr = A.agent.circleAddressFor(C3);
    expect(newAddr, 'the phone did not move').not.toBe(oldAddr);
    expect(r?.rekey?.handOver?.handed, `the next root was handed to nobody: ${JSON.stringify(r?.rekey)}`).toBeGreaterThanOrEqual(1);
    expect(await until(() => (A2.agent.circleAddressFor(C3) === newAddr ? true : null), { timeout: 20000, step: 200 }), 'the box did not take the next root').toBe(true);
    stopTap?.();
    {
      const { Bootstrap, deriveCircleRoot, b64encode } = await import('@onderling/core');
      const nextRoot = deriveCircleRoot(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), r.rekey.epoch);
      const b64 = Buffer.from(nextRoot).toString('base64');
      const forms = [Buffer.from(nextRoot), Buffer.from(b64.replace(/=+$/, '')), Buffer.from(b64encode(nextRoot)), Buffer.from(Buffer.from(nextRoot).toString('base64url')), Buffer.from(Buffer.from(nextRoot).toString('hex'))];
      expect(frames.length, 'the tap saw no frames — it proves nothing').toBeGreaterThan(0);
      // the canary: the hand-over's traffic WAS seen (the box's device address routes it, in the clear)
      expect(frames.some((f) => f.includes(Buffer.from(A2.agent.ownDeviceAddress('default')))), 'the tap did not see the traffic to the box').toBe(true);
      const leaked = frames.findIndex((f) => forms.some((form) => f.includes(form)));
      expect(leaked, `frame ${leaked} of ${frames.length} carries the next circle root in the clear`).toBe(-1);
    }
    expect(A3.agent.circleAddressFor(C3), 'the revoked laptop took the next root').toBe(oldAddr);
    // the phone seals once it holds a key for its NEW address: the rotation can reach it later than its address moved
    // (a device that claims the point catches up first, then rotates)
    expect(await untilHoldsCurrentKey(A, C3), `the phone holds no key for its new address: rotated ${JSON.stringify(r?.rekey?.rotated)}, its versions ${JSON.stringify(A.keyEventStore.list(C3).map((e) => e.version))}`).toBeTruthy();
    const env = await postSealed({ admin: A, members: [B, A2], groupId: C3, text: 'voor wie overblijft' });
    const boxReads = await until(() => { try { return readSealed(A2, env, C3) === 'voor wie overblijft' ? true : null; } catch { return null; } }, { timeout: 15000, step: 200 });
    expect(boxReads, boxReads ? '' : `the surviving box cannot read after the re-key; the box: ${await keyLaneSeen(A2, C3)}; the phone: ${await keyLaneSeen(A, C3)}`).toBe(true);
    let laptopRead = null; try { laptopRead = readSealed(A3, env, C3); } catch { laptopRead = null; }
    expect(laptopRead, 'the revoked laptop read what came after').not.toBe('voor wie overblijft');
    // a device added AFTER the re-key is handed the current epoch (from the offer's sealed part), not epoch 0
    A4 = await enrolFull({ A, label: 'A4', relay, circle: C3, phrase });
    expect(A4.agent.circleAddressFor(C3), 'a device added after the re-key presents the retired address').toBe(newAddr);
  }, 400_000);
});

describe('the revoked device was the point', () => {
  let C4;
  let relay; let A; let B; let A2; let A3; let phrase; let oldAddr;
  afterAll(async () => { await teardown(A, B, A2, A3); try { await relay?.close?.(); } catch { /* */ } });

  it('the phone revokes the laptop that was the point: the phone takes the point, its re-key waits for the catch-up, and then it seals with a key for its new address', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C4 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C4, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    // the laptop is the person's point, and the phone knows it
    expect((await A3.agent.spinePoint?.claim?.())?.ok, 'the laptop could not take the point').toBe(true);
    expect(await until(() => (A.agent.spinePointClaim()?.deviceId === laptopId ? true : null), { timeout: 15000, step: 200 }), 'the phone does not know the laptop is the point').toBe(true);
    const signedByOld = async () => ((await B.agent.membershipRail.readVerifiedBodies(C4))?.bodies ?? []).filter((b) => (b?.authorKey ?? b?.author) === oldAddr).map((b) => b.hash);
    const oldBefore = await signedByOld();
    expect(oldBefore.length, 'Bea holds nothing the old address signed: the check below proves nothing').toBeGreaterThan(0);
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C4] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    // most runs the re-key waits for the phone's catch-up (r.rekey.rotated[0].waiting); a fast catch-up signs it at once
    expect(A.agent.circleAddressFor(C4), 'the phone did not move').not.toBe(oldAddr);
    // THE ROTATION ITSELF is waited for, not just any key for the new address: version 1 is issued again to the new address
    // at once, and the rotation queued behind the catch-up lands after it (seen under load: 20 s later)
    const rotatedNow = await until(() => (A.keyEventStore.list(C4).some((e) => e.version > 1) ? true : null), { timeout: 45000, step: 200 });
    expect(rotatedNow, rotatedNow ? '' : `no rotation happened: ${JSON.stringify(r?.rekey?.rotated)}; the phone: ${await keyLaneSeen(A, C4)}`).toBe(true);
    expect(await untilHoldsCurrentKey(A, C4, { timeout: 45000 }), `the phone holds no key for its new address: its versions ${JSON.stringify(A.keyEventStore.list(C4).map((e) => e.version))}`).toBeTruthy();
    // A ROTATION NEVER LEAVES THE ROTATING POINT OUT: every version past the first goes to the address the phone presents
    const mineKey = memberSealingPubKey(A, C4);
    const later = A.keyEventStore.list(C4).filter((e) => e.version > 1);
    expect(later.length, later.length ? '' : `the phone's key store showed a version past the first and shows none now: store ${JSON.stringify(A.keyEventStore.list(C4).map((e) => e.version))}; the phone: ${await keyLaneSeen(A, C4)}`).toBeGreaterThan(0);
    expect(later.filter((e) => !(e.recipients ?? []).includes(mineKey)).map((e) => e.version), 'a rotation left the phone (the point) out').toEqual([]);
    const env = await postSealed({ admin: A, members: [B], groupId: C4, text: 'na de laptop' });
    expect(await until(() => { try { return readSealed(B, env, C4) === 'na de laptop' ? true : null; } catch { return null; } }, { timeout: 15000, step: 200 }), 'Bea cannot read what the phone seals').toBe(true);
    let laptopRead = null; try { laptopRead = readSealed(A3, env, C4); } catch { laptopRead = null; }
    expect(laptopRead, 'the revoked laptop read what came after').not.toBe('na de laptop');
    // what the old address signed before it was retired still verifies at Bea's (the retired list keeps it verifiable)
    const oldAfter = await signedByOld();
    expect(oldBefore.filter((h) => !oldAfter.includes(h)), 'statements the retired address signed stopped verifying').toEqual([]);
  }, 400_000);
});


describe('a surviving device that is offered the rotation before it has switched root', () => {
  let C7;
  let C8;
  let relay; let A; let B; let A2; let A3;
  afterEach(async () => { await teardown(A, B, A2, A3); try { await relay?.close?.(); } catch { /* */ } });
  const boxReadsAfter = async (circle, text) => {
    const env = await postSealed({ admin: A, members: [B, A2], groupId: circle, text });
    return until(() => { try { return readSealed(A2, env, circle) === text ? true : null; } catch { return null; } }, { timeout: 20000, step: 200 });
  };

  it('the next root reaches the box AFTER the rotation that the new address signed: the box still gets the new key and reads', async () => {
    let oldAddr; let phrase;
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C7 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C7, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    // what the box's key lane is offered while it stands on the old root, and what it answers
    const early = [];
    { const rail = A2.agent.keyRail; const orig = rail.ingest.bind(rail);
      rail.ingest = async (cid, st) => { const onOld = A2.agent.circleAddressFor(C7) === oldAddr; const r = await orig(cid, st); if (cid === C7 && onOld) early.push({ v: st?.body?.payload?.event?.version, ok: !!r?.ok, reason: r?.reason ?? null }); return r; }; }
    // the next root is kept at the box's door until the rotation (version 2) was offered to it
    let rootAtTheDoor = false;
    A2.beforeCircleRoot = async () => { rootAtTheDoor = true; await until(() => (early.some((e) => e.v === 2) ? true : null), { timeout: 60000, step: 50 }); };
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C7] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const newAddr = A.agent.circleAddressFor(C7);
    expect(await until(() => (A2.agent.circleAddressFor(C7) === newAddr ? true : null), { timeout: 90000, step: 200 }), `the box did not take the next root (at its door: ${rootAtTheDoor}; offered before: ${JSON.stringify(early)})`).toBe(true);
    expect(early.some((e) => e.v === 2), 'the rotation was not offered to the box before the root: this case proves nothing').toBe(true);
    expect(await untilHoldsCurrentKey(A, C7), 'the phone holds no key for its new address').toBeTruthy();
    expect(await boxReadsAfter(C7, 'na de late wortel'), `the surviving box cannot read: before the root its key lane answered ${JSON.stringify(early)}; its versions ${JSON.stringify(A2.keyEventStore.list(C7).map((e) => e.version))}, held above ${A2.agent.sealHeldAbove(C7)}`).toBe(true);
  }, 400_000);

  it('the person writes on the box after the old address was retired and before the next root is here: the line is kept, and goes from the new address', async () => {
    let oldAddr; let phrase; let C9;
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C9 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C9, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    let wrote = null;
    const retiredHere = () => (A2.agent.membershipRail.storedStatements(C9) ?? []).some((x) => x.body.kind === 'address-revoke' && x.body.subject === oldAddr);
    // the next root is kept at the box's door until the box read that its address is retired, and the person wrote there
    A2.beforeCircleRoot = async () => {
      if (wrote || !(await until(() => (retiredHere() ? true : null), { timeout: 60000, step: 50 }))) return;
      wrote = await A2.chatRail.appendMessage(C9, { msgId: 'in-between', text: 'tussendoor', actor: 'me' });
    };
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C9] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const newAddr = A.agent.circleAddressFor(C9);
    expect(await until(() => (wrote ? true : null), { timeout: 60000, step: 100 }), 'the box never read the retirement before the root: this case proves nothing').toBe(true);
    expect([wrote.statement, wrote.entry?.payload?.heldFor], 'a line was signed from a retired address').toEqual([null, 'address-moving']);
    const line = (n) => (n.chatRail.storedStatements(C9) ?? []).find((x) => x.body.subject === 'in-between') ?? null;
    expect(await until(() => (line(B) ? true : null), { timeout: 30000, step: 200 }), `Bea never got the line; the box presents ${A2.agent.circleAddressFor(C9) === newAddr ? 'the new' : 'the old'} address, its line is ${line(A2) ? `signed by ${line(A2).body.author === newAddr ? 'the new' : 'the old'} address` : 'not signed'}, kept for ${JSON.stringify(A2.chatEventLog.query({}).find((e) => e.id === 'in-between')?.payload?.heldFor)}, cannot speak: ${await A2.agent.cannotSpeakIn(C9)}, Bea answers ${JSON.stringify(line(A2) ? await B.chatRail.ingest(C9, line(A2)) : null)?.slice(0, 160)}`).toBe(true);
    expect(line(B).body.author).toBe(newAddr);
  }, 400_000);

  it('the box takes 5 ms to switch after the next root arrived: a key statement that arrives in between is judged after the switch', async () => {
    let phrase;
    ({ relay, A, B, A2, phrase } = await setup((id) => { C8 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C8, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    const rt = A2.agent.persona('default'); const switchNow = rt.switchCircleRoot.bind(rt);
    rt.switchCircleRoot = async (a) => { await new Promise((res) => setTimeout(res, 5)); return switchNow(a); };
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C8] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const newAddr = A.agent.circleAddressFor(C8);
    expect(await until(() => (A2.agent.circleAddressFor(C8) === newAddr ? true : null), { timeout: 20000, step: 200 }), 'the box did not take the next root').toBe(true);
    expect(await untilHoldsCurrentKey(A, C8), 'the phone holds no key for its new address').toBeTruthy();
    expect(await boxReadsAfter(C8, 'na de trage wissel'), `the surviving box cannot read after a slow switch: its versions ${JSON.stringify(A2.keyEventStore.list(C8).map((e) => e.version))}, held above ${A2.agent.sealHeldAbove(C8)}, the phone's ${JSON.stringify(A.keyEventStore.list(C8).map((e) => e.version))}`).toBe(true);
  }, 400_000);
});

describe('the seal hold on a surviving device that stored the rotation before it switched root', () => {
  let C7;
  let relay; let A; let B; let A2; let A3; let phrase; let oldAddr;
  afterAll(async () => { await teardown(A, B, A2, A3); try { await relay?.close?.(); } catch { /* */ } });

  it('the rotation is wrapped to the new address only, so it ends the hold: the box is not held at the rotation itself', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C7 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C7, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    // the phone signs here and has caught up: its rotation runs inside the re-key, BEFORE the next root is handed over
    // a device enrolled just now sometimes holds the point (seen: the laptop): the phone takes it, and catches up
    if (A.agent.spinePointClaim?.()?.deviceId !== A.agent.persona('default').enrolledDevice?.deviceId) await A.agent.spinePoint?.claim?.();
    const pointNow = A.agent.spinePointClaim?.()?.deviceId ?? null;
    expect(await until(() => (A.agent.spineGate.isPoint(C7) ? true : null), { timeout: 60000, step: 200 }), `the phone never came to sign at once (the point: ${pointNow}, the phone: ${A.agent.persona('default').enrolledDevice?.deviceId}, the laptop: ${laptopId}): this case proves nothing`).toBe(true);
    // what the box's key lane took in while it still stood on the old root
    const early = [];
    { const rail = A2.agent.keyRail; const orig = rail.ingest.bind(rail);
      rail.ingest = async (cid, st) => { const onOld = A2.agent.circleAddressFor(C7) === oldAddr; const r = await orig(cid, st); if (cid === C7 && onOld && r?.ok) early.push(st?.body?.payload?.event?.version); return r; }; }
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C7] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const newAddr = A.agent.circleAddressFor(C7);
    expect(await until(() => (A2.agent.circleAddressFor(C7) === newAddr ? true : null), { timeout: 20000, step: 200 }), 'the box did not take the next root').toBe(true);
    expect(early.includes(2), `the box did not store the rotation before it switched (stored on the old root: ${JSON.stringify(early)}, rotated ${JSON.stringify(r?.rekey?.rotated)}): this case proves nothing`).toBe(true);
    const top = Math.max(...(await until(() => { const v = A2.keyEventStore.list(C7).map((e) => e.version); return v.includes(2) ? v : null; }, { timeout: 15000, step: 200 }) ?? [0]));
    expect(top, 'the box\'s key store does not show the rotation').toBeGreaterThanOrEqual(2);
    // held above the version the OLD address held (1), never above the rotation that left it out
    expect(A2.agent.sealHeldAbove(C7), 'the box is held at the rotation itself: nothing newer will ever come, it never seals again').toBe(1);
  }, 400_000);
});

describe('the seal hold: from the address move until the rotation past the old address is stored', () => {
  let C5;
  let relay; let A; let B; let A2; let A3; let phrase; let oldAddr;
  let release = () => {};
  afterAll(async () => { release(); await teardown(A, B, A2, A3); try { await relay?.close?.(); } catch { /* */ } });

  it('the phone seals nothing between the grant to its new address and the ban of the old one; after the ban it seals, Bea reads, the revoked laptop does not', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C5 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C5, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    const { sealingPublicKeyFromNetworkKey } = await import('@onderling/pod-client');
    const { circleContentStrategy, strategyFromKeyLog, SEALED_KEY_NOT_READY } = await import('../src/v2/keyEventStore.js');
    const oldSealing = sealingPublicKeyFromNetworkKey(oldAddr);
    const versions = (node) => node.keyEventStore.list(C5).map((e) => e.version);
    // THE PHONE'S STRATEGY, as a shell gets it (circleContentStrategy over its producer, its key store and the agent's
    // hold), asked anew for every write as a scoped write does
    const phoneSeals = async (text) => {
      let strat = null;
      try {
        strat = await circleContentStrategy({
          producer: A.circlePods.get(C5), circleId: C5, posture: 'p2',
          listEvents: () => A.keyEventStore.list(C5), heldAbove: () => A.agent.sealHeldAbove(C5),
        });
      } catch (e) { return { sealed: null, why: `no strategy: ${e?.message ?? e}` }; }   // a shell keeps "none" here
      if (!strat) return { sealed: null, why: 'no strategy' };
      try { return { sealed: strat.seal(text), why: null }; } catch (e) { return { sealed: null, why: e?.message ?? String(e) }; }
    };
    // a member's device reads from its key log, with the key pair of the address it presents
    const reads = (node, sealed) => {
      try { return strategyFromKeyLog({ events: node.keyEventStore.list(C5), groupId: C5, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(C5).privateKey })?.open(sealed) ?? null; } catch { return null; }
    };
    // the control: before the revoke the phone seals and the laptop reads it (so a later "does not read" means something)
    const before = await phoneSeals('voor de intrekking');
    expect(before.sealed, `the phone could not seal before the revoke: ${before.why}`).toBeTruthy();
    // (the laptop's own copy of the first version reaches it a moment after its enrolment: waited for)
    expect(await until(() => (reads(A3, before.sealed) === 'voor de intrekking' ? true : null), { timeout: 15000, step: 200 }), `the laptop could not read before its revoke, so its read proves nothing: it holds ${JSON.stringify(versions(A3))}`).toBe(true);
    expect(A.agent.sealHeldAbove(C5), 'a hold stood before any address move').toBeNull();
    // ANOTHER sealed circle of Anna's, which the revoke below does NOT name: the root's move takes it along all the same
    let OTHER;
    await createCircle(A, { setId: (id) => { OTHER = id; }, name: 'Not named' });
    await bindCircleAddresses([A], OTHER);
    await bindCircleAddressKeysFor({ agent: A.agent, circleId: OTHER });
    await sealCircleViaProducer({ admin: A, members: [], groupId: OTHER });
    const otherAddr = A.agent.circleAddressFor(OTHER);
    expect(A.keyEventStore.list(OTHER).map((e) => e.version), 'the other circle has no key chain: its hold proves nothing').toContain(1);

    // THE WINDOW, HELD OPEN: the rotation past the old address is two acts on the phone (rotatePastOwnOld): the current
    // version is granted to the address the phone presents now, then the old address is banned (the next version). The
    // ban is held here at its door; nothing else is changed. Under load the two were seen 20 s apart.
    const router = A.circleControlAgentRouter;
    const ban = router.revokeRecipient.bind(router);
    let atBan; const reachedBan = new Promise((res) => { atBan = res; });
    const gate = new Promise((res) => { release = res; });
    router.revokeRecipient = async (a = {}) => {
      if (a.groupId === C5 && a.publicKey === oldSealing) { atBan(true); await gate; }
      return ban(a);
    };
    const revoking = A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C5] });
    const reached = await Promise.race([reachedBan, new Promise((res) => setTimeout(() => res(false), 90_000))]);
    expect(reached, `the rotation never reached the ban of the old address, so the window was not entered: the phone holds ${JSON.stringify(versions(A))}`).toBe(true);
    expect(A.agent.circleAddressFor(C5), 'the phone did not move').not.toBe(oldAddr);
    expect(versions(A).some((v) => v > 1), `a version above the first existed before the ban ran: ${JSON.stringify(versions(A))}`).toBe(false);
    expect(await untilHoldsCurrentKey(A, C5, { timeout: 5000 }), 'the phone holds no key at its new address before the ban: the grant did not run, so this is not the window').toBeTruthy();

    // in the window the phone holds the first version at its new address, and seals NOTHING under it
    expect(A.agent.sealHeldAbove(C5), 'the address move set no hold').toBe(1);
    expect(A.agent.circleAddressFor(OTHER), 'the circle the revoke did not name kept its address: nothing to hold there').not.toBe(otherAddr);
    expect(A.agent.sealHeldAbove(OTHER), 'a circle that moved with the root, not named in the revoke, is not held').toBe(1);
    const inWindow = await phoneSeals('in het venster');
    expect(inWindow.sealed === null ? null : reads(A3, inWindow.sealed), 'the revoked laptop read what the phone sealed before the ban of the old address').toBeNull();
    expect(inWindow, 'the phone sealed between the grant to its new address and the ban of the old one').toEqual({ sealed: null, why: SEALED_KEY_NOT_READY });

    // the ban runs: the next version is stored, the hold no longer binds, and the phone seals under the new version
    release();
    const r = await revoking;
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(await until(() => (versions(A).some((v) => v > 1) ? true : null), { timeout: 45000, step: 200 }), `no rotation after the ban was let through: ${JSON.stringify(r?.rekey?.rotated)}`).toBe(true);
    const after = await phoneSeals('na de rotatie');
    expect(after.sealed, `the phone cannot seal after the rotation: ${after.why}; it holds ${JSON.stringify(versions(A))}`).toBeTruthy();
    expect(await until(() => (reads(B, after.sealed) === 'na de rotatie' ? true : null), { timeout: 15000, step: 200 }), `Bea cannot read what the phone seals after the rotation: she holds ${JSON.stringify(versions(B))}`).toBe(true);
    expect(reads(A3, after.sealed), 'the revoked laptop read what was sealed after the rotation').toBeNull();
  }, 400_000);
});

describe('a held circle whose rotation did not come gets it tried again', () => {
  let C6;
  let relay; let A; let B; let A2; let A3; let phrase; let oldAddr;
  afterAll(async () => { await teardown(A, B, A2, A3); try { await relay?.close?.(); } catch { /* */ } });

  it('the ban of the old address fails at the re-key and at the next try: the circle stays held; the try the agent runs at its start rotates, and the phone seals again', async () => {
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C6 = id; }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C6, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    const { sealingPublicKeyFromNetworkKey } = await import('@onderling/pod-client');
    const { circleContentStrategy, strategyFromKeyLog, SEALED_KEY_NOT_READY } = await import('../src/v2/keyEventStore.js');
    const oldSealing = sealingPublicKeyFromNetworkKey(oldAddr);
    const versions = (node) => node.keyEventStore.list(C6).map((e) => e.version);
    // the phone's strategy as a shell gets it: a seal the hold refuses is told to the agent (the shells hand `onRefused`)
    const phoneSeals = async (text) => {
      let strat = null;
      try {
        strat = await circleContentStrategy({
          producer: A.circlePods.get(C6), circleId: C6, posture: 'p2',
          listEvents: () => A.keyEventStore.list(C6), heldAbove: () => A.agent.sealHeldAbove(C6),
          onRefused: () => A.agent.retryHeldRotation?.(C6),
        });
      } catch (e) { return { sealed: null, why: `no strategy: ${e?.message ?? e}` }; }
      if (!strat) return { sealed: null, why: 'no strategy' };
      try { return { sealed: strat.seal(text), why: null }; } catch (e) { return { sealed: null, why: e?.message ?? String(e) }; }
    };
    const reads = (node, sealed) => {
      try { return strategyFromKeyLog({ events: node.keyEventStore.list(C6), groupId: C6, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(C6).privateKey })?.open(sealed) ?? null; } catch { return null; }
    };

    // THE BAN FAILS for as long as `failing` stands: at the re-key (its rotation, and the ban its retirement asks for) and
    // at the first try after it. Counted, so the test knows a later try ran.
    const router = A.circleControlAgentRouter;
    const ban = router.revokeRecipient.bind(router);
    let bans = 0; let failing = true;
    router.revokeRecipient = async (a = {}) => {
      if (a.groupId === C6 && a.publicKey === oldSealing) { bans += 1; if (failing) throw new Error('the ban did not go through'); }
      return ban(a);
    };
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C6] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(await until(() => (bans >= 1 ? true : null), { timeout: 60000, step: 200 }), `the re-key never reached the ban: ${JSON.stringify(r?.rekey?.rotated)}`).toBe(true);
    // the re-key's own tries are over when the count stands still
    let seen = -1;
    await until(() => { const still = bans === seen; seen = bans; return still ? true : null; }, { timeout: 30000, step: 3000 });
    const atRekey = bans;
    expect(A.agent.sealHeldAbove(C6), 'the address move set no hold').toBe(1);
    expect(versions(A).some((v) => v > 1), 'a rotation was stored although the ban failed').toBe(false);

    // a write now is refused by the hold, and that refusal is what tries the rotation again (it fails once more)
    const refused = await phoneSeals('terwijl de rotatie ontbreekt');
    expect(refused, 'the phone sealed in a circle whose rotation never came').toEqual({ sealed: null, why: SEALED_KEY_NOT_READY });
    expect(await until(() => (bans > atRekey ? true : null), { timeout: 20000, step: 200 }), `a seal refused by the hold did not try the rotation again: the ban was reached ${bans} time(s), ${atRekey} of them at the re-key`).toBe(true);
    expect(versions(A).some((v) => v > 1), 'a rotation was stored although the ban failed again').toBe(false);

    // what the agent runs at its start: every circle still held with no rotation stored gets its rotation tried
    failing = false;
    await A.agent.retryHeldRotations?.();
    expect(await until(() => (versions(A).some((v) => v > 1) ? true : null), { timeout: 45000, step: 200 }), `the circle stays held for good: the try at the agent's start stored no rotation (the ban was reached ${bans} time(s)); the phone holds ${JSON.stringify(versions(A))}`).toBe(true);
    const after = await phoneSeals('na de derde poging');
    expect(after.sealed, `the phone cannot seal after the rotation came: ${after.why}`).toBeTruthy();
    expect(await until(() => (reads(B, after.sealed) === 'na de derde poging' ? true : null), { timeout: 15000, step: 200 }), `Bea cannot read after the rotation: she holds ${JSON.stringify(versions(B))}`).toBe(true);
    expect(reads(A3, after.sealed), 'the revoked laptop read what was sealed after the rotation').toBeNull();
  }, 400_000);
});

describe('a circle whose introduction threw at the re-key is introduced again', () => {
  let C7;
  let relay; let A; let B; let A2; let A3; let phrase; let oldAddr;
  afterAll(async () => { await teardown(A, B, A2, A3); try { await relay?.close?.(); } catch { /* */ } });

  it('the introduction throws and the ceremony is cut off after the move: Bea does not learn the new address and the circle stays held; the next try introduces it, rotates, and Bea reads', async () => {
    // THE THROW, through what the rig hands the agent: the fan asks `allowAddressFallback` for every member and does not
    // catch what it throws. `inIntroduction` opens when the re-key builds this circle's next announcement and closes when
    // the phone has moved, so nothing else of the revoke is touched.
    let inIntroduction = false; let thrown = 0;
    const phoneOpts = {
      allowAddressFallback: () => {
        if (inIntroduction && A.agent.circleAddressFor(C7) === oldAddr) { thrown += 1; throw new Error('the introduction did not go out'); }
        return false;
      },
    };
    ({ relay, A, B, A2, phrase, oldAddr } = await setup((id) => { C7 = id; }, { phoneOpts }));
    A3 = await enrolFull({ A, label: 'A3', relay, circle: C7, phrase });
    const laptopId = A3.agent.persona('default').enrolledDevice?.deviceId;
    const { circleContentStrategy, strategyFromKeyLog } = await import('../src/v2/keyEventStore.js');
    const versions = (node) => node.keyEventStore.list(C7).map((e) => e.version);
    const reads = (node, sealed) => {
      try { return strategyFromKeyLog({ events: node.keyEventStore.list(C7), groupId: C7, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(C7).privateKey })?.open(sealed) ?? null; } catch { return null; }
    };
    const annaLive = async (node) => {
      const row = ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C7 }))?.members ?? []).find((m) => m.webid === A.pubKey);
      return [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);
    };

    const unhook = onAnnouncementBuilt(A, C7, () => { inIntroduction = true; });
    // CUT OFF: the first listener told of the move never answers, so the ceremony gets no further (as when the app is
    // closed there): no second try, no rotation, no retirement
    let cutOff; const moved = new Promise((res) => { cutOff = res; });
    let told = false;
    A.agent.onCircleRootMoved(() => { if (told) return null; told = true; cutOff(true); return new Promise(() => {}); });
    A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopId, circleIds: [C7] }).catch(() => {});
    const reached = await Promise.race([moved, new Promise((res) => { setTimeout(() => res(false), 90_000); })]);
    unhook(); inIntroduction = false;
    expect(reached, 'the re-key never reached the move').toBe(true);
    const newAddr = A.agent.circleAddressFor(C7);
    // the gates: it threw, and the circle's address moved all the same
    expect(thrown, 'the introduction never reached the throw').toBeGreaterThan(0);
    expect(newAddr, 'the phone did not move').not.toBe(oldAddr);
    expect(await annaLive(A), 'the phone\'s own row carries the new address: nothing is left to introduce').not.toContain(newAddr);
    expect(await annaLive(B), 'Bea knows the new address already').not.toContain(newAddr);
    expect(A.agent.sealHeldAbove(C7), 'the address move set no hold').toBe(1);
    expect(versions(A).some((v) => v > 1), 'the circle rotated although it was not introduced').toBe(false);

    await A.agent.retryHeldRotations();
    expect(await until(async () => ((await annaLive(B)).includes(newAddr) ? true : null), { timeout: 20000, step: 200 }), `Bea never learned the address the phone presents; she holds ${JSON.stringify((await annaLive(B)).map((a) => (a === oldAddr ? 'OLD' : a === newAddr ? 'NEW' : a.slice(0, 6))))}`).toBe(true);
    expect(await annaLive(A), 'the phone\'s own row does not carry the address it presents').toContain(newAddr);
    expect(await until(() => (versions(A).some((v) => v > 1) ? true : null), { timeout: 45000, step: 200 }), `no rotation after the second introduction: the phone holds ${JSON.stringify(versions(A))}`).toBe(true);
    const strat = await circleContentStrategy({
      producer: A.circlePods.get(C7), circleId: C7, posture: 'p2',
      listEvents: () => A.keyEventStore.list(C7), heldAbove: () => A.agent.sealHeldAbove(C7),
    });
    const sealed = strat.seal('na de tweede introductie');
    expect(await until(() => (reads(B, sealed) === 'na de tweede introductie' ? true : null), { timeout: 15000, step: 200 }), `Bea cannot read after the rotation: ${await keyLaneSeen(B, C7)}; the phone: ${await keyLaneSeen(A, C7)}`).toBe(true);
    expect(reads(A3, sealed), 'the revoked laptop read what was sealed after the rotation').toBeNull();
  }, 400_000);
});

describe('a re-key retires and hands over in every circle its root moved', () => {
  const nodes = [];
  afterEach(async () => { const { relay, all } = nodes.pop() ?? {}; await teardown(...(all ?? [])); try { await relay?.close?.(); } catch { /* */ } });

  /** The phone revokes the laptop; the introduction in `circle` throws before the address moves and, with `twice`, at
   *  the second try after it too. */
  const revokeWithThrows = async ({ twice }) => {
    let circle;
    // the first: every fan from the moment the circle's next announcement is built until the address has moved. The
    // second: every fan from there until the ceremony says the second try failed, so the retirement's own goes out.
    let A = null; let B; let oldAddr = null; let first = false; let second = false;
    const thrown = { first: 0, second: 0 };
    const stillOld = () => A?.agent.circleAddressFor(circle) === oldAddr;
    const phoneOpts = { allowAddressFallback: () => {
      if (first && stillOld()) { thrown.first += 1; throw new Error('the introduction did not go out'); }
      if (second) { thrown.second += 1; throw new Error('the second introduction did not go out'); }
      return false;
    } };
    const made = await setup((id) => { circle = id; }, { phoneOpts });
    ({ A, B, oldAddr } = made);
    const { A2, phrase, relay } = made;
    const A3 = await enrolFull({ A, label: 'A3', relay, circle, phrase });
    nodes.push({ relay, all: [A, B, A2, A3] });
    const annaLive = async (node) => {
      const row = ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? []).find((m) => m.webid === A.pubKey);
      return [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);
    };
    expect(await annaLive(B), 'Bea did not hold the old address before the revoke: its absence proves nothing').toContain(oldAddr);
    let saidTwice = false;
    const warned = vi.spyOn(console, 'warn').mockImplementation((...a) => { if (String(a[0]).includes('at the second try either')) { saidTwice = true; second = false; } });
    const unhook = onAnnouncementBuilt(A, circle, () => { if (stillOld()) first = true; else if (twice && !saidTwice) second = true; });
    let r;
    try { r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: A3.agent.persona('default').enrolledDevice?.deviceId, circleIds: [circle] }); }
    finally { unhook(); first = false; second = false; warned.mockRestore(); }
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    const newAddr = A.agent.circleAddressFor(circle);
    expect(newAddr, 'the phone did not move').not.toBe(oldAddr);
    expect(thrown.first, 'the introduction before the move never threw').toBeGreaterThan(0);
    // every gap at once
    const got = {
      beaDropsOld: await until(async () => (!(await annaLive(B)).includes(oldAddr) ? true : null), { timeout: 20000, step: 200 }) === true,
      boxMoved: await until(() => (A2.agent.circleAddressFor(circle) === newAddr ? true : null), { timeout: 20000, step: 200 }) === true,
    };
    return { r, got, thrown, B, annaLive, newAddr };
  };

  it('the introduction throws once: the ceremony tries again, so Bea holds the new address and not the old, and the box takes the root', async () => {
    const { r, got, B, annaLive, newAddr } = await revokeWithThrows({ twice: false });
    const beaHasNew = await until(async () => ((await annaLive(B)).includes(newAddr) ? true : null), { timeout: 20000, step: 200 }) === true;
    expect({ ...got, beaHasNew }).toEqual({ beaDropsOld: true, boxMoved: true, beaHasNew: true });
    expect(r.rekey?.announced, JSON.stringify(r.rekey)).toBe(1);
  }, 400_000);

  it('the introduction throws both times: the old address, which the revoked laptop holds, is retired at Bea all the same, and the box takes the root', async () => {
    const { r, got, thrown } = await revokeWithThrows({ twice: true });
    expect(got).toEqual({ beaDropsOld: true, boxMoved: true });
    expect(thrown.second, 'the second try never threw').toBeGreaterThan(0);
    expect(r.rekey?.announced, JSON.stringify(r.rekey)).toBe(0);
  }, 400_000);
});
