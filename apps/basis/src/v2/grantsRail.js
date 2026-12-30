/**
 * grantsRail — connection grants ride THE RAIL between a person's OWN devices (V1 closing wave, row 1).
 *
 * A connection/grant is a property of the PERSON, not of the device it was paired on. Grant and
 * revoke statements ride the device log's grants lane — reusing everything the circle riders proved
 * (the declared-kind gate, verify-on-ingest, the live fan, the pull-all catch-up) with ONE change:
 * the lane's trust base is not a circle roster but the owner's own device set. A statement binds
 * when its author key is provably one of the owner's devices:
 *
 *   • never the PROFILE key itself (the chat identity every device of the profile derives from the
 *     same seed): a revoked device keeps it, so it binds nothing here;
 *   • a device's DELEGATION key (minted at enrolment, or by the first device at its first boot),
 *     proven by the root-signed delegation record the statement carries: the record's pubKey is the author, the root signature verifies, and the
 *     signing root's fingerprint is THIS device's own root fingerprint (the "same person" tag both
 *     custody modes hold) — so a sibling verifies without the owner's (pod-synced, possibly
 *     absent) registry. The registry is consulted only for the deny-wins tombstone: a record
 *     marked `revoked: true` there stops binding, whatever it carries.
 *
 * The lane is scope-keyed on ONE constant (`own-devices`) where a circle rail carries a circleId —
 * the mechanics (serialised append/ingest, chaining, fork detection) are unchanged.
 */
import { verifyDeviceDelegation, ownerRootFingerprint } from '@onderling/core';
import { entryKindRegistryFromManifests } from '@onderling/item-store';
import { makeCircleEntryRail } from './circleEntryRail.js';
import { grantsManifest, GRANTS_LANE, OWN_DEVICES_SCOPE } from './grantsManifest.js';
import { makeGovernanceCatchUp } from './governanceCatchUp.js';
import { makeSiblingCarry } from './siblingCarry.js';
import { NOT_TAKEN } from '../core/handlers/peerRouter.js';   // a verdict the receive record reads: not taken, so a repeat is handed on again

export { GRANTS_LANE, OWN_DEVICES_SCOPE };

/** The statement kinds the grants lane carries — DERIVED from the manifest's declared appends. */
export const GRANTS_RAIL_KINDS = entryKindRegistryFromManifests(grantsManifest).kindsFor(GRANTS_LANE);

/** The wire subtypes for the grants lane's fan + catch-up (the circle riders' sibling pair). */
export const GRANTS_BROADCAST = 'device-grants-broadcast';
export const GRANTS_CATCHUP_SUBTYPES = Object.freeze({
  request: 'device-grants-catchup-request',
  batch:   'device-grants-catchup-batch',
});

/**
 * The grants lane's key↔owner binding — the device-set trust base described above.
 *
 * @param {object} a
 * @param {string} a.selfPubKey  the profile's chat pubKey (the one ref this lane admits; as an author it is refused)
 * @param {string|null} [a.authorityFingerprint]  the fingerprint of the persona's AUTHORITY that signs this person's
 *   delegation records (root custody derives it; delegation custody reads it off its own record's `by`) — never the
 *   owner root's, which stays on the device. Absent → carried records cannot bind (registry only).
 * @param {(() => Promise<object>|object)|null} [a.lookupDelegations]  the owner's `{[deviceId]: record}`
 *   delegation map (best-effort; the registry). Source of the deny-wins tombstone and the no-record fallback.
 *   THE FLOOR IS GONE (2026-09-16, binding-levels §10.5 step 4): a statement signed with the shared PROFILE key —
 *   the one signature every device of the person holds forever, a revoked one too — never binds here. It used to,
 *   on an unenrolled first device, until the first revoke ceremony closed the floor; the first device now mints
 *   its own root-signed delegation at first boot, so there is no device left that could only sign that way.
 * @param {((record: object) => Promise<void>|void)|null} [a.learnDelegation]  called with a CARRIED
 *   record that just bound (root-signed by THIS owner, not tombstoned) and that the registry does not
 *   hold. A device's registry is local until a pod mirrors it, so the first device never saw the
 *   ceremony that enrolled the second — and My data, which lists the registry, showed no device to
 *   revoke (the box, 2026-09-14). The record proves itself; keeping it is bookkeeping, best-effort.
 */
