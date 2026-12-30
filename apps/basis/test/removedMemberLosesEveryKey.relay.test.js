/**
 * A REMOVED MEMBER'S DEVICES ALL LOSE THE SEALED CIRCLE'S KEY, on real agents. A member holds it with each device they
 * announced; the removal takes every key this device granted for that person out in one rotation, a ban from the history
 * too. The grant notes, which say whose key is whose, go only after that write; when it never happened, the key
 * owner's audience round still finds them all, and takes them out together.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Bootstrap, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof, derivePersonKeySeed } from '@onderling/core';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import {
  bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, sealCircleViaProducer, memberSealingPubKey, teardown, until, bindCircleAddresses,
} from './support/pairRealAgents.js';
import { runKeyAudienceCheck } from '../src/v2/keyAudienceCheck.js';

describe('a removed member with more than one device', () => {
  let O; let M; let B; let G; let sealed; let theirs; let bea;

  beforeEach(async () => {
    [O, M, B] = await Promise.all(['owner', 'member', 'bea'].map((n) => bootRealAgentNode(n, { itemsLane: true })));
    await connectNodesOverBus([O, M, B]);
    ({ groupId: G } = await createCircle(O, { name: 'Every key' }));
    await joinExistingCircle(O, M, { groupId: G, handle: 'em' });
    await joinExistingCircle(O, B, { groupId: G, handle: 'bea' });
    await bindCircleAddresses([O, M, B], G);
    sealed = await sealCircleViaProducer({ admin: O, members: [M, B], groupId: G });
    const version = (await until(async () => (await rowOf())?.personKey ?? null, { timeout: 10_000, step: 100 })).version;
    const phrase = (await M.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const seed = derivePersonKeySeed(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), version);
    theirs = [memberSealingPubKey(M, G)];
    for (const n of [130, 131]) theirs.push(await announce(new Uint8Array(32).fill(n), { version, seed }));
    bea = memberSealingPubKey(B, G);
    expect(await held()).toBe(3);
  }, 60_000);
  afterEach(async () => { await teardown(O, M, B); });

  const file = () => sealed.controlAgent.keyStore.read();
  const held = async () => { const f = await file(); return theirs.filter((k) => f.recipients.includes(k)).length; };
  const rowOf = async () => (await O.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === M.pubKey);
  const round = () => runKeyAudienceCheck({ circleId: G, producer: sealed, callSkill: (a, o, x) => O.agent.callSkill(a, o, x) });
  const remove = (extra = {}) => O.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: M.pubKey, ...extra });
  /** One more device of M's, announced to the owner; its sealing key. */
  const announce = async (seed, personKey) => {
    const address = deriveCircleAddress(seed, G);
    await O._routerRef.fn({
      from: M.agent.circleAddressFor(G), to: O.agent.circleAddressFor(G), ts: Date.now(),
      payload: { subtype: 'circle-address-announce', circleId: G, msgId: `a-${address}`, ts: Date.now(), announcements: [{
        memberWebid: M.pubKey, circleId: G, circleAddress: address, circleAddressProof: signCircleLinkFromSeed(seed, G, G, address, M.pubKey), memberProof: signMemberProof(personKey, G, address, M.pubKey),
      }] },
    });
    return sealingPublicKeyFromNetworkKey(address);
  };

  for (const policy of ['graceful', 'ban']) {
    it(`${policy}: every device is out after the removal alone, in one rotation; the others keep the key`, async () => {
      const before = (await file()).version;
      const r = await remove({ policy });
      expect(r?.error ?? null, JSON.stringify(r)).toBeNull();
      expect(await until(async () => ((await held()) === 0 ? true : null), { timeout: 6_000, step: 100 }), `${await held()} of their 3 keys still in the file`).toBe(true);
      const f = await file();
      expect(f.version).toBe(before + 1);
      expect(f.recipients).toContain(bea);
      const past = f.history.flatMap((h) => h.recipients);
      expect(theirs.map((k) => past.includes(k)), policy === 'ban' ? 'the history is sealed again without them' : 'what they could read stays').toEqual(theirs.map(() => policy !== 'ban'));
      expect(theirs.map((k) => sealed.keyHolders.of(k)), 'no note left').toEqual([null, null, null]);
    }, 60_000);
  }

  it('a removal that never reached the key file: the next round takes all of them out together', async () => {
    O.circlePods.delete(G);
    expect((await remove())?.error ?? null).toBeNull();
    O.circlePods.set(G, sealed);
    expect(await held()).toBe(3);
    const before = (await file()).version;
    await round();
    expect(await held()).toBe(0);
    expect((await file()).version).toBe(before + 1);
    expect((await file()).recipients).toContain(bea);
  }, 60_000);

  it('a removal whose key write failed keeps the notes, so the next round still takes all of them out', async () => {
    const real = sealed.controlAgent.removeMember;
    sealed.controlAgent.removeMember = async () => { throw new Error('the key file could not be written'); };
    expect((await remove())?.error ?? null).toBeNull();
    sealed.controlAgent.removeMember = real;
    expect(await held()).toBe(3);
    expect(theirs.map((k) => sealed.keyHolders.of(k))).toEqual([M.pubKey, M.pubKey, M.pubKey]);
    await round();
    expect(await held()).toBe(0);
  }, 60_000);

  it('this device\'s member list does not hold them (a start without the seed): the removal still takes their keys out', async () => {
    await sealed.controlAgent.removeMember({ webId: M.pubKey });   // the list forgets them, as a fresh start does …
    for (const k of theirs) await O.circleControlAgentRouter.grantRecipient({ groupId: G, publicKey: k, ownerWebId: M.pubKey });   // … and the file holds them
    expect(await held()).toBe(3);
    await remove();
    expect(await until(async () => ((await held()) === 0 ? true : null), { timeout: 6_000, step: 100 })).toBe(true);
  }, 60_000);
});
