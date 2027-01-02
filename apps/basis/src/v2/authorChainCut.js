/**
 * WHERE AN AUTHOR STOPPED, by their own hash chain: every statement an author signs on a lane names their previous one
 * there (`parentHash`), so "signed before X" is provable — it is X or one of X's ancestors along that author's own
 * chain — the same on every device, in any arrival order, with no clock. Used where a later statement of the same
 * author draws a line: a re-key retiring an address (`upTo`), and a settings change raising the rule the author's own
 * later acts are judged by (their earlier ones keep the rule they were signed under).
 */

/** What the walk from `upTo` back along `author`'s own chain says of `hash`. */
export const CUT_WALK = Object.freeze({ BEFORE: 'before', NOT_BEFORE: 'not-before', CANNOT_SAY: 'cannot-say' });

/**
 * Where is `hash` against the cut `upTo`, by `author`'s own parent chain? `chainOf(hash)` → the body. BEFORE: it is `upTo`
 * or met on the walk. NOT BEFORE: the walk reached the author's first statement, or left the author, without meeting it.
 * CANNOT SAY: the walk met a statement not held here (`upTo` itself or a link on the way): a GAP, which a later arrival
 * may close.
 */
export function walkToCut(chainOf, author, upTo, hash) {
  if (hash === upTo) return CUT_WALK.BEFORE;
  let at = upTo;
  for (let steps = 0; steps < 100000 && at; steps++) {
    const b = chainOf(at);
    if (!b) return CUT_WALK.CANNOT_SAY;
    if (b.author !== author) return CUT_WALK.NOT_BEFORE;
    at = b.parentHash ?? null;
    if (at === hash) return CUT_WALK.BEFORE;
  }
  return CUT_WALK.NOT_BEFORE;
}

/** Is `hash` the statement `upTo` or one of its ancestors along `author`'s own parent chain? (a gap: not provably before) */
export function inAuthorChainUpTo(chainOf, author, upTo, hash) {
  return walkToCut(chainOf, author, upTo, hash) === CUT_WALK.BEFORE;
}

/**
 * WHERE A RETIRED ADDRESS STOPPED, when several retirements say so differently (two devices of one person, each in a phrase
 * ceremony of its own): one answer from the cuts and the chain alone, never from which was heard first. The earliest in
 * the chain. Where the chain cannot say (two branches of a fork, or a statement not held here): one that is held before
 * one that is not, since what lies past an earlier cut is refused and so never stored; then the smallest hash.
 */
export function earliestCut(chainOf, author, cuts) {
  const all = [...new Set(cuts)].filter((c) => typeof c === 'string' && c).sort();
  const first = all.filter((c) => !all.some((o) => o !== c && inAuthorChainUpTo(chainOf, author, c, o)));
  return first.find((c) => chainOf(c)?.author === author) ?? first[0] ?? null;
}
