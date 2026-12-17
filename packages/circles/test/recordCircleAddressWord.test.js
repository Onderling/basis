/**
 * The member's word for an address (`memberProof`, by their person key at a version) is kept per address beside the
 * pairs, so the roster can drop an address only an older key vouched for (part 3 of the authority proposal). A word at
 * a higher version replaces a lower one, never the other way: a rotation's re-vouch keeps the address, and an old word
 * told again changes nothing.
 */
import { describe, it, expect } from 'vitest';
import { recordCircleAddress } from '../src/circleAddress.js';

function store(rows) {
  return {
    async listOpen({ type } = {}) { return rows.filter((r) => !type || r.type === type).map((r) => structuredClone(r)); },
    async update(id, patch) { const r = rows.find((x) => x.id === id); Object.assign(r, structuredClone(patch)); return r; },
    async addItems(items) { const added = items.map((i) => ({ id: `n${rows.length}`, ...i })); rows.push(...added); return added; },
  };
}
const proven = (args) => ({ ...args });   // the proof check is not what is under test here
const versionOf = (w) => { const m = /^([1-9][0-9]*):/.exec(typeof w === 'string' ? w : ''); return m ? Number(m[1]) : null; };
const at = (version) => `${version}:sig-at-${version}`;

describe('recordCircleAddress — the member\'s word per address', () => {
  const setup = () => {
    const rows = [{ id: 'r1', type: 'membership-redemption', source: { groupId: 'g', redeemedBy: 'pk-bram', circleAddress: 'addr-1', circleAddressProof: 'p1' } }];
    const deps = { store: store(rows), verifyCircleAddressAnnouncement: proven, simulateSync: () => ({}), memberProofVersion: versionOf };
    // this device's receive door, after it checked the word: the local carrier names the member
    const say = (address, memberProof) => recordCircleAddress(deps, { a: { groupId: 'g', memberWebid: 'pk-bram', circleAddress: address, circleAddressProof: `p-${address}`, ...(memberProof ? { memberProof } : {}) }, from: 'pk-me', localActor: 'pk-me' });
    return { rows, say };
  };

  it('kept with the address; a higher version replaces it, a lower one does not', async () => {
    const { rows, say } = setup();
    await say('addr-2', at(1));
    expect(rows[0].source.memberProofs).toEqual({ 'addr-2': at(1) });
    // the rotation's re-vouch: the same address, a newer word — the row patches though the address did not move
    expect((await say('addr-2', at(2))).unchanged).toBe(false);
    expect(rows[0].source.memberProofs).toEqual({ 'addr-2': at(2) });
    // an old word told again changes nothing
    expect((await say('addr-2', at(1))).unchanged).toBe(true);
    expect(rows[0].source.memberProofs).toEqual({ 'addr-2': at(2) });
  });

  it('a word sent by the member itself (another device, not this one\'s checked receive) is not kept', async () => {
    const { rows } = setup();
    const deps = { store: store(rows), verifyCircleAddressAnnouncement: proven, simulateSync: () => ({}), memberProofVersion: versionOf };
    await recordCircleAddress(deps, { a: { groupId: 'g', circleAddress: 'addr-9', circleAddressProof: 'p9', memberProof: '99:x' }, from: 'pk-bram', localActor: 'pk-me' });
    expect(rows[0].source.memberProofs).toBeUndefined();
  });

  it('a word that names no version, or none at all, is not kept', async () => {
    const { rows, say } = setup();
    await say('addr-2', 'no-version');
    await say('addr-3');
    expect(rows[0].source.memberProofs).toBeUndefined();
  });

  it('a member introduced by this device for the first time keeps the word on the new row', async () => {
    const rows = [];
    const deps = { store: store(rows), verifyCircleAddressAnnouncement: proven, simulateSync: () => ({}), memberProofVersion: versionOf };
    await recordCircleAddress(deps, { a: { groupId: 'g', memberWebid: 'pk-me', circleAddress: 'addr-m', circleAddressProof: 'pm', memberProof: at(1) }, from: 'pk-me', localActor: 'pk-me' });
    expect(rows[0].source.memberProofs).toEqual({ 'addr-m': at(1) });
  });
});
