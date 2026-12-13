/**
 * pairCircleId — what marks a pair roster's circle (`pairRoster.js`), kept as a leaf so the launcher can hide pair
 * circles without importing the create/join machinery. Its id is MINTED by its founder's create from the facts of that
 * creation (`pair-` before it) and found by lookup (`findPairCircle`); nobody sums it from the two persons.
 */
export const PAIR_CIRCLE_PREFIX = 'pair-';

export function isPairCircleId(id) { return typeof id === 'string' && id.startsWith(PAIR_CIRCLE_PREFIX); }
/** Which of the two founds: the webid that sorts first. */
export function pairFounderOf(webidA, webidB) { return [webidA, webidB].sort()[0]; }
