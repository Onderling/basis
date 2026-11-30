/**
 * A GAP IN AN AUTHOR'S CHAIN ASKS THE CIRCLE (L1299, Fable's ruling 2026-11-30): a landed statement whose own parent is
 * not here starts the membership pull-all for that circle, once per missing hash; a statement whose parent is here, or
 * that has none, asks nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { missingParentOf, makeGapAsk, makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../../src/v2/membershipRail.js';

const st = (hash, parentHash = null) => ({ body: { hash, parentHash, kind: 'member-props' }, sig: 's' });

describe('the gap in an author\'s chain', () => {
  it('missingParentOf names a parent that is not stored, and nothing otherwise', () => {
    const stored = [st('a'), st('b', 'a')];
    expect(missingParentOf(stored, { hash: 'c', parentHash: 'b' })).toBeNull();
    expect(missingParentOf(stored, { hash: 'c', parentHash: 'x' })).toBe('x');
    expect(missingParentOf(stored, { hash: 'c' })).toBeNull();
  });

  it('makeGapAsk asks once per missing hash and circle', async () => {
    const requestCircle = vi.fn(async () => ({ requested: 2 }));
    const ask = makeGapAsk({ requestCircle, callSkill: () => null });
    await ask('c1', 'x'); await ask('c1', 'x'); await ask('c1', 'y'); await ask('c2', 'x');
    expect(requestCircle.mock.calls.map(([cid]) => cid)).toEqual(['c1', 'c1', 'c2']);
  });

  it('the live handler calls onGap for a landed statement whose parent is missing, and only then', async () => {
    const stored = [st('a')];
    const rail = { ingest: vi.fn(async (cid, s) => { stored.push(s); return { ok: true, existed: false }; }), storedStatements: () => stored };
    const onGap = vi.fn();
    const handle = makeMembershipPeerHandler({ rail, onGap });
    await handle('peer', { subtype: MEMBERSHIP_BROADCAST, circleId: 'c1', event: st('b', 'a') });
    expect(onGap).not.toHaveBeenCalled();
    await handle('peer', { subtype: MEMBERSHIP_BROADCAST, circleId: 'c1', event: st('d', 'lost') });
    expect(onGap).toHaveBeenCalledWith('c1', 'lost', 'peer');
  });
});
