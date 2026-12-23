/**
 * A circle file's bytes, carried to every member: the fan bucket (files in a circle, ruled 2026-12-22).
 *
 * `createMediaEmbed` (src/core/handlers/mediaEmbed.js) seals a picked file with the circle's seal and hands the sealed
 * text to an injected bucket (`uploadBlob` → `bucket.put(key, sealed)`); the post carries the pointer and the sealed
 * thumbnail. Until now that bucket was in memory, per session: the pointer reached the members, the bytes never did.
 *
 * This bucket keeps the sealed text on THIS device (the attachment blob store: IndexedDB on web, the filesystem on
 * the phone) and sends it ONCE to every member of the circle through the injected `fan` (the pinboard op
 * `broadcastCircleMedia`, over the one circle fan: hold-forward per member). A member's device keeps what arrives
 * (`keepFannedMedia`, wired as the `circle-media-bytes` handler), so on every device the gate reads a local copy and
 * `openBlob` and the chip work unchanged. The bytes travel beside the post, never inside it: a post is re-told and
 * caught up many times, the file once.
 *
 * What is kept and what travels is only the sealed text: the circle's seal on it, the per-member seal of the carry
 * around it in transit, the device store's own seal at rest (`sealedBlobStore`).
 *
 * The cap is a COST, not an envelope: the secure agent splits a payload too big for one envelope (peerChunking.js),
 * but every member gets a copy, and the relay holds 5 MB for one away address. At ~94 KB (~225 KB sealed) a member away for a
 * while can be sent twenty-odd files (~225 KB each, sealed) before the relay refuses the next. A larger file is the poster fetch's
 * (the bytes from the poster while both are on); this bucket refuses it rather than fan it.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { isSealed } from '@onderling/pod-client/sealing';

/** The largest FILE (before its seal and base64) a circle fans to its members: its sealed text is ~225 KB. */
export const FAN_FILE_MAX_BYTES = param({ key: 'circleMedia.fanFileMaxBytes', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 94 * 1024 });

// How much a file grows on its way into the bucket, as a post seals it (the circle's media composition, its group
// seal): 64/27, base64 three times over (measured: 100 KB became 242,852 characters). The bucket used to assume 4/3,
// so every picture the encoders made to the cap was refused at the post. fanFileFitsItsSeal.test.js holds the two
// together through the real seal path.
const SEAL_GROWTH = 64 / 27;
const SEAL_FRAMING = 2048;
/** What the sealed text of a file at the cap may weigh. */
const sealedCeiling = (maxBytes) => Math.ceil(maxBytes * SEAL_GROWTH) + SEAL_FRAMING;
/** The most sealed text one fanned file may be: what the bucket sends at most, and what a member keeps at most. */
export const FAN_SEALED_MAX_CHARS = sealedCeiling(FAN_FILE_MAX_BYTES);

/** A bucket key as uploadBlob makes them (opaque, random): nothing that could name a path. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{8,128}$/;

const PRESIGN_SCHEME = 'circle-fan://';

/**
 * The fan bucket: `put` keeps on this device and fans once; `presign` / `fetchPresigned` read the device copy (the
 * gatekeeper and `openBlob` ask for them); `delete` forgets this device's copy only.
 *
 * @param {object} a
 * @param {{put:(id:string,v:string)=>Promise<void>, get:(id:string)=>Promise<string|null>}} a.blobs  the device store
 * @param {(m:{key:string, sealed:string})=>Promise<object>} a.fan  sends the sealed text to the circle's members
 * @param {number} [a.maxBytes]  the file cap (FAN_FILE_MAX_BYTES)
 */
