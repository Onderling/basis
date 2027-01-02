/**
 * basis — the app half of per-circle address announcing (B2), at the seam where the two halves that
 * MUST move together actually move: the address binding and the boundary-authentication snapshot.
 *
 * The end-to-end proof is `circleAddressAnnounce.relay.test.js`. This file pins the properties that
 * an end-to-end pass would not distinguish:
 *
 *   • recording an announcement refreshes BOTH `registerPeerAddress` (what makes an address
 *     sealable) and `recordCircleSenders` (who may speak) — from ONE roster read. Refreshing only
 *     the first produces a member who is reachable and then refused as a stranger, which fails
 *     AFTER appearing to work.
 *   • the trigger is DIFF-GATED, so the steady state is silence rather than an announcement per
 *     boot per circle.
 *   • an unprovable announcement causes no write and no refresh at all.
 */
import { describe, it, expect, vi } from 'vitest';
import { AgentIdentity, circleLinkMessage, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof, memberProofMessage, personKeyPubKeyB64 } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import {
  announceOwnCircleAddress, announceOwnCircleAddressIfChanged, announcementsFromRoster,
  propagateCircleAddressesAfterJoin, makeCircleAddressAnnouncePeerHandler, makeThisDevicePrimary,
  isValidCircleAddressAnnounceEnvelope, CIRCLE_ADDRESS_ANNOUNCE_KIND,
} from '../../src/v2/circleAddressAnnounce.js';

const CIRCLE = 'circle-42';
const QUIET = { warn() {}, info() {} };

const seedOf = (n) => new Uint8Array(32).fill(n);
const addressOf = (n, circle = CIRCLE) => deriveCircleAddress(seedOf(n), circle);
// the proof names the member whose address it is: seed 3 is Bram's, 4 Cato's, any other this device's (ME)
// Bram has a REAL key, and a person key at version 2 that his row shows: a new address on his row must carry his current
// person key's word for it (`memberProof`)
const BRAM_ID = await AgentIdentity.generate(new VaultMemory());
const BRAM_PK = { version: 2, seed: new Uint8Array(32).fill(9) };
const BRAM_KEY = { version: 2, pubKey: personKeyPubKeyB64(BRAM_PK.seed) };
const memberOfSeed = (n) => ({ 3: BRAM_ID.pubKey, 4: 'pk-cato' })[n] ?? 'pk-me';
const bramSigns = (address, circle = CIRCLE, pk = BRAM_PK) => signMemberProof(pk, circle, address, BRAM_ID.pubKey);
const proofOf = (n, circle = CIRCLE, member = memberOfSeed(n)) =>
  signCircleLinkFromSeed(seedOf(n), circle, circle, deriveCircleAddress(seedOf(n), circle), member);

const ME = 'pk-me';
const BRAM = BRAM_ID.pubKey;
const CATO = 'pk-cato';
const MY_SEED = 5;
const ADMIN = 'pk-admin';   // the circle's admin, on every member's roster: relays a newcomer's address after the join

/**
 * A host agent with exactly the seams this module reaches for. `rows` is LIVE: a recorded
 * announcement mutates it, the way the substrate's own roster would, so the refresh that follows
 * reads the post-write state — which is the whole property under test.
 */
