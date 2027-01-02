/**
 * THE REPLACE CEREMONY — journeys 1 and 2 on real agents over one bus.
 *
 *   Anna (A) admins a SEALED no-pod circle with Bram (B). Her phone is gone; the new phone (A2) is
 *   enrolled with her phrase and announces itself. She runs the replace ceremony on A2.
 *
 *   Asserted: A's old address is retired on Bram's roster (the root-revealed statement bound there); the
 *   registry says so; A2 opens the message Bram received BEFORE the wipe through the history sidecar
 *   (absorbed from A's re-derived key — nobody re-keyed anything for it); A2, as admin, rotated the group
 *   key so Bram holds v2 and A (the old phone, journey 2's thief) does not; the ceremony is idempotent.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import {
  bootRealAgentNode, connectNodesOverRelay, bindCircleAddresses, pairCircle, sealCircleViaProducer, postSealed, readSealed, until, teardown,
} from './support/pairRealAgents.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { startJourneyRelay } from './support/testRelay.js';
import { makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { makeKeyPeerHandler, KEY_STATEMENT_BROADCAST, projectKeyEventsIntoStore, keyEventsFromRail } from '../src/v2/keyRail.js';
import { EventLog } from '../src/eventLog.js';
import { DEVICE_DELEGATIONS_KEY } from '@onderling/agent-registry';

let GROUP;
// THE BUS UNIT OF THE CEREMONY: this walk assembles the restored phone by hand over the in-process bus (no recovery-file
// roster, no address→key binding, no connection points), so it opts into the address fallback — the opt-in path. The
// production path, fallback off and a real restore over a relay, is walked in replaceAfterRestore.relay.test.js.
const OPT_IN_FALLBACK = { allowAddressFallback: true };
const rowFor = async (node, webid) => {
  const res = await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP });
  return (res?.members ?? []).find((m) => m.webid === webid) ?? null;
};
const logOpts = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });

describe('the replace ceremony — her phone is gone, the new one carries on', () => {
  let A; let B; let A2; let relay;
  afterAll(async () => { await teardown(A, B, A2); await relay?.close?.(); });

  it('retires the old phone everywhere, brings the sealed history along, and rotates the key past the old phone', async () => {
    [A, B] = await Promise.all([
      bootRealAgentNode('A', { agentOpts: { ...logOpts(), ...OPT_IN_FALLBACK } }),
      bootRealAgentNode('B', { agentOpts: { ...logOpts(), ...OPT_IN_FALLBACK } }),
    ]);
    // over a real relay, where per-circle addresses route (the in-memory bus hid the address fallback the ceremony leaned on)
    relay = await startJourneyRelay();
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { GROUP = id; }, name: 'Replace walk', handle: 'bram' });
    await bindCircleAddresses([A, B], GROUP);
    // B ingests membership statements through the production peer handler — the harness registers it
    // for every node that has the rail (since 2026-09-14); the hand-wiring that lived here is gone.

    // The circle is SEALED through the real producer; A seals a message B reads — the pre-wipe history.
    await sealCircleViaProducer({ admin: A, members: [B], groupId: GROUP });
    await until(() => B.keyEvents.length >= 1);
    const before = `voor de wissel ${Date.now().toString(36)}`;
    const beforeEnv = await postSealed({ admin: A, members: [B], groupId: GROUP, text: before });
    await until(() => B.sealedContent.length >= 1);
    expect(readSealed(B, beforeEnv, GROUP)).toBe(before);

    // A's own announcement lands on both rosters (production boot does this per circle; the harness
    // pairing skips boot). The ceremony binds to A's CEREMONY COMMITMENT, which B's row holds from the circle's creation.
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const own = ownAnnouncementFor({ agent: A.agent, circleId: GROUP });
    const recordOwn = async (node) => {
      const r = await node.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: GROUP, memberWebid: A.pubKey, ...own });
      expect(r?.ok).toBe(true);
    };
    for (const node of [A, B]) await recordOwn(node);
    expect((await rowFor(B, A.pubKey))?.ceremonyCommitment).toBe(A.agent.ceremonyCommitmentFor(GROUP));

    // ── The phone is gone. A NEW phone enrolls with her phrase (the built ceremony), reboots, announces. ──
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('A2-pre', { agentOpts: vaults });
    const enrolled = await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'nieuwe telefoon' });
    expect(enrolled.ok).toBe(true);
    await teardown(pre);
    // the person's address-fallback setting is OFF on the new phone, as it is by default: the ceremony must not lean on it
    A2 = await bootRealAgentNode('A2', { agentOpts: { ...vaults, ...logOpts(), allowAddressFallback: false } });
    await connectNodesOverRelay([A2], { relayUrl: relay.url });
    await bindCircleAddresses([A2], GROUP);
    expect(A2.pubKey, 'one person: the same webid').toBe(A.pubKey);
    const addrA = A.agent.circleAddressFor(GROUP);
    const addrA2 = A2.agent.circleAddressFor(GROUP);
    expect(addrA2).toBe(addrA);   // one address per persona per circle
    // the new phone's circle address bound on its transport, as a shell's presence step binds it on connect (until it is,
    // a send as that address waits — it is never sent as the device's main address instead)
    await bindCircleAddresses([A2], GROUP);
    const mine = ownAnnouncementFor({ agent: A2.agent, circleId: GROUP });
    for (const node of [A, B, A2]) {
      await node.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: GROUP, memberWebid: A.pubKey, ...mine });
    }
    // The new phone knows its circle (the registry came back from the pod or the recovery file — modelled by the membership record).
    await A2.agent.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: GROUP, handle: 'anna', address: addrA2, relays: [relay.url] });
    // …and holds the circle's key chain STATEMENTS (the key lane's catch-up brings them on re-open; the
    // harness performs that act explicitly by ingesting A's statements at A2's rail — it cannot OPEN them:
    // they are sealed to A's key, which is the point).
    // The circle's MEMBERSHIP trail reaches the new phone first (in production: the membership lane's
    // catch-up on re-open) — the old phone's proven address, then the statements it signed — so the key
    // lane can bind the admin's establish. Same explicit act as above, at A2's production rails.
    await recordOwn(A2);
    // the members' proven addresses, as the recovery file's roster snapshot hands a restored phone
    const bram = ownAnnouncementFor({ agent: B.agent, circleId: GROUP });
    await A2.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: GROUP, memberWebid: B.pubKey, ...bram });
    // …and binds every member's circle address to its key, as the shells do once a roster loads (feedHouseholdRoster)
    await bindCircleAddressKeysFor({ agent: A2.agent, circleId: GROUP });
    const onMembershipA2 = makeMembershipPeerHandler({ rail: A2.agent.membershipRail });
    for (const stmt of A.agent.membershipRail.storedStatements(GROUP)) {
      await onMembershipA2('A', { subtype: MEMBERSHIP_BROADCAST, circleId: GROUP, event: stmt });
    }
    const onKey = makeKeyPeerHandler({ rail: A2.agent.keyRail });
    for (const stmt of A.agent.keyRail.storedStatements(GROUP)) {
      await onKey('A', { subtype: KEY_STATEMENT_BROADCAST, circleId: GROUP, event: stmt });
    }
    expect(await A2.agent.historyKeyChainFor(GROUP), 'before the ceremony the sidecar is empty').toEqual([]);

    // ── THE CEREMONY, on the new phone. ──
    const r = await A2.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [GROUP] });
    expect(r.ok, r.error).toBe(true);
    expect(r.firstDeviceRetired, "the first phone is retired by derivation — its id derives from the root, so the new phone never needed its record").toBe(true);
    // what the old phone held is the persona's circle root, so the ceremony RE-KEYS: the persona moves to the next epoch
    // and presents a new address — the old one is retired, the group key rotated past it
    expect(r.rekey?.ok, JSON.stringify(r.rekey)).toBe(true);
    const addrNext = A2.agent.circleAddressFor(GROUP);
    expect(addrNext, 'the new phone still presents the address the lost phone holds').not.toBe(addrA);
    // JOURNEY 1 — sealed history opens on the new phone: what the old address could open was kept (the history sidecar)
    // before the switch, so the past reads as it did
    const { openAcrossKeyChain } = await import('@onderling/pod-client');
    expect(openAcrossKeyChain(beforeEnv, await A2.agent.historyKeyChainFor(GROUP)), 'the new phone reads what was sealed before it').toBe(before);

    // The member stays on Bram's roster — at the persona's NEW address; the old one is gone
    expect(await until(async () => { const row = await rowFor(B, A.pubKey); const set = [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean); return set.includes(addrNext) && !set.includes(addrA) ? true : null; }, { timeout: 15000, step: 100 }),
      `Bram's row did not move: old …${String(addrA).slice(-6)} new …${String(addrNext).slice(-6)} — Bram's row for Anna: ${JSON.stringify([(await rowFor(B, A.pubKey))?.circleAddress, ...((await rowFor(B, A.pubKey))?.circleAddresses ?? [])].filter(Boolean).map((a) => String(a).slice(-6)))}`).toBe(true);

    // THE WINDOW CLOSES (the stable point §7): what comes next is sealed past the old address, so the lost phone — which
    // holds only the old root — does not read it, and Bram does
    const after = `na de wissel ${Date.now().toString(36)}`;
    // the new phone took the point from the lost one, so it caught up before it granted itself and rotated: wait for that
    const { readKeyChain, currentGroupKey, makeOpener } = await import('@onderling/pod-client');
    const canSeal = await until(async () => {
      await projectKeyEventsIntoStore({ rail: A2.agent.keyRail, store: A2.keyEventStore, circleId: GROUP });
      try { return currentGroupKey(readKeyChain(A2.keyEventStore.list(GROUP), { groupId: GROUP, opener: makeOpener(A2.agent.circleSealingKeyPairFor(GROUP).privateKey) })) ? true : null; } catch { return null; }
    }, { timeout: 20000, step: 300 });
    expect(canSeal, `the new phone holds no key to seal with — closed: ${JSON.stringify(A2.agent.spineClosedCircles?.())}, waiting: ${JSON.stringify(await A2.agent.spineOutboxWaiting?.())}`).toBe(true);
    // the version it is sealed with: the one the new phone holds as current now
    const sealedAt = Math.max(...readKeyChain(A2.keyEventStore.list(GROUP), { groupId: GROUP, opener: makeOpener(A2.agent.circleSealingKeyPairFor(GROUP).privateKey) }).map((c) => c.version));
    const afterEnv = await postSealed({ admin: A2, members: [B, A], groupId: GROUP, text: after });
    await until(() => B.sealedContent.length >= 2);
    // the post and the rotation reach Bram by two roads, in either order: he reads it once he HOLDS that version (the app
    // holds a sealed post until then, sealHold.js); a wait for the post alone read it before the key, under load
    const held = await until(() => {
      try { return readKeyChain(B.keyEventStore.list(GROUP), { groupId: GROUP, opener: makeOpener(B.agent.circleSealingKeyPairFor(GROUP).privateKey) }).some((c) => c.version === sealedAt) ? true : null; } catch { return null; }
    }, { timeout: 30000, step: 200 });
    expect(held, `Bram holds the version the post is sealed with (v${sealedAt}); he holds ${JSON.stringify(B.keyEventStore.list(GROUP).map((e) => e.version))}`).toBe(true);
    expect(readSealed(B, afterEnv, GROUP), 'Bram reads what comes next').toBe(after);
    let lostRead = null; try { lostRead = readSealed(A, afterEnv, GROUP); } catch { lostRead = null; }
    expect(lostRead, 'the lost phone read what came after the re-key').not.toBe(after);

    // The wrong phrase is refused; running it again is harmless.
    const wrong = await A2.agent.callSkill('household', 'replaceDevice', { mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about' });
    expect(wrong.ok).toBe(false);
    const again = await A2.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [GROUP] });
    expect(again.ok).toBe(true);
  }, 120_000);
});
