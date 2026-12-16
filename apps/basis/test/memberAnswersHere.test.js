/**
 * WHERE A MEMBER'S ANSWER ARRIVED reaches the agent on the shells' own road, the shared lane table behind the peer router
 * (the search for the members' epoch counts an answer by it, restoreEpochSeek.js).
 */
import { describe, it, expect } from 'vitest';
import { buildCircleLanes } from '../src/v2/circleLanes.js';
import { makePeerRouter } from '../src/core/handlers/peerRouter.js';

describe('the shared lane table says at which own address a catch-up answer arrived', () => {
  it('for every lane a held device waits on', async () => {
    const told = [];
    const rail = (entryKind) => ({ entryKind, ingest: async () => ({ ok: true }), storedStatements: () => [], catchUpStatements: () => [] });
    const agent = {
      membershipRail: rail('membership'), keyRail: rail('key'), itemsRail: rail('items'), chatRail: rail('chat'),
      callSkill: async () => ({}), sendPeerMessage: async () => {},
      restoreCatchUpAnswered: (circleId, lane, from, to) => { told.push({ circleId, lane, from, to }); },
    };
    const { handlers } = buildCircleLanes({ agent, govRail: rail('governance') });
    const route = makePeerRouter({ handlers, logger: {} });
    const batches = Object.keys(handlers).filter((s) => /^circle-.*catchup-batch$/.test(s));
    for (const subtype of batches) await route({ from: 'bea-there', to: 'mine-before', payload: { subtype, circleId: 'c1', statements: [], done: true } });
    expect(told.map((x) => x.lane).sort()).toEqual(['chat', 'governance', 'items', 'key', 'membership']);
    expect(told.filter((x) => x.to !== 'mine-before' || x.from !== 'bea-there')).toEqual([]);
  });
});
