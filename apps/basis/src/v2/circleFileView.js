/**
 * A TAP ON A CIRCLE FILE, decided once for web and phone (files in a circle, ruled 2026-12-22).
 *
 * The file opens when this device holds its bytes (the circle's media gateway, `openFullImage`). Otherwise the sealed
 * thumbnail the post carries shows at once, marked as waiting; the member who posted it is asked for the bytes
 * (`askCircleMedia`, a tap at the waist); and the picture replaces the thumbnail when they arrive, which the poster's
 * device answers to this member alone (circleMediaFan.js). The shells only paint what `show` is handed.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { circleMediaAskArgs, circleBoxRefs, lineNamesItsFile } from './circleMediaFan.js';
import { openableMime, openableFile } from './fileKind.js';

/** How long an opened viewer waits for the bytes it asked the poster for, and how often it looks. */
export const CIRCLE_FILE_WAIT_MS = param({ key: 'circleMedia.viewWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });
export const CIRCLE_FILE_LOOK_EVERY_MS = param({ key: 'circleMedia.viewLookEveryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1_500 });
/** How long a tap waits for the poster before it also asks the circle's box, which keeps the circle's files. */
export const CIRCLE_FILE_ASK_BOX_AFTER_MS = param({ key: 'circleMedia.askBoxAfterMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 6_000 });

/** Uint8Array → standard base64, chunked (a big spread would blow the argument limit); btoa is on web and Hermes. */
export function bytesToStdB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The words for a file from before this version (its line names no digest): a t() key, said by the viewer and the card. */
export const OLD_LINE_WORDS = 'media.open.old_line';

/** Who wrote a post: the author the carried copy names, else the store's writer. */
export const postAuthor = (post) => post?.source?.from ?? post?.createdBy ?? null;

/**
 * @param {object} o
 * @param {{openFullImage: Function}|null} o.media   this circle's media composition (null: this device has none)
 * @param {{source?: object, thumbnail?: string, mime?: string}} o.att
 * @param {object} o.post
 * @param {string} o.circleId
 * @param {Function} o.callSkill                       the shell's callSkill (the ask is a tap at the waist)
 * @param {(uri: string, s: {pending: boolean, note?: string}) => void} o.show   paint (called again when the picture
 *   replaces the thumbnail); `note`: a t() key the viewer says under the picture (a file from before this version)
 * @returns {Promise<'opened'|'arrived'|'asked'|'thumbnail'|'none'|'old-line'>} which branch it took
 */
export async function viewCircleFile({ media, att, post, circleId, callSkill, show,
  waitMs = CIRCLE_FILE_WAIT_MS, stepMs = CIRCLE_FILE_LOOK_EVERY_MS, boxAfterMs = CIRCLE_FILE_ASK_BOX_AFTER_MS, sleep = (ms) => new Promise((go) => { setTimeout(go, ms); }) }) {
  const line = att?.source;
  // the receiver's type, never the poster's: an svg or a page declared by the poster is no picture here (openableMime)
  const paint = ({ bytes, media: meta }) => show(`data:${openableMime(meta?.mime || att?.mime || 'image/jpeg')};base64,${bytesToStdB64(bytes)}`, { pending: false });
  const open = async () => paint(await media.openFullImage(line));
  const openable = !!(media && line && typeof line === 'object' && line.enc);
  // a file from before this version (its line names no digest): nothing can open or ask for it; its thumbnail shows,
  // not waiting, with the words that say why
  if (openable && !lineNamesItsFile(line)) {
    if (att?.thumbnail) show(att.thumbnail, { pending: false, note: OLD_LINE_WORDS });
    return 'old-line';
  }
  if (openable) { try { await open(); return 'opened'; } catch { /* not held here, or denied: the thumbnail below */ } }
  if (!att?.thumbnail) return 'none';
  show(att.thumbnail, { pending: true });
  const args = openable ? circleMediaAskArgs({ circleId, line, posterRef: postAuthor(post) }) : null;
  if (!args) return 'thumbnail';
  const got = await askAndWait({ media, line, args, callSkill, waitMs, stepMs, boxAfterMs, sleep });
  if (got === null) return 'thumbnail';
  if (!got) return 'asked';
  paint(got);
  return 'arrived';
}

/**
 * A CARD'S FILE, BY ITS LINE, held here or asked of its poster: the bytes this circle's media opens, else the member
 * who posted the message (`posterRef`) is asked and the bytes are looked for (askAndWait). The phone's card
 * (readCircleCardFile) and web's card View both open through here, so neither can open a file the other cannot.
 * @returns {Promise<{res: {bytes: Uint8Array, media?: object}} | {error: 'not-here'|'asked'|'old-line'}>}
 */
export async function openCircleCardLine({ media, line, circleId, posterRef, callSkill,
  waitMs = CIRCLE_FILE_WAIT_MS, stepMs = CIRCLE_FILE_LOOK_EVERY_MS, boxAfterMs = CIRCLE_FILE_ASK_BOX_AFTER_MS, sleep = (ms) => new Promise((go) => { setTimeout(go, ms); }) }) {
  if (!lineNamesItsFile(line)) return { error: 'old-line' };   // from before this version: nothing opens or asks
  try { const res = await media.openFullImage(line); if (res?.bytes?.length) return { res }; } catch { /* not held here: asked below */ }
  const args = typeof callSkill === 'function' ? circleMediaAskArgs({ circleId, line, posterRef }) : null;
  const got = args ? await askAndWait({ media, line, args, callSkill, waitMs, stepMs, boxAfterMs, sleep }) : null;
  if (got === false) return { error: 'asked' };
  return got ? { res: got } : { error: 'not-here' };
}

/**
 * ASK THE POSTER, THEN THE BOX, AND LOOK AGAIN, the one way a tap gets a file this device does not hold (the board's
 * picture, the conversation's card): the ask noted first, because this device keeps a file over the fan's cap only as
 * the answer to its own ask (circleMediaFan.js); then `askCircleMedia` at the waist, to the poster; then the bytes are
 * looked for until the wait is over. When the poster has not answered after `boxAfterMs` (away, or their device off),
 * the circle's box members are asked too (`circleBoxRefs`: the box keeps a circle's files and answers a member's ask,
 * decision 2026-12-23), once per tap, as the poster was. Each answering device keeps its own rate per asker and key.
 * Answers what opened, `false` when the asks went out and nothing came in time, `null` when the first ask failed.
 */
async function askAndWait({ media, line, args, callSkill, waitMs, stepMs, boxAfterMs, sleep }) {
  // the ask names the file by the line's digest: only the copy it names is kept, from whoever answers
  const note = (refs) => { try { media.mediaGateway?.bucket?.expect?.(args.key, refs, line?.enc?.digest); } catch { /* a bucket without asks keeps what fits the fan */ } };
  note(args.to);
  try { await callSkill('pinboard', 'askCircleMedia', args, { door: 'tap' }); } catch { return null; }
  let boxAsked = false;
  for (let waited = 0; waited < waitMs; waited += stepMs) {
    if (!boxAsked && waited >= boxAfterMs) {
      boxAsked = true;
      let members = null;
      try { members = (await callSkill('pinboard', 'listGroupMembers', { groupId: args.groupId }))?.members ?? null; } catch { members = null; }
      // never this device itself: its own row is on the roster it reads (a box that taps, a device that is the box)
      const boxes = circleBoxRefs(members, { except: [...args.to, media.localActor] });
      if (boxes.length) {
        note(boxes);
        try { await callSkill('pinboard', 'askCircleMedia', { ...args, to: boxes }, { door: 'tap' }); } catch { /* the poster may still answer */ }
      }
    }
    await sleep(stepMs);
    try { const res = await media.openFullImage(line); if (res?.bytes?.length) return res; } catch { /* not yet */ }
  }
  return false;
}

/**
 * A CIRCLE CARD'S FILE, read to open it elsewhere (the phone hands it to its own viewer): the bytes through this
 * circle's media, as base64, with the receiver's type and a name that carries its extension (openableFile). The type
 * the bytes' own record names wins over the card's, and both go through the one list. Says which branch it took.
 * A card with no caption is named by its message's own text (the message's text is the caption: the file's name).
 * A file this device does not hold (one over the fan's cap stays with its poster) is asked of the member who posted the
 * message (`posterRef`, the message's author), as a picture's tap asks: 'asked' when the ask went out and nothing came
 * in time, 'not-here' when there is nobody to ask or the ask failed.
 * @param {{card: object, media: {openFullImage: Function}|null, text?: string, circleId?: string, posterRef?: string, callSkill?: Function}} o
 * @returns {Promise<{ok: true, dataB64: string, mime: string, name: string} | {ok: false, error: 'no-media'|'no-line'|'not-here'|'asked'|'old-line'}>}
 */
export async function readCircleCardFile({ card, media, text, circleId, posterRef, callSkill,
  waitMs = CIRCLE_FILE_WAIT_MS, stepMs = CIRCLE_FILE_LOOK_EVERY_MS, boxAfterMs = CIRCLE_FILE_ASK_BOX_AFTER_MS, sleep = (ms) => new Promise((go) => { setTimeout(go, ms); }) }) {
  if (typeof media?.openFullImage !== 'function') return { ok: false, error: 'no-media' };
  const snap = card?.snapshot ?? {};
  const line = snap.source && typeof snap.source === 'object' ? snap.source : null;
  if (!line) return { ok: false, error: 'no-line' };
  const { res, error } = await openCircleCardLine({ media, line, circleId, posterRef, callSkill, waitMs, stepMs, boxAfterMs, sleep });
  if (error) return { ok: false, error };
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
    // the copy the post's line names (by its digest), never another post's copy under the same key
    try { await bucket.delete(ref.slice('blob://'.length), att.source.enc?.digest ?? null); forgot += 1; } catch { /* the copy stays, sealed */ }
  }
  return forgot;
}

/**
 * The words for a circle file that did not open, one map for both shells (the phone's file card and web's viewer):
 * `{ key, params }`, or null when it opened (the viewer shows it). `r` is a read's result (`{ ok, error }`).
 */
export function fileOpenWords(r) {
  if (r?.ok) return null;
  const key = { 'not-here': 'media.open.not_here', 'asked': 'media.open.asked', 'old-line': OLD_LINE_WORDS, 'no-media': 'media.no_gateway', 'no-viewer': 'media.open.no_viewer' }[r?.error] ?? 'media.open.failed';
  return { key, params: { error: r?.error ?? '' } };
}
/** The errors a read of a file this device does not hold ends in: what the viewer says by name, not as a failure. */
export const FILE_NOT_HELD_ERRORS = Object.freeze(['asked', 'not-here', 'old-line']);
