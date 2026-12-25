/**
 * basis v2 — the Nearby screen CONTROLLER (Nearby step E).
 *
 * Four things already exist and each does one job: `buildNearbyModel` projects peers into rows,
 * `nearbyActions` decides what a row may offer, `createProximitySession` owns the advertise-while-open
 * lifecycle, and `createNetworkChangeWatcher` re-announces after a Wi-Fi switch. What was missing is the
 * thing that COMPOSES them.
 *
 * It has to live here rather than in each shell. Composition is logic — which order to open in, what to do
 * when the surface disagrees with the request, when to stop watching — and a shell that hand-rolled it
 * would be the fifth place this repo has grown a second copy of a rule (invariant 1). Web and mobile get
 * the same brain and differ only in how they draw it (invariant 2).
 *
 * ── What the screen is responsible for that the parts are not ────────────────────────────────────────────
 *
 *   • **Saying what the device is actually doing.** The session knows what it ASKED for; only the surface
 *     knows what happened. On an older Android binary "ghost mode" is still advertising, so the screen
 *     shows `visibility()` from the surface report — never `session.isAdvertising()` alone.
 *   • **Refusing to let proximity imply access.** Every row's actions come from `nearbyActions`, which
 *     answers membership from the ROSTER. Being on the same Wi-Fi is not a relationship (rule b).
 *   • **Closing properly.** Leaving the screen must stop advertising, stop watching, and drop the peer
 *     list — in that order, and even if the caller never opened it.
 */
import { buildNearbyModel, unnamedLabel, localNumbers } from './circleNearby.js';
import { timeWords }                     from './whenWords.js';
import { SOMEONE_LABEL_KEY }             from './personLabel.js';
import { createProximitySession, nearbyActions } from './circleProximity.js';
import { makeNearbySessionAdapter }      from './nearbyDiscoverability.js';
import { createNetworkChangeWatcher }    from './networkChangeWatcher.js';
import {
  evaluateIncomingAsk, isAskLive, askActions, createAsk, answerAsk,
} from './nearbyAsks.js';
import {
  roomAllows, createCard, createChatMessage, createRoomChat, CARD_MESSAGE, CHAT_MESSAGE,
  createAskBudget, ASKS_MAX_KEPT,
} from './nearbyRoom.js';
import {
  prepareBroadcastInvite, isInviteLive, inviteActions, INVITE_MESSAGE,
} from './nearbyInvites.js';
import { translatorOr } from '../locales/translatorOr.js';

/**
 * Row action id → locale key.
 *
 * Shared because BOTH renderers need it and neither may own it: a copy in each is how web starts offering a
 * stranger something mobile does not (invariant 3). A renderer skips ids missing from this map rather than
 * printing them, so a new action from shared code cannot leak an internal identifier into the UI.
 */
export const NEARBY_ACTION_LABELS = Object.freeze({
  'invite-to-circle':   'circle.nearbyScreen.action_invite',
  'request-join':       'circle.nearbyScreen.action_request',
  'open-shared-circle': 'circle.nearbyScreen.action_open',
});

/**
 * Ask action id → locale key. Shared with both renderers for the same reason `NEARBY_ACTION_LABELS` is:
 * a copy per platform is how one shell starts offering something the other does not.
 */
export const NEARBY_ASK_LABELS = Object.freeze({
  'answer-ask':  'circle.nearbyScreen.action_answer',
  'dismiss-ask': 'circle.nearbyScreen.action_dismiss',
});

/** Broadcast-invite action → locale key. Shared, so neither shell can offer what the other does not. */
export const NEARBY_INVITE_LABELS = Object.freeze({
  'join-published-circle': 'circle.nearbyScreen.action_join_published',
  'open-joined-circle':    'circle.nearbyScreen.action_open_joined',
});

/** Broadcast-invite note → locale key: what the offer says under its circle's name. Shared, like the labels. */
export const NEARBY_INVITE_NOTES = Object.freeze({
  'join-is-a-join': 'circle.nearbyScreen.join_is_a_join',
  'joined':         'circle.nearbyScreen.invite_joined',
});

/**
 * Which visibility banner to show, given `model.visibility`.
 *
 * Ordered by what a person most needs to know, not by what the screen asked for: being announced after
 * asking to be hidden outranks everything, and "this device cannot discover" is an explanation rather than
 * a warning. Returns null when there is nothing to say.
 */
/**
 * THE ROOM CHAT'S LINES AS A PERSON READS THEM: each line with who said it and when (Frits's own test: without them the
 * chat was "very hard to read"). Who: "Jij" for one's own line; for another's, the label the room shows for them (their
 * face, else the same "Unnamed N" the person rows show, so a reader can match a line to a row); when: the clock time.
 * Both shells paint exactly these fields.
 * @param {Array<{id: string, text: string, from?: string|null, createdAt?: number, receivedAt?: number}>} messages
 * @param {{rows?: Array<{id: string, pseudonym?: string}>, me?: string|null, t: Function}} o
 * @returns {Array<{id: string, text: string, who: string, when: string, mine: boolean}>}
 */
export function nearbyChatLines(messages = [], { rows = [], me = null, t, numberFor = null, lastNames = null } = {}) {
  const whoOf = nearbyWho({ rows, t, numberFor, lastNames });
  return (Array.isArray(messages) ? messages : []).map((m) => {
    const mine = (me != null && m?.from === me) || (m?.createdAt != null && m?.receivedAt == null);
    const who = mine ? t('circle.nearbyScreen.chat_you') : whoOf(m?.from);
    // `at`: when the line arrived here (mine: when I said it) — the stream orders by it (`nearbyStream`)
    const at = m?.receivedAt ?? m?.createdAt;
    return { id: m?.id, text: m?.text ?? '', who, when: timeWords(at), at, mine };
  });
}

/**
 * How the room names someone by their room address: the name their row shows (a face, else their own name), else the
 * name their row last showed in this visit (`lastNames`: they closed the view, the room outlives the screen, and what
 * they say after is still theirs), else the same "Unnamed N" the person rows use (numbered per visit), else "someone";
 * never a piece of a key. One rule for a chat line, an answer, a question and an offered circle.
 * @param {{rows?: Array<{id: string, pseudonym?: string}>, t: Function, numberFor?: Function, lastNames?: Map<string, string>|null}} o
 * @returns {(from: string|null|undefined) => string}
 */
