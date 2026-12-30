/**
 * TWO RETIREMENTS OF ONE ADDRESS, EACH WITH ITS OWN CUT, AT TWO MEMBERS WHO HEARD THEM IN OPPOSITE ORDER: both hold the same
 * roster. Two devices of one person can each run a phrase ceremony before they heard of the other's, so one device's care
 * never to say two cuts is not enough: the choice is the fold's, and free of order. Of two cuts in one author chain the
 * earlier wins; a cut beats none.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { projectCircleRoster } from '../../../pinboard/src/skills/index.js';
import { earliestCut } from '../../src/v2/authorChainCut.js';
import { foundCircle } from '../support/founding.js';

const K = 'key-old';
let CIRCLE = null; let FOUNDER = null; let create = null;
beforeAll(async () => {
  const f = await foundCircle();
  CIRCLE = f.circleId; FOUNDER = f.founder;
  create = said('c0', 'create', FOUNDER, 'key-create', { payload: { joinPair: f.joinPair } });
});
const said = (hash, kind, subject, authorKey, { parentHash = null, payload = {} } = {}) =>
  ({ hash, kind, author: FOUNDER, authorKey, subject, parentHash, deps: [], payload: { ...payload, authorRef: FOUNDER }, circleId: CIRCLE });
const chain = () => ['a', 'b', 'c'].map((h, i, all) => said(h, 'member-props', FOUNDER, K, { parentHash: all[i - 1] ?? null, payload: { displayName: h } }));
const revoke = (hash, upTo) => said(hash, 'address-revoke', K, 'key-new', { payload: upTo ? { upTo } : {} });
const store = () => ({ async listOpen({ type } = {}) { return type === 'group-rules' ? [{ id: 'r', type, addedBy: FOUNDER, addedAt: 1, source: { groupId: CIRCLE, rules: { name: CIRCLE }, version: 1 } }] : []; } });
const chainOf = (bodies) => { const m = new Map(bodies.map((b) => [b.hash, { ...b, author: b.authorKey }])); return (h) => m.get(h) ?? null; };

/** Where the address stopped, as a member reads it who heard `revokes` in this order and holds `stored`. */
async function cutAt(revokes, stored = chain(), { spineless = false } = {}) {
  const membershipRead = async () => ({ bodies: [create, ...stored, ...revokes], disputed: new Set(), forkedKeys: new Map() });
  membershipRead.ceremony = async () => ({ bodies: revokes });
  // the verifiers' read admits a founder by the address their creation was written from
  membershipRead.landed = () => [{ ...create, payload: { ...create.payload, circleAddress: create.authorKey } }, ...stored];
  membershipRead.earliestCut = (_c, address, cuts) => earliestCut(chainOf(stored), address, cuts);
  const rows = await projectCircleRoster({ store: store(), groupId: CIRCLE, memberMapList: [{ webid: FOUNDER, role: 'admin' }], membershipRead, ...(spineless ? { skipSpine: true, withRetirements: true } : {}) });
  return rows.find((m) => m.webid === FOUNDER)?.retiredAddresses?.find((r) => r.address === K)?.upTo;
}

describe('two cuts for one address', () => {
  it.each([[false], [true]])('the earlier in the chain wins, whichever landed first (the verifiers\' read: %s)', async (spineless) => {
    const [early, late] = [revoke('r1', 'a'), revoke('r2', 'c')];
    expect(await cutAt([early, late], chain(), { spineless })).toBe('a');
    expect(await cutAt([late, early], chain(), { spineless })).toBe('a');
  });
  it('a cut beats none', async () => {
    expect(await cutAt([revoke('r0', null), revoke('r1', 'b')])).toBe('b');
    expect(await cutAt([revoke('r1', 'b'), revoke('r0', null)])).toBe('b');
  });
  it('a member who refused what came after the early cut, and so never stored the late one, agrees', async () => {
    const [early, late] = [revoke('r1', 'a'), revoke('r2', 'c')];
    for (const order of [[early, late], [late, early]]) expect(await cutAt(order, chain().slice(0, 1))).toBe('a');
  });
  it('on two branches of a forked chain neither is before the other: still one answer', async () => {
    const forked = [...chain(), said('x', 'member-props', FOUNDER, K, { parentHash: 'a' })];
    const [one, two] = [revoke('r1', 'c'), revoke('r2', 'x')];
    expect(await cutAt([one, two], forked)).toBe(await cutAt([two, one], forked));
  });
  it('the choice among three is free of their order too', () => {
    const at = chainOf(chain());
    for (const cuts of [['a', 'b', 'c'], ['c', 'b', 'a'], ['b', 'c', 'a']]) expect(earliestCut(at, K, cuts)).toBe('a');
    expect(earliestCut(at, K, [])).toBeNull();
  });
});
