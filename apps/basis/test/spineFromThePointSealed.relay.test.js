/**
 * THE KEY LANE FROM THE POINT, in a SEALED circle. The person's box removes a member while the phone is the point: the
 * box hands the act to the phone; the phone runs the key rotation from its own producer and signs the one key event;
 * the removed member cannot open what is sealed next, and the box (a full device of the person) can.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses,
  sealCircleViaProducer, postSealed, readSealed, until, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { EventLog } from '../src/eventLog.js';

let CIRCLE;
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

// BOTH ARRIVAL ORDERS of the box's own ceremony: as the messages come, and with the retirement of the box's old address
// folded on the box BEFORE any key statement that address signed (a key version a retired address signed binds when the
// live chain builds on it: keyRail.js `liveVersionDescends`; before that rule the box refused its own rotations here)
describe.each([{ retirementFirst: false }, { retirementFirst: true }])('the key lane from the point, sealed (the retirement first: $retirementFirst)', ({ retirementFirst }) => {
  let relay; let A; let B; let A2;
  afterAll(async () => { await teardown(A, B, A2); try { await relay?.close?.(); } catch { /* */ } });

  it('the box removes a member: one rotation by the point, the removed member is cut off, the box still reads', async () => {
    relay = await startJourneyRelay();
    [A, B] = await Promise.all([
      // every node with its device log, as a shell composes it: without one a node has no membership lane, so it could
      // never answer a restored device's membership catch-up (the restore's hold waits for that answer)
      bootRealAgentNode('A', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: new EventLog({ initial: [], muted: [] }) } }),
      bootRealAgentNode('B', { agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } }),
    ]);
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await createCircle(A, { setId: (id) => { CIRCLE = id; }, name: 'Point sealed' });
    const joined = await joinExistingCircle(A, B, { groupId: CIRCLE, handle: 'bea' });
    expect(joined.joined?.ok, JSON.stringify(joined.joined)).toBe(true);
    await bindCircleAddresses([A, B], CIRCLE);
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));
    await sealCircleViaProducer({ admin: A, members: [B], groupId: CIRCLE });
    expect(await until(() => (B.keyEventStore.list(CIRCLE).length > 0 ? true : null), { timeout: 10000, step: 50 })).toBe(true);

    // the box, enrolled through the real offer: the phone (the existing device) claims the point
    const built = await A.agent.callSkill('household', 'buildEnrollOffer', {});
    expect(built.ok, JSON.stringify(built)).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('A2-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('A2', { agentOpts: { ...vaults, deviceLog: new EventLog({ initial: [], muted: [] }) } });   // as a shell composes it
    await connectNodesOverRelay([A2], { relayUrl: relay.url });
    await bindCircleAddresses([A2], CIRCLE);
    const consumed = await consumeEnrollOffer({
      agent: A2.agent, callSkill: (a, o, x) => A2.agent.callSkill(a, o, x),
      sendPeerMessage: (to, p, o) => A2.agent.sendPeerMessage(to, p, o), storage,
    });
    expect(consumed.circles?.find((c) => c.circleId === CIRCLE)?.ok, JSON.stringify(consumed)).toBe(true);
    const phoneId = A.agent.persona('default').enrolledDevice?.deviceId;
    expect(await until(() => (A.agent.spinePointClaim()?.deviceId === phoneId ? true : null), { timeout: 15000, step: 200 })).toBe(true);
    await A2.agent.spinePoint?.requestFromSiblings?.();
    expect(await until(() => (A2.agent.spinePointClaim()?.deviceId === phoneId ? true : null), { timeout: 15000, step: 200 }), 'the box does not know the point').toBe(true);

    // the box removes Bea — what it signs on the key lane itself is counted
    let boxKeyAppends = 0;
    const keyRail = A2.agent.keyRail;
    const origAppend = keyRail.append.bind(keyRail);
    keyRail.append = async (...x) => { boxKeyAppends += 1; return origAppend(...x); };
    const versionsOnA = () => A.keyEventStore.list(CIRCLE).map((e) => e.version);
    const before = Math.max(...versionsOnA());
    const r = await A2.agent.callSkill('pinboard', 'removeMember', { groupId: CIRCLE, memberWebid: B.pubKey });
    expect(r?.error ?? null, JSON.stringify(r)).toBeNull();
    expect(await until(() => (Math.max(...versionsOnA()) > before ? true : null), { timeout: 20000, step: 200 }),
      'the point never rotated the key').toBe(true);
    keyRail.append = origAppend;
    expect(boxKeyAppends, 'the box wrote on the key lane itself').toBe(0);

    // what is sealed next: Bea cannot open it; the box can (a full device of the person)
    const env = await postSealed({ admin: A, members: [A2], groupId: CIRCLE, text: 'na het verwijderen' });
    expect(() => readSealed(B, env, CIRCLE), 'the removed member opened what came after').toThrow();
    const opened = await until(() => { try { return readSealed(A2, env, CIRCLE) === 'na het verwijderen' ? true : null; } catch { return null; } }, { timeout: 15000, step: 200 });
    expect(opened, 'the box cannot read what its own person sealed').toBe(true);
  }, 240_000);

  it('a revoke CEREMONY on the box (not the point) in a sealed circle: the point bans + rotates — the revoked device reads nothing new', async () => {
    const { Bootstrap, deriveDeviceSeed, deriveCircleAddress, ownCircleAddressAnnouncementFromSeed } = await import('@onderling/core');
    const { sealingPublicKeyFromNetworkKey } = await import('@onderling/pod-client');
    const { keyEventsFromRail } = await import('../src/v2/keyRail.js');
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    // a lost device of Anna's, from before the switch: its own address on her row, and its key a recipient
    const lostId = 'd-' + 'a'.repeat(32);
    const lostSeed = deriveDeviceSeed(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), lostId);
    const lostAddr = deriveCircleAddress(lostSeed, CIRCLE);
    const ann = ownCircleAddressAnnouncementFromSeed({ derivationSeed: lostSeed, circleId: CIRCLE, memberWebid: A.pubKey });
    await A.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: CIRCLE, ...ann });
    await A.circleControlAgentRouter.grantRecipient({ groupId: CIRCLE, publicKey: sealingPublicKeyFromNetworkKey(lostAddr), ownerWebId: A.pubKey });   // the announce handler names the owner
    const lostKey = sealingPublicKeyFromNetworkKey(lostAddr);
    const { foldKeyEvents, readKeyChain, currentGroupKey, makeOpener } = await import('@onderling/pod-client');
    // the CURRENT recipients, as the key fold reads the phone's key lane (a grant adds to a version; a rotation moves on)
    const latestRecipients = async () => foldKeyEvents(await keyEventsFromRail(A.agent.keyRail, CIRCLE), { groupId: CIRCLE })?.recipients ?? [];
    expect(await until(async () => ((await latestRecipients()).includes(lostKey) ? true : null), { timeout: 15000, step: 200 }), 'the lost key was never a recipient').toBe(true);

    let boxKeyAppends = 0;
    const keyRail = A2.agent.keyRail;
    const origAppend = keyRail.append.bind(keyRail);
    keyRail.append = async (...x) => { boxKeyAppends += 1; return origAppend(...x); };
    // the forced order: a key statement from the address the box is about to retire waits until the box folded that
    // retirement (the order a slow relay or a late carry gives)
    const boxOld = A2.agent.circleAddressFor(CIRCLE);
    const boxRetired = async () => (((await A2.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [])
      .find((m) => m.webid === A2.pubKey)?.retiredAddresses ?? []).some((x) => (x?.address ?? x) === boxOld);
    const boxIngest = A2.agent.keyRail.ingest;
    let heldBack = 0;
    if (retirementFirst) {
      A2.agent.keyRail.ingest = async (cid, st) => {
        if (st?.body?.author === boxOld && !(await boxRetired())) {
          heldBack += 1;
          await until(async () => ((await boxRetired()) ? true : null), { timeout: 30000, step: 100 });
        }
        return boxIngest(cid, st);
      };
    }
    const r = await A2.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: lostId, circleIds: [CIRCLE] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(await until(async () => ((await latestRecipients()).includes(lostKey) ? null : true), { timeout: 20000, step: 200 }),
      'the point never rotated past the revoked device\'s key').toBe(true);
    keyRail.append = origAppend;
    expect(boxKeyAppends, 'the box wrote on the key lane itself').toBe(0);
    // the box holds every key version the point holds, the ones its old address signed among them
    const versions = async (node) => (await keyEventsFromRail(node.agent.keyRail, CIRCLE)).map((e) => `v${e.version}:${String(e.sealed).slice(-12)}`).sort().join(',');
    expect(await until(async () => ((await versions(A2)) === (await versions(A)) ? true : null), { timeout: 20000, step: 200 }),
      `the box holds ${await versions(A2)}, the point ${await versions(A)}`).toBe(true);
    A2.agent.keyRail.ingest = boxIngest;
    if (retirementFirst) expect(heldBack, 'the forced order held nothing back: it tested the usual order').toBeGreaterThan(0);
    // the point took the next root too: from its move until the rotation to its new address it holds no key, and the app
    // seals nothing (sealHold.js). The helper below asks no hold, so it waits for the key itself
    expect(await until(() => { try { return currentGroupKey(readKeyChain(A.keyEventStore.list(CIRCLE), { groupId: CIRCLE, opener: makeOpener(A.agent.circleSealingKeyPairFor(CIRCLE).privateKey) })) ? true : null; } catch { return null; } }, { timeout: 20000, step: 50 }),
      'the point never got a key for the address it moved to').toBe(true);
    // what comes next is sealed to the survivors — the box (the person) among them
    const env = await postSealed({ admin: A, members: [A2], groupId: CIRCLE, text: 'na de intrekking' });
    const opened = await until(() => { try { return readSealed(A2, env, CIRCLE) === 'na de intrekking' ? true : null; } catch { return null; } }, { timeout: 15000, step: 200 });
    // on a red, the box's key chain says why (a refused key statement prints nothing): the versions it holds, and the
    // verdict its own key lane gives each key statement the phone holds and it lacks (not delivered, or refused, and why)
    const boxKeyChain = async () => {
      try {
        const held = await keyEventsFromRail(A2.agent.keyRail, CIRCLE);
        const fold = foldKeyEvents(held, { groupId: CIRCLE });
        const versions = fold ? [fold.version, ...(fold.history ?? []).map((h) => h.version)] : [];
        const hashOf = (st) => st?.body?.hash ?? st?.hash ?? null;
        const boxHas = new Set((A2.agent.keyRail.storedStatements(CIRCLE) ?? []).map(hashOf));
        const lacks = (A.agent.keyRail.storedStatements(CIRCLE) ?? []).filter((st) => !boxHas.has(hashOf(st)));
        const row = (await A2.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members?.find((m) => m.webid === A2.pubKey) ?? null;
        const retired = new Set((row?.retiredAddresses ?? []).map((x) => x?.address ?? x));
        const verdicts = [];
        for (const st of lacks) {
          let v;
          try { v = await A2.agent.keyRail.verify(CIRCLE, st); } catch (err) { v = { ok: false, reason: `threw: ${err?.message ?? err}` }; }
          const by = String(st?.body?.author ?? '?');
          verdicts.push(`${st?.body?.kind ?? '?'} by ${by.slice(0, 8)}${retired.has(by) ? ' (an address the box retired)' : ''}: ${v?.ok ? 'not delivered (the box would take it)' : `refused, ${v?.reason}`}`);
        }
        return `the box's key chain: versions ${JSON.stringify(versions)} from ${held.length} event(s); the phone's ${lacks.length} key statement(s) the box lacks: ${verdicts.join('; ') || 'none'}`;
      } catch (err) { return `the box's key chain could not be read: ${err?.message ?? err}`; }
    };
    expect(opened, `the box cannot read after its own ceremony — the phone at ${String(A.agent.circleAddressFor(CIRCLE)).slice(0, 8)}, the box at ${String(A2.agent.circleAddressFor(CIRCLE)).slice(0, 8)}; re-key ${JSON.stringify(r?.rekey)}; ${opened ? '' : await boxKeyChain()}`).toBe(true);
    // …and the claim itself: the REVOKED device's own key opens nothing that came after
    const { sealingKeyPairFromNetworkKey, openAcrossKeyChain, open } = await import('@onderling/pod-client');
    const { deriveCircleSeed, b64encode } = await import('@onderling/core');
    const lostPriv = sealingKeyPairFromNetworkKey(b64encode(deriveCircleSeed(lostSeed, CIRCLE))).privateKey;
    let lostChain = [];
    try { lostChain = readKeyChain(await keyEventsFromRail(A.agent.keyRail, CIRCLE), { groupId: CIRCLE, opener: (sealed) => open(sealed, lostPriv) }); } catch { lostChain = []; }
    let leaked = null;
    try { leaked = openAcrossKeyChain(env, lostChain); } catch { leaked = null; }
    expect(leaked, 'the revoked device\'s key opened a message sealed after the ceremony').not.toBe('na de intrekking');
  }, 120_000);
});
