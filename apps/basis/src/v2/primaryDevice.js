/**
 * primaryDevice — WHICH of the person's devices others' direct messages land on (sync-policy §12, the DM half;
 * Frits 2026-09-17, option (b)).
 *
 * A direct message goes to the profile address, and on a relay that address belongs to whichever of the person's
 * devices registered it last — the always-on box, as a rule. The choice made on Mij / My data ("make this my primary
 * contact address") now also names the PRIMARY DEVICE: that device registers the profile address and the person
 * address on every relay as `primary`, the others register plainly and stand by (the relay delivers to a primary
 * socket while one lives, and falls to a standby when it is gone). Circle traffic is unchanged: it goes to the
 * primary per-circle address on the roster row, where the same tap put it.
 *
 * The choice is a PERSONAL fact of the person's device set — `{ deviceId, at }` — kept in the sealed chat vault and
 * carried to the siblings over the one sibling carry, sibling-gated like the grants lane: a device takes a claim
 * only from a proven own-device address, and a newer claim (by `at`, ties by deviceId) supersedes. A freshly
 * enrolled device asks its siblings for the current claim on connect. No choice yet → every device registers
 * plainly, as before, so nothing changes until the person taps.
 *
 * Stated, not closed: this orders the person's HONEST devices. A stolen device holds the profile key and registers
 * like any of them — nothing on a relay binds it to the choice. The window after a revoke for a card-only contact
 * (alpha plan W4) closes with a per-contact channel, not here.
 */
import { makeSiblingCarry } from './siblingCarry.js';

export const PRIMARY_DEVICE_VAULT_KEY = 'primary-device';
export const PRIMARY_DEVICE_SUBTYPES = Object.freeze({
  carry:   'primary-device-carry',
  request: 'primary-device-request',
});

/** THE POINT — the device that signs this person's spine statements (one address per persona per circle: every full
 *  device holds the circle key, so only one may sign the chained lanes). The same claim shape and carry as the primary
 *  device, its own record: the enrol claims the point alone (direct messages keep landing where they did); the person's
 *  "make this my main device" tap sets both. */
export const SPINE_POINT_VAULT_KEY = 'spine-point';
export const SPINE_POINT_SUBTYPES = Object.freeze({
  carry:   'spine-point-carry',
  request: 'spine-point-request',
});

function claimOf(o) {
  if (!o || typeof o !== 'object') return null;
  if (typeof o.deviceId !== 'string' || !o.deviceId || !Number.isFinite(o.at)) return null;
  return { deviceId: o.deviceId, at: o.at };
}
/** Does `next` supersede `cur`? Newer wins; the same moment resolves by the smaller deviceId on every replica. */
export function claimSupersedes(next, cur) {
  if (!next) return false;
  if (!cur) return true;
  if (next.at !== cur.at) return next.at > cur.at;
  return next.deviceId !== cur.deviceId && next.deviceId < cur.deviceId;
}

/**
 * Does a device told to be the main contact address (a box's ONDERLING_PRIMARY_DEVICE, set at install) claim it at
 * start? Only when nobody holds it yet, or this device already does: a person who moved it to another device in the
 * app keeps that choice across the box's restarts (ledger L773).
 * @param {{wanted: boolean, held: {deviceId: string}|null, myDeviceId: string|null}} a
 */
export function claimAtStart({ wanted, held, myDeviceId }) {
  if (!wanted) return false;
  return !held?.deviceId || held.deviceId === myDeviceId;
}

/**
 * @param {object} a
 * @param {object} a.vault             the sealed chat vault (`get`/`set`)
 * @param {string|null} a.myDeviceId   this device's id (the delegation record's); null on a device from before ids
 * @param {() => Promise<string[]>} a.siblings   the person's other proven device addresses
 * @param {(to: string, payload: object, opts?: object) => Promise<any>} a.sendToPeer   hold-forward send to a sibling
 * @param {(isMine: boolean, prev: object|null) => any} [a.onChanged]   the host re-registers on the relays with the new flag
 * @param {(claim: object|null, prev: object|null) => any} [a.onMoved]   the claim names another device (this one involved or not)
 * @param {() => number} [a.now]
 */
