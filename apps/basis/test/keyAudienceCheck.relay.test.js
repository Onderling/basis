/**
 * THE KEY'S AUDIENCE FOLLOWS THE MEMBERSHIP, on real agents. The key owner's round takes out a holder whom THIS device
 * granted and the membership lane now places OUT, when the removal never reached the key file:
 *   - a removed member whose rotation was lost (the removal went through while the producer was not there) → revoked;
 *   - a removed member's DEVICE (enrolled with its owner named) → revoked, together with any other holder who is out;
 *   - a member who is in keeps the key; a key nobody granted here stays and is counted;
 *   - a holder ANOTHER instance granted (no note on this device) is kept and counted: naming it needs a link proof that
 *     binds the person (its own row);
 *   - a joiner presenting an address whose key is already in the file gets no note, so nothing is revoked for them.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { unwrapGroupKey, generateKeypair } from '@onderling/pod-client';
import {
  bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, sealCircleViaProducer, memberSealingPubKey, teardown, until,
} from './support/pairRealAgents.js';
import { Bootstrap, deriveCircleAddress, deriveDeviceSeed } from '@onderling/core';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { runKeyAudienceCheck } from '../src/v2/keyAudienceCheck.js';

let GID;
const opensWith = (res, priv) => { try { unwrapGroupKey(res, priv); return true; } catch { return false; } };

describe('the key audience follows the membership', () => {
  let A; let B; let C;
  afterAll(async () => { await teardown(A, B, C); });

  it('a lost removal and the removed member\'s device are taken out together; a member keeps the key; an unnoted key stays', async () => {
    [A, B, C] = await Promise.all([bootRealAgentNode('A'), bootRealAgentNode('B'), bootRealAgentNode('C')]);
    await connectNodesOverBus([A, B, C]);
    await createCircle(A, { setId: (id) => { GID = id; }, name: 'Audience' });
    await joinExistingCircle(A, B, { groupId: GID, handle: 'bee' });
    await joinExistingCircle(A, C, { groupId: GID, handle: 'cee' });
    const producer = await sealCircleViaProducer({ admin: A, members: [B, C], groupId: GID });
    const call = (app, op, args) => A.agent.callSkill(app, op, args);
    const file = () => producer.controlAgent.keyStore.read();
    const opens = async (node) => opensWith(await file(), node.agent.circleSealingKeyPairFor(GID).privateKey);
    // C's key reaches the file by one of two grants racing: this admission, or the enrolment of C's own circle address
    // its announce asks for (owner named). The one that wrote notes the holder, after its write: wait for that note.
    const noted = await until(() => producer.keyHolders.of(memberSealingPubKey(C, GID)), { timeout: 10_000, step: 50 });
    expect(noted, 'this device noted whom it granted C\'s key for').toBe(C.pubKey);

    // a device of C, enrolled with its owner named (the announce handler's call)
    const device = generateKeypair();
    await A.circleControlAgentRouter.grantRecipient({ groupId: GID, publicKey: device.publicKey, ownerWebId: C.pubKey });
    expect((await file()).recipients).toContain(device.publicKey);

    // the removal is LOST: C is out on the lane, the key file never rotated (the producer was not there)
    A.circlePods.delete(GID);
    const res = await call('pinboard', 'removeMember', { groupId: GID, memberWebid: C.pubKey });
    expect(res?.error, `removeMember refused: ${res?.error}`).toBeFalsy();
    A.circlePods.set(GID, producer);
    expect(await opens(C), 'the lost removal left C in the key file').toBe(true);

    const r1 = await runKeyAudienceCheck({ circleId: GID, producer, callSkill: call });
    const r2 = await runKeyAudienceCheck({ circleId: GID, producer, callSkill: call });
    expect([r1.revoked, r2.revoked], 'one rotation took both').toEqual([1, 0]);
    expect(await opens(C), 'C is out of the key').toBe(false);
    expect((await file()).recipients, 'C\'s device is out of the key').not.toContain(device.publicKey);
    expect(await opens(B), 'B keeps the key').toBe(true);
    expect(await opens(A), 'the founder keeps the key').toBe(true);

    // a key nobody granted here stays, and is counted
    const stranger = generateKeypair();
    await producer.controlAgent.grantRecipient({ publicKey: stranger.publicKey });
    const r3 = await runKeyAudienceCheck({ circleId: GID, producer, callSkill: call });
    expect(r3.revoked).toBe(0);
    expect(r3.counts.unmapped).toBe(1);
    expect((await file()).recipients).toContain(stranger.publicKey);
  }, 120_000);

  it('a holder another instance granted (no note here) is kept and counted by the round, even once a removal that never reached the key put them out', async () => {
    const { groupId: GID2 } = await createCircle(A, { name: 'Audience two' });
    const sealed = await sealCircleViaProducer({ admin: A, members: [], groupId: GID2 });
    A.circlePods.delete(GID2);
    await joinExistingCircle(A, B, { groupId: GID2, handle: 'bee' });
    // out of the router's reach until after the removal, so no round here notes her while she is in; a removal that finds
    // the producer takes the key on her row out itself
    await sealed.controlAgent.grantRecipient({ publicKey: memberSealingPubKey(B, GID2) });   // another instance's grant
    expect(sealed.keyHolders.of(memberSealingPubKey(B, GID2)), 'no note: this device did not grant it').toBeNull();
    const res = await A.agent.callSkill('pinboard', 'removeMember', { groupId: GID2, memberWebid: B.pubKey });
    expect(res?.error ?? null).toBeNull();
    A.circlePods.set(GID2, sealed);
    const r = await runKeyAudienceCheck({ circleId: GID2, producer: sealed, callSkill: (a, o, x) => A.agent.callSkill(a, o, x) });
    expect(r.revoked).toBe(0);
    expect(r.counts.unmapped).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it('a grant that finds the key already in the file leaves no note (a presented address of someone else)', async () => {
    const { groupId: GID3 } = await createCircle(A, { name: 'Audience three' });
    await joinExistingCircle(A, B, { groupId: GID3, handle: 'bee' });
    const sealed = await sealCircleViaProducer({ admin: A, members: [B], groupId: GID3 });
    const bKey = memberSealingPubKey(B, GID3);
    expect(sealed.keyHolders.of(bKey)).toBe(B.pubKey);
    // C presents B's address: the key is already a recipient, so nothing is written and the note stays B's
    await A.circleControlAgentRouter.addMember({ webId: C.pubKey, publicKey: bKey, role: 'member', groupId: GID3 });
    expect(sealed.keyHolders.of(bKey), 'the first note stands; the presenter gets none').toBe(B.pubKey);
  }, 120_000);

  // A member's device no longer writes the key file. After a LOST device the member signs only the address revoke: no
  // announce follows, so no key call reaches the owner's router. The revoke landing on the owner starts the round.
  it('a member revokes a lost device: the owner bans that device\'s key when the revoke lands, with no other key call', async () => {
    // nodes WITH a device log, as every shell hands one: the membership rail rides it, so a fanned revoke lands
    const [O, M] = await Promise.all([bootRealAgentNode('owner', { itemsLane: true }), bootRealAgentNode('member', { itemsLane: true })]);
    try {
      await connectNodesOverBus([O, M]);
      const { groupId: G } = await createCircle(O, { name: 'Audience lost' });
      await joinExistingCircle(O, M, { groupId: G, handle: 'em' });
      const sealed = await sealCircleViaProducer({ admin: O, members: [M], groupId: G });
      const file = () => sealed.controlAgent.keyStore.read();
      // M's lost device: its address in this circle derives from M's phrase and the device id, as the ceremony derives it
      const phrase = (await M.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
      expect(phrase, 'M holds its phrase').toBeTruthy();
      const deviceId = 'lost-device-of-m';
      const lostAddress = deriveCircleAddress(deriveDeviceSeed(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), deviceId), G);
      const lostKey = sealingPublicKeyFromNetworkKey(lostAddress);
      // while it was M's, the owner granted it with M named (the announce handler's call)
      await O.circleControlAgentRouter.grantRecipient({ groupId: G, publicKey: lostKey, ownerWebId: M.pubKey });
      expect((await file()).recipients).toContain(lostKey);
      expect(sealed.keyHolders.of(lostKey)).toBe(M.pubKey);

      // NO ANNOUNCE FOLLOWS (Fable's case): what reaches the owner is the revoke alone. The ceremony here also moves M to a
      // next address and announces it, and the owner's grant on that announce would start a round of its own, so the
      // owner hears no announce in this case; the revoke landing must start the round by itself.
      const route = O._routerRef.fn;
      const kindOf = (env) => { const p = env?.payload; return p?.subtype ?? p?.parts?.[0]?.data?.subtype ?? p?.data?.subtype ?? null; };
      O._routerRef.fn = (env) => (kindOf(env) === 'circle-address-announce' ? undefined : route(env));
      const versionBefore = (await file()).version;
      const r = await M.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId, circleIds: [G] });
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      expect(await until(async () => (!(await file()).recipients.includes(lostKey) ? true : null), { timeout: 20_000, step: 200 }),
        'the lost device still holds the key on the owner').toBe(true);
      expect(sealed.keyHolders.of(lostKey), 'its note went with it').toBeNull();
      // WHAT IS SEALED AFTER THE REVOKE, THE LOST DEVICE CANNOT OPEN: the group key moved to a new version (content sealed
      // from now on is under a key the lost device never had), and with the ban the history was re-sealed without it,
      // so its key is nowhere in the file: no version, current or older, is wrapped to it
      const after = await file();
      expect(after.version, 'the revoke left the group key where it was: content sealed after it opens on the lost device').toBeGreaterThan(versionBefore);
      expect(JSON.stringify(after), 'the lost device\'s key is still wrapped somewhere in the key file (a version, or the history)').not.toContain(lostKey);
      // (M's next address reaches the key when the owner hears its announce: the announce path, not this case)
      O._routerRef.fn = route;
    } finally { await teardown(O, M); }
  }, 120_000);
});
