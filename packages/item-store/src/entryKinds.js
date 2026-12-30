/**
 * ENTRY KINDS — the one table that says how a logged entry behaves.
 *
 * Every event in a circle lands in one append-only log (the C15 "one stream" decision), and three separate
 * questions get asked about each entry:
 *
 *   • does it show in a conversation, or is it system plumbing?   → `lane`
 *   • may it wake an offline device?                              → `wakes`
 *   • how long is it kept?                                        → `retain`
 *   • is it auditable — i.e. immutable once written?              → `audit`
 *
 * Until now each answer lived somewhere different: `silent: true` was stamped by hand at every append site,
 * the wake rule was re-derived per call site, and retention was one number for everything. Behaviour that is
 * decided in four places drifts, and the drift is invisible — a silent entry that wakes a phone, or a
 * conversation showing a roster ping, both look like ordinary bugs rather than a missing rule.
 *
 * So: **the KIND carries the behaviour, and this is the only table.** `isSilentEntry` / `shouldWakeForEntry`
 * become lookups rather than conventions.
 *
 * ── Why this lives in a substrate package ────────────────────────────────────────────────────────────────
 * pinboard decides whether a fanned governance event may wake a device, and basis decides whether the same
 * event shows in chat. pinboard cannot import basis app code (invariant 5), so before this the wake rule
 * existed TWICE — in `governanceLog.js` and again inline in pinboard's `broadcastCircleGovernance` — held
 * together only by a fitness test. A shared substrate module is importable by both, which retires the
 * duplication instead of guarding it.
 */

import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/core';

/** Which surface an entry belongs to. `human` shows in a conversation; `system` is plumbing. */
export const LANE = Object.freeze({ HUMAN: 'human', SYSTEM: 'system' });

/** Retention classes. Durations are a per-user setting; these are the buckets they apply to. */
export const RETAIN = Object.freeze({
  SHORT: 'short',   // pure plumbing — roster pings, delivery state
  CHAT: 'chat',     // conversational content whose durable head lives ELSEWHERE (e.g. a task's store row)
  AUDIT: 'audit',   // compacts rather than dropping; a trail that silently forgets looks complete
  // The entry IS the record — NEVER drops, never compacts. Membership (the roster is a fold of these; one
  // compacting away silently changes who-is-in on rebuild) and chat messages (the conversation's record on
  // the device log — dropping them is data destruction, "pod kwijt = ongemak, geen verlies"). Consequence,
  // named: record-class lanes grow without bound, which is the trigger for the log's storage-structure work.
  RECORD: 'record',
  // Not a log class — a STORE row kept aside so it can be put back for a while (a removed list, an entry in the trash)
  // and dropped unread past its window. One window for every keep-aside (30 days to restore, Frits on 2026-10-05).
  KEEP_ASIDE: 'keepAside',
  // A Nearby room conversation this device chose to keep (the person's setting, default 7 days), then dropped.
  ROOM: 'room',
  // The person's own acts on this device (which op, through which door, in which circle): their own record, read only
  // by them. The person sets the window in weeks (default 13); dropped past it, never compacted.
  OWN: 'own',
});

/*
 * ── The BINDING columns (declared 2026-09-15, read by nothing yet — the "shadow" step) ──────────────
 *
 * Beside the four questions above, a kind now answers four more: which key must have SIGNED it, what it is
 * ABOUT, which verifier a receiver ACCEPTS it with, and whether a person's own devices carry it to each
 * other. Today every rail chooses its verifier at wiring time and nothing declares which; on 2026-09-14 a
 * lane's kind name disagreed with this table about its lane and every statement painted as a bubble. These
 * columns are the declaration. They are pinned against the rails' real verifiers by a fitness test, and the
 * rails will READ them in a later step; until then a wrong cell changes nothing at runtime and fails a test.
 */

