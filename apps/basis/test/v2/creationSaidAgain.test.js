/**
 * A FOUNDER'S CREATION SAID AGAIN after an alone restore (realAgent `confirmAloneInCircles`), read by a device that
 * still holds the ORIGINAL lane: the person's alone answer was false. Nothing forks: the founder set is that person
 * either way, and a second creation by someone the original lane does not make founder confers nothing.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { projectCircleRoster } from '../../../pinboard/src/skills/index.js';
import { foundCircle } from '../support/founding.js';

// the circle Noor founded: its id is made from her creation, which her pair says (core foundingId.js)
let CIRCLE = null;
let NOOR = null;
let founding = null;
const body = (hash, kind, author, authorKey, subject, payload = {}) =>
  ({ hash, kind, author, authorKey, subject, parentHash: null, deps: [], payload: { ...payload, authorRef: author }, circleId: CIRCLE });

function storeWith(redemptions = []) {
  const rulesItem = { id: 'rules-1', type: 'group-rules', addedBy: NOOR, addedAt: 1, source: { groupId: CIRCLE, rules: { name: CIRCLE }, version: 1 } };
  return { async listOpen({ type } = {}) { return type === 'membership-redemption' ? redemptions : type === 'group-rules' ? [rulesItem] : []; } };
}
const rosterOf = (bodies, redemptions = []) => projectCircleRoster({
  store: storeWith(redemptions), groupId: CIRCLE, memberMapList: [], membershipRead: async () => ({ bodies, disputed: new Set(), forkedKeys: new Map() }),
});
const rowOf = (roster, webid) => (roster ?? []).filter((m) => m.webid === webid);

describe('the original lane reads the creation said again', () => {
  let original; let again;
  beforeAll(async () => {
    founding = await foundCircle();
    CIRCLE = founding.circleId; NOOR = founding.founder;
    original = body('c0', 'create', NOOR, 'key-old', NOOR, { joinPair: founding.joinPair });
    again = body('c1', 'create', NOOR, 'key-new', NOOR);   // said again, as an alone restore without the kept facts does
  });

  it('alone: one row for the founder, admin by foundership, with or without the second creation', async () => {
    const before = await rosterOf([original]);
    const after = await rosterOf([original, again]);
    expect(rowOf(after, NOOR)).toHaveLength(1);
    expect(rowOf(after, NOOR)[0]).toMatchObject({ role: 'admin', adminVia: 'founder' });
    expect(after.map((m) => m.webid)).toEqual(before.map((m) => m.webid));
  });

  it('the answer was false and the circle has a member: the founder stays the founder, the member stays a member', async () => {
    const red = [{ id: 'red-1', source: { groupId: CIRCLE, redeemedBy: 'webid:mel', confirmedBy: NOOR, redeemedAt: 1000 } }];
    const melJoin = body('j-mel', 'join', 'webid:mel', 'key-mel', 'webid:mel', { redemptionRef: 'red-1' });
    const roster = await rosterOf([original, melJoin, again], red);
    expect(rowOf(roster, NOOR)[0]).toMatchObject({ role: 'admin', adminVia: 'founder' });
    expect(rowOf(roster, 'webid:mel')[0]?.role).toBe('member');
  });

  it('a creation said by someone the original lane admitted confers nothing there', async () => {
    const red = [{ id: 'red-1', source: { groupId: CIRCLE, redeemedBy: 'webid:mel', confirmedBy: NOOR, redeemedAt: 1000 } }];
    const melJoin = body('j-mel', 'join', 'webid:mel', 'key-mel', 'webid:mel', { redemptionRef: 'red-1' });
    const melCreate = body('c-mel', 'create', 'webid:mel', 'key-mel-new', 'webid:mel');
    const roster = await rosterOf([original, melJoin, melCreate], red);
    expect(rowOf(roster, 'webid:mel')[0]?.role).toBe('member');
    expect(rowOf(roster, NOOR)[0]).toMatchObject({ role: 'admin', adminVia: 'founder' });
  });
});
