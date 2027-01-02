/**
 * A ROW SHOWS WHAT THE MEMBER'S CURRENT PERSON KEY VOUCHED FOR (part 3 of the authority proposal, docs/decisions.md
 * 2026-12-14). Every device of the person held the key before a rotation, a lost one too: an address whose every word
 * (`memberProof`) is from an older version leaves the row once the fold knows the newer one, and a word at the current
 * version counts only when it verifies under that key. A rotation says the word for the standing address itself
 * (`payload.vouches`), so a member who folds the version holds the word in the same fold. An address that came by a
 * path carrying no word (the founder's creation statement, the admin's address on a join reply) is judged by that path.
 */
import { describe, it, expect } from 'vitest';
import { deriveCircleAddress, signCircleLinkFromSeed, signMemberProof, personKeyPubKeyB64 } from '@onderling/core';
import { deriveRoster } from '../src/lib/deriveRoster.js';

const seedOf = (n) => new Uint8Array(32).fill(n);
const addrOf = (n) => deriveCircleAddress(seedOf(n), 'g1');
const proofOf = (n) => signCircleLinkFromSeed(seedOf(n), 'g1', 'g1', addrOf(n), 'B');
const keyAt = (version) => ({ version, seed: seedOf(40 + version) });
const wordFor = (n, version, key = keyAt(version)) => signMemberProof({ version, seed: key.seed }, 'g1', addrOf(n), 'B');
const rotation = (version, extra = {}) => ({ kind: 'person-key', circleId: 'g1', author: 'B', subject: 'B', hash: `h${version}`, payload: { version, pubKey: personKeyPubKeyB64(keyAt(version).seed), ...extra } });

/** Bram's trail row: joined at address 1, then address 2 and 3 announced; `words` maps an address number to its word. */
const bram = (words = {}) => ({
  type: 'membership-redemption',
  source: {
    groupId: 'g1', redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1),
    circleAddresses: [{ address: addrOf(2), proof: proofOf(2) }, { address: addrOf(3), proof: proofOf(3) }],
    memberProofs: Object.fromEntries(Object.entries(words).map(([n, w]) => [addrOf(Number(n)), w])),
  },
});
const addressesOf = (row) => [row.circleAddress, ...(row.circleAddresses ?? [])].filter((a, i, all) => a && all.indexOf(a) === i);
const rowOf = (args) => deriveRoster(args).find((m) => m.webid === 'B');

