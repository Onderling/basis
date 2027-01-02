/**
 * WHERE A RETIRED ADDRESS STOPPED. A re-key retires the address a person's whole history in a circle was signed with —
 * the circle's creation, the joins it admitted. The retirement names `upTo`, the hash of that address's last statement
 * in its own author chain (covered by the root's reveal), and the address then binds exactly that chain up to and
 * including it: the same on every device, in any arrival order; nothing it signs after binds anywhere. Local arrival
 * order cannot be that cut (a fresh device may hear the retirement first), nor causal depth (the signer picks its own
 * parents, so a thief could backdate).
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { addressBindsOnRow } from '../../src/v2/membershipRail.js';
import { inAuthorChainUpTo, walkToCut, CUT_WALK } from '../../src/v2/authorChainCut.js';

const OLD = 'addr-old';
const NEW = 'addr-new';
// Anna's chain under the old address: create ← join ← person-key ← (the cut); then a thief signs on with the old key
const create = { hash: 'h-create', author: OLD, parentHash: null };
const join = { hash: 'h-join', author: OLD, parentHash: 'h-create' };
const personKey = { hash: 'h-pk', author: OLD, parentHash: 'h-join' };
const thief = { hash: 'h-thief', author: OLD, parentHash: 'h-pk' };          // after the cut, chained on it
const backdated = { hash: 'h-back', author: OLD, parentHash: 'h-create' };   // after the cut, claiming an early parent
const chainOf = (...stmts) => { const m = new Map(stmts.map((s) => [s.hash, s])); return (h) => m.get(h) ?? null; };
const live = { circleAddress: OLD, circleAddresses: [OLD] };
const retired = { circleAddress: NEW, circleAddresses: [NEW], retiredAddresses: [{ address: OLD, atSeq: 99, upTo: 'h-pk' }] };

describe('a retired address binds exactly its own chain up to where it stopped', () => {
  it('the history before the cut binds — the founder\'s creation included — wherever the retirement sits in the log', () => {
    const all = chainOf(create, join, personKey, thief, backdated);
    for (const s of [create, join, personKey]) {
      // atSeq says the retirement landed FIRST (a fresh device catching the history up newest-first): no matter
      expect(addressBindsOnRow(retired, OLD, 0, { hash: s.hash, chainOf: all }), s.hash).toBe(true);
      expect(addressBindsOnRow(retired, OLD, 500, { hash: s.hash, chainOf: all }), s.hash).toBe(true);
    }
  });

  it('a thief\'s statement after the cut binds while the address is live, and nowhere once the retirement is known — chained on it or backdated', () => {
    const all = chainOf(create, join, personKey, thief, backdated);
    expect(addressBindsOnRow(live, OLD, 0, { hash: thief.hash, chainOf: all }), 'before the retirement the address is live').toBe(true);
    // delivered BEFORE the retirement landed (atSeq below it), or after: refused either way once it is known
    expect(addressBindsOnRow(retired, OLD, 0, { hash: thief.hash, chainOf: all })).toBe(false);
    expect(addressBindsOnRow(retired, OLD, 500, { hash: thief.hash, chainOf: all })).toBe(false);
    expect(addressBindsOnRow(retired, OLD, 0, { hash: backdated.hash, chainOf: all }), 'a backdated parent does not put it before the cut').toBe(false);
  });

  // docs/decisions.md 2027-01-02: while the chain back to the end has a gap, the position rule stands in, and only then
  it('a gap in the chain: what stood here before the retirement binds by its position, what came after or arrives does not; the filled chain decides again', () => {
    const gapped = chainOf(personKey, create);   // the join between is missing
    expect(addressBindsOnRow(retired, OLD, 0, { hash: create.hash, chainOf: gapped }), 'before the retirement landed').toBe(true);
    expect(addressBindsOnRow(retired, OLD, 500, { hash: create.hash, chainOf: gapped }), 'after it').toBe(false);
    expect(addressBindsOnRow(retired, OLD, null, { hash: create.hash, chainOf: gapped }), 'arriving now: no position').toBe(false);
    expect(addressBindsOnRow(retired, OLD, 0, { hash: create.hash, chainOf: chainOf(personKey, join, create) })).toBe(true);
    // the filled chain alone: a statement of the old address not on it stops counting, its position notwithstanding
    expect(addressBindsOnRow(retired, OLD, 0, { hash: backdated.hash, chainOf: chainOf(create, join, personKey, backdated) })).toBe(false);
  });

  it('the END itself not held: everything before the retirement binds by position; the end, when it arrives, binds by its hash', () => {
    const noEnd = chainOf(create, join);
    for (const s of [create, join, thief]) expect(addressBindsOnRow(retired, OLD, 0, { hash: s.hash, chainOf: noEnd }), s.hash).toBe(true);
    expect(addressBindsOnRow(retired, OLD, null, { hash: thief.hash, chainOf: noEnd }), 'arriving after the retirement').toBe(false);
    expect(addressBindsOnRow(retired, OLD, null, { hash: personKey.hash, chainOf: noEnd }), 'the named end, arriving').toBe(true);
    expect(addressBindsOnRow(retired, OLD, 0, { hash: thief.hash, chainOf: chainOf(create, join, personKey, thief) }), 'the end held: the chain decides').toBe(false);
  });

  // why a sender says the end FIRST and then its parents going back (addressRetirement.js `sayEndAgain`): at a member in the
  // gap an arrival has no position, so each binds only once the one above it is held
  it('arriving at a member in the gap: the end binds, then its parent; the parent before the end is refused', () => {
    const held = [create, join];   // the member holds up to the join; the retirement names the person key's statement
    const intro = { hash: 'h-intro', author: OLD, parentHash: 'h-pk' };
    const cutAtIntro = { ...retired, retiredAddresses: [{ address: OLD, atSeq: 99, upTo: 'h-intro' }] };
    expect(addressBindsOnRow(cutAtIntro, OLD, null, { hash: personKey.hash, chainOf: chainOf(...held) }), 'the parent first: cannot say, no position').toBe(false);
    expect(addressBindsOnRow(cutAtIntro, OLD, null, { hash: intro.hash, chainOf: chainOf(...held) }), 'the end').toBe(true);
    expect(addressBindsOnRow(cutAtIntro, OLD, null, { hash: personKey.hash, chainOf: chainOf(...held, intro) }), 'then its parent').toBe(true);
  });

  it('walkToCut says which of the three: before, not before, cannot say', () => {
    const all = chainOf(create, join, personKey, thief);
    expect([walkToCut(all, OLD, 'h-pk', 'h-create'), walkToCut(all, OLD, 'h-pk', 'h-thief'), walkToCut(chainOf(personKey), OLD, 'h-pk', 'h-create'), walkToCut(chainOf(), OLD, 'h-pk', 'h-create')])
      .toEqual([CUT_WALK.BEFORE, CUT_WALK.NOT_BEFORE, CUT_WALK.CANNOT_SAY, CUT_WALK.CANNOT_SAY]);
    expect(walkToCut(chainOf({ ...personKey, parentHash: 'h-other' }, { hash: 'h-other', author: 'someone-else', parentHash: null }), OLD, 'h-pk', 'h-create'), 'the chain leaves the author').toBe(CUT_WALK.NOT_BEFORE);
  });

  it('without the chain at hand (a content lane), a cut address falls back to the position rule, as does a retirement without a cut', () => {
    expect(addressBindsOnRow(retired, OLD, 0, { hash: create.hash }), 'landed before the retirement (atSeq 99)').toBe(true);
    expect(addressBindsOnRow(retired, OLD, 120, { hash: create.hash }), 'landed after it').toBe(false);
    const positional = { circleAddress: NEW, retiredAddresses: [{ address: OLD, atSeq: 10 }] };
    expect(addressBindsOnRow(positional, OLD, 5)).toBe(true);
    expect(addressBindsOnRow(positional, OLD, 15)).toBe(false);
  });

  it('the walk follows only the retired address\'s own chain', () => {
    const other = { hash: 'h-other', author: 'addr-someone', parentHash: 'h-create' };
    const pkViaOther = { hash: 'h-pk2', author: OLD, parentHash: 'h-other' };
    expect(inAuthorChainUpTo(chainOf(create, other, pkViaOther), OLD, 'h-pk2', 'h-create'), 'the chain left the author').toBe(false);
  });
});

describe('on the CONTENT lanes a re-keyed address keeps its history by position', () => {
  // `upTo` names the membership lane's tip — it is in no chat or items author chain. A content lane therefore keeps the
  // position rule for it (what landed here before the retirement still binds), or a re-key would erase everything the
  // person ever posted from every co-member's view on the next re-read.
  it('a chat line / item signed with the old address that landed before the retirement still binds on a co-member; one after does not', async () => {
    const { rosterBindingVerifier } = await import('../../src/v2/membershipRail.js');
    const row = { webid: 'w:anna', circleAddress: NEW, circleAddresses: [NEW], retiredAddresses: [{ address: OLD, atSeq: 40, upTo: 'h-pk' }] };
    const verify = rosterBindingVerifier(async () => ({ members: [row] }));
    expect(await verify({ author: OLD, ref: 'w:anna', circleId: 'c', atSeq: 12 }), 'the person\'s earlier post vanished').toBe(true);
    expect(await verify({ author: OLD, ref: 'w:anna', circleId: 'c', atSeq: 41 }), 'a post with the old key after the retirement bound').toBe(false);
    expect(await verify({ author: NEW, ref: 'w:anna', circleId: 'c', atSeq: 99 })).toBe(true);
  });
});
