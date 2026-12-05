/**
 * The device list reads the person's retired addresses once per run: one roster read per circle, and with nothing
 * retired anywhere it stops there, deriving no address (the list runs every two seconds, for every sibling device).
 */
import { describe, it, expect } from 'vitest';
import { readLaneRetirements } from '../src/core/agent/laneRetirements.js';

const counted = (rows) => {
  const reads = [];
  return { reads, io: { circleIds: async () => Object.keys(rows), ownRowOf: async (c) => { reads.push(c); return rows[c]; } } };
};

describe('the addresses a person retired on their circles', () => {
  it('nothing retired: one roster read per circle, then null, and no address is derived', async () => {
    const { reads, io } = counted({ a: { webid: 'me' }, b: { webid: 'me', retiredAddresses: [] }, c: null });
    expect(await readLaneRetirements(io)).toBeNull();
    expect(reads.sort()).toEqual(['a', 'b', 'c']);
  });

  it('a retired address: the check names its circle, for any number of devices, with no further roster read', async () => {
    const { reads, io } = counted({ a: { webid: 'me' }, b: { webid: 'me', retiredAddresses: [{ address: 'addr-b-dev2' }] } });
    const check = await readLaneRetirements(io);
    const derived = [];
    const addressIn = (dev) => (c) => { derived.push(c); return `addr-${c}-${dev}`; };
    expect(check(addressIn('dev1'))).toBeNull();
    expect(check(addressIn('dev2'))).toBe('b');
    expect(check(addressIn('dev3'))).toBeNull();
    expect(reads.length, 'one read per circle for the whole run').toBe(2);
    expect(derived.every((c) => c === 'b'), 'an address is derived only for a circle that retired one').toBe(true);
  });

  it('a circle list that cannot be read: null', async () => {
    expect(await readLaneRetirements({ circleIds: async () => { throw new Error('no'); }, ownRowOf: async () => null })).toBeNull();
  });
});
