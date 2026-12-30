/**
 * ONLY A FOLDED JOIN MAKES A MEMBER. An address announcement says where somebody can be reached, and any member may pass
 * one on; it never puts anybody on a circle's roster, into who may speak there, or into the audience of its key. The
 * address is kept until the join folds, so a real newcomer is reachable from then on, and it counts only when it is
 * shown to be theirs. The same for somebody who was in and is out: what is announced for them meanwhile is kept apart
 * from the row of their first join, and is not theirs when they are let in again.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterEach } from 'vitest';
import { circleAddressAnnouncement, deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { unwrapGroupKey } from '@onderling/pod-client';
import { asAdversary } from './support/adversaryNode.js';
import { MEMBERSHIP_BROADCAST, rosterBindingVerifier, membershipBindingVerifier } from '../src/v2/membershipRail.js';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, sealCircleViaProducer, bindCircleAddresses,
  readRoster, until, teardown,
} from './support/pairRealAgents.js';
import { removeCircleMember } from '../src/v2/circleMembershipHygiene.js';

let relay = null; let nodes = [];
afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.stop?.(); relay = null; });

const settle = (ms) => new Promise((r) => { setTimeout(r, ms); });
const rowOf = async (at, groupId, who) => (await readRoster(at, groupId)).find((m) => m.webid === who.pubKey) ?? null;
const addressesOf = (row) => [row?.circleAddress, ...(row?.circleAddresses ?? []).map((x) => x?.address ?? x)].filter(Boolean);
/** What `who` would announce: their own address in the circle, proven by its key. */
const ownOf = (who, groupId) => {
  const circleAddress = who.agent.circleAddressFor(groupId);
  return circleAddressAnnouncement({ circleId: groupId, memberWebid: who.pubKey, circleAddress, circleAddressProof: who.agent.signCircleLink(groupId, groupId, circleAddress, who.pubKey) });
};
const announce = (from, groupId, one) => from.agent.callSkill('pinboard', 'broadcastCircleAddresses', { groupId, circleId: groupId, announcements: [one] });

/** Ann's circle with Bob in it; Cas is connected and in nothing. With the device log, as every shell runs. */
async function start() {
  relay = await startJourneyRelay();
  const [ann, bob, cas] = await Promise.all(['ann', 'bob', 'cas'].map((n) => bootRealAgentNode(n, { itemsLane: true })));
  nodes = [ann, bob, cas];
  await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  const { groupId } = await createCircle(ann, { name: 'Fold' });
  await joinExistingCircle(ann, bob, { groupId, handle: 'bob' });
  await bindCircleAddresses([ann, bob], groupId);
  await until(async () => ((await rowOf(bob, groupId, ann)) ? true : null), { timeout: 15_000, step: 200 });
  return { ann, bob, cas, groupId };
}

