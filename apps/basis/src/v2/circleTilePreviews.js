/**
 * basis v2 — circle tile activity previews.
 *
 * Today's launcher tiles show member count only.  Activity previews put an
 * activity-style subtitle on each tile ("Mira: brood gehaald ✓",
 * "3 new questions on the board") + an unread-count badge.  This module
 * is the pure projection over the existing EventLog ('s Stream
 * already reads the same firehose); web + mobile render thin views over
 * the resulting per-circle map.
 *
 * Output shape per circleId:
 *   { subtitle: string|null, ts: number, unread: number, kinds: string[], unreadIds: Array<{id, at}> }
 *
 *   subtitle = "<actor>: <text>" when the most-recent event carries both
 *              (e.g. a post / chat-message payload), or null when no
 *              event matched a renderable shape (host falls back to the
 *              member-count meta).
 *   ts       = when the most-recent matched event ARRIVED on this device (`landedAt`; 0 when none): what the news is
 *              ordered by. Not when it was said: a tile that shows a time shows this one.
 *   unread   = number of events for this circle whose `ts > seenAt[id]` AND that
 *              `countsAsUnread` — what OTHERS said on the human lane
 *              (default seenAt 0 → "all of that is unread the first time").
 *
 * Note the host owns the seenAt store — on the launcher we never touch
 * it; opening a circle AND leaving it bump it to Date.now() (`bumpSeenAt(id)`),
 * so what happened while you were inside is not "new" when you get back.  Pure
 * helpers stay testable with a Map-backed snapshot.
 */
import { replyFactWords } from './replyLine.js';
import { nounWord } from './nounNames.js';
import { sharedCircleLocale } from '../locales/index.js';
import { eventCircleId } from './circleStream.js';
import { isKeyLike } from './personLabel.js';
import { isItemLanding } from './itemLanding.js';
import { landedTimeOf } from '../eventLog.js';
import { itemKindChip } from './embedChips.js';
import { knownConversationKindsOf, showsInConversation } from './conversationKinds.js';
import { param, PARAM_SCOPE, PARAM_KIND, entryKind, LANE } from '@onderling/item-store';

