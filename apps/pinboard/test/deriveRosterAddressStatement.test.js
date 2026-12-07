/**
 * A MEMBER'S OWN ADDRESS, SAID ON THE MEMBERSHIP LANE (`membership.address`, decision 2026-10-25). A re-key says the
 * address it moves to here before it retires the old one, so a member that missed the live announce learns it from
 * the lane's catch-up. The fold admits it only on a verified link proof, only for the author's own row, and a retired
 * address never comes back through it (deny-wins).
 */
import { describe, it, expect } from 'vitest';
import { deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { deriveRoster, linkProofsOf } from '../src/lib/deriveRoster.js';

const seedOf  = (n) => new Uint8Array(32).fill(n);
const addrOf  = (n) => deriveCircleAddress(seedOf(n), 'g1');
const proofOf = (n, m = 'B') => signCircleLinkFromSeed(seedOf(n), 'g1', 'g1', addrOf(n), m);
const joined = { type: 'membership-redemption', source: { groupId: 'g1', redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1) } };
const said = (n, over = {}) => ({ kind: 'address', circleId: 'g1', author: 'B', subject: 'B', payload: { address: addrOf(n), proof: proofOf(n), primary: true }, ...over });
const rowOf = (args) => deriveRoster({ redemptions: [joined], ...args }).find((m) => m.webid === 'B');

describe('a member\'s own address statement', () => {
  it('a proven primary address moves the primary, its proof with it; the old one stays until retired', () => {
    const b = rowOf({ spineStatements: [said(2)] });
    expect(b.circleAddress).toBe(addrOf(2));
    expect(b.circleAddressProof).toBe(proofOf(2));
    expect(b.circleAddresses).toEqual([addrOf(2), addrOf(1)]);
  });

  it('with the old address retired, the member is at the new one only (the re-key\'s pair)', () => {
    const b = rowOf({ spineStatements: [said(2), { kind: 'address-revoke', author: 'B', subject: addrOf(1) }] });
    expect(b.circleAddress).toBe(addrOf(2));
    expect(b.circleAddresses).toEqual([addrOf(2)]);
    expect(b.retiredAddresses.map((r) => r.address)).toEqual([addrOf(1)]);
  });

  it('two moves: the last primary statement wins, both earlier addresses retired', () => {
    const b = rowOf({ spineStatements: [said(2), said(3),
      { kind: 'address-revoke', author: 'B', subject: addrOf(1) }, { kind: 'address-revoke', author: 'B', subject: addrOf(2) }] });
    expect(b.circleAddress).toBe(addrOf(3));
    expect(b.circleAddresses).toEqual([addrOf(3)]);
  });

  it('a retired address never comes back through a statement (deny-wins)', () => {
    const b = rowOf({ spineStatements: [{ kind: 'address-revoke', author: 'B', subject: addrOf(2) }, said(2)] });
    expect(b.circleAddresses).toEqual([addrOf(1)]);
    expect(b.circleAddress).toBe(addrOf(1));
  });

  it('refused: a proof that does not verify, another member\'s row, a row not on the roster', () => {
    const bad = rowOf({ spineStatements: [said(2, { payload: { address: addrOf(2), proof: proofOf(3), primary: true } })] });
    expect(bad.circleAddresses).toEqual([addrOf(1)]);
    // said by C about B: not self-subject, nothing moves
    const other = rowOf({ spineStatements: [said(2, { author: 'C' })] });
    expect(other.circleAddresses).toEqual([addrOf(1)]);
    // said by someone with no row: no row appears
    const roster = deriveRoster({ redemptions: [joined], spineStatements: [said(4, { author: 'D', subject: 'D', payload: { address: addrOf(4), proof: proofOf(4, 'D'), primary: true } })] });
    expect(roster.map((m) => m.webid)).toEqual(['B']);
  });

  it('a statement without the primary flag adds the address beside the primary', () => {
    const b = rowOf({ spineStatements: [said(2, { payload: { address: addrOf(2), proof: proofOf(2) } })] });
    expect(b.circleAddress).toBe(addrOf(1));
    expect(b.circleAddresses).toEqual([addrOf(1), addrOf(2)]);
  });

  it('its proof is checked ahead of the fold with the rest', () => {
    const list = linkProofsOf({ redemptions: [joined], spineStatements: [said(2), said(3, { author: 'C' })] });
    expect(list.map((p) => p.address)).toEqual([addrOf(1), addrOf(2)]);
  });
});
