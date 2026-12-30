/**
 * WHICH MEMBERSHIP STATEMENTS WAIT FOR THEIR BROADCAST. A broadcast looks up the members' addresses first, so two of them
 * can overtake each other. Most may; the ones a later act depends on may not. A rotation's `person-key` is one: the
 * address statements after it are taken only by a member who holds the new key. Sent after them, a member who went away
 * in between never got the key and refused every later address of that person (2026-12-15).
 */
import { describe, it, expect } from 'vitest';
import { makeMembershipEmitter } from '../../src/v2/membershipRail.js';

const rail = { append: async (circleId, act) => ({ statement: { body: { ...act, hash: `h-${act.kind}` } } }) };
/** An emitter whose broadcast ends only when `finish()` is called. */
const slowEmitter = () => {
  const started = []; let finish;
  const gate = new Promise((r) => { finish = r; });
  const emit = makeMembershipEmitter({ rail, myRef: 'ann', fan: (_c, st) => { started.push(st.body.kind); return gate; } });
  return { emit, started, finish };
};
const tick = () => new Promise((r) => setTimeout(r, 10));

describe('a membership statement a later act depends on waits for its broadcast', () => {
  for (const kind of ['person-key', 'address', 'address-revoke', 'evict', 'leave']) {
    it(`${kind}: the writer goes on only once it was sent`, async () => {
      const { emit, started, finish } = slowEmitter();
      let wentOn = false;
      const done = emit({ kind, circleId: 'c1', subject: 'ann' }).then(() => { wentOn = true; });
      await tick();
      expect(started).toEqual([kind]);
      expect(wentOn, 'the writer went on before the statement was sent').toBe(false);
      finish(); await done;
      expect(wentOn).toBe(true);
    });
  }

  it('any other kind never holds its writer', async () => {
    const { emit, started, finish } = slowEmitter();
    await emit({ kind: 'member-props', circleId: 'c1', subject: 'ann' });
    expect(started).toEqual(['member-props']);
    finish();
  });

  it('a broadcast that fails does not fail the writer', async () => {
    const emit = makeMembershipEmitter({ rail, myRef: 'ann', fan: async () => { throw new Error('no route'); } });
    expect((await emit({ kind: 'person-key', circleId: 'c1', subject: 'ann' }))?.body?.kind).toBe('person-key');
  });
});
