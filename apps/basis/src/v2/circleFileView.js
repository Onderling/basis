/**
 * A TAP ON A CIRCLE FILE, decided once for web and phone (files in a circle, ruled 2026-12-22).
 *
 * The file opens when this device holds its bytes (the circle's media gateway, `openFullImage`). Otherwise the sealed
 * thumbnail the post carries shows at once, marked as waiting; the member who posted it is asked for the bytes
 * (`askCircleMedia`, a tap at the waist); and the picture replaces the thumbnail when they arrive, which the poster's
 * device answers to this member alone (circleMediaFan.js). The shells only paint what `show` is handed.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { circleMediaAskArgs } from './circleMediaFan.js';
import { openableMime, openableFile } from './fileKind.js';

/** How long an opened viewer waits for the bytes it asked the poster for, and how often it looks. */
export const CIRCLE_FILE_WAIT_MS = param({ key: 'circleMedia.viewWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });
export const CIRCLE_FILE_LOOK_EVERY_MS = param({ key: 'circleMedia.viewLookEveryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1_500 });

/** Uint8Array → standard base64, chunked (a big spread would blow the argument limit); btoa is on web and Hermes. */
export function bytesToStdB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Who wrote a post: the author the carried copy names, else the store's writer. */
export const postAuthor = (post) => post?.source?.from ?? post?.createdBy ?? null;

/**
 * @param {object} o
 * @param {{openFullImage: Function}|null} o.media   this circle's media composition (null: this device has none)
 * @param {{source?: object, thumbnail?: string, mime?: string}} o.att
 * @param {object} o.post
 * @param {string} o.circleId
 * @param {Function} o.callSkill                       the shell's callSkill (the ask is a tap at the waist)
 * @param {(uri: string, s: {pending: boolean}) => void} o.show   paint (called again when the picture replaces the thumbnail)
 * @returns {Promise<'opened'|'arrived'|'asked'|'thumbnail'|'none'>} which branch it took
 */
export async function viewCircleFile({ media, att, post, circleId, callSkill, show,
  waitMs = CIRCLE_FILE_WAIT_MS, stepMs = CIRCLE_FILE_LOOK_EVERY_MS, sleep = (ms) => new Promise((go) => { setTimeout(go, ms); }) }) {
  const line = att?.source;
  const open = async () => {
    const { bytes, media: meta } = await media.openFullImage(line);
    // the receiver's type, never the poster's: an svg or a page declared by the poster is no picture here (openableMime)
    show(`data:${openableMime(meta?.mime || att?.mime || 'image/jpeg')};base64,${bytesToStdB64(bytes)}`, { pending: false });
  };
  const openable = !!(media && line && typeof line === 'object' && line.enc);
  if (openable) { try { await open(); return 'opened'; } catch { /* not held here, or denied: the thumbnail below */ } }
  if (!att?.thumbnail) return 'none';
  show(att.thumbnail, { pending: true });
  const args = openable ? circleMediaAskArgs({ circleId, line, posterRef: postAuthor(post) }) : null;
  if (!args) return 'thumbnail';
  // the ask noted first: this device keeps a file over the fan's cap only as the answer to its own ask (circleMediaFan.js)
  try { media.mediaGateway?.bucket?.expect?.(args.key, args.to[0]); } catch { /* a bucket without asks keeps what fits the fan */ }
  try { await callSkill('pinboard', 'askCircleMedia', args, { door: 'tap' }); } catch { return 'thumbnail'; }
  for (let waited = 0; waited < waitMs; waited += stepMs) {
    await sleep(stepMs);
    try { await open(); return 'arrived'; } catch { /* not yet */ }
  }
  return 'asked';
}

/**
 * A CIRCLE CARD'S FILE, read to open it elsewhere (the phone hands it to its own viewer): the bytes through this
 * circle's media, as base64, with the receiver's type and a name that carries its extension (openableFile). The type
 * the bytes' own record names wins over the card's, and both go through the one list. Says which branch it took.
 * A card with no caption is named by its message's own text (the message's text is the caption: the file's name).
 * @param {{card: object, media: {openFullImage: Function}|null, text?: string}} o
 * @returns {Promise<{ok: true, dataB64: string, mime: string, name: string} | {ok: false, error: 'no-media'|'no-line'|'not-here'}>}
 */
export async function readCircleCardFile({ card, media, text }) {
  if (typeof media?.openFullImage !== 'function') return { ok: false, error: 'no-media' };
  const snap = card?.snapshot ?? {};
  const line = snap.source && typeof snap.source === 'object' ? snap.source : null;
  if (!line) return { ok: false, error: 'no-line' };
  let res;
  try { res = await media.openFullImage(line); } catch { return { ok: false, error: 'not-here' }; }
  if (!res?.bytes?.length) return { ok: false, error: 'not-here' };
  const { mime, name } = openableFile({ mime: res.media?.mime ?? line.enc?.mime ?? snap.mime, caption: snap.caption || text });
  return { ok: true, dataB64: bytesToStdB64(res.bytes), mime, name };
}

/**
 * A POST DELETED ON THIS DEVICE takes its files with it, on this device only (Frits 2026-12-23, decisions.md): each of
 * the post's files this circle's bucket holds is forgotten; the other members' copies are theirs. Called by the shells
 * with the delete's answer: a delete that was refused or failed forgets nothing. Returns how many files it forgot.
 * @param {{mediaGateway?: {bucket?: {delete?: Function}}}|null} media  this circle's media composition
 * @param {{attachments?: Array<{source?: {ref?: string}}>}} post
 * @param {object} result  what `cancelRequest` answered
 */
export async function forgetPostFiles({ media, post, result }) {
  if (!result || result.error || result.refusal || result.ok === false) return 0;
  const bucket = media?.mediaGateway?.bucket;
  if (typeof bucket?.delete !== 'function') return 0;
  let forgot = 0;
  for (const att of Array.isArray(post?.attachments) ? post.attachments : []) {
    const ref = att?.source?.ref;
    if (typeof ref !== 'string' || !ref.startsWith('blob://')) continue;
    try { await bucket.delete(ref.slice('blob://'.length)); forgot += 1; } catch { /* the copy stays, sealed */ }
  }
  return forgot;
}