/** Which key must have signed an entry of this kind. `local` = this device's own unsigned record, never carried. */
export const SIGNS = Object.freeze({
  ROOT: 'root',                   // the recovery phrase, inside a ceremony
  PERSON: 'person',               // the person's key (today the static profile key; a rotating one is designed)
  DEVICE: 'device',               // the device's root-signed delegation key
  CIRCLE: 'device-in-circle',     // the per-circle address — the roster's proven set
  AGENT_OWNER: 'agent-owner',     // a bot's owner key
  LOCAL: 'local',                 // written by this device about itself; never leaves it
});
/** What an entry of this kind is ABOUT — the axis a revocation or eviction acts on. */
export const SUBJECT = Object.freeze({ PERSON: 'person', DEVICE: 'device', NONE: 'none' });
/** The named verifier a receiver folds the kind with. `none` = never accepted from a peer. */
export const ACCEPTS = Object.freeze({
  ROSTER: 'roster-binding',           // rosterBindingVerifier — the author is a proven per-circle address of a member
  MEMBERSHIP: 'membership-binding',   // membershipBindingVerifier — the roster rule plus the ceremony rule
  KEY: 'key-binding',                 // keyBindingVerifier — the roster rule plus the rotation class
  DEVICE_SET: 'device-set',           // deviceSetBindingVerifier — the person's own root-signed devices
  NONE: 'none',
});
/** Whether a person's own devices carry the kind to each other, and how. */
export const SYNC = Object.freeze({ CIRCLE: 'circle-default', SIBLINGS: 'siblings', NONE: 'none' });

const LOCAL_BINDING = Object.freeze({ signs: SIGNS.LOCAL, subject: SUBJECT.NONE, accepts: ACCEPTS.NONE, syncPolicy: SYNC.NONE });
/** A circle lane's usual binding: signed per circle, about nothing in particular, folded with the roster rule. */
const CIRCLE_BINDING = (over = {}) => Object.freeze({ signs: SIGNS.CIRCLE, subject: SUBJECT.NONE, accepts: ACCEPTS.ROSTER, syncPolicy: SYNC.CIRCLE, ...over });

/**
 * `mirrored`: does the person's own history mirror (and its export) keep entries of this kind? REQUIRED on every kind
 * (docs/decisions.md 2026-11-13): it is a separate question from `syncPolicy`, which says what is CARRIED between devices
 * and members. A kind declared without it throws here, at load.
 */
const K = (lane, wakes, retain, audit, binding = LOCAL_BINDING, mirrored) => {
  if (typeof mirrored !== 'boolean') throw new TypeError('entryKinds: every kind declares `mirrored` (true or false)');
  return Object.freeze({ lane, wakes, retain, audit, ...binding, mirrored });
};

/**
 * The table. A kind absent from it is treated as `system / never wakes / short / not auditable` — the
 * conservative reading, so an unregistered kind cannot wake a phone or masquerade as conversation.
 */
