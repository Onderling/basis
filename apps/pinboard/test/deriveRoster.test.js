/**
 * deriveRoster — unit tests (Connectivity Phase 1, Part A / B1 regression net).
 *
 * The load-bearing assertion is the B1 regression: a COLD/empty MemberMap must
 * NOT empty the roster when the durable redemption trail has members. Also
 * covers: founder-without-a-redemption, the joiner learning the admin via
 * `confirmedBy`, display-field left-join, and key backfill from the trail.
 */
import { describe, it, expect, vi } from 'vitest';
import { signJoinPair, signSpine, AgentIdentity, deriveCircleAddress, signCircleLinkFromSeed, Bootstrap } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { deriveRoster, proveLinksAhead } from '../src/lib/deriveRoster.js';

const redemption = (over = {}) => ({
  type: 'membership-redemption',
  source: { groupId: 'g1', ...over },
});

describe('deriveRoster', () => {
  it('derives N members from N redemptions, with keys from the trail', () => {
    const roster = deriveRoster({
      redemptions: [
        redemption({ redeemedBy: 'B', signingPublicKey: 'pkB', sealingPublicKey: 'skB', circleAddress: 'addrB' }),
        redemption({ redeemedBy: 'C', signingPublicKey: 'pkC' }),
      ],
    });
    expect(roster.map((m) => m.webid).sort()).toEqual(['B', 'C']);
    const b = roster.find((m) => m.webid === 'B');
    expect(b.pubKey).toBe('pkB');
    expect(b.sealingPublicKey).toBe('skB');
    expect(b.circleAddress).toBe('addrB');
    expect(b.role).toBe('member');
  });

  it('B1 regression: a COLD/empty MemberMap still yields a full roster', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', signingPublicKey: 'pkB' })],
      founderWebids: ['A'],
    });
    expect(roster.map((m) => m.webid).sort()).toEqual(['A', 'B']);
  });

  it('includes the founder (role admin) even with no redemption of their own', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', signingPublicKey: 'pkB' })],
      founderWebids: ['A'],
    });
    expect(roster.find((m) => m.webid === 'A')?.role).toBe('admin');
    expect(roster.find((m) => m.webid === 'B')?.role).toBe('member');
  });

  it('joiner side: learns the admin via confirmedBy (peer channel)', () => {
    // The joiner's OWN trail: only their redemption, carrying confirmedBy=admin.
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', confirmedBy: 'A', channel: 'peer', signingPublicKey: 'pkB' })],
    });
    expect(roster.map((m) => m.webid).sort()).toEqual(['A', 'B']);
    expect(roster.find((m) => m.webid === 'A')?.role).toBe('admin');
    expect(roster.find((m) => m.webid === 'B')?.role).toBe('member');
  });

  it('joiner side: the admin row carries their per-circle address + signing key', () => {
    // Recorded (proof-verified) by `recordRemoteRedemption` when the redeem RESPONSE carried it. Without
    // both halves a send to the admin falls through to their global key — refused when the per-user
    // address fallback is off — and the address cannot be bound to an identity key for sealing.
    const roster = deriveRoster({
      redemptions: [redemption({
        redeemedBy: 'B', confirmedBy: 'A', channel: 'peer', confirmedByCircleAddress: 'addrA-in-g1',
      })],
    });
    const a = roster.find((m) => m.webid === 'A');
    expect(a.circleAddress).toBe('addrA-in-g1');
    expect(a.pubKey).toBe('A');
  });

  it('ignores confirmedBy when the channel is not peer', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', confirmedBy: 'A', channel: 'intro' })],
    });
    expect(roster.map((m) => m.webid)).toEqual(['B']);
  });

  it('a row is the trail\'s: nothing is joined in from outside the circle\'s record', () => {
    const roster = deriveRoster({ redemptions: [redemption({ redeemedBy: 'B', signingPublicKey: 'pkB' })] });
    expect(roster.map((m) => m.webid)).toEqual(['B']);
    expect(roster[0].pubKey).toBe('pkB');
    expect(roster[0].tags).toBeUndefined();
  });

  it('the founder\'s per-circle address comes from their creation statement, through the same proof gate as a joiner\'s', () => {
    const seed = Bootstrap.fromMnemonic(Bootstrap.create().mnemonic).deriveAgentSeed('founder');
    const addr = deriveCircleAddress(seed, 'g1');
    const proof = signCircleLinkFromSeed(seed, 'g1', 'g1', addr, 'A');
    const ok = deriveRoster({ founderWebids: ['A'], founderFacts: { A: { groupId: 'g1', circleAddress: addr, circleAddressProof: proof } } });
    const a = ok.find((m) => m.webid === 'A');
    expect([a.role, a.circleAddress]).toEqual(['admin', addr]);
    expect(a.circleAddresses).toEqual([addr]);
    // a proof for another circle, or none, projects no address
    const otherProof = signCircleLinkFromSeed(seed, 'g1', 'g2', addr, 'A');
    const bad = deriveRoster({ founderWebids: ['A'], founderFacts: { A: { groupId: 'g1', circleAddress: addr, circleAddressProof: otherProof } } });
    expect(bad.find((m) => m.webid === 'A').circleAddress).toBeUndefined();
  });

  it('the founder\'s handle is the one their creation statement says, until they say another', () => {
    const roster = deriveRoster({ founderWebids: ['A'], founderFacts: { A: { groupId: 'g1', handle: 'anna' } } });
    expect(roster.find((m) => m.webid === 'A')?.handle).toBe('anna');
  });

  it('leaves an unknown key absent (undefined), never a null placeholder', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', sealingPublicKey: 'skB' })],
      founderWebids: ['A'],
    });
    // A has no sealingPublicKey anywhere → the key must be ABSENT, not null.
    const a = roster.find((m) => m.webid === 'A');
    expect(a.sealingPublicKey).toBeUndefined();
    expect('sealingPublicKey' in a).toBe(false);
  });

  it('never downgrades an admin to a member across rows', () => {
    const roster = deriveRoster({
      redemptions: [
        redemption({ redeemedBy: 'A', role: 'member' }),   // a stray member-role row
      ],
      founderWebids: ['A'],                                 // but A is the founder → admin
    });
    expect(roster.find((m) => m.webid === 'A')?.role).toBe('admin');
  });

  it('returns [] for a fully empty input (caller falls back to the cache)', () => {
    expect(deriveRoster({})).toEqual([]);
  });

  // ── The per-circle address SET — a second PROVEN address must not evict the first ─────────────────────
  describe('the per-circle address set (circleAddresses)', () => {
    // REAL proofs: an address only enters the set when `verifyCircleLink` accepts its proof, so the
    // test addresses are genuinely derived and genuinely signed, exactly as a device would.
    const seedOf  = (n) => new Uint8Array(32).fill(n);
    const addrOf  = (n) => deriveCircleAddress(seedOf(n), 'g1');
    const proofOf = (n, m = 'B') => signCircleLinkFromSeed(seedOf(n), 'g1', 'g1', addrOf(n), m);

    it('a second PROVEN address (a later trail row) joins the set — and the FIRST survives', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
          redemption({ redeemedBy: 'B', circleAddress: addrOf(2), circleAddressProof: proofOf(2) }),
        ],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddress, 'the primary slot keeps the FIRST address').toBe(addrOf(1));
      expect(b.circleAddresses, 'both proven addresses, primary first').toEqual([addrOf(1), addrOf(2)]);
    });

    it('the CEREMONY COMMITMENT on the row (who may retire this member: their owner root) is what they brought when they joined', () => {
      const commitment = 'c0ffee'.padEnd(64, '0');
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) })],
        joinPairs: { B: { commitment, personKey: { version: 1, pubKey: 'B-1' }, hash: 'h' } },
      });
      expect(roster.find((m) => m.webid === 'B').ceremonyCommitment).toBe(commitment);
      // brought nothing → nothing on the row, also when the trail row says one (a row without one cannot be revoked by statement — deny)
      const bare = deriveRoster({
        redemptions: [redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1), ceremonyCommitment: commitment })],
      });
      expect(bare.find((m) => m.webid === 'B').ceremonyCommitment).toBeUndefined();
    });

    it('the patched row shape — primary + plural extras — folds to the full set', () => {
      // The shape `recordCircleAddress` writes after a re-announce: the new primary in the scalar
      // slot, the previously proven pair demoted into `circleAddresses`.
      const roster = deriveRoster({
        redemptions: [redemption({
          redeemedBy: 'B',
          circleAddress: addrOf(2), circleAddressProof: proofOf(2),
          circleAddresses: [{ address: addrOf(1), proof: proofOf(1) }],
        })],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddress).toBe(addrOf(2));
      expect(b.circleAddresses).toEqual([addrOf(2), addrOf(1)]);
    });

    it('an UNPROVEN second address is refused — deny-by-default, never a silent admit', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
          // A proof signed by SOMEONE ELSE's key: seeing an address is not holding it.
          redemption({ redeemedBy: 'B', circleAddress: addrOf(2), circleAddressProof: proofOf(3) }),
          // No proof at all, in both carrier shapes.
          redemption({ redeemedBy: 'B', circleAddress: addrOf(4) }),
          redemption({ redeemedBy: 'B', circleAddresses: [{ address: addrOf(5) }] }),
        ],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddresses, 'only the proven address is in the set').toEqual([addrOf(1)]);
    });

    it('a LEGACY single-address row still folds — primary kept, the set is that address alone', () => {
      // Pre-set trail: an address recorded before proofs rode along (trusted at write). The primary
      // keeps working, and it leads the set — but a proofless row cannot GROW the set.
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: 'B', circleAddress: 'addrB-legacy' })],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddress).toBe('addrB-legacy');
      expect(b.circleAddresses).toEqual(['addrB-legacy']);
    });

    it('a row with no address at all projects NO circleAddresses key', () => {
      const roster = deriveRoster({ redemptions: [redemption({ redeemedBy: 'B' })] });
      const b = roster.find((m) => m.webid === 'B');
      expect('circleAddresses' in b).toBe(false);
    });

    it('the admin (confirmedBy) row folds a set through the same gate', () => {
      const roster = deriveRoster({
        redemptions: [redemption({
          redeemedBy: 'B', confirmedBy: 'A', channel: 'peer',
          confirmedByCircleAddress: addrOf(5), confirmedByCircleAddressProof: proofOf(5, 'A'),
          confirmedByCircleAddresses: [
            { address: addrOf(6), proof: proofOf(6, 'A') },
            { address: addrOf(7), proof: proofOf(3, 'A') },   // forged ⇒ refused
          ],
        })],
      });
      const a = roster.find((m) => m.webid === 'A');
      expect(a.circleAddress).toBe(addrOf(5));
      expect(a.circleAddresses).toEqual([addrOf(5), addrOf(6)]);
    });

    it('address-revoke retires an extra from the set — deny-wins over its announce', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
          redemption({ redeemedBy: 'B', circleAddress: addrOf(2), circleAddressProof: proofOf(2) }),
        ],
        spineStatements: [{ kind: 'address-revoke', author: 'B', subject: addrOf(2) }],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddress).toBe(addrOf(1));
      expect(b.circleAddresses).toEqual([addrOf(1)]);
    });

    it('a retired address stays on the row with the position of its revocation (L83)', () => {
      const roster = deriveRoster({
        redemptions: [redemption({
          redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1),
          circleAddresses: [{ address: addrOf(2), proof: proofOf(2) }],
        })],
        spineStatements: [{ kind: 'address-revoke', author: 'B', subject: addrOf(2), atSeq: 77 }],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddresses).toEqual([addrOf(1)]);
      expect(b.retiredAddresses).toEqual([{ address: addrOf(2), atSeq: 77, held: true }]);
      // the earliest revocation position wins; an unknown position retires without a position
      const twice = deriveRoster({
        redemptions: [redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1), circleAddresses: [{ address: addrOf(2), proof: proofOf(2) }] })],
        spineStatements: [
          { kind: 'address-revoke', author: 'B', subject: addrOf(2), atSeq: 90 },
          { kind: 'address-revoke', author: 'B', subject: addrOf(2), atSeq: 70 },
        ],
      });
      expect(twice.find((m) => m.webid === 'B').retiredAddresses).toEqual([{ address: addrOf(2), atSeq: 70, held: true }]);
    });

    it('the LOSS TAKEOVER: a revoked PRIMARY hands the slot to the first surviving address', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
          redemption({ redeemedBy: 'B', circleAddress: addrOf(2), circleAddressProof: proofOf(2) }),
        ],
        spineStatements: [{ kind: 'address-revoke', author: 'B', subject: addrOf(1) }],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b.circleAddress, 'the surviving device takes the primary slot').toBe(addrOf(2));
      expect(b.circleAddresses).toEqual([addrOf(2)]);
    });

    it('SELF-SUBJECT: a revocation only ever acts on the AUTHOR\'s own row', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
          redemption({ redeemedBy: 'C', circleAddress: addrOf(3), circleAddressProof: proofOf(3) }),
        ],
        // C tries to revoke B's address: the statement lands in C's OWN bucket and touches nothing
        spineStatements: [{ kind: 'address-revoke', author: 'C', subject: addrOf(1) }],
      });
      expect(roster.find((m) => m.webid === 'B').circleAddresses).toEqual([addrOf(1)]);
      expect(roster.find((m) => m.webid === 'C').circleAddresses).toEqual([addrOf(3)]);
    });

    it('a retirement that names an address its author never held is listed WITHOUT `held`; one of their own carries it', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
          redemption({ redeemedBy: 'C', circleAddress: addrOf(3), circleAddressProof: proofOf(3, 'C'), circleAddresses: [{ address: addrOf(4), proof: proofOf(4, 'C') }] }),
        ],
        // C retires an address of their own, B's address, and one nobody holds yet (a newcomer's, say)
        spineStatements: [
          { kind: 'address-revoke', author: 'C', subject: addrOf(4), atSeq: 5 },
          { kind: 'address-revoke', author: 'C', subject: addrOf(1), atSeq: 6 },
          { kind: 'address-revoke', author: 'C', subject: addrOf(9), atSeq: 7 },
        ],
      });
      // what the sender check reads (circleSenderAuthorization.js): only the first is an address C's row held
      expect(roster.find((m) => m.webid === 'C').retiredAddresses).toEqual([
        { address: addrOf(4), atSeq: 5, held: true }, { address: addrOf(1), atSeq: 6 }, { address: addrOf(9), atSeq: 7 },
      ]);
      expect(roster.find((m) => m.webid === 'B').retiredAddresses, 'B retired nothing').toBeUndefined();
    });

    it('a member whose EVERY address is revoked keeps the row, loses the address keys', () => {
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) }),
        ],
        spineStatements: [{ kind: 'address-revoke', author: 'B', subject: addrOf(1) }],
      });
      const b = roster.find((m) => m.webid === 'B');
      expect(b, 'the MEMBER remains — only their addresses retire').toBeTruthy();
      expect('circleAddress' in b).toBe(false);
      expect('circleAddresses' in b).toBe(false);
    });

    it('no rule of the circle\'s cuts a member\'s addresses: one address per persona per circle, so there is no device count to cap', () => {
      // A circle once capped each member's devices (`maxDevicesPerMember`). Since one address per persona per circle
      // (decisions.md 2026-10-31) a person's devices share the address, so the cap counted nothing; it was removed.
      const redemptions = [1, 2, 3].map((i) => redemption({ redeemedBy: 'B', circleAddress: addrOf(i), circleAddressProof: proofOf(i) }));
      const row = deriveRoster({ redemptions, rules: { maxDevicesPerMember: 1 } }).find((m) => m.webid === 'B');
      expect(row.circleAddresses).toEqual([addrOf(1), addrOf(2), addrOf(3)]);
    });
  });

  // ── The membership SPINE folds DENY-WINS on top of the trail head (the safe cutover) ──────────────────
  describe('spine fold (deny-wins over the trail head)', () => {
    const stmt = (id, kind, subject) => signSpine(id, { kind, circleId: 'g1', subject }).body;

    it('a valid evict on the spine DROPS a trail member; the rest of the trail stands', async () => {
      // The webid==key namespace the fold needs: everyone is keyed by their signing pubKey.
      const founder = await AgentIdentity.generate(new VaultMemory());
      const bea = await AgentIdentity.generate(new VaultMemory());
      const cor = await AgentIdentity.generate(new VaultMemory());
      const roster = deriveRoster({
        redemptions: [
          redemption({ redeemedBy: bea.pubKey, signingPublicKey: bea.pubKey }),
          redemption({ redeemedBy: cor.pubKey, signingPublicKey: cor.pubKey }),
        ],
        founderWebids: [founder.pubKey],
        spineStatements: [stmt(founder, 'evict', bea.pubKey)],   // founder (admin) evicts bea
      });
      const ids = roster.map((m) => m.webid).sort();
      expect(ids).toContain(founder.pubKey);
      expect(ids).toContain(cor.pubKey);
      expect(ids).not.toContain(bea.pubKey);
    });

    it('a REMOVED member\'s later statements are stored but change nothing: no role, no evict, no way back in by its own join', async () => {
      // The membership lane does not refuse by today's roster (that lane is where the roster comes from, and a statement
      // made before a removal that lands late must still count): so the fold is where a removed author has no effect.
      const founder = await AgentIdentity.generate(new VaultMemory());
      const bea = await AgentIdentity.generate(new VaultMemory());
      const cor = await AgentIdentity.generate(new VaultMemory());
      const base = {
        redemptions: [
          redemption({ redeemedBy: bea.pubKey, signingPublicKey: bea.pubKey }),
          redemption({ redeemedBy: cor.pubKey, signingPublicKey: cor.pubKey }),
        ],
        founderWebids: [founder.pubKey],
      };
      // bea came in as every member does since the membership rider: her own join, naming her redemption row
      const beaJoin = signSpine(bea, { kind: 'join', circleId: 'g1', subject: bea.pubKey, payload: { redemptionRef: 'r-bea' } }).body;
      const removed = [beaJoin, signSpine(founder, { kind: 'evict', circleId: 'g1', subject: bea.pubKey, deps: [beaJoin.hash] }).body];
      const shape = (r) => r.map((m) => [m.webid, m.role ?? null]).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
      const before = shape(deriveRoster({ ...base, spineStatements: removed }));
      for (const [kind, subject, payload] of [
        ['role', bea.pubKey, { role: 'admin' }],
        ['role', cor.pubKey, { role: 'admin' }],
        ['evict', cor.pubKey, undefined],
        ['join', bea.pubKey, { redemptionRef: 'r-bea' }],   // her OLD row again: a redemption admits once
        ['join', bea.pubKey, {}],
        ['member-props', bea.pubKey, { handle: 'still here' }],
      ]) {
        // signed AFTER the evict, having seen it (a dep on it): it folds at a greater depth, not concurrently (where a
        // removal would win anyway and prove nothing)
        const late = signSpine(bea, { kind, circleId: 'g1', subject, parent: beaJoin.hash, deps: [removed[1].hash], ...(payload ? { payload } : {}) }).body;
        expect(shape(deriveRoster({ ...base, spineStatements: [...removed, late] })), `the removed member's ${kind} on ${subject === bea.pubKey ? 'itself' : 'cor'} changed the roster`).toEqual(before);
      }
    });

    it('the AUTHORITATIVE fold admits a folded-in member ahead of their trail row (the rider cutover)', async () => {
      // The membership-rider cutover: the statements handed to deriveRoster are VERIFIED with their key-ref
      // bindings resolved (the rail's read / the store path's resolver) — unverifiable/foreign statements
      // are dropped BEFORE the fold (see circleScopedSpineSigner: a forged binding never reaches here), so
      // the fold itself is authoritative: a verified join adds the member, with a minimal row until the
      // trail backfills display fields. The old strengthen-only interim (foreign joins ignored at the fold)
      // is retired with the signer settlement.
      const joiner = await AgentIdentity.generate(new VaultMemory());
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: 'B' })],
        // resolved as the read resolves it (author key → the member's webid): a SELF-signed join
        spineStatements: [{ ...stmt(joiner, 'join', 'NEW-MEMBER'), author: 'NEW-MEMBER' }],
        foldAuthoritative: true,
      });
      expect(roster.map((m) => m.webid).sort()).toEqual(['B', 'NEW-MEMBER']);   // admitted, B kept
    });

    it('the join-time handle rides the spine onto the row of a device that holds NO trail for the joiner', async () => {
      // B's device folds C's join from the spine; C's redemption row lives in the admin's store and never
      // arrives here. Before this, C rendered as `peer-…` on every device but the admin's (walked 2026-09-14).
      const joiner = await AgentIdentity.generate(new VaultMemory());
      const join = { ...signSpine(joiner, { kind: 'join', circleId: 'g1', subject: 'NEW-MEMBER', payload: { peerDisplay: 'cee' } }).body, author: 'NEW-MEMBER' };   // resolved: a self-signed join
      const roster = deriveRoster({ redemptions: [], spineStatements: [join], foldAuthoritative: true });
      expect(roster.find((m) => m.webid === 'NEW-MEMBER')?.handle).toBe('cee');
    });

    it('a member\'s OWN later statement (`member-props`) is the authority for handle · displayName · avatarRef — it beats the join-time handle (2026-09-21)', async () => {
      // The one road for a name change: the member's self-signed `member-props` on the membership lane (the note
      // `NOTE-member-props-on-the-membership-lane.md`). A value the fold holds from the member's own statement wins
      // over the join-time handle.
      const joiner = await AgentIdentity.generate(new VaultMemory());
      const join = { ...signSpine(joiner, { kind: 'join', circleId: 'g1', subject: 'NEW-MEMBER', payload: { peerDisplay: 'cee' } }).body, author: 'NEW-MEMBER' };   // resolved: a self-signed join
      // the statement is self-subject: subject === the member's own ref (`authorRef`) — the fold's rule
      const props = signSpine(joiner, { kind: 'member-props', circleId: 'g1', subject: 'NEW-MEMBER', parent: join.hash,
        payload: { authorRef: 'NEW-MEMBER', handle: 'cee-now', displayName: 'Cee Now', avatarRef: 'media:av1' } }).body;
      const roster = deriveRoster({
        redemptions: [], spineStatements: [join, props], foldAuthoritative: true,
      });
      const row = roster.find((m) => m.webid === 'NEW-MEMBER');
      expect(row?.handle).toBe('cee-now');
      expect(row?.displayName).toBe('Cee Now');
      expect(row?.avatarRef).toBe('media:av1');
    });

    it('…and for the PERSONA PROPERTIES (step two, 2026-09-22): the map the member said on the lane is the row\'s, whole', async () => {
      const joiner = await AgentIdentity.generate(new VaultMemory());
      const join = { ...signSpine(joiner, { kind: 'join', circleId: 'g1', subject: 'NEW-MEMBER', payload: { peerDisplay: 'cee' } }).body, author: 'NEW-MEMBER' };   // resolved: a self-signed join
      const props = signSpine(joiner, { kind: 'member-props', circleId: 'g1', subject: 'NEW-MEMBER', parent: join.hash,
        payload: { authorRef: 'NEW-MEMBER', personaProperties: { region: 'zuid' } } }).body;
      const roster = deriveRoster({
        redemptions: [], spineStatements: [join, props], foldAuthoritative: true,
      });
      const row = roster.find((m) => m.webid === 'NEW-MEMBER');
      expect(row?.personaProperties, 'the withdrawn picture is gone — the map is replaced, not merged').toEqual({ region: 'zuid' });
      expect(row?.said?.personaProperties).toEqual({ region: 'zuid' });
    });
  });

  // ── HOW an admin came to be one, carried onto the row (`adminVia`) ────────────────────────────────
  // Three ways in — you made the circle, an admin promoted you, or the circle was left without an
  // admin and the fold handed it to you — and all three used to render as the same word. The third
  // is the one nobody chose, and it is the one worth being able to say.
  describe('admin provenance (adminVia)', () => {
    const stmt = (id, kind, subject, payload) =>
      signSpine(id, { kind, circleId: 'g1', subject, ...(payload ? { payload } : {}) }).body;

    it('a FOUNDER admin says founder; a plain member says nothing at all', async () => {
      const founder = await AgentIdentity.generate(new VaultMemory());
      const bea = await AgentIdentity.generate(new VaultMemory());
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: bea.pubKey, signingPublicKey: bea.pubKey })],
        founderWebids: [founder.pubKey],
        spineStatements: [stmt(bea, 'join', bea.pubKey)],
        foldAuthoritative: true,
      });
      expect(roster.find((m) => m.webid === founder.pubKey).adminVia).toBe('founder');
      const member = roster.find((m) => m.webid === bea.pubKey);
      expect(member.role).toBe('member');
      expect(member.adminVia).toBeUndefined();
    });

    it('a PROMOTED admin says role — a decision a person took, told apart from founding', async () => {
      const founder = await AgentIdentity.generate(new VaultMemory());
      const bea = await AgentIdentity.generate(new VaultMemory());
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: bea.pubKey, signingPublicKey: bea.pubKey })],
        founderWebids: [founder.pubKey],
        spineStatements: [stmt(founder, 'role', bea.pubKey, { role: 'admin' })],
        foldAuthoritative: true,
      });
      const promoted = roster.find((m) => m.webid === bea.pubKey);
      expect(promoted.role).toBe('admin');
      expect(promoted.adminVia).toBe('role');
      // …and the founder beside them still reads as the founder — the two are distinguishable.
      expect(roster.find((m) => m.webid === founder.pubKey).adminVia).toBe('founder');
    });

    it('a CARETAKER says caretaker:<hash> — nobody appointed them, the circle was left without one', async () => {
      const founder = await AgentIdentity.generate(new VaultMemory());
      const bea = await AgentIdentity.generate(new VaultMemory());
      // The only admin walks out. The circle keeps a member, so the fold hands it to her: no vote,
      // no decision, nobody asked. The hash names the departure that emptied the admin set, so the
      // same handover has the same name on every device.
      const departure = stmt(founder, 'leave', founder.pubKey);
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: bea.pubKey, signingPublicKey: bea.pubKey })],
        founderWebids: [founder.pubKey],
        spineStatements: [departure],
        foldAuthoritative: true,
      });
      const caretaker = roster.find((m) => m.webid === bea.pubKey);
      expect(caretaker.role).toBe('admin');
      expect(caretaker.adminVia).toBe(`caretaker:${departure.hash}`);
      // Distinguishable from BOTH the other two — which is the whole point of carrying it.
      expect(caretaker.adminVia).not.toBe('founder');
      expect(caretaker.adminVia).not.toBe('role');
      expect(roster.find((m) => m.webid === founder.pubKey)).toBeUndefined();   // they did leave
    });

    it('an admin the TRAIL alone explains claims nothing — admitting people is not founding', async () => {
      // The seed the spine folds onto is the trail head, where whoever admitted someone is an admin
      // whether they founded the circle or were promoted into it. The fold calls every seeded admin
      // a founder (its seed IS the cutover roster); here that would be a guess, so the row says
      // nothing rather than claiming foundership.
      const admitter = await AgentIdentity.generate(new VaultMemory());
      const bea = await AgentIdentity.generate(new VaultMemory());
      const roster = deriveRoster({
        redemptions: [redemption({
          redeemedBy: bea.pubKey, confirmedBy: admitter.pubKey, channel: 'peer', signingPublicKey: bea.pubKey,
        })],
        spineStatements: [stmt(bea, 'join', bea.pubKey)],
        foldAuthoritative: true,
      });
      const a = roster.find((m) => m.webid === admitter.pubKey);
      expect(a.role).toBe('admin');            // the trail still says they run the circle…
      expect(a.adminVia).toBeUndefined();      // …but not why, and nothing here invents a reason
    });

    it('no statements at all ⇒ no provenance on anyone (the pre-spine roster is unchanged)', () => {
      const roster = deriveRoster({
        redemptions: [redemption({ redeemedBy: 'B', signingPublicKey: 'pkB' })],
        founderWebids: ['A'],
      });
      expect(roster.every((m) => m.adminVia === undefined)).toBe(true);
      expect(roster.find((m) => m.webid === 'A').role).toBe('admin');
    });
  });
});

