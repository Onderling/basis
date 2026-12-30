/**
 * THE LINE UNDER AN ITEM — whether a list item, a task or a noticeboard post this device wrote has left it. An item
 * rides the items lane's fan (`broadcastCircleItems`, under `task:<statement hash>`); the sender's memory says each fan's
 * outcome on the device log (`itemFanEntry`, a silent `delivery-state` entry), and every shell follows the log here into
 * its ONE delivery map, the chat bubbles' map. So the words are the bubble's (`deliveryPresentation`), the 30-second
 * "waiting for a connection" is the app map's, and a held copy that goes out later moves the line on as it moves a
 * bubble (`onHeldSent`, keyed on the same id). An item shows a line only while it has NOT left: once it left there is
 * nothing to say under it (a chat line keeps "sent" in a timeline; an item is not a message).
 */
import { classifyFanOut, fanOutReason } from '@onderling/kring-host/circleBroadcast';
import { DELIVERY } from './deliveryState.js';
import { deliveryPresentation } from './deliverySettings.js';
import { statementRowId } from './itemsRail.js';

/** The items lane's fan op: every item write fans by it. */
export const ITEM_FAN = 'broadcastCircleItems';
/** The states an item's line shows: still here, or stopped. Once it left (maybe-received, stored), none. */
const SHOWN = new Set([DELIVERY.PENDING, DELIVERY.FAILED, DELIVERY.UNDELIVERABLE]);

/**
 * The log entry's payload for one item fan, or null when it is not one (a re-tell to late members alone moves no line:
 * the item left for the others already).
 * @returns {{msgId: string, item: string, state: string, reason?: string}|null}
 */
export function itemFanEntry(op, args, out) {
  if (op !== ITEM_FAN || args?.only || typeof args?.msgId !== 'string' || typeof args?.groupId !== 'string') return null;
  const item = statementRowId(args?.event?.body);
  if (typeof item !== 'string' || !item) return null;
  const reason = fanOutReason(out);
  return { msgId: args.msgId, item, state: classifyFanOut(out), ...(reason ? { reason } : {}) };
}

/**
 * The item an agenda row stands for, as the line under an item is asked: the appointment's store id (an agenda row is
 * the calendar-event item itself, in a circle's agenda and in the merged one) and the circle it is in, when the row
 * names one (a circle's own agenda leaves it to the circle on screen). Both agendas ask by this (`lint-shell-seams`).
 * @param {{id?: string, circleId?: string}} event
 * @returns {{id: string|null, circleId: string|null}}
 */
export function agendaRowItem(event) {
  return { id: typeof event?.id === 'string' && event.id ? event.id : null, circleId: event?.circleId ?? null };
}

/**
 * The item a lists tab row stands for, as the line under an item is asked (`presentationOf` / a shell's
 * `itemDeliveryOf(item)`): the entry's store id (a container tree's node id IS the item's) in the circle the tab shows.
 * Both lists tabs ask by this, so a shell that paints an entry without it is caught (`lint-shell-seams`).
 * @param {{id?: string}} node  a node of the lists service's tree
 * @param {string|null} circleId
 * @returns {{id: string|null, circleId: string|null}}
 */
export function listNodeItem(node, circleId = null) {
  return { id: typeof node?.id === 'string' && node.id ? node.id : null, circleId: circleId ?? null };
}

const itemEntry = (e) => (e?.type === 'delivery-state' && typeof e.payload?.item === 'string' && typeof e.payload?.msgId === 'string'
  && typeof e.payload?.state === 'string' ? e : null);

/**
 * Follow the log's item fan entries into the delivery map, and keep each item's newest write. Read back at start (a
 * restart still knows an item that waits), followed from there.
 * @param {object} a
 * @param {{query: Function, subscribe?: Function}} a.eventLog
 * @param {{get: Function, set: Function, reasonOf?: Function, waitingOf?: Function}} a.deliveryMap
 * @param {number} [a.ttlMs]  how far back an item's write still speaks (the hold's own time)
 * @returns {{ presentationOf: (circleId: string, itemId: string) => object|null,
 *   subscribe: (fn: (circleId: string, itemId: string) => void) => () => void, stop: () => void }}
 */
export function followItemDelivery({ eventLog, deliveryMap, ttlMs = 24 * 60 * 60 * 1000 } = {}) {
  const newest = new Map();   // `${circleId}\u0000${itemId}` → msgId of this device's newest write of it
  const itemOfMsg = new Map();   // msgId → [circleId, itemId]: which item's line a state change of that id moves
  const keyOf = (circleId, itemId) => `${circleId}\u0000${itemId}`;
  const watchers = new Set();
  const tell = (circleId, itemId) => { for (const fn of watchers) { try { fn(circleId, itemId); } catch { /* a watcher never breaks the follow */ } } };
  const apply = (e, { seeding }) => {
    const { msgId, item, state, reason = null } = e.payload;
    const k = keyOf(e.circleId ?? e.payload.circleId, item);
    if (seeding && newest.has(k)) return;   // the log reads newest first: the first seen is the newest
    newest.set(k, msgId);
    itemOfMsg.set(msgId, [e.circleId ?? e.payload.circleId, item]);
    // the ladder only goes up (the map's rule): a later 'pending' for an id that already left is a retry, and a retry is
    // an act this entry is not; so a fan's outcome lands only on an id the map does not know yet or still holds pending
    const now = deliveryMap.get(msgId);
    if (now == null || now === DELIVERY.PENDING) deliveryMap.set(msgId, state, reason ? { reason } : undefined);
  };
  let entries = [];
  try { entries = eventLog?.query?.({}) ?? []; } catch { entries = []; }
  const since = Date.now() - ttlMs;
  for (const raw of entries) { const e = itemEntry(raw); if (e && (e.ts ?? 0) >= since) apply(e, { seeding: true }); }
  const stop = typeof eventLog?.subscribe === 'function'
    ? eventLog.subscribe((raw) => { const e = itemEntry(raw); if (e) apply(e, { seeding: false }); })
    : () => {};
  // the map moves an id (a fan's outcome, the 30 s words, a held copy that went out): the item whose newest write it is
  const offMap = typeof deliveryMap?.subscribe === 'function'
    ? deliveryMap.subscribe((msgId) => {
      const at = itemOfMsg.get(msgId);
      if (at && newest.get(keyOf(at[0], at[1])) === msgId) tell(at[0], at[1]);
    })
    : null;
  return {
    subscribe(fn) { if (typeof fn !== 'function') return () => {}; watchers.add(fn); return () => watchers.delete(fn); },
    presentationOf(circleId, itemId) {
      const msgId = newest.get(keyOf(circleId, itemId));
      if (!msgId) return null;
      const state = deliveryMap.get(msgId);
      if (!SHOWN.has(state)) return null;
      return deliveryPresentation(state, { reason: deliveryMap.reasonOf?.(msgId) ?? null });
    },
    stop: () => { if (typeof stop === 'function') stop(); if (typeof offMap === 'function') offMap(); watchers.clear(); },
  };
}
