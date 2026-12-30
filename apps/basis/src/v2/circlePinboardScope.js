/**
 * basis v2 — scope the GUI's DIRECT pinboard callSkill to the active circle
 * (shared web + mobile). The per-circle pinboard restructure, GUI slice.
 *
 * The dispatch path (slash / AI) already binds the active circle via
 * `scopeReadyDispatch` (router.js): it injects the circle id into the pinboard scope
 * key so a post lands in — and a list reads from — the open circle. But the GUI
 * surfaces (the noticeboard noticeboard, etc.) call `callSkill('pinboard', op, args)`
 * DIRECTLY, bypassing that binding — so without this wrapper every circle's
 * noticeboard hits the one shared `cc-default-circle` and they all see each other's
 * posts. This wrapper closes that gap the same way:
 *   • item-creating / mutating pinboard ops get the circle id injected as `groupId`
 *     (pinboard's per-call scope key — realAgent maps it to `source.targets[]`), so
 *     the post is tagged to / routed to THIS circle (basis is multi-pod:
 *     the scope key is load-bearing for routing, not just a tag), and
 *   • list reads are filtered to the circle with the SAME lenient rule as
 *     `loadCircleItems` (`keepForCircle`): an item with no per-item circle hint is
 *     kept — the op already scoped it — so pre-existing unscoped posts don't vanish.
 *
 * This is the invariant-honouring shape: ONE pinboard agent (service-context) with a
 * per-circle scope key threaded through ops — NOT N agents for N circles
 * (CLAUDE.md invariant #6). Pure + transport-free, so mobile reuses it verbatim.
 */
import { openThumbnail } from '@onderling/blob-gateway';
import { itemCircleId } from './circleScope.js';
import { createMediaEmbed } from '../core/handlers/mediaEmbed.js';
import { pinboardManifest } from '@onderling-app/pinboard/manifest';
import { PINBOARD_OP_ALIAS } from './pinboardOpAliases.js';
import { memberLabelFor } from './circleStream.js';
import { SOMEONE_LABEL_KEY } from './personLabel.js';
import { isSealed } from '@onderling/pod-client/sealing';
import { SEALED_KEY_NOT_READY, sealWithNewest, settleKeyRefresh, KEY_REFRESH_TIMED_OUT } from './keyEventStore.js';
import { gateRefusalKey } from './circleActGate.js';
import { RESTART_REQUIRED_CODE } from './restartRequired.js';

/**
 * Which pinboard ops act on the ACTIVE circle's items — DERIVED from the manifest's `circleScoped`
 * declaration, never listed here. A write verb gets the circle injected into its args (and its `text`
 * sealed for a sealed circle); a `list` gets its items filtered to the circle. An alias of a scoped op
 * (`getBulletin` → `listOpen`) is scoped through the one alias table the dispatcher reads.
 *
 * This used to be two hand-written sets. They drifted (`getBulletin` was in one, `postAnnouncement` in
 * neither), and an op added without a list edit silently wrote to the wrong store. Now adding an op that
 * acts on an item means declaring `circleScoped` on it — and a guard fails when it does not.
 */
export function circleScopedOps(manifest, aliases = PINBOARD_OP_ALIAS) {
  const writes = new Set(); const lists = new Set();
  for (const op of manifest?.operations ?? []) {
    if (op?.circleScoped !== true) continue;
    (op.verb === 'list' ? lists : writes).add(op.id);
  }
  for (const [alias, real] of Object.entries(aliases ?? {})) {
    if (writes.has(real)) writes.add(alias);
    if (lists.has(real)) lists.add(alias);
  }
  return { writes, lists };
}
const DERIVED = circleScopedOps(pinboardManifest);
/** pinboard ops whose created/mutated item belongs to / routes to the active circle (derived, see above). */
export const SCOPED_WRITE_OPS = DERIVED.writes;
/** pinboard list ops whose `{ items }` are filtered to the active circle (derived, see above). */
export const SCOPED_LIST_OPS = DERIVED.lists;

// The "what is a noticeboard post" gate lives in `@onderling/item-types` now (its type-taxonomy
// home) — pinboard needed it too (`/brief` counted chat lines as circle requests for a month because
// it could not import an app) and both apps already depend on that package. Re-exported here so
// every basis call site keeps its import path.
export { SYSTEM_PINBOARD_TYPES, isNoticeboardPost, NOTICEBOARD_INTENTS, noticeboardIntentOf } from '@onderling/item-types';

