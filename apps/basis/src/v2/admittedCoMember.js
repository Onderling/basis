/**
 * WHO A THREADED ANSWER IS FROM, on a box whose inbox admits people: the admitted person behind a per-circle address.
 *
 * A person answers a box's circle post from their own address in that circle, not from the address their messages to
 * the box leave on, so the inbox's admission does not know that address. The box knows it only through a roster row of
 * a circle it is in, where the address is proven (`addressBindsOnRow`: the primary address or one of the proven set; a
 * retired address binds nothing that arrives now), and only when that row's person is one the inbox admitted (the
 * admitted row names the same person key). A co-member the inbox did not admit stays unknown, as a stranger does.
 *
 * This is the box's answer to the door's membership question (`messageRequests.isMember`), never a second rule beside
 * it: the box composes it there. Pure: the sources are injected; fails closed.
 */
import { addressBindsOnRow } from './membershipRail.js';
import { isPairCircleId } from './pairCircleId.js';

const PERSON_KEYS = ['webid', 'pubKey', 'signingPublicKey'];
const ADMITTED_KEYS = ['id', 'pubKey'];
const keysOf = (row, fields) => fields.map((f) => row?.[f]).filter((v) => typeof v === 'string' && v);

/**
 * @param {object} a
 * @param {() => Promise<string[]>} a.myCircleIds                   the circles this box is in
 * @param {(circleId: string) => Promise<object[]>} a.rosterOf      a circle's member rows (the derived roster)
 * @param {() => Promise<object[]>} a.admittedRows                  the people the inbox admitted (a revoked one is not)
 * @param {(circleId: string) => boolean} [a.isPairCircle]          a pair roster (a contact's), not a circle
 * @returns {(fromAddr: string) => Promise<object|null>}            the admitted row, or null
 */
export function makeAdmittedCoMember({ myCircleIds, rosterOf, admittedRows, isPairCircle = isPairCircleId } = {}) {
  return async function admittedCoMember(fromAddr) {
    if (typeof fromAddr !== 'string' || !fromAddr) return null;
    try {
      const ids = ((await myCircleIds()) ?? []).filter((id) => typeof id === 'string' && id && !isPairCircle(id));
      for (const circleId of ids) {
        const row = ((await rosterOf(circleId)) ?? []).find((m) => addressBindsOnRow(m, fromAddr));
        if (!row) continue;
        const person = keysOf(row, PERSON_KEYS);
        if (!person.length) continue;
        const hit = ((await admittedRows()) ?? []).find((u) => u && !u.hidden && keysOf(u, ADMITTED_KEYS).some((k) => person.includes(k)));
        if (hit) return hit;
      }
    } catch { return null; }
    return null;
  };
}
