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
 * while can be sent twenty-odd files (~225 KB each, sealed) before the relay refuses the next. A larger file, up to the
 * asked limit (5 MB), goes to the circle's BOX members alone (`boxes`: the device that is on all along keeps it and answers
 * a member's ask, Frits 2026-12-29), never to every member; the others ask for it (the poster, then the box) when they
 * tap it. With no box in the circle it stays on the poster's device.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { isSealed } from '@onderling/pod-client/sealing';
import { matchesSealedDigest, sealedDigest, SEALED_DIGEST_SHAPE } from '@onderling/blob-gateway';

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

/**
 * The largest file a device keeps as the ANSWER TO ITS OWN ASK (a file over the fan's cap stays on the poster's device;
 * a member who taps its chip asks the poster, or the box, for it). The secure agent splits it into chunks and the
 * reassembler holds no more than this for one payload.
 */
export const ASKED_FILE_MAX_BYTES = param({ key: 'circleMedia.askedFileMaxBytes', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 5 * 1024 * 1024 });

/**
 * The most the BOX keeps of circle files on its disk, all its circles together (sealed at rest, as the folder weighs
 * them). Every member may send the box files, so without a total one member could fill its disk; over it, the oldest
 * kept file goes first (createFileBlobStore): it is still on the device of the member who posted it.
 */
export const BOX_CIRCLE_FILES_MAX_BYTES = param({ key: 'circleMedia.boxKeptMaxBytes', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1024 * 1024 * 1024 });

/**
 * The files THIS DEVICE asked for, per device store: (circle, key) as circleFileId names them, to a map from the digest
 * a post's line names (`enc.digest`, the sealed text's) to the members asked for it. A file over the fan's cap is kept
 * only when it is asked for by its digest and comes from a member asked; while a key is asked for, a copy that matches
 * none of its digests is refused, so a member who holds the key (every reader of the post does, and the box) cannot
 * answer with other sealed text and the ask stays open for the right copy. An ask is spent when its copy is kept.
 */
const asksByStore = new WeakMap();
const asksOf = (deviceBlobs) => { let m = asksByStore.get(deviceBlobs); if (!m) asksByStore.set(deviceBlobs, (m = new Map())); return m; };


/**
 * The most the secure agent's reassembler holds for one chunked transfer: the answer that carries a file at the asked
 * limit (its sealed text and the answer's few fields). realAgent hands it to every shell's agent.
 */
export const CHUNK_TRANSFER_MAX_CHARS = sealedCeiling(ASKED_FILE_MAX_BYTES) + 64 * 1024;

/** A bucket key as uploadBlob makes them (opaque, random): nothing that could name a path. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{8,128}$/;

/**
 * WHERE A CIRCLE'S FILE IS KEPT on this device: the circle with the key, so a copy held for one circle is never found,
 * kept over or answered for another (a member of circle A asking for a key held for circle B gets nothing). The circle
 * goes in as base64url with its length in front, so no two (circle, key) pairs share a name; only [A-Za-z0-9_-].
 * Null for a circle or key that is not one.
 */
