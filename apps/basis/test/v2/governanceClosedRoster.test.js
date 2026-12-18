/**
 * A CLOSED DECISION STANDS ON ITS ADMIN'S CLOSING. A member-vote decided 1 of 1 was re-tallied by every device against
 * the roster as it is NOW: one join later it needed 2 of 2, and the change it carried was refused everywhere, the
 * deciding admin's own device included (two phones and a browser walk, 2026-11-27). Now the admin who closes a
 * decision names the members it counted, signed in the closing, and a closed decision is tallied against that list.
 * Only an admin's closing does that (an admin who admits alone could already reach any roster by admitting); a closing
 * by anyone else keeps "the roster as it is now". Open decisions are unchanged.
 */
import { describe, it, expect } from 'vitest';
import { writeSkippedTheVote } from '../../src/v2/governanceReceiverGate.js';
import { foldGovernance, proposeEvent, voteEvent, resolveEvent } from '../../src/v2/governanceLog.js';
import { makeGovernanceOrchestrator } from '../../src/v2/governanceOrchestrator.js';
import { keptClosesFor } from '../../src/v2/keptCloses.js';
import { EventLog } from '../../src/eventLog.js';
import { normalizeCirclePolicy } from '../../src/v2/circlePolicy.js';

const policy = normalizeCirclePolicy({ governance: { changePolicy: 'member-vote' } });
const ADMIN = 'ref-admin'; const LATE = 'ref-late'; const MEMBER = 'ref-member';
const change = { features: { tasks: true } };
const body = (proposalId) => ({ payload: { policy: { ...policy, ...change, features: { ...policy.features, tasks: true } }, proposalId } });
let h = 0;
const signed = (e) => ({ ...e, hash: `h${String(h += 1).padStart(4, '0')}` });
const proposalsFor = (events, members) => foldGovernance(events, { policy, members, now: 0 }).proposals;

