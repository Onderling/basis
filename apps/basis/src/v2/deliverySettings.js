/**
 * basis v2 — the two delivery settings, and how a message row shows its state.
 *
 * Both settings are per user and per device, and they pull in opposite directions on purpose:
 *
 *   • **send delivery updates** (default ON) — whether MY app confirms to a sender that I stored their
 *     message. Turning it off is a privacy choice about what I emit.
 *   • **allow address fallback** (default OFF) — whether MY messages may route over my one global key when
 *     a per-circle address is unknown. Turning it on is a privacy cost I accept to be reachable.
 *
 * One is "say less about me", the other is "reveal more about me to be reachable". Keeping them in one
 * module is deliberate: they are the two knobs on the same question — *how much does the network learn in
 * exchange for the message getting there* — and a person deciding one is in the frame of mind to decide the
 * other.
 *
 * ── The rendering rule ───────────────────────────────────────────────────────────────────────────────────
 * `deliveryLabelFor` returns a locale key or **null**, and null means *render nothing*. It never returns a
 * "no information" label, because a persistent "unknown" badge on every message from a person who has
 * receipts off is precisely the disclosure `deliveryState.js` refuses to make — it would let anyone spot
 * the setting by looking at a conversation.
 */
import { contactParts } from './contactId.js';
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { jsonKv } from './localStoreSeal.js';
import { CHAT_KIND } from './conversationKinds.js';
import {
  DELIVERY, DELIVERY_TERMINAL, DELIVERY_LABELS, DELIVERY_REASON_LABELS, DELIVERY_WAITING_ENTRY, DELIVERY_WAITING_LABEL, isHeldLine, isHeldReason, HOLD_LET_GO, HELD_FOR_RETIRE, HELD_FOR_HISTORY_OR_RETIRE, DELIVERY_RELAY_GAVE_UP_HINT, isDeliveryState, shouldSendReceipt, receiveReceipt, RECEIPT_MESSAGE,
} from './deliveryState.js';

/** Both settings, with their defaults. Only an explicit boolean changes one. */
export function deliverySettings(stored = {}) {
  return Object.freeze({
    // Default ON — useful, and the cost is small next to the message content the peer already has.
    sendReceipts: stored?.sendReceipts !== false,
    // Default OFF — the private behaviour is what you get without choosing (Frits, 2026-07-28).
    allowFallback: stored?.allowFallback === true,
  });
}

/** localStorage IO (web). One key, both settings — they are decided together. */
export function localStorageDeliveryIo(storage = globalThis.localStorage, key = storageName('delivery')) {
  return deliveryIoOver(storage, key);
}

/** AsyncStorage IO (mobile). */
export function asyncStorageDeliveryIo(AsyncStorage, key = storageName('delivery')) {
  return deliveryIoOver(AsyncStorage, key);
}

/** Both shells' io: one plain key, read through `getJson` — a value that does not parse is kept, the save after it
 *  refused, and said (the device's one notice); the defaults hold meanwhile. */
function deliveryIoOver(storage, key) {
  const kv = storage ? jsonKv(storage, { name: 'the delivery settings', kind: 'settings' }) : null;
  return {
    load: async () => { try { return (kv ? await kv.getJson(key) : null) ?? {}; } catch { return {}; } },
    save: async (v) => { try { await kv?.setItem(key, JSON.stringify(v ?? {})); } catch { /* ignore: quota, or a kept value */ } },
  };
}

/**
 * Change hook (batch 4) — same module-global shape as `setAddressFallbackReportHook`. The agent reads
 * `allowFallback` LIVE through a host-held cache; on mobile the My-data screen owns its OWN store
 * instance over the same AsyncStorage key, so without a notify the host's cache goes stale until
 * reboot and a flipped toggle would not reach the send path. Every store's `set()` fires it.
 */
let _onDeliverySettingsChanged = null;
export function setDeliverySettingsChangedHook(fn) {
  _onDeliverySettingsChanged = typeof fn === 'function' ? fn : null;
}

/**
 * A tiny store over that IO, mirroring `relayPref.js` so both shells wire it the same way.
 */
