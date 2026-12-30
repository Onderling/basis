/**
 * The roster of one circle reads that circle's rows only.
 *
 * `projectCircleRoster` asks its store for the circle's redemptions and rules. On a device the store is the routed
 * one, which reads EVERY open circle's stores (each of its types) unless the filter names a `groupId`, and only then
 * keeps the rows of this circle. A roster is projected for every message that touches membership, so on a phone in
 * eight circles a retire press listed the stores some 180,000 times, nearly all of them for circles it then dropped.
 * The store here answers the way the routed one does: all circles' rows without a `groupId`, one circle's with it.
 */
import { describe, it, expect } from 'vitest';
import { projectCircleRoster } from '../src/skills/index.js';
import { foundCircle } from './support/founding.js';

const MEL = 'webid:mel';
const OTHER = 'circle-other';

const body = (circleId, hash, parentHash, kind, author, subject, payload = {}, authorKey = `key-${hash}`) =>
  ({ hash, kind, author, authorKey, subject, parentHash, deps: [], payload: { ...payload, authorRef: author }, circleId });
const redemption = (circleId, id, who, by) => ({ id, type: 'membership-redemption', source: { groupId: circleId, redeemedBy: who, confirmedBy: by, redeemedAt: 1000 } });
const rules = (circleId, by) => ({ id: `rules-${circleId}`, type: 'group-rules', addedBy: by, addedAt: 1, source: { groupId: circleId, rules: { name: circleId }, version: 1 } });

/** A store over two circles' rows that records each read's filter, and narrows on `groupId` as the routed store does. */
function routedLike(rows) {
  const filters = [];
  return {
    filters,
    async listOpen(filter = {}) {
      filters.push({ ...filter });
      return rows.filter((r) => r.type === filter.type && (!filter.groupId || r.source?.groupId === filter.groupId));
    },
  };
}

async function circleWithMel() {
  const f = await foundCircle();
  const C = f.circleId; const NOOR = f.founder;
  const rows = [
    redemption(C, 'red-mel', MEL, NOOR), rules(C, NOOR),
    // another circle's rows, as the routed store holds them beside these
    redemption(OTHER, 'red-x', 'webid:x', 'webid:y'), rules(OTHER, 'webid:y'),
  ];
  const lane = [
    body(C, 'c0', null, 'create', NOOR, NOOR, { joinPair: f.joinPair }, 'noor-phone'),
    body(C, 'j1', 'c0', 'join', MEL, MEL, { redemptionRef: 'red-mel' }),
  ];
  return { C, NOOR, rows, lane };
}

const project = (store, C, lane) => projectCircleRoster({
  store, groupId: C, memberMapList: [],
  membershipRead: async () => ({ bodies: lane, disputed: new Set(), forkedKeys: new Map() }),
});

describe('the roster of one circle reads that circle only', () => {
  it('both reads (the redemptions, the rules) name the circle, so a routed store opens no other circle', async () => {
    const { C, rows, lane } = await circleWithMel();
    const store = routedLike(rows);
    await project(store, C, lane);
    expect(store.filters.map((f) => f.type).sort()).toEqual(['group-rules', 'membership-redemption']);
    for (const f of store.filters) expect(f.groupId, `the ${f.type} read names no circle`).toBe(C);
  });

  it('the roster is the same as when every circle\'s rows were read and this circle\'s kept', async () => {
    const { C, NOOR, rows, lane } = await circleWithMel();
    const narrowed = await project(routedLike(rows), C, lane);
    // the store as it answered before: every circle's rows, whatever the filter names
    const everyCircle = { async listOpen(filter = {}) { return rows.filter((r) => r.type === filter.type); } };
    const wide = await project(everyCircle, C, lane);
    expect(narrowed).toEqual(wide);
    expect(narrowed.map((m) => m.webid).sort()).toEqual([MEL, NOOR].sort());
  });
});