export const ENTRY_KINDS = Object.freeze({
  // ── human-facing ──────────────────────────────────────────────────────────
  'chat-message':    K(LANE.HUMAN, true,  RETAIN.RECORD, false, CIRCLE_BINDING(), true),   // the conversation's RECORD — never drops
  task:              K(LANE.HUMAN, true,  RETAIN.CHAT, false, LOCAL_BINDING, true),     // a task LINE in the conversation — derived from a head, never the statement itself
  ask:               K(LANE.HUMAN, true,  RETAIN.CHAT, false, LOCAL_BINDING, true),   // legacy content kinds: demo seed + noticeboard intents, never a signed statement
  offer:             K(LANE.HUMAN, true,  RETAIN.CHAT, false, LOCAL_BINDING, true),
  lend:              K(LANE.HUMAN, true,  RETAIN.CHAT, false, LOCAL_BINDING, true),
  // A person's turn with an assistant (the household bot's door): their words and its replies. NOT the record — what
  // a turn DID (a list line, an appointment, a setting) is a store row and stays; the words are plumbing to it, which is
  // the chat class by its own definition. The record rule is for people's conversations with each other. Written by
  // the device that hosts the door, about the one person whose thread it is; never accepted from a peer, never carried.
  'assistant-turn':  K(LANE.HUMAN, false, RETAIN.CHAT, false, { signs: SIGNS.LOCAL, subject: SUBJECT.PERSON, accepts: ACCEPTS.NONE, syncPolicy: SYNC.NONE }, false),

  // ── system lane ───────────────────────────────────────────────────────────
  // `governance` carries ONE per-event exception, which stays explicit rather than becoming a second
  // table: a decision OPENING may wake (it needs a vote), individual votes and resolves must not.
  // See `governanceWakes()`.
  governance:        K(LANE.SYSTEM, false, RETAIN.AUDIT, true, CIRCLE_BINDING(), true),
  report:            K(LANE.SYSTEM, false, RETAIN.AUDIT, true, LOCAL_BINDING, true),
  // The items lane's signed statements: the carrier of a store head (a full-item snapshot, a removal), verified
  // at the rail and merged into the circle's store. Plumbing — the head is what a screen reads and what a
  // conversation line would be derived from; the statement itself must never paint. Same retention as the
  // human task kind: the store row is the durable head, the statements age out and catch-up re-serves heads.
  'items':  K(LANE.SYSTEM, false, RETAIN.CHAT, false, CIRCLE_BINDING(), true),
  // The two kinds production appended unregistered (measured over the suites, 2026-11-13), declared as they behaved:
  // a panel's 'this changed, repaint' ping and an app's alert bubble. Plumbing, not the record: not mirrored.
  'item-changed':    K(LANE.SYSTEM, false, RETAIN.SHORT, false, LOCAL_BINDING, false),
  notification:      K(LANE.SYSTEM, false, RETAIN.SHORT, false, LOCAL_BINDING, false),
  'delivery-state':  K(LANE.SYSTEM, false, RETAIN.SHORT, false, LOCAL_BINDING, true),
  // A store row someone else wrote, held by this device for the first time: a REFERENCE (circle, item id, kind,
  // author), never its words. The store keeps no landing time, so this is what makes a late arrival news. Written by
  // this device about itself, never carried; the item's own row is the durable head.
  'item-landed':     K(LANE.SYSTEM, false, RETAIN.CHAT, false, LOCAL_BINDING, true),
  // What this device PROVED about an items statement's place on a settings line ("behind change k" / "not behind"),
  // and, only where a take-back needs it, the row as it was. A cache of fixed answers, each device its own (its links
  // differ): never carried, never accepted from a peer, not mirrored, never news, never a wake. Ages out with the items
  // statements it judges (the same class); a lost entry is judged again.
  'content-judged':  K(LANE.SYSTEM, false, RETAIN.CHAT, false, LOCAL_BINDING, false),
  // A planned occurrence that RAN (pending work): written once per occurrence id by the host that ran it — first
  // write wins, so a second host or a repeat never records a second run. Short: the row's own `lastRunAt` is the
  // durable head; the mark only has to outlive the occurrence's window.
  'intention-done':  K(LANE.SYSTEM, false, RETAIN.SHORT, true, LOCAL_BINDING, true),
  'key-event':       K(LANE.SYSTEM, false, RETAIN.RECORD, true, CIRCLE_BINDING({ accepts: ACCEPTS.KEY }), true),  // the group-key chain refolds from these — a version that compacts away silently stops OLD sealed content opening
  membership:        K(LANE.SYSTEM, false, RETAIN.RECORD, true, { signs: [SIGNS.CIRCLE, SIGNS.ROOT], subject: [SUBJECT.PERSON, SUBJECT.DEVICE], accepts: ACCEPTS.MEMBERSHIP, syncPolicy: SYNC.CIRCLE }, true),   // the roster refolds from these — never drops on a clock; a `member-props` the fold calls dead leaves via dropEntries, L121
  grants:            K(LANE.SYSTEM, false, RETAIN.RECORD, true, { signs: [SIGNS.DEVICE, SIGNS.PERSON], subject: SUBJECT.NONE, accepts: ACCEPTS.DEVICE_SET, syncPolicy: SYNC.SIBLINGS }, true),   // the connection-grant set refolds from these — a revoke that compacts away silently re-admits a view

  // ── the agent trail (per-agent action log) ────────────────────────────────
  'agent-action':    K(LANE.SYSTEM, false, RETAIN.AUDIT, true, LOCAL_BINDING, true),
  'settings-change': K(LANE.SYSTEM, false, RETAIN.AUDIT, true, LOCAL_BINDING, true),
  // The OWNER's own acts (the agent trail above skips them on purpose: an agent's card must not show its owner). Written
  // at the waist, one per act; never carried to another device or a circle (local), mirrored to the person's own storage.
  'own-action':      K(LANE.SYSTEM, false, RETAIN.OWN, false, LOCAL_BINDING, true),
  // a call to a toolbox's tool, on the box that made it (L1035): who, which toolbox, which tool, how it ended; never the
  // words. Kept like the own record; the box's alone (a Telegram person has no record of their own: the box's is theirs)
  'tool-call':       K(LANE.SYSTEM, false, RETAIN.OWN, false, LOCAL_BINDING, false),
  // What the person's "+" last told them it can reach (the circles), one entry per self, the newest carrying the whole
  // set: kept while the self exists (record: past a window everything would be "new" again), never fans, not mirrored.
  'plus-told':       K(LANE.SYSTEM, false, RETAIN.RECORD, false, LOCAL_BINDING, false),
  // A proposal's close this device folded while its author was an admin (apps/basis/src/v2/keptCloses.js): from then on
  // it counts here whatever the roster says. Written by this device about itself: never carried, never fans, not
  // mirrored, and a record (never drops: a close that stopped counting would open its proposal again).
  'governance-close-kept': K(LANE.SYSTEM, false, RETAIN.RECORD, false, LOCAL_BINDING, false),

  // ── compaction output ─────────────────────────────────────────────────────
  // What old audit entries FOLD into instead of being dropped (retention step D): `{from, to, counts,
  // actors, foldedCount}` — the shape of what happened survives, and says how much it folded. Auditable
  // itself so an external append cannot rewrite it (the log's own compactor merges internally, not via
  // append); never pruned — a summary that expires would be the silent forgetting it exists to prevent.
  'audit-summary':   K(LANE.SYSTEM, false, RETAIN.AUDIT, true, LOCAL_BINDING, true),

  // ── the Nearby room, kept on this device (nearbyKept.js) ──────────────────
  // A line of a room conversation (the other side named by THEIR room key) and the link a shared card makes from that
  // room key to the person's address. Written by this device about itself: never carried, never accepted from a peer,
  // never a wake, never painted as a conversation line (the contact thread projects them as one 'earlier' block).
  'nearby-line':     K(LANE.SYSTEM, false, RETAIN.ROOM, false, LOCAL_BINDING, false),
  'nearby-card':     K(LANE.SYSTEM, false, RETAIN.ROOM, false, LOCAL_BINDING, false),
});