export function createDeliverySettingsStore({ load, save } = {}) {
  let current = null;
  return {
    async get() {
      if (current) return current;
      let stored = {};
      try { stored = (await load?.()) ?? {}; } catch { stored = {}; }
      current = deliverySettings(stored);
      return current;
    },
    async set(patch) {
      const base = await this.get();
      current = deliverySettings({ ...base, ...patch });
      try { await save?.({ ...current }); } catch { /* a failed save must not pretend it changed */ }
      try { _onDeliverySettingsChanged?.(current); } catch { /* a listener must not break the set */ }
      return current;
    },
  };
}

/**
 * The label for a message's delivery state, or null when there is nothing honest to show.
 *
 * @param {string} state              from `deliveryState.js`
 * @param {object} [opts]
 * @param {boolean} [opts.mine=true]  only MY messages carry delivery state — showing it on someone else's
 *   would be reporting on their sending, which is not mine to display
 */
export function deliveryLabelFor(state, { mine = true } = {}) {
  if (!mine) return null;
  if (!isDeliveryState(state)) return null;   // unknown ⇒ show nothing, never an "unknown" badge
  return DELIVERY_LABELS[state] ?? null;
}

/**
 * Attach delivery state to chat rows.
 *
 * Rows come from the one projector; delivery lives beside them (it is about the send, not the entry), so
 * this joins the two rather than pushing delivery into the log — a message that was re-sent has one entry
 * and several attempts, and the log is not the place to record that.
 *
 * @param {object[]} rows
 * @param {Map<string,string>|object} deliveryById   messageId → state
 * @param {(row: object) => boolean} [isMine]
 */
export function withDelivery(rows, deliveryById, isMine = (r) => r?.mine === true) {
  const get = deliveryById instanceof Map
    ? (id) => deliveryById.get(id)
    : (id) => deliveryById?.[id];

  return (Array.isArray(rows) ? rows : []).map((row) => {
    const mine = !!isMine(row);
    const state = get(row?.id);
    const labelKey = deliveryLabelFor(state, { mine });
    return labelKey ? { ...row, delivery: state, deliveryLabelKey: labelKey } : row;
  });
}

/**
 * How a state is PRESENTED — glyph, whether it is retryable, and whether it shows at all.
 *
 * Extracted 2026-07-28 from an if/else chain in `circleView.js` that hardcoded three states and their
 * locale keys. That chain was the *second* implementation of state→label (the first being `DELIVERY_LABELS`)
 * and it had a concrete cost, not just a stylistic one: it knew nothing of the far-end states, so
 * `reached-device` and `stored` would have rendered as silence in the one place they matter.
 *
 * `show: false` is the happy path staying clean — `sent` and `pending`-after-success add nothing to a
 * timeline. `retryable` is the only state a tap can help.
 */
/**
 * The marks, as text in the grey of the line (never an emoji, so they follow the font, the size and the dark or light
 * mode): a clock while it is still here, one tick once it left, two ticks once their app has it (Frits 2026-12-28/29).
 * Two ticks say what "Their app has it" says, never that it was read: there is no third mark and the ticks never take
 * a colour. A failure keeps its own shapes, in the warning colour, so it can never pass for a quiet state.
 */
export const DELIVERY_MARKS = Object.freeze({
  clock: '\u25F7',
  tick:  '\u2713',
  ticks: '\u2713\u2713',
  warn:  '\u26A0\uFE0E',
  no:    '\u2298',
});

export const DELIVERY_PRESENTATION = Object.freeze({
  // ── The ordinary states: a mark alone, the words behind a tap (and always the screen reader's label) ─────────────
  // `wordsInView: false` is the line staying short where nothing is asked of the person.
  pending:          { glyph: DELIVERY_MARKS.clock, tone: 'muted', show: true, retryable: false, wordsInView: false },
  // One tick, where a message rests whenever the other side has not chosen to confirm: identical whether they are
  // offline or have receipts off (decisions.md, the delivery ladder).
  'maybe-received': { glyph: DELIVERY_MARKS.tick,  tone: 'muted', show: true, retryable: true,  wordsInView: false },
  stored:           { glyph: DELIVERY_MARKS.ticks, tone: 'muted', show: true, retryable: false, wordsInView: false },
  // ── Failure keeps its own shapes and its words in view: the tap is the retry, so the words cannot sit behind it ───
  failed:           { glyph: DELIVERY_MARKS.warn,  tone: 'warn',  show: true, retryable: true,  wordsInView: true },
  // Permanent (e.g. a member has no published key). Shown, but no retry — retrying cannot help.
  undeliverable:    { glyph: DELIVERY_MARKS.no,    tone: 'warn',  show: true, retryable: false, wordsInView: true },
});

