/**
 * `task` type — a shared circle task with optional dependencies +
 * DoD lifecycle. Owned by the Tasks app but expressed in
 * substrate-shared terms.
 */

import { BASE_PROPERTIES, BASE_REQUIRED, NAMESPACE } from '../baseSchema.js';
import { ITEM_REMINDERS_SCHEMA } from '../reminderRules.js';

/**
 * The task's FIELD-SETS that merge by their own clock (the `field-clock` resolution policy, read by the item store's
 * resolution registry). Two people change different parts of one task at the same moment: a new title on one device, a
 * new due date on another, a completion and an earlier reassignment. Merged as a whole row, the newer row carries the
 * other part's old value; merged per set, each part keeps its own newest change. STAMPED: the clock is the store's own
 * counter, stamped by the store when a local write changes the set, never by a verb (safe in a circle: a set never
 * counts as newer than its row). Who holds the task merges by the claim rule, not here. A change to the SAME set by two
 * people still has one winner.
 */
export const TASK_FIELD_CLOCKS = Object.freeze([
  Object.freeze({ clock: 'textAt',  fields: Object.freeze(['text']), stamped: true }),
  Object.freeze({ clock: 'dueSetAt', fields: Object.freeze(['dueAt']), stamped: true }),
  Object.freeze({ clock: 'notesAt', fields: Object.freeze(['notes']), stamped: true }),
  Object.freeze({ clock: 'doneAt',  fields: Object.freeze(['completedAt', 'completedBy', 'completedByDisplayName']), stamped: true }),
]);

export const TASK_SCHEMA = {
  iri:         `${NAMESPACE}Task`,
  description: 'A shared circle task. May reference other items via embeds + dependencies.',
  type:        'object',
  required:    [...BASE_REQUIRED, 'text'],
  properties: {
    ...BASE_PROPERTIES,
    type:         { const: 'task' },
    text:         { type: 'string', minLength: 1 },
    status:       {
      type: 'string',
      enum: [
        'ready', 'waiting', 'blocked', 'claimed',
        'submitted', 'approved', 'rejected', 'revoked',
        'completed',
      ],
    },
    // Assignment. `assignee` (singular) is the MIRROR of `assignees[0]` kept for
    // backward-compatible reads; `assignees[]` is the authoritative co-owner set
    // and `maxAssignees` (default 1 ⇒ exclusive; >1 or null ⇒ co-ownable) caps it.
    assignee:     { type: 'string' },
    assignees:    { type: 'array', items: { type: 'string' } },
    maxAssignees: { type: ['integer', 'null'], minimum: 1 },
    dependencies: { type: 'array', items: { type: 'string' } },
    circleId:       { type: 'string' },
    dod:          { type: 'string' },
    approver:     { type: 'string' },
    // ── G-DICT catch-up: fields the lifecycle verbs read/write that the canonical schema had drifted BEHIND
    // (the homes plan Part III dictionary catch-up). Left UNCONSTRAINED (accept any) on purpose: the schema's
    // job here is to DECLARE these fields exist (so a schema-validating consumer no longer rejects a real item
    // that carries them, and "declare a noun → get CRUD" is complete), NOT to police their shape. The runtime
    // writes several of them inconsistently across call sites — timestamps as epoch numbers OR ISO strings OR
    // null, `requiredSkills` as an array OR a comma-string — so a strict type would either re-introduce the
    // rejection bug or hit Ajv strict-mode's no-multi-data-type-union rule. `requiredSkills` is the field the
    // hybrid-dispatch product idea depends on; `deliverable` is the Definition-of-Done artefact. Tighten a
    // field to a single canonical type once the runtime normalises to one (a separate normalisation debt).
    requiredSkills: {}, deliverable: {},
    claimedAt: {}, completedAt: {}, submittedAt: {}, dueAt: {}, addedAt: {},
    // the field-sets' own clocks (TASK_FIELD_CLOCKS), stamped by the store
    textAt: {}, dueSetAt: {}, notesAt: {}, doneAt: {}, completedBy: {}, completedByDisplayName: {},
    addedBy: {}, addedByDisplayName: {}, parentTaskId: {}, note: {}, notes: {}, reviewLog: {},
    // The claim-confirmation lifecycle fields (the decentralized-subtree fix): a claim's confirmation
    // state + lease/expiry, its monotonic per-author sequence, the CONFIRMED assignee + time, and the
    // master (root of the tree) / provisional (unconfirmed claim) markers. Same declare-don't-police
    // rationale as the block above — the merge writes several of these as number-OR-null across call sites.
    claimConfirmation: {}, claimLease: {}, claimSeq: {}, confirmedAssignee: {}, confirmedAt: {},
    master: {}, provisional: {},
    // The person the task was added FOR when the key with authority (`addedBy`) acts on someone's behalf —
    // a contact id such as `telegram:123`. Attribution only; every authority gate keeps reading `addedBy`.
    actor: { type: 'string' },
    // the household's reminders for this item (`morning` · `evening-before` · `before:<min>` · `at:<HH:MM>`)
    reminders: ITEM_REMINDERS_SCHEMA,
  },
};
