/**
 * What follows a membership change runs for something NEW, once, whichever way it came in; and the governance lane keeps
 * running its own on a repeated answer, which it needs.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createMembershipStored } from '../../src/v2/membershipStored.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';
import { makeGovernanceCatchUp } from '../../src/v2/governanceCatchUp.js';
import { makeMembershipPeerHandler, MEMBERSHIP_BROADCAST, MEMBERSHIP_CATCHUP_SUBTYPES } from '../../src/v2/membershipRail.js';
import { membershipLanded } from '../../src/v2/circleLanes.js';

const st = (hash) => ({ body: { hash, kind: 'join' }, sig: 's' });
/** A rail that holds `had`, and refuses what is in `refuses` until it is taken out. */
const railWith = (had = [], refuses = new Set()) => {
  const held = new Set(had);
  return {
    storedStatements: () => [],
    ingest: async (_c, s) => {
      if (refuses.has(s.body.hash)) return { ok: false, reason: 'not yet' };
      const existed = held.has(s.body.hash); held.add(s.body.hash);
      return { ok: true, existed };
    },
  };
};
afterEach(() => { vi.useRealTimers(); });

describe('the catch-up answer', () => {
  const answer = (cu, ...hashes) => cu.onBatch('addr', { subtype: MEMBERSHIP_CATCHUP_SUBTYPES.batch, circleId: 'c', statements: hashes.map(st) });
  const lane = (rail, o = {}) => {
    const onChange = vi.fn(); const onBatchFrom = vi.fn();
    return { onChange, onBatchFrom, cu: makeGovernanceCatchUp({ rail, sendToPeer: () => {}, subtypes: MEMBERSHIP_CATCHUP_SUBTYPES, onChange, onBatchFrom, ...o }) };
  };
  it('membership: nothing new runs nothing, but still counts as an answer; something new runs it once', async () => {
    const { cu, onChange, onBatchFrom } = lane(railWith(['a', 'b']), { reactToNewOnly: true });
    await answer(cu, 'a', 'b');
    expect(onChange).not.toHaveBeenCalled(); expect(onBatchFrom).toHaveBeenCalledTimes(1);
    await answer(cu, 'a', 'n1', 'n2');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it('membership: one refused at first and taken a moment later runs it then', async () => {
    vi.useFakeTimers();
    const refuses = new Set(['late']);
    const { cu, onChange } = lane(railWith(['a'], refuses), { reactToNewOnly: true });
    await answer(cu, 'a', 'late');
    expect(onChange).not.toHaveBeenCalled();
    refuses.clear(); await vi.advanceTimersByTimeAsync(2500);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it('governance: a repeated answer still runs it (a settings change waiting for its author to be an admin here)', async () => {
    const { cu, onChange } = lane(railWith(['a']));
    await answer(cu, 'a');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

it('the live fan: a statement held already runs nothing', async () => {
  const onChange = vi.fn();
  const take = makeMembershipPeerHandler({ rail: railWith(['a']), onChange });
  await take('addr', { subtype: MEMBERSHIP_BROADCAST, circleId: 'c', event: st('a') });
  expect(onChange).not.toHaveBeenCalled();
  await take('addr', { subtype: MEMBERSHIP_BROADCAST, circleId: 'c', event: st('n') });
  expect(onChange).toHaveBeenCalledTimes(1);
});

describe('what is stored outside the lane table', () => {
  it('is said once when new, never when held already or refused; a history says each circle once', async () => {
    const m = createMembershipStored(); const said = vi.fn(); m.setReaction(said);
    const rail = railWith(['a'], new Set(['bad']));
    await m.ingest(rail, 'c', st('a')); await m.ingest(rail, 'c', st('bad'));
    expect(said).not.toHaveBeenCalled();
    expect(await m.ingest(rail, 'c', st('n'))).toMatchObject({ ok: true });
    expect(said).toHaveBeenCalledTimes(1);
    said.mockClear();
    const log = { query: () => [
      { id: '1', type: MEMBERSHIP_LANE, circleId: 'x' }, { id: '2', type: MEMBERSHIP_LANE, circleId: 'x' },
      { id: '3', type: 'chat-message', circleId: 'y' }, { id: '4', type: MEMBERSHIP_LANE, circleId: 'z' },
    ] };
    m.historyLanded(log, new Set(['1', '2', '3']));
    expect(said.mock.calls.map(([c]) => c)).toEqual(['x']);
  });
  it('an own act leaves the shell\'s addition out, the rest runs', () => {
    const shell = vi.fn(); const rereadCircleSenders = vi.fn(async () => {});
    const react = membershipLanded({ rosterReads: { invalidate: () => {} }, rereadCircleSenders }, shell);
    react('c', { shell: false });
    expect(rereadCircleSenders).toHaveBeenCalledWith('c'); expect(shell).not.toHaveBeenCalled();
    react('c'); expect(shell).toHaveBeenCalledWith('c');
  });
});
