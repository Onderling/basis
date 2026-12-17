/**
 * A CIRCLE'S CREATION PROVES ITSELF. A founder never joins, so nobody's statement admits their address, and a device let
 * in by another admin knows the founder only from what some member announced. The creation answers for itself: its pair
 * gives the circle's id (core foundingId.js), the pair names the founder's first person key, and that key signs the word
 * for the address the creation is written from (`memberProof`, the word a join carries too).
 *
 * THE WORD AGES LIKE EVERY OTHER (docs/decisions.md 2026-12-14): a lost device keeps the first person key, so once a later
 * person key of the founder has landed here, only that version's word or a retirement's cut speaks for an address.
 */
import { verifyJoinPair, foundingGivesId, verifyMemberProof, foldPersonKeys, derivePersonKeySeed, PERSON_KEY_KIND } from '@onderling/core';

/**
 * Does this creation bind to its founder by itself? False says only that it does not: the roster read still may (an
 * address that was retired binds up to its cut there).
 * @param {{circleId: string, author: string, ref: string, subject: string, payload: object}} st  the creation, its signature checked
 * @param {Array<object>} landed  the lane's statements here, as signed (each checked as it landed)
 */
export function creationBindsItself({ circleId, author, ref, subject, payload }, landed = []) {
  if (subject !== ref || payload?.circleAddress !== author) return false;
  const pair = verifyJoinPair(payload.joinPair, { circleId, memberWebid: ref });
  if (typeof pair?.nonce !== 'string') return false;
  if (!foundingGivesId(circleId, { founder: ref, commitment: pair.commitment, personKey: pair.personKey, nonce: pair.nonce })) return false;
  const said = (word, key) => verifyMemberProof({ circleId, memberWebid: ref, circleAddress: author, memberProof: word }, key);
  if (!said(payload.memberProof, pair.personKey)) return false;
  const theirs = (landed ?? []).filter((b) => b?.payload?.authorRef === ref);
  if (theirs.some((b) => b.kind === 'address-revoke' && b.subject === author)) return false;   // the retirement's cut decides
  const keys = theirs.filter((b) => b.kind === PERSON_KEY_KIND).map((b) => ({ ...b, author: ref }));
  const now = foldPersonKeys(keys).get(ref);
  if (!now || now.version <= pair.personKey.version) return true;
  const current = keys.find((b) => b.hash === now.hash);
  return (Array.isArray(current?.payload.vouches) ? current.payload.vouches : []).some((v) => v?.address === author && said(v.memberProof, now));
}

/**
 * The args of a create with what proves its address: the address's own proof, and the founder's word for it. Without a
 * proof the args come back as they were: the founder's row then shows no address.
 * @param {object} args   createGroupV2's args, the circle's id in them
 * @param {{proofOf: (circleId: string, address: string) => string|null, wordOf: (circleId: string, address: string) => string|null}} sign
 */
export function provenFounding(args, { proofOf, wordOf }) {
  const { groupId, circleAddress } = args ?? {};
  if (typeof circleAddress !== 'string' || !circleAddress || args.circleAddressProof) return args;
  try {
    const proof = proofOf(groupId, circleAddress);
    if (!proof) return args;
    const word = wordOf(groupId, circleAddress);
    return { ...args, circleAddressProof: proof, ...(word ? { memberProof: word } : {}) };
  } catch { return args; }
}

/**
 * The person key a persona signs a word with: the one it holds, or an EARLIER version this device can derive (a founder
 * says their creation again, and the circle's id names their first one). Null where it can do neither.
 */
export function personKeyAt(persona, version = null, ownerRoot = null) {
  const held = persona?.personKey ?? null;
  if (version == null || held?.version === version) return held;
  if (!ownerRoot || !held || !persona.profileId || version > held.version) return null;
  try { return { version, seed: derivePersonKeySeed(ownerRoot.deriveAgentSeed(persona.profileId), version) }; } catch { return null; }
}