/** What the pinboard announces when a post on the board changed under an open board: the requested attachment bytes
 *  arrived, or an answer to the poster's own request was recorded. Both shells re-read the open board on each. */
export const NOTICEBOARD_REFRESH_EVENTS = Object.freeze(['pinboard:attachment-fetched', 'pinboard:response-recorded']);

/**
 * Keep `item` for `circleId` — lenient: an item carrying NO circle hint is kept
 * (the op already scoped it server-side). Mirrors `circleContent.js`'s rule so the
 * GUI and the content loader filter identically. A null circleId keeps everything.
 */
export function keepForCircle(item, circleId) {
  if (!circleId) return true;
  // itemCircleId now reads nested hints too (source.targets[]/source.groupId), so a
  // scoped item is recognised here instead of looking "unscoped". null hint = genuinely
  // unscoped → keep (the op already scoped it server-side).
  const hint = itemCircleId(item || {});
  if (hint == null) return true;
  return hint === circleId;
}

const strings = (v) => (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string' && x);

/** The write's word-made fields as one sealed string, taken off the args; args with none are returned as they are. */
async function sealLabels(args, seal) {
  const made = Object.fromEntries(SEALED_WITH_THE_WORDS.filter((k) => (Array.isArray(args[k]) ? args[k].length : args[k])).map((k) => [k, args[k]]));
  if (!Object.keys(made).length) return args;
  const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !SEALED_WITH_THE_WORDS.includes(k)));
  return { ...rest, requiredSkills: [await seal(JSON.stringify(made))] };
}

/** An item's sealed labels put back where the matcher and the board read them; none when this device cannot open them. */
function openLabels(it, strategy) {
  if (!Array.isArray(it?.requiredSkills) || !it.requiredSkills.some(isSealed)) return it;
  try {
    const { requiredSkills = [], skillTags, tags, skill, categoryId, driverSignature } = JSON.parse(strategy.open(it.requiredSkills[0]));
    const all = [...strings(skillTags), ...strings(tags), ...strings(skill)];
    return {
      ...it, requiredSkills: strings(requiredSkills),
      source: { ...it.source, ...(all.length ? { skillTags: all } : {}), ...(categoryId ? { categoryId } : {}), ...(driverSignature ? { driverSignature } : {}) },
    };
  } catch { return { ...it, requiredSkills: [] }; }
}

/** Open a list item's sealed `text`/`label` and its labels for a current recipient. A non-sealed body
 *  passes straight through (envelope.open is a no-op on plaintext); a body we can't open
 *  (not a recipient / stale key) is left as-is rather than dropped. */
export function openItemText(it, strategy) {
  if (!it || typeof it.text !== 'string' || !it.text) return it;
  it = openLabels(it, strategy);
  try {
    const opened = strategy.open(it.text);
    return opened === it.text ? it : { ...it, text: opened, label: opened };
  } catch { return it; }
}

/** Uint8Array → standard base64 (data-URL payload). Web `btoa`, node `Buffer` fallback. */
function bytesToStdB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return (typeof btoa === 'function') ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

/**
 * Seal a picked image attachment through the per-circle media gateway, exactly as
 * `core/handlers/mediaEmbed.js` seals a circle chat image — REUSE, not a second path.
 * The attachment arrives already encoded (`{mime, dataB64, width, height, thumbnail}` from
 * `attachmentEncoder`); a pass-through `encodeImage` hands those bytes + thumbnail to
 * `createMediaEmbed`, which `uploadBlob`s the SEALED bytes + SEALED thumbnail into the
 * circle bucket and returns a canonical `media` item (`snapshot`) whose `source` IS the
 * blob manifest line. That opaque, sealed pointer is what pinboard stores + carries — no
 * plaintext bytes and no `data:image` thumbnail ever reach the pod / wire.
 */
