/**
 * @onderling-app/calendar — manifest.
 *
 * Declarative slash + chat surface for the calendar app.  v0.7.10
 * is in-process + in-memory; the same manifest works unchanged when
 * v0.7.11 swaps the storage to a real Solid pod (per the substrate
 * convention).
 *
 * Item type: 'calendar-event' (canonical, from @onderling/item-types).
 * RSVP states: an event's lifecycle uses ItemStore's state field +
 * a per-attendee response map (open / claimed = accepted / declined
 * / tentative).  Cancelling an event uses ItemStore.markComplete
 * with state 'cancelled' (mapped onto removal in v0.7.11 RDF).
 *
 * Phase v0.7 per `/Project Files/basis/coding-plan.md`.
 */

// The words the deterministic gate starts an op with, per language (the manifest declares the match's shape; the
// words are data beside it — see `gateVerbsOf` in @onderling/app-manifest).
import gateNl from './gate.nl.json' with { type: 'json' };
import gateEn from './gate.en.json' with { type: 'json' };

export const calendarManifest = {
  app:        'calendar',
  gateWords:  { en: gateEn, nl: gateNl },
  // The network hosts this app's code reaches. None: whatever it syncs goes through the person's own
  // pod and relay, which they configure — not a fixed host.
  hosts:      [],
  itemTypes:  ['calendar-event'],

  // A list may hold appointments: a household's Agenda is a list of `calendar-event` children, added through this
  // app's own add (its validation of when and how long) — "declare a noun, and a container can hold it".
  accepts: { list: [{ type: 'calendar-event', op: 'addEvent' }] },

  // B · Layer 1 — every op maps to an SDK atom (no domain-specific verbs).
  domainVerbs: {},

  // B · Layer 1 — DECLARED-AUTHORITATIVE (verb × noun) capability surface (docs/decisions.md 2026-07-02;
  // PLAN-capability-arc §1a). This declaration IS the member-facing capability set. Equals the current derived
  // set (inert), now explicit + owned here.
  nouns: {
    // shown in a merged view: soonest first; mine when I made it or am asked to it
    'calendar-event': { atoms: ['add', 'list', 'update', 'remove', 'claim', 'share', 'submit', 'reject'],
      presents: { primary: 'open', label: 'title', moment: 'startsAt', order: 'asc', mine: ['createdBy', 'author', 'actor', 'by', 'attendees'] },
      names: { nl: { one: 'afspraak', other: 'afspraken' }, en: { one: 'appointment', other: 'appointments' } } },
  },

  operations: [
    /**
     * `/addappt` — create an event.  Required: title, startsAt.
     * Optional: endsAt (default startsAt + 1h), location, attendees
     * (comma-separated webids), notes.
     */
    {
      id:    'addEvent', visibility: 'authenticated', group: 'compose',
      verb:  'add',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'calendar-event' },
      // v0.7.-followup 2026-05-23 (3rd pass): renamed startsAt →
      // 'when' for slash-arg ergonomics.  User-typed
      // `/addappt --when='tomorrow 3pm'` now matches the param name.
      // CalendarStore accepts both internally for back-compat.
      // Aliased: 'startsAt' still works for any existing callers.
      // a circle's appointment and the person's own (their own agenda); its BUTTON only in the "+" (attach.buttonIn)
      scopes: ['circle', 'own'],
      params: [
        { name: 'title',         kind: 'string', required: true  },
        { name: 'when',          kind: 'date',   required: true  },
        { name: 'duration',      kind: 'string', required: false },
        { name: 'location',      kind: 'string', required: false },
        { name: 'attendees',     kind: 'string', required: false },
        // v0.7.P3c — comma-separated NKN addresses to invite via
        // chat-p2p envelopes.  Each gets a 'calendar-invite'
        // envelope; their basis surfaces a time-card embed
        // with [Accept]/[Decline]/[Tentative] that RSVPs back.
        { name: 'attendees-addr', kind: 'string', required: false },
        // its own reminders, in a person's words ("ook avond", "60", "7:30"): the household's for this appointment
        { name: 'reminders',     kind: 'string', required: false },
      ],
      surfaces: {
        // the person's own "+" (Vandaag): an own appointment — with no circle named it lands in the own agenda
        attach: { label: 'circle.vandaag.plus_own', buttonIn: ['own'], edit: 'updateEvent', remove: 'cancelEvent', share: 'shareEvent',
          fields: [
            { name: 'title', kind: 'text', labelKey: 'circle.vandaag.plus_title_ph' },
            { name: 'when', kind: 'datetime', labelKey: 'circle.vandaag.plus_when' },
          ] },
        // Part C gate — "schedule X" / "afspraak X" → addEvent{title}. PARTIAL: binds title; the
        // required `when` (a date) is form-elicited.
        slash: { command: '/addappt', body: 'flags',
          match: { body: 'text-only', arg: 'title', dropTrailing: true } },
        chat:  { reply: 'text', hint: 'create an appointment (title, when); duration 30m, 1h or 2h30m, else one hour' },
      },
    },

    /**
     * `/upcoming` — list events with startsAt in [now, now + window).
     * Optional `days` flag (default 7).
     */
    {
      reads: { scope: 'circle' }, id:    'listEvents', visibility: 'authenticated', group: 'data',
      // the person's own agenda serves it too (the agent's own-calendar route): offered in a circle and in their own "+"
      scopes: ['circle', 'own'],
      verb:  'list',
      appliesTo: { type: 'calendar-event' },
      params: [
        { name: 'days', kind: 'number', required: false },
        // one local day (YYYY-MM-DD) instead of the coming `days`: "wat heb ik morgen gepland?"
        { name: 'day', kind: 'string', required: false },
      ],
      surfaces: {
        // the own "+" reads it from a phrase ("wat heb ik gepland"); its words are placed `in: own` (gate.<lang>.json), so
        // a circle's bot matches none of them
        slash: { command: '/upcoming', body: 'flags', match: { body: 'none' } },
        chat:  {
          reply: 'list',
          hint:  'list the appointments of the coming days (days, default 7) or of one day (day)',
          // calendar's slot in the morning brief.
          brief: { summarySkill: 'briefSummary', order: 15, label: 'Calendar' },
          // searchable from /find.
          search: { searchSkill: 'searchEvents' },
        },
      },
    },

    /* ──── RSVP receiver actions (appliesTo-gated buttons) ──── */
    /**
     * `[Accept]` button on the time-card / mini-page when the
     * viewing user is in the event's attendees list AND their
     * response isn't already 'accepted'.
     */
    {
      id:    'rsvpAccept', visibility: 'authenticated',
      verb:  'claim',
      writes: { scope: 'circle', what: 'content' },
      // Receiver-only: appears on open events the viewer is invited to.
      appliesTo: { type: 'calendar-event', state: ['open'] },
      params: [
        { name: 'id', kind: 'string', required: true,
          // v0.7. — bare /accept / /decline / /tentative /
          // /cancelappt → form with event picker.
          pickerSource: { listOp: 'listEvents' } },
      ],
      surfaces: {
        // Part C gate — owns 'accept' (collision vs tasks.approveTask, which keeps approve/goedkeuren).
        slash: { command: '/accept',
          // 'ik kom' dropped — it's a prefix of rsvpDecline's 'ik kom niet' (would eat the decline).
          match: { body: 'match', arg: 'id' } },
        ui:    { control: 'button', labelKey: 'circle.button.calendar.rsvpAccept', label: 'Accept' },
        chat:  { hint: 'say yes to an invitation (id: the appointment)' },
      },
    },
    {
      id:    'rsvpDecline', visibility: 'authenticated',
      verb:  'reject',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'calendar-event', state: ['open'] },
      params: [
        { name: 'id', kind: 'string', required: true,
          // v0.7. — bare /accept / /decline / /tentative /
          // /cancelappt → form with event picker.
          pickerSource: { listOp: 'listEvents' } },
      ],
      surfaces: {
        // Part C gate — keeps 'decline' (bare 'reject'/'afwijzen' belong to tasks.rejectTask).
        slash: { command: '/decline',
          match: { body: 'match', arg: 'id' } },
        ui:    { control: 'button', labelKey: 'circle.button.calendar.rsvpDecline', label: 'Decline' },
        chat:  { hint: 'say no to an invitation (id: the appointment)' },
      },
    },
    {
      id:    'rsvpTentative', visibility: 'authenticated',
      verb:  'submit',     // approximate; ItemStore.submit is the closest contract
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'calendar-event', state: ['open'] },
      params: [
        { name: 'id', kind: 'string', required: true,
          // v0.7. — bare /accept / /decline / /tentative /
          // /cancelappt → form with event picker.
          pickerSource: { listOp: 'listEvents' } },
      ],
      surfaces: {
        // Part C gate — "tentative/maybe X" → rsvpTentative{id}.
        slash: { command: '/tentative',
          match: { body: 'match', arg: 'id' } },
        ui:    { control: 'button', labelKey: 'circle.button.calendar.rsvpTentative', label: 'Tentative' },
        chat:  { hint: 'say maybe to an invitation (id: the appointment)' },
      },
    },
    {
      id:    'cancelEvent', visibility: 'authenticated',
      scopes: ['circle', 'own'],
      verb:  'remove',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'calendar-event', state: ['open'] },
      params: [
        { name: 'id', kind: 'string', required: true,
          // v0.7. — bare /accept / /decline / /tentative /
          // /cancelappt → form with event picker.
          pickerSource: { listOp: 'listEvents' } },
      ],
      surfaces: {
        // Part C gate — owns 'cancel' (multiword 'cancel event' before bare 'cancel'; vs household.removeChore).
        slash: { command: '/cancelappt',
          match: { body: 'match', arg: 'id' } },
        ui:    {
          control: 'button', labelKey: 'circle.button.calendar.cancelEvent',
          label:   'Cancel event',
          confirm: { severity: 'warn', messageKey: 'circle.calendar.cancel_confirm', message: 'Cancel this event?' },
        },
        chat: { hint: 'cancel an appointment (id); in a household only its maker or an admin can' },
      },
    },
    {
      id:    'updateEvent', visibility: 'authenticated',
      scopes: ['circle', 'own'],
      verb:  'edit',
      writes: { scope: 'circle', what: 'content' },
      // a person's words and moment, like an entry's edited text: the newer change wins
      resolves: [{ field: 'title', policy: 'content' }, { field: 'startsAt', policy: 'content' }],
      appliesTo: { type: 'calendar-event', state: ['open'] },
      params: [
        { name: 'id', kind: 'string', required: true, pickerSource: { listOp: 'listEvents' } },
        { name: 'title', kind: 'string', required: false },
        { name: 'when',  kind: 'date',   required: false },
      ],
      surfaces: {
        ui:   { control: 'button', labelKey: 'circle.button.calendar.updateEvent', label: 'Change' },
        chat: { hint: 'change an appointment (id): a new title and/or a new moment (the length stays); in a household only its maker or an admin can' },
      },
    },

    // An own appointment shared with a CONTACT: a copy in their pair circle (title, when, length), re-shared on a move
    // or a cancel. A person's own act: a button, no chat tool — the model never decides what crosses to a contact.
    {
      id:    'shareEvent', visibility: 'authenticated',
      scopes: ['circle', 'own'],
      verb:  'share',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'calendar-event', state: ['open'] },
      params: [
        { name: 'id',   kind: 'string', required: true, pickerSource: { listOp: 'listEvents' } },
        // a contact, picked from the person's book (the pick offers the ones a pair circle connects)
        // a contact the share accepts (the pair circle of the self they are filed under is one of mine) — its own read
        { name: 'with', kind: 'string', required: true, pickerSource: { listOp: 'shareTargets', appOrigin: 'calendar' } },
      ],
      surfaces: {
        ui: { control: 'button', labelKey: 'circle.button.calendar.shareEvent', label: 'Share with…' },
      },
    },

    // Whom an own appointment can be shared with: exactly the contacts `shareEvent` accepts — the source of its `with`
    // pick, never a row a person taps. `internal` takes it out of coverage and the Other shelf.
    {
      reads: { scope: 'circles' }, id:    'shareTargets', visibility: 'authenticated',
      scopes: ['circle', 'own'],
      verb:  'list',
      params: [],
      surfaces: { internal: true },
    },

    /* ──── Snapshot + search ──── */
    /**
     * `getEventSnapshot(id)` — cardSnapshotSkill for /embed-time.
     */
    {
      reads: { scope: 'circle' }, id:    'getEventSnapshot', visibility: 'authenticated',
      scopes: ['circle', 'own'],
      verb:  'list',
      appliesTo: { type: 'calendar-event' },
      params: [
        { name: 'id', kind: 'string', required: true,
          // v0.7. — bare /accept / /decline / /tentative /
          // /cancelappt → form with event picker.
          pickerSource: { listOp: 'listEvents' } },
      ],
      // Substrate, not a door: the card machinery reads this back (`cardSnapshotSkill`) whenever a
      // composer embeds one — no person ever taps "snapshot". `internal` takes it out of coverage and
      // out of the Advanced drawer. Internal ≠ unused; it is called on every embed.
      surfaces: { internal: true },
    },

    /**
     * `briefSummary` — contributor.
     */
    {
      reads: { scope: 'circle' }, id:    'briefSummary', visibility: 'authenticated', group: 'data',
      scopes: ['circle', 'own'],
      verb:  'list',
      params: [],
      surfaces: {
        chat: { hint: 'calendar slot of the morning brief' },
      },
    },

    /**
     * `searchEvents` — contributor. Text match on title +
     * location.
     */
    {
      reads: { scope: 'circle' }, id:    'searchEvents', visibility: 'authenticated', group: 'data',
      scopes: ['circle', 'own'],
      verb:  'list',
      params: [
        { name: 'query', kind: 'string', required: true },
      ],
      surfaces: {
        chat: { hint: 'search the appointments for words (query)' },
      },
    },
  ],

  views: [
    {
      id:     'upcoming',
      title:  'Upcoming events',
      type:   'calendar-event',
      shape:  'list',
    },
  ],
};

// declaration: addEvent surfaces as embeddable via getEventSnapshot.
// /embed-time → calendar.addEvent → returns event → /embed renders card.
calendarManifest.operations.find((o) => o.id === 'addEvent')
  .surfaces.chat.embed = { cardSnapshotSkill: 'getEventSnapshot' };

export default calendarManifest;