describe('W10 — a person\'s chosen handle reaches BOTH rosters (2026-08-29)', () => {
  // The walk: the joiner typed "telefoon" in the wizard; the admin's roster showed a raw address, and
  // the admin appeared on the joiner's phone as a raw uppercased key even though the admin's own row
  // carries handle "nieuwe-buur". The redemption row on the admin DID carry `peerDisplay: 'handletest'`
  // (measured against a live circle) — the fold simply never projected it onto the row.
  it('projects the joiner\'s peerDisplay as their handle (self-asserted display, same trust as their address)', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', signingPublicKey: 'pkB', peerDisplay: 'handletest' })],
    });
    expect(roster.find((m) => m.webid === 'B')?.handle).toBe('handletest');
  });

  it('projects the admin\'s display that rode back on the redeem reply as the admin\'s handle', () => {
    const roster = deriveRoster({
      redemptions: [redemption({
        redeemedBy: 'me', signingPublicKey: 'pkMe', channel: 'peer',
        confirmedBy: 'A', confirmedByDisplay: 'nieuwe-buur',
      })],
    });
    expect(roster.find((m) => m.webid === 'A')?.handle).toBe('nieuwe-buur');
    expect(roster.find((m) => m.webid === 'A')?.role).toBe('admin');
  });

  it('the handle a member chose at join is their handle on the roster, until they say another', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', signingPublicKey: 'pkB', peerDisplay: 'old-handle' })],
    });
    expect(roster.find((m) => m.webid === 'B')?.handle).toBe('old-handle');
  });
});

