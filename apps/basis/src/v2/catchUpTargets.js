/** The live per-circle addresses on a roster row, the primary first, each once. */
export const liveAddressesOf = (row) => [...new Set([row?.circleAddress, ...(Array.isArray(row?.circleAddresses) ? row.circleAddresses : [])])]
  .filter((a) => typeof a === 'string' && a);

/**
 * catchUpTargets — WHERE A LANE'S CATCH-UP REQUEST GOES. ONE function for every lane's connect pull (governance ·
 * membership · keys · tasks · chat: `JOIN_PULL_LANES`, circleLanes.js), so no lane can ask differently.
 *
 * OWN DEVICES FIRST, BY DEVICE ADDRESS (decisions 2027-01-02, "own devices are asked first"): the person's other live
 * devices of the circle's self, from the device map (`ownDevices`, the agent's `ownDevicesIn`: a revoked record and a
 * device the person retired on a lane are not in it), marked `own: true`. A sibling that missed the once-sent carry
 * (siblingCarry.js) catches up from the other at the next connect, also in a circle with no other member. Since one
 * address per persona (2026-10-31) the person's own row holds the address every device of the self shares, or an old
 * one: the own row is never a target, and neither is this device's own circle address on any row (`ownAddress`). Asked
 * there, a device spoke to its own address as to a member, and was refused as the retired address it spoke from.
 *
 * THEN THE MEMBERS (2026-09-21): each other member's per-circle addresses, from the derived roster (`listGroupMembers`:
 * `circleAddress` + the proven `circleAddresses` set), the same ladder the fan climbs (`resolveMemberAddress`), so the two
 * cannot drift; the global key only when the person allows the address fallback. Until 2026-09-21 the kick walked
 * `listGroupRoster`, whose `addr` is the member's GLOBAL webid: the member's device met it as a stranger at its canonical
 * door, and the requester's gate refused the canonical answer.
 *
 * EVERY live address of a member, the primary first. A request to a primary whose device is gone (lost, not retired
 * yet) is held and never answered, as for a member who is away. Asked there alone, the member's other, living address
 * is never tried. A retired address is not on the row.
 *
 * @param {object} a
 * @param {(app: string, op: string, args?: object) => Promise<any>} a.callSkill
 * @param {string} a.circleId
 * @param {string|null} [a.selfWebid]            this device's person (its row is never a target)
 * @param {() => boolean} [a.allowGlobal]        the address-fallback setting, read live; absent = off
 * @param {(circleId: string) => Promise<string[]>|string[]} [a.ownDevices]  the device addresses of this device's live
 *   siblings under the circle's self (the device map); asked first
 * @param {string|null} [a.ownAddress]           this device's own address in the circle: never a target
 * @returns {Promise<Array<{webid: string, addr: string, via: 'device'|'circle-address'|'webid', own?: true}>>}
 */
export async function catchUpTargets({ callSkill, circleId, selfWebid = null, allowGlobal = null, ownDevices = null, ownAddress = null } = {}) {
  if (typeof callSkill !== 'function' || typeof circleId !== 'string' || !circleId) return [];
  let rows = [];
  try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { return []; }
  let global = false;
  try { global = typeof allowGlobal === 'function' && allowGlobal() === true; } catch { global = false; }
  const out = []; const seen = new Set();
  const taken = new Set(typeof ownAddress === 'string' && ownAddress ? [ownAddress] : []);
  let devices = [];
  try { devices = typeof ownDevices === 'function' ? ((await ownDevices(circleId)) ?? []) : []; } catch { devices = []; }
  for (const addr of Array.isArray(devices) ? devices : []) {
    if (typeof addr !== 'string' || !addr || taken.has(addr)) continue;
    taken.add(addr);
    out.push({ webid: selfWebid ?? 'own-devices', addr, via: 'device', own: true });
  }
  for (const m of Array.isArray(rows) ? rows : []) {
    const webid = m?.webid ?? m?.addr ?? m?.ref ?? null;
    if (typeof webid !== 'string' || !webid || webid === selfWebid || seen.has(webid)) continue;
    seen.add(webid);
    const addrs = liveAddressesOf(m).filter((a) => !taken.has(a));
    for (const addr of addrs) out.push({ webid, addr, via: 'circle-address' });
    if (!liveAddressesOf(m).length && global) out.push({ webid, addr: webid, via: 'webid' });
  }
  return out;
}

/** The targets per member, in order: one entry each, with every address they can be asked at. */
export function targetsByMember(targets) {
  const byMember = new Map();
  for (const t of targets) byMember.set(t.webid, [...(byMember.get(t.webid) ?? []), t]);
  return [...byMember.values()];
}

/**
 * Ask member after member; ONE member's addresses at the same time, so a dead one (a greeting that runs to its
 * timeout) does not hold up the living one beside it. A send that fails costs nothing.
 * @param {Array<Array<{addr: string}>>} members  as `targetsByMember` gives them
 * @param {(addr: string) => any} ask
 * @returns {Promise<number>} how many requests went out
 */
export async function askMembers(members, ask) {
  let requested = 0;
  for (const addresses of members) {
    const done = await Promise.allSettled(addresses.map(async (t) => ask(t.addr)));
    requested += done.filter((d) => d.status === 'fulfilled').length;
  }
  return requested;
}
