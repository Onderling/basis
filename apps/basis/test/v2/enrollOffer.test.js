/**
 * The add-a-device offer (`onderling-enroll://`, the #54 tail) — the QR-carried transport
 * bootstrap, walked over the real harness. This is the production replacement for the enroll
 * walk's named hand-off ("A′ learns the circle id + B's address directly — the registry/QR-offer's
 * role"): the EXISTING device builds the offer; the fresh install stashes it, runs the phrase
 * ceremony (unchanged — the phrase IS the authority and never rides the offer), reboots enrolled,
 * and the consume half bootstraps every circle: the registry membership record (future boots
 * reopen), the announce to the sibling (the roster set grows — this device becomes reachable),
 * and the membership + governance catch-up pulls.
 *
 * With the ROSTER SEED (pod-less enroll S1) the old gap is closed and ASSERTED here: the sibling
 * serves its membership-redemption trail rows (device-set signed, id-preserved), the fresh
 * device's projection derives a real roster, and fanned membership statements — refused before
 * for want of binding rows — land and fold on top.
 */
import { serveMembersOnly } from '../../src/v2/circleLanes.js';
import { describe, it, expect, afterAll } from 'vitest';
import { InternalTransport, AgentIdentity, packValue, checksum, base32FromBytes } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import {
  bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, bindCircleAddresses,
  until, teardown,
} from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { makeMembershipPeerHandler, MEMBERSHIP_BROADCAST, MEMBERSHIP_CATCHUP_SUBTYPES } from '../../src/v2/membershipRail.js';
import { makeGovernanceCatchUp } from '../../src/v2/governanceCatchUp.js';
import {
  ROSTER_SEED_VERSION, buildRosterSeedRequest, makeRosterSeedServer, makeRosterSeedReceiver,
} from '../../src/v2/rosterSeed.js';

import {
  ENROLL_SCHEME, encodeEnrollOffer, parseEnrollOffer, enrollOfferLink, enrollOfferFromLink,
  stashEnrollOffer, pendingEnrollOffer, clearEnrollOffer, consumeEnrollOffer,
} from '../../src/v2/enrollOffer.js';
import { EventLog } from '../../src/eventLog.js';

let CIRCLE;

const memStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
    removeItem: (k) => { m.delete(k); },
  };
};

function wireMembershipReceiver(node) {
  const handler = makeMembershipPeerHandler({ rail: node.agent.membershipRail });
  const inner = node._routerRef.fn;
  node._routerRef.fn = (env) => {
    if (env?.payload?.subtype === MEMBERSHIP_BROADCAST) { handler(env?.from, env.payload); return undefined; }
    return inner?.(env);
  };
}

/** The membership catch-up pair (serve + receive), wired per-test exactly as the shells wire it —
 *  the consume's membership pull is answered through this. */
function wireMembershipCatchUp(node) {
  const cu = makeGovernanceCatchUp({ ...serveMembersOnly(node.agent),
    rail: node.agent.membershipRail,
    sendToPeer: (addr, payload) => node.agent.sendPeerMessage(addr, payload),
    subtypes: MEMBERSHIP_CATCHUP_SUBTYPES,
  });
  const inner = node._routerRef.fn;
  node._routerRef.fn = (env) => {
    const st = env?.payload?.subtype;
    if (st === cu.subtypes.request) { cu.onRequest(env?.from, env.payload); return undefined; }
    if (st === cu.subtypes.batch) { cu.onBatch(env?.from, env.payload); return undefined; }
    return inner?.(env);
  };
}