export function deviceSetBindingVerifier({ selfPubKey, authorityFingerprint = null, lookupDelegations = null, learnDelegation = null } = {}) {
  if (typeof selfPubKey !== 'string' || !selfPubKey) {
    throw new Error('deviceSetBindingVerifier: selfPubKey required');
  }
  const delegations = async () => {
    try { return (await lookupDelegations?.()) ?? {}; } catch { return {}; }
  };
  return async ({ author, ref, payload }) => {
    // One person on this lane: every statement's ref IS the profile.
    if (ref !== selfPubKey) return false;
    // The profile key itself never binds: every device of the person holds it, a revoked one too. Only a
    // root-signed DEVICE delegation speaks on this lane (the floor that once admitted it is gone, 2026-09-16).
    if (author === selfPubKey) return false;

    const map = await delegations();
    // The carried record: root-signed, self-certifying against this device's own root fingerprint.
    const rec = payload?.delegation;
    if (rec && typeof rec === 'object' && rec.pubKey === author && verifyDeviceDelegation(rec)) {
      if (map[rec.deviceId]?.revoked === true) return false;   // deny wins — the tombstone refuses
      if (authorityFingerprint && ownerRootFingerprint(rec.by) === authorityFingerprint) {
        if (!map[rec.deviceId] && typeof learnDelegation === 'function') {
          try { await learnDelegation(rec); } catch { /* the statement binds either way */ }
        }
        return true;
      }
    }
    // No usable carried record: the registry's own record for this key (already owner-scoped).
    for (const r of Object.values(map)) {
      if (r && r.pubKey === author && r.revoked !== true && verifyDeviceDelegation(r)) return true;
    }
    return false;
  };
}

/**
 * Build the grants rail over the device log. Mirrors `makeMembershipRail`, with a CONSTANT signer
 * (the device-derivation identity — the delegation key, minted at enrolment or at first boot; formerly the profile key on an unenrolled
 * first device) and the device-set binding verifier.
 *
 * @param {object} a
 * @param {object} a.eventLog  the device log
 * @param {() => Promise<{identity: object, ref: string}>} a.signerFor  resolves the device signer
 * @param {Function} a.verifyBinding  `deviceSetBindingVerifier(...)`
 */
export function makeGrantsRail({ eventLog, signerFor, verifyBinding, mayChain = null }) {
  return makeCircleEntryRail({
    mayChain,
    eventLog,
    signerFor,
    entryKind: GRANTS_LANE,
    declaredKinds: GRANTS_RAIL_KINDS,
    verifyBinding,
  });
}

/**
 * Peer handler for `device-grants-broadcast` → the rail's full ingest gate (verify + declared kind
 * + device-set binding) before a fanned statement lands on this device's log. Signed-only.
 */
export function makeGrantsPeerHandler({ rail, onChange = null, scope = OWN_DEVICES_SCOPE } = {}) {
  if (!rail) throw new Error('makeGrantsPeerHandler: a grants rail is required');
  return async function onDeviceGrants(_fromPeerAddr, payload) {
    if (!payload || payload.subtype !== GRANTS_BROADCAST) return NOT_TAKEN;
    // each self's grants ride its own lane: a statement for another self's lane is not this handler's
    if ((payload.scope ?? OWN_DEVICES_SCOPE) !== scope) return NOT_TAKEN;
    const statement = payload.event;
    if (!statement?.body || !statement?.sig) return NOT_TAKEN;
    try {
      const res = await rail.ingest(scope, statement);
      if (res?.ok && typeof onChange === 'function') { try { await onChange(); } catch { /* best-effort */ } }
      return res?.ok ? undefined : NOT_TAKEN;
    } catch { return NOT_TAKEN; /* ingest is best-effort — never throw on a peer message */ }
  };
}

/**
 * The addresses of MY OTHER devices — the proven per-circle address set my OWN roster rows carry
 * (add-a-device's boot re-announce puts every enrolled device's address in every roster's set),
 * minus this device's own addresses. This is deliberately not a new address class: a sibling is
 * reached exactly where a circle peer would reach it. A circle-less person's devices have no live
 * fan target — restore-time is the designed floor there.
 *
 * @param {object} a
 * @param {Function} a.callSkill
 * @param {string} a.selfPubKey  the profile's chat pubKey (my roster rows' webid)
 * @param {(circleId: string) => string|null} a.circleAddressFor  this device's own per-circle address
 * @param {(address: string) => boolean} [a.isOwnAddress]  every address this device holds a key for (never a sibling)
 * @returns {Promise<string[]>} deduped sibling addresses
 */
export async function siblingDeviceAddresses(a) {
  return (await siblingDevices(a)).map((d) => d.address);
}

/**
 * The same sibling set WITH the circle each address was proven in — the circle a device speaks to
 * that sibling in. A sibling is reached at its per-circle address, and the sender speaks as ITS OWN
 * address in that same circle: that is the one identity the sibling's roster (and its sender gate)
 * already vouches for. Speaking as the profile key instead — what every own-device send did until
 * 2026-09-14 — has two failures the revoke walk found: every device of the person holds that key, so a
 * revoked device kept speaking as one of them; and on a relay the profile address belongs to whichever
 * device registered it last, so a greeting answered to it landed on the wrong device (as often as not
 * the sender's own sibling) while the send waited out its timeout and was held.
 *
 * One entry per address (the first circle it is seen in wins); a sibling shared in several circles is
 * still one device.
 *
 * @returns {Promise<Array<{address: string, circleId: string}>>}
 */
