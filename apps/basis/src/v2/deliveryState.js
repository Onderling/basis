/**
 * basis v2 — the APP half of per-message delivery (labels + the receipt protocol).
 *
 * THE VOCABULARY LIVES IN THE SUBSTRATE now — `@onderling/kring-host/deliveryState` (the
 * substrate-audit's single real extraction, 2026-08-20): the ladder used to be defined here while the
 * package that keys its state map by it hardcoded a second copy, and the two had already diverged.
 * The states, their order, the terminal set and `advanceDelivery` are defined ONCE there (with the
 * full design story — the retired `sent`/`reached-device` rungs, the retry exception, the
 * no-receipts-off-state privacy rule) and re-exported here so every existing import keeps working.
 * The duplicate-vocab guard registers the substrate home, so a re-grown copy fails CI.
 *
 * What REMAINS here is what only the app can own:
 *   • `DELIVERY_LABELS` — state → locale key (wording is a shell concern, `circle.chat.delivery.*`);
 *   • `deliveryAfterSend` — the app's honesty rule for what a send attempt may claim;
 *   • the receipt PROTOCOL — the per-user setting (`receiptPolicy`/`shouldSendReceipt`), the wire
 *     subtype (`RECEIPT_MESSAGE`) and the inbound validator (`receiveReceipt`).
 */

import { DELIVERY, createDeliveryStateMap } from '@onderling/kring-host/deliveryState';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

export {
  DELIVERY, DELIVERY_TERMINAL, DELIVERY_ORDER,
  deliveryStates, isDeliveryState, advanceDelivery,
} from '@onderling/kring-host/deliveryState';

/**
 * Did a send GO OUT, in the secure agent's own terms: anything but `delivered: false`, and not held. A route answers
 * its own shape when it delivers (`{held: false, delivered: true}`, or the transport's raw answer with no `delivered`
 * at all); `{held: true, delivered: false}` is held for later, `{delivered: false}` refused or not acked
 * (createSecureAgent's `notDeliveredThrows`). Counting only `delivered === true` made the Nearby room say it reached
 * nobody while its offer arrived. This is a fact about the wire, not the ladder: what a person is SHOWN about a message
 * is the delivery state above (`deliveryAfterSend`), never this.
 * @param {any} r  a send's answer
 * @returns {boolean}
 */
export function sendWentOut(r) {
  if (!r || typeof r !== 'object') return false;
  if (r.delivered === true) return true;
  return r.held !== true && r.delivered !== false;
}

/** Every state → its locale key. Shared, so web and mobile cannot word the same fact differently. */
export const DELIVERY_LABELS = Object.freeze({
  [DELIVERY.PENDING]:       'circle.chat.delivery.pending',
  [DELIVERY.FAILED]:        'circle.chat.delivery.failed',
  [DELIVERY.UNDELIVERABLE]: 'circle.chat.delivery.undeliverable',
  [DELIVERY.MAYBE]:         'circle.chat.delivery.maybe_received',
  [DELIVERY.STORED]:        'circle.chat.delivery.stored',
});

/** Why a circle line waits while a restored device's history is not back (restoreHold.js): its reason here, and the mark
 *  on its log entry (`payload.heldFor`), so a restart still knows the line and still sends it. */
export const HELD_FOR_HISTORY = 'circle-history';
/** …and while the address this device speaks from is retired in the circle: on a restored device, until the person retires
 *  their other devices; … */
export const HELD_FOR_RETIRE = 'retire-first';
/** … on a restored device that still has to retire the others and that no member answered: they may be away, or may have
 *  retired the address it came back at, which nobody tells it (circleLanes.js). Either way out lets the line go. */
