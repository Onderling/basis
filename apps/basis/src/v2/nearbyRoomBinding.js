/**
 * basis v2 — binding the Nearby room to the wire, and holding the room while the screen is away.
 *
 * The room's objects and rules exist (`nearbyAsks.js`, `nearbyRoom.js`, `nearbyInvites.js`), the carrier
 * exists (`nearbyAskChannel.js` — one thin seam over `sendTo`), and the controller (`nearbyScreen.js`) takes
 * them as dependencies. What neither shell ever did was hand them over (found 2026-08-30 on the phone):
 * "Ask the room", "Show my card", room chat and broadcast invites returned `no-channel` on both shells.
 *
 * This is that hand-over, shared so both shells — and a Node companion — compose the same thing:
 *
 *   • OUTBOUND: one `createAskChannel` over `sendPeerMessage`, fanning to the room's current peers. The
 *     controller speaks it for every kind (`broadcast`, `broadcastKind`, `sendAnswer`).
 *   • INBOUND: one router by subtype. Each payload goes through the module that OWNS its shape
 *     (`receiveAsk`, `receiveAnswer`, `receiveCard`, `receiveChatMessage`, `receiveInvite`) — the field
 *     set rebuilt, never spread; `from` taken from the WIRE, never the payload — and then to whoever
 *     subscribed. An unknown subtype is not ours: `onPeerMessage` returns false.
 *
 * THE ROOM OUTLIVES THE SCREEN (Frits, after the two-phone walk of 2026-08-30). The screen subscribes only
 * while it is open, but the room is the people around you, not your tab: an ask that arrived while you
 * were in a thread, the card someone showed, the line someone said — all were gone when the screen came
 * back. So the binding HOLDS the room's state and replays it to the next subscriber:
 *   • asks — live ones (own expiry, room cap), dropped once this device answered them;
 *   • cards — the latest per peer, while that peer is still listed;
 *   • chat — recent lines (bounded), while the peers are listed; nothing is kept once the room empties
 *     (decision G: "nothing here is kept, leaving forgets it" still holds — leaving the ROOM, not the tab);
 *   • invites — live ones (their own short expiry).
 * And it RE-TELLS ITSELF TO A NEWCOMER: when a peer appears, they get my live asks, my card (if shown) and
 * my live invites, so arriving late means seeing the room as it is. Chat is not re-told — a conversation
 * you were not in is not yours to receive.
 *
 * PRESENCE. A room of key fragments is unreadable. On arrival each device also sends `nearby-presence`
 * `{ label }` — the face this device chose for the room (`myFace`), a handle at minimum — and the screen
 * puts it on the row. It is a label, never an identifier (PLAN-nearby §3: two Annas are shown as two).
 *
 * HEARD, NOT SENT. Every room payload carries a `msgId` (the object's own id), which is what the app's
 * delivery honesty already keys on: the receiving shell answers a landed ask/card/chat/invite with the
 * SAME `delivery-receipt` it answers chat with (`makeReceiptSender`, the person's "confirm receipt"
 * setting included), and the sender's shell applies it to the SAME delivery map. The binding adds only
 * the count — which peers confirmed which msgId — because a room ask goes to many and "heard by 2" is
 * the number the asker wants. No second receipt path: `setLandedHook` is the receipt sender, `onReceipt`
 * is fed from the shell's existing receipt handler, `deliveryMap` is the shell's map.
 *
 * WHO MAY SPEAK. No roster vouches for a stranger, and the circle sender authorisation lets anything
 * correctly signed through to the canonical address by design (that door is how a stranger ever becomes a
 * contact). The room's own rule is proximity, decided on THIS device from THIS device's peer list: a
 * `nearby-*` payload is delivered only if its wire `from` is someone the surface lists right now.
 * Enforceable here because the list is ours (enforceability.md).
 *
 * The room address is the ROOM KEY (`myAddress`, nearbyRoomKey.js): a key drawn for this entry and this self, the
 * only key the LAN hears from this device while it is in the room. Every room payload is sent AS it.
 */
import { createAskChannel, ASK_MESSAGE, ANSWER_MESSAGE } from './nearbyAskChannel.js';
import { isAskLive } from './nearbyAsks.js';
import { receiveCard, receiveChatMessage, CARD_MESSAGE, CHAT_MESSAGE, ASKS_MAX_KEPT } from './nearbyRoom.js';
import { receiveInvite, isInviteLive, prepareBroadcastInvite, INVITE_MESSAGE } from './nearbyInvites.js';
import { receiveReceipt, deliveryAfterSend } from './deliveryState.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { AgentIdentity } from '@onderling/core';
import { decodeContactCard } from './contactCardLink.js';
import { pinboardContactToRow } from './contactsSource.js';

export const PRESENCE_MESSAGE = 'nearby-presence';
export const PRESENCE_MAX_LABEL = 40;
export const REACH_MESSAGE = 'nearby-reach';
/** How many answers to one of my asks the room keeps (the first ones; an ask is short-lived). */
export const ANSWERS_KEPT = param({ key: 'nearby.answers.maxKept', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 20 });
const REACH_MAX_CARD = 4000;
const REACH_MAX_SIG = 120;
const REACH_DOMAIN = 'onderling:nearby-reach:v1';

/** Every subtype the room speaks — the shells' routers must carry all of them (a fitness test pins it). */
export const NEARBY_ROOM_SUBTYPES = Object.freeze([
  ASK_MESSAGE, ANSWER_MESSAGE, CARD_MESSAGE, CHAT_MESSAGE, INVITE_MESSAGE, PRESENCE_MESSAGE, REACH_MESSAGE,
]);