export function circleFileId(circleId, key) {
  if (typeof circleId !== 'string' || !circleId || typeof key !== 'string' || !KEY_SHAPE.test(key)) return null;
  let bin = '';
  for (const b of new TextEncoder().encode(circleId)) bin += String.fromCharCode(b);
  const c = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${c.length}_${c}_${key}`;
}

/**
 * This device's store, seen through one circle: its files by (key, digest). The first copy under a key is kept under
 * the key's own name (circleFileId); a copy with other sealed text under the same key is kept BESIDE it, under a name
 * made from the key and its digest, never over it. Every reader of a post holds its key, so a member can post a second
 * line naming the key with the digest of other text: with one copy per key, a tap on either post swapped the other's
 * copy out. Now a read names the digest its line carries, and each line finds its own copy, or none.
 */
function circleFiles(blobs, circleId) {
  const id = (key) => { const v = circleFileId(circleId, key); if (!v) throw new Error('circle files: not a circle and key'); return v; };
  // a fixed-length name of [a-z0-9_] for (key, digest): no store truncates it or reads it as a path
  const besideId = (key, digest) => `d_${sealedDigest(`${id(key)}\u0000${digest}`).slice('sha256:'.length)}`;
  const named = async (name, digest) => { const v = await blobs.get(name); return matchesSealedDigest(v, digest) ? v : null; };
  return {
    /** The first copy under the key, whatever its digest (a read whose line names none). */
    first: (key) => blobs.get(id(key)),
    /** The copy the digest names, or null. */
    async get(key, digest) { return (await named(id(key), digest)) ?? named(besideId(key, digest), digest); },
    /** Keeps the sealed text under its own digest: false when that copy is here already. Nothing is ever put over. */
    async keep(key, sealed) {
      const digest = sealedDigest(sealed);
      const first = await blobs.get(id(key));
      if (matchesSealedDigest(first, digest) || await named(besideId(key, digest), digest)) return false;
      await blobs.put(first ? besideId(key, digest) : id(key), sealed);
      return true;
    },
    /** Forgets the copy the digest names (without one, the first copy). */
    delete: typeof blobs.delete === 'function' ? async (key, digest = null) => {
      if (!SEALED_DIGEST_SHAPE.test(String(digest ?? ''))) { await blobs.delete(id(key)); return; }
      if (matchesSealedDigest(await blobs.get(id(key)), digest)) await blobs.delete(id(key));
      await blobs.delete(besideId(key, digest));
    } : null,
  };
}

const PRESIGN_SCHEME = 'circle-fan://';

/**
 * The fan bucket: `put` keeps on this device and fans once; `presign` / `fetchPresigned` read the device copy (the
 * gatekeeper and `openBlob` ask for them); `delete` forgets this device's copy only.
 *
 * @param {object} a
 * @param {{put:(id:string,v:string)=>Promise<void>, get:(id:string)=>Promise<string|null>}} a.blobs  the device store
 * @param {string} a.circleId  the circle this bucket is for: its files are kept with it (circleFileId)
 * @param {(m:{key:string, sealed:string, to?:string[]})=>Promise<object>} a.fan  sends the sealed text to the circle's
 *   members; with `to`, to those members alone (the fan op's `to`)
 * @param {() => Promise<string[]>} [a.boxes]  the circle's box members (`circleBoxesOf`): a file over the fan's cap goes
 *   to them alone; without them it stays on this device
 * @param {number} [a.maxBytes]  the file cap (FAN_FILE_MAX_BYTES)
 */
export function createFanMediaBucket({ blobs: deviceBlobs, circleId, fan, boxes = null, maxBytes = FAN_FILE_MAX_BYTES, askedMaxBytes = ASKED_FILE_MAX_BYTES } = {}) {
  if (!deviceBlobs || typeof deviceBlobs.put !== 'function' || typeof deviceBlobs.get !== 'function') throw new Error('createFanMediaBucket: blobs {put, get} required');
  if (typeof circleId !== 'string' || !circleId) throw new Error('createFanMediaBucket: circleId required (a file is kept with its circle)');
  if (typeof fan !== 'function') throw new Error('createFanMediaBucket: fan required');
  const blobs = circleFiles(deviceBlobs, circleId);
  // a digest names one copy; none, the first copy under the key (a reader that hands on no digest)
  const copyOf = async (key, digest) => {
    if (!KEY_SHAPE.test(String(key ?? ''))) return null;
    if (digest == null) return blobs.first(key);
    return SEALED_DIGEST_SHAPE.test(String(digest)) ? blobs.get(key, digest) : null;
  };
  return {
    maxBytes,
    askedMaxBytes,
    async put(key, sealed) {
      if (typeof sealed !== 'string' || sealed.length > sealedCeiling(askedMaxBytes)) {
        // the code is what a person's line is read from (`mediaErrorText`); the message is for the log
        throw Object.assign(new Error(`fan bucket: the file is over the limit of a file in a circle (${askedMaxBytes} bytes)`), { code: 'FILE_OVER_CAP' });
      }
      // the first copy under a key stays: a key is random, so one already held here is a replay or a spoil, never a file
      if (await blobs.first(key)) throw new Error('fan bucket: this device already holds a file under that key');
      await blobs.keep(key, sealed);
      // over the fan's cap: to the circle's box alone (it is on all along and answers an ask), never to every member;
      // the post carries its chip, and a member asks this device or the box for the bytes. No box: kept here only.
      if (sealed.length > sealedCeiling(maxBytes)) {
        let to = [];
        try { to = typeof boxes === 'function' ? ((await boxes()) ?? []).filter((r) => typeof r === 'string' && r) : []; } catch { to = []; }
        if (to.length) await fan({ key, sealed, to });
        return;
      }
      await fan({ key, sealed });
    },
    /** This device asks `askedRefs` (the member who posted it, then the circle's box) for the key's file in this circle,
     *  as the post's line names it (`digest`): the one answer over the fan's cap the member door keeps, and only from a
     *  member asked; any answer only when it matches the digest. Each ask adds to the ones already noted for the key; an
     *  ask that names nobody, or no digest, is not noted. */
    expect(key, askedRefs, digest) {
      const id = circleFileId(circleId, key);
      const refs = (Array.isArray(askedRefs) ? askedRefs : [askedRefs]).filter((r) => typeof r === 'string' && r);
      // an ask names the file by the line's digest: without one there is nothing to check an answer against
      if (!id || refs.length === 0 || typeof digest !== 'string' || !SEALED_DIGEST_SHAPE.test(digest)) return;
      const asks = asksOf(deviceBlobs);
      const byDigest = asks.get(id) ?? new Map();
      byDigest.set(digest, new Set([...(byDigest.get(digest) ?? []), ...refs]));
      asks.set(id, byDigest);
    },
    /** Whether this device holds the copy the digest names (without one: any first copy under the key); the
     *  composition's gate lets the local actor read it. */
    async holds(key, digest = null) { return Boolean(await copyOf(key, digest)); },
    // the gate hands on the line's digest (openBlob → gate → presign): the url names the copy, so the read gets it
    async presign(key, { digest = null } = {}) {
      return (await copyOf(key, digest)) ? `${PRESIGN_SCHEME}${key}${digest ? `?${digest}` : ''}` : null;   // null: the bytes have not come (yet); the chip waits
    },
    async fetchPresigned(url) {
      if (typeof url !== 'string' || !url.startsWith(PRESIGN_SCHEME)) return null;
      const [key, digest = null] = url.slice(PRESIGN_SCHEME.length).split('?');
      return copyOf(key, digest);
    },
    async delete(key, digest = null) {
      // only this device's copy, and only where the store can forget one (the attachment store cannot yet): a copy that
      // stays is still only the circle's ciphertext, under the device's own seal
      if (typeof blobs.delete === 'function' && KEY_SHAPE.test(String(key ?? ''))) await blobs.delete(key, digest);
    },
  };
}

/**
 * A member's side: keep a fanned file's sealed text under its key and digest, with the circle it came in (circleFiles).
 * Only a sealing envelope, only under a key of the shape uploadBlob makes, never over another copy, and, for a file
 * this device asked for, only the copy the post's digest names; anything else is refused and kept nowhere.
 *
 * @param {object} a
 * @param {{put:Function}} a.blobs  this device's store
 * @param {boolean} [a.keepsOverCap]  THE BOX: a file over the fan's cap is kept unasked too, up to the asked limit (the
 *   poster's bucket sends one to the circle's box members alone, so the box can give it while the poster is away)
 * @param {number} [a.maxBytes]
 * @returns {(m:{key:string, sealed:string}, o?:{senderRef?: () => Promise<string|null>}) => Promise<{kept:boolean, reason?:string}>}
 *   `senderRef`: who sent it, as a member ref (asked only for a file over the fan's cap)
 */
export function keepFannedMedia({ blobs: deviceBlobs, keepsOverCap = false, maxBytes = FAN_FILE_MAX_BYTES, askedMaxBytes = ASKED_FILE_MAX_BYTES } = {}) {
  return async function keep(m, { senderRef } = {}) {
    const key = m?.key; const sealed = m?.sealed;
    if (typeof key !== 'string' || !KEY_SHAPE.test(key)) return { kept: false, reason: 'bad-key' };
    if (typeof m?.circleId !== 'string' || !m.circleId) return { kept: false, reason: 'no-circle' };
    const blobs = circleFiles(deviceBlobs, m.circleId);   // kept with THAT circle, each copy by its digest
    if (!isSealed(sealed)) return { kept: false, reason: 'not-sealed' };
    // the asks for this key, by the digest each names; the one this copy answers, if any
    const asked = circleFileId(m.circleId, key);
    const asksForKey = asksOf(deviceBlobs).get(asked) ?? null;
    const digest = sealedDigest(sealed);
    const refs = asksForKey?.get(digest) ?? null;
    // AN ASKED KEY TAKES ONLY A COPY A LINE NAMES: other sealed text is refused while the key is asked for, and the ask
    // stays open for the right one (a member, the box: anyone asked could answer first)
    if (asksForKey?.size && !refs) return { kept: false, reason: 'wrong-digest' };
    // over the fan's cap only as the answer to this device's own ask, for that circle, up to the asked limit; the box
    // (keepsOverCap) keeps one unasked too, up to the same limit, as it keeps a fanned file under the cap (beside any
    // other copy under the key, never over it)
    const big = sealed.length > sealedCeiling(maxBytes);
    if (big) {
      if (sealed.length > sealedCeiling(askedMaxBytes)) return { kept: false, reason: 'too-big' };
      if (!refs && !keepsOverCap) return { kept: false, reason: 'too-big' };
    }
    if (big && refs) {
      let from = null;
      try { from = typeof senderRef === 'function' ? await senderRef() : null; } catch { from = null; }
      if (!refs.has(from)) return { kept: false, reason: 'not-asked-of' };
    }
    // EACH COPY UNDER ITS OWN DIGEST, NEVER OVER ANOTHER (circleFiles): an unasked copy is kept as it came (the door does
    // not see the post) and opens only for a line that names its digest, so a wrong one opens nothing and blocks nothing:
    // the right copy, fanned or asked for, is kept beside it. The same text again is already here.
    if (!(await blobs.keep(key, sealed))) return { kept: false, reason: 'already-held' };
    if (refs) { asksForKey.delete(digest); if (!asksForKey.size) asksOf(deviceBlobs).delete(asked); }   // the ask is spent: the file is here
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
 * @param {(circleId:string, addr:string)=>Promise<string|null>} [a.memberRefOf]  the sender as a member ref (a file over the fan's cap is kept only from the member asked)
 * @param {boolean} [a.keepsOverCap]  the box: keeps a file over the fan's cap unasked (keepFannedMedia)
 * @param {(reason:string)=>void} [a.onRefused]
 * @returns {(fromAddr:string, payload:object)=>Promise<void>}
 */
export function makeCircleMediaPeerHandler({ blobs, isMember, memberRefOf, keepsOverCap = false, onRefused = () => {}, maxBytes = FAN_FILE_MAX_BYTES, askedMaxBytes = ASKED_FILE_MAX_BYTES } = {}) {
  const keep = keepFannedMedia({ blobs, keepsOverCap, maxBytes, askedMaxBytes });
  // NOT TAKEN is said, as every peer handler says it (peerRouter's verdict): a sender not on this device's roster yet (a
  // new member, folded later), a frame that is not a fanned file, a store that threw. A copy already held is taken: the
  // file is here.
  const NOT_TAKEN = { refused: true };
  return async function circleMediaDoor(fromAddr, payload) {
    const circleId = payload?.circleId;
    // the roster's answer is AWAITED: the shells compose the agent's async member check, and a promise read as an answer is
    // truthy (every sender a member); a check that throws is a no
    let member = false;
    try { member = typeof circleId === 'string' && typeof isMember === 'function' && (await isMember(circleId, fromAddr)) === true; } catch { member = false; }
    if (!member) { onRefused('not-a-member'); return NOT_TAKEN; }
    let r;
    try { r = await keep(payload, { senderRef: async () => (typeof memberRefOf === 'function' ? memberRefOf(circleId, fromAddr) : null) }); } catch { onRefused('store-failed'); return NOT_TAKEN; }
    if (r.kept) return undefined;
    onRefused(r.reason);
    return r.reason === 'already-held' ? undefined : NOT_TAKEN;
  };
}

/** How often the poster's device answers ONE asker for ONE file: a member cannot make a phone send it in a loop. */
export const CIRCLE_MEDIA_ANSWER_EVERY_MS = param({ key: 'circleMedia.answerEveryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 * 60 * 1000 });

/**
 * THE POSTER'S SIDE OF AN ASK (`circle-media-request`): a member whose device missed a fanned file asks the member who
 * posted it. Answered with the sealed bytes, to the asker ALONE (`to`), only to a member on this device's roster, only
 * for a file this device holds AS THE ASK'S DIGEST NAMES IT (another copy under the key is never sent, and the ask
 * changes nothing this device holds), and one
 * asker once per key per `everyMs`. The answer is the ordinary fan frame
 * (`circle-media-bytes`), so the asker's own door keeps it as any fanned file.
 *
 * @param {object} o
 * @param {{get: Function}} o.blobs                       this device's sealed attachment store
 * @param {(circleId: string, addr: string) => Promise<string|null>} o.memberRefOf  the asker's member ref, or null
 * @param {(a: {circleId: string, key: string, sealed: string, to: string[]}) => Promise<*>} o.answer
 * @returns {(fromAddr: string, payload: object) => Promise<undefined|{refused: true}>}
 */
export function makeCircleMediaRequestHandler({ blobs, memberRefOf, answer, onRefused = () => {}, everyMs = CIRCLE_MEDIA_ANSWER_EVERY_MS, now = () => Date.now() } = {}) {
  const NOT_TAKEN = { refused: true };
  const lastAnswer = new Map();   // `${asker}\u0000${key}` → when it was last answered
  return async function circleMediaRequestDoor(fromAddr, payload) {
    const circleId = payload?.circleId; const key = payload?.key;
    let asker = null;
    try { asker = typeof circleId === 'string' && typeof memberRefOf === 'function' ? await memberRefOf(circleId, fromAddr) : null; } catch { asker = null; }
    if (typeof asker !== 'string' || !asker) { onRefused('not-a-member'); return NOT_TAKEN; }
    if (typeof key !== 'string' || !KEY_SHAPE.test(key)) { onRefused('bad-key'); return undefined; }
    // the ask names the file by the post's digest: without one nothing could tell the right copy from another
    const digest = payload?.digest;
    if (typeof digest !== 'string' || !SEALED_DIGEST_SHAPE.test(digest)) { onRefused('no-digest'); return undefined; }
    // only a copy held for THE CIRCLE ASKED: a member of one circle is never handed a file this device keeps for another
    const files = circleFiles(blobs, circleId);
    // ONLY THE COPY THE ASK NAMES (circleFiles keeps each copy by its digest): another copy held under the key (a member
    // fanned other sealed text first) is never handed on, and the right copy, kept beside it, is. Nothing the asker says
    // changes what this device holds or expects.
    let sealed = null; let other = null;
    try { sealed = await files.get(key, digest); } catch { sealed = null; }
    if (typeof sealed !== 'string' || !sealed) {
      try { other = await files.first(key); } catch { other = null; }
      onRefused(other ? 'wrong-held' : 'not-held'); return undefined;
    }
    const slot = `${asker}\u0000${circleId}\u0000${key}`;
    const t = now();
    // bounded: an answer older than the window holds nothing back any more, so it is forgotten
    for (const [k, at] of lastAnswer) if (t - at >= everyMs) lastAnswer.delete(k);
    if (lastAnswer.has(slot) && t - lastAnswer.get(slot) < everyMs) { onRefused('asked-too-soon'); return undefined; }
    lastAnswer.set(slot, t);
    try { await answer({ circleId, key, sealed, to: [asker] }); } catch { lastAnswer.delete(slot); onRefused('answer-failed'); }
    return undefined;
  };
}

/**
 * THE CIRCLE'S BOX MEMBERS, as member refs: the rows the roster fold PROVED a function (`provenKind: 'function'`, the
 * admitting admin's word: deriveRoster.js), never a row's own `kind`, which any member may say of itself. The box keeps
 * a circle's files and answers a member's ask (decision 2026-12-23), so a tap the poster does not answer asks them too.
 * `except`: refs not to ask (the poster, already asked; this device's own self). An answer is kept only when it matches
 * the post's digest, so the proof decides whom a tap bothers, not what it keeps.
 * @param {Array<{webid?: string, id?: string, provenKind?: string}>|null} members  the circle's roster rows
 * @returns {string[]}
 */
export function circleBoxRefs(members, { except = [] } = {}) {
  const skip = new Set((Array.isArray(except) ? except : [except]).filter(Boolean));
  const refs = [];
  for (const m of Array.isArray(members) ? members : []) {
    const ref = m?.webid ?? m?.id ?? null;
    if (m?.provenKind === 'function' && typeof ref === 'string' && ref && !skip.has(ref) && !refs.includes(ref)) refs.push(ref);
  }
  return refs;
}

/**
 * THE CIRCLE'S BOX MEMBERS, read from its roster at the waist (`listGroupMembers`): the refs a tap asks after the poster,
 * and the ones a file over the fan's cap is sent to. An empty list when the roster cannot be read.
 * @param {{callSkill: Function, circleId: string, except?: string[]}} o
 * @returns {Promise<string[]>}
 */
export async function circleBoxesOf({ callSkill, circleId, except = [] }) {
  let members = null;
  try { members = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? null; } catch { members = null; }
  return circleBoxRefs(members, { except });
}

/**
 * Whether a post's manifest line names its file's digest (`enc.digest`): a line without one is from before this version,
 * and nothing can be asked for or opened by it.
 */
export function lineNamesItsFile(line) {
  return typeof line?.enc?.digest === 'string' && SEALED_DIGEST_SHAPE.test(line.enc.digest);
}

/**
 * What a tap on a file this device does not hold asks: the circle, the file's key and digest (from the post's manifest
 * line), and the poster as the one asked first (the `askCircleMedia` op's args). Null when there is nothing to ask, and for a line
 * that names no digest of its file (`enc.digest`).
 */
export function circleMediaAskArgs({ circleId, line, posterRef }) {
  const ref = typeof line?.ref === 'string' ? line.ref : '';
  if (!ref.startsWith('blob://') || typeof circleId !== 'string' || !circleId || typeof posterRef !== 'string' || !posterRef) return null;
  const key = ref.slice('blob://'.length);
  // a line that names no digest of its file is refused (no old lines are kept): no answer to the ask could be checked
  if (!lineNamesItsFile(line)) return null;
  return KEY_SHAPE.test(key) ? { groupId: circleId, key, digest: line.enc.digest, to: [posterRef] } : null;
}

/**
 * Is the SENDER of a circle's traffic that arrived at an address that is no circle's (a broadcast at the person key) a
 * member of that circle, as the circle door would have it: the agent's roster row, refused for a key the circle door
 * refuses (`memberRowAtTheDoor`). One member check for every such door (the circle files here, the recipes in
 * inboundWiring.js); an agent without it admits nobody.
 * @param {{memberRowAtTheDoor?: Function}} agent
 * @returns {(circleId: string, addr: string) => Promise<boolean>}
 */
export function senderIsMemberOf(agent) {
  return async (circleId, addr) => !!(await agent?.memberRowAtTheDoor?.(circleId, addr));
}

/**
 * THE TWO DOORS a device registers for circle files (`bytes`, `request`; the caller keys them by subtype), composed once (inboundWiring, and every harness that stands in
 * for a shell): `circle-media-bytes` keeps what a member fans or answers; `circle-media-request` answers a member who
 * asks for a file this device holds, through the fan op narrowed to that member.
 *
 * @param {object} o
 * @param {{get: Function, put: Function}} o.blobs
 * @param {{memberRowAtTheDoor?: Function}} o.agent
 * @param {Function} o.callSkill
 * @param {boolean} [o.keepsOverCap]  the box: keeps a file over the fan's cap that a member sends it unasked
 * @param {(subtype: string) => (why: string) => void} [o.refusedAt]
 */
export function circleMediaDoors({ blobs, agent, callSkill, keepsOverCap = false, refusedAt = () => () => {} }) {
  const memberRefOf = async (cid, addr) => (await agent?.memberRowAtTheDoor?.(cid, addr))?.webid ?? null;
  return {
    bytes: makeCircleMediaPeerHandler({ blobs, keepsOverCap, onRefused: refusedAt('circle-media-bytes'),
      isMember: senderIsMemberOf(agent),
      // who answered, as the member ref the ask named (the poster): a file over the fan's cap is kept only from them
      memberRefOf }),
    request: makeCircleMediaRequestHandler({ blobs, onRefused: refusedAt('circle-media-request'),
      memberRefOf,
      answer: ({ circleId, key, sealed, to }) => callSkill('pinboard', 'broadcastCircleMedia', { groupId: circleId, key, sealed, to }) }),
  };
}
