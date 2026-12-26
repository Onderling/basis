/**
 * DOES AN ASK FIT AN OFFERING — the asker's side of the one comparison. My phone compares what arrives with my own
 * offerings (`driverMatchNotify`); the asker's phone compares their ask with what members RELEASED to the circle
 * (`askMatches`, the /find extras). Both ask `fits` of `@onderling/agent-registry`, on labels, so the two phones
 * give the same answer for one pair.
 *
 * `@onderling/kring-host` walks the roster and ranks; it does not know the comparison, this module hands it in. The
 * shells import the two functions below, never the package's unbound ones.
 */
import { fits, deriveSignature } from '@onderling/agent-registry';
import { findOfferingMatches as walkRoster } from '@onderling/kring-host/findOfferingMatches';
import { buildFindExtras as findExtras } from '@onderling/kring-host/findExtras';

/**
 * @param {string} query  what is asked, as written
 * @param {{text?: string, tags?: string[]}} offering  one released offering of a member
 * @returns {{score: number, words: string[]}|null}  null when they share no label; `words` are the offering's own
 *   words for the labels they share
 */
export function askFitsOffering(query, offering = {}) {
  const hit = fits(deriveSignature({ text: query, side: 'seeks' }), { kind: 'offering', text: offering?.text ?? '', tags: offering?.tags ?? [] });
  return hit && !hit.weak ? { score: hit.score, words: hit.sharedTags } : null;
}

/** The members whose released offerings fit a query (`findOfferingMatches` of the host package, comparison bound). */
export function findOfferingMatches(args = {}) {
  return walkRoster({ ...args, fits: askFitsOffering });
}

/** The matches shown after a find (`buildFindExtras` of the host package, comparison bound). */
export function buildFindExtras(args = {}) {
  return findExtras({ ...args, fits: askFitsOffering });
}
