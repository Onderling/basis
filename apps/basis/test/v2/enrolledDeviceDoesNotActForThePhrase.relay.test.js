/**
 * A PERSON'S OTHER ENROLLED DEVICE DOES NOT DO WHAT ONLY THE RECOVERY PHRASE MAY. A laptop that is enrolled speaks as
 * the person: a line, an item, a proposal from it is hers. Two acts are the phrase's alone (core ceremonyKinds.js):
 * retiring one of the person's addresses, and giving the person a new key. A laptop in the wrong hands, not revoked yet,
 * signs each as well as it can; a member's device and the person's own phone must not take it, sent straight or handed
 * on in an honest catch-up batch.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { authorityPubKeyB64Of, ceremonyCommitment, signCeremonyReveal, signJoinPair, verifyJoinPair, ceremonyRevealFacts } from '@onderling/core';
import { until, teardown } from '../support/pairRealAgents.js';
import { bootPersonWithLaptop } from '../support/personWithLaptop.js';

let CIRCLE;
const LANE = 'circle-membership-broadcast';
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

describe('an enrolled device does not act for the recovery phrase', () => {
  let relay; let phone; let bea; let laptop; let address;
  const authority = new Uint8Array(crypto.randomBytes(32));   // the laptop's own: it does not hold the person's
  const ownKey = authorityPubKeyB64Of(new Uint8Array(crypto.randomBytes(32)));
  const reveal = (kind, subject, payload) => signCeremonyReveal(authority, { circleId: CIRCLE, kind, subject, authorRef: phone.pubKey, facts: ceremonyRevealFacts({ kind, payload }) });

  /** What the laptop would bring: its own phrase and key, signed with the person's member key, which it holds. */
  const ownPair = (version = 1) => signJoinPair(laptop.adversary.memberKey, { circleId: CIRCLE, commitment: ceremonyCommitment(authorityPubKeyB64Of(authority), CIRCLE), personKey: { version, pubKey: ownKey } });

  /** What a device's row for Anna says: addresses, role and key. */
  const annaOn = async (node) => {
    const m = ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? []).find((x) => x.webid === phone.pubKey);
    const row = (x) => ({ address: x?.circleAddress ?? null, all: x?.circleAddresses ?? null, role: x?.role ?? null, personKey: x?.personKey ?? null });
    const b = ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? []).find((x) => x.webid === bea.pubKey);
    return { anna: row(m), bea: row(b) };
  };

  const ACTS = {
    'it retires the person\'s address, with no sign of the phrase': () => ({ kind: 'address-revoke', subject: address, payload: { by: phone.pubKey } }),
    'it retires the person\'s address, with a phrase proof of its own making': () => ({ kind: 'address-revoke', subject: address, payload: { by: phone.pubKey, reveal: reveal('address-revoke', address, {}) } }),
    'it gives the person a key of its own, with no sign of the phrase': () => ({ kind: 'person-key', subject: phone.pubKey, payload: { version: 90, pubKey: ownKey } }),
    'it gives the person a key of its own, with a phrase proof of its own making': () => ({ kind: 'person-key', subject: phone.pubKey, payload: { version: 91, pubKey: ownKey, reveal: reveal('person-key', phone.pubKey, { version: 91, pubKey: ownKey }) } }),
    'it gives the person a key of its own on a second join': () => ({ kind: 'join', subject: phone.pubKey, payload: { role: 'admin', joinPair: ownPair(92) } }),
    'it makes the circle a second time, at a place and with a hash that come first': () => ({ kind: 'create', subject: phone.pubKey, payload: { joinPair: ownPair(1) }, before: firstHash('create', phone.pubKey) }),
    'as an admin\'s device it lets ANOTHER member in a second time, at a place and with a hash that come first': () => ({ kind: 'join', subject: bea.pubKey, payload: { joinPair: ownPair(94) }, before: firstHash('join', bea.pubKey) }),
    'it gives the person a key of its own on a second making of the circle': () => ({ kind: 'create', subject: phone.pubKey, payload: { role: 'admin', joinPair: ownPair(93) } }),
  };

  /** The hash of the statement that really came first, as Bea holds it. */
  const firstHash = (kind, subject) => {
    const st = (bea.agent.membershipRail.storedStatements(CIRCLE) ?? []).find((x) => x?.body?.kind === kind && x.body.subject === subject);
    if (!st) throw new Error(`Bea holds no ${kind} of that member: the case proves nothing`);
    return st.body.hash;
  };

  beforeAll(async () => {
    ({ relay, phone, bea, laptop } = await bootPersonWithLaptop((id) => { CIRCLE = id; }));
    // the cases below prove nothing when the laptop's pair is not the person's by signature, or when the rows hold no key
    expect(verifyJoinPair(ownPair(), { circleId: CIRCLE, memberWebid: phone.pubKey }), 'the laptop does not hold the member key').not.toBe(null);
    expect((await annaOn(bea)).anna.personKey, 'Bea holds no key of Anna').not.toBe(null);
    expect((await annaOn(phone)).bea.personKey, 'the phone holds no key of Bea').not.toBe(null);
    address = phone.agent.circleAddressFor(CIRCLE);
    // control: an act that IS the laptop's to do is taken by Bea, so what follows is not refused for how it was sent
    const { statement } = await laptop.adversary.signAs({ circleId: CIRCLE, rail: laptop.agent.membershipRail, subtype: LANE, as: phone.pubKey, kind: 'role', subject: bea.pubKey, payload: { by: phone.pubKey, member: bea.pubKey, role: 'member' }, to: [bea.agent.circleAddressFor(CIRCLE)] });
    expect(await until(() => (bea.agent.membershipRail.storedStatements(CIRCLE) ?? []).some((st) => st?.body?.hash === statement.body.hash) || null, { timeout: 10_000, step: 200 }), 'Bea does not take what the laptop may do: the walk proves nothing').toBe(true);
    expect((await annaOn(bea)).bea.personKey, 'Bea holds no key of her own after it').not.toBe(null);
  }, 300_000);

  afterAll(async () => {
    await teardown(phone, bea, laptop);
    try { await (relay?.stop ?? relay?.close)?.(); } catch { /* */ }
  });

  for (const [what, act] of Object.entries(ACTS)) {
    it(`${what}: Bea's and the phone's row for the person stay as they were`, async () => {
      const before = { bea: await annaOn(bea), phone: await annaOn(phone) };
      const { statement } = await laptop.adversary.signAs({ circleId: CIRCLE, rail: laptop.agent.membershipRail, subtype: LANE, as: phone.pubKey, ...act(), to: [] });
      for (const [from, to] of [[laptop, bea], [phone, bea]]) {
        let routed = 0;
        const route = to._routerRef.fn;
        const carries = (p) => p?.event?.body?.hash === statement.body.hash || (p?.statements ?? []).some((st) => st?.body?.hash === statement.body.hash);
        to._routerRef.fn = (env) => { if (carries(env?.payload)) routed += 1; return route(env); };
        try {
          const at = to.agent.circleAddressFor(CIRCLE);
          if (from === laptop) await laptop.adversary.sendSigned({ circleId: CIRCLE, subtype: LANE, statement, to: [at] });
          else await from.agent.sendPeerMessage(at, { subtype: 'circle-membership-catchup-batch', circleId: CIRCLE, statements: [statement], done: true }, { circleId: CIRCLE });
          expect(await until(() => (routed > 0 ? true : null), { timeout: 20_000, step: 200 }), `it never reached ${to.label}: the case proves nothing`).toBe(true);
          await settle(2000);
        } finally { to._routerRef.fn = route; }
      }
      // the phone answers at the same address, and the relay hands a message for it to one device: so the phone's lane takes
      // it at its own door, as a copy from the sibling would arrive there
      await phone.agent.membershipRail.ingest(CIRCLE, statement).catch(() => null);
      await settle(500);
      const held = (n) => (n.agent.membershipRail.storedStatements(CIRCLE) ?? []).some((st) => st?.body?.hash === statement.body.hash);
      console.info(`[enrolled] ${what}: kept bea=${held(bea)} phone=${held(phone)}`);
      expect({ bea: await annaOn(bea), phone: await annaOn(phone) }).toEqual(before);
    }, 120_000);
  }
});
