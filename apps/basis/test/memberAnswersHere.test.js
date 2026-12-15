/**
 * DOES A MEMBER ANSWER THIS DEVICE WHERE IT STANDS NOW (restoreEpochSeek.js): whose answer counts, and at which address.
 */
import { describe, it, expect } from 'vitest';
import { createMemberAnswers } from '../src/v2/restoreEpochSeek.js';
import { buildCircleLanes } from '../src/v2/circleLanes.js';
import { makePeerRouter } from '../src/core/handlers/peerRouter.js';

const asked = (answer) => {
  const answers = createMemberAnswers({
    membersOf: async () => [{ webid: 'me', circleAddress: 'mine-now' }, { webid: 'bea', circleAddress: 'bea-there' }],
    selfRefOf: () => 'me', addressOf: () => 'mine-now', waitMs: 40,
    ask: (circleId) => { if (answer) answers.tell({ circleId, lane: 'membership', ...answer }); },
  });
  return answers.answeredHere(['c1']).then((got) => [...got]);
};

describe('a member answers here', () => {
  it('another member, at the address presented now: counts', async () => {
    expect(await asked({ from: 'bea-there', to: 'mine-now' })).toEqual(['c1']);
  });
  it('a late answer, at the address of an epoch tried before: does not count', async () => {
    expect(await asked({ from: 'bea-there', to: 'mine-before' })).toEqual([]);
  });
  it('an own device, or nobody: does not count', async () => {
    expect(await asked({ from: 'mine-other', to: 'mine-now' })).toEqual([]);
    expect(await asked({ to: 'mine-now' })).toEqual([]);
    expect(await asked(null)).toEqual([]);
  });
});

/** THE SHELLS' OWN ROAD, the shared lane table behind the peer router: the address an answer arrived at reaches the agent. */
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
