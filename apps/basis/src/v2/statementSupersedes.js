/**
 * WHICH OF TWO SIGNED COPIES OF ONE ENTRY STANDS (the same id, the same author: a resend or an edit). Decided by the
 * author's OWN CHAIN, never by arrival order: the live fan, a catch-up batch and a pod's mirror bring them in different
 * orders, and every device must keep the same one:
 *   • the kept statement is an ANCESTOR of the other → the other stands (a real edit);
 *   • the other is an ancestor of the kept one → an old copy, the kept one stays;
 *   • neither (a fork off the same head) → the hash decides, the same everywhere.
 * One rule for what arrives from a person (`chatRail.ingest`) and what comes back from the mirror (`hydrateHistory`).
 *
 * @param {{hash: string, parentHash?: string|null}} other  the body of the copy that comes now
 * @param {{hash: string, parentHash?: string|null}} kept   the body of the copy held so far
 * @param {() => Array<{hash: string, parentHash?: string|null}>} bodies  the statements known around them (asked only when needed)
 * @returns {boolean} whether `other` takes the place of `kept`
 */
export function statementSupersedes(other, kept, bodies) {
  if (!other?.hash || !kept?.hash || other.hash === kept.hash) return false;
  const chain = new Map((bodies() ?? []).map((b) => [b.hash, b]));
  chain.set(other.hash, other);
  chain.set(kept.hash, kept);
  const ancestorOf = (fromHash, target) => {
    let cursor = fromHash; const seen = new Set();
    while (cursor && !seen.has(cursor)) {
      if (cursor === target) return true;
      seen.add(cursor);
      cursor = chain.get(cursor)?.parentHash ?? null;
    }
    return false;
  };
  if (ancestorOf(other.parentHash ?? null, kept.hash)) return true;
  if (ancestorOf(kept.parentHash ?? null, other.hash)) return false;
  return String(other.hash).localeCompare(String(kept.hash)) >= 0;
}
