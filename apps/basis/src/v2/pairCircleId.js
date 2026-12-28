/**
 * pairCircleId — what marks a pair roster's circle (`pairRoster.js`), kept as a leaf so the launcher can hide pair
 * circles without importing the create/join machinery. Its id is MINTED by its founder's create from the facts of that
 * creation (`pair-` before it) and found by lookup (`findPairCircle`); nobody sums it from the two persons.
 */
export const PAIR_CIRCLE_PREFIX = 'pair-';

export function isPairCircleId(id) { return typeof id === 'string' && id.startsWith(PAIR_CIRCLE_PREFIX); }
/**
 * A PAIR STAYS A PAIR (Frits 2026-12-27): the people on a pair circle's roster who are none of `keys` (the two of us, or
 * the one asking to come in), by person. A member row is matched by its webid or by any of its circle addresses.
 * @param {Array<object>} members   roster rows (`listGroupMembers`)
 * @param {Array<string|null|undefined>} keys
 * @returns {number}
 */
export function pairOthersCount(members, keys) {
  const k = new Set((Array.isArray(keys) ? keys : []).filter((x) => typeof x === 'string' && x));
  const others = new Set();
  for (const m of Array.isArray(members) ? members : []) {
    if (typeof m?.webid !== 'string' || !m.webid) continue;
    const addrs = [m.webid, m.circleAddress, ...(Array.isArray(m.circleAddresses) ? m.circleAddresses : [])];
    if (!addrs.some((a) => typeof a === 'string' && k.has(a))) others.add(m.webid);
  }
  return others.size;
}

/** Which of the two founds: the webid that sorts first. */
export function pairFounderOf(webidA, webidB) { return [webidA, webidB].sort()[0]; }
