/**
 * WHO A RETIRE NAMES AS NOT REACHED: the members its search could ask and who answered nowhere. A member whose app has
 * given the circle no address yet cannot be asked, so naming them would ask for one more press, every time, for nothing.
 */
import { describe, it, expect } from 'vitest';
import { createMembersEpoch, pressSearches } from '../src/core/agent/membersEpoch.js';

const search = async (rows, at) => {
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
  return [...sought.silent.values()];
};
const me = { webid: 'me', circleAddress: 'my-address' };

describe('who a retire names as not reached', () => {
  it('who was asked and did not answer; not who answered, not oneself, not a member with no address', async () => {
    const c = [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-1' }, { webid: 'cas', handle: 'cas', circleAddress: 'c-1' }, { webid: 'new', handle: 'new', circleAddress: null }];
    expect(await search({ c }, [{ circleId: 'c', epoch: 0, from: 'c-1' }])).toEqual(['bea']);
  });

  it('who answered in one circle is not named for another', async () => {
    const rows = { c: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-1' }], d: [me, { webid: 'bea', handle: 'bea', circleAddress: 'b-2' }] };
    expect(await search(rows, [{ circleId: 'd', epoch: 0, from: 'b-2' }])).toEqual([]);
  });

  it('nobody answered: everybody who was asked', async () => {
    expect(await search({ c: [me, { webid: 'bea', displayName: 'Bea B', handle: 'bea', circleAddresses: ['b-1'] }, { webid: 'new', handle: 'new' }] }, [])).toEqual(['Bea B']);
  });
});
