/**
 * The pull a join and a start make says that the circle is asked now (heldCircleHeard.js `asked`), through the lane table
 * every shell spreads; the hold's own ask does not, it has its window already. And the hold names the lanes still held.
 */
import { describe, it, expect, vi } from 'vitest';
import { buildCircleLanes, pullCircleLanes } from '../../src/v2/circleLanes.js';
import { runStartQueue } from '../../src/v2/startQueue.js';
import { createRestoreHold } from '../../src/v2/restoreHold.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';

const table = (members) => {
  const giveBack = vi.fn(); let heldAsk = null; const order = [];
  const agent = {
    callSkill: async (_app, op) => (op === 'listMyCircles' ? { circles: ['c'] } : { members }),
    identity: { chat: { pubKey: 'me' } },
    membershipRail: { entryKind: MEMBERSHIP_LANE, storedStatements: () => [], ingest: async () => ({ ok: true }) },
    circleLanesAsked: vi.fn(() => { order.push('said'); return giveBack; }),
    setRestoreCatchUp: (fn) => { heldAsk = fn; },
  };
  const { catchUps } = buildCircleLanes({ agent, sendToPeer: async () => { order.push('sent'); } });
  return { agent, catchUps, giveBack, order, heldAsk: (...a) => heldAsk(...a) };
};
const BO = [{ webid: 'bo', role: 'member', circleAddress: 'bo-in-c' }];

describe('the pull of a join or a start, through the lane table', () => {
  it('a join says it before anything is sent, and keeps the window when somebody was asked', async () => {
    const t = table(BO);
    await pullCircleLanes(t.catchUps, 'c', { callSkill: t.agent.callSkill });
    expect(t.agent.circleLanesAsked).toHaveBeenCalledWith('c');
    expect(t.order).toEqual(['said', 'sent']); expect(t.giveBack).not.toHaveBeenCalled();
  });
  it('a start too; with nobody to ask it gives the window back', async () => {
    const t = table([]);
    await runStartQueue({ catchUps: t.catchUps, callSkill: t.agent.callSkill });
    expect(t.agent.circleLanesAsked).toHaveBeenCalledTimes(1); expect(t.giveBack).toHaveBeenCalledTimes(1);
  });
  it('the hold\'s own ask does not', async () => {
    const t = table(BO);
    await t.heldAsk('c', [MEMBERSHIP_LANE]);
    expect(t.order).toEqual(['sent']);
  });
});

it('the hold names the lanes still held: not one answered before, nor one answered while it looked', async () => {
  let go = () => {}; const looked = new Promise((r) => { go = r; });
  const hold = createRestoreHold({ held: true, hadHistory: async () => { await looked; return true; }, logger: {} });
  hold.answerCircle('c', 'a');
  const still = hold.heldLanes('c', ['a', 'b', 'd']);
  hold.answerCircle('c', 'b'); go();
  expect(await still).toEqual(['d']);
});
