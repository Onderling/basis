/**
 * THE CREATION OF A CIRCLE PROVES ITSELF, and its word ages. A founder never joins, so a device let in by another admin
 * has nobody's statement for the founder's address: the creation carries the word of the founder's first person key over
 * it (creationProof.js). A lost device keeps that key, so once a later one is read the word is old. Each attack is tried
 * in both orders of arrival: no order may decide who speaks for the founder.
 *
 * The statements are the real ones, written by a founder who removes a device (the key changes, then the address); a
 * reader is a fresh device that takes them in as a catch-up does (what is refused is offered again).
 *
 * @vitest-environment node
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { setDeviceDelegation } from '@onderling/agent-registry';
import { circleIdentity, deriveCircleAddress, signCircleLinkFromSeed, signSpine } from '@onderling/core';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown } from './support/pairRealAgents.js';

let relay; let ann; let bob; let groupId;
let before;        // the lane as made: the creation, Bob's join
let after;         // …and after Ann removed a device: her second person key, then her new address
let thief;         // what a lost device of Ann's signs, made while the first person key was the current one
const nodes = [];
const vaults = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });
const boot = async (name, opts = {}) => { const n = await bootRealAgentNode(name, { itemsLane: true, ...opts }); nodes.push(n); return n; };
const laneOf = (node) => [...node.agent.membershipRail.storedStatements(groupId)].reverse().map(({ atSeq, ...st }) => st);
const ofKind = (lane, kind) => lane.filter((s) => s.body.kind === kind);

/** Statements in Ann's name from an address somebody made: a creation beside her pair, and an act after it. */
const inHerName = async (fill, wordFor) => {
  const seed = new Uint8Array(32).fill(fill);
  const address = deriveCircleAddress(seed, groupId);
  const identity = await circleIdentity(seed, groupId, new VaultMemory());
  const proof = signCircleLinkFromSeed(seed, groupId, groupId, address, ann.pubKey);
  const word = wordFor(address);
  const creation = signSpine(identity, {
    kind: 'create', circleId: groupId, subject: ann.pubKey, parent: null, deps: [],
    payload: { joinPair: ann.agent.joinPairFor(groupId), circleAddress: address, circleAddressProof: proof, ...(word ? { memberProof: word } : {}), authorRef: ann.pubKey },
  });
  const act = signSpine(identity, { kind: 'role', circleId: groupId, subject: bob.pubKey, parent: creation.body.hash, deps: [], payload: { role: 'admin', authorRef: ann.pubKey } });
  return { address, proof, creation, act };
};

/** A fresh device takes the statements in, in this order; what it refuses comes again until nothing new lands. */
const readerOf = async (name, statements, { announced = null } = {}) => {
  const r = await boot(name);
  if (announced) expect((await r.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId, memberWebid: ann.pubKey, circleAddress: announced.address, circleAddressProof: announced.proof }))?.ok).toBe(true);
  for (let news = true; news;) {
    news = false;
    for (const s of statements) { const t = await r.agent.membershipRail.ingest(groupId, s); if (t.ok && !t.existed) news = true; }
  }
  return r;
};
/** What counts there now: the hashes of the statements whose key is their author's. */
const counted = async (r) => new Set((await r.agent.membershipRail.readVerifiedBodies(groupId)).bodies.map((b) => b.hash));
const founderOn = async (r) => (await readRoster(r, groupId)).find((m) => m.webid === ann.pubKey) ?? null;
const bothOrders = (a, b) => [['first', [...a, ...b]], ['last', [...b, ...a]]];