describe('the roster row carries the member\'s CURRENT person key (the person-key head)', () => {
  it('a verified person-key statement lands on the row; the highest version is current; nobody announces for another', () => {
    const roster = deriveRoster({
      redemptions: [redemption({ redeemedBy: 'B', circleAddress: 'addrB' }), redemption({ redeemedBy: 'C', circleAddress: 'addrC' })],
      spineStatements: [
        { kind: 'person-key', author: 'B', subject: 'B', payload: { version: 1, pubKey: 'B-1' } },
        { kind: 'person-key', author: 'B', subject: 'B', payload: { version: 2, pubKey: 'B-2' } },
        { kind: 'person-key', author: 'C', subject: 'B', payload: { version: 9, pubKey: 'FORGED' } },   // self-subject: ignored
      ],
    });
    expect(roster.find((m) => m.webid === 'B').personKey).toEqual({ version: 2, pubKey: 'B-2' });
    expect('personKey' in roster.find((m) => m.webid === 'C'), 'no announcement → no key on the row').toBe(false);
  });
});

describe('the FIRST person key rides the join (option A) — the row carries it before any ceremony', () => {
  it('the key a member brought, on the join an admin signed, lands on the row; one only written there does not; a root-revealed statement supersedes it', async () => {
    const founder = await AgentIdentity.generate(new VaultMemory());
    const bea = await AgentIdentity.generate(new VaultMemory());
    const base = { redemptions: [redemption({ redeemedBy: bea.pubKey, signingPublicKey: bea.pubKey })], founderWebids: [founder.pubKey], foldAuthoritative: true };
    const joined = (payload) => signSpine(founder, { kind: 'join', circleId: 'g1', subject: bea.pubKey, payload }).body;
    const keyOf = (spineStatements) => deriveRoster({ ...base, spineStatements }).find((m) => m.webid === bea.pubKey)?.personKey;
    expect(keyOf([joined({ personKey: { version: 1, pubKey: 'written' } })])).toBeUndefined();
    const join = joined({ joinPair: signJoinPair(bea, { circleId: 'g1', commitment: 'c', personKey: { version: 1, pubKey: 'bea-1' } }) });
    expect(keyOf([join])).toEqual({ version: 1, pubKey: 'bea-1' });
    const rotated = signSpine(bea, { kind: 'person-key', circleId: 'g1', subject: bea.pubKey, parent: join.hash, payload: { authorRef: bea.pubKey, version: 2, pubKey: 'bea-2' } }).body;
    expect(keyOf([join, rotated])).toEqual({ version: 2, pubKey: 'bea-2' });
  });
});

