/**
 * tasks-v0 — app manifest (V0, locked 2026-05-20).
 *
 * Declarative source for the core task-lifecycle ops mined from
 * `src/skills/index.js`'s `defineSkill` calls.  V0 scope is
 * deliberately small: only the chat-callable surface.  The web UI
 * stays 100% hand-built — it is rich + well-tested (14 HTML pages
 * with shared UI-helpers consumed by the mobile shell too), and
 * replacement requires careful page-by-page characterization (,
 * deferred).
 *
 * itemTypes = ['task'] (canonical in @onderling/item-types; F-SP1-a not
 * needed here — all types are canonical).
 *
 * F-SP3-a (locked 2026-05-20, in code): `appliesTo.state` accepts a
 * string OR an array of strings, so DoD-lifecycle ops can declare
 * multi-state gates (`['claimed','submitted','rejected']` for revoke,
 * etc.).  Tiny additive extension of `renderChat.matchesAppliesTo`.
 *
 * **Part G dissolve (2026-06-17):** this is now the ONE tasks manifest.
 * basis's former `mockTasksManifest` (the chat-shell slash/gate
 * surface for the REAL tasks-v0 skills) was folded in here and re-
 * exported as `mockTasksManifest` (Option 2 — clean, no back-compat
 * vocab bridges).  So the app's web/mobile screens AND the chat shell
 * (circle LLM + deterministic gate) now read a single source of truth.
 * `surfaces.slash` (with the device-verified Part-C gate `match`
 * objects), id-param `pickerSource`, and `ui` buttons live below; the
 * circle bot's deterministic gate (`renderGate`) reads them straight
 * from here.
 *
 * Param vocabulary speaks the REAL skill's names (no shell-side rewrite):
 * `rejectTask` declares `note` (not the mock's `reason`); `submitTask`
 * keeps the real optional `note`.  Semantic op-aliases that ARE product
 * decisions (getMyTasks→listOpen, myInbox→listMyInbox; listMine is NOT aliased: it is the person's own)
 * stay in `realAgent.js`'s `TASKS_OP_ALIAS` — they are NOT drift.
 *
 * Hints come from the existing `defineSkill({description})` strings
 * (one source — no fresh prose).
 *
 * Complex array/object params (`dependencies`, `embeds`,
 * `requiredSkills`, `deliverable`, `approval` mode) are intentionally
 * NOT modelled in the LLM surface — those live in the web form and
 * get re-modelled by 's renderWeb.
 */

// The words the deterministic gate starts an op with, per language (the manifest declares the match's shape; the
// words are data beside it — see `gateVerbsOf` in @onderling/app-manifest).
import gateEn from './gate.en.json' with { type: 'json' };
import gateNl from './gate.nl.json' with { type: 'json' };

const ID_NONEMPTY  = { schema: { minLength: 1 } };
const STR_NONEMPTY = { schema: { minLength: 1 } };

