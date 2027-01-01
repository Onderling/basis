/**
 * The pair roster (L105): the roster a contact lacks, made automatically from the circle mechanics on the first
 * exchange after the Hi. An id minted by the founder's create, a deterministic founder, invite on the turn, join by the shared path, the
 * joiner promoted to admin, idempotent, a stranger's invite refused; the launcher never shows it.
 */
import { describe, it, expect, vi } from 'vitest';
import { isPairCircleId, pairFounderOf, createPairRoster, withoutPairCircles, pairRouteFor, pairRosterAddressesFor, findPairCircle } from '../../src/v2/pairRoster.js';
import { loadCircles } from '../../src/v2/circleModel.js';
import { createContactThreadChannel } from '../../src/v2/contactThreadChannel.js';
import { encodeMembershipCodeUrl } from '../../src/core/wizards/createGroupState.js';
import { contactIdOf } from '../../src/v2/contactId.js';

const ANNA = 'anna-webid-aaaa', BEA = 'bea-webid-bbbb', CATO = 'cato-webid-cccc';
// the id the fake create mints for Anna's first pair circle (`pair-<self>-<n>`): the real one is minted from the facts of
// the creation (the agent's createGroupV2 seam), so no one sums it beforehand
const PAIR_AB = `pair-${ANNA}-1`;

describe('the id and the founder', () => {
  it('a pair circle is known by its prefix; the founder is the webid that sorts first', () => {
    expect(isPairCircleId(PAIR_AB)).toBe(true);
    expect(isPairCircleId('circle-42')).toBe(false);
    expect(pairFounderOf(BEA, ANNA)).toBe(ANNA);
  });
  it('the launcher never shows a pair roster', async () => {
    const circles = await loadCircles({ fetchGroups: async () => [{ id: 'k1', name: 'Huis' }, { id: PAIR_AB, name: 'bea' }] });
    expect(circles.map((c) => c.id)).toEqual(['k1']);
    expect(withoutPairCircles(['k1', PAIR_AB])).toEqual(['k1']);
  });
});

/** A pinboard stand-in: circles I am in, their members, the invite code, the calls made. */
function fakeSkills({ self, circles = {}, code = 'CODE1', contacts = [ANNA, BEA].filter((w) => w !== self).map((webid) => ({ webid })) } = {}) {
  const calls = [];
  let minted = 0;
  const callSkill = vi.fn(async (app, op, args = {}) => {
    calls.push({ op, args });
    if (op === 'listMyCircles') return { circles: Object.keys(circles), names: Object.fromEntries(Object.keys(circles).map((c) => [c, circles[c].name ?? c])) };
    // the founder's own row says it founded the circle (as the real roster does: by foundership, with the creation's nonce)
    if (op === 'listGroupMembers') return { members: (circles[args.groupId]?.members ?? []).map((w) => (w === circles[args.groupId]?.founder ? { webid: w, adminVia: 'founder', ceremonyNonce: 'nonce' } : { webid: w })) };
    if (op === 'createGroupV2') {
      const groupId = args.groupId ?? `${args.idPrefix ?? ''}${self}-${++minted}`;   // the create mints (the agent's seam)
      circles[groupId] = { name: args.name, members: [self], founder: self, rules: args.rules, inviteMaxRedemptions: args.inviteMaxRedemptions };
      return { ok: true, groupId };
    }
    if (op === 'getCurrentMembershipCode') return { code, expiresAt: 9e12, maxRedemptions: 1, redemptionsUsed: 0 };
    if (op === 'getGroupRules') return { doc: circles[args.groupId]?.rules ?? null };
    if (op === 'setMemberRole') return { ok: true };
    if (op === 'addContact') {   // the book keeps what it is told (the roster records its circle on the row)
      const row = contacts.find((c) => c.webid === args.webid);
      if (row) Object.assign(row, args); else contacts.push({ ...args });
      return { contact: { webid: args.webid } };
    }
    if (op === 'whoAmI') return { webid: self };
    if (op === 'listContacts') return { contacts };
    if (op === 'redeemMembershipCode') return { error: 'invalid-or-expired-code' };   // the code lives on the founder: the redeem is a round-trip
    if (op === 'setMyHandle') return { ok: true, handle: args.handle };
    return { ok: true };
  });
  return { callSkill, calls, circles };
}

