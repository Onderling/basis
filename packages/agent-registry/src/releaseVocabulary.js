/**
 * THE VOCABULARY A PERSONA'S RELEASE IS COARSENED WITH: one descriptor per key that has a rung chosen in this context.
 * A key without a rung gets none, and goes whole (what "show this" means on the screens); a key with a rung that
 * nothing here can coarsen gets none either, and `releasedValues` then withholds it.
 */
import { createVocabulary } from './propertyVocabulary.js';
import { resolveProperty } from './profileProperties.js';
import { getDisclosure } from './disclosure.js';
import { isDriverValue, normalizeDriverKind } from './drivers.js';
import { offeringDescriptor } from './offeringsTaxonomy.js';
import { availabilityDescriptor } from './availability.js';
import { locationDescriptor } from './location.js';

const BY_KEY = Object.freeze({ availability: availabilityDescriptor, location: locationDescriptor });

/**
 * The vocabulary for one persona in one context: a descriptor per key with a chosen rung.
 * @param {object} a
 * @param {(id: string) => (object|null)} a.getProfile
 * @param {string} a.profileId
 * @param {string|null} [a.defaultProfileId]
 * @param {object} a.policy      the persona's disclosure policy
 * @param {string} a.contextId
 * @returns {object}  a `createVocabulary(...)`
 */
export function releaseVocabulary({ getProfile, profileId, defaultProfileId = null, policy, contextId }) {
  const descriptors = [];
  for (const key of Object.keys(policy?.perContext?.[contextId] ?? {})) {
    if (getDisclosure(policy, contextId, key).rung == null) continue;
    const value = resolveProperty(getProfile, profileId, key, { defaultProfileId });
    if (isDriverValue(value)) { if (normalizeDriverKind(value.kind) === 'offering') descriptors.push(offeringDescriptor(key)); }
    else if (Object.hasOwn(BY_KEY, key)) descriptors.push(BY_KEY[key](key));
  }
  return createVocabulary(descriptors);
}
