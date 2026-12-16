/**
 * Recording an ANNOUNCED per-circle address (B2, 2026-08-02) — the substrate half.
 *
 * A join teaches two devices about each other and nobody else. `recordCircleAddressAnnouncement` is
 * where the missing fact lands for everyone else: "member X answers at address A in circle C, and
 * here is a signature by the key behind A". It is the same deny-by-default proof the join uses
 * (`verifyCircleLink`, via `verifyCircleAddressAnnouncement`), which is what lets the ADMIN carry a
 * member's announcement to someone who was not present — without the admin becoming someone whose
 * word about an address has to be trusted.
 *
 * Two properties are worth more than the rest here:
 *   • it PATCHES the existing trail row rather than appending a second one. `deriveRoster` merges
 *     rows first-non-null-wins, so an appended row carrying a NEW address would lose to the stale
 *     one it was meant to replace — the re-announce would silently do nothing.
 *   • a REMOTE caller can only ever update their OWN row, and only if that row already exists.
 *     Otherwise `visibility:'authenticated'` would let any authenticated peer write themselves into
 *     a circle they were never admitted to.
 */
import { describe, it, expect } from 'vitest';
import {
  AgentIdentity, InternalBus, InternalTransport, DataPart,
  deriveCircleAddress, signCircleLinkFromSeed,
} from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';
import { resolveMemberAddress, ADDRESS_VIA } from '../src/lib/memberAddress.js';

const CIRCLE = 'circle-42';
const ME     = 'pk-me';         // this device (webid === the chat signing key)
const BRAM   = 'pk-bram';       // a co-member we joined alongside
const ADMIN  = 'pk-admin';

const seedOf = (n) => new Uint8Array(32).fill(n);
const addressOf = (n, circle = CIRCLE) => deriveCircleAddress(seedOf(n), circle);
// the proof names the member whose row the address goes on: Bram's by default, the admin's for the admin's seed
const proofOf = (n, circle = CIRCLE, addr = null, member = n === ADMIN_SEED ? ADMIN : BRAM) =>
  signCircleLinkFromSeed(seedOf(n), circle, circle, addr ?? deriveCircleAddress(seedOf(n), circle), member);

const BRAM_SEED = 3;
const ADMIN_SEED = 7;

async function buildBundle(reliableSend = async () => ({ held: false, delivered: true })) {
  const id = await AgentIdentity.generate(new VaultMemory());
  const tx = new InternalTransport(new InternalBus(), id.pubKey);
  const bundle = await createNeighbourhoodAgent({
    identity: id, transport: tx,
    offeringMatch: { group: CIRCLE, localActor: ME, peers: [] },
    members: [],
    reliableSend,
  });
  await bundle.offeringMatch.start();
  return bundle;
}

/** `from` defaults to ME — the LOCAL actor, i.e. the peer bridge calling in after verifying. */
async function callSkill(agent, skillId, args, from = ME) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}

/** This device's own mirror of the peer-confirmed join — the row that makes BRAM/ADMIN members. */
async function recordJoin(bundle, over = {}) {
  return callSkill(bundle.agent, 'recordRemoteRedemption', {
    groupId: CIRCLE, code: 'ABC', codeId: 'admin-item-1', confirmedBy: ADMIN, ...over,
  });
}

/** Bram's admission on this device's trail, with his proven address, as a device of my own hands it over. */
async function seedBram(bundle) {
  const res = await callSkill(bundle.agent, 'recordRosterSeed', { groupId: CIRCLE, rows: [{
    id: 'bram-was-admitted', type: 'membership-redemption', text: 'bram was admitted',
    source: { groupId: CIRCLE, redeemedBy: BRAM, confirmedBy: ADMIN, channel: 'peer', signingPublicKey: BRAM, circleAddress: addressOf(BRAM_SEED), circleAddressProof: proofOf(BRAM_SEED) },
  }] });
  expect(res.ingested).toBe(1);
}