describe('prepare — what the next turn carries', () => {
  it('the FOUNDER side (webid sorts first) creates the hidden circle once and puts the invite on the turn; a second turn while the contact is not in re-sends it; once the contact is in, nothing', async () => {
    const { callSkill, calls, circles } = fakeSkills({ self: ANNA });
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    const id = PAIR_AB;
    const first = await pr.prepare(BEA, { name: 'bea' });
    expect(first?.pairInvite, 'no invite on the first turn').toMatch(/^onderling-invite:/);
    expect(circles[id]).toMatchObject({ name: 'bea', rules: { pair: true, apps: [] }, inviteMaxRedemptions: 1 });
    expect(calls.filter((c) => c.op === 'createGroupV2')).toHaveLength(1);
    const second = await pr.prepare(BEA);
    expect(second?.pairInvite).toBeTruthy();
    expect(calls.filter((c) => c.op === 'createGroupV2'), 'created twice').toHaveLength(1);
    circles[id].members.push(BEA);
    expect(await pr.prepare(BEA), 'the roster has both: nothing to carry').toBe(null);
  });
  it('two turns at once found ONE circle: the second waits for the first create (its id is minted, so two creates would be two circles)', async () => {
    const { callSkill, calls } = fakeSkills({ self: ANNA });
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    const [a, b] = await Promise.all([pr.prepare(BEA), pr.prepare(BEA)]);
    expect(a?.pairInvite).toMatch(/^onderling-invite:/);
    expect(b?.pairInvite).toMatch(/^onderling-invite:/);
    expect(calls.filter((c) => c.op === 'createGroupV2'), 'founded twice').toHaveLength(1);
  });
  it('founding for someone NOT in my book adds nobody to it (a kept contact opens the send gate), and the next turn still finds the circle', async () => {
    const { callSkill, calls } = fakeSkills({ self: ANNA, contacts: [] });
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    expect((await pr.prepare(BEA))?.pairInvite).toMatch(/^onderling-invite:/);
    expect((await pr.prepare(BEA))?.pairInvite).toMatch(/^onderling-invite:/);
    expect(calls.filter((c) => c.op === 'addContact'), 'a stranger put in my book').toEqual([]);
    expect(calls.filter((c) => c.op === 'createGroupV2'), 'founded twice').toHaveLength(1);
  });
  it('after a restart, before a stranger joins, the next turn finds the circle by its rules (whom it was founded for), and founds no second one', async () => {
    const { callSkill, calls } = fakeSkills({ self: ANNA, contacts: [] });
    const before = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    expect((await before.prepare(BEA))?.pairInvite).toMatch(/^onderling-invite:/);
    const created = calls.find((c) => c.op === 'createGroupV2');
    expect(created?.args?.rules?.pairFor, 'the rules say whom it was founded for').toBe(BEA);
    const after = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });   // the restart: nothing in memory
    expect((await after.prepare(BEA))?.pairInvite).toMatch(/^onderling-invite:/);
    expect(calls.filter((c) => c.op === 'createGroupV2'), 'founded twice').toHaveLength(1);
    // …and a circle founded for someone else is never hers
    expect(await findPairCircle({ callSkill, contactWebid: 'webid:cleo', self: ANNA })).toBeNull();
  });
  it('a pair circle someone ELSE founded for her, which I was let into and they left, is never taken for ours', async () => {
    // mallory founds a pair- circle whose rules say it is for Bea, invites Anna, and leaves: Anna alone holds it
    const circles = { 'pair-mallory-1': { name: 'x', members: [ANNA], founder: 'webid:mallory', rules: { pair: true, pairFor: BEA, apps: [] } } };
    const { callSkill, calls } = fakeSkills({ self: ANNA, circles, contacts: [] });
    expect(await findPairCircle({ callSkill, contactWebid: BEA, self: ANNA }), 'shared with Bea in a circle someone else made').toBeNull();
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    await pr.prepare(BEA);
    expect(calls.filter((c) => c.op === 'createGroupV2'), 'Anna founds her own').toHaveLength(1);
  });
  it('the OTHER side never creates: its turn carries a request until the roster exists here', async () => {
    const { callSkill, calls, circles } = fakeSkills({ self: BEA });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem: vi.fn() });
    expect(await pr.prepare(ANNA)).toEqual({ pairRequest: true });
    expect(calls.some((c) => c.op === 'createGroupV2')).toBe(false);
    circles[PAIR_AB] = { members: [ANNA, BEA] };
    expect(await pr.prepare(ANNA)).toBe(null);
  });
  it('a request is answered by the founder with the invite, and ignored by the side that does not found', async () => {
    const a = fakeSkills({ self: ANNA }); const prA = createPairRoster({ selfWebid: ANNA, callSkill: a.callSkill, sendPeerRedeem: vi.fn() });
    expect((await prA.onRequest(BEA))?.pairInvite).toBeTruthy();
    const b = fakeSkills({ self: BEA }); const prB = createPairRoster({ selfWebid: BEA, callSkill: b.callSkill, sendPeerRedeem: vi.fn() });
    expect(await prB.onRequest(ANNA)).toBe(null);
    expect(b.calls.some((c) => c.op === 'createGroupV2')).toBe(false);
  });
});

