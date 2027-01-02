/** The live per-circle addresses on a roster row, the primary first, each once. */
export const liveAddressesOf = (row) => [...new Set([row?.circleAddress, ...(Array.isArray(row?.circleAddresses) ? row.circleAddresses : [])])]
  .filter((a) => typeof a === 'string' && a);

/**
 * catchUpTargets — WHERE A LANE'S CATCH-UP REQUEST GOES (2026-09-21).
 *
 * Every lane's reconnect kick (governance · membership · keys · tasks · chat) asks the circle's other members for
 * what this device missed, spoken as this circle's identity. Until today the kick walked `listGroupRoster`, whose
 * `addr` is the member's GLOBAL webid, so the request left for a global address — the member's device met it as a
 * stranger at its canonical door, answered the greeting canonically to a per-circle address, and the requester's
 * gate refused that answer (rightly: a canonical identity inside a circle). One refusal per join, every reconnect,
 * on every lane, logged as L110 in the share walk; and, with several devices registering the same profile address,
 * the request reached whichever of them registered last.
 *
 * The fan already resolves a member the right way (`resolveMemberAddress`: circleAddress → … → webid, the global
 * rung behind the person's address-fallback setting). This is that ladder for the pull side, from the same derived
 * roster (`listGroupMembers`: `circleAddress` + the proven `circleAddresses` set), so the two cannot drift: the
 * member's per-circle addresses; never this device's own row; the global key only when the person allows it.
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
 * @param {string|null} [a.ownDevicesExcept]     this device's own address here: when given, this person's OTHER devices
 *   in the circle (the other proven addresses on their own row) are targets too, first and marked `own: true`
 * @returns {Promise<Array<{webid: string, addr: string, via: 'circle-address'|'webid', own?: true}>>}
 */
export async function catchUpTargets({ callSkill, circleId, selfWebid = null, allowGlobal = null, ownDevicesExcept = null } = {}) {
  if (typeof callSkill !== 'function' || typeof circleId !== 'string' || !circleId) return [];
  let rows = [];
  try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { return []; }
  let global = false;
  try { global = typeof allowGlobal === 'function' && allowGlobal() === true; } catch { global = false; }
  const out = []; const seen = new Set();
  if (typeof ownDevicesExcept === 'string' && ownDevicesExcept && selfWebid) {
    const mine = (Array.isArray(rows) ? rows : []).find((m) => (m?.webid ?? m?.addr ?? m?.ref) === selfWebid);
    for (const a of liveAddressesOf(mine)) if (a !== ownDevicesExcept) out.push({ webid: selfWebid, addr: a, via: 'circle-address', own: true });
  }
  for (const m of Array.isArray(rows) ? rows : []) {
    const webid = m?.webid ?? m?.addr ?? m?.ref ?? null;
    if (typeof webid !== 'string' || !webid || webid === selfWebid || seen.has(webid)) continue;
    seen.add(webid);
    const addrs = liveAddressesOf(m);
    for (const addr of addrs) out.push({ webid, addr, via: 'circle-address' });
    if (!addrs.length && global) out.push({ webid, addr: webid, via: 'webid' });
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