describe('a closed decision is tallied against the members its admin counted', () => {
  it('decided 1 of 1 and closed by the admin: a later join does not reopen it (whatever that join says about when)', () => {
    const events = [
      signed(proposeEvent({ proposalId: 'p1', action: 'changePolicy', subject: change, by: ADMIN, at: 10 })),
      signed(voteEvent({ proposalId: 'p1', voter: ADMIN, choice: 'yes', at: 11 })),
      signed(resolveEvent({ proposalId: 'p1', status: 'approved', by: ADMIN, at: 12, counted: [{ ref: ADMIN, role: 'admin' }] })),
    ];
    const now = [{ ref: ADMIN, role: 'admin' }, { ref: LATE, role: 'member' }];
    const skipped = writeSkippedTheVote({ action: 'changePolicy', body: body('p1'), policy, members: now, proposals: proposalsFor(events, now) });
    expect(skipped, 'the late joiner un-decided a closed decision').toBe(false);
  });

  it('an OPEN decision still counts the roster as it is now', () => {
    const events = [
      signed(proposeEvent({ proposalId: 'p2', action: 'changePolicy', subject: change, by: ADMIN, at: 10 })),
      signed(voteEvent({ proposalId: 'p2', voter: ADMIN, choice: 'yes', at: 11 })),
    ];
    const now = [{ ref: ADMIN, role: 'admin' }, { ref: LATE, role: 'member' }];
    expect(writeSkippedTheVote({ action: 'changePolicy', body: body('p2'), policy, members: now, proposals: proposalsFor(events, now) })).toBe(true);
  });

  it('a MEMBER who signs a closing with a list of one does not win alone', () => {
    const events = [
      signed(proposeEvent({ proposalId: 'p3', action: 'changePolicy', subject: change, by: MEMBER, at: 10 })),
      signed(voteEvent({ proposalId: 'p3', voter: MEMBER, choice: 'yes', at: 11 })),
      signed(resolveEvent({ proposalId: 'p3', status: 'approved', by: MEMBER, at: 1, counted: [{ ref: MEMBER, role: 'admin' }] })),
    ];
    const now = [{ ref: ADMIN, role: 'admin' }, { ref: MEMBER, role: 'member' }];
    expect(writeSkippedTheVote({ action: 'changePolicy', body: body('p3'), policy, members: now, proposals: proposalsFor(events, now) })).toBe(true);
  });

  it("an admin's closing wins over a member's competing one, whatever their hashes", () => {
    const events = [
      signed(proposeEvent({ proposalId: 'p4', action: 'changePolicy', subject: change, by: ADMIN, at: 10 })),
      signed(voteEvent({ proposalId: 'p4', voter: ADMIN, choice: 'yes', at: 11 })),
      { ...resolveEvent({ proposalId: 'p4', status: 'rejected', by: MEMBER, at: 13, counted: [{ ref: ADMIN, role: 'admin' }, { ref: MEMBER, role: 'member' }] }), hash: 'a0000' },
      { ...resolveEvent({ proposalId: 'p4', status: 'approved', by: ADMIN, at: 12, counted: [{ ref: ADMIN, role: 'admin' }] }), hash: 'z9999' },
    ];
    const now = [{ ref: ADMIN, role: 'admin' }, { ref: MEMBER, role: 'member' }];
    const p = proposalsFor(events, now).find((x) => x.proposalId === 'p4');
    expect(p).toMatchObject({ closedBy: ADMIN, counted: [{ ref: ADMIN, role: 'admin' }], status: 'approved' });
  });

  it('closed by 1 admin of 1 under admin-quorum: a second admin promoted after does not reopen it', () => {
    const quorum = normalizeCirclePolicy({ governance: { changePolicy: 'admin-quorum' } });
    const events = [
      signed(proposeEvent({ proposalId: 'q1', action: 'changePolicy', subject: change, by: ADMIN, at: 10 })),
      signed(voteEvent({ proposalId: 'q1', voter: ADMIN, choice: 'yes', at: 11 })),
      // LATE was a member when it closed (1 admin of 1 decided), and is promoted after
      signed(resolveEvent({ proposalId: 'q1', status: 'approved', by: ADMIN, at: 12, counted: [{ ref: ADMIN, role: 'admin' }, { ref: LATE, role: 'member' }] })),
    ];
    const now = [{ ref: ADMIN, role: 'admin' }, { ref: LATE, role: 'admin' }];
    const proposals = foldGovernance(events, { policy: quorum, members: now, now: 0 }).proposals;
    expect(writeSkippedTheVote({ action: 'changePolicy', body: body('q1'), policy: quorum, members: now, proposals }), 'a later promotion reopened it').toBe(false);
  });

  it('a counted admin who has left since still counts as the admin they were', () => {
    // three admins at the closing, two said yes: a quorum. The two who said yes leave; the closer (who said no) remains.
    const quorum = normalizeCirclePolicy({ governance: { changePolicy: 'admin-quorum' } });
    const B2 = 'ref-b2'; const B3 = 'ref-b3';
    const events = [
      signed(proposeEvent({ proposalId: 'q2', action: 'changePolicy', subject: change, by: B2, at: 10 })),
      signed(voteEvent({ proposalId: 'q2', voter: B2, choice: 'yes', at: 11 })),
      signed(voteEvent({ proposalId: 'q2', voter: B3, choice: 'yes', at: 11 })),
      signed(voteEvent({ proposalId: 'q2', voter: ADMIN, choice: 'no', at: 11 })),
      signed(resolveEvent({ proposalId: 'q2', status: 'approved', by: ADMIN, at: 12,
        counted: [{ ref: ADMIN, role: 'admin' }, { ref: B2, role: 'admin' }, { ref: B3, role: 'admin' }] })),
    ];
    // today: the closer and an admin promoted since (two admins, so the change does need the vote)
    const now = [{ ref: ADMIN, role: 'admin' }, { ref: LATE, role: 'admin' }];
    const proposals = foldGovernance(events, { policy: quorum, members: now, now: 0 }).proposals;
    expect(writeSkippedTheVote({ action: 'changePolicy', body: body('q2'), policy: quorum, members: now, proposals }), 'the admins who left counted as members').toBe(false);
  });

  it('the orchestrator closes with the members it tallied against', async () => {
    const log = [];
    const members = [{ ref: ADMIN, role: 'admin' }];
    const orch = makeGovernanceOrchestrator({
      appendEvent: async (_c, e) => { log.push(signed(e)); },
      enact: async () => ({ ok: true }),
      getContext: async () => ({ events: log, policy, members, disputed: new Set() }),
      newProposalId: () => 'p5', now: () => 100, canEnact: () => true,
    });
    await orch.propose({ circleId: 'c', action: 'changePolicy', subject: change, actor: { ref: ADMIN } });
    const resolve = log.find((e) => e.event === 'resolve');
    expect(resolve, 'the decision closed').toBeTruthy();
    expect(resolve.counted, 'the members it counted, with the role each had').toEqual([{ ref: ADMIN, role: 'admin' }]);
  });

  // What the limits page says under "An old vote whose admin has left"
  describe('the admin who closed it is gone', () => {
    const HELD = 'circle-closer-left';
    const before = [{ ref: ADMIN, role: 'admin' }, { ref: MEMBER, role: 'member' }, { ref: LATE, role: 'member' }];
    const after = [{ ref: MEMBER, role: 'admin' }, { ref: LATE, role: 'member' }];
    const foldOn = (log, events, members) => foldGovernance(events, { policy, members, now: 0, kept: keptClosesFor(log, HELD) }).proposals;
    /** Is the change refused now, on a device that folded the closing while the admin was one, and on one that comes later? */
    const refused = (events, id) => {
      const early = new EventLog();
      expect(writeSkippedTheVote({ action: 'changePolicy', body: body(id), policy, members: before, proposals: foldOn(early, events, before) }), 'it stood while the admin was one').toBe(false);
      const ask = (log) => writeSkippedTheVote({ action: 'changePolicy', body: body(id), policy, members: after, proposals: foldOn(log, events, after) });
      return { early: ask(early), later: ask(new EventLog()) };
    };

    it('a vote decided on the members it counted falls short on every device alike', () => {
      expect(refused([
        signed(proposeEvent({ proposalId: 'g1', action: 'changePolicy', subject: change, by: ADMIN, at: 10 })),
        signed(voteEvent({ proposalId: 'g1', voter: ADMIN, choice: 'yes', at: 11 })),
        signed(resolveEvent({ proposalId: 'g1', status: 'approved', by: ADMIN, at: 12, counted: [{ ref: ADMIN, role: 'admin' }] })),
      ], 'g1')).toEqual({ early: true, later: true });
    });

    it('one pushed through past its deadline stays on the device that folded it then, and is refused on one that comes later', () => {
      expect(refused([
        signed(proposeEvent({ proposalId: 'g2', action: 'changePolicy', subject: change, by: ADMIN, at: 10, deadline: 20 })),
        signed(voteEvent({ proposalId: 'g2', voter: ADMIN, choice: 'yes', at: 11 })),
        signed(resolveEvent({ proposalId: 'g2', status: 'approved', by: ADMIN, at: 30, counted: before })),
      ], 'g2')).toEqual({ early: false, later: true });
    });
  });
});
