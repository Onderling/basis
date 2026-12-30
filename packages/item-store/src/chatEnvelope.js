/**
 * @onderling/item-store — the ONE canonical circle chat Envelope + its
 * declared projections (the "one canonical envelope" collapse).
 *
 * A single circle chat message used to exist in hand-maintained shapes kept in
 * sync by copy-paste reshapers — and that drift was the bug:
 *
 *   1. the in-memory EventLog render event
 *        `{ id, ts, app:'circle', type:'chat-message', actor, payload:{ circleId, text, kind, … } }`
 *      — built by hand in `kring-host/circleChatMessageEvent` (optimistic local append) and the chat
 *        rail's received append.
 *   2. the peer fan-out WIRE envelope
 *        `{ type:'p2p-chat', subtype:'circle-chat-message', circleId, msgId, ts, text, fromActor, fromWebid, card? }`
 *      — built by hand in `pinboard broadcastCircleMessage`.
 *   (A third, the durable store item, is gone: circle chat's record is the device log, not a store row.)
 *
 * This module makes those shapes PROJECTIONS of one canonical Envelope so a
 * change lands in one place. Every projector is pure (no store, no I/O) and
 * is proven byte-identical to what its producer emitted before (see the
 * round-trip tests in `test/chatEnvelope.test.js`).
 *
 * Canonical Envelope:
 *   { id, circleId, author, kind, ts, hashPrev?, body?, ref?, extras? }
 *     id       = msgId
 *     author   = the sender ("fromActor" / "fromWebid")
 *     kind     = the message subtype (circle chat → 'circle-chat-message')
 *     body     = the text
 *     extras   = everything else a projection may carry (card, senderDisplay,
 *                fromWebid/fromPubKey/fromPeerAddr, and the LOCAL-ONLY
 *                presentation fields buttons/scope/embeds/review/provenance/
 *                consent that must NEVER ride the wire).
 *
 * Placement (CLAUDE.md invariant 5): this lives in `@onderling/item-store`
 * — the ONE substrate every producer/consumer of these shapes already
 * depends on (pinboard, basis, basis-mobile via basis, kring-host). The
 * projections are the item-store's own concern: `toEventLogItem` is an item
 * projection, and `toWireEnvelope` is a pure function with no other dep. No new package, no Metro/EAS
 * node_modules plumbing.
 */

/** The circle chat message subtype/kind. */
export const CIRCLE_CHAT_KIND = 'circle-chat-message';

/**
 * `toItem` (render item) — project the canonical fields onto the in-memory
 * EventLog render event. This is the ONE builder behind all three former
 * hand-copies:
 *
 *   - the optimistic local append (`kring-host circleChatMessageEvent`) — passes
 *     the LOCAL-ONLY presentation fields (buttons/scope/embeds/review/
 *     provenance/consent) and NO `senderDisplay`;
 *   - the received append (the chat rail) — passes `senderDisplay`
 *     + an already-guarded `card`.
 *
 * The optional keys are appended in the SAME order and under the SAME
 * presence conditions the originals used, so every caller's event is
 * byte-identical to before. `senderDisplay` sits right after `kind`
 * (matching the received/legacy layout); the presentation fields follow
 * (matching the optimistic layout). A caller that passes neither set gets
 * `{ circleId, text, kind }` — the minimal legacy payload.
 *
 * @param {object} a
 * @param {string} a.msgId
 * @param {number} a.ts
 * @param {string} a.circleId
 * @param {string} a.actor
 * @param {string} a.text
 * @param {string} [a.senderDisplay]  received/rehydrate paths only
 * @param {Array}  [a.buttons]
 * @param {string} [a.scope]
 * @param {Array}  [a.embeds]
 * @param {object} [a.card]
 * @param {object} [a.review]
 * @param {(string|object)} [a.provenance]
 * @param {*}      [a.consent]
 * @param {{key: string, vars?: object}} [a.said]  what the line says, before its words (a reply line's key and values):
 *   a place that words it otherwise (a circle's tile) reads it; it reaches the circle's members only as the plain fact
 *   inside a signed line (the chat rail's `saidForCircleWire`), and rides the person's own sealed history mirror
 */
export function toEventLogItem({
  msgId, ts, circleId, actor, text,
  senderDisplay, buttons, scope, embeds, card, review, provenance, consent, said,
}) {
  return {
    id: msgId, ts, app: 'circle', type: 'chat-message', actor,
    payload: {
      circleId, text, kind: 'chat-message',
      // `senderDisplay` distinguishes "not provided" (optimistic-local caller
      // — key omitted) from "provided, possibly null" (received/rehydrate
      // callers, which always carried `senderDisplay: actor` even when actor
      // was null). Hence the `undefined` sentinel, NOT a null check.
      ...(senderDisplay !== undefined ? { senderDisplay } : {}),
      ...(buttons?.length ? { buttons } : {}),
      ...(scope ? { scope } : {}),
      ...(embeds?.length ? { embeds } : {}),
      ...(card ? { card } : {}),
      ...(review ? { review } : {}),
      ...(provenance != null ? { provenance } : {}),
      ...(consent != null ? { consent } : {}),
      ...(said && typeof said.key === 'string' ? { said } : {}),
    },
  };
}

/**
 * `fromItem` (render item) — the inverse of `toEventLogItem` for the core
 * transferable fields, so the round-trip identity is testable. Local-only
 * presentation fields are carried back verbatim; `senderDisplay` is dropped
 * (it's a render echo of `actor`, not an envelope field).
 */