describe('the enroll offer — encode/parse', () => {
  it('carries the MEMBER marker and the other members for a recovery-file circle, and reads them back; absent means a sibling', () => {
    const uri = encodeEnrollOffer({ relays: ['wss://r'], circles: [
      { id: 'c1', address: 'bea-webid', member: true, others: ['cas-webid', '', 7] },
      { id: 'c2', address: 'sib-addr' },
    ] });
    const parsed = parseEnrollOffer(uri);
    expect(parsed.ok).toBe(true);
    expect(parsed.circles.map((c) => [c.id, c.member, c.others])).toEqual([['c1', true, ['cas-webid']], ['c2', false, []]]);
  });

  it('round-trips, and every failure is a typed reason', () => {
    const uri = encodeEnrollOffer({
      relays: ['ws://relay.example'],
      circles: [{ id: 'c1', handle: 'anna', address: 'addr-1' }, { id: 'c2', address: 'addr-2' }],
    });
    expect(uri.startsWith(ENROLL_SCHEME)).toBe(true);
    const p = parseEnrollOffer(uri);
    expect(p.ok).toBe(true);
    expect(p.relays).toEqual(['ws://relay.example']);
    expect(p.circles).toEqual([
      { id: 'c1', handle: 'anna', address: 'addr-1', member: false, others: [] },
      { id: 'c2', handle: null, address: 'addr-2', member: false, others: [] },
    ]);

    expect(parseEnrollOffer('onderling-connect://abc').reason).toBe('not-an-enroll-uri');
    expect(parseEnrollOffer(ENROLL_SCHEME + '!!!').reason).toBe('unreadable');
    // a well-formed code (the pack, its checksum, base32) that says the wrong thing
    const packed = (obj) => { const body = packValue(obj); return ENROLL_SCHEME + base32FromBytes([...body, ...checksum(body)]); };
    expect(parseEnrollOffer(packed({ v: 9 })).reason).toBe('wrong-version');
    expect(parseEnrollOffer(packed({ v: 1, c: [] })).reason).toBe('incomplete');
    expect(() => encodeEnrollOffer({ circles: [] })).toThrow();
  });

  it('the LINK form wraps the identical payload — the person chooses how to share', () => {
    const uri = encodeEnrollOffer({ relays: ['ws://r'], circles: [{ id: 'c1', handle: 'anna', address: 'addr-1' }] });
    const link = enrollOfferLink('https://app.onderling.example/basis/', uri);
    expect(link.ok).toBe(true);
    expect(link.link.startsWith('https://app.onderling.example/basis/#enroll=')).toBe(true);

    // Recovered from the full href, from a bare hash, and from the raw code — one box takes all.
    for (const input of [link.link, `#enroll=${link.link.split('#enroll=')[1]}`, uri]) {
      const back = enrollOfferFromLink(input);
      expect(back.ok, input.slice(0, 40)).toBe(true);
      expect(back.uri).toBe(uri);
      expect(back.circles[0]).toEqual({ id: 'c1', handle: 'anna', address: 'addr-1', member: false, others: [] });
    }
    expect(enrollOfferLink('not-a-url', uri).reason).toBe('bad-app-url');
    expect(enrollOfferFromLink('https://app.example/#other=1').reason).toBe('not-an-enroll-link');
    expect(enrollOfferFromLink('').reason).toBe('not-an-enroll-link');
  });

  it('the stash accepts BOTH forms and normalises to the raw code', async () => {
    const storage = memStorage();
    const uri = encodeEnrollOffer({ circles: [{ id: 'c1', handle: 'anna', address: 'addr-1' }] });
    const { link } = enrollOfferLink('https://app.example/', uri);
    expect((await stashEnrollOffer(storage, link)).ok).toBe(true);
    expect((await pendingEnrollOffer(storage))?.circles?.[0]?.id).toBe('c1');
    await clearEnrollOffer(storage);
  });

  it('the stash survives a parse-gate and clears', async () => {
    const storage = memStorage();
    const uri = encodeEnrollOffer({ circles: [{ id: 'c1', handle: 'anna', address: 'addr-1' }] });
    expect((await stashEnrollOffer(storage, 'garbage')).ok).toBe(false);
    expect(await pendingEnrollOffer(storage)).toBeNull();
    expect((await stashEnrollOffer(storage, uri)).ok).toBe(true);
    expect((await pendingEnrollOffer(storage))?.circles?.[0]?.id).toBe('c1');
    await clearEnrollOffer(storage);
    expect(await pendingEnrollOffer(storage)).toBeNull();
  });
});

