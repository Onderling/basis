/**
 * A STATEMENT THIS DEVICE FANNED REACHES A MEMBER WHOSE ADDRESS LANDED LATER.
 *
 * A device fans a membership statement to the roster it holds at that moment. When that roster is short — a new point
 * that opened on a catch-up batch whose address rows were still being re-tried — the missing member never hears it from
 * the fan, and nothing tells them again. So this device remembers, for a while, which addresses each of its own
 * statements reached, and when the roster grows an address that was not among them, it tells those statements again
 * (the same signed statement, the same message id: every receiver dedupes).
 */
import { describe, it, expect } from 'vitest';
import { MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { makeLateRecipientRetell } from '../src/v2/membershipLateRecipient.js';

const st = (hash) => ({ body: { hash, kind: 'role' } });

describe('a statement told again to a member whose address landed after the fan', () => {
  it('the roster grows an address the fan missed: the statement is told again', async () => {
    const told = [];
    let now = 1_000;
    const r = makeLateRecipientRetell({ retell: async (circleId, statement) => { told.push(`${circleId}:${statement.body.hash}`); }, now: () => now, windowMs: 60_000 });
    r.fanned('c1', st('s2'), ['cor-addr']);
    await r.rosterAddresses('c1', ['cor-addr']);
    expect(told, 'nothing new on the roster: nothing told again').toEqual([]);
    await r.rosterAddresses('c1', ['cor-addr', 'bea-addr']);
    expect(told).toEqual(['c1:s2']);
    await r.rosterAddresses('c1', ['cor-addr', 'bea-addr']);
    expect(told, 'told once per address that was missing').toEqual(['c1:s2']);
  });
  it('past the window it is not told again (catch-up covers an old statement); another circle is untouched', async () => {
    const told = [];
    let now = 1_000;
    const r = makeLateRecipientRetell({ retell: async (circleId, statement) => { told.push(`${circleId}:${statement.body.hash}`); }, now: () => now, windowMs: 60_000 });
    r.fanned('c1', st('old'), ['cor-addr']);
    now += 61_000;
    await r.rosterAddresses('c1', ['cor-addr', 'bea-addr']);
    await r.rosterAddresses('c2', ['x', 'y']);
    expect(told).toEqual([]);
  });
});

describe('a member the fan had no address for is unreachable once the window passes', () => {
  it('no address at the send → not yet unreachable inside the window; past it, still none → unreachable; the address lands → reachable again', async () => {
    let now = 1_000;
    const r = makeLateRecipientRetell({ retell: async () => {}, now: () => now, windowMs: 60_000 });
    r.noAddress('c1', ['dirk']);
    const rows = (dirkAddrs) => [{ webid: 'bea', addresses: ['bea-addr'] }, { webid: 'dirk', addresses: dirkAddrs }];
    expect(r.unreachable('c1', rows([]))).toEqual([]);
    now += 61_000;
    expect(r.unreachable('c1', rows([]))).toEqual(['dirk']);
    expect(r.unreachable('c2', rows([])), 'another circle').toEqual([]);
    expect(r.unreachable('c1', rows(['dirk-addr'])), 'his address landed').toEqual([]);
    expect(r.unreachable('c1', rows([])), 'once reachable, forgotten').toEqual([]);
  });
  it('a member no longer on the roster is not reported', () => {
    let now = 1_000;
    const r = makeLateRecipientRetell({ retell: async () => {}, now: () => now, windowMs: 60_000 });
    r.noAddress('c1', ['dirk']);
    now += 61_000;
    expect(r.unreachable('c1', [{ webid: 'bea', addresses: ['bea-addr'] }])).toEqual([]);
  });
});

describe('a statement is kept while a member it missed still waits', () => {
  it('past the window, a member still without an address: the statement is told when their address lands', async () => {
    const told = [];
    let now = 1_000;
    const r = makeLateRecipientRetell({ retell: async (c, st) => { told.push(st.body.hash); }, now: () => now, windowMs: 60_000 });
    r.fanned('c1', { body: { hash: 's1', kind: 'role' } }, ['bea-addr']);
    r.noAddress('c1', ['dirk']);
    now += 10 * 60_000;
    expect(r.holds('c1'), 'kept while Dirk waits').toBe(true);
    await r.rosterAddresses('c1', ['bea-addr', 'dirk-addr']);
    expect(told).toEqual(['s1']);
  });
});

describe('the memory is bounded per circle, membership and content each on their own', () => {
  const memory = () => {
    const told = [];
    const own = async (_cid, s) => { told.push(s.body.hash); };
    return { told, own, late: makeLateRecipientRetell({ retell: own, now: () => 0 }) };
  };
  it('hundreds of membership statements: the newest 200 are kept', async () => {
    const { late, told } = memory();
    for (let i = 0; i < 350; i += 1) late.fanned('c', st(`h${i}`), ['a1']);
    expect(await late.rosterAddresses('c', ['a1', 'a2'])).toBe(200);
    expect([told[0], told.at(-1)]).toEqual(['h150', 'h349']);
  });
  it('hundreds of chat lines: the newest 50 are kept, so a late address never sets off more single fans than that', async () => {
    const { late, told, own } = memory();
    for (let i = 0; i < 350; i += 1) late.fanned('c', { body: { hash: `h${i}` } }, ['a1'], own);
    expect(await late.rosterAddresses('c', ['a1', 'a2'])).toBe(50);
    expect([told[0], told.at(-1)]).toEqual(['h300', 'h349']);
  });
  it('a revoke refused to a given-up address is still told after 400 refused lines, in the order things were said', async () => {
    const { late, told, own } = memory();
    const refused = [{ addr: 'bea-c', webid: 'bea' }];
    late.notReached('c', st('revoke'), refused);
    for (let i = 0; i < 400; i += 1) { late.fanned('c', { body: { hash: `h${i}` } }, ['bea-c'], own); late.notReached('c', { body: { hash: `h${i}` } }, refused, own); }
    expect(await late.reinstated('bea-c')).toBe(51);
    expect(told.slice(0, 2)).toEqual(['revoke', 'h350']);
  });
  it('and membership statements push no chat line out', async () => {
    const { late, told, own } = memory();
    late.fanned('c', { body: { hash: 'line' } }, ['a1'], own);
    for (let i = 0; i < 300; i += 1) late.fanned('c', st(`h${i}`), ['a1']);
    await late.rosterAddresses('c', ['a1', 'a2']);
    expect(told[0]).toBe('line');
  });
});

describe('a re-tell goes to the late members alone, never to the whole circle again', () => {
  it('each remembered statement is told to the members whose address is new to it, and only them', async () => {
    // the founder's per-join cost: a join told every remembered statement to EVERY member, so the fan grew with the square
    // of the circle and ran the founder's socket over the relay's rate (12 members: 503 frames refused; narrowed: 0)
    const told = [];
    const r = makeLateRecipientRetell({ retell: async (circleId, statement, opts) => { told.push({ hash: statement.body.hash, only: opts?.only ?? null }); }, windowMs: 60_000 });
    r.fanned('c1', st('s1'), ['a-addr', 'b-addr']);
    r.fanned('c1', st('s2'), ['a-addr']);
    const webidOf = { 'a-addr': 'a', 'b-addr': 'b', 'n-addr': 'n' };
    await r.rosterAddresses('c1', ['a-addr', 'b-addr', 'n-addr'], { webidsOf: (fresh) => fresh.map((x) => webidOf[x]) });
    expect(told).toEqual([{ hash: 's1', only: ['n'] }, { hash: 's2', only: ['b', 'n'] }]);
  });
});

describe('a copy refused while its address was given up on is told again when the address shows life', () => {
  it('past the window too: told to that member alone, once, in every circle that waited on the address', async () => {
    const told = [];
    let now = 1_000;
    const r = makeLateRecipientRetell({ retell: async (circleId, statement, o = {}) => { told.push(`${circleId}:${statement.body.hash}:${(o.only ?? ['all']).join('+')}`); }, now: () => now, windowMs: 60_000 });
    r.fanned('c1', st('addr'), ['bea-c1', 'cor-c1']);
    r.notReached('c1', st('addr'), [{ addr: 'bea-c1', webid: 'bea' }]);   // the fan's copy to Bea came back peer-unreachable
    r.fanned('c2', st('rev'), ['bea-c2']);
    r.notReached('c2', st('rev'), [{ addr: 'bea-c2', webid: 'bea' }]);
    now += 120_000;   // well past the window: a refused copy is kept while its member waits
    await r.reinstated('cor-c1');
    expect(told, 'Cor got it the first time').toEqual([]);
    await r.reinstated('bea-c1');
    expect(told).toEqual(['c1:addr:bea']);
    await r.reinstated('bea-c2');
    await r.reinstated('bea-c1');
    expect(told, 'once per refusal, in each circle').toEqual(['c1:addr:bea', 'c2:rev:bea']);
  });
});

describe('a refused copy is told again only when its address shows life', () => {
  it('a roster read that still names the refused address does not tell it again', async () => {
    const told = [];
    const r = makeLateRecipientRetell({ retell: async (circleId, statement) => { told.push(`${circleId}:${statement.body.hash}`); }, now: () => 1_000, windowMs: 60_000 });
    r.fanned('c1', st('s'), ['bea-c1']);
    r.notReached('c1', st('s'), [{ addr: 'bea-c1', webid: 'bea' }]);
    await r.rosterAddresses('c1', ['bea-c1']);
    await r.rosterAddresses('c1', ['bea-c1']);
    expect(told, 'the roster told a refused copy again: refused again at every read, without end').toEqual([]);
    await r.reinstated('bea-c1');
    expect(told).toEqual(['c1:s']);
  });
});

describe('a copy that was already held when the sender gave up on its address', () => {
  const memory = (told, rowsOf) => makeLateRecipientRetell({ rowsOf, retell: async (circleId, statement, o = {}) => { told.push(`${circleId}:${statement.body.hash}:${(o.only ?? ['all']).join('+')}`); } });
  const held = (hash, subtype = MEMBERSHIP_BROADCAST) => ({ addr: 'bea-c1', payload: { subtype, circleId: 'c1', event: st(hash), msgId: `mem:${hash}` } });

  it('is told again when the address shows life, to that member alone, once', async () => {
    const told = [];
    const r = memory(told, async () => [{ webid: 'cor', circleAddress: 'cor-c1' }, { webid: 'bea', circleAddresses: ['bea-c1'] }]);
    r.fanned('c1', st('rev'), ['bea-c1', 'cor-c1']);
    await r.heldRefused(held('rev'));
    await r.reinstated('bea-c1');
    await r.reinstated('bea-c1');
    expect(told).toEqual(['c1:rev:bea']);
  });

  it('…also when its fan was forgotten, and when the address is back before the roster was read; another kind of message is not', async () => {
    const told = [];
    let read; const r = memory(told, () => new Promise((resolve) => { read = resolve; }));
    const reading = r.heldRefused(held('rev'));
    await r.reinstated('bea-c1');
    read([{ webid: 'bea', circleAddress: 'bea-c1' }]);
    await reading;
    await r.heldRefused(held('line', 'circle-chat-statement'));
    await r.reinstated('bea-c1');
    expect(told).toEqual(['c1:rev:all']);
  });
});

describe('a content copy dropped from the hold', () => {
  const payload = (subtype) => ({ addr: 'bea-addr', payload: { subtype, circleId: 'c1', msgId: 'm1', event: st('s1') } });
  const memory = (told) => makeLateRecipientRetell({
    retell: async () => { told.push('membership'); },
    retellOf: (p) => (p.subtype === 'circle-items-broadcast' ? async (c, statement, { only }) => { told.push(`items:${statement.body.hash}:${only}`); } : null),
    rowsOf: async () => [{ webid: 'bea', circleAddress: 'bea-addr' }],
  });
  it('is told again by its own lane, once, to that member alone', async () => {
    const told = []; const r = memory(told);
    await r.heldRefused(payload('circle-items-broadcast'));
    await r.reinstated('bea-addr'); await r.reinstated('bea-addr');
    expect(told).toEqual(['items:s1:bea']);
  });
  it('of a kind nobody tells again is not remembered', async () => {
    const told = []; const r = memory(told);
    await r.heldRefused(payload('circle-report-broadcast'));
    await r.reinstated('bea-addr');
    expect(told).toEqual([]);
    expect(r.holds('c1')).toBe(false);
  });
});
