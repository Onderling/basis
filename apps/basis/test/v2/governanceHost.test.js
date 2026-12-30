/**
 * Governance host factory (Phase 4 §5, L4) — the shared wiring both shells use.
 *
 * Locks: each action maps to the REAL op (removeMember → pinboard removeMember, changeRule →
 * editGroupRules); the admin gate (Decision A) lets an admin device enact but not a member
 * device; and view() projects the current fold for the shell.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeCircleGovernance } from '../../src/v2/governanceHost.js';
import { normalizeCirclePolicy } from '../../src/v2/circlePolicy.js';
import { DECISION_STATUS } from '../../src/v2/governanceDecision.js';
import { voteEvent, proposeEvent } from '../../src/v2/governanceLog.js';

const members = [
  { ref: 'admin0', role: 'admin' },
  { ref: 'm0', role: 'member' }, { ref: 'm1', role: 'member' }, { ref: 'm2', role: 'member' },
];

/** Build a host over an in-memory log; `localActorRef` decides this device's enact authority. */
function host({ governance = {}, localActorRef = 'admin0', events = [], setPolicy = null, members: roster = members } = {}) {
  const policy = normalizeCirclePolicy({ governance });
  const callSkill = vi.fn(async () => ({ ok: true }));
  let n = 0;
  const gov = makeCircleGovernance({
    callSkill,
    // The host consumes the rail's VERIFIED state; these pure-fake tests supply it directly (no dispute
    // machinery here — the rail's own suite covers fork-proofs).
    readGovernanceState: async () => ({ events, disputed: new Set() }),
    appendGovernanceEvent: async (_c, e) => { events.push(e); },
    getPolicy: async () => policy,
    getMembers: async () => roster,
    localActorRef, setPolicy,
    newProposalId: () => `p${(n += 1)}`,
    now: () => 0,
  });
  return { gov, callSkill, events };
}

describe('makeCircleGovernance — enact routing', () => {
  it('an admin removing a member (any-admin) calls pinboard removeMember with the target', async () => {
    const { gov, callSkill } = host({ governance: { removeMember: 'any-admin' } });
    const r = await gov.propose({ circleId: 'c1', action: 'removeMember', subject: 'm2@id', actor: { ref: 'admin0' } });
    expect(r.status).toBe(DECISION_STATUS.APPROVED);
    expect(callSkill).toHaveBeenCalledWith('pinboard', 'removeMember', { groupId: 'c1', memberWebid: 'm2@id', policy: 'graceful', proposalId: expect.any(String) });   // the decision rides the statement
  });

  it('changeRule enacts via editGroupRules with the rules subject', async () => {
    const { gov, callSkill } = host({ governance: { changeRule: 'any-admin' } });
    const rules = { name: 'Huisregels', quietHours: '22-07' };
    await gov.propose({ circleId: 'c1', action: 'changeRule', subject: rules, actor: { ref: 'admin0' } });
    expect(callSkill).toHaveBeenCalledWith('pinboard', 'editGroupRules', { groupId: 'c1', rules, proposalId: expect.any(String) });
  });
});

describe('the admin enact gate (Decision A)', () => {
  it('a member device does not enact an approved vote; an admin device does', async () => {
    // Another member's vote arrives as THEIR event (a device votes only as its own self); this device then casts its own.
    // member device
    const asMember = host({ governance: { removeMember: 'member-vote' }, localActorRef: 'm0' });
    const { proposalId } = await asMember.gov.propose({ circleId: 'c1', action: 'removeMember', subject: 'm2@id', deadline: 100 });  // m0's own yes
    asMember.events.push(voteEvent({ proposalId, voter: 'admin0', choice: 'yes' }));
    const tip = await asMember.gov.vote({ circleId: 'c1', proposalId, choice: 'yes' });
    expect(tip).toMatchObject({ status: DECISION_STATUS.PENDING });                                 // 2/4
    asMember.events.push(voteEvent({ proposalId, voter: 'm1', choice: 'yes' }));
    const tip1 = await asMember.gov.tally({ circleId: 'c1', proposalId });                            // 3/4 → approved
    expect(tip1).toMatchObject({ status: DECISION_STATUS.APPROVED, awaitingEnactment: true, tally: { yes: 3, of: 4 } });   // every reply carries the count
    expect(asMember.callSkill).not.toHaveBeenCalledWith('pinboard', 'removeMember', expect.anything());

    // admin device, same votes (both members' arrive as their events) → its tally enacts
    const asAdmin = host({ governance: { removeMember: 'member-vote' }, localActorRef: 'admin0' });
    const p2 = await asAdmin.gov.propose({ circleId: 'c1', action: 'removeMember', subject: 'm2@id', actor: { ref: 'admin0' }, deadline: 100 });
    asAdmin.events.push(voteEvent({ proposalId: p2.proposalId, voter: 'm0', choice: 'yes' }), voteEvent({ proposalId: p2.proposalId, voter: 'm1', choice: 'yes' }));
    const tip2 = await asAdmin.gov.tally({ circleId: 'c1', proposalId: p2.proposalId });
    expect(tip2).toMatchObject({ status: DECISION_STATUS.APPROVED, enacted: true });
    expect(asAdmin.callSkill).toHaveBeenCalledWith('pinboard', 'removeMember', { groupId: 'c1', memberWebid: 'm2@id', policy: 'graceful', proposalId: expect.any(String) });   // the decision rides the statement
  });

  it('a second admin\'s sweep does not close another admin\'s act as rejected while its close is still on the way', async () => {
    // admin0 removed m2 on its own word: a propose and its close, fanned as two statements. admin1's device holds the
    // propose and not yet the close when its sweep runs (the panel opened). The act is admin0's, already enacted there;
    // this device has nothing to decide, and a rejected close of its own would compete with admin0's approved one.
    const twoAdmins = [...members, { ref: 'admin1', role: 'admin' }];
    const events = [proposeEvent({ proposalId: 'p-a0', action: 'removeMember', subject: 'm2@id', by: 'admin0' })];
    const { gov, callSkill } = host({ governance: { removeMember: 'any-admin' }, localActorRef: 'admin1', events, members: twoAdmins });
    await gov.settle('c1');
    expect(events.filter((e) => e.event === 'resolve')).toEqual([]);
    expect(callSkill).not.toHaveBeenCalledWith('pinboard', 'removeMember', expect.anything());
  });

  it('a device votes only as its own self — a caller-named voter does not decide', async () => {
    const asMember = host({ governance: { removeMember: 'member-vote' }, localActorRef: 'm0' });
    const { proposalId } = await asMember.gov.propose({ circleId: 'c1', action: 'removeMember', subject: 'm2@id', actor: { ref: 'admin0' }, deadline: 100 });
    await asMember.gov.vote({ circleId: 'c1', proposalId, voter: 'm1', choice: 'yes' });
    const voters = asMember.events.filter((e) => e.event === 'vote').map((e) => e.voter);
    expect(voters.length).toBeGreaterThan(0);
    expect(new Set(voters)).toEqual(new Set(['m0']));
  });
});