export function fromEventLogItem(evt) {
  if (!evt || typeof evt !== 'object') return null;
  const p = evt.payload && typeof evt.payload === 'object' ? evt.payload : {};
  const out = {
    msgId: evt.id,
    ts: evt.ts,
    circleId: p.circleId,
    actor: evt.actor,
    text: p.text,
  };
  if (p.buttons?.length) out.buttons = p.buttons;
  if (p.scope) out.scope = p.scope;
  if (p.embeds?.length) out.embeds = p.embeds;
  if (p.card) out.card = p.card;
  if (p.review) out.review = p.review;
  if (p.provenance != null) out.provenance = p.provenance;
  if (p.consent != null) out.consent = p.consent;
  if (p.said) out.said = p.said;
  return out;
}

/**
 * `toWire` — project the canonical fields onto the peer fan-out WIRE
 * envelope that `pinboard broadcastCircleMessage` sends over the reliable
 * transport:
 *   `{ type:'p2p-chat', subtype:'circle-chat-message', circleId, msgId, ts, text, fromActor, fromWebid, card? }`
 *
 * The card wire-allowlist (`kring-host cardForCircleWire`) runs UPSTREAM
 * inside `broadcastCircleFanOut` before the pointer reaches this projection,
 * so `card` here is already the whitelisted, circle-safe shape (sender-local
 * fields such as `stored` / device paths already dropped). This projector
 * only re-emits it; it never re-admits a raw embed. Absent → byte-identical
 * to the pre-card wire shape (legacy receivers ignore an unknown field
 * either way).
 *
 * @param {object} a
 * @param {string} a.circleId
 * @param {string} a.msgId
 * @param {number} a.ts
 * @param {string} a.text
 * @param {(string|null)} a.fromActor
 * @param {(string|null)} a.fromWebid
 * @param {object} [a.card]  already wire-whitelisted
 */
export function toWireEnvelope({ circleId, msgId, ts, text, fromActor, fromWebid, card }) {
  return {
    type: 'p2p-chat', subtype: CIRCLE_CHAT_KIND,
    circleId, msgId, ts, text, fromActor, fromWebid,
    ...(card && typeof card === 'object' && !Array.isArray(card) ? { card } : {}),
  };
}

/**
 * `toWire` (REF variant) — the pod-signal projection of the canonical
 * Envelope. The canonical
 * Envelope carries EITHER a `body` (the full text — `toWireEnvelope` above)
 * OR a `ref` (an opaque pointer at the row a shared pod already holds). A
 * circle whose data-policy resolves to `pod-signal` (shared/hybrid) writes
 * the message to the pod and fans THIS shape — the same envelope minus the
 * body, plus a `ref` — so peers pull the content from the pod instead of
 * receiving it inline.
 *
 * It is the byte-for-byte sibling of `toWireEnvelope` with `text` replaced by
 * `ref`: same `{ type, subtype, circleId, msgId, ts, fromActor, fromWebid,
 * card? }` frame, no `text` field. `ref` is an opaque string (a pod row
 * pointer); this projector neither interprets nor resolves it.
 *
 * NOTE (honest degrade): the live send path degrades pod-signal to a
 * full-body `toWireEnvelope` fan until the real shared-pod write is wired,
 * so this shape is defined + unit-tested now but not yet fanned on the
 * live path. It plugs in at the pinboard `broadcastToCircle` pod seam.
 *
 * @param {object} a
 * @param {string} a.circleId
 * @param {string} a.msgId
 * @param {number} a.ts
 * @param {string} a.ref                  opaque pod-row pointer (replaces the body)
 * @param {(string|null)} a.fromActor
 * @param {(string|null)} a.fromWebid
 * @param {object} [a.card]               already wire-whitelisted (unchanged from toWireEnvelope)
 */
export function toWireRefEnvelope({ circleId, msgId, ts, ref, fromActor, fromWebid, card, subtype }) {
  return {
    // `subtype` rides through so a ref points its RESOLVER at the right receive path: a signed-statement
    // row's ref routes to the chat rail (verify-then-render), the legacy kind to the legacy inbox.
    type: 'p2p-chat', subtype: subtype ?? CIRCLE_CHAT_KIND,
    circleId, msgId, ts, ref, fromActor, fromWebid,
    ...(card && typeof card === 'object' && !Array.isArray(card) ? { card } : {}),
  };
}

/**
 * The inverse of `toWireRefEnvelope` — recover the canonical ref fields from a
 * pod-signal wire envelope, so the projection round-trip is testable and a
 * receiver can read the pointer back. Returns `null` for anything that isn't a
 * ref-shaped wire envelope (missing `ref`).
 *
 * @param {object} env
 * @returns {{circleId:string, msgId:string, ts:number, ref:string, fromActor:(string|null), fromWebid:(string|null), card?:object} | null}
 */
export function fromWireRefEnvelope(env) {
  if (!env || typeof env !== 'object') return null;
  if (typeof env.ref !== 'string' || !env.ref) return null;
  const out = {
    circleId:  env.circleId,
    msgId:     env.msgId,
    ts:        env.ts,
    ref:       env.ref,
    fromActor: env.fromActor ?? null,
    fromWebid: env.fromWebid ?? null,
  };
  if (isCardObject(env.card)) out.card = env.card;
  return out;
}

/**
 * Discriminate the two wire variants of the ONE canonical Envelope: a
 * `pod-signal` fan carries a `ref` (and no body), a `fan-out-full` fan carries
 * the `text` body (and no ref). `body`/`ref` are mutually exclusive by
 * construction, so the presence of `ref` alone identifies the ref variant.
 */
export function isRefEnvelope(env) {
  return !!env && typeof env === 'object' && typeof env.ref === 'string' && env.ref.length > 0;
}

/** A card-shaped object (never an array, never a primitive). */
function isCardObject(m) {
  return !!m && typeof m === 'object' && !Array.isArray(m);
}