export const tasksManifest = {
  app:       'tasks',
  gateWords:  { en: gateEn, nl: gateNl },
  // The network hosts this app's code reaches: the Telegram bot bridge of the tasks server, and Expo's
  // push service when that server is started with push.
  hosts:     ['api.telegram.org', 'exp.host'],
  /*
   * .3 (2026-05-20) — `'inbox-item'` joins as an app-local
   * (non-canonical, F-SP1-a) item type so the `inbox` view can declare
   * `view.type: 'inbox-item'` (validateView pins `view.type` ∈
   * `manifest.itemTypes`).  Inbox notifications are NOT real ItemStore
   * items — they live at `mem://user/inbox/<id>.json` (cross-app,
   * per-user), written by `InAppInboxBridge` (Phase 6) and read by
   * `listMyInbox`.  The manifest uses `'inbox-item'` purely as a
   * NavModel category tag for routing the `inbox` view + the
   * `clearInboxItem` itemAction.
   */
  // Part G (2026-06-17) — 'schedule-slot' + 'member' folded in from the former
  // mockTasksManifest (the suggest/acceptSchedule + listCircleMembers ops gate on
  // them).  'subtask-request' / 'subtask-proposal' already model the inbox-kind
  // subtask ops via `appliesTo.kind` on 'inbox-item'; the mock's standalone
  // subtask ops (addSubtask / proposeSubtask) gate on 'task', so no new type is
  // needed for those.
  itemTypes: ['task', 'inbox-item', 'circle', 'schedule-slot', 'member'],

  // B · Layer 1 — domain (non-atom) verb: `tree` (DAG traversal of the task
  // graph — structural, not a plain `list`).  All other ops map to SDK atoms.
  domainVerbs: { tree: 'read' },

  // B · Layer 1 — DECLARED-AUTHORITATIVE (verb × noun) capability surface (docs/decisions.md 2026-07-02;
  // PLAN-capability-arc §1a). This declaration IS the member-facing capability set — a broad `appliesTo` can no
  // longer mint phantom capabilities. Equals the current derived set (inert), now explicit + owned here.
  // Keys ∈ itemTypes; atoms are CANONICAL SDK atoms.
  nouns: {
    // shown in a merged view: newest first; mine when I hold it
    task:            { atoms: ['add', 'list', 'update', 'remove', 'complete', 'claim', 'confirm', 'reassign', 'submit', 'approve', 'reject', 'revoke'],
      presents: { primary: 'complete', label: 'title', moment: 'addedAt', order: 'desc', mine: ['assignee', 'holders', 'assignees'],
        done: { field: 'state', values: ['done', 'approved', 'completed', 'cancelled', 'archived'] } },
      names: { nl: { one: 'taak', other: 'taken' }, en: { one: 'task', other: 'tasks' } } },
    'inbox-item':    { atoms: ['list', 'approve', 'reject', 'remove'], names: { nl: { one: 'melding in je inbox', other: 'meldingen in je inbox' }, en: { one: 'inbox notification', other: 'inbox notifications' } } },
    'schedule-slot': { atoms: ['add', 'list'], names: { nl: { one: 'tijdvak', other: 'tijdvakken' }, en: { one: 'time slot', other: 'time slots' } } },
    circle:            { atoms: ['list', 'archive', 'unarchive'], names: { nl: { one: 'kring', other: 'kringen' }, en: { one: 'circle', other: 'circles' } } },
    member:          { atoms: ['list'] },
  },

  operations: [
    {
      id:        'addTask', visibility: 'authenticated',
      verb:      'add',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task' },
      params: [
        { name: 'text',             kind: 'string', required: true, ...STR_NONEMPTY },
        { name: 'notes',            kind: 'string' },
        { name: 'dueAt',            kind: 'number' },
        { name: 'definitionOfDone', kind: 'string' },
        // Claim confirmation mode (the master's call at creation): 'explicit' holds a claim PENDING until the
        // master confirms it; 'auto' (default) confirms the first claim immediately. See the confirmClaim op.
        { name: 'claimConfirmation', kind: 'enum', of: ['auto', 'explicit'], required: false },
        // Claim lease (§2.8), ms — an unfinished claim auto-releases after claimedAt+claimLease. Absent ⇒ manual.
        { name: 'claimLease', kind: 'number', required: false },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash/gate folded in from the former mockTasksManifest.
        // '/task' too: the household's word for it, kept when household's own addTask went (one owner per op)
        slash: { command: '/addtask', aliases: ['/task'], body: 'flags',
          // F-SP2 (2026-06-11) — the deterministic NL gate (renderSlash/renderGate): "add X" routes
          // here without the LLM. `text-only` → the body is the task text; dropTrailing strips the
          // "… to/op the list" qualifier so "add milk to the list" → text "milk".
          match: {
            body:         'text-only',
            dropTrailing: true,
          } },
        chat: {
          reply: 'text', hint: 'Create a task (text); dueAt and claimLease are milliseconds. Rejects on dependency cycles; blocked when the circle is paused or archived (not on a household bot).',
          // The created task's own card — the snapshot a composer reads back so a task made from the
          // conversation APPEARS in the conversation, instead of only existing in the Tasks tab.
          embed: { cardSnapshotSkill: 'getTaskSnapshot' },
        },
        // A composer affordance: "+ → Task" makes one here, in the conversation people are having.
        // Declared, not coded — the menu is `renderAttachments` over whatever the circle composes.
        // the form it opens (the Tasks tab's add opens it too): what a person is asked, in their words
        attach: { label: 'circle.attach.task', group: 'create',
          fields: [
            { name: 'text', kind: 'text', labelKey: 'circle.attach.task_text' },
            { name: 'notes', kind: 'text', labelKey: 'circle.attach.task_notes' },
          ] },
      },
    },
    {
      id:        'claimTask', visibility: 'authenticated',
      verb:      'claim',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['open'] },                      // F-SP3-a
      // DECLARATION LAYER (#34) — this op writes the task's `assignee` under the CLAIM policy (first-wins /
      // immutable-once-set): concurrent claims resolve to the first grab, not the latest write. Declared per-op,
      // enforced by the receiver against (item-type,field) — a sender cannot downgrade it. Delivery follows the
      // policy (at-least-once). See @onderling/item-store `resolutionPolicy`.
      resolves: [{ field: 'assignee', policy: 'claim' }],
      params: [
        {
          name: 'id', kind: 'string', required: true, ...ID_NONEMPTY,
          // v0.7. — bare `/claim` → form shows clickable task list.
          // Resolve the label against OPEN tasks: claim applies to state:['open'], and listMine
          // excludes the unclaimed tasks you'd actually be claiming (device-verify 2026-06-11 — a
          // freshly-added task was never in listMine, so "claim X" never resolved → "couldn't find X").
          pickerSource: { listOp: 'listOpen' },
        },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash/gate + pickerSource folded in.
        slash: { command: '/claim',
          // NL gate — "claim X" / "I'll take X" / "ik pak X" → claimTask{id}. `arg:'id'` targets the
          // pickerSource param so the clarifying dispatch resolves the label → a real task id.
          match: {
            body:  'match',
            arg:   'id',
          } },
        chat: {
          hint:  'Take on a task (id) yourself; compare-and-swap, so two at once become a conflict.',
          // (basis v0.5, 2026-05-22) — declare a snapshot
          // factory so this op surfaces as embeddable in chat.  The
          // `getTaskSnapshot` skill below is the source.
          embed: { cardSnapshotSkill: 'getTaskSnapshot' },
        },
        ui: { control: 'button', labelKey: 'circle.button.tasks.claimTask', label: 'Claim' },
      },
    },
    {
      // Confirm a PENDING claim (explicit-confirm tasks) so the claimant may decompose — the master/admin's
      // ratification. Auto-confirm tasks never surface this (claimTask already confirms). Verb `confirm`
      // (lifecycle atom). appliesTo the `claimed` state (a claim exists); the gate + the "am I the master?"
      // visibility live in the rolePolicy the projector reads.
      id:        'confirmClaim', visibility: 'authenticated',
      verb:      'confirm',
      writes: { scope: 'circle', what: 'content' },
      // Shows on a PENDING claim (explicit-confirm, not yet ratified) — the state `effectiveStatus` reports
      // as `pending-confirmation`. An auto-confirmed / already-confirmed claim is `claimed` and needs no button.
      appliesTo: { type: 'task', state: ['pending-confirmation'] },
      params: [
        { name: 'id', kind: 'string', required: true, ...ID_NONEMPTY, pickerSource: { listOp: 'listOpen' } },
        { name: 'assignee', kind: 'string', required: false },   // which claim to confirm (defaults to the sole claimant)
      ],
      surfaces: {
        slash: { command: '/confirm',
          match: {
            body:  'match',
            arg:   'id',
          } },
        chat: { hint: 'Confirm a pending claim on a task (id) so the claimant may decompose it.' },
        ui: { control: 'button', labelKey: 'circle.button.tasks.confirmClaim', label: 'Confirm claim' },
      },
    },
    {
      id:        'completeTask', visibility: 'authenticated',
      verb:      'complete',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['claimed'] },                   // F-SP3-a
      params: [
        {
          name: 'id', kind: 'string', required: true, ...ID_NONEMPTY,
          // v0.7. — bare `/complete-task` → form picks from open tasks. completeTask is self-mark
          // mode (tasks-v0 `bot.markComplete` completes by label with NO prior claim), so resolve the
          // label against listOpen — listMine misses freshly-added unassigned tasks (device-verify
          // 2026-06-11 — "done socks" → listMine:[] → "couldn't find socks in this circle").
          pickerSource: { listOp: 'listOpen' },
        },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash/gate + pickerSource folded in.
        slash: { command: '/complete-task',
          // NL gate — "done X" / "klaar met X" → completeTask{id}. Multiword phrases first so
          // "klaar met afwas" beats the bare "klaar". `arg:'id'` for the pickerSource resolution.
          match: {
            body:  'match',
            arg:   'id',
            // Also match the verb TRAILING the object ("kaas done", "afwas klaar") — the per-locale
            // 'complete' verb list (circleGateLexicon) is tried after the leading verbs above fail.
            trailing: 'complete',
          } },
        chat: {
          hint: 'Mark a task (id) complete.',
          // same factory; lifecycle ops share the snapshot skill.
          embed: { cardSnapshotSkill: 'getTaskSnapshot' },
        },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.completeTask', label: 'Mark complete' },
      },
    },
    /**
     * `getTaskSnapshot(id)` → ItemSnapshot — factory (basis
     * v0.5).  Declaration-only in tasks-v0's manifest; the real skill
     * lives wherever tasks-v0's agent runs.  When basis
     * consumes tasks-v0's full manifest (currently it uses mocks),
     * /embed against tasks ops surfaces a real task-card.
     */
    {
      reads: { scope: 'circle' }, id:        'getTaskSnapshot', visibility: 'authenticated',
      verb:      'get',   // one task, by id — not a list (the list atom of a task is listOpen)
      appliesTo: { type: 'task' },
      params: [
        { name: 'id', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      // Substrate, not a door: the card machinery reads this back (`cardSnapshotSkill`) whenever a
      // composer embeds one — no person ever taps "snapshot". `internal` takes it out of coverage and
      // out of the Advanced drawer. Internal ≠ unused; it is called on every embed.
      surfaces: { internal: true },
    },
    {
      id:        'removeTask', visibility: 'authenticated', group: 'compose',
      verb:      'remove',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task' },
      params: [
        { name: 'id', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        chat: { hint: 'Remove a task (id) for good; admin only, by the item-store role policy.' },
        // No inline button by design: the per-state task keyboard is
        // deliberately minimal (open→claim, claimed→complete/submit,
        // submitted→approve/reject/revoke).  removeTask is a hard-delete
        // that fits no single lifecycle state and is admin/role-gated;
        // `test/sp3-manifest.test.js` pins the open-task keyboard to
        // exactly [claimTask], so adding an always-on Delete button would
        // (correctly) break that design contract.  Stays chat/role-driven.
      },
    },
    /*
     * "authority travels with the task" (journey J8).
     * Attach a task-scoped, attenuated capability grant to a task for a
     * member. Off by default (a task carries no authority unless attached);
     * creator/admin-gated in the skill; revoked when the task
     * completes/cancels. Verb rides the task `update` atom (it mutates the
     * task's grant set) — no new capability atom minted. Chat-only surface:
     * the rich "Toegang voor deze taak" composer picker is a later web step
     * (volley 6), so no `ui`/`slash` here. The `grant` object is a complex
     * param modelled only in the composer/skill (same policy as addTask's
     * embeds/dependencies), so the LLM surface declares just taskId + member.
     */
    {
      id:        'attachTaskGrant', visibility: 'authenticated',
      verb:      'update',
      writes: { scope: 'circle', what: 'control' },
      appliesTo: { type: 'task' },
      params: [
        { name: 'taskId', kind: 'string', required: true, ...ID_NONEMPTY  },
        { name: 'member', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        chat: { hint: 'Attach a task-scoped capability grant to a task (taskId) for a member key (member); refused without grant, which is not declared. Creator or admin only; ends when the task completes.' },
        // entrusting authority routes through the SAME
        // confirm waist every consequential op uses: declaring `ui.confirm`
        // makes resolveDispatch emit `needsConfirm`, so the shared runConfirmGate
        // shows a "weet je het zeker?" before ANY grant is issued — the entrust
        // picker no longer bypasses the gate with a direct callSkill. `confirm`
        // WITHOUT a `control` adds no inline button (computeEmbedButtons requires
        // control === 'button'), so the deliberately-minimal task keyboard is
        // untouched. No `message` here (invariant #8: the manifest message is raw,
        // not t()'d) → the gate falls back to the localised default prompt.
        ui: { confirm: { severity: 'warn' } },
      },
    },
    {
      id:        'reassignTask', visibility: 'authenticated', group: 'admin',
      verb:      'reassign',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task' },
      params: [
        { name: 'id',          kind: 'string', required: true, ...ID_NONEMPTY  },
        { name: 'newAssignee', kind: 'string', required: true, ...STR_NONEMPTY, pickerSource: { listOp: 'assistant-users', appOrigin: 'assistant' } },
      ],
      surfaces: {
        chat: { hint: 'Give a task (id) to someone else (newAssignee); admin or coordinator only, by the item-store role policy.' },
      },
    },
    {
      id:        'submitTask', visibility: 'authenticated',
      verb:      'submit',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['claimed', 'rejected'] },        // F-SP3-a
      params: [
        {
          name: 'id', kind: 'string', required: true, ...ID_NONEMPTY,
          pickerSource: { listOp: 'listMine' },          // Part C — label→id resolution for the gate
        },
        { name: 'note', kind: 'string' },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash/gate + pickerSource folded in.
        slash: { command: '/submit', body: 'flags',
          // Part C gate — "submit X" → submitTask{id}; id already has pickerSource:listMine.
          match: { body: 'match', arg: 'id' } },
        chat: { reply: 'text', hint: 'Hand in a task you took on (id) for approval.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.submitTask', label: 'Submit for review' },
      },
    },
    {
      id:        'approveTask', visibility: 'authenticated',
      verb:      'approve',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['submitted'] },                  // F-SP3-a
      params: [
        {
          name: 'id', kind: 'string', required: true, ...ID_NONEMPTY,
          pickerSource: { listOp: 'listMine' },          // Part C — label→id resolution for the gate
        },
        { name: 'note', kind: 'string' },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash/gate + pickerSource folded in.
        // Part C gate — bare 'accept' is calendar.rsvpAccept's (collision); approveTask keeps approve/goedkeuren/akkoord.
        slash: { command: '/approve',
          match: { body: 'match', arg: 'id' } },
        chat: { reply: 'text', hint: 'Approve a task (id) that was handed in.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.approveTask', label: 'Approve' },
      },
    },
    {
      id:        'rejectTask', visibility: 'authenticated',
      verb:      'reject',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['submitted'] },                  // F-SP3-a
      params: [
        {
          name: 'id', kind: 'string', required: true, ...ID_NONEMPTY,
          pickerSource: { listOp: 'listMine' },          // Part C — label→id resolution
        },
        // Part G reconciliation (2026-06-17): the mock used `reason`; the
        // REAL item-store skill wants `note` (audit-log convention) — REAL WINS.
        // The chat shell's former `reason→note` rewrite in realAgent.js is
        // therefore removed; the manifest declares the real name directly.
        { name: 'note', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash/gate + pickerSource folded in.
        // `body:'flags'` carries `--note=…`; Part C gate — rejectTask owns reject/afkeuren/afwijzen
        // (collision vs calendar.rsvpDecline, which keeps 'decline').
        slash: { command: '/reject', body: 'flags',
          match: { body: 'match', arg: 'id' } },
        chat: { reply: 'text', hint: 'Turn down a task (id) that was handed in, with a note saying why.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.rejectTask', label: 'Reject' },
      },
    },
    {
      id:        'revokeTask', visibility: 'authenticated',
      verb:      'revoke',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['claimed', 'submitted', 'rejected'] },  // F-SP3-a
      params: [
        { name: 'id',     kind: 'string', required: true, ...ID_NONEMPTY  },
        { name: 'reason', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        ui:   { control: 'button', labelKey: 'circle.button.tasks.revokeTask', label: 'Revoke' },
      },
    },
    {
      reads: { scope: 'circle' }, id:        'listOpen', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'task' },
      params: [
        { name: 'type',          kind: 'string' },
        { name: 'requiredSkill', kind: 'string' },
        { name: 'assignee',      kind: 'string' },
        { name: 'status',        kind: 'string' },
        // words of the task ("wie doet de lamp" → text: lamp): the open tasks whose words hold them
        { name: 'text',          kind: 'string' },
      ],
      surfaces: {
        // '/tasks': the circle's open chores (the household's word for it, kept when household's own list of tasks went)
        slash: { command: '/tasks', body: 'none' },
        chat: {
          hint: 'List open tasks with computed status; filters: requiredSkill, assignee (an id), status, text; type lists another kind of item of the circle instead (a household bot reads assignee and text only). Who does a task, and when: text = words of the task ("who does the lamp" → text: lamp).',
          // (DESIGN gap, closed 2026-05-27) — tasks-v0's slot in
          // the morning brief.  /brief fans across apps that declare
          // `surfaces.chat.brief`; the `tasks_briefSummary` skill
          // (defined in src/skills/briefSummary.js, registered via
          // wireSkills) returns a count of open tasks + the topmost
          // rows.  `order: 20` slots between household (10) + pinboard (30).
          brief: { summarySkill: 'tasks_briefSummary', order: 20, label: 'Tasks' },
        },
      },
    },
    {
      reads: { scope: 'circle' }, id:        'listMine', visibility: 'authenticated',
      verb:      'list',
      appliesTo: { type: 'task' },
      // `who`: someone else's open tasks, by the name the person uses for them (resolved through the people the
      // asker may name); absent → the caller's own
      params:    [{ name: 'who', kind: 'string' }],
      surfaces: {
        // Part G (2026-06-17) — slash/brief/search/screen folded in from the
        // former mockTasksManifest.  /mytasks is the caller's own open tasks (the ones
        // they hold); every open task in the circle is /tasks (listOpen).
        slash: { command: '/mytasks' },
        chat: {
          reply: 'list',
          hint:  'List the open tasks the caller holds (not every open task: that is listOpen); who = a person\'s name for theirs ("what does Bob have to do" → who: Bob).',
          // C4 (drift fix 2026-06-25): the canonical /brief decl lives on `listOpen`
          // (summarySkill 'tasks_briefSummary', order 20 — the registered skill). This op
          // carried a SECOND brief folded in from the old mock manifest ('briefSummary', not a
          // real tasks-v0 skill) → tasks double-counted in /brief AND called a missing skill.
          // Removed; the morning brief uses the open-tasks count (listOpen), not "my tasks".
          search: { searchSkill:  'searchTasks' },
        },
        // S6.B — this overview op can open a dedicated screen (the Screens
        // `tasks` block) instead of only listing inline. The host renders an
        // "Open …" affordance + a panel; the label is locale-resolved.
        ui: { screen: 'tasks' },
      },
    },
    {
      reads: { scope: 'circle' }, id:        'listClaimable', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'task' },
      params: [
        { name: 'skill', kind: 'string' },
      ],
      surfaces: {
        chat: { hint: 'List every open item without a holder in the circle store (not only tasks); optional `skill` filter.' },
      },
    },
    /*
     * task-claim-partition (2026-07-12) — double-claim conflict
     * surface. A partition→merge that double-claimed a task records a
     * claim-conflict on the substrate mirror instead of silently
     * last-writer-wins the assignee; these two ops read + resolve it.
     * Chat-only (no `ui` button — the open-task inline keyboard stays
     * exactly [claimTask], pinned by sp3-manifest.test.js). Verbs reuse
     * the already-declared task atoms (`list` / `reassign`).
     */
    {
      reads: { scope: 'circle' }, id:        'listClaimConflicts', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'task' },
      params:    [],
      surfaces: {
      },
    },
    {
      id:        'resolveClaim', visibility: 'authenticated', group: 'admin',
      verb:      'reassign',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task' },
      params: [
        { name: 'taskId',   kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'decision', kind: 'enum', of: ['yours', 'theirs', 'both'], required: true },
      ],
      surfaces: {
        chat: { hint: 'Resolve a double claim on a task (taskId): decision yours keeps the claimant this device had, theirs the other, both gives the other a copy. Admin or coordinator only.' },
      },
    },
    /*
     * .2 (2026-05-20) — surfaces the reviewer queue on
     * `apps/tasks-v0/web/review.html`.  Same pattern as
     * `listClaimable` / `listMyMasteredTasks`: read-only list op,
     * no `surfaces.ui` (list ops are an implicit data source per
     * renderWeb's rule b — not a button). Pre-B.2.2 review.html
     * called this skill directly (off-manifest); pulling it into
     * the manifest restores the invariant that every list
     * skill the web renders is declared here.  Skill lives in
     * `src/skills/workspace.js` (registered via buildWorkspaceSkills).
     */
    {
      reads: { scope: 'circle' }, id:        'listAwaitingApproval', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'task' },
      params:    [],
      surfaces: {
        chat: { hint: 'List items in the submitted state (awaiting approval).' },
      },
    },
    /*
     * .1 (2026-05-20) — added to surface the "I'm master of"
     * data source on the `mastered` view (mine.html's middle section).
     * Pre-B.2.1 mine.html called this skill directly (off-manifest);
     * pulling it into the manifest restores the invariant that
     * every list-skill the web/mobile renders is declared here.
     *
     * No `surfaces.ui` (list ops don't surface as buttons — they are
     * the implicit data source per renderWeb's rule b). The chat
     * hint mirrors the JSDoc on workspace.js's defineSkill body.
     */
    {
      reads: { scope: 'circle' }, id:        'listMyMasteredTasks', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'task' },
      params:    [],
      surfaces: {
      },
    },
    {
      // The pending-claims approvals list — data source for the `pending-claims` view. Rows carry
      // `status:'pending-confirmation'`, so the confirmClaim button surfaces on each (its appliesTo).
      reads: { scope: 'circle' }, id:        'listMyPendingClaims', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'task' },
      params:    [],
      surfaces: {
        chat: { hint: 'List tasks I master whose claim is awaiting my confirmation.' },
      },
    },
    /*
     * .3 (2026-05-20) — inbox notifications surfaced on
     * `apps/tasks-v0/web/inbox.html`.  Per-user feed of cross-app
     * notifications stored at `mem://user/inbox/<id>.json` (Phase 6
     * `InAppInboxBridge`); skill lives in `src/skills/inbox.js`.
     *
     * Phase-1 scope (this slice): the three ops needed to render +
     * dismiss notifications.  Deferred to B.2.3b (per-event-kind
     * dispatch + global "clear all" CTA):
     *
     *   - `approveSubtaskRequest`   — admin/coordinator approve a
     *                                 sub-task-request notification.
     *   - `declineSubtaskRequest`   — admin/coordinator decline (with
     *                                 optional note).
     *   - `approveSubtaskProposal`  — parent assignee approve a
     *                                 sub-task-proposal notification.
     *   - `declineSubtaskProposal`  — parent assignee decline (with
     *                                 optional note).
     *   - `clearInbox`              — bulk-delete header CTA.  Awaits a
     *                                 manifest pattern for "section-
     *                                 level non-creative action" (V0
     *                                 only models per-row + global
     *                                 placements; an app-shell global
     *                                 op is wrong here because the CTA
     *                                 belongs ON the section).
     */
    {
      reads: { scope: 'circles' }, id:        'listMyInbox', visibility: 'authenticated', group: 'data',
      verb:      'list',
      appliesTo: { type: 'inbox-item' },
      params: [
        { name: 'limit', kind: 'number' },
        { name: 'since', kind: 'number' },
      ],
      surfaces: {
        chat: { hint: 'List inbox notifications, newest first.' },
      },
    },
    {
      id:        'clearInboxItem', visibility: 'authenticated',
      verb:      'remove',
      writes: { scope: 'person', what: 'content' },   // the inbox is per person and cross-app, not the circle's
      appliesTo: { type: 'inbox-item' },
      params: [
        { name: 'id', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        ui:   { control: 'button', labelKey: 'circle.button.tasks.clearInboxItem', label: 'Dismiss' },
      },
    },

    /*
     * .3b (2026-05-21) — the four subtask approve/decline
     * ops + the section-level clearInbox CTA.  Deferred from B.2.3
     * phase 1; landed now that substrate provides:
     *
     *   - **Per-kind dispatch** — `appliesTo: { type: 'inbox-item',
     *     kind: 'subtask-request' }` gates per-row buttons by event
     *     kind (generic field gating).
     *   - **Section-scope CTAs** — `surfaces.ui.placement:
     *     'section-header'` surfaces the bulk-clear CTA in
     *     `section.sectionActions[]`, not crammed into
     *     per-item itemActions[] or app-shell globals[].
     *
     * The four subtask ops have `appliesTo.kind` so they ONLY
     * surface on matching events.  inbox.html iterates
     * `section.itemActions[]` filtered by `itemMatchesAppliesTo`
     * against the per-event `kind` extracted from
     * `event.source.meta.kind` (page-level normaliser; substrate-
     * side flattening to a top-level `kind` field is a future
     * slice).
     */
    {
      id:        'approveSubtaskRequest', visibility: 'authenticated',
      verb:      'approve',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'inbox-item', kind: 'subtask-request' },
      params: [
        { name: 'requestId', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash folded in from mockTasksManifest.
        slash: { command: '/approve-subtask-request' },
        chat: { hint: 'Approve a queued request (requestId) for a subtask deep under a task; admin or coordinator only.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.approveSubtaskRequest', label: 'Approve' },
      },
    },
    {
      id:        'declineSubtaskRequest', visibility: 'authenticated',
      verb:      'reject',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'inbox-item', kind: 'subtask-request' },
      params: [
        { name: 'requestId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'note',      kind: 'string' },               // optional reason
      ],
      surfaces: {
        // Part G (2026-06-17) — slash folded in from mockTasksManifest.
        slash: { command: '/decline-subtask-request', body: 'flags' },
        chat: { hint: 'Decline a queued request (requestId) for a subtask deep under a task; admin or coordinator only.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.declineSubtaskRequest', label: 'Decline' },
      },
    },
    {
      id:        'approveSubtaskProposal', visibility: 'authenticated',
      verb:      'approve',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'inbox-item', kind: 'subtask-proposal' },
      params: [
        { name: 'proposalId', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        // Part G (2026-06-17) — slash folded in from mockTasksManifest.
        slash: { command: '/approve-subtask-proposal' },
        chat: { hint: 'Approve a subtask proposal (proposalId) under a task you handed in; only its doer. Your hand-in goes back to claimed.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.approveSubtaskProposal', label: 'Accept' },
      },
    },
    {
      id:        'declineSubtaskProposal', visibility: 'authenticated',
      verb:      'reject',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'inbox-item', kind: 'subtask-proposal' },
      params: [
        { name: 'proposalId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'note',       kind: 'string' },              // optional reason
      ],
      surfaces: {
        // Part G (2026-06-17) — slash folded in from mockTasksManifest.
        slash: { command: '/decline-subtask-proposal', body: 'flags' },
        chat: { hint: 'Decline a subtask proposal (proposalId) under a task you handed in; only its doer. The note is shown to the proposer.' },
        ui:   { control: 'button', labelKey: 'circle.button.tasks.declineSubtaskProposal', label: 'Decline' },
      },
    },
    {
      id:        'clearInbox', visibility: 'authenticated',
      verb:      'remove',
      writes: { scope: 'person', what: 'content' },   // the inbox is per person and cross-app, not the circle's
      appliesTo: { type: 'inbox-item' },          // matches every event in the section
      params: [
        { name: 'olderThanMs', kind: 'number' },  // optional age cutoff
      ],
      surfaces: {
        // section-level CTA. Renders in
        // `section.sectionActions[]`, NOT in per-row itemActions[]
        // or app-shell globals[].
        ui:   {
          control:   'button', labelKey: 'circle.button.tasks.clearInbox',
          label:     'Clear all',
          placement: 'section-header',
          // adoption (2026-05-20) — Tier C consent gate.
          // Bulk-clearing the inbox is recoverable (notifications
          // are re-fetchable from sources) but disruptive enough to
          // confirm.  Severity 'warn' → adapter shows a confirm
          // modal with yellow styling.
          confirm:   {
            severity: 'warn',
            message:  'Clear all inbox notifications?  Cannot be undone for this device.',
          },
        },
      },
    },

    /*
     * DAG-tree projection of the task graph.
     *
     * Verb is the app-local `tree` (not in the canonical VERBS allow-
     * list; validator permits app-specific verbs as long as the field
     * is a non-empty string).  `rootId` is optional: when omitted the
     * skill returns `{trees: [...]}` (one tree per top-level task);
     * when given, `{tree: {...}}` for that subtree.
     *
     * Read-only structural query — no `surfaces.slash` (no slash
     * grammar wired); `surfaces.chat.hint` lets the LLM tool-call it.
     * The web `dag.html` page consumes this through the NavModel's
     * `dag` view (no per-item buttons in V0 — itemActions[] is empty).
     */
    {
      reads: { scope: 'circle' }, id:        'getDagTree', visibility: 'authenticated', group: 'data',
      verb:      'tree',
      appliesTo: { type: 'task' },
      params: [
        { name: 'rootId', kind: 'string' },
      ],
      surfaces: {
      },
    },

    /*
     * adoption (2026-05-21) — circle lifecycle ops.
     *
     * `archiveCircle` hides a circle from active workflows but does NOT
     * delete items.  Reversible via `unarchiveCircle`.  Admin-only —
     * the skill enforces the role check; the manifest declares the
     * affordance + severity hint.
     *
     * No `appliesTo` — these are circle-scoped, not per-item.  No
     * view surfaces them today (the circle dashboard is hand-coded);
     * future slices can wire a `circles` view that surfaces them.
     * Chat surface lets the chat agent dispatch them by name.
     */
    {
      id:        'archiveCircle', visibility: 'authenticated',
      verb:      'archive',
      writes: { scope: 'circle', what: 'control' },
      // Part G (2026-06-17) — the mock declared a `confirm` flag; realAgent's
      // two-step gate reads `args.confirm`. Additive (real had no params).
      params:    [
        { name: 'confirm', kind: 'boolean', required: false },
      ],
      // 'circle' itemType is the natural scope for circle-lifecycle ops.
      // Circles aren't surfaced by any view today (the circle dashboard
      // is hand-coded); appliesTo keeps the op off task-level inline
      // keyboards while letting chat agents address it by name.
      appliesTo: { type: 'circle' },
      surfaces: {
        // Part G (2026-06-17) — slash folded in from mockTasksManifest.
        slash: { command: '/archive-circle', body: 'flags' },
        chat: { reply: 'text', hint: 'Admin only, on this device only: stop new tasks and task changes in this circle until undone (a flag in memory, gone at restart). It needs confirm: true.' },
        ui: {
          control: 'button', labelKey: 'circle.button.tasks.archiveCircle',
          label:   'Archive circle',
          confirm: {
            severity: 'warn',
            message:  'Archive this circle?  Items are kept; new tasks are blocked until you unarchive.',
          },
        },
      },
    },
    {
      id:        'unarchiveCircle', visibility: 'authenticated',
      verb:      'unarchive',
      writes: { scope: 'circle', what: 'control' },
      params:    [],
      appliesTo: { type: 'circle' },
      surfaces: {
        // Part G (2026-06-17) — slash folded in from mockTasksManifest.
        slash: { command: '/unarchive-circle' },
        chat: { reply: 'text', hint: 'Admin only: allow new tasks and task changes in this circle again after archiving.' },
        // No confirm — unarchive is the undo path; low-barrier reversal.
        ui:   { control: 'button', labelKey: 'circle.button.tasks.unarchiveCircle', label: 'Unarchive circle' },
      },
    },

    /* ── Chat-shell ops (Part G dissolve, 2026-06-17) ───────────────────
     * Folded in from basis's former `mockTasksManifest`.  These are
     * the circle/chat-shell surface for the REAL tasks-v0 circle skills
     * (handlers via createBrowserMultiCircleTasksAgent / realAgent).  Each
     * declares `surfaces.slash` (+ a Part-C gate `match` where the op has a
     * casual NL phrasing), so the circle LLM + the deterministic gate read
     * them straight from this one manifest.  Params speak the REAL skill's
     * vocab (no shell-side rewrite). */

    /**
     * patch body fields on an existing task.
     * Wraps the substrate editTask skill which delegates to
     * itemStore.update with the forbidden-field gate.  Row button shows
     * on open OR claimed tasks (post-completion edits are out of scope).
     */
    {
      id:    'editTask', visibility: 'authenticated', verb: 'edit',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['open', 'claimed'] },
      // DECLARATION LAYER (#34) — an edit to the task's `text` (body content) resolves under the CONTENT policy
      // (LWW-register): the latest edit survives. Same `task` type as claimTask, different field, different
      // policy — which is exactly why the registry is keyed by (item-type, field). Delivery: best-effort.
      resolves: [{ field: 'text', policy: 'content' }],
      params: [
        { name: 'id',               kind: 'string',  required: true,
          pickerSource: { listOp: 'listMine' } },
        { name: 'text',             kind: 'string',  required: false },
        { name: 'notes',            kind: 'string',  required: false },
        { name: 'dueAt',            kind: 'string',  required: false },
        { name: 'requiredSkills',   kind: 'string',  required: false },
        { name: 'scheduledAt',      kind: 'string',  required: false },
        { name: 'estimateMinutes',  kind: 'number',  required: false },
        { name: 'definitionOfDone', kind: 'string',  required: false },
        { name: 'visibility',       kind: 'string',  required: false },
      ],
      surfaces: {
        slash: { command: '/edit-task', body: 'flags' },
        ui:    { control: 'button', labelKey: 'circle.button.tasks.editTask', label: 'Edit' },
        chat:  { reply: 'text', hint: 'patch fields on an existing task (id); maker, coordinator or admin only; refused when paused or archived (not on a household bot)' },
      },
    },
    /**
     * v0.7.cc — `/circle-new <name> --kind=<household|project|team|...>`.
     * Mirrors tasks-v0 V2's provisionMyCircle.  Returns a circle id +
     * suggested next ops (invite a member, add the first task).
     */
    {
      id:    'provisionMyCircle', visibility: 'authenticated', group: 'admin', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'name', kind: 'string', required: true },
        { name: 'kind', kind: 'enum',
          of: ['household', 'project', 'team', 'friends', 'maintenance'],
          required: false },
      ],
      surfaces: {
        slash: { command: '/circle-new', body: 'flags' },
        chat:  { reply: 'text', hint: 'set up a task board under a new name (name), with you as admin; it is not a circle people can join' },
      },
    },
    /**
     * v0.7.cc — `/inbox` — list mentions / pending review items for the
     * current user.  Chat-shell op id; realAgent aliases myInbox→listMyInbox
     * (a product-semantic alias, not drift).
     */
    {
      reads: { scope: 'circles' }, id:    'myInbox', visibility: 'authenticated', group: 'overview', verb: 'list',
      params: [],
      surfaces: {
        slash: { command: '/inbox' },
        chat:  { reply: 'list', hint: 'list your notifications, newest first (the same answer as listMyInbox)' },
      },
    },
    /**
     * (B7, 2026-05-24) — availability half-day grid. Wires
     * tasks-v0's per-member availability hints.
     */
    {
      reads: { scope: 'circle' }, id:    'getMyAvailability', visibility: 'authenticated', group: 'overview', verb: 'list',
      params: [
        { name: 'week', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/availability', body: 'flags' },
        chat:  { reply: 'record', hint: 'show my availability grid for a week; availability is off in every circle today, so it answers off' },
      },
    },
    {
      id:    'setMyAvailability', visibility: 'authenticated', group: 'compose', verb: 'submit',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'cellKey', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/set-availability' },
        chat:  { reply: 'text', hint: 'set one half-day cell (cellKey: week|day 0-6|AM or PM|open, tight, unavailable or unknown); refused while availability is off, as it is today' },
      },
    },
    {
      id:    'setAvailabilityOptIn', visibility: 'authenticated', group: 'compose', verb: 'submit',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'on', kind: 'enum', of: ['on', 'off'], required: true },
      ],
      surfaces: {
        slash: { command: '/availability-opt-in' },
        chat:  { reply: 'text', hint: 'let the admins and coordinators see your availability (on) or not (off); refused while availability is off, as it is today' },
      },
    },
    /**
     * (B6, 2026-05-23) — auto-scheduling planner. Wires
     * suggestSchedule + acceptSchedule.  slotKey shape:
     * "taskId|slotStartMs|slotEndMs" — encoded into the row id so [Pick]
     * buttons dispatch all three args.
     */
    {
      reads: { scope: 'circle' }, id:    'suggestSchedule', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'schedule-slot' },
      params: [
        { name: 'lookahead-days', kind: 'number', required: false },
      ],
      surfaces: {
        slash: { command: '/suggest-schedule', body: 'flags' },
        chat:  { reply: 'list', hint: 'suggest scheduling slots for my open tasks' },
      },
    },
    {
      id:    'acceptSchedule', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'schedule-slot' },
      params: [
        { name: 'slotKey', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/accept-schedule' },
        chat:  { reply: 'text', hint: 'accept a scheduling suggestion by its slot (slotKey)' },
        ui:    { control: 'button', labelKey: 'circle.button.tasks.acceptSchedule', label: 'Pick' },
      },
    },
    /**
     * (B5, 2026-05-23) — cross-circle dashboard. getMyCircles +
     * per-circle counters (open / overdue / mine / awaitingApproval).
     */
    {
      reads: { scope: 'circles' }, id:    'getMyCircles', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'circle' },
      params: [],
      surfaces: {
        slash: { command: '/circles' },
        chat:  { reply: 'list', hint: 'per circle the tasks engine opened since the app started: how many items are open' },
      },
    },
    /**
     * J3 (cluster-verification journeys) — the flat cross-circle "all my
     * tasks" aggregate for the self-chat / central-agent view.  Where
     * getMyCircles returns per-circle COUNTS, this returns the actual
     * open task ITEMS assigned to the caller across every circle, each
     * row tagged with its `circleId` so the UI can deep-link.  Handler
     * lives in src/skills/dashboard.js (registered via wireSkills like
     * getMyCircles).
     */
    {
      reads: { scope: 'circles' }, id:    'listMyTasksAcrossCircles', visibility: 'authenticated', group: 'overview', verb: 'list',
      appliesTo: { type: 'task' },
      params: [],
      surfaces: {
        slash: { command: '/all-my-tasks' },
        chat:  { reply: 'list', hint: 'every open task assigned to me across all my circles' },
      },
    },
    /**
     * (B3, 2026-05-23) — circle admin surface. getCircleConfig +
     * pause/unpause (circleControls).  All take a circleId; on a household bot
     * one that names none is the bot's own circle.
     */
    {
      reads: { scope: 'circle' }, id:    'getCircleConfig', visibility: 'authenticated', group: 'admin', verb: 'list',
      params: [],
      surfaces: {
        slash: { command: '/circle-info' },
        chat:  { reply: 'record', hint: 'show whether the tasks engine holds the circle paused or archived; not its rules or members' },
      },
    },
    /**
     * 2026-05-24 — /circle-members = list reply with one clickable row per
     * member.  Derived from getCircleConfig (realAgent unpacks members[]).
     */
    {
      reads: { scope: 'circle' }, id:    'listCircleMembers', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'member' },
      params: [],
      surfaces: {
        slash: { command: '/circle-members' },
        chat:  { reply: 'list', hint: 'the member list the tasks engine keeps itself, this device as admin; not the circle members (listGroupMembers)' },
      },
    },
    {
      id:    'pauseCircle', visibility: 'authenticated', group: 'admin', verb: 'submit',
      writes: { scope: 'circle', what: 'control' },
      params: [],
      surfaces: {
        slash: { command: '/pause-circle' },
        chat:  { reply: 'text', hint: 'pause the circle on this device: no new tasks or task changes, taking on and finishing go on; admin or coordinator only' },
      },
    },
    {
      id:    'unpauseCircle', visibility: 'authenticated', group: 'admin', verb: 'submit',
      writes: { scope: 'circle', what: 'control' },
      params: [],
      surfaces: {
        slash: { command: '/unpause-circle' },
        chat:  { reply: 'text', hint: 'allow new tasks in the circle again after a pause; admin or coordinator only' },
      },
    },
    /**
     * (A9, 2026-05-23) — circle invite + redeem. issueInvite /
     * redeemInvite.  /invite mints a single-use code; /redeem-invite
     * joins the circle that issued the token.
     */
    {
      id:    'issueInvite', visibility: 'authenticated', group: 'admin', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'role',      kind: 'enum',   of: ['member', 'admin'], required: false },
        { name: 'ttl-hours', kind: 'number', required: false },
      ],
      surfaces: {
        slash: { command: '/invite', body: 'flags' },
        chat:  { reply: 'record', hint: 'retired invite mechanism (admin-only): the join screen refuses the link it makes; use getCurrentMembershipCode' },
      },
    },
    {
      id:    'redeemInvite', visibility: 'public', group: 'admin', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'invite',      kind: 'string', required: true },
        { name: 'displayName', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/redeem-invite', body: 'flags' },
        chat:  { reply: 'text', hint: 'retired invite mechanism: join with an invite token (invite); it also needs a member key and a circle already here, so it fails as declared' },
      },
    },
    /**
     * slice (b) (2026-05-24) — sub-task wiring. The standalone
     * spawn/propose/force ops (the inbox-kind approve/decline pairs are
     * already modelled above on 'inbox-item').
     *   - addSubtask        — direct spawn (allowed up to depth 3)
     *   - proposeSubtask    — post-submit, needs assignee consent
     *   - forceSpawnSubtask — admin override w/ mandatory reason
     */
    {
      id:    'addSubtask', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      // Also on a PENDING claim: the claimant may decompose optimistically (a provisional subtree, §2.5).
      appliesTo: { type: 'task', state: ['open', 'claimed', 'pending-confirmation'] },
      params: [
        { name: 'parentTaskId',     kind: 'string', required: true,
          pickerSource: { listOp: 'listMine' } },
        { name: 'text',             kind: 'string', required: true  },
        { name: 'notes',            kind: 'string', required: false },
        { name: 'dueAt',            kind: 'string', required: false },
        { name: 'requiredSkills',   kind: 'string', required: false },
        { name: 'definitionOfDone', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/add-subtask', body: 'flags' },
        ui:    { control: 'button', labelKey: 'circle.button.tasks.addSubtask', label: 'Add sub-task' },
        chat:  { reply: 'text', hint: 'make a subtask (text) under a task (parentTaskId)' },
      },
    },
    {
      id:    'proposeSubtask', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'task', state: ['submitted'] },
      params: [
        { name: 'parentTaskId',     kind: 'string', required: true },
        { name: 'text',             kind: 'string', required: true  },
        { name: 'notes',            kind: 'string', required: false },
        { name: 'dueAt',            kind: 'string', required: false },
        { name: 'requiredSkills',   kind: 'string', required: false },
        { name: 'definitionOfDone', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/propose-subtask', body: 'flags' },
        ui:    { control: 'button', labelKey: 'circle.button.tasks.proposeSubtask', label: 'Propose sub-task' },
        chat:  { reply: 'text', hint: 'propose a subtask (text) under a task that was handed in (parentTaskId); its doer must agree' },
      },
    },
    {
      id:    'forceSpawnSubtask', visibility: 'authenticated', group: 'compose', verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      // Admin-only escape hatch — no row button (admins use the slash).
      params: [
        { name: 'parentTaskId',     kind: 'string', required: true },
        { name: 'text',             kind: 'string', required: true  },
        { name: 'reason',           kind: 'string', required: true  },
        { name: 'notes',            kind: 'string', required: false },
        { name: 'dueAt',            kind: 'string', required: false },
        { name: 'requiredSkills',   kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/force-spawn-subtask', body: 'flags' },
        chat:  { reply: 'text', hint: 'admin override: make a subtask (text) under a task (parentTaskId) past the depth and hand-in limits, saying why (reason)' },
      },
    },
  ],

  views: [
    /*
     * `dataSource` declares the section's
     * data-fetch skill in the manifest.  Web + mobile adapters call
     * `fetchSectionItems(section, {callSkill})` which honours this
     * field; the previous adapter-side hard-coded "if section.id === …"
     * dispatch collapses.  Where omitted, the fallback would call
     * `listOpen({type, ...filter})` — for the `open` view that's
     * identical to the explicit declaration but we still spell it out
     * so the manifest is the single source of truth (every section
     * has a visible data source).
     */
    {
      // the open tasks — the 'tasks' screen that /mytasks opens (listMine's `ui.screen`) is this view
      id:         'tasks',
      title:      'Open',
      type:       'task',
      filter:     { open: true },
      // the panel names its circle (`$circleId`, host-materialized): the tasks resolver reads one store per circle
      dataSource: { skillId: 'listOpen', args: { type: 'task' }, argsFromContext: { circleId: '$circleId' } },
    },
    {
      id:         'mine',
      title:      'My work',
      type:       'task',
      dataSource: { skillId: 'listMine' },
    },
    /*
     * .1 (2026-05-20) — middle section of mine.html. Tasks
     * the caller is master of (lets them revoke, change approval
     * mode, spawn sub-tasks).  Data source: listMyMasteredTasks (V0
     * skill, manifest-declared). Pre- the page mapped view→skill
     * inline; lifts it into the manifest.
     */
    {
      id:         'mastered',
      title:      "I'm master of",
      type:       'task',
      dataSource: { skillId: 'listMyMasteredTasks' },
    },
    {
      // The approvals inbox for pending CLAIMS (explicit-confirm tasks awaiting my confirmation). Each row's
      // confirmClaim button comes from the op's appliesTo:['pending-confirmation'] — no per-row wiring here.
      id:         'pending-claims',
      title:      'Awaiting your confirmation',
      type:       'task',
      dataSource: { skillId: 'listMyPendingClaims' },
    },
    {
      id:         'claimable',
      title:      'Claimable',
      type:       'task',
      dataSource: { skillId: 'listClaimable' },
    },
    /*
     * .2 (2026-05-20) — the reviewer queue, consumed by
     * `apps/tasks-v0/web/review.html` through the NavModel
     * projector.  Data source: `listAwaitingApproval` (V0 skill,
     * manifest-declared in B.2.2).  The page applies an additional
     * client-side `isApprover` filter (per-task `approval` mode +
     * admin/coordinator role) on top of the skill's full submitted-
     * state list — same gate the pre-B.2.2 page applied.
     *
     * itemActions[] are projected from the manifest's surfaces.ui
     * ops on type='task' (approve / reject / revoke / etc.), gated
     * by F-SP3-a `appliesTo.state`; renderTasks then applies the
     * sufficient-condition role/approver checks before rendering
     * each button.
     */
    {
      id:         'review',
      title:      'Awaiting approval',
      type:       'task',
      dataSource: { skillId: 'listAwaitingApproval' },
    },
    /*
     * read-only DAG view consumed by
     * `apps/tasks-v0/web/dag.html` through the NavModel projector.
     * No `filter` (the dag skill walks the whole forest); no `sort`
     * (rendering preserves DAG order via `flattenDagTree`).
     * `dataSource` lifts the hard-coded `getDagTree` call out of
     * dag.html into the manifest.
     */
    {
      id:         'dag',
      title:      'DAG',
      type:       'task',
      dataSource: { skillId: 'getDagTree' },
    },
    /*
     * .3 (2026-05-20) — notification feed consumed by
     * `apps/tasks-v0/web/inbox.html` through the NavModel projector.
     * `type: 'inbox-item'` is an app-local (non-canonical) item-type
     * tag — see itemTypes comment above; the inbox is not a real
     * ItemStore, it lives at `mem://user/inbox/<id>.json` (cross-app,
     * per-user).  `dataSource.args.limit: 200` mirrors the pre-B.2.3
     * page's `callSkill('listMyInbox', {limit: 200})`.
     *
     * The page's per-row `clearInboxItem` button comes through
     * `section.itemActions[]`; the per-event-kind subtask
     * approve/decline buttons + the "Clear all" header CTA stay
     * off-manifest in V0 (deferred to B.2.3b — see the ops block
     * for the deferred list).
     */
    {
      id:         'inbox',
      title:      'Notifications',
      type:       'inbox-item',
      dataSource: { skillId: 'listMyInbox', args: { limit: 200 } },
    },
  ],
};

export default tasksManifest;
