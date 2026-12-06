/**
 * A REMOVAL SIGNED BY A FORKED KEY AFTER ITS FORK DOES NOT TAKE; one signed before it does. A fork the fold sees (both
 * siblings among the verified bodies) removes the author there, as before. The rail names a forked key from the
 * signatures alone, also where one sibling no longer binds to the person (a restore's old address, retired since) and so
 * never reaches the fold: the fold sees no fork, and the person stays. The roster read (pinboard's projectCircleRoster)
 * gets those forked keys with the bodies and the agent's judge on the read (`membershipRead.forkedActJudge`), and drops an
 * act on someone else that key signed at or after its fork.
 */
import { describe, it, expect } from 'vitest';
import { projectCircleRoster } from '../../../pinboard/src/skills/index.js';
import { forkedActJudge } from '../../src/v2/forkedKeyActs.js';

const CIRCLE = 'c-fork-roster';
const FOUNDER = 'webid:admin';
const K = 'key-admin-old';
const rows = [{ id: 'red-1', source: { groupId: CIRCLE, redeemedBy: 'webid:mel', confirmedBy: FOUNDER, redeemedAt: 1000 } }];
function fakeStore() {
  const rulesItem = { id: 'rules-1', type: 'group-rules', addedBy: FOUNDER, addedAt: 1, source: { groupId: CIRCLE, rules: { name: CIRCLE }, version: 1 } };
  return { async listOpen({ type } = {}) { return type === 'membership-redemption' ? rows : type === 'group-rules' ? [rulesItem] : []; } };
}
const body = (hash, kind, author, authorKey, subject, { parentHash = null, deps = [], payload = {} } = {}) =>
  ({ hash, kind, author, authorKey, subject, parentHash, deps, payload: { ...payload, authorRef: author }, circleId: CIRCLE });
const melJoin = body('j-mel', 'join', 'webid:mel', 'key-mel', 'webid:mel', { payload: { redemptionRef: 'red-1' } });

const rosterWith = (bodies, forkedKeys, { judge = true } = {}) => {
  const membershipRead = async () => ({ bodies, disputed: new Set(), forkedKeys });
  if (judge) membershipRead.forkedActJudge = forkedActJudge;
  return projectCircleRoster({ store: fakeStore(), groupId: CIRCLE, memberMapList: [{ webid: FOUNDER, role: 'admin' }], membershipRead });
};
const webids = (r) => (r ?? []).map((m) => m.webid).sort();

describe('a forked key\'s removal of someone else', () => {
  // the admin's own chain on the old key: p0, then two siblings off p0 (the fork: f2 no longer binds, so the read hands
  // the fold f1 alone), then the removal after f1
  const p0 = body('p0', 'member-props', FOUNDER, K, FOUNDER, { payload: { displayName: 'A' } });
  const f1 = body('f1', 'member-props', FOUNDER, K, FOUNDER, { parentHash: 'p0', payload: { displayName: 'B' } });
  const forked = new Map([[K, new Set(['p0'])]]);

  it('signed after the fork: mel stays, the admin stays admin', async () => {
    const evict = body('e-after', 'evict', FOUNDER, K, 'webid:mel', { parentHash: 'f1', deps: ['j-mel'] });
    const roster = await rosterWith([melJoin, p0, f1, evict], forked);
    expect(webids(roster)).toEqual([FOUNDER, 'webid:mel']);
    expect(roster.find((m) => m.webid === FOUNDER)?.role).toBe('admin');
  });

  it('without the judge on the read the same removal takes (what the judge changes)', async () => {
    const evict = body('e-after', 'evict', FOUNDER, K, 'webid:mel', { parentHash: 'f1', deps: ['j-mel'] });
    expect(webids(await rosterWith([melJoin, p0, f1, evict], forked, { judge: false }))).toEqual([FOUNDER]);
  });

  it('signed before the fork (it is the fork\'s parent): mel is out', async () => {
    const e0 = body('e0', 'evict', FOUNDER, K, 'webid:mel', { deps: ['j-mel'] });
    const g1 = body('g1', 'member-props', FOUNDER, K, FOUNDER, { parentHash: 'e0', payload: { displayName: 'B' } });
    expect(webids(await rosterWith([melJoin, e0, g1], new Map([[K, new Set(['e0'])]])))).toEqual([FOUNDER]);
  });
});
