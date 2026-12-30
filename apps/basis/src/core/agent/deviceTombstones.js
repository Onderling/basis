/**
 * A DEVICE'S TOMBSTONE on a person's own record: the one place that makes it. Every ceremony that ends a device (the retire,
 * the revoke, the removal of a persona from this device) marks the rows it read with `tombstonesOn` and writes them with
 * `writeTombstones`. The signature is the persona's authority's, so the phrase is in hand.
 *
 *   · a live record is revoked and keeps what it held, the name included;
 *   · a record revoked before is left as it is, never signed again;
 *   · a device with no record: the caller says which, every time. `mint` writes the record already revoked, so the row is
 *     complete without it; `leave` writes nothing.
 *
 * The record is the person's own bookkeeping. What shuts the device out of a circle is the statement in that circle.
 */
import { deriveDeviceSeed, deviceDelegationPubKey, signDeviceDelegation, signDeviceRevocation } from '@onderling/core';
import { deviceDelegationOf, setDeviceDelegation } from '@onderling/agent-registry';

const WHEN_ABSENT = new Set(['mint', 'leave']);

/**
 * The row with these devices revoked. Writes nothing.
 * @param {object} entry  the persona's registry entry, as read
 * @param {object} a
 * @param {object} a.root            the person's root
 * @param {string} a.pid             the persona whose row it is
 * @param {string[]} a.deviceIds     the devices, by their ids on that row
 * @param {'mint'|'leave'} a.absent  what a device with no record gets
 * @returns {{ entry: object, changed: boolean, was: Record<string, 'live'|'revoked'|'absent'> }}  `was`: each device before this
 */
export function tombstonesOn(entry, { root, pid, deviceIds, absent }) {
  if (!WHEN_ABSENT.has(absent)) throw new TypeError('tombstonesOn: absent must be "mint" or "leave"');
  const authority = root.deriveProfileAuthority(pid);
  const before = entry.properties ?? {};
  const was = {};
  let properties = before;
  for (const deviceId of deviceIds) {
    const rec = deviceDelegationOf({ properties }, deviceId);
    was[deviceId] ??= !rec ? 'absent' : (rec.revoked === true ? 'revoked' : 'live');
    if (rec?.revoked === true || (!rec && absent === 'leave')) continue;
    const minted = rec ? {} : signDeviceDelegation(authority, {
      profileId: pid, deviceId, pubKey: deviceDelegationPubKey(deriveDeviceSeed(root.deriveAgentSeed(pid), deviceId)),
    });
    properties = setDeviceDelegation(properties, deviceId, { ...minted, revoked: true, revocation: signDeviceRevocation(authority, { profileId: pid, deviceId }) });
  }
  return { entry: { ...entry, properties }, changed: properties !== before, was };
}

/**
 * Write a marked row, when marking changed it.
 * @param {{register: (entry: object) => Promise<unknown>}} registry
 * @param {{entry: object, changed: boolean}} row  what `tombstonesOn` returned
 * @param {(p: Promise<unknown>) => Promise<unknown>} within  the caller's time limit: one that gives up, or one that throws
 * @returns {Promise<boolean>} whether there was something to write
 */
export async function writeTombstones(registry, row, within) {
  if (!row.changed) return false;
  await within(registry.register(row.entry));
  return true;
}
