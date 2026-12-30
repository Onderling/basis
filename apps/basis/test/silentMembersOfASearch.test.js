/**
 * WHO A RETIRE NAMES AS NOT REACHED: the members its search could ask and who did not answer in a circle it asked them in,
 * once each. One who caught up in a shared circle may be behind in a circle alone with this person. A member whose app has
 * given the circle no address yet cannot be asked, so naming them would ask for one more press, every time, for nothing.
 */
import { describe, it, expect } from 'vitest';
import { deriveCircleRoot, deriveCircleAddress } from '@onderling/core';
import { createMembersEpoch, pressSearches } from '../src/core/agent/membersEpoch.js';

const run = async (rows, at) => {
  const sought = pressSearches();
  const { seekMembersEpoch } = createMembersEpoch({
    held: () => true, personas: new Map([['p', { circleRoot: { epoch: 0 }, switchCircleRoot: async () => {}, keepCircleRoot: async () => {} }]]),
    pidOf: () => 'p', selfRefOf: () => 'me',
    callSkill: async (_app, op, { groupId } = {}) => (op === 'listGroupMembers' ? { members: rows[groupId] } : { circles: Object.keys(rows) }),
    memberAnswers: { newSearch: () => 'search-1', answeredAt: async () => (at.length ? { epoch: 0, everyone: false, at } : null) },
    otherEpochs: { room: () => 64, listenAt: async () => ({ epochOf: () => 0, ask: () => {}, close: async () => {} }) },
    askHistory: async () => {}, ownAddressRetired: async () => false, rootMove: { installIn: async () => {}, tell: async () => {} },
  });
  await seekMembersEpoch(Object.keys(rows), { deriveAgentSeed: () => new Uint8Array(32).fill(1) }, { everyCircle: true, sought });
  return sought;
};
const search = async (rows, at) => [...(await run(rows, at)).silent.values()];
const me = { webid: 'me', circleAddress: 'my-address' };

describe('who a retire names as not reached', () => {
  it('who was asked and did not answer; not who answered, not oneself, not a member with no address', async () => {
    const c = [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-1' }, { webid: 'cas', handle: 'cas', circleAddress: 'c-1' }, { webid: 'new', handle: 'new', circleAddress: null }];
    expect(await search({ c }, [{ circleId: 'c', epoch: 0, from: 'c-1' }])).toEqual(['bea']);
  });

  it('who answered in one circle is still named, once, for another where they did not', async () => {
    const rows = { c: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-1' }], d: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-2' }], e: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-3' }] };
    expect(await search(rows, [{ circleId: 'd', epoch: 0, from: 'b-2' }])).toEqual(['bea']);
    expect(await search(rows, ['c', 'd', 'e'].map((c, i) => ({ circleId: c, epoch: 0, from: `b-${i + 1}` })))).toEqual([]);
  });

  it('nobody answered: everybody who was asked', async () => {
    expect(await search({ c: [me, { webid: 'bea', displayName: 'Bea B', handle: 'bea', circleAddresses: ['b-1'] }, { webid: 'new', handle: 'new' }] }, [])).toEqual(['Bea B']);
  });
});

describe('…and in which circle (a held retire names them per circle)', () => {
  it('each circle keeps its own silent members; a circle where everybody answered has none', async () => {
    const rows = { c: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-1' }], d: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-2' }, { webid: 'cas', displayName: 'Cas C', circleAddress: 'c-2' }] };
    const sought = await run(rows, [{ circleId: 'c', epoch: 0, from: 'b-1' }]);
    expect([...sought.silentIn.keys()]).toEqual(['d']);
    expect([...sought.silentIn.get('d')]).toEqual([['bea', 'bea'], ['cas', 'Cas C']]);
  });
});

describe('a search the relay splits in rounds', () => {
  /** Each member answers only where a round asks from the epoch they admit. @returns every place asked from, `circle epoch` */
  const split = async (rows, admits) => {
    const asked = []; let round = [];
    const { seekMembersEpoch } = createMembersEpoch({
      held: () => true, personas: new Map([['p', { circleRoot: { epoch: 0 }, switchCircleRoot: async () => {}, keepCircleRoot: async () => {} }]]),
      pidOf: () => 'p', selfRefOf: () => 'me',
      callSkill: async (_app, op, { groupId } = {}) => (op === 'listGroupMembers' ? { members: rows[groupId] } : { circles: Object.keys(rows) }),
      memberAnswers: {
        newSearch: () => 'search-1',
        answeredAt: async () => {
          const at = round.filter((p) => admits[p.circleId].epoch === p.epoch).map((p) => ({ ...p, from: admits[p.circleId].from }));
          return at.length ? { epoch: Math.max(...at.map((a) => a.epoch)), everyone: false, at } : null;
        },
      },
      otherEpochs: {
        room: () => 2,
        listenAt: async ({ at }) => { round = at; asked.push(...at.map((p) => `${p.circleId} ${p.epoch}`)); return { epochOf: () => 0, ask: () => {}, close: async () => {} }; },
      },
      askHistory: async () => {}, ownAddressRetired: async () => false, rootMove: { installIn: async () => {}, tell: async () => {} },
    });
    const sought = pressSearches();
    const root = { deriveAgentSeed: () => new Uint8Array(32).fill(1) };
    await seekMembersEpoch(Object.keys(rows), root, { everyCircle: true, sought });
    return { asked, sought };
  };
  const seed = new Uint8Array(32).fill(1);
  const mine = (circleId, epoch) => ({ webid: 'me', circleAddress: deriveCircleAddress(deriveCircleRoot(seed, epoch), circleId) });

  it('a member behind is still asked from the epochs below, after another member was found higher up', async () => {
    const rows = { c: [mine('c', 6), { webid: 'bea', handle: 'bea', circleAddress: 'b-1' }], d: [mine('d', 6), { webid: 'cas', handle: 'cas', circleAddress: 'c-1' }] };
    const { asked, sought } = await split(rows, { c: { epoch: 6, from: 'b-1' }, d: { epoch: 3, from: 'c-1' } });
    expect([...sought.silent.values()]).toEqual([]);
    expect(sought.behind.get('p')).toContainEqual(expect.objectContaining({ circleId: 'd', epoch: 3, from: 'c-1' }));
    expect(asked, 'a circle where everybody answered is not asked from below them').not.toContain('c 3');
  });
});