async function sealPostAttachment(att, media) {
  const { mediaGateway, localActor, t } = media;
  const embed = await createMediaEmbed({}, {
    file: { dataB64: att.dataB64, type: att.mime, name: att.name },
    mediaGateway,
    // The image is already resized/encoded upstream — pass those values straight through
    // so createMediaEmbed seals the exact bytes + thumbnail (its `dataUrlToB64` handles the
    // `data:` thumbnail URL) rather than re-encoding.
    encodeImage: async () => ({
      mime: att.mime, dataB64: att.dataB64,
      width: att.width, height: att.height, thumbnail: att.thumbnail,
    }),
    localActor, t,
  });
  if (!embed || embed.ok === false || !embed.snapshot) {
    throw new Error(embed?.error || 'media-seal-failed');
  }
  return embed.snapshot;   // canonical media item; source = sealed blob manifest line
}

/**
 * Read-side render helper: open the SEALED inline thumbnail carried on each of an item's
 * sealed attachment pointers (`source.enc.thumb`) into a render-only `data:` URL, using the
 * per-circle content opener — the SAME `openThumbnail` path basis's own circle image
 * chips use. No gate + no fetch (the thumb ships inside the manifest line). The sealed
 * `source` is preserved (full-image open on tap still routes through the gateway). A wrong
 * key (cross-circle) throws in `openThumbnail` → caught → the chip falls back to a
 * placeholder, which is the per-circle no-cross-seal guard made visible.
 */
function openItemAttachmentThumbs(it, opener) {
  const atts = it?.source?.attachments;
  if (!Array.isArray(atts) || !atts.length || typeof opener !== 'function') return it;
  let changed = false;
  const opened = atts.map((att) => {
    const line = att && att.source;
    if (!line || typeof line !== 'object' || !line.enc || att.thumbnail) return att;
    try {
      const bytes = openThumbnail({ line, opener });
      if (!bytes) return att;
      changed = true;
      // Thumbnails are always JPEG (attachmentEncoder). The plaintext data URL lives only
      // in this client-side render copy — never re-serialized to the store/wire.
      return { ...att, thumbnail: `data:image/jpeg;base64,${bytesToStdB64(bytes)}` };
    } catch { return att; }   // wrong key / no thumb → placeholder
  });
  return changed ? { ...it, source: { ...it.source, attachments: opened } } : it;
}

/**
 * Wrap a 3-arg host `callSkill(appOrigin, opId, args)` so pinboard ops are scoped to
 * `circleId`. Non-pinboard ops and a null circleId pass through untouched.
 *
 * For a SEALED (p2/p3) circle, pass `getSealStrategy` — an async getter resolving the
 * circle's `{seal, open}` content strategy (cached by the caller). When present, a
 * `postRequest` body is SEALED before it reaches the pod (the host stores ciphertext)
 * and list items are OPENED after read — so every GUI reader/writer that routes through
 * this wrapper (noticeboard + screen noticeboard block) is transparently E2E-sealed. A p0/p1
 * circle resolves no strategy → plaintext, unchanged.
 *
 * Image attachments seal the SAME way, through the SAME circle path basis's own
 * circle images use: pass `getMedia` — an async getter resolving `{mediaGateway, localActor,
 * t}` (the per-circle `getCircleMediaComposition` gateway). A `postRequest` carrying
 * `attachments` then routes each picked image through `createMediaEmbed`/`uploadBlob` (seal
 * bytes + thumbnail into the circle bucket) and replaces the inline `{dataB64,thumbnail}`
 * with an opaque `{type:'media', source:<blob line>}` pointer BEFORE it reaches the pod; on
 * read, each sealed inline thumbnail is opened for render via the circle opener. Because
 * this wrapper holds exactly ONE circle's gateway, the seal is per-circle by construction —
 * a wrong-circle opener can't open it (no cross-circle leak). A circle with no media gateway (its seal unresolved)
 * REFUSES attachments — sealed-only, never a plaintext fallback. A circle with no key of its own has a gateway: each
 * file sealed with its own key, carried in the post's line.
 *
 * @param {(appOrigin:string, opId:string, args?:object)=>Promise<any>} callSkill
 * @param {string|null} circleId
 * @param {(() => Promise<{seal:Function, open:Function}|null>)} [getSealStrategy]
 * @param {(() => Promise<{mediaGateway:object, localActor:string, t?:Function}|null>)} [getMedia]
 * @returns {(appOrigin:string, opId:string, args?:object)=>Promise<any>}
 */