export function createPrimaryDeviceChoice({ vault, myDeviceId = null, siblings, sendToPeer, onChanged = null, onMoved = null, now = () => Date.now(), vaultKey = PRIMARY_DEVICE_VAULT_KEY, subtypes = PRIMARY_DEVICE_SUBTYPES } = {}) {
  // the ONE sibling carry (siblingCarry.js) for the claim and the ask; an answer to one device is a reply
  const { carry } = makeSiblingCarry({ siblings: () => siblings(), sendToPeer, onWarn: () => {} });
  if (typeof siblings !== 'function') throw new Error('primaryDevice: a `siblings` lookup is required');
  if (typeof sendToPeer !== 'function') throw new Error('primaryDevice: `sendToPeer` is required');
  let claim = null;
  let loaded = false;

  async function load() {
    if (loaded) return claim;
    loaded = true;
    try {
      const raw = await vault?.get?.(vaultKey);
      claim = claimOf(typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch { claim = null; }
    return claim;
  }
  async function store(next) {
    claim = next;
    try { await vault?.set?.(vaultKey, JSON.stringify(next)); } catch { /* the carry still runs; the next boot asks */ }
  }
  const isMine = () => !!claim && !!myDeviceId && claim.deviceId === myDeviceId;
  // `prev`: the claim this one replaced — a host can tell a device that BECAME the choice from one that always was
  // returns what `onChanged` started (a promise or nothing), so a claim can wait for it: the point's move closes its
  // circles until caught up, and a claimer that signs next (a re-key) must not sign before that has begun
  const changed = (was, prev = null) => {
    const now_ = isMine();
    let work = null;
    if (now_ !== was && typeof onChanged === 'function') { try { work = onChanged(now_, prev); } catch { /* re-registration is best-effort */ } }
    // the claim names another device than before, whether or not this one is involved
    if ((prev?.deviceId ?? null) !== (claim?.deviceId ?? null) && typeof onMoved === 'function') { try { onMoved(claim, prev); } catch { /* best-effort */ } }
    return Promise.resolve(work).catch(() => {});
  };
  const isSibling = async (fromAddr) => {
    let addrs = [];
    try { addrs = (await siblings()) ?? []; } catch { return false; }
    return addrs.includes(fromAddr);
  };
  const wire = (c) => ({ subtype: subtypes.carry, deviceId: c.deviceId, at: c.at });

  return {
    load,
    /** The current claim, or null. */
    current: () => claim,
    /** The kept claim, read from the vault first (at start nothing may have loaded it yet), or null. */
    held: () => load(),
    /** Is THIS device the primary? (null claim → false: plain registration, as before) */
    isMine,
    /** "Make this device my primary": claim it, carry it to every sibling, and re-register on the relays. */
    async claim() {
      await load();
      if (!myDeviceId) return { ok: false, reason: 'no-device-id' };
      const was = isMine();
      const prev = claim;
      const next = { deviceId: myDeviceId, at: Math.max(now(), (claim?.at ?? 0) + 1) };
      await store(next);
      // what the move starts here (the point: its circles close until caught up) has run before the claimer goes on
      await changed(was, prev);
      let attempted = 0;
      // the ONE sibling carry; a sibling that misses it follows by request
      try { attempted = (await carry(wire(next))).attempted; } catch { /* no siblings reachable now; they ask on connect */ }
      return { ok: true, claim: next, attempted };
    },
    /** A fresh device asks its siblings for the current claim. */
    async requestFromSiblings() {
      const r = await carry({ subtype: subtypes.request }, { sendOpts: { holdKey: subtypes.request }, quiet: true });
      return { attempted: r.attempted };
    },
    handlers: {
      [subtypes.carry]: async (fromAddr, payload) => {
        if (payload?.subtype !== subtypes.carry) return;
        if (!(await isSibling(fromAddr))) return;                    // only a device of mine may say who is primary
        const next = claimOf(payload);
        await load();
        if (!claimSupersedes(next, claim)) return;
        const was = isMine();
        const prev = claim;
        await store(next);
        changed(was, prev);
      },
      [subtypes.request]: async (fromAddr, payload) => {
        if (payload?.subtype !== subtypes.request) return;
        if (!(await isSibling(fromAddr))) return;
        await load();
        if (!claim) return;                                          // nothing chosen: silence, not an empty claim
        try { await sendToPeer(fromAddr, wire(claim), { guarantee: 'hold-forward' }); } catch { /* the sibling asks again */ }
      },
    },
  };
}