/**
 * System-lane kinds a CONVERSATION still renders when an entry concerns the viewer — silent on the wire
 * (`wakes: false` stands), shown to the one person it is about. "Silent" had been read as "invisible",
 * and so a removed member was told nothing while every device held the signed statement that said so
 * (2026-08-29). The conversation projection derives the line from the entry; nothing is appended.
 */
export const VIEWER_FACING_SYSTEM_KINDS = Object.freeze(['membership', 'governance']);

/** The conservative default for an unregistered kind — never wakes, never reads as conversation. */
// unregistered: plumbing by the table's own default, so not the record either (a privacy filter must not fail open)
export const UNKNOWN_KIND = K(LANE.SYSTEM, false, RETAIN.SHORT, false, LOCAL_BINDING, false);   // accepts: none — refused from a peer by construction

/**
 * The binding columns of a kind, with the two that may name several levels normalised to arrays: a
 * membership statement is signed per circle, except a revocation, which the root signs in a ceremony.
 * @returns {{ signs: string[], subject: string[], accepts: string, syncPolicy: string }}
 */
export function bindingOf(kind) {
  const d = entryKind(kind);
  const arr = (v) => (Array.isArray(v) ? v : [v]);
  return { signs: arr(d.signs), subject: arr(d.subject), accepts: d.accepts, syncPolicy: d.syncPolicy };
}

