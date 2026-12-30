/**
 * The audience round's decisions, on a fake producer (the real path is keyAudienceCheck.relay.test.js): a key's holder is
 * only who THIS device's grant notes name; revoke-only, one rotation per round, the status asked again inside the write,
 * the controller and this device's own key kept, unnoted and cannot-place kept and counted, a read that fails revokes
 * nothing, a recipient-sealed circle said once, a non-owner does nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { checkKeyAudience } from '../src/v2/keyAudienceCheck.js';

function fakeProducer(recipients, notes = {}, { ownsRoot = true, stillOutSeen = [] } = {}) {
  const file = { recipients: [...recipients] };
  const revoked = [];
  const n = { ...notes };
  return {
    ownsRoot, persist: vi.fn(async () => {}),
    sealingIdentity: { publicKey: async () => 'own' },
    keyHolders: { of: (k) => n[k] ?? null, forget: async (k) => { delete n[k]; } },
    controlAgent: {
      keyStore: { read: async () => file },
      revokeRecipients: async ({ publicKeys, stillOut }) => {
        const taken = typeof stillOut === 'function' ? await stillOut(publicKeys) : publicKeys;
        stillOutSeen.push(taken.length > 0);
        revoked.push(...taken); file.recipients = file.recipients.filter((k) => !taken.includes(k));
        return { rotated: taken.length > 0, taken };
      },
    },
    revoked, file, notes: n,
  };
}
const quiet = { info: () => {}, warn: () => {} };

describe('the audience round', () => {
  it('revokes every noted holder who is out, in ONE rotation; keeps its own key and members who are in', async () => {
    const p = fakeProducer(['own', 'kb', 'kc', 'kd'], { kb: 'bea', kc: 'cas', kd: 'dan' });
    const asked = [];
    const status = { bea: 'in', cas: 'out', dan: 'out' };
    const memberStatusOf = async (_c, w) => { asked.push(w); return status[w]; };
    const r = await checkKeyAudience({ circleId: 'c', producer: p, storagePosture: 'p2', memberStatusOf, log: quiet });
    expect(p.revoked).toEqual(['kc', 'kd']);
    expect([p.notes.kc, p.notes.kd], 'the revoke removes their notes').toEqual([undefined, undefined]);
    expect(r.counts).toMatchObject({ found: 4, kept: 2, revoked: 1 });
    expect(asked).not.toContain('own');
    const r2 = await checkKeyAudience({ circleId: 'c', producer: p, storagePosture: 'p2', memberStatusOf, log: quiet });
    expect(p.revoked, 'nothing left for a next round').toEqual(['kc', 'kd']);
    expect(r2.revoked).toBe(0);
  });

  it('of two holders who were out at the read, the one re-admitted before the write stays, the other goes', async () => {
    const p = fakeProducer(['own', 'kc', 'kd'], { kc: 'cas', kd: 'dan' });
    let reads = 0;
    const memberStatusOf = async (_c, w) => { reads += 1; return w === 'cas' && reads > 2 ? 'in' : 'out'; };
    await checkKeyAudience({ circleId: 'c', producer: p, storagePosture: 'p2', memberStatusOf, log: quiet });
    expect(p.revoked).toEqual(['kd']);
    expect(p.notes.kc, 'and keeps its note').toBe('cas');
  });

  it('asks again inside the write: a holder re-admitted between the read and the write is not rotated out', async () => {
    const seen = [];
    const p = fakeProducer(['own', 'kc'], { kc: 'cas' }, { stillOutSeen: seen });
    let calls = 0;
    const memberStatusOf = async () => (calls++ === 0 ? 'out' : 'in');   // out at the read, in again at the write
    const r = await checkKeyAudience({ circleId: 'c', producer: p, storagePosture: 'p2', memberStatusOf, log: quiet });
    expect(seen).toEqual([false]);
    expect(p.revoked).toEqual([]);
    expect(r.revoked).toBe(0);
  });

  it('keeps and counts a key no grant here noted, and one it cannot place', async () => {
    const p = fakeProducer(['own', 'kx', 'ky'], { ky: 'yan' });
    const r = await checkKeyAudience({ circleId: 'c', producer: p, storagePosture: 'p2', memberStatusOf: async () => null, log: quiet });
    expect(p.revoked).toEqual([]);
    expect(r.counts).toMatchObject({ unmapped: 1, cannotPlace: 1, revoked: 0 });
  });

  it('a read that fails revokes nothing that round', async () => {
    const p = fakeProducer(['own', 'kb'], { kb: 'bea' });
    const r = await checkKeyAudience({ circleId: 'c', producer: p, storagePosture: 'p2', memberStatusOf: async () => { throw new Error('down'); }, log: quiet });
    expect(p.revoked).toEqual([]);
    expect(r).toMatchObject({ checked: false, reason: 'cannot-read' });
  });

  it('a recipient-sealed circle is skipped out loud, once per circle per start; a device that does not own the root does nothing', async () => {
    const notes = [];
    const p = fakeProducer(['own', 'kb'], { kb: 'bea' });
    const ask = vi.fn();
    await checkKeyAudience({ circleId: 'p3-circle', producer: p, storagePosture: 'p3', memberStatusOf: ask, refusals: { note: (x) => notes.push(x) }, log: quiet });
    await checkKeyAudience({ circleId: 'p3-circle', producer: p, storagePosture: 'p3', memberStatusOf: ask, refusals: { note: (x) => notes.push(x) }, log: quiet });
    expect(notes.map((x) => x.reason)).toEqual(['audience-not-checked']);
    expect(ask).not.toHaveBeenCalled();
    const member = fakeProducer(['own', 'kb'], { kb: 'bea' }, { ownsRoot: false });
    expect((await checkKeyAudience({ circleId: 'c', producer: member, storagePosture: 'p2', memberStatusOf: ask, log: quiet })).reason).toBe('not-the-key-owner');
  });
});

// A member's device no longer writes the key file, so the old address a member moved past (on its own row as retired)
// is banned by the owner's round, and only where the owner's own grant note holds that key for that same member.
describe('the audience round: an old address of a member who is in', () => {
  const keyOf = (a) => `key:${a}`;
  const run = (p, rows, status, extra = {}) => checkKeyAudience({
    circleId: 'c', producer: p, storagePosture: 'p2', log: quiet, keyOfAddress: keyOf,
    memberStatusOf: async (_c, who) => status[who] ?? null, rowsOf: async () => rows, ...extra,
  });

  it('bans the retired address\'s key when this device granted it to that same member', async () => {
    const p = fakeProducer(['own', 'key:b-old', 'key:b-new'], { 'key:b-old': 'bea', 'key:b-new': 'bea' });
    const rows = [{ webid: 'bea', circleAddress: 'b-new', retiredAddresses: [{ address: 'b-old', atSeq: 3 }] }];
    const r = await run(p, rows, { bea: 'in' });
    expect(p.revoked).toEqual(['key:b-old']);
    expect(r.counts).toMatchObject({ revoked: 1, retired: 1 });
    expect(p.notes['key:b-old']).toBeUndefined();
  });

  it('a member\'s row naming ANOTHER member\'s live address as retired leaves that key where it is', async () => {
    // M signs an address revoke naming X's live address: the fold puts it on M's row; the key was granted to X
    const p = fakeProducer(['own', 'key:x-live', 'key:m'], { 'key:x-live': 'xan', 'key:m': 'mia' });
    const rows = [
      { webid: 'mia', circleAddress: 'm', retiredAddresses: [{ address: 'x-live', atSeq: 9 }] },
      { webid: 'xan', circleAddress: 'x-live' },
    ];
    const r = await run(p, rows, { mia: 'in', xan: 'in' });
    expect(p.revoked).toEqual([]);
    expect(r.revoked).toBe(0);
  });

  it('never an address the row still lists as current, never a key nobody noted, never a member who is not in', async () => {
    const p = fakeProducer(['own', 'key:a1', 'key:a2', 'key:c-old'], { 'key:a1': 'ann', 'key:c-old': 'cas' });
    const rows = [
      { webid: 'ann', circleAddress: 'a1', retiredAddresses: [{ address: 'a1' }, { address: 'a2' }] },   // a1 current, a2 unnoted
      { webid: 'cas', circleAddress: 'c-new', retiredAddresses: [{ address: 'c-old' }] },               // cas cannot be placed
    ];
    const r = await run(p, rows, { ann: 'in', cas: null });
    expect(p.revoked).toEqual([]);
    expect(r.revoked).toBe(0);
  });

  it('one rotation per round: an out holder goes first, the old address the round after', async () => {
    const p = fakeProducer(['own', 'key:d', 'key:b-old'], { 'key:d': 'dan', 'key:b-old': 'bea' });
    const rows = [{ webid: 'bea', circleAddress: 'b-new', retiredAddresses: [{ address: 'b-old' }] }];
    await run(p, rows, { dan: 'out', bea: 'in' });
    expect(p.revoked).toEqual(['key:d']);
    await run(p, rows, { dan: 'out', bea: 'in' });
    expect(p.revoked).toEqual(['key:d', 'key:b-old']);
  });

  it('asked again inside the write: an address back on the row as current is not banned', async () => {
    const p = fakeProducer(['own', 'key:b-old'], { 'key:b-old': 'bea' });
    let reads = 0;
    const rowsOf = async () => (reads++ === 0
      ? [{ webid: 'bea', circleAddress: 'b-new', retiredAddresses: [{ address: 'b-old' }] }]
      : [{ webid: 'bea', circleAddress: 'b-old' }]);
    const r = await run(p, null, { bea: 'in' }, { rowsOf });
    expect(p.revoked).toEqual([]);
    expect(r.revoked).toBe(0);
  });
});

// What the member's CURRENT person key vouches for (the roster's `vouchedAddresses`), and what it no longer does.
describe('the audience round: the word of the current person key', () => {
  const keyOf = (a) => `key:${a}`;
  /** The fake with its granting half and a history, recording how each key left. */
  const producerOf = (recipients, notes, { history = [], banned = [] } = {}) => {
    const p = fakeProducer(recipients, notes);
    p.file.history = history; p.how = []; p.granted = [];
    const revoke = p.controlAgent.revokeRecipients;
    p.controlAgent.revokeRecipients = async (a) => {
      p.how.push(`${a.policy}:${a.publicKeys.join()}`);
      if (a.publicKeys.some((k) => p.file.recipients.includes(k))) return revoke(a);
      const taken = await a.stillOut(a.publicKeys);
      for (const h of p.file.history) h.recipients = h.recipients.filter((k) => !taken.includes(k));
      return { rotated: false, resealed: taken.length > 0, taken };
    };
    p.controlAgent.grantRecipient = async ({ publicKey, isMember }) => {
      if ((await isMember()) !== true) return { granted: false };
      p.granted.push(publicKey); p.file.recipients.push(publicKey); return { granted: true };
    };
    p.keyHolders.isBanned = (k) => banned.includes(k);
    p.keyHolders.note = async (k, who) => { if (p.notes[k]) return false; p.notes[k] = who; return true; };
    return p;
  };
  const run = (p, rows, status = { bea: 'in' }, extra = {}) => checkKeyAudience({
    circleId: 'c', producer: p, storagePosture: 'p2', log: quiet, keyOfAddress: keyOf,
    memberStatusOf: async (_c, who) => status[who] ?? null, rowsOf: async () => rows, ...extra,
  });

  it('a dropped address leaves by a forward rotation, its note stays, and only once another address is vouched for', async () => {
    const p = producerOf(['own', 'key:b-old'], { 'key:b-old': 'bea' });
    await run(p, [{ webid: 'bea', droppedAddresses: ['b-old'] }]);
    expect(p.how, 'the member has no other address that stands').toEqual([]);
    const r = await run(p, [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new'], droppedAddresses: ['b-old'] }]);
    expect(p.how).toEqual(['graceful:key:b-old']);
    expect(r.counts).toMatchObject({ revoked: 1, dropped: 1, granted: 1 });
    expect(p.notes['key:b-old']).toBe('bea');
  });

  it('retired after it was dropped: its key is banned from the history it is still in', async () => {
    const p = producerOf(['own', 'key:b-new'], { 'key:b-old': 'bea', 'key:b-new': 'bea' }, { history: [{ version: 1, recipients: ['own', 'key:b-old'] }] });
    const rows = [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new'], retiredAddresses: [{ address: 'b-old' }] }];
    const r = await run(p, rows);
    expect(p.how).toEqual(['ban:key:b-old']);
    expect(r.counts).toMatchObject({ revoked: 0, retired: 1 });
    await run(p, rows);
    expect(p.how, 'once').toHaveLength(1);
  });

  it('another member\'s key named as dropped stays where it is', async () => {
    const p = producerOf(['own', 'key:x', 'key:m'], { 'key:x': 'xan', 'key:m': 'mia' });
    await run(p, [{ webid: 'mia', circleAddress: 'm', vouchedAddresses: ['m'], droppedAddresses: ['x'] }], { mia: 'in', xan: 'in' });
    expect(p.how).toEqual([]);
  });

  it('grants only a vouched address of a member who is in, never a banned key, and asks again inside the write', async () => {
    const rows = [
      { webid: 'bea', circleAddress: 'b', circleAddresses: ['b', 'wordless'], vouchedAddresses: ['b', 'banned'] },
      { webid: 'cas', circleAddress: 'c', vouchedAddresses: ['c'] },
      { webid: 'dan', circleAddress: 'd', vouchedAddresses: ['d'] },
    ];
    const p = producerOf(['own'], {}, { banned: ['key:banned'] });
    const r = await run(p, rows, { bea: 'in', cas: 'out', dan: null });
    expect(p.granted).toEqual(['key:b']);
    expect(r.counts.granted).toBe(1);
    expect(p.notes['key:b']).toBe('bea');
    const q = producerOf(['own'], {});
    let reads = 0;
    await run(q, null, { bea: 'in' }, { rowsOf: async () => (reads++ === 0 ? [rows[0]] : [{ webid: 'bea' }]) });
    expect(q.granted, 'its word no longer stood at the write').toEqual([]);
  });

  it('a device taken out is marked with its member\'s stay; back in the same stay it gets what it missed, in another one it does not', async () => {
    const marks = new Map(); const asked = [];
    const p = producerOf(['own', 'key:b-new', 'key:b-old'], { 'key:b-old': 'bea', 'key:b-new': 'bea' });
    Object.assign(p.keyHolders, { markDropped: async (k, person, admission, version) => { marks.set(k, { person, admission, version }); }, droppedIn: (k) => marks.get(k) ?? null, clearDropped: async (k) => { marks.delete(k); } });
    p.file.version = 4;
    const grant = p.controlAgent.grantRecipient;
    p.controlAgent.grantRecipient = async (a) => { asked.push([a.publicKey, a.missed ? await a.missed() : null]); return grant(a); };
    let stay = { admission: 'join-1' };
    const go = (rows) => run(p, rows, { bea: 'in' }, { stayOf: async () => stay });
    const dropped = [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new'], droppedAddresses: ['b-old'] }];
    const back = [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new', 'b-old'] }];
    await go(dropped);
    expect(marks.get('key:b-old')).toEqual({ person: 'bea', admission: 'join-1', version: 4 });
    p.file.version = 5;
    await go(back);
    expect(asked, 'the version it was taken out of').toEqual([['key:b-old', 4]]);
    expect(marks.size, 'once').toBe(0);
    await go(dropped);
    stay = { admission: 'join-2' };
    await go(back);
    expect(asked[1], 'left and joined again').toEqual(['key:b-old', null]);
    expect(marks.size).toBe(0);
    // the announce door granted it first: the round still brings what it missed
    stay = { admission: 'join-2' };
    await go(dropped);
    p.file.recipients.push('key:b-old');
    await go(back);
    expect(asked[2]).toEqual(['key:b-old', 5]);
  });

  it('two rounds at once: the one that comes second to the write leaves the mark of the one that took the device out', async () => {
    const marks = new Map();
    const p = producerOf(['own', 'key:b-new', 'key:b-old'], { 'key:b-old': 'bea', 'key:b-new': 'bea' });
    Object.assign(p.keyHolders, { markDropped: async (k, person, admission, version) => { marks.set(k, { person, admission, version }); }, droppedIn: (k) => marks.get(k) ?? null, clearDropped: async (k) => { marks.delete(k); } });
    // the key file's own answer: only a key it still lists is taken. Both rounds have read it before either writes.
    let arrived = 0; let open; const both = new Promise((r) => { open = r; });
    p.controlAgent.revokeRecipients = async ({ publicKeys }) => {
      arrived += 1; if (arrived === 2) open();
      await both;
      const taken = publicKeys.filter((k) => p.file.recipients.includes(k));
      p.file.recipients = p.file.recipients.filter((k) => !taken.includes(k));
      return { rotated: taken.length > 0, taken };
    };
    const rows = [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new'], droppedAddresses: ['b-old'] }];
    const go = () => run(p, rows, { bea: 'in' }, { stayOf: async () => ({ admission: 'join-1' }) });
    await Promise.all([go(), go()]);
    expect(p.file.recipients, 'taken out once').toEqual(['own', 'key:b-new']);
    expect(marks.get('key:b-old'), 'out, and nobody knows it missed anything').toEqual({ person: 'bea', admission: 'join-1' });
  });

  for (const taken of [true, false]) it(`granted at the door, then a round on rows from before its word ${taken ? 'takes it out again' : 'takes nothing'}: the mark keeps the version it was first taken out of`, async () => {
    const marks = new Map([['key:b-old', { person: 'bea', admission: 'join-1', version: 4 }]]); const asked = [];
    const p = producerOf(['own', 'key:b-new', 'key:b-old'], { 'key:b-old': 'bea', 'key:b-new': 'bea' });
    Object.assign(p.keyHolders, { markDropped: async (k, person, admission, version) => { marks.set(k, { person, admission, version }); }, droppedIn: (k) => marks.get(k) ?? null, clearDropped: async (k) => { marks.delete(k); } });
    p.file.version = 7;
    if (!taken) p.controlAgent.revokeRecipients = async () => ({ rotated: false, taken: [] });
    p.controlAgent.grantRecipient = async (a) => { asked.push(a.missed ? await a.missed() : null); return { granted: true }; };
    const go = (rows, admission) => run(p, rows, { bea: 'in' }, { stayOf: async () => ({ admission }) });
    const dropped = [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new'], droppedAddresses: ['b-old'] }];
    const back = [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new', 'b-old'] }];
    await go(dropped, 'join-1');
    await go(back, 'join-1');
    expect(asked).toEqual([4]);
    expect(marks.size, 'the grant clears it').toBe(0);
    // another stay is another mark: nothing of the stay before comes with it
    marks.set('key:b-old', { person: 'bea', admission: 'join-1', version: 4 });
    if (!p.file.recipients.includes('key:b-old')) p.file.recipients.push('key:b-old');
    p.file.version = 9;
    await go(dropped, 'join-2');
    expect(marks.get('key:b-old')).toEqual({ person: 'bea', admission: 'join-2', version: 9 });
  });

  it('a device that was not taken out after all: its mark asks for nothing and goes at the next look', async () => {
    const marks = new Map();
    const p = producerOf(['own', 'key:b-new', 'key:b-old'], { 'key:b-old': 'bea', 'key:b-new': 'bea' });
    Object.assign(p.keyHolders, { markDropped: async (k, person, admission, version) => { marks.set(k, { person, admission, version }); }, droppedIn: (k) => marks.get(k) ?? null, clearDropped: async (k) => { marks.delete(k); } });
    p.controlAgent.revokeRecipients = async () => ({ rotated: false, taken: [] });
    await run(p, [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new'], droppedAddresses: ['b-old'] }], { bea: 'in' }, { stayOf: async () => ({ admission: 'join-1' }) });
    expect(marks.size, 'marked, and still in the key').toBe(1);
    await run(p, [{ webid: 'bea', circleAddress: 'b-new', vouchedAddresses: ['b-new', 'b-old'] }], { bea: 'in' }, { stayOf: async () => ({ admission: 'join-1' }) });
    expect(marks.size).toBe(0);
  });

  it('everything a person key dropped goes in ONE rotation, each marked, also in a round that had a retired address to ban', async () => {
    const marks = [];
    const p = producerOf(['own', 'key:b', 'key:lost', 'key:p1', 'key:p2', 'key:p3'], { 'key:b': 'bea', 'key:lost': 'bea', 'key:p1': 'bea', 'key:p2': 'bea', 'key:p3': 'bea' });
    Object.assign(p.keyHolders, { markDropped: async (key) => { marks.push(key); }, clearDropped: async () => {}, droppedIn: () => null });
    const r = await run(p, [{ webid: 'bea', circleAddress: 'b', vouchedAddresses: ['b'], retiredAddresses: [{ address: 'lost' }], droppedAddresses: ['p1', 'p2', 'p3'] }], { bea: 'in' }, { stayOf: async () => ({ admission: null }) });
    expect(p.how).toEqual(['ban:key:lost', 'graceful:key:p1,key:p2,key:p3']);
    expect(p.file.recipients).toEqual(['own', 'key:b']);
    expect(marks).toEqual(['key:p1', 'key:p2', 'key:p3']);
    expect(r.counts).toMatchObject({ found: 6, kept: 2, revoked: 2, retired: 1, dropped: 3 });
  });

  // an owner who restored on a new phone: the pod's key file is there, this device's grant notes are not
  const ME = { webid: 'me', circleAddress: 'mine', vouchedAddresses: ['mine'] };
  const withMe = (x) => (x === 'mine' ? 'own' : `key:${x}`);
  it('an un-noted key is noted for the member whose current person key vouches for its address; nothing else is', async () => {
    const p = producerOf(['own', 'key:b1', 'key:b2', 'key:wordless', 'key:dropped', 'key:retired', 'key:c', 'key:x'], { 'key:x': 'xan' });
    const rows = [
      { webid: 'bea', circleAddress: 'b1', circleAddresses: ['b1', 'b2', 'wordless'], vouchedAddresses: ['b1', 'b2', 'x'], droppedAddresses: ['dropped'], retiredAddresses: [{ address: 'retired' }] },
      { webid: 'cas', circleAddress: 'c', vouchedAddresses: ['c'] },
      ME,
    ];
    const r = await run(p, rows, { bea: 'in', cas: null, xan: 'in' }, { keyOfAddress: withMe });
    expect(p.notes, 'two for Bea; a note that was there stands; Cas cannot be placed').toEqual({ 'key:x': 'xan', 'key:b1': 'bea', 'key:b2': 'bea' });
    expect(r.counts).toMatchObject({ noted: 2, revoked: 0 });
    expect(p.how, 'an address dropped or retired before the restore stays, unmapped').toEqual([]);
  });

  it('nothing on this device\'s own person\'s row is noted, and nothing at all while its key is on no row: a re-key moves it', async () => {
    const keyOfOwn = (a) => (a === 'o-new' ? 'own' : `key:${a}`);
    const bea = { webid: 'bea', circleAddress: 'b1', vouchedAddresses: ['b1'] };
    const p = producerOf(['own', 'key:o-old', 'key:b1'], {});
    // this device already presents its new address, the roster does not list it yet
    await run(p, [{ webid: 'olga', circleAddress: 'o-old', vouchedAddresses: ['o-old'] }, bea], { olga: 'in', bea: 'in' }, { keyOfAddress: keyOfOwn });
    expect(p.notes).toEqual({});
    // both listed, the old one not retired yet
    await run(p, [{ webid: 'olga', circleAddress: 'o-new', circleAddresses: ['o-new', 'o-old'], vouchedAddresses: ['o-new', 'o-old'] }, bea], { olga: 'in', bea: 'in' }, { keyOfAddress: keyOfOwn });
    expect(p.notes).toEqual({ 'key:b1': 'bea' });
  });

  it('…so when she is out, the next round takes both keys', async () => {
    const p = producerOf(['own', 'key:b1', 'key:b2'], {});
    await run(p, [{ webid: 'bea', circleAddress: 'b1', vouchedAddresses: ['b1', 'b2'] }, ME], { bea: 'in' }, { keyOfAddress: withMe });
    await run(p, [ME], { bea: 'out' }, { keyOfAddress: withMe });
    expect(p.how).toEqual(['ban:key:b1,key:b2']);
    expect(p.file.recipients).toEqual(['own']);
  });
});

describe('an address the person just left, seen before anything says so', () => {
  // Ann presents `new`; `old` is with a lost device. The rows vouch for both: no hand-over, no retirement here yet.
  const setup = ({ row = {}, rotations, events } = {}) => {
    const granted = [];
    const file = { version: 2, recipients: ['own', 'k-new'], history: [] };
    const producer = {
      ownsRoot: true, persist: async () => {}, sealingIdentity: { publicKey: async () => 'own' },
      keyHolders: { of: () => null, note: async () => true, isBanned: () => false, ban: async () => {}, droppedIn: () => null },
      keyLane: {
        answered: async () => false,
        events: async () => events ?? [{ version: 1, recipients: ['own', 'k-old', 'k-new'] }, { version: 2, recipients: ['own', 'k-new'] }],
        rotations: async () => rotations ?? [{ by: 'new', version: 2, recipients: ['own', 'k-new'] }],
      },
      controlAgent: {
        keyStore: { read: async () => file },
        grantRecipient: async ({ publicKey, isMember }) => { if ((await isMember()) !== true) return { granted: false }; granted.push(publicKey); return { granted: true }; },
        revokeRecipients: async () => ({ rotated: false, taken: [] }),
      },
    };
    const rows = [{ webid: 'ann', circleAddress: 'new', circleAddresses: ['new', 'old'], vouchedAddresses: ['new', 'old'], ...row }];
    const round = () => checkKeyAudience({ circleId: 'c', producer, storagePosture: 'p2', memberStatusOf: async () => 'in', rowsOf: async () => rows, keyOfAddress: (a) => `k-${a}`, log: quiet });
    return { round, granted, producer };
  };

  it('is not given the key again: the person\'s present address rotated past it', async () => {
    const { round, granted } = setup();
    await round();
    expect(granted).toEqual([]);
  });

  it('a second device added after that rotation is let in: no version before it had that key', async () => {
    const { round, granted } = setup({ events: [{ version: 1, recipients: ['own', 'k-new'] }, { version: 2, recipients: ['own', 'k-new'] }] });
    await round();
    expect(granted).toEqual(['k-old']);
  });

  it('left out by somebody else\'s rotation, or by an address that is not the present one: let in, as before', async () => {
    for (const by of ['bea', 'old', 'older']) {
      const { round, granted } = setup({ rotations: [{ by, version: 2, recipients: ['own', 'k-new'] }] });
      await round();
      expect(granted, by).toEqual(['k-old']);
    }
  });

  it('the skip ends with a hand-over that names either address: a lost device cannot keep a good one out for longer', async () => {
    // the hand-over from somewhere else to the present address is on the row: `old` was not what was left
    const { round, granted } = setup({ row: { movedAddresses: [{ from: 'first', to: 'new' }] } });
    await round();
    expect(granted).toEqual(['k-old']);
    // an earlier move that names neither does not end it
    const before = setup({ row: { movedAddresses: [{ from: 'first', to: 'second' }] } });
    await before.round();
    expect(before.granted).toEqual([]);
  });

  it('a rotation that lands between the look and the write counts', async () => {
    const { round, granted, producer } = setup();
    let asked = 0;
    producer.keyLane.rotations = async () => { asked += 1; return asked > 1 ? [{ by: 'new', version: 2, recipients: ['own', 'k-new'] }] : []; };
    await round();
    expect(asked).toBe(2);
    expect(granted).toEqual([]);
  });
});