function fakeAgent({ rows = [], selfWebid = ME, seed = MY_SEED } = {}) {
  const log = { skills: [], registered: [], snapshots: [], peerSends: [] };
  const agent = {
    identity: { chat: { pubKey: selfWebid } },
    circleAddressFor: (cid) => deriveCircleAddress(seedOf(seed), cid),
    // as the host's: the member defaults to this device's self in the circle
    signCircleLink:   (cid, gid, addr, member = selfWebid) => signCircleLinkFromSeed(seedOf(seed), cid, gid, addr, member),
    registerPeerAddress: (address, pubKey, opts) => { log.registered.push({ address, pubKey, opts }); return true; },
    // who may tell this device a circle's addresses: someone on its roster here (the admin who relays is, as on a real one)
    isMemberOf: async (cid, addr) => addr === ADMIN || rows.some((r) => [r.webid, r.pubKey, r.circleAddress].includes(addr)),
    isOwnDevice: async (addr) => addr === 'pk-my-laptop',
    recordCircleSenders: async ({ circleId, members }) => {
      log.snapshots.push({ circleId, keys: members.map((m) => m.circleAddress ?? m.pubKey) });
      return members.length;
    },
    sendPeerMessage: async (to, payload) => { log.peerSends.push({ to, payload }); return { delivered: true }; },
    callSkill: async (app, op, args) => {
      log.skills.push({ op, args });
      if (op === 'listGroupMembers') return { members: rows };
      if (op === 'recordCircleAddressAnnouncement') {
        // Stand in for the substrate write: upsert the row, exactly as the real skill does.
        const existing = rows.find((r) => r.webid === args.memberWebid);
        if (existing) Object.assign(existing, { circleAddress: args.circleAddress, circleAddressProof: args.circleAddressProof });
        else rows.push({ webid: args.memberWebid, pubKey: args.memberWebid, circleAddress: args.circleAddress, circleAddressProof: args.circleAddressProof });
        return { ok: true };
      }
      if (op === 'broadcastCircleAddresses') return { sent: 2, attempted: 2, errors: [] };
      return {};
    },
  };
  return { agent, log, rows };
}

const opsCalled = (log) => log.skills.map((s) => s.op);

describe('announcing my own per-circle address', () => {
  it('announces when the circle\'s roster does not yet say where I am', async () => {
    const { agent, log } = fakeAgent({ rows: [{ webid: ME, pubKey: ME }, { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }] });

    const res = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: null, onWarn: () => {} });
    expect(res.announced).toBe(true);
    expect(opsCalled(log)).toContain('broadcastCircleAddresses');

    // What went on the wire is MY address, proven — nothing else is announceable by me.
    const fan = log.skills.find((s) => s.op === 'broadcastCircleAddresses');
    expect(fan.args.announcements).toEqual([{
      circleId: CIRCLE, memberWebid: ME,
      circleAddress: addressOf(MY_SEED), circleAddressProof: proofOf(MY_SEED),
    }]);
  });

  it('says NOTHING when my row already carries the address I derive — the steady state is silence', async () => {
    const rows = [{ webid: ME, pubKey: ME, circleAddress: addressOf(MY_SEED), circleAddressProof: proofOf(MY_SEED) }];
    const { agent, log } = fakeAgent({ rows });

    const res = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: rows, onWarn: () => {} });
    expect(res.announced).toBe(false);
    expect(res.reason).toBe('unchanged');
    expect(opsCalled(log)).not.toContain('broadcastCircleAddresses');
    // Not even a roster read: the caller already had the rows.
    expect(log.skills).toHaveLength(0);
  });

  it('announces when the roster carries a DIFFERENT address for me (a rotation / a restored profile)', async () => {
    const rows = [{ webid: ME, pubKey: ME, circleAddress: addressOf(99), circleAddressProof: proofOf(99) }];
    const { agent } = fakeAgent({ rows });
    const res = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: rows, onWarn: () => {} });
    expect(res.announced).toBe(true);
  });

  it('announces when my row has an address but NO proof — an unrelayable row is not "known"', async () => {
    const rows = [{ webid: ME, pubKey: ME, circleAddress: addressOf(MY_SEED) }];
    const { agent } = fakeAgent({ rows });
    const res = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: rows, onWarn: () => {} });
    expect(res.announced).toBe(true);
  });

  it('records my own announcement locally as well as fanning it — or every boot would re-announce', async () => {
    const rows = [{ webid: ME, pubKey: ME }];
    const { agent, log } = fakeAgent({ rows });
    await announceOwnCircleAddress({ agent, circleId: CIRCLE, logger: QUIET });

    expect(opsCalled(log)).toContain('recordCircleAddressAnnouncement');
    expect(rows[0].circleAddress).toBe(addressOf(MY_SEED));
    // …and the very next trigger is therefore quiet.
    const again = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: rows, onWarn: () => {} });
    expect(again.announced).toBe(false);
  });

  it('a fan that left someone out does NOT record my row — or the trigger would go silent for good', async () => {
    const rows = [{ webid: ME, pubKey: ME }, { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }];
    const { agent, log } = fakeAgent({ rows });
    // The boot case this exists for: the transport is not up yet, so the fan reports a recipient it
    // could not reach. Recording my row here would make every later boot think the circle knows.
    agent.callSkill = async (app, op, args) => {
      log.skills.push({ op, args });
      if (op === 'listGroupMembers') return { members: rows };
      if (op === 'broadcastCircleAddresses') {
        return { sent: 0, attempted: 1, errors: [{ webid: BRAM, reason: 'recipient-pubkey-unknown' }] };
      }
      return {};
    };
    const res = await announceOwnCircleAddress({ agent, circleId: CIRCLE, logger: QUIET });
    expect(res.reached).toBe(false);
    expect(opsCalled(log)).not.toContain('recordCircleAddressAnnouncement');
    expect(rows[0].circleAddress).toBeUndefined();
    // …so the next boot tries again.
    const again = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: rows, onWarn: () => {} });
    expect(again.announced).toBe(true);
  });

  it('a boot announce carries NO primary flag; "make this my primary contact address" announces with it, in every circle, and records it locally with the flag', async () => {
    const rows = [{ webid: ME, pubKey: ME }];
    const { agent, log } = fakeAgent({ rows });
    agent.callSkill = ((orig) => async (app, op, args) => (op === 'listMyCircles' ? { circles: [CIRCLE, 'circle-43'] } : orig(app, op, args)))(agent.callSkill);
    await announceOwnCircleAddress({ agent, circleId: CIRCLE, logger: QUIET });
    const boot = log.skills.find((s) => s.op === 'broadcastCircleAddresses');
    expect(boot.args.announcements[0].primary, 'a boot announce must never move the primary slot').toBeUndefined();
    log.skills.length = 0;
    const r = await makeThisDevicePrimary({ agent, logger: QUIET });
    expect(r).toMatchObject({ circles: 2, announced: 2, failed: [] });
    const fans = log.skills.filter((s) => s.op === 'broadcastCircleAddresses');
    expect(fans.map((f) => f.args.groupId)).toEqual([CIRCLE, 'circle-43']);
    expect(fans.every((f) => f.args.announcements[0].primary === true)).toBe(true);
    const recs = log.skills.filter((s) => s.op === 'recordCircleAddressAnnouncement');
    expect(recs.every((f) => f.args.primary === true), 'my own row takes the choice too').toBe(true);
  });

  it('a device that cannot prove an address announces nothing', async () => {
    const { log } = fakeAgent();
    const agent = { identity: { chat: { pubKey: ME } }, callSkill: async () => ({}), circleAddressFor: () => null };
    const res = await announceOwnCircleAddressIfChanged({ agent, circleId: CIRCLE, members: [], onWarn: () => {} });
    expect(res.announced).toBe(false);
    expect(res.reason).toBe('no-provable-address');
    expect(log.skills).toHaveLength(0);
  });
});