describe('a PROVEN function profile (L389): from the statement that admitted it, never from the row', () => {
  it("an admin-signed join for a bot gives the row provenKind 'function'; a member's self-said kind gives none", async () => {
    const founder = await AgentIdentity.generate(new VaultMemory());
    const bot = await AgentIdentity.generate(new VaultMemory());
    const person = await AgentIdentity.generate(new VaultMemory());
    const roster = deriveRoster({
      redemptions: [
        redemption({ redeemedBy: bot.pubKey, signingPublicKey: bot.pubKey }),
        redemption({ redeemedBy: person.pubKey, signingPublicKey: person.pubKey }),
      ],
      founderWebids: [founder.pubKey],
      foldAuthoritative: true,
      spineStatements: [
        signSpine(founder, { kind: 'join', circleId: 'g1', subject: bot.pubKey, payload: { kind: 'function' } }).body,
        // the person says it of themselves (a self-signed join claiming it): ignored for authority
        signSpine(person, { kind: 'join', circleId: 'g1', subject: person.pubKey, payload: { kind: 'function' } }).body,
      ],
    });
    expect(roster.find((m) => m.webid === bot.pubKey)?.provenKind).toBe('function');
    expect(roster.find((m) => m.webid === person.pubKey)?.provenKind).toBeUndefined();
    // the LABEL rides with the admission too: a member's roster says 'bot' from the join, not only once the bot's own
    // member-props reach it — and a person's self-said word proves nothing, so its row gets no label from here
    expect(roster.find((m) => m.webid === bot.pubKey)?.kind, 'the proven bot has no label until its own word arrives').toBe('function');
    expect(roster.find((m) => m.webid === person.pubKey)?.kind).toBeUndefined();
  });
  it("the admitting admin's word WINS over a member's own: a proven bot stays a bot, a self-said 'function' labels nobody", async () => {
    const founder = await AgentIdentity.generate(new VaultMemory());
    const bot = await AgentIdentity.generate(new VaultMemory());
    const person = await AgentIdentity.generate(new VaultMemory());
    const botJoin = signSpine(founder, { kind: 'join', circleId: 'g1', subject: bot.pubKey, payload: { kind: 'function' } }).body;
    const personJoin = signSpine(person, { kind: 'join', circleId: 'g1', subject: person.pubKey, payload: {} }).body;
    // each says something else about itself, on the lane
    const botSays = signSpine(bot, { kind: 'member-props', circleId: 'g1', subject: bot.pubKey, parent: botJoin.hash, payload: { authorRef: bot.pubKey, kind: 'person' } }).body;
    const personSays = signSpine(person, { kind: 'member-props', circleId: 'g1', subject: person.pubKey, parent: personJoin.hash, payload: { authorRef: person.pubKey, kind: 'function' } }).body;
    const roster = deriveRoster({
      redemptions: [
        redemption({ redeemedBy: bot.pubKey, signingPublicKey: bot.pubKey }),
        redemption({ redeemedBy: person.pubKey, signingPublicKey: person.pubKey }),
      ],
      founderWebids: [founder.pubKey], foldAuthoritative: true,
      spineStatements: [botJoin, personJoin, botSays, personSays],
    });
    expect(roster.find((m) => m.webid === bot.pubKey)?.kind, 'a bot un-botted itself by its own word').toBe('function');
    expect(roster.find((m) => m.webid === person.pubKey)?.kind, "a person's self-said 'function' labelled them a bot").toBeUndefined();
  });
  it("a founder whose own creation said so is a proven function profile", async () => {
    const founder = await AgentIdentity.generate(new VaultMemory());
    const roster = deriveRoster({ redemptions: [], founderWebids: [founder.pubKey], founderKinds: { [founder.pubKey]: 'function' }, foldAuthoritative: true, spineStatements: [signSpine(founder, { kind: 'role', circleId: 'g1', subject: founder.pubKey, payload: { role: 'admin' } }).body] });
    expect(roster.find((m) => m.webid === founder.pubKey)?.provenKind).toBe('function');
  });
});