/** The holds that wait for something the PERSON must do: their words stay in view (a clock alone would hide it). */
const WAITS_ON_THE_PERSON = new Set([HELD_FOR_RETIRE, HELD_FOR_HISTORY_OR_RETIRE]);
/** Reasons that say the line waits and goes by itself: drawn as the clock, whatever rung it is on. */
const WAITS_BY_ITSELF = new Set(['waiting-for-connection', 'held', 'persona-waiting']);

/** The short words beside the tick while some recipients wait for an address ("2 of 5"). */
export const DELIVERY_WAITING_SHORT_LABEL = 'circle.chat.delivery.on_its_way_short';

/** How to draw one state, or null when it should not appear. Pairs with `deliveryLabelFor`. */
export function deliveryPresentation(state, { mine = true, reason = null, waiting = null, relayGaveUp = null } = {}) {
  if (!mine || !isDeliveryState(state)) return null;
  const p = DELIVERY_PRESENTATION[state];
  if (!p?.show) return null;
  // THE RELAY GAVE UP (the map's `relayGaveUpOf`): the relay's word, not this device's, so the rung stays (mark, tone,
  // words) and a retry hint sits BESIDE it (`hintKey`), with a tap that re-sends under the same id: its words in view,
  // since the tap is the retry. Not on a terminal state (it has its own words and retry) nor on `stored` (a receipt
  // outranks it). decisions.md 2026-07-29 + 2026-11-26.
  if (relayGaveUp && state !== DELIVERY.STORED && !DELIVERY_TERMINAL.includes(state)) {
    const base = deliveryPresentation(state, { mine, reason, waiting });
    return { ...base, retryable: true, wordsInView: true, hintKey: DELIVERY_RELAY_GAVE_UP_HINT };
  }
  // WHO IT STILL WAITS FOR (the map's `waitingOf`): while some recipients wait for an address, the line says the count
  // beside the tick ("2 of 5"), the whole sentence behind the tap; a failure's words win over it, and the rung's return
  // once nobody waits. The claim (tone, retry) stays the state's: the side fact changes the words, never the claim.
  if (waiting && waiting.of > 0 && !DELIVERY_TERMINAL.includes(state)) {
    const vars = { reached: waiting.sent, of: waiting.of };
    return { state, glyph: p.glyph, tone: p.tone, retryable: p.retryable, wordsInView: false, labelKey: DELIVERY_WAITING_LABEL, labelVars: vars, shortKey: DELIVERY_WAITING_SHORT_LABEL, shortVars: vars };
  }
  // why it failed or waits, in its own words, when the delivery map knows (`reasonOf`)
  const reasonKey = typeof reason === 'string' ? (DELIVERY_REASON_LABELS[reason] ?? null) : null;
  const terminal = DELIVERY_TERMINAL.includes(state);
  // a hold or a wait is the clock on any rung short of a failure; one that waits on the person keeps its words
  const waits = !terminal && state !== DELIVERY.STORED && (isHeldReason(reason) || WAITS_BY_ITSELF.has(reason));
  const glyph = waits ? DELIVERY_MARKS.clock : p.glyph;
  const wordsInView = p.wordsInView || (waits && WAITS_ON_THE_PERSON.has(reason));
  // `tone` is a NAME, not a colour value: the shells map it to their own palette.
  return { state, glyph, tone: p.tone, retryable: p.retryable, wordsInView, labelKey: reasonKey ?? DELIVERY_LABELS[state] };
}

