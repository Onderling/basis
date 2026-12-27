/**
 * A removal the point carries out for another device of the person takes the key from every address of the removed
 * member, as the admin's own removal does (decision 2026-12-18, "A removal takes the key from every device of the removed
 * member"): the act carries what the removing device read, the point adds its own roster's, who stays is kept apart.
 */
import { describe, it, expect } from 'vitest';
import { removalAddressesOf } from '@onderling/circles';
import { removeKeyAct, removeOnThePoint } from '../../src/v2/pointKeyRemoval.js';

const ROWS = [
  { webid: 'bea', circleAddress: 'bea-now', circleAddresses: ['bea-2nd'], vouchedAddresses: ['bea-vouched'], droppedAddresses: ['bea-dropped'], retiredAddresses: [{ address: 'bea-retired' }] },
  { webid: 'cor', circleAddress: 'cor-now', retiredAddresses: [{ address: 'cor-retired' }] },
];

describe('the addresses a removal takes the key from', () => {
  it('every address on the member\'s row; of who stays only the current ones, apart', () => {
    const r = removalAddressesOf(ROWS, 'bea');
    expect(r.addresses.sort()).toEqual(['bea-2nd', 'bea-dropped', 'bea-now', 'bea-retired', 'bea-vouched']);
    expect(r.othersAddresses).toEqual(['cor-now']);
  });
  it('addresses another device read before the removal are added; a row already gone leaves those', () => {
    expect(removalAddressesOf([ROWS[1]], 'bea', { carried: ['bea-now', 7, ''] })).toEqual({ addresses: ['bea-now'], othersAddresses: ['cor-now'] });
  });
});

describe('the point\'s removal act', () => {
  it('the act carries the addresses and no key material', () => {
    const act = removeKeyAct({ groupId: 'c1', webId: 'bea', policy: 'ban', addresses: ['bea-now'], othersAddresses: ['cor-now'], publicKeys: ['x'] });
    expect(act).toEqual({ op: 'remove', circleId: 'c1', webId: 'bea', policy: 'ban', force: false, addresses: ['bea-now'] });
  });
  it('the point removes with every address, its own roster\'s and the act\'s', async () => {
    const calls = [];
    await removeOnThePoint({ removeMember: async (a) => { calls.push(a); } }, { op: 'remove', circleId: 'c1', webId: 'bea', policy: 'ban', addresses: ['bea-old-phone'] }, ROWS);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ webId: 'bea', groupId: 'c1', policy: 'ban', othersAddresses: ['cor-now'] });
    expect(calls[0].addresses).toEqual(expect.arrayContaining(['bea-now', 'bea-retired', 'bea-old-phone']));
  });
});