describe('a roster derived again and again checks each member\'s link signature once', () => {
  it('N derivations of the same facts verify the founder\'s link ONCE; a wrong proof is still refused every time', async () => {
    const { vi } = await import('vitest');
    const seed = Bootstrap.fromMnemonic(Bootstrap.create().mnemonic).deriveAgentSeed('founder');
    const addr = deriveCircleAddress(seed, 'g-memo');
    const proof = signCircleLinkFromSeed(seed, 'g-memo', 'g-memo', addr, 'A');
    const facts = { founderWebids: ['A'], founderFacts: { A: { groupId: 'g-memo', circleAddress: addr, circleAddressProof: proof } } };
    const spy = vi.spyOn(AgentIdentity, 'verify');
    try {
      for (let i = 0; i < 6; i++) expect(deriveRoster(facts).find((m) => m.webid === 'A').circleAddress).toBe(addr);
      expect(spy.mock.calls.length, 'six derivations, one link: one signature check').toBe(1);
      // a proof for another circle is never remembered as good: refused on every derivation
      const otherProof = signCircleLinkFromSeed(seed, 'g-memo', 'g-other', addr, 'A');
      const bad = { founderWebids: ['A'], founderFacts: { A: { groupId: 'g-memo', circleAddress: addr, circleAddressProof: otherProof } } };
      for (let i = 0; i < 3; i++) expect(deriveRoster(bad).find((m) => m.webid === 'A').circleAddress ?? null).toBe(null);
    } finally { spy.mockRestore(); }
  });
});