/**
 * WHAT A DELIVERY CHIP SAYS, as one key: it moves whenever the mark or the words move (the state, the reason's words,
 * the count it still waits for, the relay's give-up hint). A chip a tap opened stays open for one key, so it closes
 * again when what it says changes; web repaints a new chip then, the same.
 * @param {ReturnType<typeof deliveryPresentation>} p
 * @returns {string|null}
 */
export function deliveryShownKey(p) {
  if (!p) return null;
  const vars = p.labelVars ? `${p.labelVars.reached ?? ''}/${p.labelVars.of ?? ''}` : '';
  return [p.state, p.glyph, p.labelKey, vars, p.hintKey ?? ''].join('|');
}

/**
 * ⚠️ **There is no `recordDelivery` here, deliberately.**
 *
 * Storing per-message delivery state already exists: `createDeliveryStateMap` in
 * `@onderling/kring-host/deliveryState`, shared by both shells since δ.2, with subscriptions and pruning.
 * A second store would be a third implementation of one idea — the exact failure
 * `docs/conventions/shared-vocabularies.md` was written about, found by following its own advice.
 *
 * That map now carries the full ladder and the forward-only rule. Use it:
 *
 *     import { createDeliveryStateMap } from '@onderling/kring-host/deliveryState';
 *     map.set(msgId, deliveryAfterSend(outcome));   // monotonic, retry-aware
 *     map.get(msgId);                               // → a state for `deliveryLabelFor`
 */

/**
 * The receipt SENDER — wired to the inbox's `onStored` hook.
 *
 * Policy lives here, not in the inbox, and two refusals carry it:
 *
 *   • **only `source: 'receiver'`.** The inbox also inserts from the rehydrator, catch-up and pod replay —
 *     firing receipts there would confirm months of history to peers on every boot, and to people who have
 *     long since left. A receipt is about a message that just ARRIVED, once.
 *   • **the setting is read PER MESSAGE**, not captured at wiring time, so flipping "stop confirming"
 *     takes effect on the very next message — and reading it can fail without breaking the receive path.
 *
 * @param {object} deps
 * @param {() => Promise<object>|object} deps.getSettings   → `{ sendReceipts }` (the delivery store's get)
 * @param {(address: string, payload: object) => Promise<any>} deps.sendTo
 * @param {{warn?: Function}} [deps.logger]
 * @returns {(stored: { msgId, fromPeerAddr, source, circleId?, via? }) => Promise<void>}
 */
export function makeReceiptSender({ getSettings, sendTo, logger = console } = {}) {
  return async function onStored({ msgId, fromPeerAddr, source, circleId = null, sendAs = null, via = null } = {}) {
    if (source !== 'receiver' || !msgId || !fromPeerAddr) return;
    // If the settings cannot be READ, no receipt goes out. The store's default is ON, but "we could not
    // check" is not "on": a user who turned receipts off and then hit a broken store would otherwise start
    // confirming again — an error leaking a choice. Silence is recoverable; a sent receipt is not.
    let settings;
    try { settings = await (typeof getSettings === 'function' ? getSettings() : getSettings); }
    catch { return; }
    if (!settings || !shouldSendReceipt(settings)) return;
    // The receipt goes back INSIDE the circle the message arrived in: with `circleId` the agent signs it as
    // the per-circle identity and routes it over the circle's own points. Unscoped it would leave as the
    // canonical identity, and the recipient's roster authorizer refuses that from a member who has a
    // per-circle address — verified, dropped, and the sender's chip stuck at `maybe-received` forever.
    // `via`: the place the message came from sends its own receipt back (the Nearby room speaks only as its room key,
    // nearbyRoomBinding.js); this sender keeps the policy and never chooses an identity for it.
    const receipt = { subtype: RECEIPT_MESSAGE, messageId: msgId };
    try {
      if (typeof via === 'function') await via(fromPeerAddr, receipt);
      else await sendTo(fromPeerAddr, receipt, circleId ? { circleId } : (sendAs ? { sendAs } : {}));   // `sendAs`: the persona a contact is filed under
    }
    catch (err) { logger?.warn?.('[delivery] receipt send failed (best-effort):', err?.message ?? err); }
  };
}