/**
 * Rung 4 of the ladder (PLAN-nearby §4): the deliberate exchange that turns a café encounter into a contact you can
 * write to from home. Decided by Frits 2026-08-30: one tap shares MINE and asks the other side to share back (they may
 * decline); all-or-nothing; the contact row's change of state is the confirmation, no extra dialog.
 *
 * WHAT IS SHARED IS THE CONTACT CARD (2026-12-03): the card the room self hands out anywhere else (a QR, a link), so
 * the receiver takes it through the one add every card goes through and the book, the send gate and the contact seal
 * all hear of it. A reach that carried only an address and a relay made a row the person could open and never write to.
 *
 * BOUND TO THE ROOM KEY IT IS SHARED FROM. A card is self-described and unsigned; in a room anyone could hand out
 * someone else's. So the card's own key signs the room key it is sent from together with the card, and the receiver
 * checks that signature against the key the card names and the wire's sender: a card that is not its sender's is refused.
 */
export const reachCardMessage = (roomKey, card) => `${REACH_DOMAIN}\n${roomKey}\n${card}`;

/**
 * A reach payload, read: rebuilt field by field and capped, `from` the wire's. Says WHICH refusal it is.
 * @returns {{ok: true, reach: object}|{ok: false, reason: 'not-a-reach'|'no-card'|'malformed-card'|'no-signature'|'card-not-its-senders'}}
 */
export function readReach(payload, fromAddress, { now = () => Date.now(), verify = AgentIdentity.verify } = {}) {
  if (payload?.subtype !== REACH_MESSAGE) return { ok: false, reason: 'not-a-reach' };
  const raw = payload.reach;
  const payloadCard = raw && typeof raw === 'object' && typeof raw.card === 'string' && raw.card.length <= REACH_MAX_CARD ? raw.card : '';
  if (!payloadCard) return { ok: false, reason: 'no-card' };
  const card = decodeContactCard(payloadCard);
  const row = card ? pinboardContactToRow(card) : null;
  // a card without a key of its own or an address to write to names nobody to add
  if (!row?.peerAddr || typeof card.pubKey !== 'string' || !card.pubKey) return { ok: false, reason: 'malformed-card' };
  const sig = typeof raw.sig === 'string' && raw.sig.length <= REACH_MAX_SIG ? raw.sig : '';
  if (!sig || typeof fromAddress !== 'string' || !fromAddress) return { ok: false, reason: 'no-signature' };
  let bound = false;
  try { bound = verify(reachCardMessage(fromAddress, payloadCard), sig, card.pubKey) === true; } catch { bound = false; }
  if (!bound) return { ok: false, reason: 'card-not-its-senders' };
  return { ok: true, reach: Object.freeze({
    from: fromAddress, card: payloadCard, contactId: row.contactId, address: row.peerAddr,
    name: card.displayName ?? card.handle ?? null, wantBack: raw.wantBack === true, at: now(),
  }) };
}

/** The reach, or null when it is refused (`readReach` names the refusal). */
export function receiveReach(payload, fromAddress, now = () => Date.now(), verify = AgentIdentity.verify) {
  const r = readReach(payload, fromAddress, { now, verify });
  return r.ok ? r.reach : null;
}

/**
 * What to tell the person after their face pick was announced — the shells' half of the retraction.
 *
 * Picking "my name" or "my handle" when the profile carries neither announces a RETRACTION, which is
 * correct on the wire and indistinguishable from picking "Nobody" on the screen. That silence is how
 * the defect was reported in the first place, so the answer is said rather than inferred. Choosing
 * "Nobody" needs no notice: the person asked for exactly what they got.
 *
 * Lives here, next to `announceFace`, because it reads that call's own return value — and once, because
 * two shells deciding this separately is how they drift apart.
 *
 * @param {{choice: string, result: {label: string|null}|null|undefined}} a
 * @returns {{key: string}|null} a `circle.nearbyScreen.*` notice key, or null for "say nothing"
 */
export function faceNoticeFor({ choice, result } = {}) {
  if (choice === 'none') return null;
  if (!result || result.label !== null) return null;
  return { key: 'face_empty' };
}

/**
 * What to tell the person after they pressed Share — the shells' half of `shareReach`'s answer, decided once. A share
 * that did not leave used to say nothing at all: a person whose address is never shared pressed Share and saw no reason.
 * Nothing to share has several causes and each gets its TRUE words: no self chosen for the room (go and choose who you
 * are here), an address that is never shared (the setting, and where it is), and a card this device could not make.
 * A call nobody pressed (`no-press`) is not the person's act and says nothing.
 * @param {{ok: boolean, reason?: string, why?: string}|null|undefined} result  `shareReach`'s answer
 * @returns {{key: string}|null} a `circle.nearbyScreen.*` notice key, or null for "say nothing"
 */
export function reachShareNotice(result) {
  if (!result) return null;
  // shared: whom it went to, by name when the room gave one (Frits 2026-12-04: the person is told whom their card went to)
  if (result.ok === true) return result.name ? { key: 'reach_shared_with', vars: { name: result.name } } : { key: 'reach_shared_you' };
  if (result.reason === 'no-press') return null;
  if (result.reason === 'nothing-to-share') {
    if (result.why === 'no-address') return { key: 'reach_not_shared_address' };
    if (result.why === 'no-self') return { key: 'reach_not_shared_self' };
    return { key: 'reach_not_shared_card' };   // no card for this self, or this device cannot sign as it
  }
  if (result.reason === 'not-in-room') return { key: 'reach_not_shared_room' };
  return { key: 'reach_not_shared_failed' };
}

/**
 * THE WORDS OF A NEARBY NOTICE (`reachShareNotice`, `faceNoticeFor`): its sentence with what it names filled in. Every
 * shell paints a notice through this, the Nearby screen and a contact thread alike: a thread that filled the key itself
 * dropped the name and printed the placeholder ("You shared how to reach you with" and then the braces).
 * @param {{key: string, vars?: object}|null|undefined} notice
 * @param {(key: string, vars?: object) => string} t
 * @returns {string|null} null for "say nothing"
 */
export function nearbyNoticeText(notice, t) {
  if (!notice?.key || typeof t !== 'function') return null;
  return t(`circle.nearbyScreen.${notice.key}`, notice.vars ?? {});
}

