/**
 * A NAME CHOSEN FOR ONE CIRCLE FOLLOWS THE PERSON'S OTHER DEVICES (Frits 2026-11-30: one persona name everywhere,
 * another only by choice; Fable's review of the mask). Read before this test: the own-devices entry carried
 * `{id, handle, address, relays, sight}` and nothing of the mask, so a second device held the circle unmasked and its
 * next rename said the persona's names there.
 *
 * The enrol corridor's arrangement (as `leaveFollowsSiblings`): B founds X and Z, A joins both as Anna (the harness's
 * programmatic join keeps the persona's name), then chooses "Masker" for X only, and A2 is enrolled from A's offer.
 * Asserted:
 *   (1) A2's record for X holds the mask (the offer's entry carries it into the consume's first write);
 *   (2) a rename on A2 signs no persona name into X: nothing A2 signs for itself there after the rename names Anna;
 *   (3) a CLEAR on A (a newer mark with no name) reaches A2, whose record for X then hears the persona's name again.
 * Nothing simulated below the harness: real agents, the real consume, the real carry.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { InternalTransport } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import {
  bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown,
} from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';
import { EventLog } from '../../src/eventLog.js';

let X; let Z;   // Z: the circle the devices share, the carry's road
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const recordOf = async (n, cid) => {
  const props = await n.agent.callSkill('agents', 'getProfileProperties', { id: 'default' });
  const map = props?.properties?.circleMemberships?.value ?? props?.properties?.circleMemberships ?? {};
  return map?.[cid] ?? null;
};
const saidBy = (n, cid, subject) => n.agent.membershipRail.storedStatements(cid)
  .filter((s) => s?.body?.kind === 'member-props' && s?.body?.subject === subject).map((s) => s.body);

describe('a name chosen for one circle follows the person\'s other devices', () => {
  let B; let A; let A2; let bus;
  afterAll(async () => { await teardown(B, A, A2); });

  it('the enrolled device holds the mask, its rename says no persona name there, and a clear follows', async () => {
    [B, A] = await Promise.all([
      bootRealAgentNode('B', { itemsLane: true }),
      bootRealAgentNode('A', { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() } }),
    ]);
    bus = await connectNodesOverBus([B, A]);
    await A.agent.callSkill('pinboard', 'setMyHandle', { handle: 'Anna' });
    ({ groupId: X } = await createCircle(B, { name: 'X' }));
    ({ groupId: Z } = await createCircle(B, { name: 'Z' }));
    for (const cid of [X, Z]) {
      const j = await joinExistingCircle(B, A, { groupId: cid, handle: 'Anna' });
      expect(j.joined?.ok, JSON.stringify(j.joined)).toBe(true);
      await bindCircleAddresses([B, A], cid);
      await Promise.all([B, A].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: cid })));
      for (const stmt of B.agent.membershipRail.storedStatements(cid)) await A.agent.membershipRail.ingest(cid, stmt);
    }
    // the join wizard's write for a masked join: the circle's record with the chosen name (a dated mark)
    const address = A.agent.circleAddressFor(X);
    const masked = await A.agent.callSkill('agents', 'setProfileCircleMembership', {
      id: 'default', circleId: X, handle: 'Masker', address, chosenName: { handle: 'Masker', at: Date.now() },
    });
    expect(masked?.ok, JSON.stringify(masked)).toBe(true);

    // the second device — enrolled from A's offer, in both circles
    const built = await A.agent.callSkill('household', 'buildEnrollOffer', { relayUrl: 'ws://relay.example' });
    expect(built.ok, JSON.stringify(built)).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('A2-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'tablet' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('A2', { itemsLane: true, agentOpts: { ...vaults, deviceLog: new EventLog({ initial: [], muted: [] }) } });
    const tx = new InternalTransport(bus, A2.pubKey);
    await A2.agent.sa.addSecureTransport('relay', tx);
    A2._busTransport = tx;
    await bindCircleAddresses([A2], X, Z);
    const consume = () => consumeEnrollOffer({
      agent: A2.agent, callSkill: (app, op, args) => A2.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => A2.agent.sendPeerMessage(to, payload, opts), storage,
    });
    let consumed = await consume();
    if (!consumed.cleared) consumed = await consume();
    expect(consumed.cleared, JSON.stringify(consumed)).toBe(true);

    // (1) the enrolled device's record holds the mask
    const onA2 = await until(async () => ((await recordOf(A2, X))?.chosenName?.handle === 'Masker' ? true : null), { timeout: 15000, step: 250 });
    expect(onA2, `A2's record for X: ${JSON.stringify(await recordOf(A2, X))}`).toBe(true);

    // (2) a rename on A2 signs no persona name into X. Both devices sign as the one persona, so A's own history in X
    // (its join, "Anna") reaches A2 by sync, possibly late: wait until A2 holds all of it, or that old join statement
    // reads as something the rename signed (seen under load, 2 runs in 6). And what is new is told by hash, not by
    // position: the stored list is not in arrival order (1 run in 12 still put the old join last).
    const hashesOf = (n) => new Set(saidBy(n, X, A2.pubKey).map((b) => b.hash));
    const caughtUp = await until(async () => {
      const held = hashesOf(A2);
      return [...hashesOf(A)].every((h) => held.has(h)) ? true : null;
    }, { timeout: 15000, step: 100 });
    expect(caughtUp, 'A2 never held A\'s own history in X').toBe(true);
    const before = hashesOf(A2);
    await A2.agent.callSkill('pinboard', 'setMyDisplayName', { displayName: 'Anna de Vries' });
    await new Promise((r) => { setTimeout(r, 2500); });
    const inX = saidBy(A2, X, A2.pubKey).filter((b) => !before.has(b.hash));
    expect(JSON.stringify(inX), `what A2 holds for itself in X: ${JSON.stringify(inX)}`).not.toMatch(/Anna/);
    const inZ = await until(async () => (JSON.stringify(saidBy(A2, Z, A2.pubKey)).includes('Anna de Vries') ? true : null), { timeout: 10000, step: 250 });
    expect(inZ, 'the rename reached the circle without a mask').toBe(true);

    // (3) a clear on A follows to A2
    const known = await until(async () => ((await A.agent.ownDeviceAddressesOf('default')).includes(A2.agent.ownDeviceAddress('default')) ? true : null), { timeout: 15000, step: 100 });
    expect(known, 'the phone never learned the enrolled device in its device map').toBe(true);
    const cleared = await A.agent.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: X, chosenName: { handle: null, at: Date.now() } });
    expect(cleared?.ok, JSON.stringify(cleared)).toBe(true);
    const clearedOnA2 = await until(async () => ((await recordOf(A2, X))?.chosenName?.handle === null ? true : null), { timeout: 20000, step: 250 });
    expect(clearedOnA2, `A2's record for X after the clear: ${JSON.stringify(await recordOf(A2, X))}`).toBe(true);
  }, 300_000);
});