/**
 * Apply an inbound receipt to the shared per-message map.
 *
 * Validation first (`receiveReceipt`: rebuilt, `from` off the wire), then advance to `stored` — the map's
 * own monotonic rule handles ordering.
 *
 * ── Why the id must already be known (S6 · J-A5, 2026-07-29) ─────────────────────────────────────────
 * `receiveReceipt` takes the sender off the wire, which stops a payload naming someone else. That is only
 * half the job: the sender was then **discarded**, and the receipt applied whatever it named. So anyone
 * able to send this device a peer message could mark any message id `stored` — and an id that did not
 * exist was created, which is attacker-controlled growth in a map that nothing bounds.
 *
 * The gate is the map's own key set. Every message this device SENDS is marked `pending` before the
 * fan-out starts, so the keys are exactly "messages I sent". A receipt for anything else — a message
 * somebody else sent, or one that never existed — is now refused rather than believed. That is the whole
 * of what a receipt is for: advancing my own send.
 *
 * What this does NOT close, stated plainly: a genuine recipient of my message can still send its receipt
 * early, so `stored` can be claimed before it is true by someone who really is in the circle. Closing
 * that needs the per-message recipient set, which this module does not hold — hence `isRecipient`, an
 * optional host-injected predicate. Absent, the check degrades to the id gate above rather than to
 * nothing, and never to refusing honest receipts.
 *
 * ⚠️ **Group semantics, stated rather than hidden:** the δ.2 map is per-MESSAGE, so in a circle of five,
 * `stored` means *at least one member's app stored it*. That is honest for a pairwise chat and an
 * approximation for a group; per-recipient states are a refinement recorded in DECISIONS-FOR-REVIEW, not
 * quietly implied by the label.
 *
 * @param {object} payload           the inbound wire payload
 * @param {string|null} fromAddress  the sender, off the wire — never from the payload
 * @param {{get:Function, set:Function}} deliveryMap
 * @param {{ isRecipient?: (from: string|null, msgId: string) => boolean }} [opts]
 * @returns {boolean} whether a valid receipt was applied
 */
/**
 * The receipt RECEIVER — the counterpart of `makeReceiptSender`, and the host wiring `applyReceipt`'s
 * `isRecipient` seam has been waiting for.
 *
 * The seam existed and neither shell passed it, which meant the fail-closed predicate was never exercised
 * and anyone who could send this device a peer message could advance one of its own bubbles to `stored` —
 * i.e. make your app claim their device received something it did not. The check has to live somewhere
 * that knows two things `deliverySettings.js` deliberately does not:
 *
 *   1. **which circle a message went to** — read back off the append-only log, where the optimistic local
 *      append stamped `payload.circleId` at send time. The message id alone says nothing.
 *   2. **who that circle's members are** — the roster, which is the same trail-derived projection the
 *      fan-out itself iterates (`listGroupMembers` → `projectCircleRoster`), so the set that may confirm
 *      a message cannot drift from the set the message was sent to.
 *
 * A member is matched on ANY address the roster knows for them (per-circle address, signing key, webid):
 * the receipt comes back over whichever route their device happens to be using, and accepting only the
 * one the fan-out picked would refuse honest receipts from the same person.
 *
 * ── The one case that must NOT fail closed ───────────────────────────────────────────────────────────
 * When the roster cannot be determined at all — no circle on the entry, the skill call fails, an empty
 * result — this passes NO predicate rather than a predicate that says no. `applyReceipt` then still
 * enforces its id gate ("a receipt may only advance a message THIS device sent"), which is exactly the
 * behaviour before this existed. The alternative is worse than the hole it closes: a check that refuses
 * every receipt whenever a local read hiccups turns "your message may have arrived" into a permanent
 * verdict, and the user cannot tell the two apart. Refusing a spoof is worth doing; silently refusing the
 * truth is the failure this whole delivery vocabulary exists to avoid.
 *
 * @param {object} deps
 * @param {{get:Function, set:Function}} deps.deliveryMap        the shared δ.2 map
 * @param {{query:Function}} deps.eventLog                       to resolve msgId → circleId
 * @param {(circleId: string) => Promise<Array<object>>} deps.listCircleMembers  roster rows for a circle
 * @returns {(payload: object, fromAddress: string|null) => Promise<boolean>} whether a receipt was applied
 */