describe('the enroll offer — the transport-bootstrap corridor over the real harness', () => {
  let B; let A; let A2; let bus;
  afterAll(async () => { await teardown(B, A, A2); });

  it('offer → ceremony → consume: the sibling learns the new device, the registry record lands, the lanes pull', async () => {
    // B creates the circle; A JOINS (write-on-join records A's registry membership {handle, address} —
    // the fact that puts a HANDLE on A's offer). A is the person who will add a second device.
    [B, A] = await Promise.all([
      bootRealAgentNode('B', { itemsLane: true }),
      bootRealAgentNode('A', {
        itemsLane: true,
        agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() },
      }),
    ]);
    bus = await connectNodesOverBus([B, A]);
    for (const n of [B, A]) { wireMembershipReceiver(n); wireMembershipCatchUp(n); }
    await createCircle(B, { setId: (id) => { CIRCLE = id; }, name: 'Enroll offer' });
    const okJoin = await joinExistingCircle(B, A, { groupId: CIRCLE, handle: 'anna' });
    expect(okJoin.joined?.ok, JSON.stringify(okJoin.joined)).toBe(true);
    await bindCircleAddresses([B, A], CIRCLE);
    await Promise.all([B, A].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));
    // The join statement was fanned before A bound its per-circle address (the known
    // send-into-the-void window; production closes it on the next presence re-fan) — hand-carry
    // B's membership lane to A through the production ingest gate, so the SIBLING actually holds
    // the statements A2's pull will ask it for.
    for (const stmt of B.agent.membershipRail.storedStatements(CIRCLE)) {
      await A.agent.membershipRail.ingest(CIRCLE, stmt);
    }

    // The EXISTING device builds the offer: this circle, A's handle, A's per-circle address.
    const built = await A.agent.callSkill('household', 'buildEnrollOffer', { relayUrl: 'ws://relay.example' });
    expect(built.ok, JSON.stringify(built)).toBe(true);
    const offer = parseEnrollOffer(built.uri);
    expect(offer.ok).toBe(true);
    const row = offer.circles.find((c) => c.id === CIRCLE);
    expect(row, 'the offer names the circle').toBeTruthy();
    expect(row.handle, 'the joiner\'s handle rides the offer (from the registry record)').toBe('anna');
    expect(row.address).toBe(A.agent.circleAddressFor(CIRCLE));

    // The NEW device: stash the offer (plain storage — it survives the ceremony reload), then the
    // phrase ceremony, unchanged: typed on the new device, never carried by the offer.
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('A2-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const enrolled = await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'tablet' });
    expect(enrolled.ok).toBe(true);
    await teardown(pre);

    // The enrolled reboot, on the same bus.
    A2 = await bootRealAgentNode('A2', {
      agentOpts: { ...vaults, deviceLog: new EventLog({ initial: [], muted: [] }) },
    });
    expect(A2.pubKey).toBe(A.pubKey);
    const tx = new InternalTransport(bus, A2.pubKey);
    await A2.agent.sa.addSecureTransport('relay', tx);
    A2._busTransport = tx;
    await bindCircleAddresses([A2], CIRCLE);
    wireMembershipReceiver(A2);
    wireMembershipCatchUp(A2);

    // THE CONSUME — what the shells run once per boot.
    const consumed = await consumeEnrollOffer({
      agent: A2.agent,
      callSkill: (app, op, args) => A2.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => A2.agent.sendPeerMessage(to, payload, opts),
      storage,
    });
    expect(consumed.consumed).toBe(true);
    const report = consumed.circles.find((c) => c.circleId === CIRCLE);
    expect(report?.ok, JSON.stringify(consumed)).toBe(true);
    expect(report.steps, 'the registry record landed (future boots reopen through it)').toContain('registry');
    expect(consumed.cleared, 'a fully bootstrapped offer clears its stash').toBe(true);
    expect(await pendingEnrollOffer(storage)).toBeNull();

    // (a) The SIBLING learned the new device — in its DEVICE MAP (the new device introduced itself at the sibling's
    // device address), not on the roster: both present the person's one address in the circle, so A's row is unchanged.
    const addrA2 = A2.agent.circleAddressFor(CIRCLE);
    expect(addrA2, 'one address per persona per circle').toBe(A.agent.circleAddressFor(CIRCLE));
    const learned = await until(async () => {
      const devices = await A.agent.ownDeviceAddressesOf('default');
      return devices.includes(A2.agent.ownDeviceAddress('default')) ? true : null;
    }, { timeout: 15000, step: 100 });
    expect(learned, 'the sibling never learned the new device in its device map').toBe(true);
    // …and the co-member sees one member, one address (no device count)
    const onB = await until(async () => {
      const r = await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE });
      const row = (r?.members ?? []).find((m) => m.webid === A.pubKey);
      return row ? [...new Set([row.circleAddress, ...(row.circleAddresses ?? [])].filter(Boolean))] : null;
    }, { timeout: 10000, step: 100 });
    expect(onB, 'one address on the co-member\'s row').toEqual([addrA2]);

    // (b) The registry membership record on the NEW device carries the handle + its OWN derived
    // address — what reopenMemberCircles reads on every future boot.
    const props = await A2.agent.callSkill('agents', 'getProfileProperties', { id: 'default' });
    const membership = props?.properties?.circleMemberships?.value?.[CIRCLE]
      ?? props?.properties?.circleMemberships?.[CIRCLE] ?? null;
    expect(membership, JSON.stringify(props).slice(0, 300)).toBeTruthy();
    expect(membership.handle).toBe('anna');
    expect(membership.address).toBe(addrA2);

    // (c) THE ROSTER SEED (pod-less enroll S1): the sibling served its trail rows and the
    // TRAIL-LESS device now derives a REAL roster — both members, with the address facts the
    // binding verifiers read. This is the circularity broken.
    expect(report.steps, 'the seed was requested').toContain('seed-requested');
    expect(report.steps, 'the roster derived from the seed before the pulls').toContain('roster-derived');
    const rows = (await A2.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [];
    const webids = rows.map((m) => m.webid ?? m.addr ?? m.ref);
    expect(webids, 'the person\'s own row derives').toContain(A.pubKey);
    expect(webids, 'the other member derives').toContain(B.pubKey);
    expect(rows.some((m) => m.circleAddress || (m.circleAddresses ?? []).length > 0),
      'the derived rows carry the address facts the binding gates read').toBe(true);

    // (d) …and fanned membership statements — refused before for want of binding rows — now LAND:
    // the membership pull (answered by the sibling's catch-up serve) folds on top of the seed.
    const landed = await until(async () => {
      const n = A2.agent.membershipRail ? A2.agent.membershipRail.storedStatements(CIRCLE).length : 0;
      return n > 0 ? true : null;
    }, { timeout: 15000, step: 100 });
    expect(landed, 'no membership statement passed the ingest gate on the seeded device').toBe(true);
  }, 120_000);
});

