/**
 * A GAP IN THE LANE ASKS THE CIRCLE (L1299, Fable's rulings 2026-11-30): a landed statement whose parents (its author's
 * own, or a dep: another author's statement it stands on, such as a promotion under a removal) are not all here starts
 * the membership pull-all for that circle; only after a short wait, only for what is still missing, once per hash.
 */
import { describe, it, expect, vi } from 'vitest';
import { missingParentsOf, makeGapAsk, makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../../src/v2/membershipRail.js';

const st = (hash, parentHash = null, deps = []) => ({ body: { hash, parentHash, deps, kind: 'member-props' }, sig: 's' });
const railOf = (stored) => ({ storedStatements: () => stored });

describe('the gap in the lane', () => {
  it('missingParentsOf names the parent AND the deps not stored', () => {
    const stored = [st('a'), st('b', 'a')];
    expect(missingParentsOf(stored, { parentHash: 'b', deps: ['a'] })).toEqual([]);
    expect(missingParentsOf(stored, { parentHash: 'x' })).toEqual(['x']);
    expect(missingParentsOf(stored, { parentHash: 'b', deps: ['promotion'] }), 'another author\'s statement it stands on').toEqual(['promotion']);
    expect(missingParentsOf(stored, {})).toEqual([]);
  });

  it('a retirement\'s named end (`upTo`) is asked for as a parent is, when it is not stored', () => {
    const stored = [st('a'), st('b', 'a')];
    expect(missingParentsOf(stored, { kind: 'address-revoke', parentHash: 'b', payload: { upTo: 'end' } })).toEqual(['end']);
    expect(missingParentsOf(stored, { kind: 'address-revoke', parentHash: 'b', payload: { upTo: 'a' } }), 'held').toEqual([]);
    expect(missingParentsOf(stored, { kind: 'address', parentHash: 'b', payload: { upTo: 'end' } }), 'only a retirement names an end').toEqual([]);
  });

  it('asks after the wait, only when still missing, once per hash and circle', async () => {
    const stored = [];
    const requestCircle = vi.fn(async () => ({ requested: 2 }));
    const ask = makeGapAsk({ requestCircle, callSkill: () => null, rail: railOf(stored), waitMs: 20 });
    await ask('c1', ['x']);
    await ask('c1', ['x']);
    expect(requestCircle).toHaveBeenCalledTimes(1);
    await ask('c2', ['x']);
    expect(requestCircle.mock.calls.map(([cid]) => cid)).toEqual(['c1', 'c2']);
  });

  it('a parent that arrives inside the wait asks nobody', async () => {
    const stored = [];
    const requestCircle = vi.fn(async () => ({ requested: 2 }));
    const ask = makeGapAsk({ requestCircle, callSkill: () => null, rail: railOf(stored), waitMs: 40 });
    const pending = ask('c1', ['late']);
    stored.push(st('late'));   // the crossing frame lands meanwhile
    expect(await pending).toBeNull();
    expect(requestCircle).not.toHaveBeenCalled();
  });

  it('the live handler hands a missing dep to onGap, and nothing when all parents are here', async () => {
    const stored = [st('a')];
    const rail = { ingest: vi.fn(async (cid, s) => { stored.push(s); return { ok: true, existed: false }; }), storedStatements: () => stored };
    const onGap = vi.fn();
    const handle = makeMembershipPeerHandler({ rail, onGap });
    await handle('peer', { subtype: MEMBERSHIP_BROADCAST, circleId: 'c1', event: st('b', 'a') });
    expect(onGap).not.toHaveBeenCalled();
    await handle('peer', { subtype: MEMBERSHIP_BROADCAST, circleId: 'c1', event: st('d', 'b', ['promotion']) });
    expect(onGap).toHaveBeenCalledWith('c1', ['promotion'], 'peer');
  });
});
