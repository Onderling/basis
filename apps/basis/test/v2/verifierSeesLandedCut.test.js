import { describe, it, expect, vi } from 'vitest';
import { createRosterReadCache } from '../../src/v2/rosterReadCache.js';
import { membershipBindingVerifier, rosterBindingVerifier } from '../../src/v2/membershipRail.js';
import { membershipLanded } from '../../src/v2/circleLanes.js';

/**
 * A MEMBERSHIP LANDING IS SEEN BY THE NEXT BINDING CHECK, AT ONCE. The roster reads are composed as the agent composes
 * them: every verifier asks through the one roster window at the waist (rosterReadCache.js), and a landing clears that
 * window (`membershipLanded`). A verifier that kept an answer of its own beside the window went on binding, for a moment,
 * what the landing had just cut off: a catch-up batch lands a retirement and the retired key's next statement in the
 * same breath, so no slow device is needed for it to count.
 */
function composed(initial) {
  let members = initial;
  const reads = vi.fn(async () => ({ members }));
  const cache = createRosterReadCache();
  const callSkill = (app, op, args) => cache.read(op, args, reads);
  return { callSkill, reads, landed: membershipLanded({ rosterReads: cache }), set: (m) => { members = m; } };
}

const CIRCLE = 'k1';

describe('a binding check right after a membership landing sees the landing', () => {
  it('a retirement: the retired address binds its chain up to the cut, and its next statement does not', async () => {
    // the old address signed `h-before`, then `h-after` off it; the retirement names `h-before` as where it stopped
    const chain = new Map([
      ['h-first', { hash: 'h-first', author: 'addr:old', parentHash: null }],
      ['h-before', { hash: 'h-before', author: 'addr:old', parentHash: 'h-first' }],
      ['h-after', { hash: 'h-after', author: 'addr:old', parentHash: 'h-before' }],
    ]);
    const c = composed([{ webid: 'w:ada', circleAddress: 'addr:old' }]);
    const verify = membershipBindingVerifier(c.callSkill, { chainFor: () => (h) => chain.get(h) ?? null });
    const after = { author: 'addr:old', ref: 'w:ada', circleId: CIRCLE, kind: 'member-props', hash: 'h-after', atSeq: 3 };
    expect(await verify(after), 'before the retirement the address is live').toBe(true);
    // the retirement lands: the row moves to the new address and keeps the old one with its cut
    c.set([{ webid: 'w:ada', circleAddress: 'addr:new', retiredAddresses: [{ address: 'addr:old', atSeq: 4, upTo: 'h-before' }] }]);
    c.landed(CIRCLE);
    expect(await verify(after), 'the statement after the cut still binds right after the retirement landed').toBe(false);
    expect(await verify({ ...after, hash: 'h-before' }), 'the statement at the cut no longer binds').toBe(true);
    expect(await verify({ ...after, hash: 'h-first' }), 'a statement before the cut no longer binds').toBe(true);
  });

  it('a removal: a content lane refuses the removed member\'s key right after the removal landed', async () => {
    // the membership lane binds by the trail, which outlives a removal (verified is not authorised); the content lanes
    // bind by the roster fold, where the removal is
    const c = composed([{ webid: 'w:ada', circleAddress: 'addr:ada' }, { webid: 'w:bob', circleAddress: 'addr:bob' }]);
    const verify = rosterBindingVerifier(c.callSkill);
    const bob = { author: 'addr:bob', ref: 'w:bob', circleId: CIRCLE };
    expect(await verify(bob), 'before the removal Bob binds').toBe(true);
    c.set([{ webid: 'w:ada', circleAddress: 'addr:ada' }]);
    c.landed(CIRCLE);
    expect(await verify(bob), 'Bob still binds right after his removal landed').toBe(false);
  });

  it('a new address: a second device\'s first statement binds right after its address landed', async () => {
    const c = composed([{ webid: 'w:ada', circleAddress: 'addr:ada' }]);
    const verify = membershipBindingVerifier(c.callSkill);
    expect(await verify({ author: 'addr:ada', ref: 'w:ada', circleId: CIRCLE, kind: 'join' })).toBe(true);
    c.set([{ webid: 'w:ada', circleAddress: 'addr:ada', circleAddresses: ['addr:ada', 'addr:ada2'] }]);
    c.landed(CIRCLE);
    expect(await verify({ author: 'addr:ada2', ref: 'w:ada', circleId: CIRCLE, kind: 'join' })).toBe(true);
  });

  it('a burst of checks with nothing landing costs one roster read: the window answers it', async () => {
    const c = composed([{ webid: 'w:ada', circleAddress: 'addr:ada' }]);
    const verify = membershipBindingVerifier(c.callSkill);
    const results = await Promise.all(Array.from({ length: 5 }, () => verify({ author: 'addr:ada', ref: 'w:ada', circleId: CIRCLE, kind: 'join' })));
    expect(results).toEqual([true, true, true, true, true]);
    for (let i = 0; i < 5; i++) expect(await verify({ author: 'addr:eve', ref: 'w:ada', circleId: CIRCLE, kind: 'join' })).toBe(false);
    expect(c.reads).toHaveBeenCalledTimes(1);
  });
});
