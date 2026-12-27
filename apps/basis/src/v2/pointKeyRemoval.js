/**
 * A REMOVAL ON THE POINT TAKES THE KEY FROM EVERY DEVICE OF THE REMOVED MEMBER, as the admin's own removal does
 * (decision 2026-12-18). The point is the device that holds a circle's key; another device of the person hands it the
 * removal as an act, without key material. That act used to name only the member, so the point took out the keys it had
 * noted for them and not the other addresses on their row. Now the act carries the addresses the removing device read
 * from the member's row before the removal, and the point adds those its own roster names (`removalAddressesOf`), with
 * the addresses of who stays kept apart: the key side never takes one of theirs.
 */
import { removalAddressesOf } from '@onderling/circles';

const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);

/**
 * The act a removal is handed to the point as (or queued as on the point, until it signs there). No key material.
 * @param {{groupId: string, webId: string, policy?: string|null, force?: boolean, addresses?: string[]}} a  the
 *        control agent's `removeMember` arguments
 */
export function removeKeyAct(a = {}) {
  const addresses = strings(a.addresses);
  return { op: 'remove', circleId: a.groupId, webId: a.webId, policy: a.policy ?? null, force: a.force === true, ...(addresses.length ? { addresses } : {}) };
}

/**
 * The point carries out a removal act: the control agent's `removeMember` with every address of the removed member.
 * @param {{removeMember: Function}} ctl  the point's control agent
 * @param {{circleId: string, webId: string, policy?: string|null, force?: boolean, addresses?: string[]}} act
 * @param {Array<object>} rows  the point's own roster rows for the circle
 */
export async function removeOnThePoint(ctl, act, rows) {
  const { addresses, othersAddresses } = removalAddressesOf(rows, act.webId, { carried: strings(act.addresses) });
  return ctl.removeMember({
    webId: act.webId, groupId: act.circleId, addresses, othersAddresses,
    ...(act.policy ? { policy: act.policy } : {}), ...(act.force ? { force: true } : {}),
  });
}
