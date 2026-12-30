/**
 * The canonical type set that ships with `@onderling/item-types`.
 *
 * Apps that want to add bespoke types call `registerType(...)`
 * on the same registry (or a fresh one via `createRegistry()`).
 */

import { NAMESPACE }                from './baseSchema.js';
import { TASK_SCHEMA, TASK_FIELD_CLOCKS } from './types/task.js';
import { NOTE_SCHEMA }              from './types/note.js';
import { CHAT_MESSAGE_SCHEMA }      from './types/chat-message.js';
import { CHAT_THREAD_SCHEMA }       from './types/chat-thread.js';
import { OFFER_SCHEMA }             from './types/offer.js';
import { REQUEST_SCHEMA }           from './types/request.js';
import { CLAIM_SCHEMA }             from './types/claim.js';
import { CONTACT_SCHEMA, CONTACT_FIELD_CLOCKS } from './types/contact.js';
import { CALENDAR_EVENT_SCHEMA }    from './types/calendar-event.js';
import { ANNOUNCEMENT_SCHEMA }      from './types/announcement.js';
import { REVEAL_REQUEST_SCHEMA }    from './types/reveal-request.js';
import { NEIGHBOURHOOD_JOB_SCHEMA } from './types/neighbourhood-job.js';
import { VIEW_SCHEMA }              from './types/view.js';
import { CIRCLE_SCHEMA }            from './types/circle.js';
import { SHARED_REF_SCHEMA }        from './types/shared-ref.js';
import { REMOVED_LIST_SCHEMA }      from './types/removed-list.js';
import { REMOVED_ENTRY_SCHEMA }     from './types/removed-entry.js';
import { MEDIA_SCHEMA }             from './types/media.js';
import { INBOX_ITEM_SCHEMA }        from './types/inbox-item.js';
import { INTENTION_SCHEMA }         from './types/intention.js';
import { DEVICE_LINK_SCHEMA }       from './types/deviceLink.js';
import { MEMBERSHIP_CODE_SCHEMA }   from './types/membershipCode.js';
import { POST_ANSWERS_SCHEMA }      from './types/postAnswers.js';
import { READ_MARKS_SCHEMA, READ_MARKS_SET_UNION } from './types/readMarks.js';
import { RSVP_SCHEMA }              from './types/rsvp.js';
import { MEMBERSHIP_REDEMPTION_SCHEMA } from './types/membershipRedemption.js';
import { GROUP_RULES_SCHEMA }       from './types/groupRules.js';
import { MESSAGE_REQUEST_SCHEMA, MESSAGE_REQUEST_SET_UNION } from './types/messageRequest.js';
import { SHARED_CARD_SCHEMA }       from './types/sharedCard.js';
import { OFFERING_ASK_SCHEMA }      from './types/offeringAsk.js';

/**
 * Map of canonical name → schema. Useful for `Object.entries(...)`
 * iteration when building a fresh registry.
 *
 * Vocabulary refresh 2026-05-12: `offer` + `request` + `claim`
 * replace the legacy `supply-offer` / `demand-offer` / `lend-request`
 * trio. Old names persist as **aliases** (see `LEGACY_ALIASES` below)
 * so already-written data + apps in transition keep validating.
 */
/* ── The composable containers (2026-09-01, lifted from `kring-host/circleLists.js`) ─────────────── */
/** A list: a named container of entries. */
const LIST_SCHEMA = Object.freeze({
  iri: `${NAMESPACE}List`,
  type: 'object',
  properties: {
    type: { const: 'list' }, text: { type: 'string', minLength: 1 },
    // What a bare add to THIS list makes (one of the kinds a list accepts): a chores list's is `task`.
    defaultChild: { type: 'string', minLength: 1 },
  },
  required: ['type', 'text'],
});
/** An entry in a container — and itself a container, which is what makes the nesting composable. */
const LIST_ITEM_SCHEMA = Object.freeze({
  iri: `${NAMESPACE}ListItem`,
  type: 'object',
  properties: { type: { const: 'list-item' }, text: { type: 'string', minLength: 1 }, completedAt: { type: ['number', 'null'] }, quantity: { type: 'integer', minimum: 1 } },
  required: ['type', 'text'],
});
/** A board: a HETEROGENEOUS container with NO default child type, so "+ add" is a genuine choice. */
const BOARD_SCHEMA = Object.freeze({
  iri: `${NAMESPACE}Board`,
  type: 'object', properties: { type: { const: 'board' }, text: { type: 'string', minLength: 1 } }, required: ['type', 'text'],
});