/**
 * The DM half of "who may confirm my message": a receipt for a turn I sent to a CONTACT may come only from that contact —
 * their canonical address, or any address the pair circle's roster knows for them (their other device writes from
 * another per-circle address). The channel remembers which contact each of my turns went to (`contactOfMessage`); the
 * pair roster supplies the circle's addresses. Null when the id is not a contact turn of mine, or nothing can be read:
 * no opinion, never "nobody" (the receiver's fail-open rule, below).
 *
 * @param {{ channel: {contactOfMessage?: Function}|null, pair: {rosterAddressesFor?: Function}|null }} deps
 * @returns {(msgId: string) => Promise<Set<string>|null>}
 */
export function contactReceiptAddresses({ channel = null, pair = null } = {}) {
  return async function addressesForContactTurn(msgId) {
    let sent = null;
    try { sent = channel?.contactOfMessage?.(msgId) ?? null; } catch { sent = null; }
    if (!sent) return null;
    const addresses = new Set([contactParts(sent.contactId).webid, sent.peerAddr].filter((v) => typeof v === 'string' && v));
    if (sent.contactId && typeof pair?.rosterAddressesFor === 'function') {
      try { const r = await pair.rosterAddressesFor(sent.contactId); for (const a of r?.addresses ?? []) addresses.add(a); } catch { /* the canonical addresses stand */ }
    }
    return addresses.size ? addresses : null;
  };
}

export function makeReceiptReceiver({ deliveryMap, eventLog, listCircleMembers, contactAddressesOf = null, removeHeld = null } = {}) {
  /** circleId → Set of every address the roster knows for its members. */
  const byCircle = new Map();

  const circleIdOfMessage = (msgId) => {
    try {
      const evt = eventLog?.query?.()?.find((e) => e?.id === msgId);
      const cid = evt?.payload?.circleId;
      return typeof cid === 'string' && cid ? cid : null;
    } catch { return null; }
  };

  async function addressesFor(circleId, { refresh = false } = {}) {
    if (!refresh && byCircle.has(circleId)) return byCircle.get(circleId);
    let rows = [];
    try { rows = (await listCircleMembers?.(circleId)) ?? []; } catch { rows = []; }
    // No roster ⇒ no opinion (see above), NOT "nobody".
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const addrs = new Set();
    for (const m of rows) {
      for (const v of [m?.circleAddress, m?.pubKey, m?.signingPublicKey, m?.addr, m?.stableId, m?.webid]) {
        if (typeof v === 'string' && v) addrs.add(v);
      }
    }
    if (addrs.size === 0) return null;
    byCircle.set(circleId, addrs);
    return addrs;
  }

  return async function onReceipt(payload, fromAddress) {
    const msgId = typeof payload?.messageId === 'string' ? payload.messageId : null;
    const circleId = msgId ? circleIdOfMessage(msgId) : null;
    let allowed = circleId ? await addressesFor(circleId) : null;
    // Not a circle message: a turn to a CONTACT, when the host can say which — then only that contact may confirm it
    // (`contactReceiptAddresses`). Unknown ⇒ no opinion, the id gate alone, as for a circle whose roster cannot be read.
    if (!circleId && msgId && typeof contactAddressesOf === 'function') {
      try { allowed = (await contactAddressesOf(msgId)) ?? null; } catch { allowed = null; }
    }
    // Someone who joined since this circle's roster was last read is a recipient we have not heard of
    // yet, not an impostor — re-read once before refusing them.
    if (circleId && allowed && typeof fromAddress === 'string' && !allowed.has(fromAddress)) {
      allowed = await addressesFor(circleId, { refresh: true });
    }
    const applied = applyReceipt(payload, fromAddress, deliveryMap, allowed
      ? { isRecipient: (from) => typeof from === 'string' && allowed.has(from) }
      : {});
    // Receipt-keyed OUTBOX removal: this peer's app confirmed the message arrived (by whatever path),
    // so any copy still held for THEM is obsolete — without this, the presence flush re-sends what
    // they already have. Per-peer by construction (the receipt's own sender), never global: in a
    // circle, one member's receipt says nothing about the copy owed to a still-offline member. Only
    // after a VALIDATED receipt — an impostor's receipt must not empty a queue either.
    if (applied && typeof removeHeld === 'function' && typeof fromAddress === 'string' && msgId) {
      try { removeHeld({ addr: fromAddress, msgId }); } catch { /* the map advance already stands */ }
    }
    // The receipt lands on the ONE log as a silent `delivery-state` entry (the kind existed in the
    // entry-kind table, declared and unwritten, SHORT retention). This is what makes the delivery
    // ladder a PROJECTION instead of process memory: after a restart, `rehydrateDeliveryState`
    // rebuilds the map from these entries, and the owed re-fan skips what was already confirmed —
    // the durable outbox without a second store.
    if (applied && msgId) {
      try {
        eventLog?.appendSilentEntry?.({
          circleId: circleId ?? undefined,
          kind: 'delivery-state',
          payload: { msgId, state: DELIVERY.STORED, from: fromAddress ?? null },
        });
      } catch { /* the live map advance already stands; the log copy is the restart's concern */ }
    }
    return applied;
  };
}