/** Look a kind up. Always returns a descriptor. */
export function entryKind(kind) {
  return (typeof kind === 'string' && ENTRY_KINDS[kind]) || UNKNOWN_KIND;
}

/** Is this kind system plumbing rather than conversation? */
export function isSystemKind(kind) { return entryKind(kind).lane === LANE.SYSTEM; }

/** Kinds a conversation surface shows. Derived, so adding a human kind cannot forget the chat surface. */
export function conversationKinds() {
  return Object.keys(ENTRY_KINDS).filter((k) => ENTRY_KINDS[k].lane === LANE.HUMAN);
}

/** Is this kind auditable — immutable once written (invariant 4b)? */
export function isAuditKind(kind) { return entryKind(kind).audit === true; }

/** Retention class for a kind. */
export function retentionOf(kind) { return entryKind(kind).retain; }

/**
 * Statement kinds kept as RECORD inside a lane whose entries are otherwise audit-class: the lane's own row says how its
 * entries age, and this table names the statements in it that never drop. A circle's settings changes
 * (`policy-update`) are the settings HISTORY: a content statement is judged by the settings in force when it was made
 * (the content line), so a change that compacted away would leave "which settings applied" unknowable. They are rare and
 * small (settings, version, author, proposal id, the content lanes' tips; no content). Rules changes and votes keep
 * compacting.
 */
export const RECORD_STATEMENTS = Object.freeze({ governance: Object.freeze(['policy-update']) });

/**
 * THE DECISIONS A KEPT SETTINGS CHANGE NAMES are kept with it: a settings change names the proposal that decided it
 * (`payload.proposalId`), and every device that receives the change tallies that proposal itself, from its propose,
 * votes and closing (never from a recorded outcome alone). Compacted, those leave a joiner after the audit window with
 * a change it must refuse. Statements on the same lane whose subject is a named proposal id, in the same circle.
 */
export const RECORD_DECISION_KINDS = Object.freeze({ governance: Object.freeze(['propose', 'vote', 'resolve']) });

/**
 * The kept statements that NAME a decision (`payload.proposalId`), by lane: a settings change (a record inside the
 * governance lane), and a removal or role change (the membership lane, record-class as a whole), which the roster fold
 * re-tallies from the proposal it names (`membershipGateFor`). Compacted, that proposal leaves a joiner after the
 * window refusing a voted removal: the removed member stands on its roster.
 */
export const DECISION_NAMING_STATEMENTS = Object.freeze({
  governance: RECORD_STATEMENTS.governance,
  membership: Object.freeze(['evict', 'role']),
});

/** `${circleId}|${proposalId}` for every proposal a kept statement in `entries` names (the prune's lookup). */
export function keptDecisionKeys(entries = []) {
  const out = new Set();
  for (const e of Array.isArray(entries) ? entries : []) {
    const body = e?.payload?.body;
    if (!DECISION_NAMING_STATEMENTS[e?.type]?.includes(body?.kind)) continue;
    const id = body?.payload?.proposalId;
    const circleId = e?.circleId ?? body?.circleId ?? null;
    if (typeof id === 'string' && id && circleId) out.add(`${circleId}|${id}`);
  }
  return out;
}

/** Is this entry part of a decision a kept settings change names (`keptDecisionKeys`)? */
export function isKeptDecision(entry, keys) {
  const body = entry?.payload?.body;
  if (!RECORD_DECISION_KINDS[entry?.type]?.includes(body?.kind)) return false;
  const circleId = entry?.circleId ?? body?.circleId ?? null;
  return !!(keys && circleId && typeof body?.subject === 'string' && keys.has(`${circleId}|${body.subject}`));
}