/**
 * THE WORDS AFTER "ALSO ANNOUNCE IN THE NEARBY ROOM" (`announceInvite`'s answer), decided once for both shells: the real
 * reach, an empty room, a device not in the room (open Nearby first), or a broadcast that failed. Each refusal says its
 * own cause; "0 of 2" with no reason was what a device outside the room used to read.
 * @param {{ok: boolean, reason?: string, reached?: number, peers?: number}|null|undefined} res
 * @param {(key: string, vars?: object) => string} t
 * @returns {string|null} null when nothing was pressed yet
 */
export function announceInviteText(res, t) {
  if (!res || typeof t !== 'function') return null;
  if (res.ok === true) return t('circle.invite.announce_nearby_done', { reached: res.reached ?? 0, peers: res.peers ?? 0 });
  if (res.reason === 'not-in-room') return t('circle.invite.announce_nearby_not_in_room');
  if (res.reason === 'nobody-nearby') return t('circle.invite.announce_nearby_nobody');
  return t('circle.invite.announce_nearby_failed');
}

/**
 * THE LINE UNDER "ALSO ANNOUNCE" when the invite names no relay (`buildCircleInviteUri`'s `noRelayPoint`), decided
 * once for both shells: people nearby see the offer but cannot join it yet, a connection point is needed.
 * @param {{noRelayPoint?: boolean}|null|undefined} invite  the builder's answer
 * @param {(key: string, vars?: object) => string} t
 * @returns {string|null}
 */
export function announceReachNote(invite, t) {
  if (invite?.noRelayPoint !== true || typeof t !== 'function') return null;
  return t('circle.invite.announce_nearby_needs_point');
}

/** A presence payload, rebuilt field by field; `from` from the wire. */
export function receivePresence(payload, fromAddress, now = () => Date.now()) {
  if (payload?.subtype !== PRESENCE_MESSAGE) return null;
  const raw = payload.presence;
  if (!raw || typeof raw !== 'object') return null;
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, PRESENCE_MAX_LABEL) : '';
  // `leaving`: they left the room (closed it, turned the radio off, went unlisted); their connection may stay open.
  // `hidden`, on a leave only: they chose not to be shown (Nobody, the radio off), not merely closed the view
  const leaving = raw.leaving === true;
  return Object.freeze({
    from: fromAddress ?? null, label: label || null, at: now(),
    ...(leaving ? { leaving: true } : {}),
    ...(leaving && raw.hidden === true ? { hidden: true } : {}),
  });
}

/**
 * @param {object} deps
 * @param {(address: string, payload: object, opts: {sendAs: string}) => Promise<*>} deps.sendPeerMessage  the agent's
 *   peer send; every room payload goes out with `sendAs` = the room key
 * @param {() => Array<{pubKey?: string, id?: string}>} deps.listPeers            the room's current peers
 * @param {(fn: (peers: Array) => void) => (() => void)} [deps.subscribeToPeers]  arrivals → newcomer sync
 * @param {() => string|null} [deps.myAddress]   the room key this device speaks in the room (null = not in the room:
 *   nothing is sent)
 * @param {() => ({label?: string}|null)|Promise<{label?: string}|null>} [deps.myFace]  the face I present
 * @param {() => number} [deps.now]
 * @param {(err: Error, phase: string) => void} [deps.onError]
 * @param {{line: Function, card: Function}} [deps.keep]  what this device keeps of a room conversation (nearbyKept.js):
 *   `line({peer, who, text})` (peer = THEIR room key, null for what I said to the room) and `card({peer, address})`
 * @param {(roomKey: string) => Promise<{card: string, sig: string}|{reason: string}|null>} [deps.myReachCard]  the room
 *   self's contact card, signed over the room key it is shared from (nearbyIdentity.js); `{ reason }` = nothing to
 *   share and why
 * @param {(card: string, m: {contactId: string, address: string, chosen: boolean}) => Promise<{ok: boolean, reason?: string}>} [deps.takeCard]
 *   a card that arrived: decided at the contact door, then into the book through the one add (nearbyIdentity.js);
 *   `chosen` = I shared my card with that room key in this visit. Without it no card is taken
 * @param {(contactId: string) => Promise<{accepted: boolean, reason?: string}>} [deps.acceptCard]  Accept on a card the
 *   door held: the message request's own accept (messageRequestAccept.js, through nearbyIdentity.js)
 * @param {(message: string, sig: string, key: string) => boolean} [deps.verify]
 * @param {(record: {kind: 'reach-share', trigger: 'chip'|'reach-back-yes'|'none', ok: boolean, reason?: string, at: number}) => void} [deps.onShare]
 *   every attempt to share how to reach me, with what pressed it (the shell's diagnostics; default: the console)
 */