export const HELD_FOR_HISTORY_OR_RETIRE = 'history-or-retire';
/** … on any other, until the new address another device of the person moved to is handed to it. */
export const HELD_FOR_ADDRESS = 'address-moving';
const HELD_REASONS = new Set([HELD_FOR_HISTORY, HELD_FOR_RETIRE, HELD_FOR_HISTORY_OR_RETIRE, HELD_FOR_ADDRESS]);
/** Whether a delivery reason is one of those: the line is kept here and goes by itself. */
export const isHeldReason = (reason) => HELD_REASONS.has(reason);
/** A chat line kept back and not signed yet. Only the device that wrote it signs it, so it stays there until then: the
 *  person's mirror and export leave it out, and one that arrives is refused. */
export const isHeldLine = (e) => e?.type === 'chat-message' && isHeldReason(e.payload?.heldFor) && !e.payload.statement;

/**
 * A failure's reason → its own words, when the fan knew why (`fanOutReason`, kept beside the state by the delivery map).
 * Wins over the state's label; an unknown reason falls back to it. The STATE keeps its shape (glyph, retry).
 */
export const DELIVERY_REASON_LABELS = Object.freeze({
  // the circle's persona has no connection of its own to send on — retrying helps once it has one again
  'persona-no-connection': 'circle.chat.delivery.persona_no_connection',
  // …or the message is HELD for that reason (a hold-forward send): waiting, not failed — it goes out by itself
  'persona-waiting': 'circle.chat.delivery.persona_waiting',
  // a circle line kept while a restored device waits for that circle's history (restoreHold.js): it goes by itself after
  [HELD_FOR_HISTORY]: 'circle.chat.delivery.history_waiting',
  [HELD_FOR_RETIRE]: 'circle.chat.delivery.retire_waiting',
  [HELD_FOR_HISTORY_OR_RETIRE]: 'circle.chat.delivery.history_or_retire_waiting',
  [HELD_FOR_ADDRESS]: 'circle.chat.delivery.address_waiting',
  // a turn to a contact held on this device until it has a connection (no connection point yet): waiting, not failed
  'held': 'circle.chat.delivery.held_waiting',
  // the one person this turn was for could not be reached right now — retrying helps once they are
  'peer-unreachable': 'circle.chat.delivery.peer_unreachable',
  // a turn held for an address this device could not tie to anyone (the send gate), and given up at its time limit
  'unknown-address': 'circle.chat.delivery.unknown_address',
  // still sending after a while, for no reason anyone named (`createAppDeliveryMap`): waiting, not failed
  'waiting-for-connection': 'circle.chat.delivery.waiting_for_connection',
  // refused at the send gate for the wire: the other side refused this build's Basis version (this device is older) …
  'wire-older': 'circle.chat.delivery.wire_older',
  // … or this device refused theirs (they are older): nothing goes until they update
  'wire-peer-older': 'circle.chat.delivery.wire_peer_older',
});

/** Beside a failure: this device let a held copy go (its time ran out, or the hold was full), and nothing sends that one
 *  again but a retry. It has no words of its own; it keeps another member's re-tell from calling the line sent. */
export const HOLD_LET_GO = 'hold-let-go';

/**
 * WHO A LINE STILL WAITS FOR: the `state` of the silent `delivery-state` log entry a circle fan writes when some members
 * had no address yet (`{ msgId, state: 'on-its-way', waiting, reached, of }`). NOT a rung of the ladder — a side fact
 * beside it, like a reason — and never a receipt (the owed re-fan counts only `stored`).
 */
export const DELIVERY_WAITING_ENTRY = 'on-its-way';
/** Its words on the bubble, in place of the rung's while someone waits: `{{reached}}` sent of `{{of}}`. */
export const DELIVERY_WAITING_LABEL = 'circle.chat.delivery.on_its_way';

/**
 * The words BESIDE the rung when the relay gave up on a message (the map's `relayGaveUpOf`): a retry hint, not a rung,
 * not a reason, never synced. The rung keeps its own words; a tap on the hint re-sends under the same id.
 */
export const DELIVERY_RELAY_GAVE_UP_HINT = 'circle.chat.delivery.relay_gave_up_hint';

