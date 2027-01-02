/**
 * The roster authorize, on its own (Decision 1, step 3).
 *
 * The end-to-end proof that this is WIRED lives in `circleSenderAuthorization.relay.test.js` — a
 * real relay, real sockets, a real join and a real stranger. This file is the other half: the rules
 * it applies, including the ones the end-to-end test cannot reach (a roster it has never seen, a
 * member removed by a refresh, two circles at once).
 */
import { describe, it, expect } from 'vitest';
import { createCircleSenderAuthorization, SENDER_REASON } from '../../src/v2/circleSenderAuthorization.js';
import { askSenderAuthorizer } from '@onderling/core';

const OURS_IN_CIRCLE = 'ours-in-circle';
const OURS_IN_KOOR  = 'ours-in-koor';

/**
 * A roster row from BEFORE per-circle addresses were proved — an address, or nothing, but no
 * `circleAddressProof`. This is the TRANSITIONAL shape: the member has not demonstrated they can
 * sign per-circle, so their canonical key is still accepted (B6).
 */
const member = (name) => ({
  webid: name, pubKey: `${name}-identity`, circleAddress: `${name}-in-circle`,
});

/**
 * A row that carries the PROOF — the shape a join, a redeem response or an announcement writes.
 * This member has demonstrated per-circle signing, so their canonical key is refused from here on.
 */
const provenMember = (name) => ({ ...member(name), circleAddressProof: `${name}-proof` });

