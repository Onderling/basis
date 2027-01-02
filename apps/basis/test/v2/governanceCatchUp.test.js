import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { bindCircleGovernance, makeGovernanceRail } from '../../src/v2/governanceAppWiring.js';
import { makeGovernanceCatchUp, GOV_CATCHUP_REQUEST } from '../../src/v2/governanceCatchUp.js';
import { serveMembersOnly } from '../../src/v2/circleLanes.js';
import { foldGovernance } from '../../src/v2/governanceLog.js';

// Step 5's acceptance: the THIRD device. A proposes, B votes — C is OFFLINE throughout. On reconnect C
// pulls the circle's governance statements (pull-all, the reliable tier), every one passes the rail's full
// ingest gate, and C folds the IDENTICAL state — under REVERSED delivery and SKEWED `at` timestamps (the
// fold is content-grouped, never clock-ordered). Redelivery is free (idempotent); forged statements in a
// batch drop while the rest land.

const CIRCLE = 'circle:cu';

function fakeEventLog() {
  const entries = []; const byId = new Set();
  return {
    entries,
    query() { return entries.slice().reverse(); },   // newest-first, as the device log reads
    appendSilentEntry({ circleId, kind, payload, id, ts }) {
      if (byId.has(id)) return entries.find((e) => e.id === id);
      byId.add(id);
      const entry = { id, type: kind, circleId, payload, ts, silent: true };
      entries.push(entry); return entry;
    },
  };
}

/** A device: own log + rail + governance handle, sharing one roster (binding rows for everyone). */
async function mkDevice(ref, rosterAll, { policy }) {
  const cid = await AgentIdentity.generate(new VaultMemory());
  const eventLog = fakeEventLog();
  const row = rosterAll.find((m) => m.webid === ref);
  row.circleAddress = cid.pubKey;
  const callSkill = async (o, op, args) => {
    if (op === 'listGroupRoster') return { members: rosterAll.filter((m) => m.webid !== ref) };
    // The rail's default binding reads the DERIVED roster (webid + proven circleAddress rows) —
    // serve the full set, self included, exactly as listGroupMembers projects it.
    if (op === 'listGroupMembers') return { members: rosterAll };
    if (op === 'listMyCircles') return { circles: [{ groupId: CIRCLE }] };
    return { ok: true };
  };
  const circleIdentityFor = async () => cid;
  const rail = makeGovernanceRail({ eventLog, circleIdentityFor, myRef: ref, callSkill });
  const fanned = [];
  const gov = bindCircleGovernance({
    eventLog, callSkill, getPolicy: async () => policy, myRef: ref,
    genId: () => 'prop-cu-1', circleIdentityFor,
    broadcast: (channel, circleId, event) => fanned.push({ circleId, event }),
    setPolicy: async () => ({ ok: true }),
  });
  return { ref, cid, eventLog, rail, gov, fanned, callSkill };
}

async function foldOf(dev) {
  const ctx = await dev.gov.getContext(CIRCLE);
  return foldGovernance(ctx.events, { policy: ctx.policy, members: ctx.members, now: 100, disputed: ctx.disputed });
}
const foldKey = (fold) => JSON.stringify(fold.proposals.map((p) => ({
  id: p.proposalId, action: p.action, closed: p.closed,
  votes: [...p.votes].sort((a, b) => a.voter.localeCompare(b.voter) || (a.at ?? 0) - (b.at ?? 0)),
})));