/**
 * Rebuild the delivery map from the ONE log after a restart — the outbox-as-PROJECTION half of the
 * durable-sender design (recorded 2026-08-18: no duplicate store; "what is still owed" is derivable).
 *
 * Two passes, both bounded by the hold TTL:
 *   1. every chat message THIS device sent (its own render entries) seeds `maybe-received` — it left
 *      here in a previous run, and that is exactly what the ladder may honestly claim. Seeding also
 *      restores the receipt gate's key set ("a receipt may only advance a message I sent"), which an
 *      empty post-restart map silently broke: receipts arriving after a reboot were refused.
 *      A line the restore's hold still keeps did not leave: it waits, with that reason, until the log shows it signed.
 *   2. every logged `delivery-state` receipt advances its message to `stored` — the map's monotonic
 *      rule keeps ordering honest.
 *
 * @param {object} a
 * @param {{query: Function}} a.eventLog
 * @param {{get: Function, set: Function}} a.deliveryMap
 * @param {string} a.localActor   the actor label this shell stamps on its OWN sends
 * @param {number} [a.ttlMs]      how far back a send can still be "owed" (the hold TTL)
 * @returns {{ seeded: number, stored: number, waiting: number, stop: () => void }}  `stop` ends the follow of the log
 */
export function rehydrateDeliveryState({ eventLog, deliveryMap, localActor, ttlMs = 24 * 60 * 60 * 1000 } = {}) {
  if (typeof eventLog?.query !== 'function' || typeof deliveryMap?.set !== 'function') return { seeded: 0, stored: 0, waiting: 0, stop: () => {} };
  let entries = [];
  try { entries = eventLog.query({}) ?? []; } catch { entries = []; }
  const now = Date.now();
  let seeded = 0; let stored = 0;
  for (const e of entries) {
    // a line the restore's hold still keeps did not leave: it waits, however old it is
    if (isHeldLine(e) && typeof e.id === 'string' && e.actor === localActor && deliveryMap.get(e.id) == null) { deliveryMap.set(e.id, DELIVERY.PENDING, { reason: e.payload.heldFor }); continue; }
    if (e?.type === CHAT_KIND && e?.actor === localActor && typeof e.id === 'string'
      && (now - (e.ts ?? 0)) <= ttlMs && deliveryMap.get(e.id) == null) {
      deliveryMap.set(e.id, DELIVERY.MAYBE);
      seeded += 1;
    }
  }
  for (const e of entries) {
    if (e?.type === 'delivery-state' && e?.payload?.state === DELIVERY.STORED
      && typeof e.payload.msgId === 'string' && deliveryMap.get(e.payload.msgId) != null) {
      deliveryMap.set(e.payload.msgId, DELIVERY.STORED);
      stored += 1;
    }
  }
  // 3. WHO A LINE STILL WAITS FOR — the side fact, from the NEWEST `on-its-way` entry per line I sent (the log is
  //    most-recent-first), and FOLLOWED from here on: the re-tell that reaches the rest writes the next entry, and the
  //    bubble's words follow it on every shell that rehydrates (the one projection, never a copy per shell).
  let waiting = 0;
  const seen = new Set();
  for (const e of entries) {
    const msgId = waitingEntryMsgId(e);
    if (!msgId || seen.has(msgId)) continue;
    seen.add(msgId);
    if (deliveryMap.get(msgId) == null || (now - (e.ts ?? 0)) > ttlMs) continue;
    if (applyWaiting(deliveryMap, e.payload)) waiting += 1;
  }
  const stop = typeof eventLog.subscribe === 'function' && typeof deliveryMap.setWaiting === 'function'
    ? eventLog.subscribe((e) => {
      // …and a line the restore's hold kept is signed now: it goes out (chatRail.signHeld), so its words move on
      if (e?.type === CHAT_KIND && isHeldReason(deliveryMap.reasonOf?.(e.id))) {
        if (e.payload?.statement?.sig) deliveryMap.set(e.id, DELIVERY.MAYBE);
        else if (isHeldLine(e)) deliveryMap.set(e.id, DELIVERY.PENDING, { reason: e.payload.heldFor });   // it waits for something else now
      }
      // …and a line whose refused copies were told again (lateRecipientWaits.js): what a tap on retry does to the bubble
      if (e?.type === 'delivery-state' && e.payload?.retold === true) applyRetold(deliveryMap, e.payload);
      const msgId = waitingEntryMsgId(e);
      if (msgId && deliveryMap.get(msgId) != null) applyWaiting(deliveryMap, e.payload);
    })
    : () => {};
  return { seeded, stored, waiting, stop };
}

