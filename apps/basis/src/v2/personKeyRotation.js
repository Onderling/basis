/**
 * personKeyRotation — the NEXT person key of a self, made in a ceremony (the phrase is in hand).
 *
 * Its version stands above the one this device holds AND above every one the self's rows show: a restored device holds
 * version 1 again, and a "next" counted from that alone is a key the lost device was already handed. A row's version
 * counts only when the phrase derives that same key at that version, so nobody can push it up by writing a number.
 */
import {
  derivePersonKeySeed, derivePersonLinkKeySeed, personKeyFacts, personKeyPubKeyB64, signCeremonyReveal, signPersonKeyLink,
} from '@onderling/core';
import { PERSON_KEY_CARRY, PERSON_KEY_SELF_REVEAL } from './personKeySync.js';

/** The highest version among `keys` (`{version, pubKey}`) that the phrase derives; 0 for none. */
export function highestDerivedVersion(profileSeed, keys) {
  let hi = 0;
  for (const k of keys ?? []) {
    if (!Number.isInteger(k?.version) || k.version <= hi) continue;
    if (personKeyPubKeyB64(derivePersonKeySeed(profileSeed, k.version)) === k.pubKey) hi = k.version;
  }
  return hi;
}

/**
 * @param {object} a
 * @param {object} a.root        the owner root
 * @param {string} a.profileId   whose key: the persona's profile id
 * @param {string} a.self        that self's webid (its chat key)
 * @param {object|null} a.held   the key this device holds now
 * @param {Array<{version: number, pubKey: string}>} a.rowKeys  the keys the self's own rows show
 * @param {string[]} a.circleIds  the self's circles: each gets the root's word for the hand-over
 * @returns {{version: number, seed: Uint8Array, pubKey: string, reveals: object, links: object[], previous: object[], linkKeyPub: string, selfReveal: object}}
 */
export function nextPersonKey({ root, profileId, self, held = null, rowKeys = [], circleIds = [] }) {
  const profileSeed = root.deriveAgentSeed(profileId);
  const authority = root.deriveProfileAuthority(profileId);
  const from = held?.version ?? 0;
  const version = Math.max(from, highestDerivedVersion(profileSeed, rowKeys)) + 1;
  const seedAt = (v) => derivePersonKeySeed(profileSeed, v);
  const seed = seedAt(version);
  const pubKey = personKeyPubKeyB64(seed);
  const facts = personKeyFacts({ version, pubKey });
  const reveal = (circleId, kind) => signCeremonyReveal(authority, { circleId, kind, subject: self, authorRef: self, facts });
  // The link key vouches, step by step, that each version follows the one before: what a contact who knew an older one
  // verifies. Never signed with a retired seed, which the lost device holds. Derived here, used, dropped.
  const linkSeed = derivePersonLinkKeySeed(profileSeed);
  const links = [];
  if (from) for (let v = from + 1; v <= version; v += 1) links.push(signPersonKeyLink(linkSeed, { version: v, pubKey: personKeyPubKeyB64(seedAt(v)), prevVersion: v - 1 }));
  // Every older seed is kept, the ones this device skipped too: what was sealed to one still opens.
  const previous = [...(held?.previous ?? []), ...(held ? [{ version: held.version, seed: held.seed }] : [])];
  for (let v = from + 1; v < version; v += 1) previous.push({ version: v, seed: seedAt(v) });
  return {
    version, seed, pubKey, links, previous, linkKeyPub: personKeyPubKeyB64(linkSeed),
    // the root's word that THIS seed is version n of THIS self: per circle, and one that names no circle, for a
    // sibling when the self is in none (personKeySync.js)
    reveals: Object.fromEntries(circleIds.map((c) => [c, reveal(c, PERSON_KEY_CARRY)])),
    selfReveal: reveal(self, PERSON_KEY_SELF_REVEAL),
  };
}