/**
 * The sentence a shell paints when a scoped write was refused: its locale key, decided once for every shell.
 * @param {unknown} err  what the scoped call threw
 * @returns {string}
 */
export function scopedWriteFailureKey(err) {
  const code = err && typeof err === 'object' ? err.message : null;
  if (code === SEALED_KEY_NOT_READY) return 'circle.noticeboard.key_not_ready';
  if (code === 'media-gateway-unavailable') return 'circle.noticeboard.media_unavailable';
  return 'circle.noticeboard.post_failed';
}

/**
 * The one rule both shells follow when a person posts: the words stay theirs until the post lands. The shell keeps
 * what was typed in the field while `send` runs; a landed post clears it, a refused one leaves it there with the
 * sentence that says why (the circle's key not on this device yet, most often right after a join).
 * A refusal comes two ways: thrown, or RETURNED by the waist (`{ok: false, code, error}`: a circle's switches, a
 * restart the app needs). Both keep the words; a result without `ok: false` and without `error` landed.
 * @param {() => Promise<unknown>} send  the scoped write
 * @returns {Promise<{landed: boolean, failureKey: string|null}>}
 */
export async function sendKeepingWords(send) {
  let result;
  try { result = await send(); }
  catch (err) { return { landed: false, failureKey: scopedWriteFailureKey(err) }; }
  if (result && typeof result === 'object' && (result.ok === false || result.error != null)) {
    return { landed: false, failureKey: returnedRefusalKey(result) };
  }
  return { landed: true, failureKey: null };
}

/** The sentence for a refusal the waist returned: its gate's own reason when it names one, else the write's. */
function returnedRefusalKey(result) {
  const code = result.refusal?.code ?? result.code ?? null;
  if (code === RESTART_REQUIRED_CODE) return 'circle.restart_required.body';
  if (result.refusal?.code) return gateRefusalKey(result.refusal.code);
  return scopedWriteFailureKey({ message: typeof result.error === 'string' ? result.error : code });
}

/** What a board write carries that is made from its words: labels, category, match signature. Readable beside a sealed text
 *  they give the text away, so they are sealed with it: ONE sealed string, carried as the post's only required skill
 *  (`sealLabels`), opened again by `openItemText`. An argument on no list fails sealedBoardCall.test.js. */
export const SEALED_WITH_THE_WORDS = Object.freeze(['requiredSkills', 'skillTags', 'tags', 'skill', 'categoryId', 'driverSignature']);

/** The mark a write carries once its words and pictures are sealed, so the shell's own call does not seal them again. A
 *  symbol: it travels with a copy of the args and never onto the wire. */
const SEALED_WRITE = Symbol('sealed board write');
export const isSealedBoardWrite = (args) => args?.[SEALED_WRITE] === true;

