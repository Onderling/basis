// The decisions open in one circle, for the conversation's "A decision opened" line: the governance fold's answer, read
// again when a decision or the membership moves, one read at a time, and told on only when it differs.
import { describe, it, expect } from 'vitest';
import { EventLog } from '../../src/eventLog.js';
import { createOpenDecisions } from '../../src/v2/openDecisions.js';
import { GOVERNANCE_KIND, proposeEvent, resolveEvent } from '../../src/v2/governanceLog.js';

const flat = (e) => ({ kind: GOVERNANCE_KIND, ...e });
const anna = [{ ref: 'anna', role: 'admin' }, { ref: 'bram', role: 'member' }];
const proposal = flat(proposeEvent({ proposalId: 'p1', action: 'removeMember', subject: 'cas', by: 'anna', at: 1 }));
const closedBy = (by) => flat(resolveEvent({ proposalId: 'p1', status: 'rejected', by, at: 2 }));

function circle(events) {
  const state = { events, reads: 0 };
  const gov = { getContext: async () => { state.reads += 1; return { events: state.events, policy: {}, members: anna, disputed: new Set(), kept: null }; } };
  return { state, gov };
}
const settle = () => new Promise((r) => { setTimeout(r, 10); });

describe('the open decisions of one circle', () => {
  it('an open one is named; closed by an admin it is not, and a member who may not close it changes nothing', async () => {
    const { state, gov } = circle([proposal]);
    const told = [];
    const open = createOpenDecisions({ governance: () => gov, circleId: 'c1', onChange: (ids) => told.push(ids) });
    expect(open.ids(), 'not known before the first answer').toBe(null);
    await open.refresh();
    expect(open.ids()).toEqual(['p1']);
    state.events = [proposal, closedBy('bram')];
    await open.refresh();
    expect(open.ids()).toEqual(['p1']);
    state.events = [proposal, closedBy('anna')];
    await open.refresh();
    expect(open.ids()).toEqual([]);
    expect(told, 'told only when it differs').toEqual([['p1'], []]);
  });

  it('reads again on this circle\'s decisions and membership, not on a chat line or another circle, until stopped', async () => {
    const { state, gov } = circle([proposal]);
    const log = new EventLog({ initial: [], muted: [] });
    const open = createOpenDecisions({ governance: () => gov, circleId: 'c1' });
    const stop = open.follow(log);
    log.appendSilentEntry({ circleId: 'c2', kind: 'governance', id: 'a', payload: {} });
    log.append({ id: 'b', ts: 1, app: 'circle', type: 'chat-message', actor: 'anna', payload: { circleId: 'c1', text: 'hoi' } });
    await settle();
    expect(state.reads).toBe(0);
    log.appendSilentEntry({ circleId: 'c1', kind: 'governance', id: 'c', payload: {} });
    await settle();
    log.appendSilentEntry({ circleId: 'c1', kind: 'membership', id: 'd', payload: {} });
    await settle();
    expect(state.reads).toBe(2);
    stop();
    log.appendSilentEntry({ circleId: 'c1', kind: 'governance', id: 'e', payload: {} });
    await settle();
    expect(state.reads).toBe(2);
  });

  it('a burst is one read and one more, and the last state wins; a read that fails keeps what was known', async () => {
    const { state, gov } = circle([proposal]);
    const open = createOpenDecisions({ governance: () => gov, circleId: 'c1' });
    const first = open.refresh();
    state.events = [proposal, closedBy('anna')];
    for (let i = 0; i < 20; i += 1) open.refresh();
    await first;
    expect(state.reads).toBe(2);
    expect(open.ids()).toEqual([]);
    const broken = createOpenDecisions({ governance: () => { throw new Error('no agent yet'); }, circleId: 'c1' });
    await broken.refresh();
    expect(broken.ids()).toBe(null);
  });
});