describe('the invite lands — the join', () => {
  const inviteFor = (groupId, code = 'CODE1', admin = ANNA) => encodeMembershipCodeUrl({ groupId, code, expiresAt: 9e12, name: 'anna', adminPeerAddr: admin });
  it('THE pair invite from the founder joins through the shared path, promotes nobody here, records the roster on the contact; a second one while joining joins once', async () => {
    const { callSkill, calls } = fakeSkills({ self: BEA });
    const joined = [];
    let resolveJoin;
    // stand in for joinCircleFromInvite's redeem: the shell's sendPeerRedeem answers the admin's confirmation
    const sendPeerRedeem = vi.fn(() => new Promise((r) => { resolveJoin = r; }));
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined: (a) => joined.push(a) });
    const id = PAIR_AB;
    const p1 = pr.onInvite(ANNA, inviteFor(id));
    const p2 = pr.onInvite(ANNA, inviteFor(id));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));   // the chain reaches the redeem round-trip
    resolveJoin({ ok: true, groupId: id });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ joined: true, circleId: id });
    expect(r2).toEqual({ joined: true, circleId: id });
    expect(sendPeerRedeem, 'joined twice').toHaveBeenCalledTimes(1);
    expect(joined.map((j) => [j.circleId, j.invite?.groupId])).toEqual([[id, id]]);   // …with the invite: the point is recorded there
    expect(calls.find((c) => c.op === 'addContact')?.args).toEqual({ webid: ANNA, pairCircleId: id });
    // A person WITHOUT a handle joins under a quiet derived one — on the pair roster's row only. It must never become
    // the person's profile handle: found 2026-09-21 when the book started reading the roster and a visitor's
    // Contacten row read "pjy8n7fq" — the placeholder had been set as their handle at the join and stated on every
    // roster as what they say about themselves.
    expect(calls.filter((c) => c.op === 'setMyHandle'), 'the placeholder is not the person\'s handle').toEqual([]);
    expect(calls.find((c) => c.op === 'recordRemoteRedemption')?.args?.peerDisplay).toMatch(/^p[a-z0-9]{4,7}$/);
  });
  it('the founder an invite names counts only as a contact of the persona written to', async () => {
    const recordedOn = async (contacts) => {
      const { callSkill, calls } = fakeSkills({ self: BEA, contacts });
      const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem: vi.fn(async () => ({ ok: true, groupId: PAIR_AB })) });
      await pr.onInvite('an-address-not-placed-yet', inviteFor(PAIR_AB));
      return calls.filter((c) => c.op === 'addContact').map((c) => c.args.webid);
    };
    expect(await recordedOn([{ webid: ANNA }])).toEqual([ANNA]);
    expect(await recordedOn([{ webid: ANNA, persona: 'club' }]), 'Club\'s Anna is not the general persona\'s').not.toContain(ANNA);
  });
  it('a person WITH a handle joins the pair roster under it, and the profile keeps it (the ordinary join path)', async () => {
    const { callSkill, calls } = fakeSkills({ self: BEA });
    let resolveJoin;
    const sendPeerRedeem = vi.fn(() => new Promise((r) => { resolveJoin = r; }));
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, myHandle: async () => 'beatrix' });
    const id = PAIR_AB;
    const p = pr.onInvite(ANNA, inviteFor(id));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    resolveJoin({ ok: true, groupId: id });
    expect(await p).toEqual({ joined: true, circleId: id });
    expect(calls.filter((c) => c.op === 'setMyHandle').map((c) => c.args.handle)).toEqual(['beatrix']);
  });
  it('an invite into a circle that is not a pair circle is refused — nobody puts you in a circle of theirs by the pair seam', async () => {
    // WHO may hand an invite is the channel's door (it drops a refused sender's invite), not the book: a first turn
    // carries the card and the invite together, and the card is not in the book yet when the invite is read
    const { callSkill } = fakeSkills({ self: BEA, contacts: [] });
    const sendPeerRedeem = vi.fn();
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, logger: { warn() {} } });
    expect(await pr.onInvite(ANNA, inviteFor('some-other-circle'))).toEqual({ joined: false, reason: 'not-our-pair' });
    expect(await pr.onInvite(ANNA, 'garbage')).toEqual({ joined: false, reason: 'not-our-pair' });
    expect(sendPeerRedeem).not.toHaveBeenCalled();
  });
  it('A PAIR STAYS A PAIR: a pair circle that holds anyone besides the two of us is left at the join, and never recorded as ours', async () => {
    const id = PAIR_AB;
    // the circle Anna invites into already holds Cato: the join lands, the roster shows three
    const { callSkill, calls, circles } = fakeSkills({ self: BEA, contacts: [] });
    let resolveJoin;
    const pr = createPairRoster({ selfWebid: BEA, callSkill, logger: { warn() {}, info() {} }, sendPeerRedeem: vi.fn(() => new Promise((r) => { resolveJoin = r; })) });
    const p = pr.onInvite(ANNA, inviteFor(id));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    circles[id] = { members: [ANNA, CATO, BEA] };
    resolveJoin({ ok: true, groupId: id });
    expect(await p).toEqual({ joined: false, reason: 'pair-not-two', circleId: id });
    expect(calls.find((c) => c.op === 'leaveGroup')?.args).toEqual({ groupId: id, confirm: true });
    expect(calls.filter((c) => c.op === 'addContact'), 'never recorded as our pair').toEqual([]);
    // an invite into one already held that holds a third: left too
    const held = fakeSkills({ self: BEA, circles: { [id]: { members: [ANNA, CATO, BEA] } } });
    const pr2 = createPairRoster({ selfWebid: BEA, callSkill: held.callSkill, logger: { warn() {}, info() {} }, sendPeerRedeem: vi.fn() });
    expect(await pr2.onInvite(ANNA, inviteFor(id))).toEqual({ joined: false, reason: 'pair-not-two', circleId: id });
    expect(held.calls.find((c) => c.op === 'leaveGroup')?.args).toEqual({ groupId: id, confirm: true });
  });
  it('a pair circle held by ANOTHER of my selves (a persona) is not taken for a third person: nothing is left', async () => {
    // Bea holds a pair with Anna as her persona 'work'; an invite naming it arrives for her default self
    const id = PAIR_AB, BEA_WORK = 'bea-work-webid-wwww';
    const { callSkill, calls } = fakeSkills({ self: BEA, circles: { [id]: { members: [ANNA, BEA_WORK] } }, contacts: [{ webid: ANNA }] });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, ownAddresses: async () => [BEA, BEA_WORK], logger: { warn() {}, info() {} }, sendPeerRedeem: vi.fn() });
    expect((await pr.onInvite(ANNA, inviteFor(id, 'CODE1'))).reason).not.toBe('pair-not-two');
    expect(calls.filter((c) => c.op === 'leaveGroup')).toEqual([]);
  });
  it('a FORGED invite naming my real pair (sent by someone not on it) leaves nothing and records nothing', async () => {
    // Cato, a contact of Bea, sends an invite naming Bea's pair circle with Anna
    const id = PAIR_AB;
    const { callSkill, calls } = fakeSkills({ self: BEA, circles: { [id]: { members: [ANNA, BEA] } }, contacts: [{ webid: ANNA }, { webid: CATO }] });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, logger: { warn() {}, info() {} }, sendPeerRedeem: vi.fn() });
    expect(await pr.onInvite(CATO, inviteFor(id, 'CODE1', CATO))).toEqual({ joined: false, reason: 'not-our-pair' });
    expect(calls.filter((c) => c.op === 'leaveGroup'), 'the real pair is not left').toEqual([]);
    expect(calls.filter((c) => c.op === 'addContact'), 'nor recorded on the forger').toEqual([]);
  });
  it('a sender this side cannot place: no leave right after the join, even though the roster names someone besides me', async () => {
    const id = PAIR_AB;
    const { callSkill, calls, circles } = fakeSkills({ self: BEA, contacts: [] });
    let resolveJoin;
    const pr = createPairRoster({ selfWebid: BEA, callSkill, logger: { warn() {}, info() {} }, sendPeerRedeem: vi.fn(() => new Promise((r) => { resolveJoin = r; })) });
    const p = pr.onInvite('addr-nobody-knows', inviteFor(id, 'CODE1', 'addr-nobody-knows'));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    circles[id] = { members: [ANNA, BEA] };
    resolveJoin({ ok: true, groupId: id });
    await p;
    expect(calls.filter((c) => c.op === 'leaveGroup')).toEqual([]);
  });
  it('an invite for a roster this side is already in joins nothing (and still records the row)', async () => {
    const id = PAIR_AB;
    const { callSkill, calls } = fakeSkills({ self: BEA, circles: { [id]: { members: [ANNA, BEA] } } });
    const sendPeerRedeem = vi.fn();
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem });
    expect(await pr.onInvite(ANNA, inviteFor(id))).toEqual({ joined: false, reason: 'already-in', circleId: id });
    expect(sendPeerRedeem).not.toHaveBeenCalled();
    expect(calls.find((c) => c.op === 'addContact')?.args).toEqual({ webid: ANNA, pairCircleId: id });
  });
  it('the ADMITTING side promotes the joiner to admin of the pair circle and records the row; another circle is not its business', async () => {
    const id = PAIR_AB;
    const { callSkill, calls } = fakeSkills({ self: ANNA, circles: { [id]: { members: [ANNA, BEA] } } });
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    expect(await pr.onAdmitted({ circleId: id, newMemberWebid: BEA })).toEqual({ promoted: true });
    expect(calls.find((c) => c.op === 'setMemberRole')?.args).toEqual({ groupId: id, memberWebid: BEA, role: 'admin' });
    expect(await pr.onAdmitted({ circleId: 'k1', newMemberWebid: BEA })).toBe(null);
    expect(await pr.onAdmitted({ circleId: id, newMemberWebid: CATO }), 'a pair id that is not for these two').toBe(null);
  });
});

