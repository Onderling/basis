/**
 * A threaded answer to a box's circle post comes from the answerer's per-circle address. The box knows that answer's
 * person only through a proven roster row of a circle it is in, and only when that row's person is one its inbox
 * admitted; anyone else (a co-member the inbox did not admit, a retired address) stays unknown.
 */
import { describe, it, expect } from 'vitest';
import { makeAdmittedCoMember } from '../src/v2/admittedCoMember.js';

const ROSTER = {
  rood: [
    { webid: 'ann-webid', circleAddress: 'ann-in-rood', circleAddresses: ['ann-in-rood', 'ann-tablet-in-rood'], retiredAddresses: [{ address: 'ann-old-in-rood', atSeq: 3 }] },
    { webid: 'bob-webid', circleAddress: 'bob-in-rood' },
  ],
  'pair:x': [{ webid: 'cas-webid', circleAddress: 'cas-in-pair' }],
};
const admitted = [
  { id: 'ann-webid', channel: 'web', uid: 'ann-webid' },
  { id: 'telegram:42', channel: 'telegram', uid: '42', pubKey: 'cas-webid' },
];
const make = (rows = admitted) => makeAdmittedCoMember({
  myCircleIds: async () => Object.keys(ROSTER),
  rosterOf: async (id) => ROSTER[id] ?? [],
  admittedRows: async () => rows,
  isPairCircle: (id) => id.startsWith('pair:'),
});

describe('admittedCoMember', () => {
  it('ties a circle address on a roster row to the person the inbox admitted', async () => {
    expect((await make()('ann-in-rood'))?.id).toBe('ann-webid');
    expect((await make()('ann-tablet-in-rood'))?.id).toBe('ann-webid');   // a proven second address of hers
  });
  it('a co-member the inbox did not admit stays unknown', async () => {
    expect(await make()('bob-in-rood')).toBeNull();
  });
  it('a retired address binds no answer that arrives now', async () => {
    expect(await make()('ann-old-in-rood')).toBeNull();
  });
  it('a pair roster is not a circle the box is in', async () => {
    expect(await make()('cas-in-pair')).toBeNull();
  });
  it('the person key itself is not a circle address: only a per-circle address is tied', async () => {
    expect(await make()('ann-webid')).toBeNull();
  });
  it('a revoked person (no longer listed as admitted) is unknown again', async () => {
    expect(await make([])('ann-in-rood')).toBeNull();
  });
  it('fails closed when a source throws', async () => {
    const f = makeAdmittedCoMember({ myCircleIds: async () => { throw new Error('x'); }, rosterOf: async () => [], admittedRows: async () => admitted });
    expect(await f('ann-in-rood')).toBeNull();
  });
});
