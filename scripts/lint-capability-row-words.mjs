#!/usr/bin/env node
/**
 * lint-capability-row-words — every capability row has a verb word and a noun word, nl and en (any act may be one a
 * member can decline: an admin can make it optional, and the admin's matrix paints the same words).
 *
 * A circle's "What I take part in" lists one row per capability a member may decline (`circleOwnRows`), painted as
 * "verb · noun" (`capabilityLabel`): the verb from `circle.settings.verb.<atom>`, the noun from the declaring
 * manifest's `names` (the shared `noun` block, `nounNames.js`). A missing word falls back to its id, so a person read
 * "Afronden · shopping" and "submit · contact" and nothing failed. This guard reads the rows the way the screen does:
 * the capability matrix over the catalogue manifests, every row (the default freedom is 'required', so reading only
 * the declinable rows of an empty template would check nothing).
 *
 * No baseline: a new row without words is red at once. Fix a noun in its manifest (`nouns.<noun>.names`), a verb in
 * both `apps/basis/src/locales/circle.<lang>.json` under `settings.verb`.
 */
import { catalogueManifests } from '../apps/basis/src/v2/manifestSources.js';
import { sharedLocale } from '../apps/basis/src/locales/index.js';
import { buildCapabilityMatrix } from '../packages/app-manifest/src/index.js';

const LANGS = ['nl', 'en'];

const textOf = (node) => (node && typeof node === 'object' ? node.text : node);

/**
 * The missing words of the capability rows over `manifests`, one line per (language, verb or noun).
 * @param {object[]} manifests
 * @param {Record<string, object>} locale  per language: the merged shared locale (`circle`, `noun` blocks)
 * @returns {string[]}
 */
export function missingRowWords(manifests, locale) {
  const rows = buildCapabilityMatrix((manifests ?? []).map((manifest) => ({ manifest })), { enabledApps: null, template: {}, optOuts: [] });
  const out = new Set();
  for (const lang of LANGS) {
    const verbs = locale?.[lang]?.circle?.settings?.verb ?? {};
    const nouns = locale?.[lang]?.noun ?? {};
    for (const r of rows) {
      if (!textOf(verbs[r.atom])) out.add(`${lang}: verb "${r.atom}" (e.g. ${r.key}) has no circle.settings.verb.${r.atom}`);
      if (!textOf(nouns[`${r.noun}_other`])) out.add(`${lang}: noun "${r.noun}" (e.g. ${r.key}) has no name: declare nouns.${r.noun}.names in its manifest`);
    }
  }
  return [...out].sort();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = missingRowWords(catalogueManifests(), sharedLocale);
  if (problems.length) {
    console.error(`✖ lint-capability-row-words: ${problems.length} missing word(s) in the rows a member may decline`);
    for (const p of problems) console.error(`  ${p}`);
    console.error('    Fix: a noun\'s name in its manifest (nouns.<noun>.names, nl and en), a verb in circle.<lang>.json settings.verb.');
    process.exit(1);
  }
  console.log('✓ lint-capability-row-words: every capability row has a verb and a noun word in nl and en');
}
