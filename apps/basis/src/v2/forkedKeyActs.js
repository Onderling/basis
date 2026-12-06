/**
 * WHAT A FORKED KEY SIGNED, JUDGED BY ITS CAUSAL PLACE (docs/decisions.md 2026-12-06, a forked key's acts on others).
 *
 * A key that signed two statements off one parent is forked (the rail names it: `forkedKeys`, key → the parents it
 * forked off). A stolen key, or a restore that chained from an older head, both look like this. From the fork on,
 * what that key signs does not count where it acts on OTHERS: a rules or settings change, a removal, a role change,
 * an admission. What it signed BEFORE the fork stands: a statement that is the fork's parent or one of its causal
 * ancestors (through `parentHash`, `deps` and the author's own heads on the linked lanes, `payload.laneHeads`). Concurrent with or after either sibling, the siblings
 * included, it does not. Read from the statements alone, so every device that holds them judges the same.
 *
 * What lifts it: the person's next address. The retire ceremony admits a new key (it takes the phrase, which a thief
 * does not have); that key never forked, so what it signs counts. The person stays on the roster throughout, and
 * their own acts (a leave, their own profile) are not acts on others. Votes are discounted by the person's ref, as
 * before (`disputed`).
 */

/** Union per key of several reads' `forkedKeys` (the membership and governance lanes each name their own). */
export function mergeForkedKeys(...maps) {
  const out = new Map();
  for (const m of maps) {
    if (!(m instanceof Map)) continue;
    for (const [key, parents] of m) {
      const into = out.get(key) ?? new Set();
      for (const p of parents ?? []) into.add(p ?? null);
      out.set(key, into);
    }
  }
  return out;
}

/**
 * @param {object} a
 * @param {Map<string, Set<string|null>>} a.forkedKeys   the forked keys and the parents each forked off
 * @param {Array<{hash: string, parentHash?: string|null, deps?: string[]}>} a.statements  every statement the causal
 *   place is read over (all lanes this device holds for the circle)
 * @returns {(s: {hash: string, authorKey?: string}) => boolean}  true when the statement stands
 */
export function forkedActJudge({ forkedKeys, statements = [] } = {}) {
  if (!(forkedKeys instanceof Map) || forkedKeys.size === 0) return () => true;
  const byHash = new Map();
  for (const s of Array.isArray(statements) ? statements : []) if (s && typeof s.hash === 'string') byHash.set(s.hash, s);
  const ancestry = new Map();   // a fork's parent → itself and every statement before it
  const before = (p) => {
    if (ancestry.has(p)) return ancestry.get(p);
    const seen = new Set([p]);
    const queue = [p];
    while (queue.length) {
      const s = byHash.get(queue.pop());
      if (!s) continue;
      // its own parent, this lane's deps, and its author's heads on the linked lanes (`payload.laneHeads`, circleEntryRail)
      const laneHeads = Array.isArray(s.payload?.laneHeads) ? s.payload.laneHeads : [];
      for (const next of [s.parentHash, ...(Array.isArray(s.deps) ? s.deps : []), ...laneHeads]) {
        if (typeof next === 'string' && next && !seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    ancestry.set(p, seen);
    return seen;
  };
  return (s) => {
    const parents = forkedKeys.get(s?.authorKey);
    if (!parents) return true;
    for (const p of parents) {
      if (p == null || !before(p).has(s.hash)) return false;
    }
    return true;
  };
}

/**
 * The forks and statements of a circle across lanes, read once: each rail's verified read (a key forked on the
 * membership lane signs on the governance lane too, the same circle address). A rail that cannot be read adds nothing.
 * @param {Array<{readVerifiedBodies: Function}>} rails
 */
export async function forkViewOf(rails, circleId) {
  const reads = await Promise.all((Array.isArray(rails) ? rails : []).filter((r) => typeof r?.readVerifiedBodies === 'function')
    .map((r) => Promise.resolve().then(() => r.readVerifiedBodies(circleId)).catch(() => null)));
  return {
    forkedKeys: mergeForkedKeys(...reads.map((x) => x?.forkedKeys)),
    statements: reads.flatMap((x) => (Array.isArray(x?.bodies) ? x.bodies : [])),
  };
}