describe('governance catch-up — the offline third device converges (pull-all, verified, idempotent)', () => {
  it('C misses everything, reconnects, pulls REVERSED + SKEWED statements from A, folds identically', async () => {
    const rosterAll = [
      { webid: 'webid:alice', role: 'admin' }, { webid: 'webid:bob', role: 'admin' }, { webid: 'webid:cato', role: 'member' },
    ];
    const policy = { admins: ['webid:alice', 'webid:bob'], governance: { removeMember: 'member-vote' } };
    const A = await mkDevice('webid:alice', rosterAll, { policy });
    const B = await mkDevice('webid:bob', rosterAll, { policy });
    const C = await mkDevice('webid:cato', rosterAll, { policy });

    // Alice proposes (skewed: at=50) and votes (at=10 — EARLIER than the propose; clock skew).
    await A.gov.propose({ circleId: CIRCLE, action: 'removeMember', subject: 'webid:mel', actor: { ref: 'webid:alice', role: 'admin' } });
    await A.gov.vote({ circleId: CIRCLE, proposalId: 'prop-cu-1', voter: 'webid:alice', choice: 'yes' });
    // The fan reaches B (online) — B ingests alice's statements, then votes himself; his vote fans to A.
    for (const f of A.fanned) await B.rail.ingest(f.circleId, f.event);
    await B.gov.vote({ circleId: CIRCLE, proposalId: 'prop-cu-1', voter: 'webid:bob', choice: 'no' });
    for (const f of B.fanned) await A.rail.ingest(f.circleId, f.event);
    // C was OFFLINE for all of it.
    expect(C.eventLog.entries).toHaveLength(0);

    // A and B agree already (the online pair).
    expect(foldKey(await foldOf(A))).toBe(foldKey(await foldOf(B)));

    // C reconnects → pulls from A. The wire REVERSES the batch (arrival order must not matter).
    const wire = [];
    const catchUpA = makeGovernanceCatchUp({ mayServe: () => true, rail: A.rail, sendToPeer: (addr, payload) => wire.push({ addr, payload }) });
    const landedTotals = [];
    const catchUpC = makeGovernanceCatchUp({ mayServe: () => true,
      rail: C.rail, sendToPeer: () => {}, onChange: (cid) => landedTotals.push(cid),
    });
    await catchUpA.onRequest('peer:cato', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE });
    expect(wire).toHaveLength(1);
    const batch = { ...wire[0].payload, statements: [...wire[0].payload.statements].reverse() };
    const res = await catchUpC.onBatch('peer:alice', batch);
    expect(res.landed).toBe(batch.statements.length);
    expect(landedTotals).toContain(CIRCLE);

    // The third device folds the IDENTICAL state — reorder + skew notwithstanding.
    expect(foldKey(await foldOf(C))).toBe(foldKey(await foldOf(A)));
    const cFold = await foldOf(C);
    expect(cFold.proposals[0].votes).toHaveLength(3);               // alice's implicit propose-vote + her explicit + bob's — all on the offline device

    // Redelivery is free: the same batch again lands nothing new.
    const before = C.eventLog.entries.length;
    await catchUpC.onBatch('peer:alice', batch);
    expect(C.eventLog.entries.length).toBe(before);
  });

  it('a FORGED statement inside a batch drops at the rail gate; the genuine rest still land', async () => {
    const rosterAll = [
      { webid: 'webid:alice', role: 'admin' }, { webid: 'webid:cato', role: 'member' },
    ];
    const policy = { admins: ['webid:alice'], governance: { removeMember: 'member-vote' } };
    const A = await mkDevice('webid:alice', rosterAll, { policy });
    const C = await mkDevice('webid:cato', rosterAll, { policy });
    await A.gov.propose({ circleId: CIRCLE, action: 'removeMember', subject: 'webid:mel', actor: { ref: 'webid:alice', role: 'admin' } });

    const rogue = await AgentIdentity.generate(new VaultMemory());   // NOT on the roster
    const forged = signSpine(rogue, { kind: 'vote', circleId: CIRCLE, subject: 'prop-cu-1', payload: { voter: 'webid:alice', choice: 'yes', authorRef: 'webid:alice' }, parent: null });
    const genuine = A.rail.storedStatements(CIRCLE);
    const catchUpC = makeGovernanceCatchUp({ mayServe: () => true, rail: C.rail, sendToPeer: () => {} });
    const res = await catchUpC.onBatch('peer:x', { subtype: 'circle-governance-catchup-batch', circleId: CIRCLE, statements: [forged, ...genuine] });
    expect(res.landed).toBe(genuine.length);                         // the forgery dropped, the rest landed
    expect(C.eventLog.entries.every((e) => e.payload?.body?.hash !== forged.body.hash)).toBe(true);
    const cFold = await foldOf(C);
    // propose() appends the proposer's own implicit yes — that ONE genuine vote folds; nothing fabricated does.
    expect(cFold.proposals[0].votes).toEqual([expect.objectContaining({ voter: 'webid:alice', choice: 'yes' })]);
  });

  it('requestAll asks every reachable member of every circle (the reconnect kick) — at their PER-CIRCLE address, never mine', async () => {
    const sent = [];
    const rail = { storedStatements: () => [], ingest: async () => ({ ok: false }) };
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail, selfWebid: 'me', sendToPeer: (addr, payload) => sent.push({ addr, subtype: payload.subtype }) });
    const callSkill = async (o, op) => {
      if (op === 'listMyCircles') return { circles: [{ groupId: 'c1' }, { groupId: 'c2' }] };
      if (op === 'listGroupMembers') return { members: [{ webid: 'me', circleAddress: 'me@c' }, { webid: 'w1', circleAddress: 'w1@c' }, { webid: 'w2' /* never announced */ }] };
      return {};
    };
    const { requested } = await cu.requestAll({ callSkill });
    expect(requested).toBe(2);                                       // one reachable member × two circles
    expect(sent.map((s) => s.addr)).toEqual(['w1@c', 'w1@c']);
    expect(sent.every((s) => s.subtype === GOV_CATCHUP_REQUEST)).toBe(true);
  });

  it('requestCircle asks every reachable member of ONE circle — what a fresh joiner runs for the circle it just joined', async () => {
    // 2026-09-21: the derived roster's per-circle address (primary, else the first proven one); a member with none is
    // reached at their global key ONLY when the person allows the address fallback (the fan's rung, the same gate).
    const sent = [];
    const rail = { storedStatements: () => [], ingest: async () => ({ ok: false }) };
    let fallback = false;
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail, selfWebid: 'me', allowGlobal: () => fallback, sendToPeer: (addr, payload) => sent.push({ addr, circleId: payload.circleId }) });
    const callSkill = async (o, op, a) => (op === 'listGroupMembers' && a.groupId === 'c1'
      ? { members: [{ webid: 'w1', circleAddress: 'addr:1' }, { webid: 'w2', circleAddresses: ['addr:2'] }, { webid: 'w3' }, { webid: 'me', circleAddress: 'addr:me' }] } : {});
    expect((await cu.requestCircle('c1', { callSkill })).requested).toBe(2);
    expect(sent).toEqual([{ addr: 'addr:1', circleId: 'c1' }, { addr: 'addr:2', circleId: 'c1' }]);
    fallback = true; sent.length = 0;
    expect((await cu.requestCircle('c1', { callSkill })).requested, 'with the fallback on, w3 is asked at its global key').toBe(3);
    expect(sent[2]).toEqual({ addr: 'w3', circleId: 'c1' });
    expect((await cu.requestCircle('c9', { callSkill })).requested, 'a circle with no roster here asks nobody').toBe(0);
  });
});

