/**
 * THE ADDRESSES A PERSON RETIRED ON THEIR CIRCLES' LANES, read once per run of the device list.
 *
 * The registry copy of a person's devices is their own bookkeeping, and a pod host can serve an older one (a restore
 * takes it in whole), which brings back a device they retired. A circle's membership lane holds the person's own signed
 * `address-revoke`, folded into their row as `retiredAddresses`, and that says otherwise. This reads the person's own row
 * once in each circle; when no circle lists a retired address it answers null and nothing is derived. Otherwise it
 * answers a check that names the circle where a device's address was retired.
 *
 * @param {object} io
 * @param {() => Promise<string[]>} io.circleIds              the circles the person is in
 * @param {(circleId: string) => Promise<object|null>} io.ownRowOf  the person's own roster row in that circle
 * @returns {Promise<null | ((addressIn: (circleId: string) => string) => string|null)>}
 */
export async function readLaneRetirements({ circleIds, ownRowOf }) {
  let circles = [];
  try { circles = await circleIds(); } catch { return null; }
  const retired = new Map();   // circleId → the addresses retired there
  for (const circleId of circles ?? []) {
    let row = null;
    try { row = await ownRowOf(circleId); } catch { row = null; }
    const addresses = (row?.retiredAddresses ?? []).map((r) => r?.address).filter((a) => typeof a === 'string' && a);
    if (addresses.length) retired.set(circleId, new Set(addresses));
  }
  if (!retired.size) return null;
  // addressIn(circleId): the device's address in that circle (derived by the caller, only for a circle that retired any)
  return (addressIn) => {
    for (const [circleId, addresses] of retired) if (addresses.has(addressIn(circleId))) return circleId;
    return null;
  };
}