describe('the enroll offer — the sibling is not there when the new device first boots', () => {
  // The first personal box, 2026-09-18: the web app that made the offer was not on the relay when the box
  // consumed it. The seed request went out, nothing came back, and the consume reported every step ok
  // and CLEARED the offer — "seed requested" counted as done. From then on the box knew no sibling to
  // ask and the web app never heard of it; the way out was a wipe and a second ceremony. A phone asleep
  // at the moment its box first boots is the normal case, not an edge: the offer must stay stashed until
  // the seed has ARRIVED, and the next start must ask again.
  let B; let A; let A2; let bus;
  afterAll(async () => { await teardown(B, A, A2); });

  it('no seed back → the offer stays stashed and the report says so; the sibling back → the next consume completes and clears', async () => {
    [B, A] = await Promise.all([
      bootRealAgentNode('B', { itemsLane: true }),
      bootRealAgentNode('A', { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() } }),
    ]);
    bus = await connectNodesOverBus([B, A]);
    for (const n of [B, A]) { wireMembershipReceiver(n); wireMembershipCatchUp(n); }
    await createCircle(B, { setId: (id) => { CIRCLE = id; }, name: 'Enroll offer' });
    const okJoin = await joinExistingCircle(B, A, { groupId: CIRCLE, handle: 'anna' });
    expect(okJoin.joined?.ok, JSON.stringify(okJoin.joined)).toBe(true);
    await bindCircleAddresses([B, A], CIRCLE);
    await Promise.all([B, A].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));
    for (const stmt of B.agent.membershipRail.storedStatements(CIRCLE)) await A.agent.membershipRail.ingest(CIRCLE, stmt);
    const built = await A.agent.callSkill('household', 'buildEnrollOffer', { relayUrl: 'ws://relay.example' });
    expect(built.ok, JSON.stringify(built)).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);

    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('A2-pre', { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'tablet' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('A2', { agentOpts: { ...vaults, deviceLog: new EventLog({ initial: [], muted: [] }) } });
    expect(A2.pubKey).toBe(A.pubKey);

    // THE SIBLING IS AWAY: A is off the bus while the new device consumes the offer for the first time.
    await A.agent.sa.removeSecureTransport('relay');
    const tx = new InternalTransport(bus, A2.pubKey);
    await A2.agent.sa.addSecureTransport('relay', tx);
    A2._busTransport = tx;
    await bindCircleAddresses([A2], CIRCLE);
    wireMembershipReceiver(A2);
    wireMembershipCatchUp(A2);
    const consume = () => consumeEnrollOffer({
      agent: A2.agent,
      callSkill: (app, op, args) => A2.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, opts) => A2.agent.sendPeerMessage(to, payload, opts),
      storage,
    });
    const first = await consume();
    expect(first.consumed).toBe(true);
    const row1 = first.circles.find((c) => c.circleId === CIRCLE);
    expect(row1.steps, 'the seed was asked for').toContain('seed-requested');
    expect(row1.steps, 'nothing came back').not.toContain('roster-derived');
    expect(row1.ok, 'a circle whose seed never arrived is NOT complete').toBe(false);
    expect(first.cleared, 'the offer stays stashed until the seed has arrived').toBe(false);
    expect(await pendingEnrollOffer(storage), 'still pending for the next start').not.toBeNull();

    // THE SIBLING IS BACK; the next start consumes again — and this time it completes.
    const txA = new InternalTransport(bus, A.pubKey);
    await A.agent.sa.addSecureTransport('relay', txA);
    A._busTransport = txA;
    await bindCircleAddresses([A], CIRCLE);   // its per-circle address rides the new socket, as a reconnect registers it
    const second = await consume();
    const row2 = second.circles.find((c) => c.circleId === CIRCLE);
    expect(row2.steps, JSON.stringify(row2)).toContain('roster-derived');
    expect(row2.ok).toBe(true);
    expect(second.cleared, 'now it clears').toBe(true);
    expect(await pendingEnrollOffer(storage)).toBeNull();
    // the other member's statements come by the lane pulls the consume starts, after it returns: waited for, not assumed
    // (a sliced read made that arrival ~1.3 s; an assertion with no wait was a race the test happened to win)
    const rows = await until(async () => {
      const r = (await A2.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [];
      return r.some((m) => (m.webid ?? m.addr ?? m.ref) === B.pubKey) ? r : null;
    }, { timeout: 30_000, step: 300 }) ?? [];
    expect(rows.map((m) => m.webid ?? m.addr ?? m.ref), 'the other member derives once the seed lands').toContain(B.pubKey);
  }, 150_000);
});