describe('receiving an announcement', () => {
  const envelopeOf = (announcements, circleId = CIRCLE) => ({
    subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, msgId: 'ca-1', ts: Date.now(), announcements,
  });
  const bramAnnouncement = {
    circleId: CIRCLE, memberWebid: BRAM, circleAddress: addressOf(3), circleAddressProof: proofOf(3), memberProof: bramSigns(addressOf(3)),
  };

  it('records the address AND refreshes both the binding and the authorize snapshot, from one read', async () => {
    const rows = [{ webid: ME, pubKey: ME }, { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }];
    const { agent, log } = fakeAgent({ rows });

    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    const res = await handler('pk-admin', envelopeOf([bramAnnouncement]));
    expect(res).toEqual({ recorded: 1, unproven: 0 });

    // The address became sealable…
    expect(log.registered).toContainEqual({
      address: addressOf(3), pubKey: BRAM, opts: { signingKey: addressOf(3), proven: true },   // an announcement is recorded only on its verified proof
    });
    // …and the same key became ALLOWED TO SPEAK. Without this, bram is now addressable and every
    // envelope he sends is refused with SENDER_NOT_AUTHORIZED — a failure that appears only later.
    expect(log.snapshots).toHaveLength(1);
    expect(log.snapshots[0].circleId).toBe(CIRCLE);
    expect(log.snapshots[0].keys).toContain(addressOf(3));

    // ONE roster read after the write backs both, not two (the read before it is the check against Bram's person key)
    const ops = opsCalled(log);
    expect(ops.slice(ops.indexOf('recordCircleAddressAnnouncement')).filter((op) => op === 'listGroupMembers')).toHaveLength(1);
  });

  it('a received announcement carrying the primary flag is recorded WITH it', async () => {
    const rows = [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }];
    const { agent, log } = fakeAgent({ rows });
    const handle = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    await handle(BRAM, { subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId: CIRCLE, announcements: [
      { circleId: CIRCLE, memberWebid: BRAM, circleAddress: addressOf(3), circleAddressProof: proofOf(3), memberProof: bramSigns(addressOf(3)), primary: true },
    ] });
    const rec = log.skills.find((s) => s.op === 'recordCircleAddressAnnouncement');
    expect(rec.args.primary).toBe(true);
  });

  it('a NEW address for a member on the roster, without the member\'s own signature: not recorded, the refusal logged', async () => {
    const rows = [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }];
    const { agent, log } = fakeAgent({ rows });
    const refused = [];
    const handle = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET, onRefused: (c) => refused.push(c) });
    const res = await handle(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: undefined }]));
    expect(res.recorded).toBe(0);
    expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
    expect(refused).toEqual(['not-the-member']);
    // …nor with a person key that is not his, at his version
    await handle(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, { version: 2, seed: new Uint8Array(32).fill(8) }) }]));
    // …nor with his static member key, in the proof's own shape: every device of his holds it, a revoked one too
    const byMemberKey = `2:${Buffer.from(BRAM_ID.sign(memberProofMessage(CIRCLE, addressOf(3), BRAM, 2))).toString('base64url')}`;
    await handle(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: byMemberKey }]));
    // …nor with the person key he held BEFORE the rotation his row shows (a lost device keeps that one)
    await handle(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, { version: 1, seed: new Uint8Array(32).fill(7) }) }]));
    expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
    expect(refused).toEqual(['not-the-member', 'not-the-member', 'not-the-member', 'not-the-member']);
  });

  // A retirement of Bram's named the version its ceremony ended at (3, the row's `personKeyFloor`), and the rotation to it has
  // not folded here: every device of his held version 2, a lost one too. A word at 2 is refused for good, however well it
  // verifies; one at the version the retirement named is judged as before (it waits for that key to fold).
  it('a word below the version a retirement of the member named is refused for good, however well it verifies under the key the row shows', async () => {
    const rows = [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, personKeyFloor: 3 }];
    const { agent, log } = fakeAgent({ rows });
    const refused = [];
    const handle = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET, onRefused: (c) => refused.push(c) });
    const res = await handle(ADMIN, envelopeOf([bramAnnouncement]));
    expect(res.recorded).toBe(0);
    expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
    expect(refused).toEqual(['below-retired-key-version']);
    // the same word with no such retirement on the row: recorded, as before
    const plain = fakeAgent({ rows: [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }] });
    expect((await makeCircleAddressAnnouncePeerHandler({ agent: plain.agent, logger: QUIET })(ADMIN, envelopeOf([bramAnnouncement]))).recorded).toBe(1);
  });

  it('a NEW address vouched at a LATER person key version than the row shows: not recorded now, answered refused, so the copy after the fold is taken', async () => {
    const rows = [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }];
    const { agent, log } = fakeAgent({ rows });
    const refused = [];
    const handle = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET, onRefused: (c) => refused.push(c) });
    const next = { version: 3, seed: new Uint8Array(32).fill(10) };
    const res = await handle(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, next) }]));
    expect(res).toEqual({ recorded: 0, unproven: 0, refused: true });
    expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
    expect(refused, 'not a refusal of the member: a version not folded yet').toEqual([]);
    // the rotation folds here: the same copy, again, is taken
    rows[0].personKey = { version: 3, pubKey: personKeyPubKeyB64(next.seed) };
    expect((await handle(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, next) }]))).recorded).toBe(1);
  });

  it('from the member\'s OWN address, vouched at the NEXT version: kept on the row with its word, not as the primary, so the roster shows it once that key folds', async () => {
    // the member re-keyed and said the new address before its own lane held the statement; nothing says it again
    const own = addressOf(7);
    const rows = [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, circleAddress: own }];
    const { agent, log } = fakeAgent({ rows });
    const handle = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    const next = { version: BRAM_KEY.version + 1, seed: new Uint8Array(32).fill(10) };
    const word = bramSigns(addressOf(3), CIRCLE, next);
    const res = await handle(own, envelopeOf([{ ...bramAnnouncement, memberProof: word, primary: true }]));
    expect(res).toEqual({ recorded: 1, unproven: 0 });
    const rec = log.skills.find((x) => x.op === 'recordCircleAddressAnnouncement')?.args;
    expect(rec, 'kept on the row').toBeTruthy();
    expect(rec.memberProof, 'with its word, which the roster checks once the key folds').toBe(word);
    expect(rec.primary, 'never the primary while the word cannot be checked').toBeUndefined();
  });

  it('a word further ahead than the next version, or a sender that is not the member\'s own address: not kept, as before', async () => {
    const own = addressOf(7);
    const farther = { version: BRAM_KEY.version + 2, seed: new Uint8Array(32).fill(10) };
    const next = { version: BRAM_KEY.version + 1, seed: new Uint8Array(32).fill(10) };
    for (const [from, pk] of [[own, farther], [ADMIN, next]]) {
      const { agent, log } = fakeAgent({ rows: [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, circleAddress: own }] });
      const res = await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(from, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, pk) }]));
      expect(res).toEqual({ recorded: 0, unproven: 0, refused: true });
      expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
    }
  });

  // the row shows an older key, or none: a re-key's withdrawal came and the statement it stops at did not, so the old
  // address and all it signed are gone from the row (addressChangeTable.relay.test.js, over the relay)
  for (const [shows, had] of [['an older key', { personKey: BRAM_KEY }], ['no key at all', {}]]) it(`${shows} on the row: a LATER version that carries the statement that made it current: the lane takes the statement, and the address is recorded`, async () => {
    const rows = [{ webid: BRAM, pubKey: BRAM, ...had }];
    const { agent, log } = fakeAgent({ rows });
    const next = { version: 3, seed: new Uint8Array(32).fill(10) };
    const statement = { body: { kind: 'person-key', subject: BRAM, payload: { version: 3 } }, sig: 'signed' };
    const ingested = [];
    // the lane checks what it is handed, and folds it: here, the row shows version 3 from then on
    agent.membershipRail = { ingest: async (cid, st) => { ingested.push({ cid, st }); rows[0].personKey = { version: 3, pubKey: personKeyPubKeyB64(next.seed) }; return { ok: true }; } };
    const res = await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, next), personKeyStatement: statement }]));
    expect(ingested).toEqual([{ cid: CIRCLE, st: statement }]);
    expect(res.recorded).toBe(1);
    expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(true);
    // the lane REFUSES it (it does not fold): not taken, answered refused as before
    const fresh = fakeAgent({ rows: [{ webid: BRAM, pubKey: BRAM, ...had }] });
    fresh.agent.membershipRail = { ingest: async () => ({ ok: false, reason: 'no reveal' }) };
    const again = await makeCircleAddressAnnouncePeerHandler({ agent: fresh.agent, logger: QUIET })(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, next), personKeyStatement: statement }]));
    expect(again).toEqual({ recorded: 0, unproven: 0, refused: true });
    expect(fresh.log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
  });

  for (const [shows, had] of [['an older key', { personKey: BRAM_KEY }], ['no key at all', {}]]) it(`${shows} on the row: a carried statement reaches the lane ONLY when it is the announced member's person key at the proof's version`, async () => {
    const next = { version: 3, seed: new Uint8Array(32).fill(10) };
    const carried = [
      ['another kind', { body: { kind: 'member-props', subject: BRAM, payload: { version: 3 } }, sig: 'signed' }],
      ['another member', { body: { kind: 'person-key', subject: CATO, payload: { version: 3 } }, sig: 'signed' }],
      ['another version', { body: { kind: 'person-key', subject: BRAM, payload: { version: 4 } }, sig: 'signed' }],
      ['no body', { sig: 'signed' }],
    ];
    for (const [what, statement] of carried) {
      const { agent, log } = fakeAgent({ rows: [{ webid: BRAM, pubKey: BRAM, ...had }] });
      const ingested = [];
      agent.membershipRail = { ingest: async (cid, st) => { ingested.push(st); return { ok: true }; } };
      const res = await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: bramSigns(addressOf(3), CIRCLE, next), personKeyStatement: statement }]));
      expect(ingested, `${what}: handed to the lane`).toEqual([]);
      expect(res, what).toEqual({ recorded: 0, unproven: 0, refused: true });
      expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement'), what).toBe(false);
    }
  });

  it('a member whose row shows no person key yet: a new address is recorded on no proof, the member key\'s word included', async () => {
    const byMemberKey = `1:${Buffer.from(BRAM_ID.sign(memberProofMessage(CIRCLE, addressOf(3), BRAM, 1))).toString('base64url')}`;
    for (const memberProof of [undefined, byMemberKey, bramSigns(addressOf(3))]) {
      const { agent, log } = fakeAgent({ rows: [{ webid: BRAM, pubKey: BRAM }] });
      const res = await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof }]));
      expect(res.recorded).toBe(0);
      // a word that names a key version waits for that key; no word at all is a refusal
      expect(res.refused === true).toBe(memberProof !== undefined);
      expect(log.skills.some((x) => x.op === 'recordCircleAddressAnnouncement')).toBe(false);
    }
  });

  it('a member whose join folds while the message is being read: taken from that same message, for it is said only once', async () => {
    const rows = [{ webid: ME, pubKey: ME }, { webid: CATO, pubKey: CATO, circleAddress: addressOf(4), circleAddressProof: proofOf(4) }];
    const { agent, log } = fakeAgent({ rows });
    const listed = agent.callSkill;
    // the roster as the store gives it: a copy of that moment. Bram's join folds right after the first read of it.
    agent.callSkill = async (app, op, args) => {
      if (op !== 'listGroupMembers') return listed(app, op, args);
      const members = [...rows];
      if (!rows.some((r) => r.webid === BRAM)) rows.push({ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY });
      return { members };
    };
    const cato = { circleId: CIRCLE, memberWebid: CATO, circleAddress: addressOf(4), circleAddressProof: proofOf(4) };
    const res = await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(ADMIN, envelopeOf([cato, bramAnnouncement]));
    expect(res).toEqual({ recorded: 2, unproven: 0 });
    expect(log.skills.filter((x) => x.op === 'recordCircleAddressAnnouncement').map((x) => x.args.memberWebid)).toEqual([CATO, BRAM]);
  });
  it('told before the member\'s join folded here: kept without the word, and taken WITH it once more when the join has folded', async () => {
    vi.useFakeTimers();
    try {
      const rows = [{ webid: ME, pubKey: ME }];
      const { agent, log } = fakeAgent({ rows });
      const recorded = () => log.skills.filter((x) => x.op === 'recordCircleAddressAnnouncement').map((x) => x.args);
      await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(ADMIN, envelopeOf([bramAnnouncement]));
      expect(recorded()).toHaveLength(1);
      expect(recorded()[0], 'nothing unchecked is kept').not.toHaveProperty('memberProof');
      rows.find((r) => r.webid === BRAM).personKey = BRAM_KEY;   // the join folds
      await vi.advanceTimersByTimeAsync(2100);
      expect(recorded()).toHaveLength(2);
      expect(recorded()[1].memberProof).toBe(bramAnnouncement.memberProof);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(recorded(), 'once more, never in a loop').toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });
  it('an address ALREADY on the member\'s row passes without the signature (a re-announce changes nothing)', async () => {
    const rows = [{ webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, circleAddress: addressOf(3), circleAddressProof: proofOf(3) }];
    const { agent } = fakeAgent({ rows });
    const res = await makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET })(ADMIN, envelopeOf([{ ...bramAnnouncement, memberProof: undefined }]));
    expect(res.recorded).toBe(1);
  });

  it('a proven announcement for someone NOT on the roster here, from a sender who is not on it either: nothing written, answered refused (it comes again after the fold)', async () => {
    const rows = [{ webid: ME, pubKey: ME }];
    const { agent, log } = fakeAgent({ rows });
    const refusals = [];
    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET, onRefused: (c) => refusals.push(c) });
    const res = await handler(BRAM, envelopeOf([bramAnnouncement]));
    expect(res).toEqual({ recorded: 0, unproven: 0, refused: true });
    expect(opsCalled(log)).not.toContain('recordCircleAddressAnnouncement');
    expect(rows).toHaveLength(1);
    expect(refusals).toEqual(['not-a-member']);
  });

  it('one of my own devices may carry a newcomer\'s address; a member already on the roster may be announced by any sender (it patches)', async () => {
    const rows = [{ webid: ME, pubKey: ME }];
    const { agent } = fakeAgent({ rows });
    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    // kept, and not taken yet: an announcement admits nobody, so the copy after the join folds is wanted
    expect(await handler('pk-my-laptop', envelopeOf([bramAnnouncement]))).toEqual({ recorded: 1, unproven: 0, refused: true });
    expect(await handler('pk-bram-phone', envelopeOf([bramAnnouncement]))).toMatchObject({ unproven: 0 });
    expect(rows.map((r) => r.webid)).toEqual([ME, BRAM]);
  });

  it('an unprovable announcement writes nothing and refreshes nothing', async () => {
    const rows = [{ webid: ME, pubKey: ME }, { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY }];
    const { agent, log } = fakeAgent({ rows });

    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    const res = await handler('pk-admin', envelopeOf([{ ...bramAnnouncement, circleAddressProof: 'forged' }]));
    expect(res).toEqual({ recorded: 0, unproven: 1 });
    expect(opsCalled(log)).not.toContain('recordCircleAddressAnnouncement');
    expect(log.snapshots).toHaveLength(0);
    expect(rows[1].circleAddress).toBeUndefined();
  });

  it('an announcement for ANOTHER circle riding this circle\'s fan is refused', async () => {
    const { agent, log } = fakeAgent({ rows: [{ webid: ME, pubKey: ME }] });
    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    // Valid in its own circle; presented here under `circleId: CIRCLE`.
    const elsewhere = {
      circleId: 'werk-7', memberWebid: BRAM,
      circleAddress: addressOf(3, 'werk-7'),
      circleAddressProof: signCircleLinkFromSeed(seedOf(3), 'werk-7', 'werk-7', addressOf(3, 'werk-7'), BRAM),
    };
    const res = await handler('pk-admin', envelopeOf([elsewhere]));
    expect(res.recorded).toBe(0);
    expect(log.snapshots).toHaveLength(0);
  });

  it('a mixed batch keeps the good and drops the bad', async () => {
    const rows = [{ webid: ME, pubKey: ME }];
    const { agent } = fakeAgent({ rows });
    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    const res = await handler('pk-admin', envelopeOf([
      bramAnnouncement,
      { circleId: CIRCLE, memberWebid: CATO, circleAddress: addressOf(4), circleAddressProof: 'nope' },
    ]));
    expect(res).toEqual({ recorded: 1, unproven: 1, refused: true });   // bram's join has not folded here yet
    expect(rows.find((r) => r.webid === BRAM)).toBeTruthy();
    expect(rows.find((r) => r.webid === CATO)).toBeFalsy();
  });

  it('a malformed envelope is dropped without touching anything', async () => {
    const { agent, log } = fakeAgent();
    const handler = makeCircleAddressAnnouncePeerHandler({ agent, logger: QUIET });
    for (const bad of [null, {}, { subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND }, envelopeOf([])]) {
      expect(await handler('x', bad)).toEqual({ recorded: 0, unproven: 0 });
    }
    expect(log.skills).toHaveLength(0);
    expect(isValidCircleAddressAnnounceEnvelope(envelopeOf([bramAnnouncement]))).toBe(true);
  });
});