describe('a row shows what the current person key vouched for', () => {
  it('an address only an older version vouched leaves the row; one the current version vouched, and one with no word, stay', () => {
    const b = rowOf({ redemptions: [bram({ 1: wordFor(1, 2), 2: wordFor(2, 1) })], spineStatements: [rotation(2)] });
    expect(b.personKey.version).toBe(2);
    expect(addressesOf(b)).toEqual([addrOf(1), addrOf(3)]);
  });

  it('the primary only an older version vouched hands the slot to the next address the current one keeps', () => {
    const b = rowOf({ redemptions: [bram({ 1: wordFor(1, 1), 2: wordFor(2, 2) })], spineStatements: [rotation(2)] });
    expect(b.circleAddress).toBe(addrOf(2));
    expect(b.circleAddressProof).toBe(proofOf(2));
    expect(addressesOf(b)).toEqual([addrOf(2), addrOf(3)]);
  });

  it('a word at the current version that the key did not sign does not count', () => {
    const forged = wordFor(2, 2, { seed: seedOf(99) });
    const b = rowOf({ redemptions: [bram({ 1: wordFor(1, 2), 2: forged })], spineStatements: [rotation(2)] });
    expect(addressesOf(b)).toEqual([addrOf(1), addrOf(3)]);
  });

  it('the rotation\'s own word for the standing address keeps it, in the same fold', () => {
    const without = rowOf({ redemptions: [bram({ 1: wordFor(1, 1) })], spineStatements: [rotation(2)] });
    expect(addressesOf(without)).not.toContain(addrOf(1));
    const withIt = rowOf({ redemptions: [bram({ 1: wordFor(1, 1) })], spineStatements: [rotation(2, { vouches: [{ address: addrOf(1), memberProof: wordFor(1, 2) }] })] });
    expect(addressesOf(withIt)).toContain(addrOf(1));
    // …and a word in it that the announced key did not sign keeps nothing
    const forged = rowOf({ redemptions: [bram({ 1: wordFor(1, 1) })], spineStatements: [rotation(2, { vouches: [{ address: addrOf(1), memberProof: wordFor(1, 2, { seed: seedOf(99) }) }] })] });
    expect(addressesOf(forged)).not.toContain(addrOf(1));
  });

  it('a word the fold cannot verify never protects: one claimed above the current version, on the row or in a statement that is not the current key', () => {
    // the still-enrolled laptop planted address 2 at version 1, then said "99:x" for it
    const onRow = rowOf({ redemptions: [bram({ 1: wordFor(1, 2), 2: '99:x' })], spineStatements: [rotation(2)] });
    expect(addressesOf(onRow)).toEqual([addrOf(1), addrOf(3)]);
    const notCurrent = { ...rotation(1, { vouches: [{ address: addrOf(2), memberProof: '99:x' }, { address: addrOf(2), memberProof: wordFor(2, 2, { seed: seedOf(99) }) }] }), hash: 'zz-not-current' };
    const byStatement = rowOf({ redemptions: [bram({ 1: wordFor(1, 2), 2: wordFor(2, 1) })], spineStatements: [rotation(2), notCurrent] });
    expect(addressesOf(byStatement)).toEqual([addrOf(1), addrOf(3)]);
    // …even a GOOD word at the current version counts only from the statement that IS the current key
    const goodWordWrongStatement = { ...rotation(1, { vouches: [{ address: addrOf(2), memberProof: wordFor(2, 2) }] }), hash: 'zz-not-current' };
    expect(addressesOf(rowOf({ redemptions: [bram({ 1: wordFor(1, 2), 2: wordFor(2, 1) })], spineStatements: [rotation(2), goodWordWrongStatement] }))).toEqual([addrOf(1), addrOf(3)]);
  });

  it('the row carries the word that stands for its primary address, whichever path brought it, so any member can hand the address on', () => {
    // announced (the word beside the pairs, as every member but the admin holds it)
    expect(rowOf({ redemptions: [bram({ 1: wordFor(1, 2) })], spineStatements: [rotation(2)] }).memberProof).toBe(wordFor(1, 2));
    // the admin's row holds the join's word; after a key change the rotation's word is the one that stands
    const joined = bram(); joined.source.memberProof = wordFor(1, 1);
    const after = rowOf({ redemptions: [joined], spineStatements: [rotation(2, { vouches: [{ address: addrOf(1), memberProof: wordFor(1, 2) }] })] });
    expect(after.circleAddress).toBe(addrOf(1));
    expect(after.memberProof).toBe(wordFor(1, 2));
    // a word the key did not sign is never shown as one
    expect(rowOf({ redemptions: [bram({ 1: wordFor(1, 2, { seed: seedOf(99) }) })], spineStatements: [rotation(2)] }).memberProof).toBeUndefined();
  });

  it('a word the fold cannot verify never displaces a good one', () => {
    const b = rowOf({ redemptions: [bram({ 2: wordFor(2, 2) }), { ...bram({ 2: '99:x' }), source: { ...bram({ 2: '99:x' }).source } }], spineStatements: [rotation(2)] });
    expect(addressesOf(b)).toContain(addrOf(2));
  });

  it('a row with no person key keeps every address it has', () => {
    const b = rowOf({ redemptions: [bram({ 1: wordFor(1, 1), 2: wordFor(2, 1) })] });
    expect(b.personKey).toBeUndefined();
    expect(addressesOf(b)).toEqual([addrOf(1), addrOf(2), addrOf(3)]);
  });
});

/**
 * A word that checked out is remembered for the life of the process (the signature memo, docs/decisions.md 2026-11-12).
 * Only the signature is: whether the address still stands is decided on every read. So each case reads the row once
 * with the word good (now it is remembered), then changes one thing and reads again in the same process.
 */