async function rowFor(bundle, webid) {
  const roster = await callSkill(bundle.agent, 'listGroupMembers', { groupId: CIRCLE });
  return (roster.members ?? []).find((m) => m.webid === webid) ?? null;
}

const announce = (bundle, over = {}, from = ME) => callSkill(bundle.agent, 'recordCircleAddressAnnouncement', {
  groupId: CIRCLE,
  memberWebid: BRAM,
  circleAddress: addressOf(BRAM_SEED),
  circleAddressProof: proofOf(BRAM_SEED),
  ...over,
}, from);

/** The admin's announce, carried by the local bridge: a member this device knows (as `confirmedBy`) without an address. */
const announceAdmin = (bundle, over = {}, from = ME) => announce(bundle, {
  memberWebid: ADMIN, circleAddress: addressOf(ADMIN_SEED), circleAddressProof: proofOf(ADMIN_SEED), ...over,
}, from);

describe('recordCircleAddressAnnouncement — the receive half of per-circle address announcing', () => {
  it('records a PROVEN address for a member this device knew without one (the admin it joined through)', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    // Before: the admin is a member here only as `confirmedBy`, with no address: the state that made sends to them fail.
    expect((await rowFor(bundle, ADMIN))?.circleAddress).toBeUndefined();

    const res = await announceAdmin(bundle);
    expect(res.ok).toBe(true);

    const row = await rowFor(bundle, ADMIN);
    expect(row.circleAddress).toBe(addressOf(ADMIN_SEED));
    // The key must land WITH the address: `bindCircleAddressKeys` silently skips a row carrying one
    // without the other, so a half-written row is an address that can never be sealed to.
    expect(row.pubKey).toBe(ADMIN);
  });

  it('the recorded address is what the send path actually resolves, with the fallback OFF', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    const resolved = await resolveMemberAddress(await rowFor(bundle, BRAM), {
      circleId: CIRCLE, preferCircleAddress: true, allowFallback: false,
    });
    expect(resolved.via).toBe(ADDRESS_VIA.CIRCLE);
    expect(resolved.addr).toBe(addressOf(BRAM_SEED));
  });

  it('REFUSES an unproven address — and says so, rather than silently doing nothing', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    const res = await announceAdmin(bundle, { circleAddressProof: undefined });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('unproven-address');
    expect((await rowFor(bundle, ADMIN))?.circleAddress).toBeUndefined();
  });

  it('REFUSES an address whose proof was signed by someone else — seeing an address is not holding it', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    const res = await announceAdmin(bundle, {
      circleAddressProof: signCircleLinkFromSeed(seedOf(99), CIRCLE, CIRCLE, addressOf(ADMIN_SEED), ADMIN),
    });
    expect(res.ok).toBe(false);
    expect((await rowFor(bundle, BRAM))?.circleAddress).toBeUndefined();
  });

  it('REFUSES a proof minted for a DIFFERENT circle (no cross-circle replay)', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    const elsewhere = addressOf(ADMIN_SEED, 'werk-7');
    const res = await announceAdmin(bundle, {
      circleAddress: elsewhere,
      circleAddressProof: proofOf(ADMIN_SEED, 'werk-7', elsewhere),
    });
    expect(res.ok).toBe(false);
    expect((await rowFor(bundle, BRAM))?.circleAddress).toBeUndefined();
  });

  it('a RE-ANNOUNCE of a NEW address is ADDED to the set — the PRIMARY stays the address that joined (2026-09-17: a member\'s primary contact address is their CHOICE, never "whoever announced last")', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);
    expect((await rowFor(bundle, BRAM)).circleAddress).toBe(addressOf(BRAM_SEED));

    // Bram's second device (a box he enrolled) announces its own address in this circle and proves it.
    const NEXT = 11;
    const res = await announce(bundle, { circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT) });
    expect(res.ok).toBe(true);
    expect(res.patched).toBeGreaterThanOrEqual(1);

    const row = await rowFor(bundle, BRAM);
    expect(row.circleAddress, 'enrolling a box does not make it primary by itself').toBe(addressOf(BRAM_SEED));
    expect(row.circleAddressProof).toBe(proofOf(BRAM_SEED));
    expect(row.circleAddresses, 'primary first, the new address kept behind it').toEqual([addressOf(BRAM_SEED), addressOf(NEXT)]);
    // and the fan reaches him primary-first, the box only if the primary does not take the envelope
    const { addr, addrs } = await resolveMemberAddress(row, { circleId: CIRCLE, preferCircleAddress: true });
    expect(addr).toBe(addressOf(BRAM_SEED));
    expect(addrs).toEqual([addressOf(BRAM_SEED), addressOf(NEXT)]);
  });

  it('`primary: true` — the member\'s CHOICE — makes the announced address the primary; a later plain announce from another device does not displace it', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);
    const NEXT = 11, THIRD = 13;
    await announce(bundle, { circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT) });
    // "Make this my primary contact address" — tapped on the box.
    const chose = await announce(bundle, { circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT), primary: true });
    expect(chose.ok).toBe(true);
    expect(chose.patched).toBeGreaterThanOrEqual(1);
    let row = await rowFor(bundle, BRAM);
    expect(row.circleAddress).toBe(addressOf(NEXT));
    expect(row.circleAddresses).toEqual([addressOf(NEXT), addressOf(BRAM_SEED)]);
    // a third device boots and announces — added, not promoted
    await announce(bundle, { circleAddress: addressOf(THIRD), circleAddressProof: proofOf(THIRD) });
    row = await rowFor(bundle, BRAM);
    expect(row.circleAddress).toBe(addressOf(NEXT));
    expect(row.circleAddresses).toEqual([addressOf(NEXT), addressOf(BRAM_SEED), addressOf(THIRD)]);
    // choosing the primary again with the same address writes nothing
    const again = await announce(bundle, { circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT), primary: true });
    expect(again.unchanged).toBe(true);
    // an UNPROVEN primary is refused like any unproven address
    const forged = await announce(bundle, { circleAddress: addressOf(12), circleAddressProof: signCircleLinkFromSeed(seedOf(99), CIRCLE, CIRCLE, addressOf(12), BRAM), primary: true });
    expect(forged.ok).toBe(false);
    expect((await rowFor(bundle, BRAM)).circleAddress).toBe(addressOf(NEXT));
  });

  it('a RE-ANNOUNCE keeps every proven address in the set — nothing is evicted', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    const NEXT = 11;
    await announce(bundle, { circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT) });

    const row = await rowFor(bundle, BRAM);
    expect(row.circleAddress).toBe(addressOf(BRAM_SEED));
    expect(row.circleAddresses, 'primary first, the later proven address kept')
      .toEqual([addressOf(BRAM_SEED), addressOf(NEXT)]);
  });

  it('an UNPROVEN address never enters the set, even when a proven one already exists', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    const res = await announce(bundle, {
      circleAddress: addressOf(12),
      circleAddressProof: signCircleLinkFromSeed(seedOf(99), CIRCLE, CIRCLE, addressOf(12), BRAM),
    });
    expect(res.ok).toBe(false);
    expect((await rowFor(bundle, BRAM)).circleAddresses).toEqual([addressOf(BRAM_SEED)]);
  });

  it('re-announcing an UNCHANGED address writes nothing at all', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    const again = await announce(bundle);
    expect(again.ok).toBe(true);
    expect(again.unchanged).toBe(true);
    expect(again.patched).toBe(0);
    expect(again.created).toBe(0);
  });

  it('the ADMIN — known only as `confirmedBy` — can re-announce, and their row follows', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle, {
      confirmedByCircleAddress: addressOf(ADMIN_SEED),
      confirmedByCircleAddressProof: proofOf(ADMIN_SEED),
    });
    expect((await rowFor(bundle, ADMIN)).circleAddress).toBe(addressOf(ADMIN_SEED));

    // A joiner has no `redeemedBy` row for the admin at all — only the `confirmedBy` half of their
    // own. An announce that patched the first shape only would appear to work and change nothing.
    const NEXT = 13;
    const res = await announce(bundle, {
      memberWebid: ADMIN, circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT, CIRCLE, null, ADMIN),
    });
    expect(res.ok).toBe(true);
    expect((await rowFor(bundle, ADMIN)).circleAddresses, 'added behind the primary — the mirror row follows the same rule').toEqual([addressOf(ADMIN_SEED), addressOf(NEXT)]);
    const chose = await announce(bundle, { memberWebid: ADMIN, circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT, CIRCLE, null, ADMIN), primary: true });
    expect(chose.ok).toBe(true);
    expect((await rowFor(bundle, ADMIN)).circleAddress, 'and the admin\'s choice of primary lands on the mirror row').toBe(addressOf(NEXT));
  });

  it('an address announced for somebody who is not a member is kept, and admits nobody', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    const res = await announce(bundle);            // from === ME, the local peer bridge
    expect(res).toMatchObject({ ok: true, created: 1 });
    expect(await rowFor(bundle, BRAM)).toBeNull();

    // carried to another device of mine in its roster seed: the row says there what it says here
    const rows = (await bundle.itemStore.listOpen({ type: 'membership-redemption' })).filter((r) => r.source?.redeemedBy === BRAM);
    expect(rows).toHaveLength(1);
    const other = await buildBundle();
    await recordJoin(other);
    expect((await callSkill(other.agent, 'recordRosterSeed', { groupId: CIRCLE, rows })).ingested).toBe(1);
    expect(await rowFor(other, BRAM)).toBeNull();
  });

  it('a REMOTE caller may only write their OWN row — `memberWebid` is ignored, never honoured', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    // A remote peer naming SOMEONE ELSE's row: refused outright rather than silently redirected.
    const res = await announce(bundle, {}, 'pk-someone-else');
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('may-only-write-own-row');
    expect(await rowFor(bundle, BRAM), 'nothing written for the member it named').toBeNull();
  });

  it('a REMOTE non-member cannot announce themselves INTO the circle', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    const STRANGER_SEED = 23;
    const res = await callSkill(bundle.agent, 'recordCircleAddressAnnouncement', {
      groupId: CIRCLE,
      circleAddress: addressOf(STRANGER_SEED),
      circleAddressProof: proofOf(STRANGER_SEED, CIRCLE, null, 'pk-stranger'),   // a good proof: membership is what refuses
    }, 'pk-stranger');
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('not-a-member');
    expect(await rowFor(bundle, 'pk-stranger')).toBeNull();
  });

  it('a member who COPIES another member\'s address and proof onto their own row is refused: the proof names the other member', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    const res = await callSkill(bundle.agent, 'recordCircleAddressAnnouncement', {
      groupId: CIRCLE, circleAddress: addressOf(BRAM_SEED), circleAddressProof: proofOf(BRAM_SEED),
    }, ADMIN);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('unproven-address');
    expect((await rowFor(bundle, ADMIN))?.circleAddresses ?? []).not.toContain(addressOf(BRAM_SEED));
  });

  it('one address, one member: a proof that names a SECOND member for an address another member holds is refused', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    // the key behind Bram's address signs a proof naming the admin (the key holder colluding, or one person reusing it)
    const res = await callSkill(bundle.agent, 'recordCircleAddressAnnouncement', {
      groupId: CIRCLE, circleAddress: addressOf(BRAM_SEED), circleAddressProof: proofOf(BRAM_SEED, CIRCLE, null, ADMIN),
    }, ADMIN);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('address-held-by-another-member');
    expect((await rowFor(bundle, ADMIN))?.circleAddress).not.toBe(addressOf(BRAM_SEED));
    expect((await rowFor(bundle, BRAM)).circleAddress, 'the earlier holder keeps it').toBe(addressOf(BRAM_SEED));
  });

  it('a REMOTE member CAN re-announce their own address (the ordinary re-announce over the wire)', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);

    const res = await callSkill(bundle.agent, 'recordCircleAddressAnnouncement', {
      groupId: CIRCLE,
      circleAddress: addressOf(ADMIN_SEED),
      circleAddressProof: proofOf(ADMIN_SEED),
    }, ADMIN);
    expect(res.ok).toBe(true);
    expect((await rowFor(bundle, ADMIN)).circleAddress).toBe(addressOf(ADMIN_SEED));
  });
});