describe('the admin\'s post-join propagation', () => {
  it('tells the settled members about the newcomer, and the newcomer about them — on the channel that works', async () => {
    const rows = [
      { webid: ME, pubKey: ME },                                                                  // the admin (us)
      { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, circleAddress: addressOf(3), circleAddressProof: proofOf(3) }, // settled
      { webid: CATO, pubKey: CATO, circleAddress: addressOf(4), circleAddressProof: proofOf(4) }, // just joined
    ];
    const { agent, log } = fakeAgent({ rows });

    const out = await propagateCircleAddressesAfterJoin({
      agent, circleId: CIRCLE, newMemberWebid: CATO, logger: QUIET,
    });

    // 1. The newcomer's address goes to the settled members over the circle fan — narrowed to them,
    //    because the newcomer's own per-circle address is not registered yet.
    const fan = log.skills.find((s) => s.op === 'broadcastCircleAddresses');
    expect(fan.args.announcements.map((a) => a.memberWebid)).toEqual([CATO]);
    expect(fan.args.to).toEqual([BRAM]);
    expect(out.toCircle).toBe(2);

    // 2. The circle's addresses go to the NEWCOMER over the circle fan too — narrowed to them, signed as this
    //    circle's identity, hold-forwarded to a per-circle address they may not have registered yet (the relay
    //    holds; measured 2026-09-19). Until then this went DIRECT to their global address, signed by the admin's
    //    canonical identity — which the 2026-09-16 sender rule refuses inside a circle once the admin has a
    //    proven per-circle address: every joiner logged "refused a validly-signed envelope" and learned the
    //    circle from the per-circle announce that followed anyway.
    const toNewcomer = log.skills.filter((s) => s.op === 'broadcastCircleAddresses')[1];
    expect(toNewcomer.args.to).toEqual([CATO]);
    expect(toNewcomer.args.announcements.map((a) => a.memberWebid)).toEqual([BRAM]);
    expect(out.toNewMember, 'what the fan reports it sent').toBe(2);
    expect(log.peerSends, 'nothing circle-scoped leaves signed as the person').toHaveLength(0);

    // …and the newcomer's freshly-recorded address was BOUND before any of that was sent, or the
    // fan above would have been aimed at an address this device cannot seal to.
    expect(log.registered.some((r) => r.address === addressOf(4))).toBe(true);
    expect(opsCalled(log)[0]).toBe('listGroupMembers');
  });

  it('relays only what it can PROVE — a member whose row carries no proof is skipped, not sent unproven', () => {
    const rows = [
      { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, circleAddress: addressOf(3), circleAddressProof: proofOf(3) },
      { webid: CATO, pubKey: CATO, circleAddress: addressOf(4) },   // pre-2026-08-02 row: no proof
      { webid: 'pk-old', pubKey: 'pk-old' },                        // never presented an address
    ];
    expect(announcementsFromRoster({ members: rows, circleId: CIRCLE }).map((a) => a.memberWebid))
      .toEqual([BRAM]);
    expect(announcementsFromRoster({ members: rows, circleId: CIRCLE, exceptWebid: BRAM })).toEqual([]);
  });

  it('a roster that cannot be read propagates nothing rather than half of something', async () => {
    const agent = {
      identity: { chat: { pubKey: ME } },
      registerPeerAddress: () => true,
      callSkill: vi.fn(async (app, op) => {
        if (op === 'listGroupMembers') throw new Error('substrate down');
        return {};
      }),
    };
    const out = await propagateCircleAddressesAfterJoin({
      agent, circleId: CIRCLE, newMemberWebid: CATO, logger: QUIET,
    });
    expect(out).toEqual({ toCircle: 0, toNewMember: 0, announced: 0 });
  });
});

describe('the newcomer is alive when the circle tells them its addresses', () => {
  it('signals the newcomer present (clears a give-up their not-yet-answering address earned) before the fan to them', async () => {
    const rows = [
      { webid: ME, pubKey: ME },
      { webid: BRAM, pubKey: BRAM, personKey: BRAM_KEY, circleAddress: addressOf(3), circleAddressProof: proofOf(3) },
      { webid: CATO, pubKey: CATO, circleAddress: addressOf(4), circleAddressProof: proofOf(4) },
    ];
    const { agent, log } = fakeAgent({ rows });
    const order = [];
    agent.presenceSignal = async (addr) => { order.push(`presence:${addr}`); return { flushed: 0 }; };
    const call = agent.callSkill;
    agent.callSkill = async (app, op, args) => { if (op === 'broadcastCircleAddresses') order.push(`fan:${(args.to ?? []).join(',')}`); return call(app, op, args); };
    await propagateCircleAddressesAfterJoin({ agent, circleId: CIRCLE, newMemberWebid: CATO, logger: QUIET });
    expect(order[0], 'presence first').toBe(`presence:${CATO}`);
    expect(order).toContain(`fan:${CATO}`);
    expect(log.skills.length).toBeGreaterThan(0);
  });
});