describe('the settings history is served whole (the content line needs it)', () => {
  it('every policy-update is in the batch, even behind more than a batch of other statements', async () => {
    const st = (kind, i) => ({ body: { kind, hash: `${kind}-${i}` }, sig: 's' });
    const stored = [...Array.from({ length: 600 }, (_, i) => st('vote', i)), st('policy-update', 1), st('policy-update', 2)];
    const rail = { storedStatements: () => stored, ingest: async () => ({ ok: true }), checkSigned: () => true };
    const sent = [];
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail, sendToPeer: async (to, payload) => { sent.push(payload); } });
    await cu.onRequest('peer', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE });
    const kinds = sent[0].statements.map((s) => s.body.hash);
    expect(kinds).toContain('policy-update-1');
    expect(kinds).toContain('policy-update-2');
    expect(sent[0].statements.length).toBeLessThanOrEqual(500);
  });
});

describe('a request that asks for the answering member\'s own address', () => {
  const rail = { storedStatements: () => [], ingest: async () => ({ ok: true }) };
  it('is answered with my own announcement beside the statements, only when asked for it', async () => {
    const wire = [];
    const own = { circleId: CIRCLE, circleAddress: 'mine', circleAddressProof: 'p' };
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail, sendToPeer: (addr, payload) => wire.push({ addr, payload }), ownAnnouncementFor: () => own });
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, withOwnAddress: true, asker: 'start/ask-back-1' });
    expect(wire.at(-1).payload).toMatchObject({ circleId: CIRCLE, asker: 'start/ask-back-1', announcement: own });
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true });
    expect(wire.at(-1).payload.announcement, 'not asked: none').toBeUndefined();
  });
  it('an ask-back is answered AS THE ADDRESS IT ARRIVED AT and no other; any other request as the address the member is spoken to from', async () => {
    // the asker lets in only the answer from the address it asked (restoredCircleAskBack.js); the address this member is
    // otherwise spoken to from can be an older one, which the asker may have folded as retired
    const wire = [];
    const own = { circleId: CIRCLE, circleAddress: 'mine-next', circleAddressProof: 'p' };
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail, sendToPeer: (addr, payload, opts) => wire.push({ addr, opts }), ownAnnouncementFor: () => own });
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, withOwnAddress: true, asker: 'start/ask-back-1' }, { to: 'mine-next' });
    expect(wire.at(-1)).toEqual({ addr: 'asker', opts: { circleId: CIRCLE, sendAs: 'mine-next', requireSendAs: true } });
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, asker: 'start/1' }, { to: 'mine-next' });
    expect(wire.at(-1), 'not an ask-back: the agent picks the address').toEqual({ addr: 'asker', opts: { circleId: CIRCLE } });
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, asker: 'start/ask-back-2' });
    expect(wire.at(-1), 'an ask-back whose arrival address is not known: as before').toEqual({ addr: 'asker', opts: { circleId: CIRCLE } });
  });
  it('an ask-back that arrived at an address this device RETIRED is answered as the present address, never as the retired one', async () => {
    // whoever keeps a lost device of ours holds the retired address's key too: an answer signed by it would be a second
    // voice of it, and a member that folded the retirement refuses it. Composed as every circle lane is (circleLanes `serve`).
    const wire = [];
    const agent = {
      mayServeCircle: async () => true,
      circleAddressFor: () => 'mine-next',
      ownAddressRetired: (circleId, address) => circleId === CIRCLE && address === 'mine-left',
    };
    const cu = makeGovernanceCatchUp({ ...serveMembersOnly(agent), rail, sendToPeer: (addr, payload, opts) => wire.push({ addr, opts }) });
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, asker: 'start/ask-back-1' }, { to: 'mine-left' });
    expect(wire.at(-1)).toEqual({ addr: 'asker', opts: { circleId: CIRCLE, sendAs: 'mine-next', requireSendAs: true } });
    // an address not retired: as asked, as before
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, asker: 'start/ask-back-2' }, { to: 'mine-other' });
    expect(wire.at(-1)).toEqual({ addr: 'asker', opts: { circleId: CIRCLE, sendAs: 'mine-other', requireSendAs: true } });
    // retired, and no present address known: the agent picks the address (never the retired one named as a must)
    agent.circleAddressFor = () => null;
    await cu.onRequest('asker', { subtype: GOV_CATCHUP_REQUEST, circleId: CIRCLE, answerEmpty: true, asker: 'start/ask-back-3' }, { to: 'mine-left' });
    expect(wire.at(-1).opts.sendAs).not.toBe('mine-left');
  });
  it('the ask names its own id and asks for the address', async () => {
    const wire = [];
    const cu = makeGovernanceCatchUp({ mayServe: () => true, rail, sendToPeer: (addr, payload) => wire.push({ addr, payload }) });
    await cu.requestFrom('bea', CIRCLE, { asker: 'start/ask-back-1', withOwnAddress: true });
    expect(wire[0]).toMatchObject({ addr: 'bea', payload: { circleId: CIRCLE, asker: 'start/ask-back-1', withOwnAddress: true } });
  });
});