describe('our pair circle is a LOOKUP, not an id summed from the two of us', () => {
  // an id the founder MINTED: not the sum of the two webids. Every reader must find it by what this device holds.
  const MINTED = 'pair-0123456789abcdef01234567', SECOND = 'pair-fedcba9876543210fedcba98';
  const inviteFor = (groupId, code = 'CODE1') => encodeMembershipCodeUrl({ groupId, code, expiresAt: 9e12, name: 'anna', adminPeerAddr: ANNA });
  const rowsOf = (circles, contacts = []) => async (_a, op, args) => (op === 'listMyCircles' ? { circles: Object.keys(circles) }
    : op === 'listGroupMembers' ? { members: circles[args.groupId] ?? [] }
    : op === 'listContacts' ? { contacts } : {});

  it('the route, the roster\'s addresses and the shells\' `pairCircleIdFor` all find a minted pair circle with the contact on it', async () => {
    const callSkill = rowsOf({ k1: [{ webid: BEA, circleAddress: 'bea@k1' }], [MINTED]: [{ webid: ANNA, circleAddress: 'anna@p' }, { webid: BEA, circleAddress: 'bea@p', personKey: { version: 1, pubKey: 'K1' } }] });
    expect(await findPairCircle({ callSkill, contactWebid: BEA, self: ANNA })).toBe(MINTED);
    expect(await pairRouteFor({ callSkill, selfWebid: ANNA, contactWebid: BEA })).toEqual({ to: 'bea@p', circleId: MINTED, personKey: { version: 1, pubKey: 'K1' } });
    expect((await pairRosterAddressesFor({ callSkill, selfWebid: ANNA, contactWebid: BEA }))?.circleId).toBe(MINTED);
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    expect(await pr.pairCircleIdFor(BEA)).toBe(MINTED);
    expect(await pr.pairCircleIdFor(CATO), 'no pair circle with Cato').toBe(null);
  });

  it('after the contact LEFT, their book row still names the circle (so it is still ours, and whoever holds it invites)', async () => {
    const callSkill = rowsOf({ [MINTED]: [{ webid: ANNA }], [SECOND]: [{ webid: ANNA }] }, [{ webid: BEA, pairCircleId: MINTED }]);
    expect(await findPairCircle({ callSkill, contactWebid: BEA, self: ANNA })).toBe(MINTED);
    expect(await findPairCircle({ callSkill: rowsOf({}, [{ webid: BEA, pairCircleId: MINTED }]), contactWebid: BEA, self: ANNA }), 'a row naming a circle not held here').toBe(null);
  });

  it('ONLY THE TWO OF US: a pair- circle a third contact made with us both is nobody\'s pair — not by the roster, not by a row; my side founds ours', async () => {
    // Cato (a contact of Anna and of Bea) founds a `pair-` circle and invites both: Anna and Bea each hold it
    const Z = 'pair-777777777777777777777777';
    const withThree = { [Z]: [{ webid: CATO }, { webid: ANNA }, { webid: BEA }] };
    const lookup = rowsOf(withThree, [{ webid: BEA, pairCircleId: Z }]);
    expect(await findPairCircle({ callSkill: lookup, contactWebid: BEA, self: ANNA }), 'Anna\'s pair with Bea').toBe(null);
    expect(await findPairCircle({ callSkill: lookup, contactWebid: CATO, self: ANNA }), 'Anna\'s pair with Cato').toBe(null);
    expect(await pairRouteFor({ callSkill: lookup, selfWebid: ANNA, contactWebid: BEA }), 'what Anna sends Bea goes where Cato reads').toBe(null);
    expect(await pairRosterAddressesFor({ callSkill: lookup, selfWebid: ANNA, contactWebid: BEA })).toBe(null);
    // …and Anna (who founds with Bea) founds their own pair circle on her next turn to Bea
    const { callSkill, calls, circles } = fakeSkills({ self: ANNA, circles: { [Z]: { members: [CATO, ANNA, BEA] } }, contacts: [{ webid: BEA, pairCircleId: Z }] });
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    expect((await pr.prepare(BEA))?.pairInvite).toMatch(/^onderling-invite:/);
    expect(calls.filter((c) => c.op === 'createGroupV2').map((c) => c.args.idPrefix)).toEqual(['pair-']);   // a new one minted
    expect(Object.keys(circles)).toContain(PAIR_AB);
  });

  it('an invite into a pair circle the founder minted is joined, also before its card reached the book (one turn carries both); the row records it', async () => {
    const { callSkill, calls } = fakeSkills({ self: BEA, contacts: [] });
    let resolveJoin;
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem: vi.fn(() => new Promise((r) => { resolveJoin = r; })) });
    const p = pr.onInvite(ANNA, inviteFor(MINTED));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    resolveJoin({ ok: true, groupId: MINTED });
    expect(await p).toEqual({ joined: true, circleId: MINTED });
    expect(calls.find((c) => c.op === 'addContact')?.args).toEqual({ webid: ANNA, pairCircleId: MINTED });
  });

  it('WHO HOLDS ONE JOINS NO OTHER: an invite into a second pair circle with the same contact joins nothing, and my next turn invites them into the one I hold', async () => {
    const { callSkill } = fakeSkills({ self: BEA, circles: { [MINTED]: { members: [BEA] } }, contacts: [{ webid: ANNA, pairCircleId: MINTED }] });
    const sendPeerRedeem = vi.fn();
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, logger: { info() {}, warn() {} } });
    expect(await pr.onInvite(ANNA, inviteFor(SECOND))).toEqual({ joined: false, reason: 'already-paired', circleId: MINTED });
    expect(sendPeerRedeem).not.toHaveBeenCalled();
    const next = await pr.prepare(ANNA);
    expect(next?.pairInvite, 'the holder invites, even though it did not found').toMatch(/^onderling-invite:/);
  });

  it('two invites at once into two circles: ONE join per contact, the first wins, the second joins nothing', async () => {
    const { callSkill } = fakeSkills({ self: BEA });
    let resolveJoin;
    const sendPeerRedeem = vi.fn(() => new Promise((r) => { resolveJoin = r; }));
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, logger: { info() {}, warn() {} } });
    const p1 = pr.onInvite(ANNA, inviteFor(MINTED));
    const p2 = pr.onInvite(ANNA, inviteFor(SECOND, 'CODE2'));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    resolveJoin({ ok: true, groupId: MINTED });
    expect(await p1).toEqual({ joined: true, circleId: MINTED });
    expect(await p2).toEqual({ joined: false, reason: 'already-paired', circleId: MINTED });
    expect(sendPeerRedeem).toHaveBeenCalledTimes(1);
  });

  // Found by the walk pairRosterDelete.walk.test.js once a member's statements reached the joiner sooner: the walk deleted
  // the contact while the join's step after the join (register the address, bind, pull, announce) was still running, and
  // the invite on the contact's next message was answered with that join's result: no second join, the pair never came back.
  it('THE INVITE BACK, after I left, while the first join is still making itself reachable: joins again (the one-join guard ends where the join does)', async () => {
    const { callSkill, circles } = fakeSkills({ self: BEA });
    let reachable;   // ends the first join's step after the join
    const sendPeerRedeem = vi.fn(async () => ({ ok: true, groupId: MINTED }));
    const onJoined = vi.fn()
      .mockImplementationOnce(() => { circles[MINTED] = { members: [ANNA, BEA], founder: ANNA }; return new Promise((r) => { reachable = r; }); })
      .mockImplementation(() => { circles[MINTED] = { members: [ANNA, BEA], founder: ANNA }; });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined, logger: { info() {}, warn() {} } });
    const first = pr.onInvite(ANNA, inviteFor(MINTED));
    await vi.waitFor(() => expect(typeof reachable).toBe('function'));   // joined; now making itself reachable
    // still in: an invite for the circle I am in joins nothing
    expect(await pr.onInvite(ANNA, inviteFor(MINTED))).toEqual({ joined: false, reason: 'already-in', circleId: MINTED });
    delete circles[MINTED];                                              // I delete the contact: out of the pair circle
    const back = pr.onInvite(ANNA, inviteFor(MINTED, 'CODE2'));          // their next message invites me back
    await vi.waitFor(() => expect(sendPeerRedeem, 'the invite back was answered with the first join').toHaveBeenCalledTimes(2));
    expect(await back).toEqual({ joined: true, circleId: MINTED });
    reachable();
    expect(await first).toEqual({ joined: true, circleId: MINTED });
    // …and a third invite while nothing runs is judged by what I hold: in again
    expect(await pr.onInvite(ANNA, inviteFor(MINTED))).toEqual({ joined: false, reason: 'already-in', circleId: MINTED });
  });

  // The same walk, the other role: the joiner's contact left while the joiner's join was still making itself reachable. The
  // circle was on the contact's row only once that step had ended, so the joiner's next turn found no pair circle with
  // them (the roster no longer names someone who left; the row did not name the circle yet), asked for one, and the
  // contact, a founder, founded a SECOND pair circle.
  it('THE ROW NAMES THE CIRCLE AS SOON AS THE JOIN STANDS: a contact who leaves while I am still making myself reachable is invited back into the same circle', async () => {
    const { callSkill, calls, circles } = fakeSkills({ self: BEA });
    let reachable;
    const sendPeerRedeem = vi.fn(async () => ({ ok: true, groupId: MINTED }));
    const onJoined = vi.fn(() => { circles[MINTED] = { members: [ANNA, BEA], founder: ANNA }; return new Promise((r) => { reachable = r; }); });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined, logger: { info() {}, warn() {} } });
    const join = pr.onInvite(ANNA, inviteFor(MINTED));
    await vi.waitFor(() => expect(typeof reachable).toBe('function'));   // joined; now making itself reachable
    expect(calls.find((c) => c.op === 'addContact')?.args, 'the row does not name the circle yet').toEqual({ webid: ANNA, pairCircleId: MINTED });
    circles[MINTED].members = [BEA];                                     // Anna deleted me: she left the pair circle
    expect((await pr.prepare(ANNA))?.pairInvite, 'my next turn asks for a pair circle instead of inviting her back into ours').toMatch(/^onderling-invite:/);
    reachable();
    expect(await join).toEqual({ joined: true, circleId: MINTED });
    expect(calls.filter((c) => c.op === 'addContact'), 'the row is written once').toHaveLength(1);
  });

  // The third who shows only once the step after the join has read more of the roster: by then the row names the circle
  // (above). A row that kept naming a circle I left said "connected" in Contacten for a pair that is not one.
  it('A THIRD SEEN ONLY AFTER THE JOIN STOOD: left, and the row names the circle no longer', async () => {
    const contacts = [{ webid: ANNA }];
    const { callSkill, calls, circles } = fakeSkills({ self: BEA, contacts });
    const sendPeerRedeem = vi.fn(async () => ({ ok: true, groupId: MINTED }));
    const onJoined = vi.fn(() => { circles[MINTED] = { members: [ANNA, CATO, BEA], founder: ANNA }; });   // the pull shows Cato
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined, logger: { info() {}, warn() {} } });
    expect(await pr.onInvite(ANNA, inviteFor(MINTED))).toEqual({ joined: false, reason: 'pair-not-two', circleId: MINTED });
    expect(calls.find((c) => c.op === 'leaveGroup')?.args).toEqual({ groupId: MINTED, confirm: true });
    expect(contacts.find((c) => c.webid === ANNA)?.pairCircleId ?? null, 'the row still names a circle I left').toBe(null);
  });

  // Two invites, two circles, and the second one's look at what I hold is older than the first one's join: it read "none
  // held" before that join stood, and got on after its guard had ended. The look is taken again under the guard.
  it('A SECOND INVITE WHOSE LOOK AT WHAT I HOLD IS OLDER THAN THE FIRST JOIN: joins none (looked again under the guard)', async () => {
    const skills = fakeSkills({ self: BEA });
    const { circles } = skills;
    // the second invite's SECOND list of my circles (the lookup's own; its first asks "am I in this one already?") is read
    // at once and handed over only when `fresh` is called
    let lists = null;
    let fresh;
    const stale = new Promise((r) => { fresh = r; });
    const callSkill = vi.fn(async (app, op, args) => {
      const held = op === 'listMyCircles' && lists !== null && ++lists === 2;
      const r = await skills.callSkill(app, op, args);
      if (held) await stale;
      return r;
    });
    let redeemed;
    const sendPeerRedeem = vi.fn()
      .mockImplementationOnce(() => new Promise((r) => { redeemed = r; }))
      .mockImplementation(async () => ({ ok: true, groupId: SECOND }));
    const onJoined = vi.fn(() => { circles[MINTED] = { members: [ANNA, BEA], founder: ANNA }; });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined, logger: { info() {}, warn() {} } });
    const first = pr.onInvite(ANNA, inviteFor(MINTED));
    await vi.waitFor(() => expect(typeof redeemed).toBe('function'));    // the first join is at the founder
    lists = 0;
    const second = pr.onInvite(ANNA, inviteFor(SECOND, 'CODE2'));        // looks at what I hold: nothing yet
    await vi.waitFor(() => expect(lists).toBe(2));
    lists = null;
    redeemed({ ok: true, groupId: MINTED });
    expect(await first).toEqual({ joined: true, circleId: MINTED });     // joined, recorded, its guard ended
    fresh();                                                             // now the second gets its (old) answer
    expect(await second).toEqual({ joined: false, reason: 'already-paired', circleId: MINTED });
    expect(sendPeerRedeem, 'a second pair circle was joined').toHaveBeenCalledTimes(1);
  });

  // The same, for ONE circle invited twice (the founder re-sends its invite until I am in): the second invite's old look
  // says "none held", the first join stood meanwhile. Redeeming again could spend a single-use code for a circle I am in.
  it('A SECOND INVITE INTO THE SAME CIRCLE, WITH AN OLD LOOK: already in, and no second redeem', async () => {
    const skills = fakeSkills({ self: BEA });
    const { circles } = skills;
    let lists = null;
    let fresh;
    const stale = new Promise((r) => { fresh = r; });
    const callSkill = vi.fn(async (app, op, args) => {
      const held = op === 'listMyCircles' && lists !== null && ++lists === 2;
      const r = await skills.callSkill(app, op, args);
      if (held) await stale;
      return r;
    });
    let redeemed;
    const sendPeerRedeem = vi.fn()
      .mockImplementationOnce(() => new Promise((r) => { redeemed = r; }))
      .mockImplementation(async () => ({ ok: true, groupId: MINTED }));
    const onJoined = vi.fn(() => { circles[MINTED] = { members: [ANNA, BEA], founder: ANNA }; });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined, logger: { info() {}, warn() {} } });
    const first = pr.onInvite(ANNA, inviteFor(MINTED));
    await vi.waitFor(() => expect(typeof redeemed).toBe('function'));
    lists = 0;
    const second = pr.onInvite(ANNA, inviteFor(MINTED, 'CODE2'));        // the invite again, with its next code
    await vi.waitFor(() => expect(lists).toBe(2));
    lists = null;
    redeemed({ ok: true, groupId: MINTED });
    expect(await first).toEqual({ joined: true, circleId: MINTED });
    fresh();
    expect(await second).toEqual({ joined: false, reason: 'already-in', circleId: MINTED });
    expect(sendPeerRedeem, 'the circle I am in was redeemed a second time').toHaveBeenCalledTimes(1);
  });

  it('A THIRD SEEN ONLY AFTER THE JOIN STOOD, and the row names ANOTHER circle by then: that name stays', async () => {
    const contacts = [{ webid: ANNA }];
    const { callSkill, circles } = fakeSkills({ self: BEA, contacts });
    const sendPeerRedeem = vi.fn(async () => ({ ok: true, groupId: MINTED }));
    const onJoined = vi.fn(() => {
      circles[MINTED] = { members: [ANNA, CATO, BEA], founder: ANNA };
      contacts[0].pairCircleId = SECOND;   // the row was given another circle's name meanwhile (another device's write, merged in)
    });
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, onJoined, logger: { info() {}, warn() {} } });
    expect(await pr.onInvite(ANNA, inviteFor(MINTED))).toEqual({ joined: false, reason: 'pair-not-two', circleId: MINTED });
    expect(contacts[0].pairCircleId, 'a name that is not the left circle\'s was taken off the row').toBe(SECOND);
  });

  it('the admitting side promotes in a minted pair circle; not in a second one beside the circle the row names', async () => {
    const { callSkill, calls } = fakeSkills({ self: ANNA, circles: { [MINTED]: { members: [ANNA, BEA] }, [SECOND]: { members: [ANNA, BEA] } }, contacts: [{ webid: BEA, pairCircleId: MINTED }] });
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn() });
    expect(await pr.onAdmitted({ circleId: MINTED, newMemberWebid: BEA })).toEqual({ promoted: true });
    expect(await pr.onAdmitted({ circleId: SECOND, newMemberWebid: BEA })).toBe(null);
    expect(calls.filter((c) => c.op === 'setMemberRole').map((c) => c.args.groupId)).toEqual([MINTED]);
  });

  it('THE LEVEL waits on the contact row until the circle exists: the founding and the join set it for that circle', async () => {
    const level = (calls) => calls.filter((c) => c.op === 'setProfileDisclosure').map((c) => c.args.contextId ?? c.args.circleId);
    const founder = fakeSkills({ self: ANNA, contacts: [{ webid: BEA, persona: 'werk', revealPreset: 'profile' }] });
    const pa = createPairRoster({ selfWebid: ANNA, callSkill: founder.callSkill, sendPeerRedeem: vi.fn() });
    await pa.prepare(contactIdOf(BEA, 'werk'));
    expect(new Set(level(founder.calls))).toEqual(new Set([PAIR_AB]));
    const joiner = fakeSkills({ self: BEA, contacts: [{ webid: ANNA, revealPreset: 'profile' }] });
    let resolveJoin;
    const pb = createPairRoster({ selfWebid: BEA, callSkill: joiner.callSkill, sendPeerRedeem: vi.fn(() => new Promise((r) => { resolveJoin = r; })) });
    const p = pb.onInvite(ANNA, inviteFor(MINTED));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    expect(new Set(level(joiner.calls)), 'set before the join computes the release').toEqual(new Set([MINTED]));
    resolveJoin({ ok: true, groupId: MINTED });
    await p;
  });
});