export function nearbyWho({ rows = [], t, numberFor = null, lastNames = null } = {}) {
  const byId = new Map((Array.isArray(rows) ? rows : []).map((r) => [r?.id, r]));
  return (from) => {
    const row = from ? byId.get(from) : null;
    // `pseudonym` is the name the row shows (a face, else the peer's own name, else "Unnamed N", `buildNearbyModel`)
    if (row?.pseudonym) return row.pseudonym;
    const last = from && lastNames instanceof Map ? lastNames.get(from) : null;
    if (last) return last;
    const n = from && typeof numberFor === 'function' ? numberFor(from) : null;
    return n ? unnamedLabel(t, n) : t(SOMEONE_LABEL_KEY);
  };
}

/**
 * The notice after an ask went out, worded once for both shells: the real reach ("Asked 2 of 3 nearby"), and when it
 * missed someone, WHO and WHY (no connection, or waiting until they answer) — the walk read "Asked 1 of 2 nearby" and
 * could not tell who was missed or whether waiting would help. `who` names a room address as the room does.
 * @param {{sent: number, peers: number, left?: Array<{address: string, why: 'failed'|'held'}>}} r  the fan's answer
 * @param {(address: string) => string} who
 * @param {(key: string, vars?: object) => string} t
 * @returns {{key: string, vars: object}}  a notice key under `circle.nearbyScreen`
 */
export function askReachNotice(r, who, t) {
  const left = Array.isArray(r?.left) ? r.left : [];
  const vars = { sent: r?.sent ?? 0, peers: r?.peers ?? 0 };
  if (!left.length) return { key: 'ask_sent', vars };
  const named = left.map((l) => t(`circle.nearbyScreen.left_${l.why === 'held' ? 'held' : 'failed'}`, { name: who(l.address) }));
  return { key: 'ask_sent_left', vars: { ...vars, who: named.join(', ') } };
}

/** The visibility states in which the room does not see this person: "even stil", the radio off, no level chosen yet.
 *  Announced against the person's wish ("still visible") is not among them — the room sees the device anyway. */
const HIDDEN_KEYS = Object.freeze(['hidden', 'not_chosen', 'radio_off']);

/** Whether the room cannot see this person. While it cannot, they say nothing to it: a chat line or a question would
 *  go to every peer this device sees, from its room address, and tell the room someone is there. */
export function nearbyIsHidden(visibility) {
  return HIDDEN_KEYS.includes(nearbyVisibilityKey(visibility));
}

/**
 * The state line at the top of Nearby, the one door to its menu (Nearby has no gear: one glyph, the global Settings, is
 * enough). It is always there: a state the model cannot name (no visibility model loaded yet) gets a neutral line, so
 * the menu is never out of reach. It ends in a word that reads as a door, since the menu holds more than the state (my
 * card, the room chat, the introduction). Only "still visible" is an alert, and keeps its sentence in view.
 * @returns {{ key: string, titleKey: string, bodyKey: (string|null), alert: boolean, doorKey: string }}
 */
export function nearbyStateLine(visibility) {
  const key = nearbyVisibilityKey(visibility) ?? 'unknown';
  const alert = key === 'still_visible';
  return {
    key,
    titleKey: `circle.nearbyScreen.${key}_title`,
    bodyKey: alert ? `circle.nearbyScreen.${key}_body` : null,
    alert,
    doorKey: 'circle.nearbyScreen.state_door',
  };
}

export function nearbyVisibilityKey(visibility) {
  if (!visibility) return null;
  if (visibility.radioOff)    return 'radio_off';
  if (visibility.degraded)    return 'still_visible';
  if (visibility.unavailable) return 'unavailable';
  if (visibility.pending)     return 'becoming_visible';
  if (visibility.publishing)  return 'visible';
  // Unlisted because no level was chosen yet — not because the person asked to be hidden.
  return visibility.levelChosen === false ? 'not_chosen' : 'hidden';
}

/**
 * @param {object} deps
 * @param {object} [deps.control]        the discoverability control (`createDiscoverabilityControl`)
 * @param {(onPeers: (peers: object[]) => void) => (() => void)} [deps.subscribeToPeers]
 * @param {(onEvent: () => void) => (() => void)} [deps.subscribeToNetwork]  platform network source
 * @param {() => Array} [deps.mySkills]  published skills, read at render time
 * @param {string} [deps.myPseudonym]
 * @param {(peerId: string) => boolean} [deps.isKnownMember]  the ROSTER answer, never proximity
 * @param {(circleId: string) => boolean} [deps.isInCircle]  this device is in that circle (an offer for it opens it)
 * @param {() => boolean} [deps.canInvite]
 * @param {string[]} [deps.supportedActions]  which actions this host can actually SERVICE. Defaults to all.
 * @param {(onAsk: (ask: object) => void) => (() => void)} [deps.subscribeToAsks]  incoming room asks
 * @param {object} [deps.askChannel]     from `createAskChannel` — how an ask reaches the room
 * @param {object} [deps.allows]         per-device room allows `{card, chat}` — BOTH default off (step G)
 * @param {(onCard: (card: object) => void) => (() => void)} [deps.subscribeToCards]
 * @param {(onMessage: (m: object) => void) => (() => void)} [deps.subscribeToChat]
 * @param {(onInvite: (i: object) => void) => (() => void)} [deps.subscribeToInvites]
 * @param {object} [deps.invitePublish]  per-circle publish allows `{[circleId]: true}` — off by default
 * @param {() => Array<{from: string, name?: string|null}>} [deps.cardsAtDoor]  cards the contact door held as a message
 *   request (nearbyRoomBinding.js): each a line with Accept until a tap
 * @param {(fn: Function) => (() => void)} [deps.subscribeToCardsAtDoor]  that list changed: the screen re-reads
 * @param {() => string|null} [deps.myRoomAddress]  the ephemeral address I present here
 * @param {() => Promise<Record<string,object>>} [deps.getDrivers]  MY drivers — read on-device, never sent
 * @param {() => Promise<string>} [deps.roomLevel]  the room self's Nearby level (`none` refuses a card)
 * @param {() => boolean} [deps.levelChosen]  whether the room self chose a Nearby level; until it did, the device is
 *   never announced (default-strict: absent ⇒ not chosen)
 * @param {Function} [deps.judge]        optional injected LLM judge for semantic matching
 * @param {() => boolean} [deps.modelConsent]  the room self's word on a model judging its drivers; without a yes the
 *                                        judge is never called
 * @param {() => number} [deps.now]
 * @param {string} [deps.restingState]   passed through to the session adapter
 * @param {function} [deps.t]
 * @param {(err: Error, phase: string) => void} [deps.onError]
 * @returns {{open, close, isOpen, model, actionsFor, visibility, levelChanged, subscribe, refresh}}
 */