export function scopePinboardCallSkill(callSkill, circleId, getSealStrategy, getMedia, { sealed = null, policyNow = null } = {}) {
  if (typeof callSkill !== 'function' || !circleId) return callSkill;
  // `ctx` (which door the act came through) is passed on untouched: the outer waist reads it (the own record, L1042)
  const pass = (a, o, x, ctx) => (ctx ? callSkill(a, o, x, ctx) : callSkill(a, o, x));
  return async (appOrigin, opId, args = {}, ctx) => {
    if (appOrigin !== 'pinboard') return pass(appOrigin, opId, args, ctx);
    // THE POLICY AS IT IS NOW (`policyNow`, the store's live read): an open screen built this call with the policy it
    // read then; a joined circle's policy that was not known yet lands later, and the screen must not stay refused (or
    // keep a posture that changed) until it is re-opened. The strategy getter and `sealed` receive it.
    const live = (typeof policyNow === 'function' && (SCOPED_WRITE_OPS.has(opId) || SCOPED_LIST_OPS.has(opId)))
      ? await Promise.resolve().then(() => policyNow()).catch(() => undefined) : undefined;
    const strategy = (typeof getSealStrategy === 'function'
      && (SCOPED_WRITE_OPS.has(opId) || SCOPED_LIST_OPS.has(opId)))
      ? await Promise.resolve().then(() => getSealStrategy(live)).catch(() => null) : null;
    if (SCOPED_WRITE_OPS.has(opId)) {
      let scoped = { ...args };
      if (scoped.groupId == null) scoped.groupId = circleId;   // don't clobber an explicit scope
      // Any scoped write's body is sealed at rest for a sealed circle — a post, an announcement, the next
      // kind — keyed on the ARG, not on the op's name (an announcement used to slip through unsealed).
      // A SEALED circle with no strategy yet (its key pair is not there: the page asked before its agent was up), or one
      // whose posture is NOT KNOWN yet (`sealed()` is null: its policy is not read), is REFUSED, never written in the
      // clear: "no strategy" is the plaintext answer only for a circle known not to seal. Every scoped write, not only a
      // post with text: a member whose key does not open can do nothing in a sealed circle, which is right.
      if (!strategy && typeof sealed === 'function' && sealed(live) !== false) throw new Error(SEALED_KEY_NOT_READY);
      // A KEY REFRESH THAT RUNS IS WAITED FOR before anything is sealed, the words and the pictures alike: a rotation in the
      // lane that the store does not show yet would otherwise be sealed past (the media composition is built again after it)
      if (strategy && await settleKeyRefresh(strategy) === KEY_REFRESH_TIMED_OUT) throw new Error(SEALED_KEY_NOT_READY);
      if (strategy && typeof scoped.text === 'string' && scoped.text) {
        // a strategy kept from before a rotation refuses; the getter is asked once more and the text is sealed under
        // the newest version (sealWithNewest)
        const seal = (words) => sealWithNewest(strategy, words, () => getSealStrategy(live));
        scoped = await sealLabels(scoped, seal);
        scoped.text = await seal(scoped.text);
        scoped[SEALED_WRITE] = true;
      }
      if (Array.isArray(scoped.attachments) && scoped.attachments.length) {
        // Sealed-only: an image attachment must ride the sealed circle-media pointer.
        const media = (typeof getMedia === 'function') ? await getMedia().catch(() => null) : null;
        if (!media || !media.mediaGateway) throw new Error('media-gateway-unavailable');
        const sealed = [];
        for (const att of scoped.attachments) {
          if (att && typeof att === 'object') sealed.push(await sealPostAttachment(att, media));
        }
        scoped.attachments = sealed;
        scoped[SEALED_WRITE] = true;
      }
      return pass(appOrigin, opId, scoped, ctx);
    }
    const res = await pass(appOrigin, opId, args, ctx);
    if (SCOPED_LIST_OPS.has(opId) && res && Array.isArray(res.items)) {
      let items = res.items.filter((it) => keepForCircle(it, circleId));
      if (strategy) items = items.map((it) => openItemText(it, strategy));
      const media = (typeof getMedia === 'function') ? await getMedia().catch(() => null) : null;
      const opener = media && media.mediaGateway && media.mediaGateway.opener;
      if (opener) items = items.map((it) => openItemAttachmentThumbs(it, opener));
      return { ...res, items };
    }
    return res;
  };
}

/**
 * THE POSTER'S ACCEPT, on the request: one choice per person who answered it — recorded on this device's copy
 * (`source.responders`, from the answer's verified sender) — labelled from the roster, on the viewer's OWN open request
 * only. Each choice is the args of `acceptResponder` (the request's id + the responder). Both shells paint these.
 *
 * @param {object} item  a pinboard item as `listOpen` returns it
 * @param {{viewerId?: string|null, members?: object[], policy?: string}} [o]
 * @returns {Array<{webid: string, label: string|null, labelKey: string|null}>}  paint `label ?? t(labelKey)`
 */
export function responderChoices(item, { viewerId = null, members = [], policy = 'pairwise' } = {}) {
  if (!item || !viewerId || item.addedBy !== viewerId || item.completedAt) return [];
  const responders = Array.isArray(item.source?.responders) ? item.source.responders : [];
  return responders.filter((w) => typeof w === 'string' && w && w !== viewerId).map((webid) => {
    // a responder the roster cannot name is "someone" (`labelKey`), never a piece of their key
    const label = memberLabelFor(webid, { members, viewerId, policy });
    return { webid, label: label ?? null, labelKey: label ? null : SOMEONE_LABEL_KEY };
  });
}