export async function siblingDevices({ callSkill, selfPubKey, circleAddressFor, circleIds = null, isOwnAddress = null }) {
  const out = new Map();
  let circles = [];
  // The circles to walk: the caller's list when it has a fuller one (the registry's memberships beside the
  // item store's — a founder restored from the recovery file has the former and not yet the latter, and
  // was blind to her own devices in the circle she made until 2026-09-14), else the item store's.
  try {
    circles = typeof circleIds === 'function' ? ((await circleIds()) ?? []) : ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []);
  } catch { return []; }
  for (const c of circles) {
    // `listMyCircles` answers plain circle-id strings on this composition; other hosts answer rows.
    const circleId = typeof c === 'string' ? c : (c?.groupId ?? c?.id);
    if (typeof circleId !== 'string' || !circleId) continue;
    let members = [];
    try { members = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { continue; }
    const mine = members.find((m) => m && (m.webid ?? m.addr ?? m.ref) === selfPubKey);
    if (!mine) continue;
    let own = null;
    try { own = circleAddressFor?.(circleId) ?? null; } catch { own = null; }
    const set = [
      ...(Array.isArray(mine.circleAddresses) ? mine.circleAddresses : []),
      ...(typeof mine.circleAddress === 'string' && mine.circleAddress ? [mine.circleAddress] : []),
    ];
    for (const addr of set) {
      // …and never an address THIS device holds a key for (one the row still lists that `circleAddressFor` does not name
      // here — rotated, or not bound yet): sent to, it came back to this device and was refused as a stranger's
      const mineHere = typeof isOwnAddress === 'function' && isOwnAddress(addr);
      if (typeof addr === 'string' && addr && addr !== own && addr !== selfPubKey && !mineHere && !out.has(addr)) out.set(addr, { address: addr, circleId });
    }
  }
  return [...out.values()];
}

/**
 * The live fan: hand a freshly appended grant statement to every sibling device (hold-forward,
 * like every durable fan — an offline sibling gets it on reconnect). Best-effort and REPORTING:
 * catch-up reconciles a miss either way, but the log says when it will have to.
 */
export function makeGrantsFan({ siblings, sendToPeer, scope = OWN_DEVICES_SCOPE }) {
  // One caller of the ONE sibling carry (siblingCarry.js) — this lane no longer loops over the set itself.
  const { carry } = makeSiblingCarry({ siblings, sendToPeer, onWarn: (m) => console.warn(m.replace('[sibling-carry]', '[grants-lane]')) });
  return async function fanGrantStatement(statement) {
    // a persona's lane names itself on the wire, so the sibling lands it on that self's rail (the general one says nothing)
    const r = await carry({ subtype: GRANTS_BROADCAST, event: statement, ...(scope !== OWN_DEVICES_SCOPE ? { scope } : {}) });
    return { attempted: r.attempted };
  };
}

/**
 * Pull-all catch-up for the grants lane — the same lane-parametrized mechanism the membership lane
 * reuses (`makeGovernanceCatchUp`), pointed at the sibling set instead of circle rosters. Serving
 * defaults to the SIBLING CHECK: the requester must present a known own-device address — grant
 * metadata is the owner's business, not a circle's.
 *
 * @returns the catch-up trio plus `requestFromSiblings()` — the boot/reconnect kick.
 */
export function makeGrantsCatchUp({ rail, sendToPeer, siblings, selfPubKey, onChange = null, mayServe = null, scope = OWN_DEVICES_SCOPE } = {}) {
  // The profile key is NOT a sibling: every device of the person holds it, a revoked one included.
  // Only a proven per-circle address on the person's own row is one of their devices (2026-09-14).
  const serve = mayServe ?? (async (fromPeerAddr) => {
    try { return ((await siblings()) ?? []).includes(fromPeerAddr); } catch { return false; }
  });
  const inner = makeGovernanceCatchUp({
    rail, sendToPeer, onChange, subtypes: GRANTS_CATCHUP_SUBTYPES,
    mayServe: (fromPeerAddr) => serve(fromPeerAddr),
  });
  return {
    onRequest: inner.onRequest,
    onBatch:   inner.onBatch,
    subtypes:  inner.subtypes,
    /** Ask every sibling for the grants lane. Any ONE complete answer suffices (idempotent ingest). */
    async requestFromSiblings() {
      let addrs = [];
      try { addrs = (await siblings()) ?? []; } catch { return { requested: 0 }; }
      let requested = 0;
      for (const addr of addrs) {
        try { await inner.requestFrom(addr, scope); requested += 1; } catch { /* next sibling */ }
      }
      return { requested };
    },
  };
}