/** The canonical item types every store knows, by name → JSON schema. */
export const CANONICAL_TYPES = Object.freeze({
  'task':               TASK_SCHEMA,
  'note':               NOTE_SCHEMA,
  'chat-message':       CHAT_MESSAGE_SCHEMA,
  // #81 (2026-07-05): canonical companion to chat-message — the
  // conversation container basis's shell declares alongside it.
  'chat-thread':        CHAT_THREAD_SCHEMA,
  'offer':              OFFER_SCHEMA,
  'request':            REQUEST_SCHEMA,
  'claim':              CLAIM_SCHEMA,
  'contact':            CONTACT_SCHEMA,
  'calendar-event':     CALENDAR_EVENT_SCHEMA,
  'announcement':       ANNOUNCEMENT_SCHEMA,
  'reveal-request':     REVEAL_REQUEST_SCHEMA,
  'neighbourhood-job':  NEIGHBOURHOOD_JOB_SCHEMA,
  // V0 additions (2026-05-20):
  'view':               VIEW_SCHEMA,
  'circle':             CIRCLE_SCHEMA,
  // cross-circle per-item share reference.
  'shared-ref':         SHARED_REF_SCHEMA,
  'removed-list':       REMOVED_LIST_SCHEMA,
  'removed-entry':      REMOVED_ENTRY_SCHEMA,
  // Media Phase 1 (2026-07-09): canonical media noun — points at a
  // blob-gateway manifest line (or any embeds-shaped ref); no bytes.
  'media':              MEDIA_SCHEMA,
  // The subtask negotiation's noun. Its two kinds were being written as bare TYPES
  // (`subtask-request` / `subtask-proposal`), which no registry knew, so every "ask for a change
  // instead of approving" failed at the store — while the manifest had been declaring
  // `{type: 'inbox-item', kind: …}` for them all along. This is that declaration, made real.
  'inbox-item':         INBOX_ITEM_SCHEMA,
  // Pending work (2026-10-07): a waist call to run as a person when a trigger fires — its own type, sharing the
  // task lifecycle's verbs, so no chore list ever shows a machine row.
  'intention':          INTENTION_SCHEMA,
  'device-link':        DEVICE_LINK_SCHEMA,
  'membership-code':    MEMBERSHIP_CODE_SCHEMA,
  'post-answers':       POST_ANSWERS_SCHEMA,
  'read-marks':         READ_MARKS_SCHEMA,
  // A first message from someone the person did not choose, held until they accept, ignore or block it. Own-devices
  // only, beside the book and never in it (2026-11-12).
  'message-request':    MESSAGE_REQUEST_SCHEMA,
  // A contact link the person handed out, let on for its first opener only (2026-11-12). Own-devices only.
  'shared-card':        SHARED_CARD_SCHEMA,
  'offering-ask':       OFFERING_ASK_SCHEMA,
  // One person's answer to one appointment (2026-10-20): its own item, so no whole-item write of the appointment can
  // carry or drop it; the appointment's `rsvp` is a read projection over these.
  'rsvp':               RSVP_SCHEMA,
  // A row of a circle's roster trail (2026-10-25): in the circle's own store, carried by the membership lane's
  // statements and the announces — never by the generic store door (the items lane refuses it).
  'membership-redemption': MEMBERSHIP_REDEMPTION_SCHEMA,
  // A circle's rules head (2026-10-25): written by the creation, the join and the rules lane's apply — never by the
  // generic store door (the items lane refuses it).
  'group-rules':        GROUP_RULES_SCHEMA,
  // The composable CONTAINERS (2026-09-01). They were registered privately by `circleLists.js` on a
  // registry of its own, which is what put lists in a SECOND store per circle — and the architecture is
  // explicit that "two stores for one circle is a defect, not a design", and that a type reaching a peer
  // some other way is a second implementation of sync. A type the shared store must hold is a canonical
  // noun; declaring them here is what lets a list item ride the one fan-out path every other item takes.
  //
  // `list` — a container of entries. `list-item` — an entry, itself a container (the nesting is real, and
  // what a container ACCEPTS is the `accepts` policy's business, not the schema's). `board` — a container
  // with no default child type, so "+ add" is a genuine choice.
  'list':               LIST_SCHEMA,
  'list-item':          LIST_ITEM_SCHEMA,
  'board':              BOARD_SCHEMA,
});

/**
 * Legacy-name → canonical-name aliases for the 2026-05-12 vocabulary
 * refresh. The registry resolves these transparently — `validate({type:
 * 'supply-offer'})` routes to the `offer` schema. Adopters can drop
 * the legacy names on their own schedule.
 */