describe('a remembered word never keeps an address that stopped', () => {
  const held = { 1: wordFor(1, 1), 2: wordFor(2, 1) };
  const readOnceGood = () => {
    const b = rowOf({ redemptions: [bram(held)], spineStatements: [rotation(1)] });
    expect(addressesOf(b), 'both words are good at version 1').toEqual([addrOf(1), addrOf(2), addrOf(3)]);
  };

  it('the older version dropped: after the rotation the same remembered words keep nothing', () => {
    readOnceGood();
    const b = rowOf({ redemptions: [bram(held)], spineStatements: [rotation(1), rotation(2)] });
    expect(addressesOf(b)).toEqual([addrOf(3)]);
  });

  it('a new word: another one in its place at the same version, not signed by the key, is checked and refused', () => {
    readOnceGood();
    const b = rowOf({ redemptions: [bram({ ...held, 2: wordFor(2, 1, { seed: seedOf(99) }) })], spineStatements: [rotation(1)] });
    expect(addressesOf(b)).toEqual([addrOf(1), addrOf(3)]);
  });

  it('a revoke: the retired address leaves, though its word is remembered and still at the current version', () => {
    readOnceGood();
    const b = rowOf({ redemptions: [bram(held)], spineStatements: [rotation(1), { kind: 'address-revoke', author: 'B', subject: addrOf(2) }] });
    expect(addressesOf(b)).toEqual([addrOf(1), addrOf(3)]);
    expect(b.retiredAddresses.map((r) => r.address)).toEqual([addrOf(2)]);
  });

  it('a re-key: the new address stands on its new word, the old one is gone with its remembered word', () => {
    readOnceGood();
    const b = rowOf({
      redemptions: [bram({ ...held, 3: wordFor(3, 2) })],
      spineStatements: [rotation(1), rotation(2), { kind: 'address-revoke', author: 'B', subject: addrOf(1) }],
    });
    expect(addressesOf(b)).toEqual([addrOf(3)]);
  });

  it('names the addresses the current key stands for and those it dropped: one with no word is neither, a retired one only retired', () => {
    const b = rowOf({ redemptions: [bram({ 1: wordFor(1, 2), 2: wordFor(2, 1) })], spineStatements: [rotation(2)] });
    expect(b.vouchedAddresses).toEqual([addrOf(1)]);
    expect(b.droppedAddresses).toEqual([addrOf(2)]);
    expect(addressesOf(b)).toContain(addrOf(3));
    // a word above the current version stands for nothing yet
    const waits = rowOf({ redemptions: [bram({ 1: wordFor(1, 1), 2: wordFor(2, 2) })], spineStatements: [rotation(1)] });
    expect(waits.vouchedAddresses).toEqual([addrOf(1)]);
    expect(rowOf({ redemptions: [bram()] }).vouchedAddresses).toBeUndefined();
  });

  it('the word a member says with their address on the lane stands for it, so its key may be granted', () => {
    const said = (n, memberProof) => ({ kind: 'address', circleId: 'g1', author: 'B', subject: 'B', authorKey: addrOf(1), payload: { address: addrOf(n), proof: proofOf(n), primary: true, ...(memberProof ? { memberProof } : {}) } });
    const only = { type: 'membership-redemption', source: { groupId: 'g1', redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1), memberProof: wordFor(1, 2) } };
    const row = (...statements) => rowOf({ redemptions: [only], spineStatements: [rotation(2), ...statements] });
    expect(row(said(4)).vouchedAddresses, 'without a word it is on the row only').toEqual([addrOf(1)]);
    const b = row(said(4, wordFor(4, 2)));
    expect([b.circleAddress, b.vouchedAddresses, b.memberProof]).toEqual([addrOf(4), [addrOf(4), addrOf(1)], wordFor(4, 2)]);
    // a lost phone says the next address again, with a word nobody can verify, or an old one: that takes nothing away
    for (const bad of ['99:x', wordFor(4, 1), wordFor(4, 2, { seed: seedOf(99) })]) {
      const r = row(said(4), said(4, bad));
      expect([addressesOf(r), r.vouchedAddresses]).toEqual([[addrOf(4), addrOf(1)], [addrOf(1)]]);
      expect(row(said(4, wordFor(4, 2)), said(4, bad)).vouchedAddresses).toEqual([addrOf(4), addrOf(1)]);
    }
  });
});