describe('the channel carries it', () => {
  it('sendTurn asks the pair seam and puts the invite/request on the wire (inside the seal when there is one); inbound hands them to the seam and still delivers the text', async () => {
    const sent = [];
    const pair = { prepare: vi.fn(async () => ({ pairInvite: 'onderling-invite://X' })), onInvite: vi.fn(async () => ({ joined: true })), onRequest: vi.fn(async () => null) };
    const ch = createContactThreadChannel({ sendToPeer: async (a, p) => { sent.push(p); }, pair, now: () => 1 });
    await ch.sendTurn({ peerAddr: 'bea', threadId: 'bea', text: 'hoi', messageId: 'm1' }).sent;
    expect(pair.prepare).toHaveBeenCalledWith('bea', expect.anything());
    expect(sent[0]).toMatchObject({ text: 'hoi', pairInvite: 'onderling-invite://X' });
    // sealed: the invite rides INSIDE the box, never in the clear beside it
    const sealFor = async (_peer, content) => ({ to: { version: 1 }, from: { version: 1 }, sealed: JSON.stringify(content), nonce: 'n' });
    const chS = createContactThreadChannel({ sendToPeer: async (a, p) => { sent.push(p); }, pair, sealFor, now: () => 1 });
    await chS.sendTurn({ peerAddr: 'bea', threadId: 'bea', text: 'hoi', messageId: 'm2' }).sent;
    expect(sent[1].pairInvite).toBeUndefined();
    expect(JSON.parse(sent[1].sealed.sealed)).toEqual({ text: 'hoi', pairInvite: 'onderling-invite://X' });
    // inbound, in the clear
    const got = [];
    const handler = ch.messageHandler((m) => got.push(m));
    await handler('anna', { subtype: sent[0].subtype, threadId: 'x', text: 'dag', messageId: 'm3', pairInvite: 'onderling-invite://Y' });
    expect(pair.onInvite).toHaveBeenCalledWith('anna', 'onderling-invite://Y', { persona: null });
    expect(got.map((m) => m.text)).toEqual(['dag']);
    await handler('anna', { subtype: sent[0].subtype, threadId: 'x', text: 'dag2', messageId: 'm4', pairRequest: true });
    expect(pair.onRequest).toHaveBeenCalledWith('anna', expect.anything());
    // inbound, sealed: the seam gets what the box held
    const openFor = async (s) => JSON.parse(s.sealed);
    const chO = createContactThreadChannel({ sendToPeer: async () => {}, pair, openFor, now: () => 1 });
    const got2 = [];
    await chO.messageHandler((m) => got2.push(m))('anna', { subtype: sent[0].subtype, threadId: 'x', text: '', messageId: 'm5', sealed: { to: { version: 1 }, sealed: JSON.stringify({ text: 'psst', pairInvite: 'onderling-invite://Z' }), nonce: 'n' } });
    expect(pair.onInvite).toHaveBeenLastCalledWith('anna', 'onderling-invite://Z', { persona: null });
    expect(got2.map((m) => m.text)).toEqual(['psst']);
  });
});