/** How long a message may say "sending" before it says it is waiting for a connection. */
export const PENDING_SAYS_WAITING_MS = param({ key: 'delivery.pendingSaysWaitingMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });

/**
 * The app's delivery map: the substrate's, plus one duty. A message still `pending` after `PENDING_SAYS_WAITING_MS`, with no
 * reason of its own, gets the reason `waiting-for-connection`, so its chip says "Not sent yet: waiting for a connection"
 * instead of "sending" for ever. The map tells its watchers, so every screen repaints; the state moving on drops the
 * reason (the substrate's rule), so the words clear themselves. Both shells make their map here.
 * @param {{ setTimer?: Function, clearTimer?: Function }} [o]
 */
export function createAppDeliveryMap({ setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (h) => clearTimeout(h) } = {}) {
  const map = createDeliveryStateMap();
  const timers = new Map();
  map.subscribe((id, state) => {
    if (state === DELIVERY.PENDING) {
      // a reason already says why it waits (its own, or the one the timer set and is now notifying): no timer
      if (timers.has(id) || map.reasonOf(id)) return;
      timers.set(id, setTimer(() => {
        timers.delete(id);
        if (map.get(id) === DELIVERY.PENDING && !map.reasonOf(id)) map.set(id, DELIVERY.PENDING, { reason: 'waiting-for-connection' });
      }, PENDING_SAYS_WAITING_MS));
    } else if (timers.has(id)) { clearTimer(timers.get(id)); timers.delete(id); }
  });
  return map;
}

/**
 * What the state becomes after an attempt to send.
 *
 * Always the same answer, and that is the decision rather than a simplification.
 *
 * The transport ack is not evidence we may show: a device acknowledges a message whatever its owner's
 * receipt setting says, so reporting it would make a receipts-off peer identifiable by where their
 * ladder stops (S2/J-D5). And a send with no confirmation is not a success, which is what the retired
 * `sent` state implied (S2/J-D2). So an attempt that left this device is `maybe-received` — it may well
 * have arrived, and we do not know.
 *
 * Positive evidence exists, but only one kind: a receipt the recipient CHOSE to send (`stored`).
 */
export function deliveryAfterSend() {
  return DELIVERY.MAYBE;
}

/**
 * The per-user receipt setting.
 *
 * Governs only the APP-level receipt (the ladder's strongest rung). The transport ack cannot be
 * disabled without disabling delivery itself — it is how the wire works — so this is the only rung
 * there is a choice about.
 *
 * Default ON: it is useful, and the privacy cost is small next to the message content the peer already
 * has. Turning it off is a real choice, and the model is built so that choosing it does not announce
 * itself.
 */
export function receiptPolicy(stored = {}) {
  return Object.freeze({ sendReceipts: stored?.sendReceipts !== false });
}

/**
 * Should I send an app-level receipt for a message I just stored?
 *
 * Deliberately takes the whole policy rather than a boolean, so a call site cannot accidentally pass
 * something truthy and enable a disclosure the user turned off.
 */
export function shouldSendReceipt(policy) {
  return receiptPolicy(policy).sendReceipts === true;
}

/**
 * The wire subtype an app-level receipt travels as.
 *
 * `subtype`, kebab-case — the HOUSE wire convention: the peer router (`makePeerRouter`) dispatches on
 * `payload.subtype`, as every existing peer message does (`circle-chat-message`, `catch-up-offer`, …).
 * The first draft said `kind: 'delivery.receipt'`, which no router would ever have dispatched.
 */
export const RECEIPT_MESSAGE = 'delivery-receipt';

/**
 * Validate an inbound receipt. Same discipline as the room messages: rebuilt not spread, and `from` comes
 * from the wire — a receipt claiming to be from someone else would let a peer mark another person's
 * messages as delivered.
 */
export function receiveReceipt(payload, fromAddress, now = () => Date.now()) {
  if (payload?.subtype !== RECEIPT_MESSAGE) return null;
  const id = typeof payload.messageId === 'string' && payload.messageId.length > 0
    && payload.messageId.length <= 128 ? payload.messageId : null;
  if (!id) return null;
  return Object.freeze({ messageId: id, from: fromAddress ?? null, receivedAt: now() });
}