describe('only a folded join makes a member', () => {
  it('a member announces somebody who never joined: no row, no voice, no key', async () => {
    const { ann, bob, cas, groupId } = await start();
    const producer = await sealCircleViaProducer({ admin: ann, members: [bob], groupId });
    const sent = await announce(bob, groupId, ownOf(cas, groupId));
    expect(sent?.sent, 'the announcement reached nobody: the case proves nothing').toBe(1);
    await settle(5000);
    expect(await rowOf(ann, groupId, cas)).toBeNull();
    expect(await ann.agent.isMemberOf(groupId, cas.pubKey)).toBe(false);
    expect(await ann.agent.mayServeCircle(cas.agent.circleAddressFor(groupId), groupId)).toBe(false);
    const file = await producer.controlAgent.keyStore.read();
    expect(() => unwrapGroupKey(file, cas.agent.circleSealingKeyPairFor(groupId).privateKey)).toThrow();
  }, 120_000);

  it('an admin who is a plain member again signs somebody in by hand and announces them: no member gets a row', async () => {
    const { ann, bob, cas, groupId } = await start();
    const roleAt = async (at) => (await rowOf(at, groupId, bob))?.role;
    for (const role of ['admin', 'member']) {
      expect((await ann.agent.callSkill('pinboard', 'setMemberRole', { groupId, memberWebid: bob.pubKey, role }))?.error ?? null).toBeNull();
      expect(await until(async () => ((await roleAt(bob)) === role ? true : null), { timeout: 20_000, step: 200 }), `Bob never read he is ${role}`).toBe(true);
    }
    const one = ownOf(cas, groupId);
    const { statement } = await asAdversary(bob).adversary.writeOnLane({
      circleId: groupId, rail: bob.agent.membershipRail, subtype: MEMBERSHIP_BROADCAST, kind: 'join', subject: cas.pubKey,
      payload: { at: Date.now(), joinPair: cas.agent.joinPairFor(groupId), circleAddress: one.circleAddress }, to: [ann.agent.circleAddressFor(groupId)],
    });
    expect(await until(() => (ann.agent.membershipRail.storedStatements(groupId).some((s) => s?.body?.hash === statement.body.hash) ? true : null), { timeout: 15_000, step: 200 }),
      'the join never reached Ann: the case proves nothing').toBe(true);
    expect((await announce(bob, groupId, one))?.sent).toBe(1);
    await settle(4000);
    expect(await rowOf(ann, groupId, cas)).toBeNull();
  }, 120_000);

  it('announced first, joined after: the address was kept, and they are reachable once the join folds', async () => {
    const { ann, bob, cas, groupId } = await start();
    const real = cas.agent.circleAddressFor(groupId);
    expect((await announce(ann, groupId, ownOf(cas, groupId)))?.sent).toBe(1);
    await settle(3000);
    expect(await rowOf(bob, groupId, cas)).toBeNull();
    // nobody tells Bob of Cas's address again: what he has is what he kept
    for (const n of [ann, cas]) {
      const call = n.agent.callSkill;
      n.agent.callSkill = (app, op, args, ...rest) => (op === 'broadcastCircleAddresses' && args?.announcements?.some((x) => x.memberWebid === cas.pubKey)
        ? Promise.resolve({ sent: 0, errors: [] }) : call(app, op, args, ...rest));
    }
    expect((await joinExistingCircle(ann, cas, { groupId, handle: 'cas' })).joined?.ok).toBe(true);
    const row = await until(async () => rowOf(bob, groupId, cas), { timeout: 20_000, step: 200 });
    expect(row?.circleAddress).toBe(real);
    expect(await until(async () => ((await bob.agent.mayServeCircle(real, groupId)) ? true : null), { timeout: 10_000, step: 200 })).toBe(true);
    await until(async () => ((await rowOf(cas, groupId, bob))?.circleAddress ? true : null), { timeout: 10_000, step: 200 });
    const out = await bob.agent.sendPeerMessage(real, { subtype: 'circle-address-announce', circleId: groupId, announcements: [ownOf(bob, groupId)] }, { circleId: groupId });
    expect(out?.held, `held, not delivered: ${out?.reason}`).not.toBe(true);
  }, 120_000);

  it('an address planted for somebody before they join is not on their row after it', async () => {
    const { ann, bob, cas, groupId } = await start();
    const seed = new Uint8Array(32).fill(9);
    const planted = deriveCircleAddress(seed, groupId);
    const one = circleAddressAnnouncement({ circleId: groupId, memberWebid: cas.pubKey, circleAddress: planted, circleAddressProof: signCircleLinkFromSeed(seed, groupId, groupId, planted, cas.pubKey) });
    expect((await announce(ann, groupId, one))?.sent).toBe(1);
    await settle(3000);
    expect((await joinExistingCircle(ann, cas, { groupId, handle: 'cas' })).joined?.ok).toBe(true);
    const real = cas.agent.circleAddressFor(groupId);
    const row = await until(async () => { const r = await rowOf(bob, groupId, cas); return addressesOf(r).includes(real) ? r : null; }, { timeout: 20_000, step: 200 });
    expect(addressesOf(row), 'the planted address is on the newcomer\'s row').not.toContain(planted);
    expect(row.circleAddress).toBe(real);

    // and its key does not sign for them, on the content lanes or on the membership lane itself
    const callSkill = (...x) => bob.agent.callSkill(...x);
    for (const [lane, binds] of [['content', rosterBindingVerifier(callSkill)], ['membership', membershipBindingVerifier(callSkill)]]) {
      const asCas = (author) => binds({ author, ref: cas.pubKey, circleId: groupId, kind: 'address', subject: cas.pubKey, payload: {} });
      expect(await asCas(real), `${lane}: their own address signs for them`).toBe(true);
      expect(await asCas(planted), `${lane}: the planted key signs as the newcomer`).toBe(false);
    }
  }, 120_000);

  it('an address planted for somebody who is out is not on their row when they are let in again', async () => {
    const { ann, bob, cas, groupId } = await start();
    expect((await joinExistingCircle(ann, cas, { groupId, handle: 'cas' })).joined?.ok).toBe(true);
    await bindCircleAddresses([ann, bob, cas], groupId);
    expect(await until(async () => ((await rowOf(bob, groupId, cas)) ? true : null), { timeout: 15_000, step: 200 })).toBe(true);
    const out = await removeCircleMember({ agent: ann.agent, circleId: groupId, memberWebid: cas.pubKey });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    for (const n of [ann, bob]) expect(await until(async () => ((await rowOf(n, groupId, cas)) ? null : true), { timeout: 15_000, step: 200 }), 'still in').toBe(true);
    // Bob, a plain member, announces an address he made himself, in the name of Cas, who is out
    const seed = new Uint8Array(32).fill(9);
    const planted = deriveCircleAddress(seed, groupId);
    const one = circleAddressAnnouncement({ circleId: groupId, memberWebid: cas.pubKey, circleAddress: planted, circleAddressProof: signCircleLinkFromSeed(seed, groupId, groupId, planted, cas.pubKey) });
    expect((await announce(bob, groupId, one))?.sent).toBeGreaterThan(0);
    await settle(3000);
    expect((await ann.agent.callSkill('pinboard', 'rotateMyGroupCode', { groupId }))?.code).toBeTruthy();
    expect((await joinExistingCircle(ann, cas, { groupId, handle: 'cas' })).joined?.ok, 'not let in again: this proves nothing').toBe(true);
    const real = cas.agent.circleAddressFor(groupId);
    const row = await until(async () => { const r = await rowOf(ann, groupId, cas); return addressesOf(r).includes(real) ? r : null; }, { timeout: 20_000, step: 200 });
    expect(addressesOf(row), 'the planted address is on the row of the one let in again').not.toContain(planted);
    expect(await ann.agent.mayServeCircle(planted, groupId), 'the planted address is served the circle').toBe(false);
    const callSkill = (...x) => ann.agent.callSkill(...x);
    for (const [lane, binds] of [['content', rosterBindingVerifier(callSkill)], ['membership', membershipBindingVerifier(callSkill)]]) {
      const asCas = (author) => binds({ author, ref: cas.pubKey, circleId: groupId, kind: 'address', subject: cas.pubKey, payload: {} });
      expect(await asCas(real), `${lane}: their own address signs for them`).toBe(true);
      expect(await asCas(planted), `${lane}: the planted key signs as the one let in again`).toBe(false);
    }
  }, 150_000);
});