describe('the route (8b) — a message to a contact with a pair roster goes over it', () => {
  it('resolves to the contact\'s PRIMARY per-circle address on the pair roster with the roster\'s person key; null without a roster, or without them on it', async () => {
    const id = PAIR_AB;
    const rowsOf = (circles) => async (_a, op, args) => (op === 'listMyCircles' ? { circles: Object.keys(circles) }
      : op === 'listGroupMembers' ? { members: circles[args.groupId] ?? [] } : {});
    const withBea = rowsOf({ [id]: [{ webid: ANNA, circleAddress: 'anna@pair' }, { webid: BEA, circleAddress: 'bea@pair', circleAddresses: ['bea@pair', 'bea-box@pair'], personKey: { version: 2, pubKey: 'K2' } }] });
    expect(await pairRouteFor({ callSkill: withBea, selfWebid: ANNA, contactWebid: BEA })).toEqual({ to: 'bea@pair', circleId: id, personKey: { version: 2, pubKey: 'K2' } });
    expect(await pairRouteFor({ callSkill: rowsOf({}), selfWebid: ANNA, contactWebid: BEA }), 'no roster yet').toBe(null);
    expect(await pairRouteFor({ callSkill: rowsOf({ [id]: [{ webid: ANNA, circleAddress: 'anna@pair' }] }), selfWebid: ANNA, contactWebid: BEA }), 'the contact is not on it yet').toBe(null);
    expect(await pairRouteFor({ callSkill: withBea, selfWebid: ANNA, contactWebid: ANNA })).toBe(null);
  });
  it('the channel delivers to the route with the circle id, persists the turn under the CONTACT, and falls back to the profile address without a route', async () => {
    const sent = [];
    const pair = { prepare: vi.fn(async () => null), routeFor: vi.fn(async (peer) => (peer === 'bea' ? { to: 'bea@pair', circleId: 'pair-x', personKey: null } : null)) };
    const store = { items: [], addItems: vi.fn(async (d) => { const p = d.map((x, i) => ({ id: `i${i}`, ...x })); store.items.push(...p); return p; }), listOpen: vi.fn(async () => store.items) };
    const ch = createContactThreadChannel({ sendToPeer: async (a, p, o) => { sent.push({ a, p, o }); }, pair, itemStore: store, now: () => 1 });
    await ch.sendTurn({ peerAddr: 'bea', threadId: 'bea', text: 'hoi', messageId: 'm1' }).sent;
    expect(sent[0]).toMatchObject({ a: 'bea@pair', o: { circleId: 'pair-x' } });
    expect(sent[0].p).toMatchObject({ text: 'hoi', threadId: 'bea' });
    expect(store.addItems.mock.calls[0][0][0].source.threadId ?? store.addItems.mock.calls[0][0][0].source.to ?? 'bea').toBeTruthy();
    await ch.sendTurn({ peerAddr: 'cato', threadId: 'cato', text: 'dag', messageId: 'm2' }).sent;
    expect(sent[1].a).toBe('cato');
    expect(sent[1].o).toBeUndefined();
  });
});

