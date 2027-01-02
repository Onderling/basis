/**
 * A MEMBER'S OWN ADDRESS, SAID ON THE MEMBERSHIP LANE (`membership.address`, decision 2026-10-25). A re-key says the
 * address it moves to here before it retires the old one, so a member that missed the live announce learns it from
 * the lane's catch-up. The fold admits it only on a verified link proof, only for the author's own row, and a retired
 * address never comes back through it (deny-wins).
 */
import { describe, it, expect } from 'vitest';
import { deriveCircleAddress, signCircleLinkFromSeed, verifyCircleLink } from '@onderling/core';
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
    expect(b.retiredAddresses[0].held, 'an address the row itself held').toBe(true);
  });

  it('the address that signed the move counts as held by the member, also when the row never listed it', () => {
    // the trail row shows only the address moved to (a re-key's trail row moved on); the old one signed the statement
    const movedOn = { type: 'membership-redemption', source: { groupId: 'g1', redeemedBy: 'B', circleAddress: addrOf(2), circleAddressProof: proofOf(2) } };
    const b = deriveRoster({ redemptions: [movedOn], spineStatements: [
      said(2, { authorKey: addrOf(7) }), { kind: 'address-revoke', author: 'B', subject: addrOf(7) }, { kind: 'address-revoke', author: 'B', subject: addrOf(8) },
    ] }).find((m) => m.webid === 'B');
    expect(b.retiredAddresses.map((r) => [r.address, r.held === true])).toEqual([[addrOf(7), true], [addrOf(8), false]]);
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

  it('the row says which address handed over to which, by the key that signed the statement', () => {
    const by = (n, to, over = {}) => said(to, { authorKey: addrOf(n), ...over });
    expect(rowOf({ spineStatements: [by(1, 2), by(2, 3)] }).movedAddresses).toEqual([{ from: addrOf(1), to: addrOf(2) }, { from: addrOf(2), to: addrOf(3) }]);
    // an address that says itself, one added beside the primary, a proof that fails, and a statement with no signer: no move
    const beside = by(1, 2, { payload: { address: addrOf(2), proof: proofOf(2) } });
    const bad = by(1, 2, { payload: { address: addrOf(2), proof: proofOf(3), primary: true } });
    for (const st of [by(2, 2), beside, bad, said(2)]) expect(rowOf({ spineStatements: [st] }).movedAddresses).toBeUndefined();
  });

  it('a statement without the primary flag adds the address beside the primary', () => {
    const b = rowOf({ spineStatements: [said(2, { payload: { address: addrOf(2), proof: proofOf(2) } })] });
    expect(b.circleAddress).toBe(addrOf(1));
    expect(b.circleAddresses).toEqual([addrOf(1), addrOf(2)]);
  });

  it('two re-keys folded in either order give the same row, and its proof is its own address\'s', () => {
    const rekeys = [said(2), { kind: 'address-revoke', author: 'B', subject: addrOf(1) }, said(3), { kind: 'address-revoke', author: 'B', subject: addrOf(2) }];
    const orders = [rekeys, [rekeys[2], rekeys[3], rekeys[0], rekeys[1]], [...rekeys].reverse()];
    for (const spineStatements of orders) {
      const b = rowOf({ spineStatements });
      expect(b.circleAddress).toBe(addrOf(3));
      expect(b.circleAddresses).toEqual([addrOf(3)]);
      expect(verifyCircleLink({ groupId: 'g1', address: b.circleAddress, memberRef: 'B', proof: b.circleAddressProof }), 'the row carries a proof of another address').toBe(true);
    }
  });

  it('a primary statement whose own proof fails moves nothing, though its address was proven another way', () => {
    const b = rowOf({ spineStatements: [said(2, { payload: { address: addrOf(2), proof: proofOf(2) } }),
      said(2, { payload: { address: addrOf(2), proof: 'not-a-proof', primary: true } })] });
    expect(b.circleAddress).toBe(addrOf(1));
    expect(b.circleAddressProof).toBe(proofOf(1));
  });

  it('the takeover after a retired primary carries the surviving address\'s own proof', () => {
    const b = rowOf({ spineStatements: [said(2, { payload: { address: addrOf(2), proof: proofOf(2) } }), { kind: 'address-revoke', author: 'B', subject: addrOf(1) }] });
    expect(b.circleAddress).toBe(addrOf(2));
    expect(b.circleAddressProof).toBe(proofOf(2));
  });

  it('its proof is checked ahead of the fold with the rest', () => {
    const list = linkProofsOf({ redemptions: [joined], spineStatements: [said(2), said(3, { author: 'C' })] });
    expect(list.map((p) => p.address)).toEqual([addrOf(1), addrOf(2)]);
  });
});