describe('view()', () => {
  it('projects the current open proposals for the shell', async () => {
    const { gov } = host({ governance: { removeMember: 'member-vote' } });
    await gov.propose({ circleId: 'c1', action: 'removeMember', subject: 'm2@id', actor: { ref: 'admin0' }, deadline: 100 });
    const v = await gov.view('c1', { labelForSubject: (s) => `lid ${s}` });
    expect(v.hasOpen).toBe(true);
    expect(v.open[0]).toMatchObject({ action: 'removeMember', subjectLabel: 'lid m2@id', decisionClass: 'member-vote' });
  });
});

describe('a member PROPOSES a circle-policy change (the changePolicy action, enacted by an admin)', () => {
  it('under any-admin: the member\'s proposal stays open; an admin\'s yes enacts the patch, an admin\'s no rejects it', async () => {
    const events = [];
    const setPolicy = vi.fn(async () => ({ ok: true }));
    const member = host({ governance: { changePolicy: 'any-admin' }, localActorRef: 'm0', events, setPolicy });
    const patch = { features: { tasks: true } };
    const r = await member.gov.propose({ circleId: 'c1', action: 'changePolicy', subject: patch, actor: { role: 'member' } });
    expect(r).toMatchObject({ ok: true, status: DECISION_STATUS.PENDING });
    expect(setPolicy).not.toHaveBeenCalled();
    expect(events[0]).toMatchObject({ event: 'propose', action: 'changePolicy', by: 'm0', subject: patch });
    const admin = host({ governance: { changePolicy: 'any-admin' }, localActorRef: 'admin0', events, setPolicy });
    const done = await admin.gov.vote({ circleId: 'c1', proposalId: r.proposalId, choice: 'yes' });
    expect(done).toMatchObject({ status: DECISION_STATUS.APPROVED, enacted: true });
    expect(setPolicy).toHaveBeenCalledWith('c1', patch, { proposalId: expect.any(String) });

    const no = await member.gov.propose({ circleId: 'c1', action: 'changePolicy', subject: { view: 'screen' }, actor: { role: 'member' } });
    expect((await admin.gov.vote({ circleId: 'c1', proposalId: no.proposalId, choice: 'no' })).status).toBe(DECISION_STATUS.REJECTED);
    expect(setPolicy).toHaveBeenCalledTimes(1);
  });

  it('a member\'s yes never enacts it, and other any-admin actions stay the admin\'s alone', async () => {
    const events = [];
    const setPolicy = vi.fn(async () => ({ ok: true }));
    const m0 = host({ governance: { changePolicy: 'any-admin', removeMember: 'any-admin' }, localActorRef: 'm0', events, setPolicy });
    const r = await m0.gov.propose({ circleId: 'c1', action: 'changePolicy', subject: { view: 'screen' }, actor: { role: 'member' } });
    const m1 = host({ governance: { changePolicy: 'any-admin' }, localActorRef: 'm1', events, setPolicy });
    expect((await m1.gov.vote({ circleId: 'c1', proposalId: r.proposalId, choice: 'yes' })).status).toBe(DECISION_STATUS.PENDING);
    expect(setPolicy).not.toHaveBeenCalled();
    const rm = await m0.gov.propose({ circleId: 'c1', action: 'removeMember', subject: 'm2@id', actor: { role: 'member' } });
    expect(rm).toMatchObject({ ok: false });
  });
});

describe('the settings screen says the open proposal\'s state under the fields — both shells, one projection', () => {
  it('"proposed by …" and "waiting on …" (the admins who have not answered), by the roster\'s names', async () => {
    const { policyProposalNote } = await import('../../src/v2/governanceAppWiring.js');
    const roster = [{ webid: 'a1', role: 'admin', name: 'Anne' }, { webid: 'a2', role: 'admin', name: 'Piet' }, { webid: 'm0', role: 'member', name: 'Bob' }];
    const proposals = [{ proposalId: 'p1', by: 'm0', votes: [{ voter: 'm0', choice: 'yes' }, { voter: 'a1', choice: 'yes' }] }];
    expect(policyProposalNote({ proposals, roster })).toEqual([
      { key: 'circle.settings.proposed_by', params: { who: 'Bob' } },
      { key: 'circle.settings.pending_waiting', params: { who: 'Piet' } },
    ]);
    expect(policyProposalNote({ proposals: [], roster })).toEqual([]);
  });
});

