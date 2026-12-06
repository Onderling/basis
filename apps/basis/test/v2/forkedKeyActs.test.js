/**
 * WHAT A FORKED KEY SIGNED, BY ITS CAUSAL PLACE. A key that signed two statements off one parent is forked. What it
 * signed BEFORE the fork (a causal ancestor of the parent it forked off, or that parent itself) stands; what it signed
 * concurrent with or after either sibling (the siblings included) does not count where it acts on others. The place is
 * read from the statements themselves (their parents and deps), so every device that holds them judges the same.
 */
import { describe, it, expect } from 'vitest';
import { forkedActJudge, mergeForkedKeys } from '../../src/v2/forkedKeyActs.js';

const K = 'key-anna';
const st = (hash, parentHash = null, deps = [], authorKey = K) => ({ hash, parentHash, deps, authorKey });

describe('a forked key\'s acts, judged by causal place', () => {
  // anna's chain: a1 → a2 → (fork) s1 | s2; s3 after s1; another lane's g1 deps on a1, g2 on s2, g3 on nothing of hers
  const a1 = st('a1'); const a2 = st('a2', 'a1');
  const s1 = st('s1', 'a2'); const s2 = st('s2', 'a2'); const s3 = st('s3', 's1');
  const g1 = st('g1', null, ['a1']); const g2 = st('g2', 'g1', ['s2']); const g3 = st('g3x', null, []);
  const statements = [a1, a2, s1, s2, s3, g1, g2, g3];
  const stands = forkedActJudge({ forkedKeys: new Map([[K, new Set(['a2'])]]), statements });

  it('what the key signed before the fork stands: the fork\'s parent and its ancestors', () => {
    expect(stands(a1)).toBe(true);
    expect(stands(a2)).toBe(true);
  });

  it('the siblings and what follows either do not', () => {
    expect(stands(s1)).toBe(false);
    expect(stands(s2)).toBe(false);
    expect(stands(s3)).toBe(false);
  });

  // the membership and governance rails link each statement to its author's own head on the other lane
  // (circleEntryRail `crossLanes`), so an honest act from before the fork is an ancestor there; an UNLINKED one (signed
  // before that link existed, or on a lane not linked) cannot be placed and does not stand
  it('on another lane: an ancestor of the fork\'s parent through deps stands; one after a sibling, or unlinked, does not', () => {
    // g1 is no ancestor of a2 (a2 does not dep on it): it is concurrent with the fork → skips
    expect(stands(g1)).toBe(false);
    expect(stands(g2)).toBe(false);
    expect(stands(g3)).toBe(false);
    const a2deps = st('a2d', 'a1', ['g1']);
    const t = forkedActJudge({ forkedKeys: new Map([[K, new Set(['a2d'])]]), statements: [a1, a2deps, g1] });
    expect(t(g1), 'the fork\'s parent named it in its deps: before the fork').toBe(true);
  });

  it('a fork off the first slot (no parent) leaves nothing standing', () => {
    const t = forkedActJudge({ forkedKeys: new Map([[K, new Set([null])]]), statements });
    expect(t(a1)).toBe(false);
  });

  it('two forks: only what came before BOTH stands', () => {
    const t = forkedActJudge({ forkedKeys: new Map([[K, new Set(['a1', 'a2'])]]), statements });
    expect(t(a1)).toBe(true);
    expect(t(a2), 'after the first fork').toBe(false);
  });

  it('another key, and a key that never forked, are never touched; a new address after the retire is clean', () => {
    expect(stands(st('x', 's1', [], 'key-anna-new'))).toBe(true);
    expect(stands(st('y', null, [], 'key-bea'))).toBe(true);
  });

  it('the same statements in another order judge the same', () => {
    const t = forkedActJudge({ forkedKeys: new Map([[K, new Set(['a2'])]]), statements: [...statements].reverse() });
    for (const s of statements) expect(t(s), s.hash).toBe(stands(s));
  });

  it('forks from two lanes merge per key', () => {
    const m = mergeForkedKeys(new Map([[K, new Set(['a2'])]]), new Map([[K, new Set(['g1'])], ['key-bea', new Set([null])]]), null);
    expect([...m.get(K)].sort()).toEqual(['a2', 'g1']);
    expect([...m.get('key-bea')]).toEqual([null]);
  });
});
