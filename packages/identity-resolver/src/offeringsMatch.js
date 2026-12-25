/**
 * offeringsMatch — pure functions for Pinboard's Layer 1 matching
 * (Pinboard V1 Phase 12, 2026-05-06; functional design § 4d).
 *
 * Matches over a member's OFFERINGS (the human-profile "I can do X" data — see
 * plans/NOTE-offering-rename-inventory.md); "skill" is reserved for the invocable A2A sense.
 * The roster wire field is still named `skills` today (renamed with the matching stack in a
 * follow-up pass); this module read-accepts it.
 *
 * No I/O, no inference, no state.  Apps build a matcher by passing
 * the loaded taxonomy + dictionary in; the matcher returns
 * normalised tags + categories for arbitrary text, and computes
 * "is this post relevant to this member's offerings?" deterministically.
 *
 * The dictionary lookups are case-insensitive (input lowercased
 * once at the call site).  Multilingual matching falls out of the
 * dictionary: NL `'fiets'` and EN `'bicycle'` both normalise to
 * canonical `bicycle` in category `vervoer`, so a Dutch post
 * matches an English skill profile.
 */

// The taxonomy moved to @onderling/agent-registry (offering→property fold-in,
// plans/NOTE-skills-properties-audit.md): it is now the COARSE rung of the `offering`
// property descriptor there. Literal-path import so it resolves under BOTH Node's
// exports map and Metro's exports-OFF literal resolution.
import { OFFERINGS_TAXONOMY } from '@onderling/agent-registry/src/offeringsTaxonomy.js';
// the word table and its two readers live with the taxonomy (one scorer for a category); re-exported for this
// module's consumers
import { normaliseTag, categoryFor } from '@onderling/agent-registry/src/offeringWords.js';

export { normaliseTag, categoryFor };

/**
 * Re-exported so apps can iterate the taxonomy for UI dropdowns.
 * Frozen to prevent accidental mutation. (Canonical home:
 * `@onderling/agent-registry` `OFFERINGS_TAXONOMY`.)
 */
export const TAXONOMY = OFFERINGS_TAXONOMY;

/** Quick-set of valid category ids for membership checks. */
const CATEGORY_IDS = new Set(OFFERINGS_TAXONOMY.categories.map((c) => c.id));

/**
 * Validate a category id against the taxonomy.  Apps use this to
 * reject typo'd input early.
 */
export function isKnownCategory(id) {
  return CATEGORY_IDS.has(id);
}