export function createNearbyScreen({
  control = null,
  subscribeToPeers = null,
  // which contact a person in the room is (the room binding's `contactOf`: the card that came from their room key)
  contactOf = null,
  subscribeToNetwork = null,
  mySkills = () => [],
  myPseudonym = null,
  isKnownMember = () => false,
  // whether this device is in a circle (the shell's own list): an offer for one says so and opens it
  isInCircle = () => false,
  canInvite = () => false,
  supportedActions = null,
  subscribeToAsks = null,
  askChannel = null,
  allows: allowsInput = null,
  subscribeToCards = null,
  subscribeToChat = null,
  subscribeToInvites = null,
  subscribeToPresence = null,
  // tell the room I left (`nearbyRoomBinding.announceLeaving`): leaving, the radio off, an unlisted level
  announceLeaving = null,
  // tell the room I am here again (`nearbyRoomBinding.announceArriving`): quiet ended, a level chosen, the radio back on
  announceArriving = null,
  subscribeToHeard = null,
  subscribeToAnswers = null,
  myAsks = null,
  cardsAtDoor = null,
  subscribeToCardsAtDoor = null,
  invitePublish = null,
  myRoomAddress = () => null,
  // The room KEY's lifecycle (nearbyRoomKey.js): the view opening enters the room, closing it leaves once the room is
  // empty, the radio off leaves. Absent ⇒ a host with no LAN (no room key to speak).
  roomKey = null,
  getDrivers = null,
  roomLevel = null,
  levelChosen = () => false,
  judge,
  modelConsent = () => false,
  now = () => Date.now(),
  restingState,
  // The persisted radio switch, a {get, set} port over 'on'|'off' (a shell's device-local store).
  // Absent ⇒ this host offers no radio control and the toggles stay off-screen — a switch that
  // quietly does nothing is worse than an absent one.
  radio = null,
  t,
  onError = null,
} = {}) {
  const watchers = new Set();

  const adapter = makeNearbySessionAdapter({
    control, restingState, onError,
    // A degradation is not an error and must not be swallowed either: the screen re-renders so the
    // visibility line can change from "hidden" to "still visible" the moment the transports say so.
    onDegraded: () => emit(),
  });

  // Session-only ghost: stay in the room without being announced. Deliberately NOT persisted —
  // it resets when the screen closes, so "quiet" can never silently become this device's standing state.
  let quiet = false;
  const radioIsOff = () => { try { return radio?.get?.() === 'off'; } catch { return false; } };
  // ANNOUNCED ⇔ a level chosen on this self ∧ not quiet ∧ radio on. A port that throws counts as not chosen.
  const chosen = () => { try { return levelChosen?.() === true; } catch { return false; } };
  const announceOrQuiet = () => { if (quiet || !chosen()) adapter.goQuiet(); else adapter.startAdvertising(); };
  // HIDING on the open view: Quiet, no level chosen yet, or appearing as nobody. The device opens no link, answers no
  // hello and closes every link but its siblings' (a dial or a hello hands a newcomer its key, and the room learns
  // someone is here: two phones, 2026-12-23). It sees nobody either, since names come over links. At rest (the view
  // closed) it does not hide, so a phone still finds its own siblings.
  const hidingNow = async (open) => {
    if (!open || radioIsOff()) return false;
    if (quiet || !chosen()) return true;
    if (typeof roomLevel !== 'function') return false;
    try { return (await roomLevel()) === 'none'; } catch { return false; }
  };
  const applyHiding = (open) => {
    void hidingNow(open).then((hiding) => adapter.setHiding?.(hiding), () => adapter.setHiding?.(false));
  };

  const session = createProximitySession({
    // The radio switch outranks the screen: opening the view must never turn a switched-off radio on.
    startAdvertising: () => {
      if (radioIsOff()) return;
      roomKey?.viewOpened?.()?.catch?.((err) => { try { onError?.(err, 'room-key'); } catch { /* diagnostics only */ } });
      applyHiding(true);
      announceOrQuiet();
    },
    stopAdvertising:  () => {
      roomKey?.viewClosed?.()?.catch?.(() => { /* reported by the room key */ });
      adapter.setHiding?.(false);   // at rest the device does not hide: its own siblings are found by dialling
      if (radioIsOff()) return;
      adapter.stopAdvertising();
    },
    subscribe:        subscribeToPeers ?? undefined,
    onError,
  });

  const watcher = createNetworkChangeWatcher({
    subscribe: subscribeToNetwork ?? undefined,
    onChange:  () => { adapter.onNetworkChange(); emit(); },
    onError,
  });

  session.subscribeToPeers(() => emit());

  // The visibility banner reads the control's report; when that changes underneath us (a transport landing
  // after open, a re-announce), the surface must redraw or it keeps showing the answer that was true once.
  let unsubscribeControl = null;

  // ── Asks (step F) ──────────────────────────────────────────────────────────
  // Held here rather than in the session because an ask outlives a peer row: someone can ask and walk out
  // of range, and the question is still worth answering until it expires.
  //
  // Each incoming ask is matched against MY drivers on THIS device. The result kept is a signal — resonant
  // or not, plus the shared-tag reason — never the drivers themselves and never the match internals.
  /** askId → { ask, resonant, reason } */
  const asks = new Map();
  let unsubscribeAsks = null;
  // S6/J-A11 — a stranger's asks cost this device work, and matching can call a language model. The budget
  // is checked BEFORE the judge, so what is protected is the expensive half. See nearbyRoom.js for why it
  // is a room-local bucket rather than the transport limiter.
  const askBudget = createAskBudget();
  // Counted, not hidden: a room that quietly ignored half its asks would look like a room where nobody
  // asked anything. The model reports this so a surface CAN say so.
  let asksIgnored = 0;
  /** Ask ids being matched right now — see ingestAsk for why this is not merely an optimisation. */
  const asksInFlight = new Set();

  // ── Cards + room chat (step G) ─────────────────────────────────────────────
  // Both behind their own per-device allow, both defaulting OFF. The allows are held here rather than read
  // per render so a stale prop cannot re-enable a disclosure the user turned off.
  let allows = roomAllows(allowsInput);
  /** peer address → their card. One card per person; a new one replaces. */
  const cards = new Map();
  const faces = new Map();   // peer → { label } from nearby-presence
  // who shows no name is "Unnamed N": numbered at first sight, never renumbered while the visit lasts, fresh per visit
  let numberFor = localNumbers();
  // the name each person's row last showed in this visit, by room address: kept for what they say after leaving the view
  let lastNames = new Map();
  const left = new Set();    // who told the room they left: not listed or counted until they arrive again
  // `hidden`: the person chose not to be shown (Nobody, the radio off), not merely closed the view
  const tellLeaving = ({ hidden = false } = {}) => {
    if (typeof announceLeaving !== 'function') return;
    try { Promise.resolve(announceLeaving(hidden ? { hidden: true } : undefined)).catch((err) => { try { onError?.(err, 'announceLeaving'); } catch { /* */ } }); }
    catch (err) { try { onError?.(err, 'announceLeaving'); } catch { /* */ } }
  };
  const tellArriving = () => {
    if (typeof announceArriving !== 'function') return;
    try { Promise.resolve(announceArriving()).catch((err) => { try { onError?.(err, 'announceArriving'); } catch { /* */ } }); }
    catch (err) { try { onError?.(err, 'announceArriving'); } catch { /* */ } }
  };
  // seen by the room: the view open, the radio on, not quiet, a level chosen. Each switch that changes it tells the room,
  // both ways: a hidden leave drops me from the lists of those already connected, and only an arrival brings me back
  // remembered, not re-read: a level is already changed when `levelChanged` is called
  const seenNow = () => session.isOpen() && !radioIsOff() && !quiet && chosen();
  let seenWas = false;
  const tellSeenChange = () => {
    const after = seenNow();
    if (seenWas && !after) tellLeaving({ hidden: true });
    else if (!seenWas && after) tellArriving();
    seenWas = after;
  };
  let unsubscribePresence = null;
  let unsubscribeHeard = null;
  let unsubscribeAnswers = null;
  let unsubscribeAtDoor = null;
  const chat = createRoomChat();
  let unsubscribeCards = null;
  let unsubscribeChat = null;
  chat.subscribe(() => emit());

  // ── Broadcast circle invites (step H) ──────────────────────────────────────
  // Keyed by circleId rather than by publisher: two people in the room advertising the same circle is one
  // circle you can join, not two offers to weigh up.
  const roomInvites = new Map();
  let unsubscribeInvites = null;
  let publishAllows = invitePublish ?? {};

  async function ingestAsk(ask) {
    if (!ask?.id || !isAskLive(ask, now)) return;
    // A re-delivery of something we already hold — or are still evaluating — is free, and must not spend a
    // token: otherwise a flaky link looks like a flood and the person with bad reception gets throttled
    // for it. `inFlight` is load-bearing rather than tidy: matching is async, so without it 50 redeliveries
    // of one ask all arrive before the first `asks.set` and each pay.
    if (!asks.has(ask.id) && !asksInFlight.has(ask.id)) {
      if (!askBudget.take(ask.from)) {
        asksIgnored += 1;
        emitCoalesced();
        return;
      }
    } else if (asksInFlight.has(ask.id)) {
      return;   // already being matched; the result will land once
    }
    asksInFlight.add(ask.id);
    let evaluated = { resonant: false, reason: null };
    if (typeof getDrivers === 'function') {
      try { evaluated = await evaluateIncomingAsk({ ask, getDrivers, judge, modelConsent: modelConsent?.() === true, now, t }); }
      catch (err) { try { onError?.(err, 'evaluateAsk'); } catch { /* diagnostics only */ } }
    }
    asksInFlight.delete(ask.id);
    // `receivedAt` on THIS device's clock: where its card lands in the stream, and whether it is new. Not the
    // sender's `createdAt` — a sender could date it in the future and pin it to the bottom of every room.
    const prior = asks.get(ask.id);
    asks.set(ask.id, { ask, resonant: !!evaluated.resonant, reason: evaluated.reason ?? null, receivedAt: prior?.receivedAt ?? now() });
    pruneAsks();
    emitCoalesced();
  }

  /**
   * Keep the room's asks bounded: drop what has expired, then the oldest, until we are under the cap.
   *
   * Expiry first on purpose — an expired ask is worthless, so evicting it costs nothing, and only if that
   * is not enough do we start dropping live ones.
   */
  function pruneAsks() {
    for (const [id, entry] of asks) if (!isAskLive(entry.ask, now)) asks.delete(id);
    if (asks.size <= ASKS_MAX_KEPT) return;
    // `createdAt` is the field an ask actually carries (`at` was a guess, and it would have made every
    // entry sort equal — i.e. arbitrary eviction rather than oldest-first).
    const age = (e) => e?.ask?.createdAt ?? e?.ask?.at ?? 0;
    const byAge = [...asks.entries()].sort((a, b) => age(a[1]) - age(b[1]));
    for (const [id] of byAge.slice(0, asks.size - ASKS_MAX_KEPT)) asks.delete(id);
  }

  function emit() {
    const snapshot = model();
    for (const w of watchers) { try { w(snapshot); } catch { /* one bad watcher */ } }
  }

  /**
   * Emit at most once per microtask — used by ask ingest only.
   *
   * `model()` rebuilds the whole snapshot, so emitting once per ask made ingest quadratic: 2 000 asks took
   * 3.7s where 250 took 0.1s (S6/J-A11). A burst now produces one render, which is also what a screen
   * wants — nobody needs 2 000 intermediate states.
   *
   * Deliberately NOT applied to the other emitters. Peers arriving, cards and chat emit rarely, and
   * callers there legitimately observe the effect of their own call synchronously; making every emit async
   * would change behaviour far beyond the path that had the problem.
   */
  let emitScheduled = false;
  function emitCoalesced() {
    if (emitScheduled) return;
    emitScheduled = true;
    queueMicrotask(() => { emitScheduled = false; emit(); });
  }

  /**
   * What the device is ACTUALLY doing, in terms a screen can render.
   *
   * `requested` and `effective` are both reported because they disagree in exactly the case a user needs
   * told about: asked to be hidden, still being announced.
   */
  function visibility() {
    const report = adapter.lastReport();
    const effective = report?.effective ?? 'off';
    return {
      requested:  report?.requested ?? 'off',
      effective,
      publishing: effective === 'browse+publish',
      // TRUE only when we asked to be hidden and are not. This is the one that earns a warning in the UI.
      degraded:   report?.degraded === true,
      // The device simply cannot discover (no radio, no permission). Not a warning — an explanation.
      unavailable: report?.shortfall === true && effective === 'off',
      // Asked to be seen, not yet confirmed by the radio: the seconds between opening the screen and the
      // transport's answer. Saying "hidden" there was true of the last second and misleading about the
      // next; "becoming visible" is what is happening (seen on the phone: ~3–5 s per open).
      pending: session.isOpen() && (report?.requested ?? 'off') === 'browse+publish' && effective !== 'browse+publish'
        && report?.degraded !== true && !(report?.shortfall === true && effective === 'off'),
      // The persisted switch: nothing browsed or announced. Outranks every other banner state.
      radioOff: radioIsOff(),
      quiet,
      levelChosen: chosen(),
      perTransport: report?.perTransport ?? [],
    };
  }

  /**
   * A roster that cannot answer means NOT a member.
   *
   * Deny-by-default, and it also keeps the screen alive: letting the throw escape would blank the whole
   * list because one lookup failed, which is a worse outcome than showing strangers as strangers.
   */
  function safeIsKnownMember(peerId) {
    try { return !!isKnownMember(peerId); }
    catch (err) { try { onError?.(err, 'isKnownMember'); } catch { /* diagnostics only */ } return false; }
  }

  function model() {
    const built = buildNearbyModel({
      // A face on the row where the room told us one (`nearby-presence`): a label, never an identifier.
      peers: session.peers().filter((p) => !left.has(p?.pubKey ?? p?.id)).map((p) => {
        const face = faces.get(p?.pubKey ?? p?.id);
        return face?.label ? { ...p, label: face.label } : p;
      }),
      mySkills: safeCall(mySkills, []),
      myPseudonym,
      t,
      // no peer source handed in: this device has no discovering transport (a browser), so it can meet nobody here
      canDiscover: typeof subscribeToPeers === 'function',
      numberFor,
    });
    // Actions are attached per row rather than computed in the renderer, so web and mobile cannot drift on
    // what proximity entitles someone to.
    const rows = built.rows.map((row) => {
      const decided = nearbyActions(row, {
        isKnownMember: safeIsKnownMember,
        canInvite: !!safeCall(canInvite, false),
      });
      // Do not offer what this host cannot do. `nearbyActions` says what proximity ENTITLES someone to;
      // whether the surrounding app can carry it out is a separate question, and a button that quietly does
      // nothing is worse than an absent one — it teaches people the app is broken rather than incomplete.
      // The note stays either way: a stranger is still labelled a stranger.
      const actions = Array.isArray(supportedActions)
        ? decided.actions.filter((a) => supportedActions.includes(a))
        : decided.actions;
      // what a tap on the row does, decided here for both shells: a CONTACT opens their thread (by the contact the card
      // made, never the room key); with NO CARD from them this visit, one line on how to reach them. That line makes no
      // claim about the person: the room key is per visit, so a contact from an earlier visit has no card here yet.
      let contactId = null;
      try { contactId = typeof contactOf === 'function' ? (contactOf(row.id) ?? null) : null; } catch { contactId = null; }
      const tap = contactId
        ? { kind: 'contact', contactId, name: row.pseudonym }
        : { kind: 'no-card', notice: { key: 'how_to_reach', vars: { name: row.pseudonym } } };
      return { ...row, ...decided, actions, tap };
    });
    for (const row of rows) if (row.named && row.id) lastNames.set(row.id, row.pseudonym);
    // Live asks only, newest first. An expired one is not "greyed out" — it is gone, because the room has
    // moved on and an answer to it would arrive to nobody.
    // My own asks do not echo into the room list, but they DO get a row of their own: the question I
    // put out, how long it still stands, and how many rooms confirmed it.
    // Its LINE is decided here, once, for both shells: the question in its own words (the walk read "Your ask, heard
    // by 0" and not what was asked), heard by at least everyone who answered (an answer is proof it was heard), and the
    // minutes it still stands.
    // each answer named as the room names its sender (their face's label, else `nearbyWho`): the shells cut the key
    // themselves and the answerer read as a raw id until their card came
    const answererOf = nearbyWho({ rows, t, numberFor, lastNames });
    const myAskRows = safeCall(myAsks, []).filter((e) => isAskLive(e?.ask, now)).map((e) => {
      const answers = (Array.isArray(e.answers) ? e.answers : []).map((a) => ({ ...a, who: a?.label || answererOf(a?.from) }));
      const answerers = new Set((Array.isArray(e.answers) ? e.answers : []).map((a) => a?.from).filter(Boolean)).size;
      const heard = Math.max(Number(e.heard) || 0, answerers);
      const min = Math.max(1, Math.ceil(((e.ask?.expiresAt ?? now()) - now()) / 60_000));
      return { ...e, answers, line: { key: 'circle.nearbyScreen.my_ask_row', vars: { text: String(e.ask?.text ?? ''), heard, min } } };
    });
    const askRows = [...asks.values()]
      .filter((entry) => isAskLive(entry.ask, now))
      .sort((a, b) => b.ask.createdAt - a.ask.createdAt)
      .map((entry) => ({
        ...entry,
        ...askActions(entry.ask, { resonant: entry.resonant, now }),
      }));

    // Cards are attached to the peer row they belong to, so a face and a card are one thing on screen
    // rather than two lists the user has to reconcile.
    const withCards = rows.map((row) => (cards.has(row.id) ? { ...row, card: cards.get(row.id) } : row));

    // Live only. A broadcast invite expires in minutes by design, so a stale one is gone rather than greyed
    // out — offering a dead code is worse than offering nothing.
    const inviteRows = [...roomInvites.values()]
      .filter((inv) => isInviteLive(inv, now))
      .map((inv) => ({ invite: inv, ...inviteActions(inv, { now, isInCircle }) }));

    // who asked, who offers the circle: named as their chat lines are (`nearbyWho`), for the cards in the stream
    const whoOf = nearbyWho({ rows: withCards, t, numberFor, lastNames });
    const askRowsNamed = askRows.map((entry) => ({ ...entry, who: whoOf(entry.ask?.from) }));
    const inviteRowsNamed = inviteRows.map((entry) => ({ ...entry, who: whoOf(entry.invite?.from) }));

    return {
      ...built,
      rows: withCards,
      asks: askRowsNamed,
      myAsks: myAskRows,
      // a card the contact door held (a message request): who, and Accept, until a tap (Frits 2026-12-04)
      cardsAtDoor: safeCall(cardsAtDoor, []).map((h) => ({
        from: h.from,
        line: { key: 'circle.nearbyScreen.card_at_door', vars: { name: h.name ?? whoOf(h.from) } },
        actions: ['held-accept'],
      })),
      // How many asks this device declined to process, because one sender was flooding. Reported so a
      // surface can be honest about a partial view rather than presenting a filtered room as the room.
      asksIgnored,
      invites: inviteRowsNamed,
      allows,
      // Only present when I have joined the conversation. An empty array would read as "nobody has said
      // anything", which is a different fact from "I am not in this chat".
      // each line with who said it and when (`nearbyChatLines`), what both shells paint
      chat: allows.chat ? nearbyChatLines(chat.list(), { rows: withCards, me: safeCall(myRoomAddress, null), t, numberFor, lastNames }) : null,
      visibility: visibility(),
      quiet,
      radioOff: radioIsOff(),
      // Whether THIS host can offer the quiet/radio toggles at all (it has both a control and a store).
      hasRadioControl: !!(radio && control),
      isOpen: session.isOpen(),
    };
  }

  return {
    /** Enter the screen: announce, listen for peers and asks, watch for network changes. */
    open() {
      if (!session.isOpen()) { numberFor = localNumbers(); lastNames = new Map(); }   // a new visit: numbers and names start again
      session.open();      // advertising + peer subscription
      seenWas = seenNow();  // arriving is the announcement's work (greet); the switches below tell changes
      if (!unsubscribeControl && typeof control?.subscribe === 'function') {
        try { unsubscribeControl = control.subscribe(() => emit()) ?? null; }
        catch (err) { unsubscribeControl = null; try { onError?.(err, 'subscribeToControl'); } catch { /* */ } }
      }
      watcher.start();     // only while the screen is up: a closed screen has nothing to re-announce for
      if (typeof subscribeToAsks === 'function' && !unsubscribeAsks) {
        try { unsubscribeAsks = subscribeToAsks((ask) => { ingestAsk(ask); }) ?? null; }
        catch (err) { unsubscribeAsks = null; try { onError?.(err, 'subscribeToAsks'); } catch { /* */ } }
      }
      // Cards are RECEIVED regardless of my own card allow — looking is not disclosure, exactly as
      // browsing without announcing is not (ghost mode). The allow governs publishing mine.
      if (typeof subscribeToCards === 'function' && !unsubscribeCards) {
        try {
          unsubscribeCards = subscribeToCards((card) => {
            if (card?.from) { cards.set(card.from, card); emit(); }
          }) ?? null;
        } catch (err) { unsubscribeCards = null; try { onError?.(err, 'subscribeToCards'); } catch { /* */ } }
      }
      // Invites are RECEIVED regardless of what I publish — the same asymmetry as cards. Seeing that a
      // circle exists is not publishing one of mine.
      if (typeof subscribeToHeard === 'function' && !unsubscribeHeard) {
        try { unsubscribeHeard = subscribeToHeard(() => emit()) ?? null; }
        catch (err) { unsubscribeHeard = null; try { onError?.(err, 'subscribeToHeard'); } catch { /* */ } }
      }
      // an answer to my ask stays in the room: it is shown under the ask (myAsks), so the screen re-reads when one lands
      if (typeof subscribeToAnswers === 'function' && !unsubscribeAnswers) {
        try { unsubscribeAnswers = subscribeToAnswers(() => emit()) ?? null; }
        catch (err) { unsubscribeAnswers = null; try { onError?.(err, 'subscribeToAnswers'); } catch { /* */ } }
      }
      // a card held at the contact door arrived or was accepted: the screen re-reads (cardsAtDoor)
      if (typeof subscribeToCardsAtDoor === 'function' && !unsubscribeAtDoor) {
        try { unsubscribeAtDoor = subscribeToCardsAtDoor(() => emit()) ?? null; }
        catch (err) { unsubscribeAtDoor = null; try { onError?.(err, 'subscribeToCardsAtDoor'); } catch { /* */ } }
      }
      if (typeof subscribeToPresence === 'function' && !unsubscribePresence) {
        try {
          unsubscribePresence = subscribeToPresence((face) => {
            if (!face?.from) return;
            if (face.leaving) {
              left.add(face.from); faces.delete(face.from);
              // they chose to hide: their name is not kept for what they say after (a closed view keeps it)
              if (face.hidden) lastNames.delete(face.from);
            }
            else { left.delete(face.from); faces.set(face.from, face); }
            emit();
          }) ?? null;
        } catch (err) { unsubscribePresence = null; try { onError?.(err, 'subscribeToPresence'); } catch { /* */ } }
      }
      if (typeof subscribeToInvites === 'function' && !unsubscribeInvites) {
        try {
          unsubscribeInvites = subscribeToInvites((invite) => {
            if (invite?.circleId && isInviteLive(invite, now)) { roomInvites.set(invite.circleId, invite); emit(); }
          }) ?? null;
        } catch (err) { unsubscribeInvites = null; try { onError?.(err, 'subscribeToInvites'); } catch { /* */ } }
      }
      // Chat is different on purpose: the allow governs PARTICIPATING, both directions. Reading a room
      // conversation you have not joined is listening to people who believe they are talking among
      // participants.
      if (allows.chat && typeof subscribeToChat === 'function' && !unsubscribeChat) {
        try { unsubscribeChat = subscribeToChat((m) => chat.add(m)) ?? null; }
        catch (err) { unsubscribeChat = null; try { onError?.(err, 'subscribeToChat'); } catch { /* */ } }
      }
      emit();
    },

    /**
     * Leave the screen. Safe without a matching `open()`, and safe twice — teardown paths are unreliable,
     * and the one thing that must not survive is the advertising.
     */
    close() {
      watcher.stop();
      if (unsubscribeControl) {
        try { unsubscribeControl(); } catch (err) { try { onError?.(err, 'unsubscribeControl'); } catch { /* */ } }
        unsubscribeControl = null;
      }
      if (unsubscribeAsks) {
        try { unsubscribeAsks(); } catch (err) { try { onError?.(err, 'unsubscribeAsks'); } catch { /* */ } }
        unsubscribeAsks = null;
      }
      // Asks are dropped with the room, for the same reason the peer list is: a closed screen holding what
      // strangers needed is a quiet record of where someone has been.
      asks.clear();
      for (const [unsub, name] of [
        [unsubscribeCards, 'cards'], [unsubscribeChat, 'chat'], [unsubscribeInvites, 'invites'], [unsubscribePresence, 'presence'], [unsubscribeHeard, 'heard'], [unsubscribeAnswers, 'answers'], [unsubscribeAtDoor, 'atDoor'],
      ]) {
        if (!unsub) continue;
        try { unsub(); } catch (err) { try { onError?.(err, `unsubscribe:${name}`); } catch { /* */ } }
      }
      unsubscribeCards = null;
      unsubscribeChat = null;
      unsubscribeInvites = null;
      unsubscribePresence = null;
      unsubscribeHeard = null;
      unsubscribeAnswers = null;
      unsubscribeAtDoor = null;
      cards.clear();
      roomInvites.clear();
      chat.clear();     // leaving the room forgets the conversation — there is no history to come back to
      if (session.isOpen()) tellLeaving();   // the others drop my row now, not when the connection ends
      faces.clear(); left.clear();
      session.close();
      quiet = false;    // session-only by design: the next open starts visible again
      seenWas = false;
      emit();
    },

    isOpen: () => session.isOpen(),
    model,
    visibility,

    /** Session-only ghost: stay in the room and keep seeing it, without being announced. */
    setQuiet(v) {
      const next = v === true;
      if (next === quiet) return;
      quiet = next;
      if (session.isOpen() && !radioIsOff()) {
        applyHiding(true);
        if (quiet || !chosen()) adapter.goQuiet(); else adapter.goVisible();
      }
      tellSeenChange();   // "quiet for now" promises they do not see me: off their lists, and back when it ends
      emit();
    },

    /**
     * The room self's level was just chosen or changed (or the self changed): re-read `levelChosen` and announce
     * or stay unlisted to match — but never over the person's own quiet switch or the radio switch.
     */
    levelChanged() {
      if (session.isOpen() && !radioIsOff()) applyHiding(true);
      if (session.isOpen() && !radioIsOff() && !quiet) {
        if (chosen()) adapter.goVisible(); else adapter.goQuiet();
      }
      tellSeenChange();   // unlisted: off their lists too; listed again: back on them
      emit();
    },

    /**
     * The persisted radio switch. 'off' means nothing is browsed or announced on the local network —
     * not while the screen is open, not at rest — until it is turned back on. The store is written
     * FIRST so a crash right after still lands on the safe side.
     */
    setRadio(v) {
      if (v !== 'on' && v !== 'off') return;
      try { radio?.set?.(v); } catch (err) { try { onError?.(err, 'setRadio'); } catch { /* diagnostics only */ } }
      tellSeenChange();
      if (v === 'off') { roomKey?.leave?.()?.catch?.(() => { /* reported by the room key */ }); adapter.radioOff(); }
      else if (session.isOpen()) { roomKey?.viewOpened?.()?.catch?.(() => { /* reported by the room key */ }); announceOrQuiet(); }
      else adapter.radioOn();
      emit();
    },

    /**
     * Put an ask into the room.
     *
     * Composing and broadcasting are one call because a half-broadcast ask is not a state worth modelling:
     * either it went out or the room did not hear it, and the result says which. It is NOT added to my own
     * ask list — the room is what other people asked; my own question is not news to me.
     */
    async askRoom({ text, tags = [], ttlMs } = {}) {
      // hidden from the room: a question would tell it someone is here (`nearbyIsHidden`); `notice` is what to say
      if (nearbyIsHidden(visibility())) return { ok: false, reason: 'hidden', notice: 'ask_hidden' };
      const built = createAsk({ text, tags, ttlMs, from: safeCall(myRoomAddress, null), now });
      if (!built.ok) return { ok: false, reason: built.reason };
      if (!askChannel?.broadcast) return { ok: false, reason: 'no-channel', ask: built.ask };
      try {
        const result = await askChannel.broadcast(built.ask);
        // Reports the REAL reach. "Asked 3 of 5 nearby" is honest; "sent" implies everyone heard it.
        emit();   // my ask does not echo into the room list, but its OWN row (heard + clock) must appear now
        // what to say: the real reach, and who it missed and why (`askReachNotice`), named as the room names them
        const tt = translatorOr(t, 'nearbyScreen.js');
        const notice = askReachNotice(result, nearbyWho({ rows: model().rows, t: tt, numberFor, lastNames }), tt);
        return { ok: true, ask: built.ask, ...result, notice };
      } catch (err) {
        try { onError?.(err, 'askRoom'); } catch { /* diagnostics only */ }
        return { ok: false, reason: err?.message ?? 'broadcast-failed', ask: built.ask };
      }
    },

    /**
     * Answer an ask — the disclosure, and the only thing here that reveals me.
     *
     * Point-to-point to the asker. Deliberately no "and tell the room I answered".
     */
    async answer(askId, text) {
      const entry = asks.get(askId);
      if (!entry) return { ok: false, reason: 'unknown-ask' };
      const built = answerAsk({ ask: entry.ask, text, from: safeCall(myRoomAddress, null), now });
      if (!built.ok) return { ok: false, reason: built.reason };
      if (!askChannel?.sendAnswer) return { ok: false, reason: 'no-channel' };

      const sent = await askChannel.sendAnswer(built.answer, entry.ask.from);
      if (!sent.ok) return sent;
      // Answering is a one-way door for THIS ask: I have already revealed myself, so it leaves the room.
      asks.delete(askId);
      emit();
      // An answer opens NO direct thread: it went to the asker's room key and stays in the room (the asker reads it
      // under their ask). The only way to a contact is 'deel je kaart', which hands over the person's own address.
      return { ok: true, peer: entry.ask.from };
    },

    /** The per-device allows, as they stand. */
    allows: () => allows,

    /**
     * Change an allow. Turning chat OFF leaves the conversation immediately and forgets it — a setting that
     * only stops future messages would leave the last ones on screen after you opted out.
     */
    setAllow(key, value) {
      const next = roomAllows({ ...allows, [key]: value === true });
      const wasChat = allows.chat;
      allows = next;
      if (wasChat && !allows.chat) {
        if (unsubscribeChat) {
          try { unsubscribeChat(); } catch { /* best-effort */ }
          unsubscribeChat = null;
        }
        chat.clear();
      } else if (!wasChat && allows.chat && session.isOpen() && typeof subscribeToChat === 'function') {
        try { unsubscribeChat = subscribeToChat((m) => chat.add(m)) ?? null; }
        catch (err) { try { onError?.(err, 'subscribeToChat'); } catch { /* */ } }
      }
      emit();
      return allows;
    },

    /**
     * Publish a circle invite into the room.
     *
     * The invite itself must already have been built by the substrate (`buildCircleInviteUri`), which is
     * admin-gated — this does not mint one, it only carries one. What it adds is the per-circle allow and
     * the room's much tighter expiry ceiling.
     */
    async publishInvite({ uri, circleId, circleName, expiresAt } = {}) {
      // hidden from the room: offering a circle would tell it someone is here (`nearbyIsHidden`)
      if (nearbyIsHidden(visibility())) return { ok: false, reason: 'hidden', notice: 'invite_hidden' };
      const built = prepareBroadcastInvite({
        uri, circleId, circleName, expiresAt,
        allows: publishAllows, from: safeCall(myRoomAddress, null), now,
      });
      if (!built.ok) return built;
      if (!askChannel?.broadcastKind) return { ok: false, reason: 'no-channel', invite: built.invite };
      try {
        const result = await askChannel.broadcastKind(INVITE_MESSAGE, { invite: built.invite });
        return { ok: true, invite: built.invite, ...result };
      } catch (err) {
        try { onError?.(err, 'publishInvite'); } catch { /* */ }
        return { ok: false, reason: err?.message ?? 'broadcast-failed' };
      }
    },

    /** The per-circle publish allows, as they stand. */
    invitePublishAllows: () => ({ ...publishAllows }),

    /** Allow or stop publishing ONE circle. There is no all-circles form, deliberately. */
    setInvitePublish(circleId, value) {
      if (!circleId) return { ...publishAllows };
      publishAllows = value === true
        ? { ...publishAllows, [circleId]: true }
        : Object.fromEntries(Object.entries(publishAllows).filter(([k]) => k !== circleId));
      emit();
      return { ...publishAllows };
    },

    /** Publish my card to the room. Refused unless the card allow is on. */
    async showCard({ label, line, tags } = {}) {
      if (!allows.card) return { ok: false, reason: 'card-not-allowed' };
      // hidden from the room: a card would tell it someone is here (`nearbyIsHidden`)
      if (nearbyIsHidden(visibility())) return { ok: false, reason: 'hidden', notice: 'card_hidden' };
      // the room self's level `none`: the room is told nothing — no card, whatever was typed
      if (typeof roomLevel === 'function') {
        let level = null;
        try { level = await roomLevel(); } catch { level = null; }
        if (level === 'none') return { ok: false, reason: 'level-none' };
      }
      const built = createCard({ label, line, tags, from: safeCall(myRoomAddress, null), now });
      if (!built.ok) return built;
      if (!askChannel?.broadcastKind) return { ok: false, reason: 'no-channel', card: built.card };
      try {
        const result = await askChannel.broadcastKind(CARD_MESSAGE, { card: built.card });
        return { ok: true, card: built.card, ...result };
      } catch (err) {
        try { onError?.(err, 'showCard'); } catch { /* */ }
        return { ok: false, reason: err?.message ?? 'broadcast-failed' };
      }
    },

    /** Say something in the room chat. The allow is enforced in `createChatMessage`; being hidden, here. */
    async say(text) {
      // hidden from the room: a line would tell it someone is here (`nearbyIsHidden`); `notice` is what to say
      if (nearbyIsHidden(visibility())) return { ok: false, reason: 'hidden', notice: 'chat_hidden_line' };
      const built = createChatMessage({ text, from: safeCall(myRoomAddress, null), allows, now });
      if (!built.ok) return built;
      if (!askChannel?.broadcastKind) return { ok: false, reason: 'no-channel' };
      // Mine appears locally, AT ONCE: the room does not echo it back, a message that vanishes on send reads as a
      // failure, and one that appears only when the whole fan has settled waits on the slowest peer in the room
      chat.add(built.message);
      try {
        const result = await askChannel.broadcastKind(CHAT_MESSAGE, { message: built.message });
        return { ok: true, message: built.message, ...result };
      } catch (err) {
        try { onError?.(err, 'say'); } catch { /* */ }
        return { ok: false, reason: err?.message ?? 'broadcast-failed' };
      }
    },

    /** Hide an ask for me. Tells the asker nothing — that is the whole point of dismissing. */
    dismissAsk(askId) {
      if (asks.delete(askId)) emit();
    },

    /** Actions for one row id, for a host that renders rows itself. */
    actionsFor(rowId) {
      const row = model().rows.find((r) => r.id === rowId) ?? null;
      return row ? { actions: row.actions, isMember: row.isMember, note: row.note } : null;
    },

    /** Re-render on demand (a skill published, a roster change). */
    refresh: emit,

    /** Watch the model; returns an unsubscribe. */
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
  };
}

function safeCall(fn, fallback) {
  try { return typeof fn === 'function' ? fn() : fn ?? fallback; }
  catch { return fallback; }
}