describe('the fan-out tries a member\'s proven address SET in order (primary first)', () => {
  const NEXT = 11;

  /** Bram proven on TWO addresses: the one he CHOSE as primary (`primary: true`) + the original (kept in the set). */
  async function bundleWithTwoBramAddresses(reliableSend) {
    const bundle = await buildBundle(reliableSend);
    await recordJoin(bundle);
    await seedBram(bundle);
    await announce(bundle, { circleAddress: addressOf(NEXT), circleAddressProof: proofOf(NEXT), primary: true });
    return bundle;
  }

  const bramAddrs = (sends) => sends.filter((a) => a === addressOf(NEXT) || a === addressOf(BRAM_SEED));

  it('falls to the SECOND proven address when the first reports not-delivered', async () => {
    const sends = [];
    const bundle = await bundleWithTwoBramAddresses(async (addr) => {
      sends.push(addr);
      // The re-announced primary answers nowhere; the surviving earlier address still delivers.
      if (addr === addressOf(NEXT)) return { held: false, delivered: false };
      return { held: false, delivered: true };
    });

    await callSkill(bundle.agent, 'broadcastCircleChatStatement',
      { groupId: CIRCLE, event: { body: { hash: 'h-set' }, sig: 's-set' }, msgId: 'm-set-1', ts: 1 });

    expect(bramAddrs(sends), 'primary tried first, then the kept earlier address')
      .toEqual([addressOf(NEXT), addressOf(BRAM_SEED)]);
  });

  it('stops at the FIRST address that takes the envelope — one member, one delivery', async () => {
    const sends = [];
    const bundle = await bundleWithTwoBramAddresses(async (addr) => {
      sends.push(addr);
      return { held: false, delivered: true };
    });

    await callSkill(bundle.agent, 'broadcastCircleChatStatement',
      { groupId: CIRCLE, event: { body: { hash: 'h-set' }, sig: 's-set' }, msgId: 'm-set-2', ts: 2 });

    expect(bramAddrs(sends), 'the primary delivered, so the set stops there').toEqual([addressOf(NEXT)]);
  });
});

describe('broadcastCircleAddresses — the send half', () => {
  it('refuses to put an unprovable announcement on the wire at all', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    const res = await callSkill(bundle.agent, 'broadcastCircleAddresses', {
      groupId: CIRCLE,
      announcements: [{
        circleId: CIRCLE, memberWebid: BRAM,
        circleAddress: addressOf(BRAM_SEED), circleAddressProof: 'nonsense',
      }],
    });
    expect(res.error).toBe('no-proven-announcements');
  });

  it('fans the proven ones (and only those) to the circle', async () => {
    const bundle = await buildBundle();
    await recordJoin(bundle);
    await seedBram(bundle);

    const res = await callSkill(bundle.agent, 'broadcastCircleAddresses', {
      groupId: CIRCLE,
      announcements: [
        { circleId: CIRCLE, memberWebid: BRAM, circleAddress: addressOf(BRAM_SEED), circleAddressProof: proofOf(BRAM_SEED) },
        { circleId: CIRCLE, memberWebid: 'pk-nobody', circleAddress: addressOf(31), circleAddressProof: 'forged' },
      ],
    });
    expect(res.error).toBeUndefined();
    expect(res.attempted, 'the circle had members to fan to').toBeGreaterThan(0);
  });
});