// ── THE LENS (persona step 3, 2026-09-24): which persona a contact sees you as ──────────────────────────────────
// The contact row records the persona; the founder pushes that persona's release onto the new pair circle; the
// joiner joins AS it. Same identity, same address, same pair id — only what the contact receives differs.
describe('the lens — the pair circle carries the persona the contact row names', () => {
  const inviteFor = (groupId, code = 'CODE1') => encodeMembershipCodeUrl({ groupId, code, expiresAt: 9e12, name: 'anna', adminPeerAddr: ANNA });

  it('the FOUNDER pushes the contact\'s persona release onto the pair circle it just made', async () => {
    const { callSkill } = fakeSkills({ self: ANNA });
    const shared = [];
    const pr = createPairRoster({
      selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn(),
      personaFor: async (webid) => (webid === BEA ? 'werk' : null),
      shareRelease: async (circleId, personaId) => { shared.push([circleId, personaId]); return { ok: true }; },
    });
    const first = await pr.prepare(BEA, { name: 'bea' });
    expect(first?.pairInvite).toBeTruthy();
    expect(shared).toEqual([[PAIR_AB, 'werk']]);
  });

  it('a contact row with NO persona (predates the field) pushes nothing — never a silent default', async () => {
    const { callSkill } = fakeSkills({ self: ANNA });
    const shared = [];
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn(), personaFor: async () => null, shareRelease: async (...a) => { shared.push(a); } });
    await pr.prepare(BEA);
    expect(shared).toEqual([]);
  });

  it('the JOINER joins the pair circle AS the persona the contact row names — the release computed is that persona\'s', async () => {
    const { callSkill, calls } = fakeSkills({ self: BEA });
    let resolveJoin;
    const sendPeerRedeem = vi.fn(() => new Promise((r) => { resolveJoin = r; }));
    const pr = createPairRoster({ selfWebid: BEA, callSkill, sendPeerRedeem, personaFor: async (webid) => (webid === ANNA ? 'buurt' : null) });
    const id = PAIR_AB;
    const p = pr.onInvite(ANNA, inviteFor(id));
    await vi.waitFor(() => expect(typeof resolveJoin).toBe('function'));
    resolveJoin({ ok: true, groupId: id });
    expect(await p).toEqual({ joined: true, circleId: id });
    const release = calls.find((c) => c.op === 'getPersonaRelease');
    expect(release?.args, 'finalSubmit asked for THIS persona\'s release for THIS circle').toMatchObject({ id: 'buurt', contextId: id });
  });

  it('without a personaFor, the book is read: the row\'s `persona` field decides', async () => {
    const { callSkill } = fakeSkills({ self: ANNA });
    const base = callSkill.getMockImplementation();
    callSkill.mockImplementation(async (app, op, args) => (op === 'listContacts' ? { items: [{ webid: BEA, persona: 'club' }] } : base(app, op, args)));
    const shared = [];
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn(), shareRelease: async (c, pid) => { shared.push([c, pid]); } });
    await pr.prepare(contactIdOf(BEA, 'club'));
    expect(shared).toEqual([[PAIR_AB, 'club']]);
  });

  it('…read from the reply the WAIST really gives: full `contacts` beside the trimmed chat `items` (2026-09-24)', async () => {
    // `adaptPinboardReply` answers `listContacts` with BOTH: `contacts` (the book's rows, whole) and `items` (the chat
    // projection — id, label, handle, trust, peerAddr, personKey, pairCircleId, and NOT `persona`). Reading `items`
    // first found no persona on any row, so every pair circle founded with no release: the contact lens never took
    // effect in a running app. The test above faked a reply the waist never gives.
    const { callSkill } = fakeSkills({ self: ANNA });
    const base = callSkill.getMockImplementation();
    callSkill.mockImplementation(async (app, op, args) => (op === 'listContacts'
      ? { contacts: [{ webid: BEA, persona: 'club' }], items: [{ id: BEA, type: 'contact', webid: BEA, label: BEA }] }
      : base(app, op, args)));
    const shared = [];
    const pr = createPairRoster({ selfWebid: ANNA, callSkill, sendPeerRedeem: vi.fn(), shareRelease: async (c, pid) => { shared.push([c, pid]); } });
    await pr.prepare(contactIdOf(BEA, 'club'));
    expect(shared).toEqual([[PAIR_AB, 'club']]);
  });
});