// Parameter register (#36) — tile subtitle render cap (scope:device, kind:internal). `param()` returns 60.
const MAX_SUBTITLE_LEN = param({ key: 'circleTile.maxSubtitleLen', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 60 });
/** How long the circles list waits after a line lands before it paints, so a burst (a catch-up) paints once. */
const TILE_REPAINT_WAIT_MS = param({ key: 'circleTile.repaintWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 250 });

/** Whether a logged entry can change a circle's tile: the same rule `buildTilePreviews` reads by. */
function speaksOnTile(event) {
  if (!event || typeof event !== 'object' || !eventCircleId(event)) return false;
  return isItemLanding(event) || entryKind(event.type).lane === LANE.HUMAN;
}

/**
 * THE CIRCLES LIST HEARS A LINE THAT LANDS WHILE IT IS ON SCREEN. Calls `fn` once per burst of entries that can change a
 * tile (a line on the human lane, a landed item), a short wait after the first. The host paints its list in `fn` (web:
 * only when the list is the tab showing; mobile: a tick its previews read). Until 2026-11-20 nothing told the list: a
 * line landed and was in the circle, and the tile kept its old preview and count until the person left and came back.
 *
 * @param {{subscribe: (fn: (event: object) => void) => (() => void)}} eventLog
 * @param {() => void} fn
 * @param {object} [o]
 * @returns {() => void} stop
 */
export function subscribeTileChanges(eventLog, fn, { waitMs = TILE_REPAINT_WAIT_MS, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (h) => clearTimeout(h) } = {}) {
  if (typeof eventLog?.subscribe !== 'function' || typeof fn !== 'function') return () => {};
  let pending = null;
  const off = eventLog.subscribe((event) => {
    if (pending || !speaksOnTile(event)) return;
    pending = setTimer(() => { pending = null; try { fn(); } catch { /* the next landing paints again */ } }, Number(waitMs));
  });
  return () => { try { off?.(); } catch { /* already gone */ } if (pending) clearTimer(pending); pending = null; };
}


/**
 * Project an event list + seenAt snapshot into per-circle tile previews.
 *
 * @param {object}   [opts]
 * @param {object[]} [opts.events=[]]   LoggedEvent[] (any order; we sort)
 * @param {object[]} [opts.circles=[]]  normalised circles ({ id, ... })
 * @param {Object<string,number>} [opts.seenAt={}]  { [circleId]: epochMs }
 * @param {string[]} [opts.myRefs=[]]  this person's refs — their own lines are never unread
 * @param {(key: string) => string} [opts.t]  the translator: a landed item's subtitle names its kind in words
 * @param {Set<string>} [opts.readIds]  every id the person READ, on any of their devices (`readMarks.js`): never new
 * @param {number} [opts.since]  the news window's start (0 = none): older is not new (`unreadOnAnyDevice`)
 * @param {(event: object) => boolean} [opts.skip]  an event another block holds: not counted here
 * @returns {Object<string, {subtitle: string|null, ts: number, unread: number, kinds: string[], unreadIds: Array<{id: string, at: number}>}>}
 */
export function buildTilePreviews({ events = [], circles = [], seenAt = {}, myRefs = [], actorLabel = null, t = null, readIds = null, since = 0, skip = null } = {}) {
  const known = new Set((circles || []).map((c) => c?.id).filter(Boolean));
  const out = {};
  // Seed entries for every known circle so the host can drive layout
  // off a stable keyset even when a circle has zero events.
  for (const id of known) out[id] = { subtitle: null, ts: 0, unread: 0, kinds: [], unreadIds: [] };

  const sorted = [...(events || [])]
    .filter((e) => e && typeof e === 'object')
    .sort((a, b) => landedTimeOf(b) - landedTimeOf(a));   // newest ARRIVAL first

  for (const event of sorted) {
    const cid = eventCircleId(event);
    if (!cid || !known.has(cid)) continue;
    const entry = out[cid];
    // News is a line on the human lane or an item that landed (and is still held); a system row (a notification, a
    // statement) never speaks on the tile
    const landing = isItemLanding(event);
    if (!landing && entryKind(event.type).lane !== LANE.HUMAN) continue;
    // …and a line of a kind this circle's conversation has off does not speak on the tile either (the one filter)
    if (!landing && !showsInConversation(event, knownConversationKindsOf(cid))) continue;

    // First touch sets subtitle + ts (sorted newest-first).
    if (entry.subtitle === null && entry.ts === 0) {
      const sub = landing ? landingSubtitle(event, { actorLabel, t }) : renderSubtitle(event, { actorLabel, t });
      if (sub) entry.subtitle = sub;
      entry.ts = landedTimeOf(event);
    }
    // Unread: what someone ELSE said, newer than the host-supplied seenAt. `seenAt: null` is "the marks are not known
    // yet" (sealed, not loaded): then nothing is counted, never everything (ledger L1085); `{}` is known and empty.
    if (seenAt === null) continue;
    const seen = typeof seenAt[cid] === 'number' ? seenAt[cid] : 0;
    // new = LANDED here after I looked (a line the relay held for hours counts once it arrives)
    // …and read on none of my devices (the read set holds the source's id: a landed item's, a line's own)
    const sourceId = landing ? event.payload.itemId : event.id;
    // `skip`: what another block holds (Vandaag's circle block leaves out what is addressed to the person)
    if (landedTimeOf(event) > seen && countsAsUnread(event, { myRefs }) && !(typeof skip === 'function' && skip(event))
      && unreadOnAnyDevice({ id: sourceId, landedAt: landedTimeOf(event) }, { readIds, since })) {
      entry.unread += 1;
      // what opening the circle marks read: the id with the SOURCE's time (the same on every device)
      entry.unreadIds.push({ id: sourceId, at: landing ? (event.payload.saidAt ?? event.ts ?? 0) : (event.ts ?? 0) });
      // what is new, by kind (the label a row of news carries): a landed item's own kind, else the line's kind
      const kind = landing ? event.payload.kind : (event.payload?.kind ?? event.type);
      if (typeof kind === 'string' && !entry.kinds.includes(kind)) entry.kinds.push(kind);
    }
  }

  return out;
}

/**
 * THE READ RULE — "read on any device": a thing is unread when it landed here inside the window (`since`, the news
 * window; 0 = no window) and its source id is in no read set of the person's devices (`readMarks.js`). The one test both
 * of Vandaag's news blocks read ("Nieuw voor jou" through `notificationRows`, "Kringen met nieuws" through the tiles'
 * count), so a thing read on any device leaves both at once.
 * @param {{id: string, landedAt: number}} thing
 * @param {{readIds?: Set<string>|null, since?: number}} [o]
 */
export function unreadOnAnyDevice({ id, landedAt } = {}, { readIds = null, since = 0 } = {}) {
  return landedAt >= since && !(readIds && typeof readIds.has === 'function' && readIds.has(id));
}

/**
 * Does this event count toward a circle's unread badge? The rule: news is ANOTHER PERSON's line on the human lane.
 *   - The HUMAN lane only — the entry-kinds dictionary decides, so a system kind (roster, rules, a join, an unlisted
 *     type) never counts.
 *   - Not mine: not one of `myRefs` (the shells pass 'me' and every address this person's devices speak as, so a
 *     second device of the same person is mine too).
 *   - Not my own device talking to me: a 'bot' line scoped to me alone (the wizard's lines, the fallback offer).
 * A circle you just made used to greet you with "6 unread": your own setup and your own sends.
 * One decision, read by the web launcher and the mobile one alike.
 *
 * @param {object} event   a LoggedEvent
 * @param {{myRefs?: string[]}} [o]
 * @returns {boolean}
 */
export function countsAsUnread(event, { myRefs = [] } = {}) {
  if (!event || typeof event !== 'object') return false;
  if (!isItemLanding(event) && entryKind(event.type).lane !== LANE.HUMAN) return false;
  // a kind the circle's conversation has off is not news (the circle's kinds bind on every reader, not only the thread)
  if (!isItemLanding(event) && !showsInConversation(event, knownConversationKindsOf(eventCircleId(event)))) return false;
  const actor = event.actor ?? event.payload?.actor ?? null;
  if (actor === 'bot' && event.payload?.scope === 'self') return false;
  return !(actor && myRefs.includes(actor));
}

/**
 * Best-effort subtitle from a logged event.  Returns null when nothing
 * renderable is in the payload (host falls back to member-count meta).
 *
 * The sender before the text is a NAME or nothing: `actorLabel(actor)` (a host holding the roster passes it) names
 * them, and an actor that is a key is left out rather than printed — "hoi", never "zWOPwK1R: hoi".
 *
 * @param {object} event
 * @param {{ actorLabel?: ((actor: string) => string|null)|null }} [opts]
 */
export function renderSubtitle(event, { actorLabel = null, t = null } = {}) {
  if (!event || typeof event !== 'object') return null;
  const p = (event.payload && typeof event.payload === 'object') ? event.payload : {};
  const raw = pickActor(event, p);
  const text = saidOnTile(p.said ?? (raw === 'bot' ? saidFromReplyText(p.text) : null), t) ?? pickText(p);
  if (!text) return null;
  const named = raw && typeof actorLabel === 'function' ? actorLabel(raw) : null;
  const actor = named ?? ownLineActor(raw, t) ?? (raw && !OWN_LINE_ACTORS.has(raw) && !isKeyLike(raw) ? raw : null);
  const trimmed = truncate(text);
  return actor ? `${actor}: ${trimmed}` : trimmed;
}

/**
 * The circle's own answer about a task, worded for the tile from what it SAID (`said`, the reply line's key and values,
 * kept on the bubble, and signed with a bot member's line so every member's tile has it) and the task's DECLARED noun (`noun.task`, the tasks manifest), not from the reply's text: that is
 * the household bot's own vocabulary (a circle template names its own nouns). Null for anything else: its text stands.
 */
const TILE_SAID = Object.freeze({
  'circle.reply.chore_claimed': 'circle.tile.said.chore_claimed', 'circle.reply.chore_theirs': 'circle.tile.said.chore_theirs',
  'circle.reply.chore_given': 'circle.tile.said.chore_given', 'circle.reply.chore_open': 'circle.tile.said.chore_open',
  'circle.reply.chore_due': 'circle.tile.said.chore_due', 'circle.reply.chore_removed': 'circle.tile.said.chore_removed',
  'circle.reply.chore_edited': 'circle.tile.said.chore_edited',
  'circle.reply.who_held': 'circle.tile.said.chore_held', 'circle.reply.who_open': 'circle.tile.said.chore_nobody',
});
/**
 * What an OLDER answer said, read back from its text: a bubble written before `said` was kept carries only the reply's
 * words ("Chore 'Water the plants' is taken.", or "Klusje …" when the circle answered in Dutch). Each reply line the tile
 * rewords is matched in every language the app speaks, its slots taken back as the values; null when none fits, so the
 * text stands. The broad "is {{name}}'s" goes last: a narrower line wins.
 */
let oldReplyPatterns = null;
function replyPatterns() {
  if (oldReplyPatterns) return oldReplyPatterns;
  const keys = Object.keys(TILE_SAID).sort((a, b) => (a === 'circle.reply.chore_theirs') - (b === 'circle.reply.chore_theirs'));
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  oldReplyPatterns = [];
  for (const block of Object.values(sharedCircleLocale)) {
    for (const key of keys) {
      const text = block?.reply?.[key.slice('circle.reply.'.length)]?.text;
      if (typeof text !== 'string') continue;
      const slots = [];
      const parts = text.split(/\{\{(\w+)\}\}/);
      const source = parts.map((part, i) => {
        if (i % 2 === 0) return escape(part);
        slots.push(part);
        // a day after a word ("is on {{when}}") is the day itself; tacked on ("is taken{{when}}") it is ", <day>" or nothing
        if (part === 'when') return parts[i - 1].endsWith(' ') ? '(.+?)' : '((?:, .+?)?)';
        return '(.+?)';
      }).join('');
      if (!slots.includes('title')) continue;
      oldReplyPatterns.push({ key, slots, re: new RegExp(`^${source}$`) });
    }
  }
  return oldReplyPatterns;
}
function saidFromReplyText(text) {
  if (typeof text !== 'string' || !text) return null;
  for (const { key, slots, re } of replyPatterns()) {
    const m = re.exec(text.trim());
    if (!m) continue;
    const vars = Object.fromEntries(slots.map((slot, i) => [slot, m[i + 1]]));
    if (!vars.title || ('name' in vars && !vars.name) || ('who' in vars && !vars.who)) continue;
    return { key, vars };
  }
  return null;
}

function saidOnTile(said, t) {
  const key = TILE_SAID[said?.key];
  if (!key || typeof t !== 'function') return null;
  const vars = said.vars && typeof said.vars === 'object' ? said.vars : {};
  if (typeof vars.title !== 'string' || !vars.title) return null;
  const noun = nounWord(t, 'task');
  if (!noun || noun === 'noun.task') return null;
  // worded by the reply's own renderer (its who and its day the same), under the tile's key, with the declared noun
  const line = replyFactWords({ ...said, key, vars: { when: '', ...vars, noun: noun.charAt(0).toLocaleUpperCase() + noun.slice(1) } }, t);
  return line && line !== key ? line : null;
}

/** The two actor labels a shell puts on its OWN lines: the circle's answer ('bot') and the person's ('me'). */
const OWN_LINE_ACTORS = new Set(['bot', 'me']);
/** What the tile says for them: the circle's answer is the circle speaking (no name in front), the person's own is "You". */
function ownLineActor(raw, t) {
  if (raw !== 'me' || typeof t !== 'function') return null;
  const you = t('circle.tile.you');
  return you && you !== 'circle.tile.you' ? you : null;
}

/** A landed item on the tile: who (a name, never a key) and its kind in words: "Tester B: 🙋 Vraag". */
function landingSubtitle(event, { actorLabel = null, t = null } = {}) {
  const chip = itemKindChip(event.payload?.kind);
  if (!chip) return null;
  const word = typeof t === 'function' ? t(chip.labelKey) : null;
  const what = word && word !== chip.labelKey ? `${chip.icon} ${word}` : chip.icon;
  const raw = event.actor ?? null;
  const named = raw && typeof actorLabel === 'function' ? actorLabel(raw) : null;
  const actor = named ?? (raw && !isKeyLike(raw) ? raw : null);
  return actor ? `${actor}: ${what}` : what;
}

/** The words an event's payload carries (a line's text, a post's body, a title), or null: the tile's and the news rows'. */
export function pickText(payload) {
  const candidates = [payload.text, payload.body, payload.message, payload.title, payload.label];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

function pickActor(event, payload) {
  const candidates = [payload.actor, payload.author, payload.from, payload.sender, event.actor];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

function truncate(s) {
  return s.length > MAX_SUBTITLE_LEN ? `${s.slice(0, MAX_SUBTITLE_LEN - 1).trimEnd()}…` : s;
}

/**
 * Convenience: bump a seenAt map entry to `now` (or Date.now()).  Pure;
 * returns a new object so the caller can re-render off a fresh
 * reference.  Host persists the result (localStorage / AsyncStorage).
 */
export function bumpSeenAt(seenAt, circleId, now = Date.now()) {
  if (!circleId) return seenAt || {};
  return { ...(seenAt || {}), [circleId]: now };
}

/**
 * The circle a person LEAVES is seen up to that moment — what happened while they were inside it (their own sends, a
 * join they watched) is not news when they get back to the launcher. A subscriber for the shared active-circle signal
 * (`subscribeActiveCircle`): it remembers the open circle and calls `onLeave(id)` when that changes to anything else.
 * Both shells hand it their own seenAt write.
 *
 * @param {(circleId: string) => void} onLeave
 * @returns {(current: string|null) => void}
 */
export function seenOnLeave(onLeave) {
  let open = null;
  return (current) => {
    const next = current || null;
    if (open && open !== next) { try { onLeave(open); } catch { /* a failed write must not break the signal */ } }
    open = next;
  };
}

