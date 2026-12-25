// Offerings taxonomy + the `offering` property descriptor (offering→property fold-in,
// plans/NOTE-skills-properties-audit.md). "offering" = the human-profile "I can do X" DATA
// (the disclosure-controlled SOURCE); the INVOCABLE A2A sense keeps the word "skill" —
// see plans/NOTE-skills-vs-capabilities.md + plans/NOTE-offering-rename-inventory.md.
//
// An OFFERING is a driver-like OPEN item `{ kind:'offering', text, tags[] }` (see drivers.js — kind
// `offering` is in DRIVER_KINDS; legacy `skill` is read-accepted). The fixed taxonomy below is
// DEMOTED to the COARSE rung: it is what an offering *coarsens to* under disclosure / for
// roster-bucket matching — not what an offering *is*. Fine matching = tags/text on-device
// (driverMatch.js); coarse matching = the category projection this module derives.
//
// The JSON moved here from `packages/identity-resolver/src/` (: agent-registry is the
// vocabulary-machinery home; attribute-charter keeps only its feedback-flavoured descriptors).
// The word table (`offeringWords.js`) lives here too and is the ONE scorer of a category; identity-resolver's
// offeringsMatch imports both from here via the literal-path subpath export
// `@onderling/agent-registry/src/offeringsTaxonomy.js` (works under BOTH Node's exports map and
// Metro's exports-OFF literal resolution — see docs/agent-notes-known-gotchas.md).
//
// Pure — web ≡ mobile, no I/O.

import { descriptor } from './propertyVocabulary.js';
import { normalizeTag } from './drivers.js';
import { categoryFor } from './offeringWords.js';
import taxonomyJson from './offeringsTaxonomy.json' with { type: 'json' };

/**
 * The fixed offerings taxonomy: `{ version, categories: [{ id, label:{nl,en}, hint:{nl,en} }] }`.
 * Frozen; iterate `categories` for UI dropdowns. (identity-resolver re-exports this as
 * `TAXONOMY` for its existing consumers.)
 */
export const OFFERINGS_TAXONOMY = Object.freeze(taxonomyJson);

/**
 * The offering coarseness ladder, COARSEST→finest (propertyVocabulary convention):
 * `category` (only the derived `{ categoryId }`) → `full` (the whole `{ text, tags }` item).
 * Below `category` sits the implicit ∅ — disclosure simply withholds the key.
 */
export const OFFERING_LADDER = Object.freeze(['category', 'full']);

/**
 * Best-effort category for an open offering item, DETERMINISTIC, no model. A tag that IS a category id wins outright;
 * otherwise the word table decides (`categoryFor` over the text and the tags, a hyphenated tag read by its parts): the
 * category most of its known words belong to. A word the table does not know is no evidence, so no known word → `null`
 * (callers keep the offering uncategorised or ask the user to pick). The categories' hint words are for people to read
 * and score nothing: as a scorer they made "help" a word of Transport.
 *
 * @param {{text?:string, tags?:string[]}} item   an open offering (kind/extra fields ignored)
 * @param {{categories?:Array<{id:string}>}} [taxonomy=OFFERINGS_TAXONOMY]
 * @returns {string|null} categoryId
 */
export function deriveOfferingCategory(item = {}, taxonomy = OFFERINGS_TAXONOMY) {
  const tags = (Array.isArray(item?.tags) ? item.tags : []).map(normalizeTag).filter(Boolean);
  const picked = tags.find((tag) => isCategoryId(tag, taxonomy));
  if (picked) return picked;
  const words = [typeof item?.text === 'string' ? item.text : '', ...tags.map((tag) => tag.replace(/-/g, ' '))].join(' ');
  const { categoryId } = categoryFor(words);
  return isCategoryId(categoryId, taxonomy) ? categoryId : null;
}

/** Is `id` a category id of the given taxonomy? */
function isCategoryId(id, taxonomy) {
  return typeof id === 'string'
    && (Array.isArray(taxonomy?.categories) ? taxonomy.categories : []).some((c) => c.id === id);
}

/**
 * The property-vocabulary descriptor for an offering key. Type `driver` (an offering IS a
 * driver-like open item), `sensitive`, ladder `category → full`. Coarsening is FAIL-CLOSED: only
 * the `full` rung releases the item itself; `category` — and any null/unknown rung — collapses to
 * `{ categoryId }` ONLY (text/tags dropped; a user-picked `item.categoryId` wins over
 * derivation; no match → `{ categoryId: null }`, which reveals nothing).
 *
 * A category goes out under a key of its own (`offering-category:<id>`): an offering's own key is made from its words.
 * Two in one category are then one entry, and one that fits no category is not released.
 *
 * @param {string} [key='offering']
 * @param {{taxonomy?:object}} [opts]   override taxonomy (tests / future per-app overlays)
 */
export function offeringDescriptor(key = 'offering', { taxonomy = OFFERINGS_TAXONOMY } = {}) {
  return descriptor({
    key,
    type: 'driver',
    ladder: OFFERING_LADDER,
    sensitivity: 'sensitive',
    coarsen: (value, rung) => {
      if (rung === 'full') return value;
      const picked = isCategoryId(value?.categoryId, taxonomy) ? value.categoryId : null;
      return Object.freeze({ categoryId: picked ?? deriveOfferingCategory(value, taxonomy) });
    },
    releaseKey: (released, own) => {
      if (typeof released?.text === 'string') return own;   // the whole item
      return released?.categoryId ? `offering-category:${released.categoryId}` : undefined;
    },
  });
}