/**
 * The types that live ONLY in a person's own-devices scope: written by that person's devices, carried between them,
 * never into a circle. A rule that trusts its writers to be one person (a writer-stamped clock) may hold only for
 * these; `@onderling/item-store`'s resolution registry reads this list to refuse it elsewhere.
 */
export const OWN_SCOPE_TYPES = Object.freeze(['contact', 'message-request', 'shared-card', 'offering-ask', 'device-link', 'membership-code', 'post-answers', 'read-marks']);

/**
 * The canonical types that declare field-sets merging by their own clock (`field-clock`), by type name. The item
 * store's default resolution registry reads this; a type with per-field rules declares them here and writes no merge
 * code of its own.
 */
export const CANONICAL_FIELD_CLOCKS = Object.freeze({
  contact: CONTACT_FIELD_CLOCKS,
  task:    TASK_FIELD_CLOCKS,
});

/**
 * The canonical types that declare a grow-only set merging as a UNION (`set-union`), by type name: the set, each
 * member's key and time, and the floor that prunes it the same way on every device. Read by the item store's default
 * resolution registry, like the field-clock sets above.
 */
export const CANONICAL_SET_UNIONS = Object.freeze({
  'read-marks': [READ_MARKS_SET_UNION],
  'message-request': [MESSAGE_REQUEST_SET_UNION],
});

/**
 * The canonical types beside `task` whose claim cluster resolves FIRST-WINS (the item store's `claim` channel), by
 * type name. Read by the item store's default resolution registry. The claim fold speaks the task claim vocabulary
 * (`assignee`, `claimedAt`, …), so such a type writes its claim in those fields.
 */
export const CANONICAL_CLAIMS = Object.freeze(['shared-card']);

export const LEGACY_ALIASES = Object.freeze({
  'offer':    ['supply-offer'],
  'request':  ['demand-offer'],
  'claim':    ['lend-request'],
});

/**
 * Register every canonical type on the supplied registry, including
 * the legacy-name aliases.
 *
 * @param {ReturnType<typeof import('./registry.js').createRegistry>} registry
 */
/**
 * The composable lists' nouns, named once.
 *
 * They live in the circle's one store like everything else — a list entry and a task are siblings there,
 * and that is the point of one store. What they are NOT is tasks: a listing that computes task status
 * over "everything in the store" must skip them, or a shopping list and its entries show up among the
 * chores. That is what happened the day lists moved onto the circle's own store, and it is a PROJECTION
 * question, not a storage one — which types a given surface shows is that surface's decision, and this
 * names the set so each surface can decide it out loud instead of guessing per type.
 */
export const LISTS_TYPES = Object.freeze(['list', 'list-item', 'board']);

/**
 * WHO MAY CHANGE AND REMOVE A ROW, per type (`changedBy`), judged by every receiving device (the items lane):
 *   • 'author': the member who added the row, and any admin (a person's own words, asks, answers);
 *   • 'circle': any member of the circle (a shared list and its entries, a task, an appointment).
 * A type with no value counts as 'author'; the guard test (`changedBy.test.js`) is red for a registered type that has
 * none, so every type is decided on purpose. Types that never ride a circle's items lane (the own scope, membership,
 * governance) are 'author' for completeness. A type may add a finer rule on top (the tasks role rule).
 */
export const CHANGED_BY = Object.freeze({
  task: 'circle', 'inbox-item': 'circle', 'calendar-event': 'circle',
  list: 'circle', 'list-item': 'circle', board: 'circle', 'removed-list': 'circle', 'removed-entry': 'circle',
  claim: 'circle',
  note: 'author', 'chat-message': 'author', 'chat-thread': 'author', offer: 'author', request: 'author',
  contact: 'author', announcement: 'author', 'reveal-request': 'author', 'neighbourhood-job': 'author', view: 'author',
  'shared-ref': 'author', media: 'author', intention: 'author', rsvp: 'author',
  circle: 'author', 'device-link': 'author', 'membership-code': 'author', 'post-answers': 'author', 'read-marks': 'author',
  'message-request': 'author', 'shared-card': 'author', 'offering-ask': 'author', 'membership-redemption': 'author', 'group-rules': 'author',
});

/** A schema with its type's `changedBy` on it (unchanged when the type has none). */
export const withChangedBy = (name, schema, value = CHANGED_BY[name]) => (value ? { ...schema, changedBy: value } : schema);

/** Register every canonical type (with its legacy aliases) on a type registry. */
export function registerCanonicalTypes(registry) {
  for (const [name, schema] of Object.entries(CANONICAL_TYPES)) {
    const aliases = LEGACY_ALIASES[name];
    registry.registerType(name, withChangedBy(name, schema), aliases ? { aliases } : undefined);
  }
}
