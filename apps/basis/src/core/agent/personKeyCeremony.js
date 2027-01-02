/**
 * THE CEREMONY OF THE PERSON KEY: the phrase is in hand, and a self's person key goes to its next version. Which key is
 * next is `v2/personKeyRotation.js`; this is its one composition over the device's personas, its circles and its siblings.
 */
import { signCeremonyReveal, loadPersonKey, storePersonKey, PERSON_KEY_KIND, personKeyFacts } from '@onderling/core';
import { nextPersonKey } from '../../v2/personKeyRotation.js';

/**
 * @param {object} a
 * @param {Map<string, object>} a.personas   each persona's running identity
 * @param {string} a.primaryId               the persona this device runs as first
 * @param {Function} a.callSkill             the agent's waist
 * @param {Function} a.adoptPersonKey        the primary's kept key, taken into use
 * @param {Function} a.adoptPersonaKey       another persona's key, kept and taken into use; false when it was not kept
 * @param {(pid: string, rt: object) => (object|null|undefined)} a.keySyncFor  the lane that hands a key to the other devices
 * @param {() => (Function|undefined)} a.membershipEmit  the membership lane's emit (built later than this, or not at all)
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {Function} a.memberProofFor        the person key's word for an address in a circle, or null
 */
export function createPersonKeyCeremony({ personas, primaryId, callSkill, adoptPersonKey, adoptPersonaKey, keySyncFor, membershipEmit, circleAddressFor, memberProofFor }) {
  /** circleId → the LAST version a ceremony of this process SAID there: a retirement signed after it names it (addressRetirement.js).
   *  Kept for the process, not cleared per ceremony: a later retirement without its own rotation names that older version,
   *  which changes nothing where the row already shows it or a later one (the floor only bites above the row's key). */
  const said = new Map();
  /**
   * THE PERSON KEY ROTATES, the one way a ceremony does it (personKeyRotation.js): the next version is kept here, said in
   * each circle of the self ROOT-REVEALED (a device cannot mint that), and handed to the surviving devices.
   * BEFORE any address is retired: a survivor admits the hand-over only from a sibling address it still holds.
   * @param {{root: object, pid: string, circleIds: string[], handOver?: {exclude: string[]}|null}} a  `handOver`: the
   *   revoked device's addresses, which get nothing; null when no device survives to be handed anything
   * @returns {Promise<number>} the version; throws when the key was not kept, or not said in every circle
   */
  const rotatePersonKey = async function rotatePersonKey({ root, pid, circleIds, handOver = null }) {
    const rt = personas.get(pid);
    const self = rt?.chatId?.pubKey ?? null;
    if (!self || !rt.vault) throw new Error(`no such self here: ${pid}`);
    const rowKeys = [];
    for (const c of circleIds) {
      try { rowKeys.push(((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => m?.webid === self)?.personKey ?? null); } catch { /* unread: the other rows say */ }
    }
    const { pubKey, ...next } = nextPersonKey({ root, profileId: pid, self, held: rt.personKey ?? null, rowKeys, circleIds });
    const { version } = next;
    if (pid === primaryId) {
      if (!(await storePersonKey(rt.vault, next))) throw new Error(`person key v${version} not kept`);
      await adoptPersonKey((await loadPersonKey(rt.vault)) ?? next);
    } else if (!(await adoptPersonaKey(pid, rt, next))) throw new Error(`person key v${version} not kept`);
    if (handOver) await keySyncFor(pid, rt)?.carryCurrent({ exclude: handOver.exclude });
    const unsaid = [];
    for (const circleId of typeof membershipEmit() === 'function' ? circleIds : []) {
      try {
        const reveal = signCeremonyReveal(root.deriveProfileAuthority(pid), { circleId, kind: PERSON_KEY_KIND, subject: self, authorRef: self, facts: personKeyFacts({ version, pubKey }) });
        // THE STANDING ADDRESS, VOUCHED AGAIN under the new version, IN the statement (part 3 of the authority proposal):
        // a row shows only what the member's current person key vouched for, so the word for the address the person
        // answers on rides the rotation itself, and a member who folds the version holds the word in the same step (sent
        // after it, the address left the row in between and the member refused what it sent). The word is signed by the
        // new key: the reveal does not cover it, and needs not.
        const standing = circleAddressFor(circleId);
        const word = standing ? memberProofFor(circleId, standing) : null;
        const vouches = word ? [{ address: standing, memberProof: word }] : [];
        await membershipEmit()({ kind: PERSON_KEY_KIND, circleId, subject: self, payload: { version, pubKey, reveal, ...(vouches.length ? { vouches } : {}) }, actor: self });
        said.set(circleId, version);
      } catch (err) { unsaid.push(circleId); console.warn(`[ceremony] person key v${version} not announced in ${circleId}: ${err?.message ?? err}`); }
    }
    if (unsaid.length) throw new Error(`person key v${version} not announced in ${unsaid.length} circle(s)`);
    return version;
  };
  /** The version this run's ceremony said in that circle, or null (not said there: a retirement then names none). */
  rotatePersonKey.versionSaidIn = (circleId) => said.get(circleId) ?? null;
  return rotatePersonKey;
}
