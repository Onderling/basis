/**
 * A CLOSE THIS DEVICE FOLDED WHILE ITS AUTHOR WAS AN ADMIN KEEPS COUNTING HERE (keptCloses.js): a later demotion or
 * removal does not open its proposal again, not after a restart and not after a compaction. A close is noted only when
 * it folds with its author an admin, never removed; a fresh device folds with today's admins.
 */
import { describe, it, expect } from 'vitest';
import { EventLog } from '../../src/eventLog.js';
import { keptClosesFor, GOVERNANCE_CLOSE_KEPT_KIND } from '../../src/v2/keptCloses.js';
import { foldGovernance, proposeEvent, resolveEvent } from '../../src/v2/governanceLog.js';
import { normalizeCirclePolicy } from '../../src/v2/circlePolicy.js';
import { DECISION_STATUS } from '../../src/v2/governanceDecision.js';
import { isSilentEntry } from '../../src/eventLog.js';

const C = 'circle-kept-closes';
const policy = normalizeCirclePolicy({ governance: { removeMember: 'member-vote' } });
const withAdmin = [{ ref: 'admin0', role: 'admin' }, { ref: 'm0', role: 'member' }, { ref: 'm1', role: 'member' }];
const demoted = [{ ref: 'admin0', role: 'member' }, { ref: 'm0', role: 'admin' }, { ref: 'm1', role: 'member' }];
const events = [
  proposeEvent({ proposalId: 'p1', action: 'removeMember', subject: 'm1', by: 'm0', deadline: 100 }),
  { ...resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.APPROVED, by: 'admin0', at: 5 }), hash: 'close-by-admin0' },
];
const closedOn = (log, members) => foldGovernance(events, { policy, members, now: 0, kept: keptClosesFor(log, C) }).proposals[0].closed;

describe('the kept closes', () => {
  it('folded once with its author an admin, a close stays closed after that admin is demoted', () => {
    const log = new EventLog();
    expect(closedOn(log, withAdmin)).toBe(true);
    expect(closedOn(log, demoted), 'the demotion opened the proposal again').toBe(true);
  });

  it('a fresh device folds with today\'s admins: the demoted admin\'s close does not count there (not carried)', () => {
    expect(closedOn(new EventLog(), demoted)).toBe(false);
  });

  it('kept through a restart: the log read back from its entries still holds it', () => {
    const log = new EventLog();
    closedOn(log, withAdmin);
    const restarted = new EventLog({ initial: log.query({}) });
    expect(closedOn(restarted, demoted)).toBe(true);
  });

  it('kept through a compaction: a record, never dropped by the retention walk', () => {
    const clock = { t: Date.now() };   // the entry is stamped with the real time: the walk must see it as old
    const log = new EventLog({ now: () => clock.t, retention: { short: 1, chat: 1, audit: 1, own: 1 } });
    closedOn(log, withAdmin);
    clock.t += 365 * 86_400_000;
    log.prune();
    expect(keptClosesFor(log, C).has('close-by-admin0')).toBe(true);
    expect(closedOn(log, demoted)).toBe(true);
  });

  it('a kept close never beats a current admin\'s: the demoted admin\'s close held from before, the new admin\'s stands', () => {
    // admin0's close reached this device before admin0's demotion folded (kept); then m0, admin now, closes for real.
    // admin0's hash sorts first, so at one rank it would win the recorded outcome for good on this device
    const log = new EventLog();
    const early = [events[0], { ...resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'admin0', at: 5 }), hash: 'a-close-by-admin0' }];
    foldGovernance(early, { policy, members: withAdmin, now: 0, kept: keptClosesFor(log, C) });
    const real = { ...resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.APPROVED, by: 'm0', at: 7, counted: [{ ref: 'm0', role: 'admin' }, { ref: 'm1', role: 'member' }] }), hash: 'z-close-by-m0' };
    const p = foldGovernance([...early, real], { policy, members: demoted, now: 0, kept: keptClosesFor(log, C) }).proposals[0];
    expect(p.closedBy).toBe('m0');
    expect(p.status).toBe(DECISION_STATUS.APPROVED);
    expect(p.counted).toEqual([{ ref: 'm0', role: 'admin' }, { ref: 'm1', role: 'member' }]);
    // and with nothing better, the kept close still holds its proposal closed
    expect(foldGovernance(early, { policy, members: demoted, now: 0, kept: keptClosesFor(log, C) }).proposals[0].closedBy).toBe('admin0');
  });

  it('noted only from an admin, once, as a silent entry of its own kind', () => {
    const log = new EventLog();
    const kept = keptClosesFor(log, C);
    foldGovernance([...events.slice(0, 1), { ...resolveEvent({ proposalId: 'p1', status: DECISION_STATUS.REJECTED, by: 'm1', at: 6 }), hash: 'close-by-m1' }],
      { policy, members: withAdmin, now: 0, kept });
    expect(kept.has('close-by-m1'), 'a plain member\'s close was kept').toBe(false);
    closedOn(log, withAdmin); closedOn(log, withAdmin);
    const entries = log.query({}).filter((e) => e?.type === GOVERNANCE_CLOSE_KEPT_KIND);
    expect(entries.length).toBe(1);
    expect(isSilentEntry(entries[0])).toBe(true);
    expect(entries[0].payload).toEqual({ circleId: C, hash: 'close-by-admin0' });
  });
});