export function createFanMediaBucket({ blobs, fan, maxBytes = FAN_FILE_MAX_BYTES } = {}) {
  if (!blobs || typeof blobs.put !== 'function' || typeof blobs.get !== 'function') throw new Error('createFanMediaBucket: blobs {put, get} required');
  if (typeof fan !== 'function') throw new Error('createFanMediaBucket: fan required');
  return {
    maxBytes,
    async put(key, sealed) {
      if (typeof sealed !== 'string' || sealed.length > sealedCeiling(maxBytes)) {
        throw new Error(`fan bucket: the file is over the circle's file limit (${maxBytes} bytes)`);
      }
      // the first copy under a key stays: a key is random, so one already held here is a replay or a spoil, never a file
      if (await blobs.get(key)) throw new Error('fan bucket: this device already holds a file under that key');
      await blobs.put(key, sealed);
      await fan({ key, sealed });
    },
    /** Whether this device holds the key's sealed text (the composition's gate lets the local actor read it). */
    async holds(key) { return Boolean(await blobs.get(key)); },
    async presign(key) {
      const v = await blobs.get(key);
      return v ? `${PRESIGN_SCHEME}${key}` : null;   // null: the bytes have not come (yet); the chip waits
    },
    async fetchPresigned(url) {
      if (typeof url !== 'string' || !url.startsWith(PRESIGN_SCHEME)) return null;
      return blobs.get(url.slice(PRESIGN_SCHEME.length));
    },
    async delete(key) {
      // only this device's copy, and only where the store can forget one (the attachment store cannot yet): a copy that
      // stays is still only the circle's ciphertext, under the device's own seal
      if (typeof blobs.delete === 'function') await blobs.delete(key);
    },
  };
}

/**
 * A member's side: keep a fanned file's sealed text under its key. Only a sealing envelope, only under a key of the
 * shape uploadBlob makes, and only the first copy under a key; anything else is refused and kept nowhere.
 *
 * @param {object} a
 * @param {{put:Function}} a.blobs  this device's store
 * @param {number} [a.maxBytes]
 * @returns {(m:{key:string, sealed:string}) => Promise<{kept:boolean, reason?:string}>}
 */
export function keepFannedMedia({ blobs, maxBytes = FAN_FILE_MAX_BYTES } = {}) {
  return async function keep(m) {
    const key = m?.key; const sealed = m?.sealed;
    if (typeof key !== 'string' || !KEY_SHAPE.test(key)) return { kept: false, reason: 'bad-key' };
    if (!isSealed(sealed)) return { kept: false, reason: 'not-sealed' };
    if (sealed.length > sealedCeiling(maxBytes)) return { kept: false, reason: 'too-big' };
    // THE FIRST COPY STAYS: every member reads the key in the post, so a second copy under it is a member spoiling
    // someone's file (other sealed text, which the opener then fails on, for everyone), never a correction
    if (await blobs.get(key)) return { kept: false, reason: 'already-held' };
    await blobs.put(key, sealed);
    return { kept: true };
  };
}

/**
 * The `circle-media-bytes` door: a fanned file is kept only from a member of THAT circle on this device's roster (a
 * circle's broadcast arrives at the person address, which the wire authorizes against no roster). Built once, in
 * `buildInboundWiring`, for every shell.
 *
 * @param {object} a
 * @param {{put:Function}} a.blobs
 * @param {(circleId:string, addr:string)=>boolean} a.isMember
 * @param {(reason:string)=>void} [a.onRefused]
 * @returns {(fromAddr:string, payload:object)=>Promise<void>}
 */
export function makeCircleMediaPeerHandler({ blobs, isMember, onRefused = () => {}, maxBytes = FAN_FILE_MAX_BYTES } = {}) {
  const keep = keepFannedMedia({ blobs, maxBytes });
  // NOT TAKEN is said, as every peer handler says it (peerRouter's verdict): a sender not on this device's roster yet (a
  // new member, folded later), a frame that is not a fanned file, a store that threw. A copy already held is taken: the
  // file is here.
  const NOT_TAKEN = { refused: true };
  return async function circleMediaDoor(fromAddr, payload) {
    const circleId = payload?.circleId;
    // the roster's answer is AWAITED: the shells compose the agent's async isMemberOf, and a promise read as an answer is
    // truthy (every sender a member); a check that throws is a no
    let member = false;
    try { member = typeof circleId === 'string' && typeof isMember === 'function' && (await isMember(circleId, fromAddr)) === true; } catch { member = false; }
    if (!member) { onRefused('not-a-member'); return NOT_TAKEN; }
    let r;
    try { r = await keep(payload); } catch { onRefused('store-failed'); return NOT_TAKEN; }
    if (r.kept) return undefined;
    onRefused(r.reason);
    return r.reason === 'already-held' ? undefined : NOT_TAKEN;
  };
}
