/**
 * WHO MAY CLOSE A PROPOSAL. A close (`resolve`) folds only from an admin (it enacts or rejects) or from the proposal's
 * own proposer (a withdrawal of their own open proposal: never an enactment). Anyone else's close is not folded: before,
 * any member's close froze the proposal on every device (the admin's sweep skips a closed one, `tally` returns its
 * recorded status without enacting, `override` refuses), so a plain member held a veto over every vote and could show
 * an outcome nobody decided.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeGovernanceOrchestrator } from '../../src/v2/governanceOrchestrator.js';
import { normalizeCirclePolicy } from '../../src/v2/circlePolicy.js';
import { DECISION_STATUS } from '../../src/v2/governanceDecision.js';
import { foldGovernance, proposeEvent, voteEvent, resolveEvent } from '../../src/v2/governanceLog.js';

const members = [
  { ref: 'admin0', role: 'admin' },
  { ref: 'm0', role: 'member' }, { ref: 'm1', role: 'member' },
  { ref: 'm2', role: 'member' }, { ref: 'm3', role: 'member' },
];
const policy = normalizeCirclePolicy({ governance: { removeMember: 'member-vote' } });

/** The admin's device over a log the test writes: its sweep enacts what the log approves. */
function adminDevice(events) {
  const enact = vi.fn(async () => ({ ok: true }));
  const orch = makeGovernanceOrchestrator({
    appendEvent: async (_c, e) => { events.push(e); },
    enact, getContext: async () => ({ policy, members, events }), newProposalId: () => 'unused', now: () => 0, canEnact: () => true,
  });
  return { orch, enact };
}
/** m0 proposes removing m3, and three members say yes: approved, waiting for the admin to enact. */
const approvedRemoval = () => [
  proposeEvent({ proposalId: 'p1', action: 'removeMember', subject: 'm3', by: 'm0', deadline: 100 }),
  voteEvent({ proposalId: 'p1', voter: 'm0', choice: 'yes' }),
  voteEvent({ proposalId: 'p1', voter: 'm1', choice: 'yes' }),
  voteEvent({ proposalId: 'p1', voter: 'm2', choice: 'yes' }),
];
const fold = (events) => foldGovernance(events, { policy, members, now: 0 }).proposals.find((p) => p.proposalId === 'p1');

describe('who may close a proposal', () => {
  it('a plain member\'s close of another\'s approved removal is not folded: the admin still enacts it', async () => {
    const events = [...approvedRemoval(), resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'm2' })];
    expect(fold(events).closed, 'a plain member closed it').toBe(false);
    const { orch, enact } = adminDevice(events);
    const r = await orch.tally({ circleId: 'c1', proposalId: 'p1', enactor: 'admin0' });
    expect(r.enacted, JSON.stringify(r)).toBe(true);
    expect(enact).toHaveBeenCalledWith('c1', 'removeMember', 'm3', 'p1');
  });

  it('a plain member cannot show an outcome nobody decided', () => {
    const open = [proposeEvent({ proposalId: 'p1', action: 'removeMember', subject: 'm3', by: 'm0', deadline: 100 })];
    const p = fold([...open, resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.APPROVED, by: 'm1' })]);
    expect(p.closed).toBe(false);
    expect(p.status).toBe(DECISION_STATUS.PENDING);
  });

  it('the proposer may withdraw their own open proposal, never enact it', () => {
    const open = [proposeEvent({ proposalId: 'p1', action: 'removeMember', subject: 'm3', by: 'm0', deadline: 100 })];
    const withdrawn = fold([...open, resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'm0' })]);
    expect(withdrawn.closed).toBe(true);
    expect(withdrawn.closedBy).toBe('m0');
    const enacted = fold([...open, resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.APPROVED, by: 'm0' })]);
    expect(enacted.closed, 'a proposer recorded their own proposal as approved').toBe(false);
  });

  it('an admin\'s close stands, and outranks the proposer\'s', () => {
    const events = [...approvedRemoval(),
      resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'm0' }),
      resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.APPROVED, by: 'admin0' })];
    const p = fold(events);
    expect(p.closed).toBe(true);
    expect(p.closedBy).toBe('admin0');
    expect(p.status).toBe(DECISION_STATUS.APPROVED);
  });

  it('in any order: a close that arrives before its proposal is judged by the same rule', () => {
    const [propose, ...votes] = approvedRemoval();
    const byProposer = resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'm0' });
    const byOther = resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'm2' });
    expect(fold([byOther, propose, ...votes]).closed).toBe(false);
    expect(fold([byProposer, propose, ...votes]).closedBy).toBe('m0');
  });
});