/** Retention class for one log ENTRY: its kind's row, unless the statement it carries is named in `RECORD_STATEMENTS`. */
export function retentionOfEntry(entry) {
  const kept = RECORD_STATEMENTS[entry?.type];
  if (kept && kept.includes(entry?.payload?.body?.kind)) return RETAIN.RECORD;
  return retentionOf(entry?.type);
}

/**
 * The retention window PER class, as a DURATION in ms — the ONE table both audit records read: `sa.audit`
 * (the signed security log, in secure-agent) and the agent trail (in basis's `eventLog`). It lives HERE, in
 * the substrate, precisely so both can import it — secure-agent cannot import the basis app, so a copy in
 * `eventLog.js` (where it used to live) could never be the shared source. Durations are a per-user setting;
 * these are the shared DEFAULTS. Past its window an AUDIT entry COMPACTS into an `audit-summary` (never
 * drops); short/chat past theirs are dropped. The audit-retention agreement guard holds both records to reading THIS table.
 */
// Declared through the parameter register (the conventions' rule for tunable constants — these were bare
// literals before, itself a quiet violation). `record` has NO window on purpose: it is not a duration, it
// is the absence of one.
export const RETENTION_DEFAULTS = Object.freeze({
  [RETAIN.SHORT]: param({ key: 'retention.short', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 7 * 24 * 60 * 60 * 1000 }),    // pure plumbing — roster pings, delivery state
  [RETAIN.CHAT]:  param({ key: 'retention.chat',  scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 14 * 24 * 60 * 60 * 1000 }),   // content whose durable head lives elsewhere
  [RETAIN.AUDIT]: param({ key: 'retention.audit', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 14 * 24 * 60 * 60 * 1000 }),   // governance, reports, the agent trail — DETAIL window (key events moved to RECORD — the chain never drops)
  [RETAIN.ROOM]: param({ key: 'retention.room', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 7 * 24 * 60 * 60 * 1000 }),   // a kept Nearby room conversation; the person's `nearby.keepDays` sets the live window
  [RETAIN.OWN]: param({ key: 'retention.own', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 13 * 7 * 24 * 60 * 60 * 1000 }),   // the person's own acts; their `ownActions.keepWeeks` sets the live window
  [RETAIN.KEEP_ASIDE]: param({ key: 'retention.keepAside', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30 * 24 * 60 * 60 * 1000 }),   // a removed list or an entry in the trash, restorable, then dropped by the lists' sweep
});

/** The retention window (ms) for a RETAIN class (falls back to CHAT for an unknown class).
 *  `record` deliberately has no entry here — callers must branch on the class BEFORE asking for a window. */
export function retentionWindowFor(retainClass) {
  return RETENTION_DEFAULTS[retainClass] ?? RETENTION_DEFAULTS[RETAIN.CHAT];
}

/**
 * May an entry of this kind wake an offline device?
 *
 * `payload` is consulted ONLY for kinds whose table entry is not the whole story — today just `governance`,
 * where a decision opening wakes and the votes that follow do not. Keeping that exception here, next to the
 * table, is what lets pinboard and basis stop each deriving it.
 *
 * @param {string} kind
 * @param {object} [payload]  the entry's payload, when the kind needs it
 * @returns {boolean}
 */
export function kindWakes(kind, payload = null) {
  if (kind === 'governance') return governanceWakes(payload);
  return entryKind(kind).wakes === true;
}

/**
 * The governance exception: only a decision OPENING (`propose`) may wake. An individual vote or resolve is
 * routine, and a circle that buzzes on every vote gets muted — after which the decision that mattered is
 * missed anyway.
 */
export function governanceWakes(event) {
  return !!event && event.event === 'propose';
}

/** Does the person's own history mirror (and its export) keep this kind? (`mirrored` on the kind; an unknown kind: yes.) */
export function isMirroredKind(kind) { return entryKind(kind).mirrored !== false; }