describe('the link proofs a roster read checks are checked ahead, giving the thread back (fast start, the 100 ms rule)', () => {
  const seedOf = (n) => new Uint8Array(32).fill(100 + n);
  const addrOf = (n) => deriveCircleAddress(seedOf(n), 'g7');
  const proofOf = (n, m = n === 9 ? 'F' : `M${n}`) => signCircleLinkFromSeed(seedOf(n), 'g7', 'g7', addrOf(n), m);
  const args = () => ({
    redemptions: [1, 2, 3, 4, 5, 6].map((n) => redemption({ groupId: 'g7', redeemedBy: `M${n}`, circleAddress: addrOf(n), circleAddressProof: proofOf(n) })),
    founderWebids: ['F'],
    founderFacts: { F: { groupId: 'g7', circleAddress: addrOf(9), circleAddressProof: proofOf(9) } },
  });

  it('after the ahead pass the fold checks nothing again: the two agree on which proofs there are', async () => {
    const a = args();
    await proveLinksAhead(a);
    const spy = vi.spyOn(AgentIdentity, 'verify');
    try {
      const roster = deriveRoster(a);
      expect(roster.filter((m) => m.circleAddress).length).toBe(7);
      expect(spy.mock.calls.length, 'the fold checked a proof the ahead pass did not').toBe(0);
    } finally { spy.mockRestore(); }
  });

  it('seven proofs whose checks take ~30 ms each: no stretch of more than 100 ms', async () => {
    const real = AgentIdentity.verify.bind(AgentIdentity);
    const spy = vi.spyOn(AgentIdentity, 'verify').mockImplementation((m, s, k) => { const end = Date.now() + 30; while (Date.now() < end) { /* a slow phone */ } return real(m, s, k); });
    const a = args();
    a.redemptions = a.redemptions.map((r, i) => ({ ...r, source: { ...r.source, circleAddress: deriveCircleAddress(new Uint8Array(32).fill(150 + i), 'g7'), circleAddressProof: signCircleLinkFromSeed(new Uint8Array(32).fill(150 + i), 'g7', 'g7', deriveCircleAddress(new Uint8Array(32).fill(150 + i), 'g7'), r.redeemedBy ?? r.source?.redeemedBy) } }));
    let last = Date.now(); let worst = 0; let running = true;
    const tick = () => { const t = Date.now(); worst = Math.max(worst, t - last); last = t; if (running) setTimeout(tick, 0); };
    setTimeout(tick, 0);
    await new Promise((r) => { setTimeout(r, 5); });
    last = Date.now();
    try { await proveLinksAhead(a); } finally { running = false; spy.mockRestore(); }
    // the slice's budget is 50 ms per stretch; seven unsliced checks hold ~210 ms. 150 leaves room for a loaded runner
    expect(worst, 'the ahead pass held the thread').toBeLessThan(150);
  });
});
