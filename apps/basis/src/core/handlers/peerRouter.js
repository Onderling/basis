/**
 * Inbound peer-message subtype router. Bundle H (2026-05-27)
 * — lifted from the inline `onPeerMessage` block in
 * `apps/basis/web/main.js:346`.
 *
 * Shape matches what `sa.peer.connect({onPeerMessage})` calls when
 * an envelope arrives:
 *
 *     onPeerMessage({ from, payload }) → Promise<verdict>
 *
 * The dispatch is keyed on `payload.subtype`.  Callers supply a
 * `handlers` map; missing subtypes fall through to `defaultHandler`
 * (typical use: plain chat-message bubbles).  Handlers can be sync
 * or async — the router awaits internally + logs on rejection so
 * the caller never sees an unhandled promise.
 *
 * The router is portable: zero DOM, zero RN, no module-level state.
 * Each platform passes its own handler-map flavoured for its UI
 * (web → DOM bubbles, mobile → React state updates).  This is the
 * abstraction that lets basis-mobile process inbound peer
 * envelopes without duplicating the 100-line `if (subtype === …)`
 * chain from web/main.js.
 */

/**
 * @typedef {object} PeerEnvelope
 * @property {string} from
 * @property {object} payload          must carry `subtype` to be routed
 *
 * @typedef {(fromAddr: string, payload: object) => (void | Promise<*>)} PeerHandler
 */

/**
 * Build a subtype-dispatched onPeerMessage callback.
 *
 * @param {object}                args
 * @param {Object<string, PeerHandler>} args.handlers       subtype → handler map
 * @param {PeerHandler}           [args.defaultHandler]    fired when subtype is missing OR not in `handlers`
 * @param {{info?: Function, warn?: Function, error?: Function, debug?: Function}} [args.logger]
 * @returns {(env: PeerEnvelope) => Promise<*>}  resolves to the handler's verdict (see `_runSafe`); never rejects
 */
export function makePeerRouter({
  handlers   = {},
  defaultHandler,
  logger     = console,
} = {}) {
  return function onPeerMessage(env) {
    // `to`: the address the frame arrived on (the secure agent hands it on): WHICH of my selves it is for
    // `signer`, `via`: the key that signed the envelope, and the kind of transport it came by
    // `self`: which of my selves the inbound door (inboundSelf.js) found the message is for; null = none of them. Handed
    // on as the door said it, null included, so a handler built per self never guesses one.
    const { from, payload: rawPayload, to = null, signer = null, via = null } = env ?? {};
    const hasSelf = !!env && Object.prototype.hasOwnProperty.call(env, 'self');
    // A chat turn rides the A2A message shape — `{ type:'message', parts:[{ type:'DataPart', data }] }`
    // with the subtype INSIDE the part (chat-p2p's `buildChatWire`). Dispatch on that inner payload, so
    // a reply to a noticeboard post reaches its handler; the flat shape every other subtype uses is
    // untouched. Found by browser story 4: "[peer] unhandled subtype undefined" for every reply.
    const payload = unwrapDataPart(rawPayload);
    const subtype = payload?.subtype;
    // the KIND only, never the sender or the payload: a console line stands in the device's system log, readable outside
    // the app (lint-log-no-content)
    logger.info?.(`[peer] received ${kindWord(subtype ?? rawPayload?.type)}`);
    const h = (subtype && typeof handlers[subtype] === 'function')
      ? handlers[subtype]
      : null;
    const ctx = { ...(to ? { to } : {}), ...(hasSelf ? { self: env.self ?? null } : {}), ...(signer ? { signer } : {}), ...(via ? { via } : {}) };
    if (h) return _runSafe(h, from, payload, subtype, logger, ctx);
    // A NAMED subtype no handler takes (and the fallback, if any, refuses): this build does not understand it. The
    // verdict says which, so the agent can answer the sender once instead of dropping it in silence (notUnderstood.js).
    const named = typeof subtype === 'string' && subtype ? subtype : null;
    const unknown = () => (named ? { ...NOT_TAKEN, notUnderstood: named } : NOT_TAKEN);
    if (typeof defaultHandler === 'function') {
      const v = _runSafe(defaultHandler, from, payload, 'default', logger, ctx);
      return named ? v.then((r) => (r?.refused === true ? unknown() : r)) : v;
    }
    logger.debug?.(`[peer] unhandled subtype ${kindWord(subtype)}`);
    return Promise.resolve(unknown());
  };
}

/** A subtype as a log may say it: the sender wrote it, so anything that is not a plain word stays out. */
const kindWord = (s) => (typeof s === 'string' && /^[a-z0-9][a-z0-9._:-]{0,63}$/i.test(s) ? s : '?');

function unwrapDataPart(payload) {
  if (!payload || typeof payload !== 'object' || payload.subtype) return payload;
  if (payload.type !== 'message' || !Array.isArray(payload.parts)) return payload;
  const part = payload.parts.find((p) => p?.type === 'DataPart' && p.data && typeof p.data === 'object');
  return part?.data?.subtype ? part.data : payload;
}

/** What a frame nobody took resolves to: the secure agent does not record it, so a repeat is handed on again. */
export const NOT_TAKEN = Object.freeze({ refused: true });

/**
 * Run one handler and resolve to its VERDICT, never reject: the handler's own result when it returned (a handler
 * that did not take the frame says so with `{ refused: true }`), `NOT_TAKEN` when it threw or rejected. The secure
 * agent records a message as taken only on a verdict that is not a refusal, so a frame a handler could not take
 * yet (its sender not folded, its circle not known) stays retryable.
 */
function _runSafe(handler, from, payload, label, logger, ctx = {}) {
  try {
    const r = handler(from, payload, ctx);
    if (r && typeof r.then === 'function') {
      return r.catch((err) => { logger.error?.(`[peer] ${label} failed`, err); return NOT_TAKEN; });
    }
    return Promise.resolve(r);
  } catch (err) {
    logger.error?.(`[peer] ${label} threw`, err);
    return Promise.resolve(NOT_TAKEN);
  }
}