describe('the roster seed — the device-set gate, unit-level', () => {
  const mkIdentity = () => AgentIdentity.generate(new VaultMemory());

  it('a stranger\'s request is refused without reply; a device-set request serves; tampering kills the parcel', async () => {
    const self = await mkIdentity();       // the profile identity (both devices' floor)
    const stranger = await mkIdentity();
    const rows = [{ id: 'r1', type: 'membership-redemption', text: 'joined', source: { groupId: 'c1', redeemedBy: 'w1' } }];
    const sent = [];
    const server = makeRosterSeedServer({
      callSkill: async (app, op) => (op === 'listOpenRequests' ? { items: rows } : {}),
      signerPromise: Promise.resolve({ identity: self }),
      verifyDeviceSet: async ({ author }) => author === self.pubKey,   // the floor, stubbed
      selfPubKey: self.pubKey,
      sendToPeer: (to, payload) => { sent.push({ to, payload }); },
      // The serving device's own address — INSIDE the parcel since 2026-09-13, so the requester holds it
      // before it pulls anything this device signed (a second message let the pull race it).
      ownAnnouncement: async (cid) => ({ circleId: cid, memberWebid: self.pubKey, circleAddress: 'self-in-c1', circleAddressProof: 'proof-1' }),
    });

    // The stranger: a WELL-FORMED, correctly SIGNED request — refused purely on the device set.
    const forged = await buildRosterSeedRequest({ signer: { identity: stranger }, circleId: 'c1', replyTo: 'addr-x' });
    await server('x', forged);
    expect(sent).toHaveLength(0);

    // The sibling: served, to the SIGNED replyTo, with the rows and a verifiable signature.
    const good = await buildRosterSeedRequest({ signer: { identity: self }, circleId: 'c1', replyTo: 'addr-new' });
    await server('x', good);
    expect(sent, 'ONE message: the parcel carries the address; no second announce to race').toHaveLength(1);
    expect(sent[0].to).toBe('addr-new');
    expect(sent[0].payload.body.rows).toHaveLength(1);
    expect(sent[0].payload.body.own, 'the parcel carries the serving device\'s own proven address').toMatchObject({ circleAddress: 'self-in-c1', circleAddressProof: 'proof-1' });

    // The receiver: an untampered parcel applies; a tampered one (rows swapped after signing) is
    // refused before any store write.
    const applied = [];
    const receiver = makeRosterSeedReceiver({
      callSkill: async (app, op, args) => { applied.push({ op, args }); return { ok: true }; },
      verifyDeviceSet: async ({ author }) => author === self.pubKey,
      selfPubKey: self.pubKey,
    });
    const tampered = { ...sent[0].payload, body: { ...sent[0].payload.body, rows: [{ id: 'evil' }] } };
    await receiver('x', tampered);
    expect(applied).toHaveLength(0);
    const tamperedOwn = { ...sent[0].payload, body: { ...sent[0].payload.body, own: { ...sent[0].payload.body.own, circleAddress: 'evil-addr' } } };
    await receiver('x', tamperedOwn);
    expect(applied, 'the address rides under the parcel\'s signature — a swapped one kills the parcel').toHaveLength(0);
    await receiver('x', sent[0].payload);
    // The rows land first, then the sibling's own address goes through the ANNOUNCE door — the proof
    // verifies there or it is refused, exactly as if it had arrived on its own.
    expect(applied.map((a) => a.op).filter((op) => op !== 'listOpenRequests')).toEqual(['recordRosterSeed', 'recordCircleAddressAnnouncement']);
    expect(applied[0].args.rows).toHaveLength(1);
    expect(applied[1].args).toMatchObject({ groupId: 'c1', memberWebid: self.pubKey, circleAddress: 'self-in-c1', circleAddressProof: 'proof-1' });
    expect(ROSTER_SEED_VERSION).toBe(sent[0].payload.body.v);
  });

});
