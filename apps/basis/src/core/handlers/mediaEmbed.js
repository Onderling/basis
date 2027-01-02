/**
 * basis — sealed media embed (media Phase 1: the chat → blob-gateway
 * wiring, web slice; plans/NOTE-media-and-streaming.md).
 *
 * `createMediaEmbed` turns a picked image into a SEALED blob upload plus a
 * canonical `media` item (`@onderling/item-types`), and returns a `media-card`
 * embed whose message-side pointer is the embeds-style `{type:'media', ref}`
 * entry (the decided attachment shape):
 *
 *   message ── pointer {type:'media', ref} ──▶ media item ── source ──▶ blob line
 *
 * The media item holds blob-gateway's manifest line UNCHANGED as its `source`
 * (`enc` stays opaque to this app); the chip renders from the line's sealed
 * inline thumbnail via `openThumbnail`, and the full image is fetched later
 * via `openBlob` behind the deny-by-default gate.
 *
 * INJECTED seams (composition supplies them; this module owns NO infra):
 *   mediaGateway    { bucket, sealer, opener?, keyRef?, gate?, token? } —
 *                   blob-gateway's injected contracts. Tests wire the memory
 *                   bucket + a real sealer pair; LIVE use needs the deployed
 *                   S3/R2 bucket + Solid verifier (the S-substrate infra tail)
 *                   plus a sealer from the scope's sealing strategy (e.g.
 *                   `getCircleSealStrategy(...)` → `{seal, open}` →
 *                   `{sealer: s.seal, opener: s.open}`).
 *   encodeImage     (file) => Promise<{mime,dataB64,width,height,thumbnail}>
 *                   — the web shell injects `encodeImageFile` from
 *                   src/v2/attachmentEncoder.js (canvas resize + ~120px
 *                   thumbnail). Absent (or failing): raw file bytes, no
 *                   thumbnail — the chip then falls back to the mime/dims
 *                   placeholder. (No platform-neutral resize exists yet; the
 *                   RN picker resizes on its own side — mobile slice later.)
 *   storeMediaItem  (item) => Promise<{ref?}|void> — the item-store seam.
 *                   When supplied, the item is persisted and the returned ref
 *                   (or the local `urn:dec:item:<id>` default) becomes the
 *                   pointer target. When ABSENT the media item rides ON the
 *                   embed as `snapshot` (`stored:false`) — honest v1: the
 *                   chat shell has no generic item store today, and every
 *                   other embed kind already carries its snapshot the same
 *                   way. The pointer shape is identical in both cases, so a
 *                   later store seam changes `stored`/`ref`, not the contract.
 *
 * NO inline-bytes fallback in v1: when the gateway seams are absent this
 * module refuses (the caller keeps its legacy inline file-card path). A
 * small-image inline fallback is a possible later addition — noted, not built.
 */

import { uploadBlob, b64uToBytes } from '@onderling/blob-gateway';
import { validate } from '@onderling/item-types';
import { dataUrlToB64, attachRefusal, ALLOWED_MIMES } from '../../v2/attachmentEncoder.js';
import { fileKindOf } from '../../v2/fileKind.js';
import { SEALED_KEY_NOT_READY } from '../../v2/keyEventStore.js';
import { attachOutcome } from '../../v2/attachStep.js';   // the one outcome shape every attach door ends in

/** True when the injected media gateway carries the two seams uploadBlob
 *  actually needs (bucket.put + sealer). Used by createFileEmbed to decide
 *  whether a picked image takes the sealed path or the legacy inline one. */
export function hasMediaGateway(gw) {
  return !!(gw && gw.bucket && typeof gw.bucket.put === 'function'
    && (typeof gw.sealer === 'function' || typeof gw.sealFile === 'function'));
}

/** The seal one upload uses: the circle's own (`sealer`), or, in a circle with no key of its own, a fresh key for this
 *  file (`sealFile()` → `{sealer, fileKey}`; the key goes into the manifest line). */
export function fileSealOf(gw) {
  if (typeof gw?.sealFile === 'function') return gw.sealFile();
  return { sealer: gw?.sealer, fileKey: undefined };
}

/** Image mimes take the sealed media path; everything else stays a file-card. */
export function isImageMime(mime) {
  return typeof mime === 'string' && mime.startsWith('image/');
}