// A RETIREMENT NAMES THE PERSON-KEY VERSION ITS CEREMONY ENDED AT (`payload.keyVersion`, covered by the root's reveal). From
// its fold no word below that version counts on the row, also while the rotation itself has not folded here: every device
// of the person held the older key, a lost one too, so an address vouched by it (planted before the retirement or after)
// is no live address, no vouched one, and is not the primary. The rotation, when it folds, brings what it vouches for.
describe('a retirement names the person-key version its ceremony ended at', () => {
  /** Bram joined at address 1; `planted`: address 2 announced with a word at the OLD version 1 (what a lost device signs). */
  const joined = ({ planted = false } = {}) => ({
    type: 'membership-redemption',
    source: {
      groupId: 'g1', redeemedBy: 'B', circleAddress: addrOf(1), circleAddressProof: proofOf(1),
      circleAddresses: planted ? [{ address: addrOf(2), proof: proofOf(2) }] : [],
      memberProofs: { [addrOf(1)]: wordFor(1, 1), ...(planted ? { [addrOf(2)]: wordFor(2, 1) } : {}) },
    },
  });
  const retire = (n, more = {}) => ({ kind: 'address-revoke', circleId: 'g1', author: 'B', subject: addrOf(n), hash: `r${n}`, atSeq: 50, payload: { by: 'B', ...more } });

  it('an address vouched only at the old version is neither live, vouched nor primary once the retirement naming version 2 folds', () => {
    const b = rowOf({ redemptions: [joined({ planted: true })], spineStatements: [rotation(1), retire(1, { keyVersion: 2 })] });
    expect(b.personKey.version, 'the scene: the rotation to 2 has not folded').toBe(1);
    expect(addressesOf(b), 'no address stands on a word below version 2').toEqual([]);
    expect(b.vouchedAddresses ?? []).toEqual([]);
    expect(b.circleAddress ?? null).toBe(null);
    expect(b.personKeyFloor, 'the row shows the version below which no word counts').toBe(2);
  });

  it('…and the rotation, when it folds, brings the address it vouches for and nothing of the old version', () => {
    const b = rowOf({ redemptions: [joined({ planted: true })], spineStatements: [rotation(1), retire(1, { keyVersion: 2 }), rotation(2, { vouches: [{ address: addrOf(3), memberProof: wordFor(3, 2) }] })] });
    expect(b.personKey.version).toBe(2);
    expect(addressesOf(b)).not.toContain(addrOf(2));
  });

  /** Bram says address `n` himself on the lane (from address 1), with a word at `version`. */
  const saidOnLane = (n, version, more = {}) => ({ kind: 'address', circleId: 'g1', author: 'B', subject: 'B', authorKey: addrOf(1), hash: `a${n}v${version}`, atSeq: 10, payload: { address: addrOf(n), proof: proofOf(n), memberProof: wordFor(n, version), ...more } });

  it('an address the lost device said ON THE LANE with an old-version word, before the retirement, does not come back when the rotation folds', () => {
    const b = rowOf({ redemptions: [joined()], spineStatements: [rotation(1), saidOnLane(2, 1, { primary: true }), retire(1, { keyVersion: 2 }), rotation(2)] });
    expect(b.personKey.version).toBe(2);
    expect(addressesOf(b), 'its word is below the current version: no address stands on it').not.toContain(addrOf(2));
    expect(b.circleAddress ?? null).not.toBe(addrOf(2));
    // …nor one it said with no word at all, before the rotation folds or after
    for (const tail of [[], [rotation(2)]]) {
      const w = rowOf({ redemptions: [joined()], spineStatements: [rotation(1), { ...saidOnLane(2, 1, { primary: true }), payload: { address: addrOf(2), proof: proofOf(2), primary: true } }, retire(1, { keyVersion: 2 }), ...tail] });
      expect(addressesOf(w), `wordless, ${tail.length ? 'after' : 'before'} the rotation`).not.toContain(addrOf(2));
    }
  });

  it('…an honest kept device that says its address on the lane with the NEW key stays live after the rotation', () => {
    const b = rowOf({ redemptions: [joined()], spineStatements: [rotation(1), retire(1, { keyVersion: 2 }), rotation(2), saidOnLane(3, 2, { primary: true })] });
    expect(addressesOf(b)).toContain(addrOf(3));
    expect(b.circleAddress).toBe(addrOf(3));
  });

  it('a retirement that names no version, or the version the row already shows, changes nothing', () => {
    for (const more of [{}, { keyVersion: 1 }]) {
      const b = rowOf({ redemptions: [joined({ planted: true })], spineStatements: [rotation(1), retire(1, more)] });
      expect(b.circleAddress, JSON.stringify(more)).toBe(addrOf(2));
    }
  });

  it('the highest version any of the member\'s retirements names counts; one named by another member\'s retirement counts not for this row', () => {
    const b = rowOf({ redemptions: [joined({ planted: true })], spineStatements: [rotation(1), retire(1, { keyVersion: 3 }), { ...retire(9, { keyVersion: 1 }), hash: 'r9' }] });
    expect(b.personKeyFloor).toBe(3);
    const other = rowOf({ redemptions: [joined({ planted: true })], spineStatements: [rotation(1), { ...retire(1, { keyVersion: 2 }), author: 'C' }] });
    expect([addressesOf(other), other.personKeyFloor], 'C\'s retirement is in C\'s bucket').toEqual([[addrOf(1), addrOf(2)], undefined]);
  });
});