describe('who may speak at one of our per-circle addresses', () => {
  it('a member who has PROVED a per-circle address may speak with it', () => {
    const auth = createCircleSenderAuthorization();
    const anna = provenMember('anna');
    expect(auth.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna],
    })).toBeGreaterThanOrEqual(2);

    expect(auth.authorizeSender({ senderKey: anna.circleAddress, ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: true, reason: SENDER_REASON.MEMBER, bucket: 'circle' });
  });

  it('…and may NOT fall back to their canonical identity — that is the enforcement (B6)', () => {
    // The whole point. Before this, a member who simply kept signing canonically was accepted, so
    // per-circle signing was the polite option rather than a property — and the cross-circle
    // unlinkability decisions 1 and 4 exist to provide was never actually guaranteed to anyone.
    const auth = createCircleSenderAuthorization();
    const anna = provenMember('anna');
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna] });

    expect(auth.authorizeSender({ senderKey: anna.pubKey, ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    // Counted APART from a stranger: same refusal, completely different operator response. One is
    // an outsider probing the circle; the other is a member's own device on an old code path.
    expect(auth.refusedCanonicalSigners).toBe(1);
    expect(auth.refusedStrangers).toBe(0);
    // …and the key is not merely absent from the allow-list; the snapshot names it as excluded.
    expect(auth.snapshotFor(OURS_IN_CIRCLE).refusedCanonical).toEqual([anna.pubKey]);
    expect(auth.snapshotFor(OURS_IN_CIRCLE).keys).not.toContain(anna.pubKey);
  });

  it('a member whose row proves NO address keeps their canonical key — or they go undeliverable', () => {
    // The transitional set. Refusing here would not make them pseudonymous, it would make them
    // silent, which is a worse answer than the leak. It is a shrinking set, not a permanent door —
    // see the counting tests below.
    const auth = createCircleSenderAuthorization();
    const anna = member('anna');   // an address, but nothing proving it is hers
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna] });

    expect(auth.authorizeSender({ senderKey: anna.pubKey, ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.authorizeSender({ senderKey: anna.circleAddress, ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
  });

  it('a member proven on TWO addresses may speak with EITHER — the set, not just the first', () => {
    // The roster row can carry a SET of proven per-circle addresses (`circleAddresses`, primary
    // first — deriveRoster admits an address only on a verified proof): a second device, a restored
    // profile. Under the one-derivation rule each address IS the key that signs at it, so a member
    // speaking from their second address must not read as a stranger.
    const auth = createCircleSenderAuthorization();
    const anna = {
      ...provenMember('anna'),
      circleAddresses: ['anna-in-circle', 'anna-second-device-in-circle'],
    };
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna] });

    expect(auth.authorizeSender({ senderKey: 'anna-in-circle', ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: true, reason: SENDER_REASON.MEMBER, bucket: 'circle' });
    expect(auth.authorizeSender({ senderKey: 'anna-second-device-in-circle', ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: true, reason: SENDER_REASON.MEMBER, bucket: 'circle' });
    // …while the canonical key stays refused (B6) and a stranger stays a stranger.
    expect(auth.authorizeSender({ senderKey: anna.pubKey, ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    expect(auth.authorizeSender({ senderKey: 'mallory-key', ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
  });

  it('a refresh that DROPS an address from the set stops accepting it — the snapshot replaces', () => {
    const auth = createCircleSenderAuthorization();
    const twoAddrs = { ...provenMember('anna'), circleAddresses: ['anna-in-circle', 'anna-old-addr'] };
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [twoAddrs] });
    expect(auth.authorizeSender({ senderKey: 'anna-old-addr', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);

    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [provenMember('anna')] });
    expect(auth.authorizeSender({ senderKey: 'anna-old-addr', ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
    expect(auth.authorizeSender({ senderKey: 'anna-in-circle', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
  });

  it('a stranger may not, however well they sign', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('anna')] });

    expect(auth.authorizeSender({ senderKey: 'mallory-key', ownAddress: OURS_IN_CIRCLE }))
      .toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });   // held under the circle, judged once more after a re-read
    expect(auth.refusedStrangers).toBe(1);
  });

  it('a member of ANOTHER circle may not — the snapshot is per circle', () => {
    const auth = createCircleSenderAuthorization();
    const anna = member('anna');
    const bram = member('bram');
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna] });
    auth.recordCircleRoster({ circleId: 'koor',  ownAddress: OURS_IN_KOOR,  members: [bram] });

    expect(auth.authorizeSender({ senderKey: anna.circleAddress, ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.authorizeSender({ senderKey: anna.circleAddress, ownAddress: OURS_IN_KOOR }).allow).toBe(false);
    expect(auth.authorizeSender({ senderKey: bram.circleAddress, ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
  });

  it('a refreshed roster REPLACES the old one — a removed member stops being able to speak', () => {
    const auth = createCircleSenderAuthorization();
    const anna = member('anna');
    const bram = member('bram');
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna, bram] });
    expect(auth.authorizeSender({ senderKey: bram.circleAddress, ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);

    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [anna] });
    expect(auth.authorizeSender({ senderKey: bram.circleAddress, ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
    expect(auth.authorizeSender({ senderKey: anna.circleAddress, ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
  });

  it('we may always speak to ourselves — our circle key and our canonical key both count', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('anna')],
      selfKeys: ['our-circle-key', 'our-canonical-key'],
    });
    for (const k of ['our-circle-key', 'our-canonical-key', OURS_IN_CIRCLE]) {
      expect(auth.authorizeSender({ senderKey: k, ownAddress: OURS_IN_CIRCLE }).allow, k).toBe(true);
    }
  });

  it('…including when OUR OWN row comes back proven — enforcement is about other people', () => {
    // Our own row is in the roster we just read, so the member walk sees it too. Our other devices
    // share this profile seed and may still be speaking canonically, and no unlinkability of ours is
    // protected by us refusing to hear from us. The exception is deliberate and is the only one.
    const auth = createCircleSenderAuthorization();
    const me = { ...provenMember('me'), pubKey: 'our-canonical-key' };
    auth.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [me, provenMember('anna')],
      selfKeys: ['our-circle-key', 'our-canonical-key'],
    });
    expect(auth.authorizeSender({ senderKey: 'our-canonical-key', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.snapshotFor(OURS_IN_CIRCLE).refusedCanonical).toEqual(['anna-identity']);
    // …and we are not counted as part of the transition either: our own row is not a member we are
    // waiting on, and inflating the number would make it useless as a thing to watch go down.
    expect(auth.snapshotFor(OURS_IN_CIRCLE).canonicalOnly).toBe(0);
  });
});

describe('the transitional set — members still allowed by their canonical key alone (B6)', () => {
  it('is counted, per circle and in total', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE,
      members: [provenMember('anna'), member('bram'), member('cato')],
    });
    auth.recordCircleRoster({
      circleId: 'koor', ownAddress: OURS_IN_KOOR, members: [provenMember('dana'), member('eef')],
    });
    expect(auth.snapshotFor(OURS_IN_CIRCLE).canonicalOnly).toBe(2);
    expect(auth.snapshotFor(OURS_IN_KOOR).canonicalOnly).toBe(1);
    expect(auth.canonicalOnlyMembers, 'the whole transition, across every circle').toBe(3);
  });

  it('is warned about once per circle, and again only when the SIZE changes', () => {
    // A warning per envelope is noise, and noise is how a real one gets missed. A warning that
    // never repeats hides the shrink. So: once per size — silence means "unchanged".
    const warned = [];
    const auth = createCircleSenderAuthorization({ onCanonicalOnlyMembers: (i) => warned.push(i) });
    const roster = (members) => auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members });

    roster([provenMember('anna'), member('bram'), member('cato')]);
    roster([provenMember('anna'), member('bram'), member('cato')]);   // unchanged ⇒ silent
    expect(warned).toEqual([{ ownAddress: OURS_IN_CIRCLE, circleId: 'circle', count: 2, of: 3 }]);

    roster([provenMember('anna'), provenMember('bram'), member('cato')]);   // one healed
    expect(warned.length, 'a shrink is audible').toBe(2);
    expect(warned[1].count).toBe(1);
  });

  it('SHRINKS TO ZERO when a member announces — the same read, no coordination', () => {
    // This is the self-healing property, and it is the whole reason enforcement can be per member
    // with no flag day: the moment a row gains a proof, that member's canonical key stops being
    // accepted, and nothing anywhere had to be switched on.
    const warned = [];
    const auth = createCircleSenderAuthorization({ onCanonicalOnlyMembers: (i) => warned.push(i) });
    const bram = member('bram');

    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [provenMember('anna'), bram] });
    expect(auth.canonicalOnlyMembers).toBe(1);
    expect(auth.authorizeSender({ senderKey: bram.pubKey, ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);

    // …bram's device announces its per-circle address; the roster is re-read and re-recorded.
    auth.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [provenMember('anna'), provenMember('bram')],
    });
    expect(auth.canonicalOnlyMembers, 'the transition is over for this circle').toBe(0);
    expect(auth.authorizeSender({ senderKey: bram.pubKey, ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    expect(warned.length, 'and reaching zero is not itself a warning').toBe(1);
  });

  it('a proof with no address proves nothing — the row stays transitional', () => {
    // `hasProvenCircleAddress` needs BOTH halves. A proof alone cannot be checked against anything,
    // and treating it as a demonstration of per-circle signing would refuse a member's only key.
    const auth = createCircleSenderAuthorization();
    const ghosted = { webid: 'ghosted', pubKey: 'ghosted-identity', circleAddressProof: 'a-proof-of-what' };
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [ghosted, member('anna')] });
    expect(auth.authorizeSender({ senderKey: 'ghosted-identity', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.snapshotFor(OURS_IN_CIRCLE).canonicalOnly).toBe(2);
  });

  it('SET-AWARENESS: a proven EXTRA closes the canonical door even when the primary is proofless', () => {
    // Add-a-device: a legacy proofless primary + a fold-verified extra (a second device) means the
    // member HAS demonstrated per-circle signing — their canonical key must stop being accepted.
    const auth = createCircleSenderAuthorization();
    const twoDevices = {
      webid: 'bram', pubKey: 'bram-identity',
      circleAddress: 'bram-legacy-primary',                       // no proof on the primary
      circleAddresses: ['bram-legacy-primary', 'bram-device-2'],  // fold-verified extra
    };
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [twoDevices] });
    expect(auth.authorizeSender({ senderKey: 'bram-identity', ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
    // …while both device addresses speak
    expect(auth.authorizeSender({ senderKey: 'bram-legacy-primary', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.authorizeSender({ senderKey: 'bram-device-2', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    // a set of exactly [primary] proves nothing new — the canonical door stays open
    const onlyPrimary = {
      webid: 'cas', pubKey: 'cas-identity',
      circleAddress: 'cas-legacy', circleAddresses: ['cas-legacy'],
    };
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [onlyPrimary] });
    expect(auth.authorizeSender({ senderKey: 'cas-identity', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
  });
});

describe('ADVERSARIAL — the three ways someone tries to speak in a circle they may not', () => {
  const auth = () => {
    const a = createCircleSenderAuthorization();
    a.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [provenMember('anna'), provenMember('bram')],
    });
    a.recordCircleRoster({ circleId: 'koor', ownAddress: OURS_IN_KOOR, members: [provenMember('cato')] });
    return a;
  };

  it('a stranger is refused, however well they sign', () => {
    expect(auth().authorizeSender({ senderKey: 'mallory-key', ownAddress: OURS_IN_CIRCLE }))
      .toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });
  });

  it('a member of circle A is refused in circle B — with EITHER of their keys', () => {
    const a = auth();
    // The per-circle key: a different circle's snapshot, so it buys nothing here.
    expect(a.authorizeSender({ senderKey: 'anna-in-circle', ownAddress: OURS_IN_KOOR }).allow).toBe(false);
    // The canonical key: the very identity per-circle addressing exists to keep out of circle B.
    expect(a.authorizeSender({ senderKey: 'anna-identity', ownAddress: OURS_IN_KOOR }).allow).toBe(false);
  });

  it('a member of THIS circle is refused when they sign canonically', () => {
    const a = auth();
    expect(a.authorizeSender({ senderKey: 'anna-identity', ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    expect(a.authorizeSender({ senderKey: 'bram-identity', ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
    // …while the circle's real traffic is untouched. A check that refuses everything is an outage.
    expect(a.authorizeSender({ senderKey: 'anna-in-circle', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(a.authorizeSender({ senderKey: 'bram-in-circle', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
  });
});

describe('what it deliberately does NOT refuse', () => {
  it('traffic that is not circle-scoped passes — that is where first contact lives', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('anna')] });
    // `ownAddress` is null when the envelope was sealed to our canonical identity: a contact, a
    // pairing, a join request from someone who is by definition not a member yet.
    expect(auth.authorizeSender({ senderKey: 'a-stranger', ownAddress: null }))
      .toEqual({ allow: true, reason: SENDER_REASON.NOT_CIRCLE_SCOPED });
  });

  it('a CIRCLE address whose roster we have never read is REFUSED (and counted); a roster read makes it a member check', () => {
    // Decided 2026-11-10 (the decisions review): the old honest degradation let any signed sender into a circle whose
    // roster this device had not read. The circle's address is noted when its identity is installed (before any
    // roster), so "a circle with no roster yet" is known as such and refused; the roster read turns it into the member
    // check.
    const warned = [];
    const auth = createCircleSenderAuthorization({ onUnknownRoster: (i) => warned.push(i) });
    auth.noteCircleAddress('circle-a', 'ours-in-circle-a');
    expect(auth.authorizeSender({ senderKey: 'anybody', ownAddress: 'ours-in-circle-a' }))
      .toEqual({ allow: false, stale: true, reason: SENDER_REASON.ROSTER_UNKNOWN, bucket: 'circle-a' });
    expect(auth.unknownRosterRefusals).toBe(1);
    expect(warned).toEqual([{ ownAddress: 'ours-in-circle-a' }]);
    auth.recordCircleRoster({ circleId: 'circle-a', ownAddress: 'ours-in-circle-a', members: [provenMember('anna')] });
    expect(auth.authorizeSender({ senderKey: 'anna-in-circle', ownAddress: 'ours-in-circle-a' }).allow).toBe(true);
  });

  it('an address of ours that is NOT a circle address (a device address, a person key) is not circle traffic', () => {
    const auth = createCircleSenderAuthorization();
    expect(auth.authorizeSender({ senderKey: 'a-sibling', ownAddress: 'my-device-address' }))
      .toEqual({ allow: true, reason: SENDER_REASON.NOT_CIRCLE_SCOPED });
  });

  it('a circle forgotten (left) is no longer a circle address', () => {
    const auth = createCircleSenderAuthorization();
    auth.noteCircleAddress('circle-a', 'ours-in-circle-a');
    auth.forgetCircleSenders('circle-a');
    expect(auth.authorizeSender({ senderKey: 'x', ownAddress: 'ours-in-circle-a' }).reason).toBe(SENDER_REASON.NOT_CIRCLE_SCOPED);
  });

  it('the unknown-roster warning fires ONCE per address, not once per envelope', () => {
    const warned = [];
    const auth = createCircleSenderAuthorization({ onUnknownRoster: (i) => warned.push(i) });
    auth.noteCircleAddress('c', 'unread');
    for (let i = 0; i < 5; i++) auth.authorizeSender({ senderKey: 'x', ownAddress: 'unread' });
    expect(warned.length).toBe(1);
    expect(auth.unknownRosterRefusals).toBe(5);   // the COUNT is per envelope; the noise is not
  });
});

describe('a roster read that came back empty records nothing', () => {
  it('because an empty member list is a failed skill call far more often than a real circle', () => {
    const auth = createCircleSenderAuthorization();
    expect(auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [] })).toBe(0);
    expect(auth.circleAddressCount).toBe(0);
    // …so the circle stays in the "never read" state and its traffic is accepted, rather than being
    // locked out on the strength of a failure.
    expect(auth.authorizeSender({ senderKey: 'anna-in-circle', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
  });

  it('and a row missing both keys contributes nothing', () => {
    const auth = createCircleSenderAuthorization();
    expect(auth.recordCircleRoster({
      circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [{ webid: 'ghost' }],
    })).toBe(0);
  });

  it('a read that holds our own row and nobody else is a good one: the last other member is gone', () => {
    const read = (members) => ({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members, selfKeys: ['our-circle-key'], selfWebid: 'me', selfRef: 'me-here' });
    for (const own of [{ webid: 'me', pubKey: 'pinboard-key' }, { webid: 'me-here' }, { webid: 'other-id', circleAddress: OURS_IN_CIRCLE }]) {
      const auth = createCircleSenderAuthorization();
      auth.recordCircleRoster(read([own, member('anna')]));
      const anna = auth.snapshotFor(OURS_IN_CIRCLE).keys.find((k) => k.startsWith('anna'));
      expect(auth.maySpeakIn('circle', anna)).toBe(true);
      // nobody, or rows without ours: a failed read, the record stays
      for (const failed of [[], [{ webid: 'ghost' }]]) {
        expect(auth.recordCircleRoster(read(failed))).toBe(0);
        expect(auth.maySpeakIn('circle', anna)).toBe(true);
      }
      auth.recordCircleRoster(read([own]));
      expect(auth.maySpeakIn('circle', anna), JSON.stringify(own)).toBe(false);
      expect(auth.authorizeSender({ senderKey: anna, ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
    }
  });

  it('alone in the circle after a re-key: the address we moved off is no member any more', () => {
    const auth = createCircleSenderAuthorization();
    const at = (ownAddress) => auth.recordCircleRoster({ circleId: 'circle', ownAddress, members: [{ webid: 'me', circleAddress: ownAddress, circleAddresses: ownAddress === 'old' ? ['old', 'my-box'] : [ownAddress] }], selfKeys: [ownAddress], selfWebid: 'me' });
    at('old');
    expect(auth.maySpeakIn('circle', 'old')).toBe(true);
    at('new');
    expect([auth.maySpeakIn('circle', 'old'), auth.maySpeakIn('circle', 'my-box'), auth.maySpeakIn('circle', 'new')]).toEqual([false, false, true]);
  });

  it('an absent own address records nothing at all', () => {
    const auth = createCircleSenderAuthorization();
    expect(auth.recordCircleRoster({ circleId: 'circle', ownAddress: null, members: [member('anna')] })).toBe(0);
  });
});

describe('leaving a circle', () => {
  it('drops its snapshot, so nothing is authorized against a roster we no longer hold', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('anna')] });
    expect(auth.circleAddressCount).toBe(1);
    expect(auth.forgetCircleSenders('circle')).toBe(true);
    expect(auth.circleAddressCount).toBe(0);
    expect(auth.forgetCircleSenders('circle')).toBe(false);   // idempotent
  });

  it('snapshotFor is a diagnostic, and says which circle an address belongs to', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('anna')] });
    expect(auth.snapshotFor(OURS_IN_CIRCLE).circleId).toBe('circle');
    expect(auth.snapshotFor(OURS_IN_CIRCLE).keys).toContain('anna-in-circle');
    expect(auth.snapshotFor(OURS_IN_CIRCLE).canonicalOnly).toBe(1);
    expect(auth.snapshotFor('unknown')).toBeNull();
  });
});

/**
 * OUR OWN ROW, WEARING SOMEBODY ELSE'S KEY — the `canonicalOnlyMembers` "lag", diagnosed.
 *
 * A freshly created circle with nobody in it reported one transitional member. It was never a member:
 * it was the FOUNDER's own row. `deriveRoster` gives a founder no keys of their own, so the whole row
 * comes from the display cache, and the `pubKey` that lands there is this device's PINBOARD agent identity
 * — a key seeded once per device, constant across every circle, and not one of `selfKeys`.
 *
 * So the row failed the `mine.has(pubKey)` test, proved no address, and took the last branch: allow the
 * canonical key. **That admitted a global, cross-circle-constant key onto a per-circle allow-list** —
 * which is precisely the linkability the per-circle addressing exists to prevent, arriving through the
 * gate meant to enforce it. And the count reported it as a member still speaking canonically, so the
 * diagnostic pointed at a stranger who did not exist.
 *
 * The fix recognises our own row by WEBID as well as by key. Ours, so neither enforced nor counted —
 * but the stray key is NOT admitted: `selfKeys` already names every key of ours that speaks here.
 */
describe('our own roster row is ours even when its pubKey is a display-cache artefact', () => {
  const OWN_ADDRESS = 'relay:me.c1';
  const MY_CHAT_KEY = 'chat-key-mine';
  const MY_CIRCLE_KEY = 'circle-key-mine';
  // The pinboard agent's identity: one per DEVICE, identical in every circle. The linkable thing.
  const STRAY_DEVICE_KEY = 'pinboard-identity-constant-across-every-circle';

  const record = () => {
    const s = createCircleSenderAuthorization();
    s.recordCircleRoster({
      circleId: 'c1',
      ownAddress: OWN_ADDRESS,
      // The founder alone in the circle they just made, exactly as `deriveRoster` hands it over.
      members: [{ webid: MY_CHAT_KEY, pubKey: STRAY_DEVICE_KEY, circleAddress: OWN_ADDRESS, role: 'admin' }],
      selfKeys: [MY_CIRCLE_KEY, MY_CHAT_KEY],
      selfWebid: MY_CHAT_KEY,
    });
    return s;
  };

  it('does not count the founder as a member still speaking canonically', () => {
    expect(record().canonicalOnlyMembers,
      'a circle with nobody in it cannot have a transitional member').toBe(0);
  });

  it('does not admit the device-wide pinboard key onto this circle\'s allow-list', () => {
    const verdict = record().authorizeSender({
      circleId: 'c1', ownAddress: OWN_ADDRESS, senderKey: STRAY_DEVICE_KEY, from: 'relay:someone-else',
    });
    expect(verdict.allow,
      'a key that is the same in every circle must not be allowed by a per-circle roster').toBe(false);
  });
});

describe('our own CURRENT person key is admitted live — before any roster, in every circle (2026-09-16)', () => {
  it('a message signed with the current person key is ours; the static profile key is a stranger', () => {
    let current = ['person-key-v1'];
    const auth = createCircleSenderAuthorization({ ownKeysLive: () => current });
    auth.recordCircleRoster({ circleId: 'k', ownAddress: OURS_IN_CIRCLE, members: [], selfKeys: ['our-circle-key'] });
    expect(auth.authorizeSender({ senderKey: 'person-key-v1', ownAddress: OURS_IN_CIRCLE }))
      .toEqual({ allow: true, reason: SENDER_REASON.OWN_KEY, bucket: 'k' });
    expect(auth.authorizeSender({ senderKey: 'our-canonical-key', ownAddress: OURS_IN_CIRCLE }).allow, 'the static profile key is not on the list').toBe(false);
    // a rotation: the new version is ours at once, the old one no longer
    current = ['person-key-v2'];
    expect(auth.authorizeSender({ senderKey: 'person-key-v2', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.authorizeSender({ senderKey: 'person-key-v1', ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
  });
  it('a circle this device has no roster for still admits the person key, and a reader that throws admits nothing extra', () => {
    const auth = createCircleSenderAuthorization({ ownKeysLive: () => ['pk'] });
    expect(auth.authorizeSender({ senderKey: 'pk', ownAddress: 'ours-anywhere' }).reason).toBe(SENDER_REASON.OWN_KEY);
    const broken = createCircleSenderAuthorization({ ownKeysLive: () => { throw new Error('vault'); } });
    broken.recordCircleRoster({ circleId: 'k', ownAddress: OURS_IN_CIRCLE, members: [], selfKeys: ['our-circle-key'] });
    expect(broken.authorizeSender({ senderKey: 'pk', ownAddress: OURS_IN_CIRCLE }).allow).toBe(false);
  });
});

describe('a stranger a restored circle asked back', () => {
  it('is let in as the awaited answer, on the stranger branch and where no roster is recorded (a circle of one); asked nothing, refused as before', () => {
    const asked = new Set(['bea-in-circle']);
    const unrecorded = [];
    const auth = createCircleSenderAuthorization({
      askedBack: (circleId, from) => circleId === 'circle' && asked.has(from),
      onUnrecordedSender: ({ circleId, from }) => unrecorded.push([circleId, from]),
    });
    // a circle of one: noted, never recorded
    auth.noteCircleAddress('circle', OURS_IN_CIRCLE);
    const at = (from) => auth.authorizeSender({ senderKey: from, from, ownAddress: OURS_IN_CIRCLE });
    expect(at('bea-in-circle')).toMatchObject({ allow: true, reason: SENDER_REASON.ASKED_BACK });
    expect(at('cas-in-circle').allow, 'not asked back').toBe(false);
    expect(unrecorded, 'the sender the ask-back may ask').toEqual([['circle', 'cas-in-circle']]);
    // recorded with somebody: the stranger branch, same door
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('anna')] });
    expect(at('bea-in-circle')).toMatchObject({ allow: true, reason: SENDER_REASON.ASKED_BACK });
    expect(at('cas-in-circle').allow).toBe(false);
    asked.clear();
    expect(at('bea-in-circle').allow, 'the circle cleared: refused as before').toBe(false);
  });
});


describe('an address its member retired', () => {
  // anna moved to a next address and retired the one she left; a lost device of hers still holds that key
  // (`held`: the fold's word that the address stood on her own row, deriveRoster.js)
  const annaMoved = { webid: 'anna', pubKey: 'anna-identity', circleAddress: 'anna-next', circleAddressProof: 'anna-proof', retiredAddresses: [{ address: 'anna-left', atSeq: 7, held: true }] };
  const make = (more = {}) => {
    const refused = [];
    const auth = createCircleSenderAuthorization({ onRefused: (info) => refused.push(info), ...more });
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [annaMoved, member('bram')] });
    return { auth, refused };
  };

  it('is refused plainly, with its own reason: not held for a second judgement, so it cannot fill the circle\'s hold', () => {
    const { auth, refused } = make();
    const verdict = askSenderAuthorizer(auth.authorizeSender, { senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE, id: 'e1' });
    expect(verdict).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });   // no `stale`, no bucket: the secure agent parks only a stale one
    expect(refused.map((r) => [r.reason, r.circleId, r.from, r.retiredBy]), 'with the member who retired it').toEqual([[SENDER_REASON.RETIRED, 'circle', 'anna-left', 'anna']]);
    expect([auth.refusedRetired, auth.refusedStrangers]).toEqual([1, 0]);
    // a stranger is still held for its one more judgement, as before
    expect(auth.authorizeSender({ senderKey: 'mallory-key', from: 'mallory-key', ownAddress: OURS_IN_CIRCLE })).toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });
    expect(auth.snapshotFor(OURS_IN_CIRCLE).retired).toEqual(['anna-left']);
  });

  it('is not let in as an awaited answer either, when an ask to it is still open from before its retirement', () => {
    const { auth } = make({ askedBack: (circleId, from) => circleId === 'circle' && from === 'anna-left' });
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE })).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });
  });

  it('changes nothing about who is admitted: the next address speaks, and a key the same read admits is admitted', () => {
    const { auth } = make();
    expect(auth.authorizeSender({ senderKey: 'anna-next', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.maySpeakIn('circle', 'anna-left')).toBe(false);
    // a row that shows one address both live and retired (no fold gives that): the read admits it, as before this rule
    const both = createCircleSenderAuthorization();
    both.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [{ ...annaMoved, retiredAddresses: ['anna-next'] }] });
    expect(both.authorizeSender({ senderKey: 'anna-next', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(both.snapshotFor(OURS_IN_CIRCLE).retired).toEqual([]);
  });

  it('is known only while its member is on the roster: a removed member\'s old address is a stranger\'s again', () => {
    const { auth } = make();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [member('bram')] });
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE })).toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });
  });

  it('counts only for an address its author\'s own row held: nobody gets a newcomer\'s address refused as retired', () => {
    // mallory, a member, names in a retirement of his own an address that was never his: nina's, who is about to join
    const mallory = { ...member('mallory'), retiredAddresses: [{ address: 'nina-in-circle', atSeq: 3 }] };
    const refused = [];
    const auth = createCircleSenderAuthorization({ onRefused: (info) => refused.push(info) });
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [mallory, member('bram')] });
    // her first envelope, before this device read her row: a stranger's, held for one more judgement (and asked back), as ever
    expect(auth.authorizeSender({ senderKey: 'nina-in-circle', from: 'nina-in-circle', ownAddress: OURS_IN_CIRCLE })).toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });
    expect(auth.snapshotFor(OURS_IN_CIRCLE).retired).toEqual([]);
    expect(refused.filter((r) => r.reason === SENDER_REASON.RETIRED)).toEqual([]);
    // she is on the roster: admitted
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [mallory, member('bram'), member('nina')] });
    expect(auth.authorizeSender({ senderKey: 'nina-in-circle', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    // she moves on without retiring it: it is off her row, and mallory's word still does not make it a retired one
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [mallory, member('bram'), { ...member('nina'), circleAddress: 'nina-next' }] });
    expect(auth.authorizeSender({ senderKey: 'nina-in-circle', from: 'nina-in-circle', ownAddress: OURS_IN_CIRCLE })).toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });
  });

  it('counts for an address this door itself read as live on that member\'s row, also when the fold does not mark it', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [{ ...annaMoved, circleAddress: 'anna-left', retiredAddresses: [] }, member('bram')] });
    expect(auth.authorizeSender({ senderKey: 'anna-left', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [{ ...annaMoved, retiredAddresses: [{ address: 'anna-left', atSeq: 7 }] }, member('bram')] });
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE })).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });
    // forgotten with the circle
    auth.forgetCircleSenders('circle');
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [{ ...annaMoved, retiredAddresses: [{ address: 'anna-left', atSeq: 7 }] }, member('bram')] });
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE })).toMatchObject({ allow: false, stale: true, reason: SENDER_REASON.STRANGER });
  });

  it('where no roster is recorded (the only other member shows no live address) it is refused plainly too, before the ask-back', () => {
    const refused = []; const unrecorded = [];
    const auth = createCircleSenderAuthorization({
      onRefused: (info) => refused.push(info),
      askedBack: () => true,   // an ask to every address is open: the retired one is not let in as its answer
      onUnrecordedSender: ({ from }) => unrecorded.push(from),
    });
    auth.noteCircleAddress('circle', OURS_IN_CIRCLE);
    // anna retired the one address she had here and her row shows no other key: nothing to record (a circle of one, to the door)
    expect(auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [{ webid: 'anna', retiredAddresses: [{ address: 'anna-left', atSeq: 7, held: true }] }] })).toBe(0);
    expect(auth.snapshotFor(OURS_IN_CIRCLE), 'the scene: no record').toBeNull();
    expect(askSenderAuthorizer(auth.authorizeSender, { senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE, id: 'e1' })).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });
    expect(refused.map((r) => [r.reason, r.circleId, r.retiredBy])).toEqual([[SENDER_REASON.RETIRED, 'circle', 'anna']]);
    expect(unrecorded, 'never handed to the ask-back').toEqual([]);
    expect(auth.refusedRetired).toBe(1);
    // any other address there: as before (let in as the awaited answer here, since every ask is open in this scene)
    expect(auth.authorizeSender({ senderKey: 'anna-next', from: 'anna-next', ownAddress: OURS_IN_CIRCLE })).toMatchObject({ allow: true, reason: SENDER_REASON.ASKED_BACK });
    // a read that fails (no rows) keeps what was read before
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [] });
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE })).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });
  });

  // A MEMBER WHOSE ROW SHOWS NO LIVE ADDRESS, ONLY A RETIRED ONE (a retirement folded before the next address): the
  // row's canonical key is held by every device of the person, the lost one too, so it neither speaks nor is served here
  const annaOnlyRetired = { webid: 'anna', pubKey: 'anna-identity', retiredAddresses: [{ address: 'anna-left', atSeq: 7, held: true }] };

  it('the canonical key of a row that names a counted retired address is refused, not admitted as a member still signing canonically', () => {
    const refused = []; const admitted = [];
    const auth = createCircleSenderAuthorization({ onRefused: (info) => refused.push(info), onAdmitted: (info) => admitted.push(info) });
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [annaOnlyRetired, member('bram')] });
    expect(askSenderAuthorizer(auth.authorizeSender, { senderKey: 'anna-identity', from: 'anna-identity', ownAddress: OURS_IN_CIRCLE, id: 'e1' }))
      .toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    expect(admitted, 'never counted as heard').toEqual([]);
    expect(refused.map((r) => [r.reason, r.circleId])).toEqual([[SENDER_REASON.CANONICAL_REFUSED, 'circle']]);
    // the same record serves the lanes: that key is served nothing
    expect(auth.maySpeakIn('circle', 'anna-identity')).toBe(false);
    expect(auth.refusesAsRetiringRow('circle', 'anna-identity')).toBe(true);
    // the rest of the read is as before: bram still speaks canonically (the transitional set), anna's old address is retired
    expect(auth.authorizeSender({ senderKey: 'bram-identity', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.canonicalOnlyMembers).toBe(1);
    expect(auth.refusesAsRetiringRow('circle', 'bram-identity')).toBe(false);
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: OURS_IN_CIRCLE })).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });
    // …and the doors that ask this door refuse the retired address as well (the roster lookup maps it back to anna)
    expect(auth.refusesAsRetiringRow('circle', 'anna-left')).toBe(true);
    // her next address folds: it speaks, and her canonical key is refused as any proven member's
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [annaMoved, member('bram')] });
    expect(auth.authorizeSender({ senderKey: 'anna-next', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.authorizeSender({ senderKey: 'anna-identity', ownAddress: OURS_IN_CIRCLE })).toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    expect([auth.refusesAsRetiringRow('circle', 'anna-left'), auth.refusesAsRetiringRow('circle', 'anna-next'), auth.refusesAsRetiringRow('circle', 'anna-identity')],
      'the retired address still, the live one not; a proven member\'s canonical key is left to the roster lookup, as before').toEqual([true, false, false]);
  });

  it('a retirement that does not count (an address that was never its author\'s) leaves its author\'s canonical key as before', () => {
    const mallory = { ...member('mallory'), circleAddress: null, retiredAddresses: [{ address: 'nina-in-circle', atSeq: 3 }] };
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [mallory, member('bram')] });
    expect(auth.authorizeSender({ senderKey: 'mallory-identity', ownAddress: OURS_IN_CIRCLE }).allow).toBe(true);
    expect(auth.refusesAsRetiringRow('circle', 'mallory-identity')).toBe(false);
  });

  it('where that row is the only other one (nothing recorded), its canonical key is refused plainly too, never asked back', () => {
    const refused = []; const unrecorded = [];
    const auth = createCircleSenderAuthorization({
      onRefused: (info) => refused.push(info), askedBack: () => true, onUnrecordedSender: ({ from }) => unrecorded.push(from),
    });
    auth.noteCircleAddress('circle', OURS_IN_CIRCLE);
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [annaOnlyRetired] });
    expect(auth.snapshotFor(OURS_IN_CIRCLE), 'the scene: no record').toBeNull();
    expect(askSenderAuthorizer(auth.authorizeSender, { senderKey: 'anna-identity', from: 'anna-identity', ownAddress: OURS_IN_CIRCLE, id: 'e1' }))
      .toEqual({ allow: false, reason: SENDER_REASON.CANONICAL_REFUSED });
    expect(unrecorded, 'never handed to the ask-back').toEqual([]);
    expect(auth.maySpeakIn('circle', 'anna-identity')).toBe(false);
    expect(auth.refusesAsRetiringRow('circle', 'anna-identity')).toBe(true);
  });

  it('at an address of ours we moved off and still listen at, the same', () => {
    const auth = createCircleSenderAuthorization();
    auth.recordCircleRoster({ circleId: 'circle', ownAddress: OURS_IN_CIRCLE, members: [annaMoved, member('bram')], alsoAt: ['ours-left'] });
    expect(auth.authorizeSender({ senderKey: 'anna-left', from: 'anna-left', ownAddress: 'ours-left' })).toEqual({ allow: false, reason: SENDER_REASON.RETIRED });
  });
});
