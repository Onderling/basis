import { describe, it, expect, vi } from 'vitest';
import { membershipLanded } from '../../src/v2/circleLanes.js';

// A PAIR STAYS A PAIR after the join too (Frits 2026-12-27: "keep a pair a pair"). The join and the admit refuse a third
// person, but a co-member's modified app can still write one onto the roster. An honest member who sees the roster of a
// pair circle it holds grow past two people leaves it. Every shell hears a membership move through the one reaction the
// lane table builds (`membershipLanded`), so this is tested there.

const ME = 'bea-webid-bbbb', ME_WORK = 'bea-work-webid-wwww', ANNA = 'anna-webid-aaaa', CATO = 'cato-webid-cccc';
const PAIR = `pair-${ANNA}-1`;

function agentWith(rosters) {
  const calls = [];
  const agent = {
    ownAddresses: async () => [ME, ME_WORK],
    callSkill: vi.fn(async (app, op, args = {}) => {
      calls.push({ op, args });
      if (op === 'listMyCircles') return { circles: Object.keys(rosters) };
      if (op === 'listGroupMembers') return { members: (rosters[args.groupId] ?? []).map((webid) => ({ webid })) };
      return { ok: true };
    }),
  };
  return { agent, leaves: () => calls.filter((c) => c.op === 'leaveGroup').map((c) => c.args) };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('an honest member of a pair circle whose roster grows past two', () => {
  it('leaves it once a third person is on the roster', async () => {
    const { agent, leaves } = agentWith({ [PAIR]: [ANNA, ME, CATO] });
    membershipLanded(agent)(PAIR);
    await vi.waitFor(() => expect(leaves()).toEqual([{ groupId: PAIR, confirm: true }]));
  });
  it('stays while the roster holds the two of us (another of my selves is me), and in a circle that is not a pair', async () => {
    const { agent, leaves } = agentWith({ [PAIR]: [ANNA, ME, ME_WORK], 'circle-x': [ANNA, ME, CATO] });
    membershipLanded(agent)(PAIR);
    membershipLanded(agent)('circle-x');
    await settle();
    expect(leaves()).toEqual([]);
  });
  it('does nothing for a pair circle it does not hold, or a roster it cannot read', async () => {
    const held = agentWith({});
    membershipLanded(held.agent)(PAIR);
    const unreadable = agentWith({ [PAIR]: [ANNA, ME, CATO] });
    unreadable.agent.callSkill.mockImplementation(async (_a, op) => { if (op === 'listGroupMembers') throw new Error('no'); return { circles: [PAIR] }; });
    membershipLanded(unreadable.agent)(PAIR);
    await settle();
    expect(held.leaves()).toEqual([]);
    expect(unreadable.agent.callSkill.mock.calls.filter((c) => c[1] === 'leaveGroup')).toEqual([]);
  });
  it('never leaves a pair it cannot place itself on: own addresses that throw, are missing, are empty, or lack the persona on the roster', async () => {
    const cases = {
      throws: async () => { throw new Error('not ready'); },
      missing: undefined,
      empty: async () => [],
      'persona not in the set': async () => [ME],
    };
    for (const [name, own] of Object.entries(cases)) {
      const { agent, leaves } = agentWith({ [PAIR]: name === 'persona not in the set' ? [ANNA, ME_WORK] : [ANNA, ME] });
      if (own === undefined) delete agent.ownAddresses; else agent.ownAddresses = own;
      membershipLanded(agent)(PAIR);
      await settle();
      expect(leaves(), name).toEqual([]);
    }
  });
});