export function createNearbyRoomBinding({
  sendPeerMessage, listPeers = () => [], subscribeToPeers = null, myAddress = () => null, myFace = null,
  now = () => Date.now(), onError = null, deliveryMap: deliveryMapInput = null, myReachCard = null, takeCard = null, acceptCard = null, verify = AgentIdentity.verify, keep = null,
  onShare = (rec) => { try { console.info(`[reach-share] trigger=${rec.trigger} ok=${rec.ok}${rec.reason ? ` reason=${rec.reason}` : ''}`); } catch { /* diagnostics only */ } },
} = {}) {
  let deliveryMap = deliveryMapInput;
  if (typeof sendPeerMessage !== 'function') throw new TypeError('nearbyRoomBinding: sendPeerMessage required');

  const report = (err, phase) => { try { onError?.(err, phase); } catch { /* diagnostics only */ } };
  // the device's own record of the conversation (the person's setting decides whether and how long); never sent
  const kept = (fn, arg) => { try { keep?.[fn]?.(arg); } catch (err) { report(err, `keep:${fn}`); } };
  const peerId = (p) => p?.pubKey ?? p?.id ?? null;
  const peersNow = () => { try { return listPeers() ?? []; } catch { return []; } };
  // EVERY room send speaks as the room key, and none goes out without one: a room payload signed by the agent's own
  // key would hand a stranger in the room the person's canonical address (the LAN transport refuses it anyway).
  const roomAddressNow = () => { try { return myAddress() ?? null; } catch { return null; } };
  const sendAsRoom = (address, payload) => {
    const me = roomAddressNow();
    if (!me) return Promise.reject(Object.assign(new Error('not in the room: no room key'), { code: 'NOT_IN_ROOM' }));
    // requireSendAs: refused, never sent as the agent's own key, if the room identity is already gone (a leave in
    // flight); guarantee 'now': a room message is never held for later, it does not outlive the visit
    // …and so a send that RESOLVED went out: the agent answers a 'now' send with nothing when it handed it over and throws
    // when it did not. Read as "not confirmed", a delivered invite counted 0 ("Announced to 0 of 3", two phones 2026-12-08).
    return Promise.resolve(sendPeerMessage(address, payload, { sendAs: me, requireSendAs: true, guarantee: 'now' }))
      .then((r) => (r == null ? { delivered: true } : r));
  };
  const inRoom = (from) => typeof from === 'string' && !!from && peersNow().some((p) => peerId(p) === from);
  // A disclosure or a write takes the press it came from, with the event the shell received (a browser's synthetic
  // click is not one): the trigger when it is one of `allowed`, else null.
  const pressed = (press, allowed) => (press && allowed.includes(press.trigger) && press.event && press.event.isTrusted !== false ? press.trigger : null);

  // ── The held room ─────────────────────────────────────────────────────────────────────────────────────
  const heldAsks    = new Map();   // ask.id → ask (theirs)
  const heldCards   = new Map();   // from → card
  const heldInvites = new Map();   // circleId → invite
  const presence    = new Map();   // from → { label }
  const pendingReach = new Map();  // from → the reach they sent (held until the shell shows/acts on it)
  const mine = { asks: new Map(), card: null, invites: new Map() };   // what I said, for newcomers
  // Answers to MY asks stay in the room (they open no direct thread): askId → [{ from, text, receivedAt }]. And the room
  // key a shared card came from, by the address it named, so 'share back' goes to the room key it was asked on.
  const answersToMine = new Map();
  const roomKeyOfCard = new Map();   // the card's contact (its id and its address) → the room key it arrived from
  const landings = new Set();        // cards on their way into the book (`settled` waits for them)
  // The room keys I shared my card with in this visit (my room key), by a press: "I wrote to them first", which the
  // contact door counts as chosen when their card comes back (the room knows them by a room key until then)
  const sharedWith = new Set();
  // Cards the contact door HELD as a message request, by the room key they came from: what the room screen shows with
  // Accept (Frits 2026-12-04: the card waits on the room screen until a tap). The request is the hold; this is where.
  const atDoor = new Map();   // from (room key) → { r, payload }
  const visit = { key: null };
  const thisVisit = () => {
    const me = roomAddressNow();
    if (me !== visit.key) { visit.key = me; sharedWith.clear(); atDoor.clear(); }
  };

  const sweep = () => {
    const listed = new Set(peersNow().map(peerId));
    for (const [id, ask] of heldAsks) if (!isAskLive(ask, now)) heldAsks.delete(id);
    for (const [id, ask] of mine.asks) if (!isAskLive(ask, now)) { mine.asks.delete(id); answersToMine.delete(id); }
    for (const [cid, inv] of heldInvites) if (!isInviteLive(inv, now)) heldInvites.delete(cid);
    for (const [cid, inv] of mine.invites) if (!isInviteLive(inv, now)) mine.invites.delete(cid);
    for (const from of heldCards.keys()) if (!listed.has(from)) heldCards.delete(from);
    for (const from of presence.keys())  if (!listed.has(from)) presence.delete(from);
  };

  // ── Outbound ──────────────────────────────────────────────────────────────────────────────────────────
  const msgIdOf = (payload) => payload?.ask?.id ?? payload?.card?.id ?? payload?.message?.id ?? payload?.answer?.id
    ?? (payload?.invite ? `inv:${payload.invite.circleId}:${payload.invite.expiresAt}` : null) ?? null;
  const heard = new Map();        // msgId → Set<from>
  const heardSubs = new Set();
  const notifyHeard = (msgId) => {
    const n = heard.get(msgId)?.size ?? 0;
    for (const fn of heardSubs) { try { fn({ msgId, heard: n }); } catch (err) { report(err, 'deliver:heard'); } }
  };
  const askChannel = createAskChannel({
    listPeers,
    sendTo: (address, payload) => {
      const msgId = msgIdOf(payload);
      const stamped = msgId ? { msgId, ...payload } : payload;
      if (msgId) {
        if (!heard.has(msgId)) heard.set(msgId, new Set());
        try { if (deliveryMap?.get?.(msgId) == null) deliveryMap?.set?.(msgId, deliveryAfterSend()); } catch { /* the map is a mirror */ }
      }
      return sendAsRoom(address, stamped);
    },
    now,
    onError,
  });
  // Remember what I put in the room, so a newcomer can be told; and forget an ask I answered, so the next
  // open does not replay a question already settled.
  const broadcastRaw     = askChannel.broadcast.bind(askChannel);
  const broadcastKindRaw = askChannel.broadcastKind.bind(askChannel);
  const sendAnswerRaw    = askChannel.sendAnswer.bind(askChannel);
  // MY ASK IS MINE BEFORE THE FAN RETURNS: the fan waits for the slowest peer (a silent device costs its handshake
  // timeout, over a minute on two phones), while the others hear it at once and may answer at once. Recorded after the
  // fan, the asker's own line waited that minute and an answer that came in meanwhile found no ask and was lost.
  askChannel.broadcast = async (ask) => {
    const id = ask?.id && isAskLive(ask, now) ? ask.id : null;
    if (id) {
      mine.asks.set(id, ask);
      if (!heard.has(id)) heard.set(id, new Set());
      notifyHeard(id);   // the screen re-reads my asks: the line is there now
    }
    let r;
    try { r = await broadcastRaw(ask); } catch (err) {
      // withdrawn whole: no count stays behind for it, and a late receipt for it is not taken as an ask's
      if (id) { mine.asks.delete(id); answersToMine.delete(id); heard.delete(id); notifyHeard(id); }
      throw err;
    }
    if (ask?.text) kept('line', { peer: null, who: 'me', text: ask.text });
    // who is "not reached" is said when the fan returns: someone who already confirmed or answered was reached
    const reached = new Set([...(heard.get(id) ?? []), ...(answersToMine.get(id) ?? []).map((a) => a.from)]);
    return Array.isArray(r?.left) && reached.size ? { ...r, left: r.left.filter((l) => !reached.has(l.address)) } : r;
  };
  askChannel.broadcastKind = async (subtype, body) => {
    const r = await broadcastKindRaw(subtype, body);
    if (subtype === CHAT_MESSAGE && body?.message?.text) kept('line', { peer: null, who: 'me', text: body.message.text });
    if (subtype === CARD_MESSAGE && body?.card) mine.card = body.card;
    if (subtype === INVITE_MESSAGE && body?.invite?.circleId) mine.invites.set(body.invite.circleId, body.invite);
    return r;
  };
  askChannel.sendAnswer = async (answer, toAddress) => {
    const theirs = answer?.askId ? heldAsks.get(answer.askId) : null;
    const r = await sendAnswerRaw(answer, toAddress);
    if (r?.ok) {
      // their question and my answer: the start of what a card share later attaches to the contact
      if (theirs?.text) kept('line', { peer: toAddress, who: 'them', text: theirs.text });
      if (answer?.text) kept('line', { peer: toAddress, who: 'me', text: answer.text });
    }
    if (r?.ok && answer?.askId) heldAsks.delete(answer.askId);
    return r;
  };

  // ── Subscribers ───────────────────────────────────────────────────────────────────────────────────────
  const subs = { ask: new Set(), answer: new Set(), card: new Set(), chat: new Set(), invite: new Set(), presence: new Set(), reach: new Set(), atDoor: new Set() };
  // Chat is LIVE-ONLY on the SCREEN by Frits' call (2026-08-31): "don't record anything, they just miss out." The
  // device's own kept record (Frits 2026-11-09, `keep`, the person's setting) is not a replay: it is shown only in a
  // contact's thread, after a card share.
  const replay = { ask: () => [...heldAsks.values()], card: () => [...heldCards.values()], chat: () => [],
    invite: () => [...heldInvites.values()], presence: () => [...presence.values()], answer: () => [],
    reach: () => [...pendingReach.values()], atDoor: () => [] };
  const subscribe = (kind) => (fn) => {
    if (typeof fn !== 'function') return () => {};
    subs[kind].add(fn);
    sweep();
    for (const v of replay[kind]()) { try { fn(v); } catch (err) { report(err, `deliver:${kind}`); } }
    return () => { subs[kind].delete(fn); };
  };
  const deliver = (kind, value) => {
    for (const fn of subs[kind]) { try { fn(value); } catch (err) { report(err, `deliver:${kind}`); } }
  };
  const hold = {
    ask:      (a) => { sweep(); heldAsks.set(a.id, a); while (heldAsks.size > ASKS_MAX_KEPT) heldAsks.delete(heldAsks.keys().next().value); },
    card:     (c) => { heldCards.set(c.from, c); },
    chat:     () => {},   // live-only: delivered to whoever listens now, held for nobody
    invite:   (i) => { heldInvites.set(i.circleId, i); },
    presence: (p) => { presence.set(p.from, p); },
  };

  // ── Inbound ───────────────────────────────────────────────────────────────────────────────────────────
  let landedHook = null;   // the shell's receipt sender: ({ msgId, fromPeerAddr, source, via }) => Promise
  // The shell's sender decides WHETHER a receipt goes (the person's setting); the room decides HOW: `via` is sendAsRoom,
  // so the receipt to a stranger speaks as the room key like every other room send, and none goes without one.
  const confirm = (from, payload) => {
    const msgId = typeof payload?.msgId === 'string' ? payload.msgId : null;
    if (!msgId || typeof landedHook !== 'function' || !roomAddressNow()) return;
    try { Promise.resolve(landedHook({ msgId, fromPeerAddr: from, source: 'receiver', via: sendAsRoom })).catch((err) => report(err, 'receipt')); }
    catch (err) { report(err, 'receipt'); }
  };
  const land = (kind, value, from, payload) => {
    if (!value) return;
    hold[kind]?.(value);
    deliver(kind, value);
    confirm(from, payload);
  };
  const gated = (fn) => (from, payload) => {
    if (inRoom(from)) fn(from, payload);
    else report(new Error(`not in the room: ${String(from).slice(0, 12)} (room: ${peersNow().map((p) => String(peerId(p)).slice(0, 8)).join(',') || 'empty'})`), `refuse:${payload?.subtype}`);
  };
  const handlers = {
    [ASK_MESSAGE]:      gated((from, payload) => land('ask',      askChannel.receiveAsk(payload, from), from, payload)),
    [ANSWER_MESSAGE]:   gated((from, payload) => {
      const a = askChannel.receiveAnswer(payload, from);
      if (!a) return;
      // held under MY ask (an answer to an ask I did not put out is nobody's): the asker reads it under 'Jouw vraag'
      if (mine.asks.has(a.askId)) {
        kept('line', { peer: a.from, who: 'them', text: a.text });
        const list = answersToMine.get(a.askId) ?? [];
        if (list.length < ANSWERS_KEPT && !list.some((x) => x.from === a.from)) list.push({ from: a.from, text: a.text, receivedAt: a.receivedAt });
        answersToMine.set(a.askId, list);
      }
      deliver('answer', a);
      confirm(from, payload);
    }),
    [CARD_MESSAGE]:     gated((from, payload) => land('card',     receiveCard(payload, from, now), from, payload)),
    [CHAT_MESSAGE]:     gated((from, payload) => {
      const m = receiveChatMessage(payload, from, now);
      if (m?.text) kept('line', { peer: from, who: 'them', text: m.text });
      land('chat', m, from, payload);
    }),
    [INVITE_MESSAGE]:   gated((from, payload) => land('invite',   receiveInvite(payload, from, now), from, payload)),
    [PRESENCE_MESSAGE]: gated((from, payload) => land('presence', receivePresence(payload, from, now))),
    // Not gated on the peer list: the answer ("share back") may land just after the other side's row went. It still
    // arrives on a room key, so it is a room exchange: both sides are in the room (the room key is the only key the
    // LAN carries). The card is checked against that room key, then decided at THE CONTACT DOOR (`takeCard`): known, or
    // someone I shared my card with in this visit → INTO THE BOOK, and only then is anyone told (the book row is the
    // contact, never the room key and never a row beside the book); anyone else → held on their message request.
    [REACH_MESSAGE]: (from, payload) => {
      const read = readReach(payload, from, { now, verify });
      if (!read.ok) { report(new Error(`a shared card was refused: ${read.reason}`), 'receive:reach'); return; }
      thisVisit();
      const r = read.reach;
      const landing = (async () => {
        let took = null;
        try { took = typeof takeCard === 'function' ? await takeCard(r.card, { contactId: r.contactId, address: r.address, chosen: sharedWith.has(from) }) : { ok: false, reason: 'no-book' }; }
        catch (err) { took = { ok: false, reason: String(err?.message ?? err) }; }
        if (took?.ok !== true) {
          report(new Error(`a shared card was not kept: ${took?.reason ?? 'no-answer'}`), 'receive:reach');
          // held at the door: it is on their message request; the room screen shows it with Accept until a tap
          if (took?.reason === 'held') { atDoor.set(from, { r, payload }); deliver('atDoor', cardsAtDoorNow()); }
          return;
        }
        landed(r, from, payload);
      })();
      landings.add(landing); landing.finally(() => landings.delete(landing));
    },
  };
  /** A card in the book: the contact is known by it from now on, and the thread opens (with the share-back prompt). */
  function landed(r, from, payload) {
    roomKeyOfCard.set(r.contactId, from); roomKeyOfCard.set(r.address, from);
    kept('card', { peer: from, address: r.address });   // the kept visit now belongs to this person's thread
    if (r.wantBack) pendingReach.set(from, r);   // only an ask-back needs settling; a plain share is a gift
    deliver('reach', r);
    confirm(from, payload);
  }
  const cardsAtDoorNow = () => [...atDoor.entries()].map(([from, { r }]) => ({ from, name: r.name ?? null, contactId: r.contactId, wantBack: r.wantBack === true }));

  // ── Newcomers ─────────────────────────────────────────────────────────────────────────────────────────
  const known = new Set();
  const sendTo = async (address, payload, phase) => {
    try { await sendAsRoom(address, payload); } catch (err) { report(err, phase); }
  };
  async function greet(address) {
    let face = null;
    try { face = await (typeof myFace === 'function' ? myFace() : null); } catch { face = null; }
    if (face?.label) await sendTo(address, { subtype: PRESENCE_MESSAGE, presence: { label: String(face.label) } }, 'greet:presence');
    sweep();
    for (const ask of mine.asks.values())      await sendTo(address, { subtype: ASK_MESSAGE, ask }, 'greet:ask');
    if (mine.card)                             await sendTo(address, { subtype: CARD_MESSAGE, card: mine.card }, 'greet:card');
    for (const invite of mine.invites.values()) await sendTo(address, { subtype: INVITE_MESSAGE, invite }, 'greet:invite');
  }
  const greetings = new Set();   // the greetings still under way (`settled` waits for them)
  // ONE GREETING PER PEER, each on its own: a peer that never answers waits out its own handshake and holds up no
  // other peer's greeting (one chain for the whole room made every later greeting wait behind it, and it grew)
  // the room key the greetings went out from: a NEW KEY IS A NEW PRESENCE (nearbyRoomKey.js), so the peers met under the
  // old one are greeted again from the new one. A peer's id does not change when mine does; when the radio's drop and
  // redial fell inside one list update, the peer stayed known and never heard the new key's name (two phones: a phone
  // set to Visible was not named by the one already in the room until that one restarted).
  let greetedFrom = null;
  // UNSEEN BY CHOICE (Quiet, Nobody, the radio off: a hidden leave) until I arrive again. A quiet device still listens,
  // so it finds whoever enters after; greeting them would tell a newcomer my name (two phones: the one entering after
  // the other went quiet listed it by name for minutes). They are greeted when I am seen again.
  let unseen = false;
  const onPeers = (peers) => {
    let me = null;
    try { me = myAddress?.() ?? null; } catch { me = null; }
    if (me !== greetedFrom) { known.clear(); greetedFrom = me; }
    const ids = new Set((peers ?? []).map(peerId).filter(Boolean));
    if (!unseen) for (const id of ids) if (!known.has(id)) {
      known.add(id);
      const g = Promise.resolve().then(() => greet(id)).catch((err) => report(err, 'greet'));
      greetings.add(g); g.finally(() => greetings.delete(g));
    }
    for (const id of known) if (!ids.has(id)) known.delete(id);
    sweep();
  };
  let unsubscribePeers = null;
  if (typeof subscribeToPeers === 'function') {
    try { unsubscribePeers = subscribeToPeers(onPeers) ?? null; } catch (err) { report(err, 'subscribeToPeers'); }
  }

  return {
    askChannel,
    subscribeToAsks:     subscribe('ask'),
    subscribeToAnswers:  subscribe('answer'),
    subscribeToCards:    subscribe('card'),
    subscribeToChat:     subscribe('chat'),
    subscribeToInvites:  subscribe('invite'),
    subscribeToPresence: subscribe('presence'),
    myRoomAddress: () => { try { return myAddress() ?? null; } catch { return null; } },
    /** The room's inbound side in the shape both shells' peer routers use (`handlers[subtype](from, payload)`). */
    handlers,
    /** Or call it directly: true when the payload was one of ours (delivered or refused), false otherwise. */
    onPeerMessage(from, payload) {
      const h = handlers[payload?.subtype];
      if (!h) return false;
      try { h(from, payload); } catch (err) { report(err, `receive:${payload.subtype}`); }
      return true;
    },
    /** The controller's dependency bag, ready to spread into `createNearbyScreen({...})`. */
    screenDeps() {
      return {
        askChannel,
        subscribeToAsks:     this.subscribeToAsks,
        subscribeToCards:    this.subscribeToCards,
        subscribeToChat:     this.subscribeToChat,
        subscribeToInvites:  this.subscribeToInvites,
        subscribeToPresence: this.subscribeToPresence,
        announceLeaving:     (o) => this.announceLeaving(o),
        // seen again (quiet ended, a level chosen, the radio on): my face to everyone connected, which lists me again
        announceArriving:    () => this.announceArriving(),
        subscribeToHeard:    (fn) => this.subscribeToHeard(fn),
        // an answer to my ask is shown under it (myAsks): the screen re-reads when one lands
        subscribeToAnswers:  this.subscribeToAnswers,
        myAsks:              () => this.myAsks(),
        // a card the contact door held, shown with Accept until a tap
        cardsAtDoor:         () => this.cardsAtDoor(),
        subscribeToCardsAtDoor: (fn) => this.subscribeToCardsAtDoor(fn),
        myRoomAddress:       this.myRoomAddress,
        // which contact a person in the room is: the address a card from that room key named (a card RECEIVED makes a
        // contact; mine shared makes nobody mine), or null — what a tap on their row opens
        contactOf:           (roomKey) => {
          let contact = null;
          for (const [address, key] of roomKeyOfCard) if (key === roomKey) contact = address;   // the newest card wins
          return contact;
        },
      };
    },
    /**
     * The door from a circle's invite screen: announce this invite into the room, to whoever is listed
     * right now. The act IS the per-circle publish consent (PLAN-nearby §5: admin-only, off by default —
     * the admin pressing this button is the "on"), the 15-minute ceiling applies as always, and the room
     * re-tells it to newcomers while it lives. Reports the real reach; an empty room is said, not hidden, and so is a
     * device that has not entered the room (no room key: Nearby not opened since the app started). Nothing is sent then;
     * the room is entered by opening Nearby, where the person chooses who they are there, never from this button.
     */
    async announceInvite({ uri, circleId, circleName = '', expiresAt = null } = {}) {
      const peers = peersNow();
      if (peers.length === 0) return { ok: false, reason: 'nobody-nearby', peers: 0 };   // its words say "open Nearby first" too
      if (!roomAddressNow()) return { ok: false, reason: 'not-in-room', peers: peers.length };
      const built = prepareBroadcastInvite({
        uri, circleId, circleName, expiresAt, allows: { [circleId]: true }, from: this.myRoomAddress(), now,
      });
      if (!built.ok) return built;
      try {
        const r = await askChannel.broadcastKind(INVITE_MESSAGE, { invite: built.invite });
        return { ok: true, invite: built.invite, ...r };
      } catch (err) {
        report(err, 'announceInvite');
        return { ok: false, reason: err?.message ?? 'broadcast-failed' };
      }
    },
    /**
     * Rung 4, outbound: share my card with ONE peer (the room self's own card, signed over this room key; what the
     * card carries is the card's own decision, the publication lock included). `wantBack: true` asks them to share back.
     */
    async shareReach(toAddress, { wantBack = true, press = null } = {}) {
      // 'share back' from a contact made by a card goes to the room key that card came from
      toAddress = roomKeyOfCard.get(toAddress) ?? toAddress;
      // The share IS the disclosure, so it takes the press it came from: the Share chip, or "share back" on an
      // ask-back — with the event the shell received (a browser's synthetic click is not one). Anything else — a
      // call derived from a landing, a stray handler — is refused and said (2026-10-30: two shares nobody pressed).
      const trigger = pressed(press, ['chip', 'reach-back-yes']);
      const said = (ok, reason) => { try { onShare?.({ kind: 'reach-share', trigger: trigger ?? 'none', ok, ...(reason ? { reason } : {}), at: now() }); } catch { /* diagnostics only */ } };
      if (!trigger) { said(false, 'no-press'); return { ok: false, reason: 'no-press' }; }
      const me = roomAddressNow();
      if (!me) { said(false, 'not-in-room'); return { ok: false, reason: 'not-in-room' }; }
      let mine = null;
      try { mine = await (typeof myReachCard === 'function' ? myReachCard(me) : null); } catch { mine = null; }
      // nothing to share, and WHY (the identity names it): the person is told the true cause, not one sentence for four
      if (!mine?.card || !mine?.sig) {
        const why = typeof mine?.reason === 'string' && mine.reason ? mine.reason : null;
        said(false, 'nothing-to-share');
        return { ok: false, reason: 'nothing-to-share', ...(why ? { why } : {}) };
      }
      try {
        thisVisit();
        await sendAsRoom(toAddress, { subtype: REACH_MESSAGE, msgId: `reach:${now()}`, reach: { card: mine.card, sig: mine.sig, wantBack } });
        sharedWith.add(toAddress);        // their card back lands by itself: I asked for it with this press
        // whom my card went to, so the person is told (their face in the room, else the name on their card)
        const name = presence.get(toAddress)?.label ?? pendingReach.get(toAddress)?.name ?? null;
        pendingReach.delete(toAddress);   // answering their ask-back settles it
        said(true);
        return { ok: true, name };
      } catch (err) {
        report(err, 'shareReach');
        said(false, 'send-failed');
        return { ok: false, reason: err?.message ?? 'send-failed' };
      }
    },
    /**
     * The face changed (the picker in "You here"): tell everyone listed, now — not only newcomers.
     *
     * A face that resolves to NOTHING is announced too, as `label: null`. It has to be: the room stores
     * the last label it was given, so a device that goes quiet by saying nothing leaves its old name on
     * every screen that has it, for as long as those peers stay listed. `myFace()` yields nothing in two
     * situations and both are retractions — the person picked "Nobody", or they picked a handle their
     * profile does not have. Receivers already read a null label as "clear this face" (`receivePresence`
     * normalises it, and the row falls back to the key fragment), so only the send was missing.
     *
     * Returns the `label` it announced as well as the count, because the shells need it: picking "my
     * handle" with no handle set is indistinguishable from picking "Nobody" unless something says so,
     * and that silence is how the original report happened. The binding is the only place that knows,
     * so it answers rather than making each shell re-derive it.
     */
    /** Seen again (quiet ended, a level chosen, the radio on): greet whoever came while I was unseen, then my face to all. */
    async announceArriving() {
      unseen = false;
      onPeers(peersNow());
      return this.announceFace();
    },
    async announceFace() {
      let face = null;
      try { face = await (typeof myFace === 'function' ? myFace() : null); } catch { face = null; }
      const label = face?.label ? String(face.label) : null;
      let announced = 0;
      for (const p of peersNow()) {
        const id = peerId(p);
        if (id) { await sendTo(id, { subtype: PRESENCE_MESSAGE, presence: { label } }, 'announceFace'); announced += 1; }
      }
      return { announced, label };
    },
    /**
     * I leave the room (closed it, turned the radio off, went unlisted): tell everyone listed, now. Withdrawing the
     * announcement does not reach those already connected, and an open connection kept my row, and my name, on their
     * screens (seen on two phones: 75 s). They drop my row until I arrive again. `hidden`: I chose not to be shown
     * (Nobody, the radio off), so they forget the name too; without it I only closed the view.
     */
    async announceLeaving({ hidden = false } = {}) {
      if (hidden === true) unseen = true;   // nobody new hears my name until I arrive again
      let told = 0;
      const presence = { label: null, leaving: true, ...(hidden === true ? { hidden: true } : {}) };
      for (const p of peersNow()) {
        const id = peerId(p);
        if (id) { await sendTo(id, { subtype: PRESENCE_MESSAGE, presence }, 'announceLeaving'); told += 1; }
      }
      return { told };
    },
    /** A reach this peer sent that the shell has not settled yet (show "share back?" while this is set). */
    // by the room key it came from, or by the address the card named (the contact's thread holds that one)
    pendingReachFrom: (from) => pendingReach.get(roomKeyOfCard.get(from) ?? from) ?? null,
    settleReach: (from) => { pendingReach.delete(roomKeyOfCard.get(from) ?? from); },
    subscribeToReach(fn) { return subscribe('reach')(fn); },
    /** Cards the contact door held (their message request), shown on the room screen with Accept: `{from, name, contactId, wantBack}`. */
    cardsAtDoor: () => { thisVisit(); return cardsAtDoorNow(); },
    /** Called with that list whenever it changes (the room screen re-reads). */
    subscribeToCardsAtDoor(fn) { return subscribe('atDoor')(fn); },
    /**
     * Accept on a held card, from a press: the request's own accept puts the card in the book (no second accept), then
     * it lands as any taken card does: the thread opens, with the share-back prompt when it asked for one.
     */
    async acceptCardAtDoor(from, { press = null } = {}) {
      if (!pressed(press, ['held-accept'])) return { ok: false, reason: 'no-press' };
      thisVisit();
      const held = atDoor.get(from);
      if (!held) return { ok: false, reason: 'nothing-held' };
      if (typeof acceptCard !== 'function') return { ok: false, reason: 'no-accept' };
      let a = null;
      try { a = await acceptCard(held.r.contactId); } catch (err) { a = { accepted: false, reason: String(err?.message ?? err) }; }
      // the request is already gone (accepted, ignored or blocked in Contacten while the room was open): the row could
      // only fail again, so it goes, and there is no failure to tell
      if (a?.reason === 'no-such-request') {
        atDoor.delete(from);
        deliver('atDoor', cardsAtDoorNow());
        return { ok: false, reason: 'no-such-request', gone: true };
      }
      if (a?.accepted !== true) return { ok: false, reason: a?.reason ?? 'not-accepted' };
      atDoor.delete(from);
      deliver('atDoor', cardsAtDoorNow());
      landed(held.r, from, held.payload);
      return { ok: true, name: held.r.name ?? null };
    },
    /** The shell's receipt sender goes here — the SAME one chat uses. */
    setLandedHook(fn) { landedHook = typeof fn === 'function' ? fn : null; },
    /** The shell's delivery map — the SAME one chat uses; attachable after creation. */
    setDeliveryMap(map) { deliveryMap = map ?? null; },
    /**
     * Fed from the shell's existing `delivery-receipt` handler (which also advances the shell's map):
     * counts which peers confirmed which room msgId. Returns true when the receipt was for something we
     * sent into the room.
     */
    onReceipt(from, payload) {
      const r = receiveReceipt(payload, from);
      if (!r?.messageId || !heard.has(r.messageId)) return false;
      const set = heard.get(r.messageId);
      if (typeof from === 'string' && !set.has(from)) { set.add(from); notifyHeard(r.messageId); }
      return true;
    },
    /** How many peers confirmed a room msgId so far. */
    heardBy: (msgId) => heard.get(msgId)?.size ?? 0,
    /** My live asks with their heard counts — what the ask row renders. */
    myAsks() {
      sweep();
      return [...mine.asks.values()].map((ask) => ({
        ask, heard: heard.get(ask.id)?.size ?? 0,
        answers: (answersToMine.get(ask.id) ?? []).map((a) => ({ ...a, label: presence.get(a.from)?.label ?? null })),
      }));
    },
    /** The room key a card with this address came from (where 'share back' goes), or null. */
    roomKeyOfCard: (address) => roomKeyOfCard.get(address) ?? null,
    subscribeToHeard(fn) { if (typeof fn !== 'function') return () => {}; heardSubs.add(fn); return () => { heardSubs.delete(fn); }; },
    /** Diagnostics / tests. */
    heldAsks:  () => { sweep(); return [...heldAsks.values()]; },
    heldCards: () => { sweep(); return [...heldCards.values()]; },
    presenceOf: (from) => presence.get(from) ?? null,
    /** Wait for in-flight newcomer greetings (tests). */
    settled: () => Promise.all([...greetings, ...landings]),
    close() {
      try { unsubscribePeers?.(); } catch { /* best-effort */ }
      for (const s of Object.values(subs)) s.clear();
      heldAsks.clear(); heldCards.clear(); heldInvites.clear(); presence.clear(); known.clear();
      heard.clear(); heardSubs.clear(); pendingReach.clear(); answersToMine.clear(); roomKeyOfCard.clear(); atDoor.clear();
    },
  };
}