/** Only a FAILED bubble moves, and not one this device let a held copy of go: that copy is told again by nobody. */
function applyRetold(deliveryMap, { msgId, state, reason = null }) {
  if (deliveryMap.get(msgId) !== DELIVERY.FAILED || deliveryMap.reasonOf?.(msgId) === HOLD_LET_GO) return;
  deliveryMap.set(msgId, DELIVERY.PENDING, reason ? { reason } : undefined);
  if (state === DELIVERY.MAYBE) deliveryMap.set(msgId, DELIVERY.MAYBE);
}
const waitingEntryMsgId = (e) => (e?.type === 'delivery-state' && e?.payload?.state === DELIVERY_WAITING_ENTRY && typeof e.payload.msgId === 'string' ? e.payload.msgId : null);
/** `{ sent, of }` while someone waits, cleared when nobody does. `sent` is the fan's count of sends — never receipts. */
function applyWaiting(deliveryMap, payload) {
  if (typeof deliveryMap?.setWaiting !== 'function') return false;
  const waits = Array.isArray(payload?.waiting) && payload.waiting.length > 0;
  deliveryMap.setWaiting(payload.msgId, waits ? { sent: Number(payload.reached) || 0, of: Number(payload.of) || 0 } : null);
  return waits;
}

export function applyReceipt(payload, fromAddress, deliveryMap, { isRecipient = null } = {}) {
  const receipt = receiveReceipt(payload, fromAddress);
  if (!receipt || typeof deliveryMap?.set !== 'function') return false;
  // A receipt may only advance a message THIS device sent. `get` returns null/undefined for an id the
  // map never had; both mean the same thing here.
  if (typeof deliveryMap.get !== 'function') return false;
  const known = deliveryMap.get(receipt.messageId);
  if (known === null || known === undefined) return false;
  // …and, where the host can tell us, only from someone the message actually went to.
  if (typeof isRecipient === 'function') {
    let ok = false;
    try { ok = isRecipient(receipt.from, receipt.messageId) === true; } catch { ok = false; }
    if (!ok) return false;
  }
  deliveryMap.set(receipt.messageId, DELIVERY.STORED);
  return true;
}