beforeAll(async () => {
  relay = await startJourneyRelay();
  ann = await boot('ann', { agentOpts: vaults() });
  bob = await boot('bob');
  await connectNodesOverRelay([ann, bob], { relayUrl: relay.url });
  ({ groupId } = await createCircle(ann, { name: 'Made' }));
  await joinExistingCircle(ann, bob, { groupId, handle: 'bob' });
  await bindCircleAddresses([ann, bob], groupId);
  expect((await ann.agent.callSkill('pinboard', 'setMemberRole', { groupId, memberWebid: bob.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
  expect(await until(async () => ((await readRoster(bob, groupId)).find((m) => m.webid === bob.pubKey)?.role === 'admin' ? true : null), { timeout: 20_000, step: 200 })).toBe(true);
  before = laneOf(ann);
  thief = await inHerName(7, (address) => ann.agent.memberProofFor(groupId, address));

  // Ann removes a device with her phrase: her person key goes to version 2, then her address moves
  const mnemonic = (await ann.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  const v = vaults();
  const pre = await bootRealAgentNode('pre', { agentOpts: v });
  expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic, label: 'old' })).ok).toBe(true);
  await teardown(pre);
  const old = await boot('old', { agentOpts: v });
  const { record } = old.agent.persona('default').enrolledDevice;
  const registry = ann.agent.agentsRegistry();
  const entry = await registry.lookup('default');
  await registry.register({ ...entry, properties: setDeviceDelegation(entry.properties ?? {}, record.deviceId, record) });
  const r = await ann.agent.callSkill('household', 'revokeDevice', { mnemonic, deviceId: record.deviceId, circleIds: [groupId] });
  expect(r?.rekey?.ok, JSON.stringify(r)).toBe(true);
  after = laneOf(ann);
}, 240_000);
afterAll(async () => { await teardown(...nodes); await relay?.stop?.(); });

describe('the creation of a circle proves itself', () => {
  it('a member plants a key as the founder\'s: it signs nothing as them, before or after the creation is read', async () => {
    const planted = await inHerName(5, () => bob.agent.memberProofFor(groupId, 'x'));   // her pair copied, no word of hers
    for (const [when, order] of bothOrders([planted.creation, planted.act], before)) {
      const r = await readerOf(`planted-${when}`, order, { announced: planted });
      const is = await counted(r);
      expect(is.has(planted.creation.body.hash), `${when}: the copied creation counts`).toBe(false);
      expect(is.has(planted.act.body.hash), `${when}: the planted key acts as the founder`).toBe(false);
      for (const s of before) expect(is.has(s.body.hash), `${when}: her own ${s.body.kind}`).toBe(true);
      expect((await founderOn(r))?.circleAddress).toBe(ofKind(before, 'create')[0].body.author);
    }
  }, 120_000);

  it('a REMOVED device of the founder writes a second creation: nothing from that address counts once the new key is read', async () => {
    for (const [when, order] of bothOrders([thief.creation, thief.act], after)) {
      const r = await readerOf(`removed-${when}`, order);
      const is = await counted(r);
      expect(is.has(thief.creation.body.hash), `${when}: the second creation counts`).toBe(false);
      expect(is.has(thief.act.body.hash), `${when}: the removed device acts as the founder`).toBe(false);
      for (const s of before) expect(is.has(s.body.hash), `${when}: her own ${s.body.kind}`).toBe(true);
      expect(JSON.stringify(await founderOn(r)), `${when}: the removed device's address is on her row`).not.toContain(thief.address);
    }
  }, 120_000);

  it('a lost device that is NOT removed does the same: the row shows no address, her history still reads', async () => {
    for (const [when, order] of bothOrders([thief.creation], before)) {
      const r = await readerOf(`lost-${when}`, order);
      const row = await founderOn(r);
      expect(row, `${when}: the founder is gone`).toBeTruthy();
      expect(row.circleAddress ?? null, `${when}: one of two that disagree was picked`).toBeNull();
      const is = await counted(r);
      for (const s of before) expect(is.has(s.body.hash), `${when}: her own ${s.body.kind}`).toBe(true);
    }
  }, 120_000);

  it('a newcomer reads the founder\'s history after a key change, with and without an address change, in any order', async () => {
    const keyOnly = after.slice(0, after.findIndex((s) => s.body.kind === 'person-key') + 1);
    expect(keyOnly.length).toBeLessThan(after.length);
    for (const [what, lane] of [['key only', keyOnly], ['key and address', after]]) {
      for (const [when, order] of [['in order', lane], ['backwards', [...lane].reverse()]]) {
        const r = await readerOf(`newcomer-${what}-${when}`.replace(/ /g, '-'), order);
        const is = await counted(r);
        for (const s of lane) expect(is.has(s.body.hash), `${what}, ${when}: her ${s.body.kind}`).toBe(true);
        expect((await founderOn(r))?.personKey?.version, `${what}, ${when}`).toBe(2);
      }
    }
  }, 120_000);

  it('somebody joins through another admin after the change, the founder away: they read the founder', async () => {
    const cas = await boot('cas');
    await connectNodesOverRelay([bob, cas], { relayUrl: relay.url });
    const now = ann.agent.circleAddressFor(groupId);
    expect(await until(async () => ((await founderOn(bob))?.circleAddress === now ? true : null), { timeout: 20_000, step: 200 }), 'Bob never read Ann\'s new address').toBe(true);
    ann._routerRef.fn = () => undefined;
    expect((await joinExistingCircle(bob, cas, { groupId, handle: 'cas' })).joined?.ok).toBe(true);
    const row = await until(async () => { const m = await founderOn(cas); return m?.circleAddress === now ? m : null; }, { timeout: 30_000, step: 300 });
    expect(row, `the founder on Cas's device: ${JSON.stringify(await founderOn(cas))}`).toBeTruthy();
    expect(row.role).toBe('admin');
  }, 120_000);
});