/**
 * Pick (unless a `file` is handed in) → encode/resize → sealed upload →
 * `media` item → `{type:'media', ref}` pointer + `media-card` embed.
 *
 * @param {object} args             op args (`caption` honoured)
 * @param {object} deps             injected seams — see module doc
 * @returns {Promise<object>}       a media-card embed, or `{ok:false, error}`
 */
export async function createMediaEmbed(args, {
  file, openFilePicker, mediaGateway, encodeImage, storeMediaItem, localActor, t,
} = {}) {
  const tt = (k, params) => (typeof t === 'function' ? t(k, params) : k);
  if (!hasMediaGateway(mediaGateway)) {
    return { ok: false, error: tt('media.no_gateway') };
  }

  // Pick, unless the caller (createFileEmbed) already picked.
  let picked = file;
  if (!picked) {
    if (typeof openFilePicker !== 'function') {
      return { ok: false, error: tt('media.no_picker') };
    }
    try {
      picked = await openFilePicker();
    } catch (err) {
      return { ok: false, error: tt('media.read_failed', { error: err?.message ?? String(err) }) };
    }
    if (!picked) return { ok: false, error: tt('media.pick_cancelled') };
  }

  const rawMime = picked.type || picked.mime || 'application/octet-stream';

  // Encode/resize + thumbnail via the injected encoder; raw bytes otherwise.
  let bytes = null;
  let media = { mime: rawMime };
  if (typeof encodeImage === 'function' && isImageMime(rawMime)) {
    try {
      // the bucket's cap, when it has one (a circle's fan bucket: every member gets a copy), is the encoder's target
      const maxBytes = Number.isFinite(mediaGateway.bucket?.maxBytes) ? mediaGateway.bucket.maxBytes : undefined;
      const enc = await encodeImage(picked, maxBytes != null ? { maxBytes } : undefined);
      if (enc && enc.dataB64) {
        bytes = b64uToBytes(enc.dataB64);
        media = { mime: enc.mime ?? rawMime };
        if (enc.width != null)  media.width  = enc.width;
        if (enc.height != null) media.height = enc.height;
        // encodeImageFile emits the thumbnail as a data-URL; uploadBlob takes
        // the bare base64 payload (it seals it with the same sealer).
        if (enc.thumbnail) media.thumbnail = dataUrlToB64(enc.thumbnail);
      }
    } catch { /* encoder failed (non-canvas runtime, odd mime) → raw bytes below */ }
  }
  if (!bytes) {
    try {
      bytes = await fileToBytes(picked);
    } catch (err) {
      return { ok: false, error: tt('media.read_failed', { error: err?.message ?? String(err) }) };
    }
  }
  if (!bytes || bytes.length === 0) {
    return { ok: false, error: tt('media.read_failed', { error: 'empty file' }) };
  }
  // THE ONE ALLOWED LIST decides what is stored, after the sender's conversion (a GIF or HEIC left the encoder as a
  // JPEG still; one it could not convert is still a GIF or HEIC, and is refused here in words, never sent)
  if (!ALLOWED_MIMES.has(media.mime)) {
    const no = attachRefusal(new Error(`file-mime-not-allowed:${media.mime}`), { name: picked.name ?? '' });
    return { ok: false, error: tt(no.key, no.vars) };
  }

  // Sealed upload — blob-gateway owns the invariants (refuses plaintext;
  // thumbnail sealed with the same sealer; opaque random bucket key).
  let uploaded;
  try {
    // a refresh of the circle's key store that runs now is waited for first, so the photo is sealed under the newest
    // version (the gateway's `settleSeal`; one that does not end in time refuses the photo)
    if (typeof mediaGateway.settleSeal === 'function') await mediaGateway.settleSeal();
    const { sealer, fileKey } = fileSealOf(mediaGateway);
    uploaded = await uploadBlob({
      bytes,
      bucket: mediaGateway.bucket,
      sealer,
      fileKey,
      keyRef: mediaGateway.keyRef,
      media,
    });
  } catch (err) {
    return { ok: false, error: mediaErrorText(err, t, { name: picked.name ?? '' }) };
  }

  // The canonical media item — `source` IS the manifest line, unchanged.
  const id = `media-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const issuer = localActor ?? 'webid:local-demo-user';
  const item = {
    type:      'media',
    id,
    createdAt: new Date().toISOString(),
    createdBy: issuer,
    source:    uploaded.manifestLine,
  };
  if (media.mime)           item.mime   = media.mime;
  if (media.width != null)  item.width  = media.width;
  if (media.height != null) item.height = media.height;
  const caption = String(args?.caption ?? '').trim();
  if (caption) item.caption = caption;
  const check = validate(item);
  if (!check.ok) {
    // Drift guard: the item this handler builds must stay canonical.
    return { ok: false, error: tt('media.invalid_item', { error: (check.errors ?? []).join('; ') }) };
  }

  // Store through the item-store seam when the composition supplies one;
  // otherwise the item rides on the embed (see module doc — honest v1).
  let ref = `urn:dec:item:${id}`;
  let stored = false;
  if (typeof storeMediaItem === 'function') {
    try {
      const r = await storeMediaItem(item);
      if (r && typeof r.ref === 'string' && r.ref) ref = r.ref;
      stored = true;
    } catch { stored = false; }
  }

  return {
    kind:      'media-card',
    appOrigin: 'basis',
    itemRef:   { app: 'basis', type: 'media', id },
    // The decided message-side attachment shape: an embeds-style pointer at
    // the media item. When a real chat-message ITEM is written (P2P/pod
    // path), this line goes into its `embeds[]` unchanged.
    pointer:   { type: 'media', ref },
    snapshot:  item,
    stored,
    issuedBy:  issuer,
  };
}

/** File → Uint8Array. RN pickers pre-encode (`dataB64`, Hermes has no
 *  FileReader/arrayBuffer); browser Files expose `arrayBuffer()`. */
async function fileToBytes(file) {
  if (typeof file?.dataB64 === 'string' && file.dataB64.length > 0) {
    return b64uToBytes(file.dataB64);
  }
  if (typeof file?.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer());
  }
  throw new Error('unreadable file (no dataB64, no arrayBuffer)');
}

/** The line a person reads when a sealed upload fails: a refusal they can act on in plain words (a picture over the
 *  circle's file cap, a circle key that is not ready yet), anything else as the upload failure with its reason. A caller
 *  that knows the file's name passes it, and the too-big line names the file. */
export function mediaErrorText(err, t, { name = '' } = {}) {
  const tt = (k, params) => (typeof t === 'function' ? t(k, params) : k);
  if (err?.code === 'FILE_OVER_CAP') return name ? tt('media.too_big_named', { name }) : tt('media.too_big');
  // the circle's key refresh did not end in time (the gateway's `settleSeal`): the sentence a refused post says too
  if (err?.message === SEALED_KEY_NOT_READY) return tt('circle.noticeboard.key_not_ready');
  return tt('media.upload_failed', { error: err?.message ?? String(err) });
}

/**
 * The circle composer's "+ → File": one picture, sealed into the circle's media and said as a chat line. Both shells
 * run THIS step for the entry that declares `via: 'media'` (basis manifest, embed-file's attach entry) and only paint
 * and fan what it returns; that entry never reaches the waist, which would make an unsealed folio card instead.
 *
 * @param {object} a
 * @param {object} [a.file]             an already-picked file (web's file input); else `openFilePicker` picks one
 * @param {Function} [a.openFilePicker]  the shell's picker (the phone's RN image picker)
 * @param {object} a.mediaGateway       the CIRCLE's sealed-media gateway
 * @returns {Promise<{ok:true, kind:'sent', embed:object, text:string}|{ok:false, kind:string, cancelled?:true, error?:string}>}
 */
export async function circleFileMessage(a = {}) {
  const r = await circleFileStep(a);
  return { ...r, kind: attachOutcome(r).kind };   // the one attach outcome (attachStep.js), as the contact door says it
}

async function circleFileStep({ file, openFilePicker, mediaGateway, encodeImage, localActor, t } = {}) {
  const tt = (k, params) => (typeof t === 'function' ? t(k, params) : k);
  let picked = file ?? null;
  if (!picked) {
    if (typeof openFilePicker !== 'function') return { ok: false, error: tt('media.no_picker') };
    try { picked = await openFilePicker(); } catch (err) {
      return { ok: false, error: tt('media.read_failed', { error: err?.message ?? String(err) }) };
    }
    // a cancel says nothing: the person put the picker away
    if (!picked) return { ok: false, cancelled: true };
  }
  const embed = await createMediaEmbed({}, { file: picked, mediaGateway, encodeImage, localActor, t });
  if (!embed || embed.ok === false) return { ok: false, error: embed?.error ?? tt('media.upload_failed', { error: '' }) };
  return { ok: true, embed, text: tt('circle.media.outgoing', { name: picked?.name ?? '', icon: fileKindOf(embed.snapshot?.mime).icon }) };
}
