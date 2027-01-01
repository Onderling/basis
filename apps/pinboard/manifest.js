/**
 * pinboard — app manifest (DRAFT, 2026-05-20).
 *
 * Authored per `PLAN-gui-chat-uplift.md` — owner-locked
 * direction is **slash-only first, then evaluate LLM tool-calling on
 * top**.  Every user-facing op declares both `surfaces.slash.command`
 * (the live D.1 surface) and `surfaces.chat.hint` (forward-compat
 * declaration for the D.2 LLM tool-calling layer; no LLM integration
 * in D.1).
 *
 * Op set (~14): mined from `src/skills/index.js` via
 * `Project Files/projects/audit-pinboard-folio-surfaces.md`'s "primary flows" recommendation.
 * Pinboard has 110 `defineSkill()` definitions in total; this manifest
 * deliberately surfaces only the chat/slash-callable core
 * (post + browse + claim + lifecycle + moderation + profile).
 *
 * Admin-only flows (`createGroupV2`, `editGroupRules`, `removeMember`,
 * `rotateMyGroupCode`, `postAnnouncement`) and plumbing
 * (`startPodSignIn`, attachments,
 * push subscription, contact-QR exchange, …) stay un-manifested in D.1
 * — they are not slash-natural and the chat surface doesn't need
 * them.  They can be added in a follow-on D.x slice if the LLM layer
 * (D.2) wants tool-call access.
 *
 * F-SP1-a — every pinboard itemType is app-local (`ask`/`offer`/`lend`/
 *           `report`/`group-rules`/`group-leave`/
 *           `request`) — none are canonical in `@onderling/item-types`.
 *           Permitted by `validateManifest`.
 * F-SP1-e — non-canonical verbs used here: `report`, `mute`, `set`,
 *           `tree`.  Each is annotated inline.
 *
 * Slash-grammar choice: bare names selected to **minimise collisions
 * with household's `/add /list /done /remove /help /task /tasks
 * /claim /register`**.  Pinboard's commands are bulletin-/peer-prefixed
 * (`/post`, `/bulletin`, `/mine`, `/respond`, `/lend-assign`,
 * `/lend-return`, …).
 *
 * Owner DECIDE markers resolved 2026-05-21 (this commit) — see commit
 * message for the resolution table.  Naming choices favour English
 * (open-source convention); Dutch synonyms (`buurt`, `noticeboard`,
 * `mijn`, `reageer`, `intrekken`, `teruggebracht`, …) are kept as
 * `match.verbs` aliases.
 *
 * Hints come verbatim from each `defineSkill({description})` string
 * (one source — no fresh prose).  Where the description was terse,
 * a brief clarifier is added in parens.
 *
 * Complex array/object params (`embeds`, `targets`, `attachments`,
 * `skills[]`, `rules{}`) are intentionally NOT modelled in the slash
 * surface — slash is line-oriented.  They remain reachable via the
 * skill registry directly (web/mobile forms today; LLM tool-calls in
 * D.2).  This mirrors the tasks-v0 V0 approach.
 *
 * `surfaces.slash.match` is provided for ops whose body is a single
 * scalar (text/itemId/reason); ops requiring two-arg bodies
 * (`assignLend({itemId, borrowerWebid})`) declare the slash
 * `command` only (no `match` parser); they remain reachable as
 * pure-command shells that surface the form / picker in the consumer.
 *
 * `surfaces.slash` is INTENTIONALLY present without a fully wired
 * `match` block for every op in this DRAFT — the renderSlash matcher
 * tolerates `command`-only entries (used purely for the
 * setMyCommands menu listing); per-op characterization corpus + match
 * filling will land in the D.1 follow-up commit per
 * PLAN-gui-chat-uplift.md.
 */

// The words the deterministic gate starts an op with, per language (the manifest declares the match's shape; the
// words are data beside it — see `gateVerbsOf` in @onderling/app-manifest).
import gateEn from './gate.en.json' with { type: 'json' };
import gateNl from './gate.nl.json' with { type: 'json' };

const STR_NONEMPTY = { schema: { minLength: 1 } };
const ID_NONEMPTY  = { schema: { minLength: 1 } };

// Pinboard's full item-type vocabulary. The canonical registry is `@onderling/item-types`; this
// list is the manifest's declaration of which of those types this app deals in.
// All app-local — none are canonical in `@onderling/item-types` (F-SP1-a).
const ITEM_TYPES = [
  'ask',
  'offer',
  'lend',
  'report',
  'group-rules',
  'group-leave',
  'request',  // legacy V0 — preserved for back-compat
  // ── Part G dissolve (2026-06-17) — app-local types the chat-shell
  //    ops folded in from the former mockPinboardManifest reference.
  //    Non-canonical (F-SP1-a); permitted by validateManifest.
  //  - 'post'    — the chat-shell vocabulary for a noticeboard item.  The
  //    listOpen/listFeed reply adapter maps the substrate's canonical
  //    ask/offer/lend/request rows to `type:'post'` (realAgent.js
  //    adaptPinboardReply), and respondToItem/markReturned/dispute gate
  //    on `type:'post'`; the `feed` view renders it.
  //  - 'contact' — the ContactBook graph (listContacts / addContact /
  //    setContactTrust / startDm appliesTo + the
  //    `contacts` view).
  //  - 'member'  — circle roster rows (listGroupMembers appliesTo + the
  //    [DM] row button via startDm's `['contact','member']` gate).
  'post',
  'contact',
  'member',
  //  - 'message-request' — a first message from someone not chosen, held beside the book until the person answers
  //    (listMessageRequests / ignoreMessageRequest appliesTo). Canonical in `@onderling/item-types`, own-devices only.
  'message-request',
  //  - 'offering-ask' — a question a circle member put to the person about something they offer, kept beside the
  //    requests with the answer as its state (listOfferingAsks / decideOfferingAsk appliesTo). Own-devices only.
  'offering-ask',
  //  - 'shared-card' — a contact link the person handed out, let on for its first opener only (mint / list / withdraw /
  //    use appliesTo). Canonical in `@onderling/item-types`, own-devices only.
  'shared-card',
];

// The trio that renders on the noticeboard (ask / offer / lend) — used as
// the enum for `postRequest({intent})` and `listOpen({intent})`.
const NOTICEBOARD_INTENTS = ['ask', 'offer', 'lend'];

/** @type {import('@onderling/app-manifest').__types__} */
export const pinboardManifest = {
  app:       'pinboard',
  gateWords:  { en: gateEn, nl: gateNl },
  // The network hosts this app's code reaches: place lookup for a typed location, and Expo's push service
  // for waking a phone. Web-push endpoints come from each subscription, so they are not fixed hosts.
  hosts:     ['nominatim.openstreetmap.org', 'exp.host'],
  itemTypes: ITEM_TYPES,

  // B · Layer 1 — domain (non-atom) verbs: moderation (`report`/`mute`),
  // profile/config (`set`), and circle-graph traversal (`tree`).
  // All other ops map to SDK atoms; the `{atoms:true}` validator enforces it.
  domainVerbs: { report: 'write', mute: 'write', set: 'write', tree: 'read' },

  // B · Layer 1 — DECLARED-AUTHORITATIVE (verb × noun) capability surface (docs/decisions.md 2026-07-02;
  // PLAN-capability-arc §1a). This declaration IS the member-facing capability set — a broad `appliesTo` can no
  // longer mint phantom capabilities (this is what kept the internal itemTypes report/group-rules/rules-accept
  // OUT after the cancelRequest narrowing). Equals the current derived set (inert), now explicit + owned here.
  // Keys ∈ itemTypes; atoms are CANONICAL SDK atoms. NB `group-leave` (leaveGroup=remove) is an awkward-but-real
  // gated capability — to make leaving UNgated instead, reclassify leaveGroup to a domain verb (a curation
  // decision, not done here to stay inert).
  nouns: {
    post:          { atoms: ['add', 'list', 'claim', 'remove'], names: { nl: { one: 'prikbordbericht', other: 'prikbordberichten' }, en: { one: 'noticeboard post', other: 'noticeboard posts' } } },
    ask:           { atoms: ['remove'], names: { nl: { one: 'hulpvraag', other: 'hulpvragen' }, en: { one: 'request for help', other: 'requests for help' } } },
    // an offer or a request in a merged view: newest first; mine when I placed it (still open is the read's own filter)
    offer:         { atoms: ['remove'], presents: { primary: 'open', label: 'title', moment: 'createdAt', order: 'desc', mine: ['createdBy', 'author', 'actor', 'by'] },
      names: { nl: { other: 'aanbod' }, en: { one: 'offer', other: 'offers' } } },
    // a loan: an `offer` of kind `lend`; its ops (`markReturned`, `assignLend`) are gated by these rows (`opNouns`: a
    // declared kind is the op's noun)
    lend:          { atoms: ['complete', 'reassign', 'remove'],
      names: { nl: { one: 'uitlening', other: 'uitleningen' }, en: { one: 'loan', other: 'loans' } } },
    request:       { atoms: ['remove'], presents: { primary: 'open', label: 'title', moment: 'createdAt', order: 'desc', mine: ['createdBy', 'author', 'actor', 'by'] },
      names: { nl: { one: 'vraag', other: 'vragen' }, en: { one: 'request', other: 'requests' } } },
    'group-leave': { atoms: ['remove'], names: { nl: { one: 'vertrek uit de kring', other: 'vertrek uit de kring' }, en: { one: 'leaving the circle', other: 'leaving the circle' } } },
    // No `remove` (retired 2026-09-22): dropping the book row is not deleting a contact — the row is the MemberMap
    // entry every kring roster reads for that person, and the pair roster and its keys stay. Hiding is the act on
    // the alpha surface (`setContactHidden`); the relationship act (leave the pair circle, then drop the row) is a
    // sitting of its own.
    contact:       { atoms: ['add', 'list', 'submit'], names: { nl: { one: 'contact', other: 'contacten' }, en: { one: 'contact', other: 'contacts' } } },
    member:        { atoms: ['add', 'list'], names: { nl: { one: 'lid', other: 'leden' }, en: { one: 'member', other: 'members' } } },
    // a request is held by the door (`add`, self only, internal), listed and answered; never merged into a view
    'message-request': { atoms: ['add', 'list', 'submit', 'remove'], names: { nl: { one: 'berichtverzoek', other: 'berichtverzoeken' }, en: { one: 'message request', other: 'message requests' } } },
    'shared-card':     { atoms: ['add', 'list', 'submit', 'remove'], names: { nl: { one: 'gedeelde contactkaart', other: 'gedeelde contactkaarten' }, en: { one: 'shared contact card', other: 'shared contact cards' } } },
    'offering-ask':    { atoms: ['list', 'submit'], names: { nl: { one: 'vraag over je aanbod', other: 'vragen over je aanbod' }, en: { one: 'question about your offer', other: 'questions about your offers' } } },
  },

  operations: [
    // ── Post + browse ───────────────────────────────────────────────
    {
      id:   'postRequest', visibility: 'authenticated', group: 'compose',
      // `circleScoped` — the op acts on the ACTIVE circle's items: a write gets the circle injected (and
      // its `text` sealed for a sealed circle), a list is filtered to it. Declared here, derived
      // everywhere (`circlePinboardScope.js`); an op that acts on an item without saying so fails a guard.
      circleScoped: true,
      verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      // No `appliesTo.type` — postRequest dispatches across ask/offer/
      // lend based on the `intent` arg, so it spans three types.
      params: [
        // Part G dissolve (2026-06-17) — `text` is the FIRST required
        // param so the `/post <text>` body (the folded-in mock gate uses
        // `body: 'text-only'` / `body: 'flags'`) binds the post text via
        // `_match`.  `intent` is OPTIONAL: the substrate's
        // `intentToCanonicalDraft(a.intent, a.kind)` defaults a missing
        // intent (→ canonical type 'request'), so a bare `/post "milk"`
        // posts without an explicit ask/offer/lend choice — matching the
        // former mockPinboardManifest behaviour the journeys tests pin.
        { name: 'text',   kind: 'string', required: true, ...STR_NONEMPTY },
        // `intent` picks one of {ask, offer, lend}; the skill translates
        // this to canonical {type, kind} via `intentToCanonicalDraft`.
        { name: 'intent', kind: 'enum', of: NOTICEBOARD_INTENTS, required: false },
        // Optional lend-only field (epoch-ms due date).
        { name: 'dueAt',  kind: 'number' },
        // Optional skill tag the post requires/offers (single string;
        // the underlying skill accepts an array via `requiredSkills`
        // but the slash surface is scalar-only — see header).
        { name: 'skill',  kind: 'string' },
      ],
      surfaces: {
        chat:  {
          hint: 'Post an ask, an offer or something to lend (text, intent) to the circle; every member sees it, or only the ones named. dueAt (epoch ms): when a lend comes back.',
          followUps: [
            // demo — same-app follow-up: after posting, suggest viewing
            // the feed.  Folded in from the former mockPinboardManifest.
            { opId: 'listFeed' },
          ],
        },
        // THE "+" (ledger L1665): the board's three posts as the person names them, each its own entry with the intent
        // it fixes; the form asks the words only (the Noticeboard tab keeps its own form, with a picture and a due date)
        attach: {
          group: 'create',
          fields: [{ name: 'text', kind: 'text', labelKey: 'circle.attach.post_text' }],
          presets: [
            { label: 'circle.attach.ask',   args: { intent: 'ask' } },
            { label: 'circle.attach.offer', args: { intent: 'offer' } },
            { label: 'circle.attach.lend',  args: { intent: 'lend' } },
          ],
        },
        // Part G dissolve (2026-06-17) — `/post` is declared in BOTH the
        // real pinboard manifest and the former mock chat-shell reference.
        // Kept the RICHER mock gate (more verbs: EN post/ask/borrow + NL
        // vraag/plaats/leen/bied-aan + dropTrailing) with `body: 'flags'`
        // (so a literal `/post <text>` lands the whole body as the post
        // text, and `--intent=ask` parses as a flag).  PARAM vocab is the
        // REAL skill's (`intent`, enum ask|offer|lend) — the substrate's
        // `intentToCanonicalDraft(a.intent, a.kind)` is the value-map; no
        // shell-side kind→intent bridge needed.  Bare 'share'/'deel'
        // belong to folio.shareFolder (collision), so they're NOT verbs
        // here; the post `intent` flag stays slash/LLM-only.
        slash: {
          command: '/post',
          shape:   '/post <ask|offer|lend> <text>',
          body:    'flags',
          match: {
            body:    'text-only',
            dropTrailing: true,
          },
        },
      },
    },
    {
      id:   'listOpenRequests', visibility: 'authenticated', group: 'data',
      circleScoped: true,
      verb: 'list',
      // listOpen spans the three noticeboard types — no appliesTo.type
      // narrowing (same as postRequest).
      params: [
        // Optional filter — the underlying skill accepts both.
        { name: 'intent', kind: 'enum', of: NOTICEBOARD_INTENTS },
        { name: 'skill',  kind: 'string' },
      ],
      surfaces: {
        chat:  {
          hint:  'List open requests; optional `skill` + `intent` filters.',
          // pinboard's slot in the morning brief. /brief fans
          // across apps that declare `surfaces.chat.brief`; the
          // `pinboard_briefSummary` skill (defined in skills/index.js)
          // returns a count of open posts + the topmost rows.
          brief: { summarySkill: 'pinboard_briefSummary', order: 30, label: 'Circle' },
        },
        slash: {
          // Resolved 2026-05-21 (owner): `/bulletin` (EN — open-source
          // convention).  `/list` would collide with household.listOpen;
          // `/bulletin` is collision-free and the English equivalent of
          // the in-app term "noticeboard"/"buurt".
          //
          // Part C gate audit (folded in from the former mockPinboardManifest
          // at the Part G dissolve, 2026-06-17) — REMOVED the gate `match`:
          // its `body: 'type-only'` mapped against a nonexistent `type`
          // param (this op's enum is `intent`) with no typeAliases — a
          // mis-wired gate.  This is a list op; the literal `/bulletin`
          // slash (+ screen) stays, the NL gate is dropped.
          command: '/bulletin',
          shape:   '/bulletin [ask|offer|lend]',
        },
      },
    },
    {
      id:   'listMyRequests', visibility: 'authenticated', group: 'data',
      circleScoped: true,
      verb: 'list',
      params: [],
      surfaces: {
        chat:  { hint: 'List open requests posted by the calling actor.' },
        slash: {
          // Resolved 2026-05-21 (owner): `/mine` (EN).  Collision-free
          // with household.  NL alias `mijn` kept as a match verb.
          command: '/mine',
          match:   { body: 'none' },
        },
      },
    },

    // ── Negotiate / chat ────────────────────────────────────────────
    {
      id:        'respondToItem', visibility: 'authenticated',
      circleScoped: true,
      verb:      'claim',  // canonical — `respondToItem` soft-claims the post.
      writes: { scope: 'circle', what: 'content' },
      // Part G dissolve (2026-06-17) — the former mock declared this op
      // WITHOUT a slash command but WITH a richer surface: an `appliesTo`
      // gate (so the [Help with] row button surfaces on open feed posts),
      // an NL gate `match` ("help with X" / "ik help X"), a `pickerSource`
      // for label→id resolution, and a required `body` (so [Help with]
      // triggers form-elicitation for the message).  The real manifest
      // declared the `/respond` command.  Merged here: real's `/respond`
      // command KEPT + the mock's gate match + pickerSource + Help-with
      // button folded in.  No command collision (real `/respond`, mock
      // had none).
      appliesTo: { type: 'post', state: ['open'] },
      params: [
        { name: 'itemId', kind: 'string', required: true, ...ID_NONEMPTY,
          pickerSource: { listOp: 'listFeed' } },          // label→id resolution
        { name: 'body',   kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Answer a post (itemId) with a first message (body) in a thread of its own; soft-claims the post.' },
        slash: {
          // `/respond <itemId> <message>` literal shell + the folded-in
          // NL gate.  PARTIAL gate: `arg: 'itemId'` binds the post by
          // label; `body` ("what help?") is then form-elicited.
          command: '/respond',
          shape:   '/respond <itemId> <message>',
          match: {
            body:  'match',
            arg:   'itemId',
          },
        },
        // appliesTo-gated row button on /feed posts.  Click → form
        // prompts for body, then dispatches.
        ui: { control: 'button', labelKey: 'circle.button.pinboard.respondToItem' },
      },
    },
    {
      id:        'cancelRequest', visibility: 'authenticated',
      circleScoped: true,
      verb:      'remove',  // canonical — cancelRequest removes the item.
      writes: { scope: 'circle', what: 'content' },
      // (2026-05-21, narrowed 2026-07-02 for) — cancelRequest spans the
      // user's own POST types (ask/offer/lend + the generic request/post the `mine`
      // section renders as).  It surfaces as `itemActions[]` in each of those sections
      // (renderWeb's rule); without an `appliesTo` it surfaced nowhere and mine.html
      // hard-coded Cancel.  Was `type: '*'` (ALL itemTypes) — but that blasted a phantom
      // `remove` capability onto pinboard's internal/view-shape types (report · group-rules ·
      // rules-accept · group-leave), cluttering the B freedom matrix AND spuriously adding
      // a Cancel button to the read-only privacy section.  Scoped to the real content nouns
      // (same lesson as #79: an over-broad appliesTo mints phantom (verb×noun) capabilities).
      appliesTo: { type: ['request', 'post', 'ask', 'offer', 'lend'] },
      params: [
        { name: 'requestId', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Withdraw one of your own posts (requestId) from the pinboard.' },
        slash: {
          // Resolved 2026-05-21 (owner): `/withdraw` (EN — clearer
          // mental model: "withdraw my post").  `/cancel` is too
          // generic; `/remove` collides with household.
          //
          // Part C cross-app collision resolution (folded in at the Part G
          // dissolve, 2026-06-17 — this op now reaches the circle gate via
          // mockPinboardManifest): the bare `cancel` token is OWNED by
          // calendar.cancelEvent ("cancel event/appointment X"); pinboard
          // DROPS it here (loser-drops-the-bare-token, same as
          // share→folio / accept→calendar).  pinboard keeps `withdraw` +
          // the NL aliases.
          command: '/withdraw',
          match: {
            body:    'match',
            onEmpty: { skillId: 'cancelRequest', args: {} },
          },
        },
        ui: { control: 'button', labelKey: 'circle.button.pinboard.cancelRequest' },
      },
    },

    // ── Lend lifecycle ──────────────────────────────────────────────
    {
      id:        'assignLend', visibility: 'authenticated', group: 'admin',
      // a control the shells paint themselves: the coverage snapshot cannot see it, so the op says where it is
      control: { handBuilt: 'the noticeboard: lend an offered thing to a member (web and phone)' },
      circleScoped: true,
      verb:      'reassign',  // canonical — assigns the borrower.
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'offer', kind: 'lend' },
      params: [
        { name: 'itemId',        kind: 'string', required: true, ...ID_NONEMPTY  },
        { name: 'borrowerWebid', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Lend the thing in a post (itemId) to a borrower (borrowerWebid); the post stays open.' },
        slash: {
          // Collision-free vs household (`/claim` is theirs).  Pinboard-
          // specific verb name.  No `match`: two-arg body.
          //
          // Shell-only by design (2026-05-27 audit close-out): two-arg
          // positional slash → always needsForm at resolveDispatch.
          // The consumer's composer surfaces the form/picker UI; slash
          // bodies are line-oriented and can't bind two positional
          // args cleanly.
          command: '/lend-assign',
          shape:   '/lend-assign <itemId> <borrower-webid>',
        },
      },
    },
    {
      id:        'markReturned', visibility: 'authenticated',
      circleScoped: true,
      verb:      'complete',  // canonical — marks the lend complete.
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: 'offer', kind: 'lend' },
      params: [
        // Part G dissolve (2026-06-17) — `/lend-return` was declared in
        // BOTH manifests.  PARAM is the REAL skill's `requestId` (the
        // former mock declared `itemId` + a realAgent itemId→requestId
        // bridge; that redundant bridge is now REMOVED — the manifest
        // declares the real param directly).  pickerSource carried over
        // from the mock so bare `/lend-return` surfaces a clickable list.
        { name: 'requestId', kind: 'string', required: true, ...ID_NONEMPTY,
          pickerSource: { listOp: 'listFeed' } },
      ],
      surfaces: {
        chat:  { hint: 'Mark the thing lent in a post (requestId) as returned; cancels its return reminder.' },
        // Richer mock gate kept (extra `['mark','returned']` verb +
        // `arg`-bind + `onEmpty`); `arg` re-pointed to the real param
        // `requestId`.  `/lend-return` (EN — domain-prefixed makes it
        // unambiguous in a multi-app host).  `done` collides w/ household.
        slash: {
          command: '/lend-return',
          match: {
            body:    'match',
            arg:     'requestId',
            onEmpty: { skillId: 'markReturned', args: {} },
          },
        },
        ui: { control: 'button', labelKey: 'circle.button.pinboard.markReturned' },
      },
    },

    // ── Groups ──────────────────────────────────────────────────────
    {
      id:   'leaveGroup', visibility: 'authenticated', group: 'admin',
      circleScoped: false,
      verb: 'remove',  // canonical — leaving is a removal of self.
      writes: { scope: 'circle', what: 'keys' },
      appliesTo: { type: 'group-leave' },
      params: [
        { name: 'groupId',     kind: 'string',  required: true, ...ID_NONEMPTY },
        { name: 'deletePosts', kind: 'boolean' },  // default false server-side
      ],
      surfaces: {
        chat:  { hint: 'Leave a circle (groupId) for good: a signed leave and a key change; the waist refuses without confirm: true. deletePosts also removes your open posts.' },
        slash: {
          command: '/leave-group',
          shape:   '/leave-group <groupId> [--delete-posts]',
          // `body: 'flags'` so chat-layer flags (`--confirm=true`,
          // `--delete-posts`) parse into `args.confirm` / `args
          // .deletePosts`.  realAgent.js short-circuits with an
          // 'irreversible' error unless `confirm:true` is also passed
          // (line 951) — without `body: 'flags'` the user can't reach
          // that gate through pure slash.  2026-05-27 slash audit.
          body: 'flags',
        },
      },
    },

    // ── Read-only graph walk ────────────────────────────────────────
    {
      id:   'getItemTree', visibility: 'authenticated', group: 'data',
      circleScoped: false,
      verb: 'tree',  // F-SP1-e: non-canonical.  `list` doesn't fit
                     // (this returns a tree, not a flat list);
                     // `tree` is a domain-natural read-only verb.
      params: [
        { name: 'itemId', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Show a post (itemId) with everything attached to it, reading references to other pods.' },
        slash: {
          // Collision-free.  Read-only.
          //
          // Part C gate audit (folded in from the former mockPinboardManifest
          // at the Part G dissolve, 2026-06-17) — REMOVED the gate `match`:
          // `/tree` is a debug tree-walk, not an NL user command, and the
          // `body: 'match'` dropped the label.  Literal `/tree` stays; the
          // NL gate is dropped (so "tree the item" falls to the LLM).
          command: '/tree',
        },
      },
    },

    // ── Pod session ─────────────────────────────────────────────────
    // adoption (2026-05-21). signOutOfPod disconnects the
    // OIDC session from the user's Solid pod.  No appliesTo — same
    // pattern as listMyRequests (session-scoped, not per-item).
    {
      id:   'signOutOfPod', visibility: 'authenticated',
      verb: 'remove',  // canonical — signing out is removal of session.
      writes: { scope: 'device', what: 'control' },
      params: [],
      surfaces: {
        chat:  { hint: 'Sign out of the current Solid pod session.  Mid-sync state may be dropped; the user can sign back in any time.' },
        slash: {
          // Collision-free with household's /add /list /done /remove
          // /help /task /tasks /claim /register.  Action verb at the
          // session scope.
          //
          // Part C gate audit (folded in from the former mockPinboardManifest
          // at the Part G dissolve, 2026-06-17) — REMOVED the gate `match`:
          // `body: 'reject'` is NOT a valid renderSlash body kind (it
          // throws "unknown body kind" when the circle gate projects every
          // op's match).  Sign-out is a session op, not an NL one-liner.
          // Literal `/sign-out` + the confirm-gated button stay; the NL
          // gate is dropped (so "sign-out" falls to the LLM).
          command: '/sign-out',
        },
        ui: {
          control: 'button',
          label:   'Uitloggen',
          confirm: {
            severity: 'warn',
            message:  'Uitloggen van je pod?  Lopende synchronisatie wordt afgebroken.',
          },
        },
      },
    },

    /* ═══════════════════════════════════════════════════════════════
     * Part G dissolve (2026-06-17) — chat-shell ops folded in from the
     * former `mockPinboardManifest` (apps/basis/src/core/manifests/
     * mockManifests.js), which is now a re-export of THIS manifest.
     * These were the chat-shell's slash/gate surface for the SAME real
     * pinboard skills; co-locating them here makes the one manifest the
     * single source of truth (no mock↔real drift).  Each op's substrate
     * handler is real (110 pinboard skills); the realAgent.js `appOrigin
     * === 'pinboard'` adapter bridges chat vocab → skill vocab where
     * needed (semantic aliases + value/i18n transforms).
     * ═══════════════════════════════════════════════════════════════ */

    // ── Thin ALIASED ops (dispatch via PINBOARD_OP_ALIAS in realAgent.js) ──
    // These carry a DISTINCT slash command from their real target, so
    // they don't double-handle.  Same pattern tasks uses for getMyTasks.
    /**
     * `/feed` → listFeed → (alias) listOpen.  `src/followUps.js` +
     * `circlePinboardScope.SCOPED_LIST_OPS` reference `listFeed` by name,
     * and `adaptPinboardReply` has a `listFeed` reply branch — so this op
     * id is load-bearing and stays as a thin alias of listOpen.
     */
    {
      id:   'listFeed', visibility: 'authenticated', group: 'data',
      circleScoped: true, verb: 'list',
      appliesTo: { type: 'post' },
      params: [],
      surfaces: {
        slash: { command: '/feed' },
        chat:  { reply: 'list', hint: 'list the open posts in your circle (the same answer as listOpenRequests)' },
        // S6.B — the morning brief + /find decls for listFeed
        // are re-attached post-hoc in mockManifests.js (mirrors how the
        // folio brief/search attach there) to keep this file declarative.
      },
    },
    /**
     * `/pinboard-profile` → getPinboardProfile → (alias) getMyProfile.
     * `adaptPinboardReply` keys its profile-record branch on
     * `getPinboardProfile`, so the op id stays.
     */
    {
      id:   'getPinboardProfile', visibility: 'authenticated', group: 'data', verb: 'list',
      params: [],
      surfaces: {
        slash: { command: '/pinboard-profile' },
        chat:  { reply: 'record', hint: 'show your own profile: handle, display name, away or not, place (the same answer as getMyProfile)' },
      },
    },

    // ── DM (button-only alias of basis's startDm) ──────────────
    /**
     * per-row [DM] button on contact + member rows. No
     * substrate dispatch — onButtonTap intercepts + routes to
     * ensureDmThread.  appliesTo gate kept here where 'contact'/'member'
     * itemTypes are declared.
     */
    {
      id:   'startDm', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'device', what: 'content' },   // opens a DM thread on this device
      appliesTo: { type: ['contact', 'member'] },
      params: [{ name: 'webid', kind: 'string', required: true }],
      surfaces: {
        chat: { reply: 'text', hint: 'not served at the waist yet (the phone button opens the conversation): a conversation with one person (webid)' },
        ui:   { control: 'button', labelKey: 'circle.button.pinboard.startDm' },
      },
    },

    // ── Holiday mode (A6) ───────────────────────────────────────
    // setHolidayMode / getHolidayMode are real skills; the realAgent
    // adapter translates the chat-shell {on:'on'|'off'} enum → boolean.
    {
      id:   'setHolidayMode', visibility: 'authenticated', group: 'compose', verb: 'submit',
      writes: { scope: 'circle', what: 'preference' },   // the person's row in this circle's member map
      params: [
        { name: 'on', kind: 'enum', of: ['on', 'off'], required: true },
      ],
      surfaces: {
        slash: { command: '/holiday-mode' },
        chat:  { reply: 'text', hint: 'toggle holiday mode on/off' },
      },
    },
    {
      id:   'getHolidayMode', visibility: 'authenticated', group: 'data', verb: 'list',
      params: [],
      surfaces: {
        slash: { command: '/holiday-status' },
        chat:  { reply: 'record', hint: 'show current holiday-mode state' },
      },
    },

    // ── ContactBook (A4) ────────────────────────────────────────
    // Chat-shell enums are English (EN-first); the realAgent adapter
    // translates EN→NL trust ('known'→'bekend', 'trusted'→'vertrouwd')
    // + `min-trust`→`minTrust` at the boundary.
    {
      id:   'listContacts', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'contact' },
      params: [
        { name: 'min-trust', kind: 'enum', of: ['known', 'trusted'], required: false },
        { name: 'tag',       kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/contacts', body: 'flags' },
        chat:  { reply: 'list', hint: 'list your contacts' },
      },
    },
    {
      id:   'addContact', visibility: 'authenticated', group: 'compose', verb: 'add',
      writes: { scope: 'person', what: 'control' },
      params: [
        { name: 'webid', kind: 'webid',  required: true },
        { name: 'name',  kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/add-contact', body: 'flags' },
        chat:  { reply: 'text', hint: 'add a 1:1 contact by their webid, with a name' },
      },
    },
    {
      id:   'setContactTrust', visibility: 'authenticated', group: 'admin', verb: 'submit',
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'contact' },
      params: [
        { name: 'webid', kind: 'webid', required: true },
        { name: 'level', kind: 'enum', of: ['known', 'trusted', 'none'], required: true },
      ],
      surfaces: {
        slash: { command: '/contact-trust', body: 'flags' },
        chat:  { reply: 'text', hint: 'set the trust level of a contact (webid)' },
      },
    },
    {
      // Hidden, not deleted (L106, Frits 2026-09-19): the row stays — thread, pair roster, keys untouched, their
      // circles untouched — Contacten folds it away, and the contact's next message brings them back. On every
      // device of the person: the mark rides the own-devices carry, the newer change wins.
      id:   'setContactHidden', visibility: 'authenticated', group: 'admin', verb: 'submit',
      writes: { scope: 'person', what: 'preference' },
      appliesTo: { type: 'contact' },
      resolves: [{ field: 'hidden', policy: 'content' }],   // a dropped hide heals on the next carry; the newer `hiddenAt` wins on landing
      params: [
        { name: 'webid',    kind: 'webid',   required: true },
        { name: 'hidden',   kind: 'boolean', required: true },
        // A landing's time (a sibling's newer change); a tap has none. A PREFERENCE, ordered by device clocks: each
        // device stamps its own `Date.now()`, so newest-wins across a person's devices is a wall-clock race (a laptop
        // ten minutes behind can lose its newer unhide). Not enforced, by design — it gets the log's order the day the
        // book becomes an item type (L97's merge); until then the enforceability rule applies: this is a filter on what
        // you see, and the string says so.
        { name: 'hiddenAt', kind: 'number',  required: false },
        // L114: this hide is a DELETE (the caller also leaves the pair circle) — recorded as `deletedAt`, which a
        // return keeps so the thread can say "you had deleted this contact". A landing carries the sibling's time.
        { name: 'deleted',   kind: 'boolean', required: false },
        { name: 'deletedAt', kind: 'number',  required: false },
      ],
      surfaces: {
        slash: { command: '/hide-contact', body: 'flags' },
        chat:  { reply: 'text', hint: 'hide a contact (webid, hidden true), show them again (hidden false), or delete them (deleted true)' },
        ui:    { control: 'button', labelKey: 'circle.button.pinboard.setContactHidden' },
      },
    },
    // ── Requests (Frits 2026-11-12) ──
    // A first message from someone the person did not choose is a REQUEST, held beside the book (never in it) until the
    // person accepts, ignores or blocks it. Requests are per self, on the own-devices store, so they reach every device
    // of the person. Blocking is basis's block set (`mute`, /block).
    {
      id:   'listMessageRequests', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'message-request' },
      params: [
        { name: 'persona', kind: 'string', required: false },
        { name: 'state',   kind: 'enum', of: ['open', 'ignored'], required: false },
      ],
      surfaces: {
        slash: { command: '/requests', body: 'flags' },
        chat:  { reply: 'list', hint: 'list first messages from people you did not choose' },
      },
    },
    {
      // The door's write (the contact channel, when a turn's sender is not known to this self): never typed, never a
      // button, self only. Refused with its reason when it cannot be held (no card on a new request, a card naming
      // someone else, a file, a turn larger than the bound).
      id:   'holdMessageRequest', visibility: 'private', verb: 'add',
      circleScoped: false,   // a person's own request, never a circle's
      writes: { scope: 'person', what: 'content' },
      appliesTo: { type: 'message-request' },
      resolves: [{ field: 'turns', policy: 'content' }],   // the held turns merge by union between the person's devices
      params: [
        { name: 'from',      kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'messageId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'ts',        kind: 'number', required: true },
        { name: 'text',      kind: 'string', required: false },
        { name: 'card',      kind: 'string', required: false },
        { name: 'file',      kind: 'boolean', required: false },
        { name: 'persona',   kind: 'string', required: false },
        { name: 'memberName', kind: 'string', required: false },   // a co-member never answered: held without a card
        { name: 'refused',   kind: 'string', required: false },    // the door's fallback after a refusal: held anyway
      ],
      surfaces: { internal: true },
    },
    {
      // Accept: the held card into the book (as a scanned card), the request goes, the held turns are returned. The thread
      // is the contact channel's, so a person's accept goes through basis's shared `acceptMessageRequest`, which puts the
      // turns there; the Contacten section's button is that function. Not typed: a typed accept would drop the turns.
      id:   'acceptMessageRequest', visibility: 'authenticated', group: 'admin', verb: 'submit',
      circleScoped: false,
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'message-request' },
      resolves: [{ field: 'contact', policy: 'content' }],
      params: [
        { name: 'from',         kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'persona',      kind: 'string', required: false },
        { name: 'revealPreset', kind: 'enum', of: ['handle', 'profile', 'full'], required: false },
      ],
      surfaces: { internal: true },
    },
    {
      // A request goes without becoming a contact: the block act (the sender onto this device's block list, the request
      // off every device of the person). Not typed: blocking from a request is the Contacten section's button.
      id:   'removeMessageRequest', visibility: 'authenticated', verb: 'remove',
      circleScoped: false,
      writes: { scope: 'person', what: 'content' },
      appliesTo: { type: 'message-request' },
      params: [
        { name: 'from',    kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'persona', kind: 'string', required: false },
      ],
      surfaces: { internal: true },
    },
    {
      id:   'ignoreMessageRequest', visibility: 'authenticated', group: 'admin', verb: 'submit',
      writes: { scope: 'person', what: 'preference' },
      appliesTo: { type: 'message-request' },
      resolves: [{ field: 'state', policy: 'content' }],   // the newer write wins between the person's devices; a later turn keeps the mark
      params: [
        { name: 'from',    kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'persona', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/ignore-request', body: 'flags' },
        chat:  { reply: 'text', hint: 'ignore a first message (from whom): it stays and can still be accepted' },
      },
    },
    // ── Questions about what the person offers ──
    // A member of one of the person's circles asks about an offering shown there. One row per question on the person's
    // OWN store (never the circle's: that syncs to every member), with accept, answer and decline as state on the row.
    // These two ops read and answer the rows. A question arrives as a field on a private turn and an accept or an answer
    // goes back as one (basis, `offeringAskTurn.js`); a decline tells the asker nothing.
    {
      id:   'listOfferingAsks', visibility: 'authenticated', group: 'data', verb: 'list',
      circleScoped: false,   // the person's own questions, never a circle's
      appliesTo: { type: 'offering-ask' },
      params: [
        { name: 'persona', kind: 'string', required: false },
        { name: 'state',   kind: 'enum', of: ['open', 'accepted', 'answered', 'declined'], required: false },
      ],
      surfaces: {
        slash: { command: '/questions', body: 'flags' },
        chat:  { reply: 'list', hint: 'list the questions people asked about what you offer' },
      },
    },
    {
      id:   'decideOfferingAsk', visibility: 'authenticated', group: 'admin', verb: 'submit',
      circleScoped: false,
      writes: { scope: 'person', what: 'control' },   // an accept or an answer reaches who asked: the person's own act, never the assistant's
      appliesTo: { type: 'offering-ask' },
      resolves: [{ field: 'state', policy: 'content' }],   // the newer answer wins between the person's devices
      params: [
        { name: 'id',      kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'verdict', kind: 'enum', of: ['accept', 'answer', 'decline-told', 'decline'], required: true },
        { name: 'text',    kind: 'string', required: false },
        { name: 'persona', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/answer-question', body: 'flags' },
        chat:  { reply: 'text', hint: 'give your verdict (accept, answer, decline-told or decline quietly) on a question (id) about what you offer' },
      },
    },
    // ── Shared contact links (Frits 2026-11-12) ──
    // Every "Share my contact" makes a NEW link for the persona shared as: its first opener is let on as if chosen (a
    // thread, the card held, no book row until the person answers); anyone after is a request. Used once, valid 30 days,
    // at most 20 unused per persona. Rows on the own-devices store, so every device of the person knows them.
    {
      // The share screen's write, once per showing: never typed (a typed link would be a link nobody sees the state of).
      id:   'mintSharedCard', visibility: 'authenticated', verb: 'add',
      circleScoped: false,
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'shared-card' },
      resolves: [{ field: 'token', policy: 'content' }],   // a new row per link: nothing to merge but its use (the claim)
      params: [{ name: 'persona', kind: 'string', required: false }],
      surfaces: { internal: true },
    },
    {
      id:   'listSharedCards', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'shared-card' },
      params: [{ name: 'persona', kind: 'string', required: false }],
      surfaces: {
        slash: { command: '/shared-links', body: 'flags' },
        chat:  { reply: 'list', hint: 'list the contact links you shared: not used yet, or used on which day' },
      },
    },
    {
      id:   'withdrawSharedCard', visibility: 'authenticated', group: 'admin', verb: 'remove',
      circleScoped: false,
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'shared-card' },
      params: [
        { name: 'token',   kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'persona', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/withdraw-link', body: 'flags' },
        chat:  { reply: 'text', hint: 'withdraw a contact link you shared (token): whoever opens it later lands in requests' },
      },
    },
    {
      // The opener's side: the token a contact row kept (it came from a shared link) left with the first turn to them.
      id:   'clearContactLinkToken', visibility: 'private', verb: 'submit',
      circleScoped: false,
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'contact' },
      resolves: [{ field: 'linkToken', policy: 'content' }],
      params: [{ name: 'webid', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: { internal: true },
    },
    {
      // The door's write (the contact channel, a first turn carrying a token): never typed, self only. The use is a
      // first-wins claim between the person's devices.
      id:   'useSharedCard', visibility: 'private', verb: 'submit',
      circleScoped: false,
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'shared-card' },
      resolves: [{ field: 'assignee', policy: 'claim' }],
      params: [
        { name: 'token',   kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'by',      kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'card',    kind: 'string', required: false },   // the card the opener's turn carried: names their thread
        { name: 'persona', kind: 'string', required: false },
      ],
      surfaces: { internal: true },
    },
    {
      // WHAT A CONTACT SEES OF YOU (L125, Frits 2026-09-24): the persona whose release their pair roster carries, and
      // the level it discloses to them. The lens, not a second you — one identity runs (L123). Changed on the thread
      // header; the row travels to the person's other devices and the newer `personaAt` wins, like `hiddenAt`. The
      // release itself is said on the pair circle by the device where the change was made (`contactLens.js`).
      id:   'setContactPersona', visibility: 'authenticated', group: 'admin', verb: 'submit',
      writes: { scope: 'person', what: 'control' },
      appliesTo: { type: 'contact' },
      resolves: [{ field: 'persona', policy: 'content' }],
      params: [
        { name: 'webid',        kind: 'webid',  required: true },
        { name: 'persona',      kind: 'string', required: true },
        { name: 'revealPreset', kind: 'enum', of: ['handle', 'profile', 'full'], required: false },
        // A landing's time (a sibling's newer change); a tap has none. The same device-clock preference `hiddenAt` states.
        { name: 'personaAt',    kind: 'number', required: false },
      ],
      surfaces: {
        slash: { command: '/contact-persona', body: 'flags' },
        chat:  { reply: 'text', hint: 'change which persona a contact (webid) sees you as, and how much it discloses to them' },
        // the thread header paints the everyday control (both shells); the page is the generic door every op has
        ui:    { control: 'page', labelKey: 'circle.button.pinboard.setContactPersona' },
      },
    },
    {
      // A contact's CURRENT person key: taken on first sight (the card), else verified as a chain of links from the
      // version already on record. Reached by the card scan and by the person-key chain lane — no surface of its own.
      id:   'setContactPersonKey', visibility: 'authenticated', group: 'data', verb: 'submit',
      writes: { scope: 'person', what: 'keys' },
      appliesTo: { type: 'contact' },
      // Versions are monotonic and chain-verified at the receiver — two of my devices converge on the highest version
      // the chain reaches; content, not a claim.
      resolves: [{ field: 'personKey', policy: 'content' }],
      params: [
        { name: 'webid',     kind: 'webid',  required: true },
        { name: 'personKey', kind: 'object', required: true },
        { name: 'links',     kind: 'object', required: false },
      ],
      surfaces: {
        chat: { reply: 'text', hint: "record the current person key (personKey) of a contact (webid), from their card or a verified chain" },
        ui:   { control: 'page' },   // reached from the contact page's card scan, as the address announcement is
      },
    },
    {
      id:   'getContactShareQr', visibility: 'authenticated', group: 'data', verb: 'list',
      params: [
        { name: 'trust', kind: 'enum', of: ['known', 'trusted'], required: false },
        // The card carries the sharer's PRIMARY relay by default; every EXTRA relay this device is on
        // goes on the card only when named here (comma-separated urls) — off by default, per relay.
        { name: 'extra-relays', kind: 'string', required: false },
        // WHICH OF YOU the card introduces: a persona's id — its own key, address, person key and relays; absent = the default
        { name: 'persona', kind: 'string', required: false },
        // THE ROUTES THE CARD KEEPS (comma list of relay · nkn; absent = every route it has): a person sharing leaves a
        // route off, and at least one stays (a card naming none is refused)
        { name: 'routes', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/share-my-contact', body: 'flags' },
        chat:  { reply: 'record', hint: 'show your contact-share payload (paste into a QR generator)' },
      },
    },

    // ── Cluster C wizards — customRenderer ──
    {
      id:   'conflictDisputeWizard', visibility: 'authenticated',
      circleScoped: false, verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      // per-bubble action on pinboard posts. Slash kept for
      // general-dispute (no postId) + LLM tool-call surface.
      appliesTo: { type: 'post', state: ['open'] },
      params: [
        { name: 'postId', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/dispute', body: 'flags' },
        chat:  { hint: 'raise a conflict-resolution dispute in your circle' },
        page:  { kind: 'side-panel', title: 'Raise a dispute' },
        ui:    { control: 'button', labelKey: 'circle.button.pinboard.conflictDisputeWizard' },
      },
    },
    {
      id:   'postAudienceWizard', visibility: 'authenticated',
      circleScoped: false, verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'text', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/post-audience', body: 'flags' },
        chat:  { hint: 'post with audience targeting (trust + tags + distance)' },
        page:  { kind: 'side-panel', title: 'Post with audience' },
      },
    },
    {
      id:   'createGroupWizard', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      params: [],
      surfaces: {
        slash: { command: '/create-group' },
        chat:  { hint: 'open the create-circle screen: name the circle and get its invite' },
        page:  { kind: 'side-panel', title: 'Create circle' },
      },
    },
    {
      id:   'joinGroupWizard', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'invite', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/join-group' },
        chat:  { hint: 'join a circle with an invite: open the screen that shows its rules and asks your name' },
        page:  { kind: 'side-panel', title: 'Join circle' },
      },
    },

    // ── Circle / group surface (B1 B2) ───────────────────────────
    // V0: single-circle info per agent instance.  realAgent.js
    // auto-injects the configured groupId + synthesizes getCurrentGroup.
    {
      id:   'getCurrentGroup', visibility: 'authenticated', group: 'data', verb: 'list',
      params: [],
      surfaces: {
        slash: { command: '/groups' },
        chat:  { reply: 'record', hint: 'one-circle era: the circle this device was set to, not the circle that is open; prefer listMyCircles' },
      },
    },
    {
      id:   'listGroupMembers', visibility: 'authenticated', group: 'data', verb: 'list',
      appliesTo: { type: 'member' },
      params: [
        // Internal (the rails' binding verifiers): fold the roster from the TRAIL + display cache
        // only, skipping the signed-statement fold — the read the verifiers need, made explicit so
        // verifying a statement never recurses through the very fold that verifies statements.
        { name: 'spineless', kind: 'boolean' },
      ],
      surfaces: {
        slash: { command: '/group-members' },
        chat:  { reply: 'list', hint: 'list members of your circle' },
      },
    },
    {
      // Before a write into a circle: has this device's person (the selves named, else the caller) left it, or been
      // removed? 'left' / 'removed' / null, the circle list's own reading for one circle. Plumbing for the outer waist's
      // check, no person-facing door.
      id:   'myCircleExit', visibility: 'private', group: 'data', verb: 'list',
      params: [
        { name: 'selves', kind: 'object', required: false },   // a list of this device's own member refs
      ],
      surfaces: { internal: true },
    },
    {
      // Asked again on every recompute of a key change that adds someone: is the member still in, after the admission the
      // change follows (`after`: the join statement's hash; absent: their last folded join)? 'in' / 'out' / null when it
      // cannot be placed in the membership lane's causal order. Plumbing for the key router, no person-facing door; NOT
      // `appliesTo: member` (that is the roster's list, `listGroupMembers`, which a capability ask must keep resolving to).
      id:   'memberStatus', visibility: 'private', group: 'data', verb: 'list',
      params: [
        { name: 'webid', kind: 'string', required: true },
        { name: 'after', kind: 'string', required: false },
      ],
      surfaces: { internal: true },
    },
    {
      id:   'getGroupRules', visibility: 'authenticated', group: 'data', verb: 'list',
      params: [],
      surfaces: {
        slash: { command: '/group-rules' },
        chat:  { reply: 'record', hint: 'show your circle\'s rules' },
      },
    },
    {
      // Re-accept the circle's current rules version after a rules change (the member's own signed
      // `rules-accept` on the membership spine). Voluntary: an older acceptance stays valid, visibly
      // stale — the shells offer this from the stale-rules banner, so no slash surface is invented.
      id:   'acceptGroupRules', visibility: 'authenticated',
      circleScoped: false, verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      // A member's acceptance is SELF-ONLY (the fold ignores anyone else's statement about them) and
      // versions are monotonic, so two of their own devices converge on the causally-later acceptance —
      // content, not a claim: nobody races for exclusive ownership of someone's own consent.
      resolves: [{ field: 'rulesAccepted', policy: 'content' }],
      params: [{ name: 'groupId', kind: 'string', required: true }],
      surfaces: { chat: { hint: 'Accept the current rules version of a circle (groupId).' }, ui: { control: 'button' } },
    },

    // ── What you offer ──────────────────────────────────────────────
    // The per-person offering WRITERS (set/add/remove) retired 2026-10-15: offerings are persona drivers
    // (`agents:setProfileDriver`, kind 'offering'), set in the person's own editor; the reads below stay (the
    // one-time offerings/availability migrations lift an older roster list into the drivers).
    // Declared 2026-08-19. These have had handlers all along and the shells have been calling them;
    // nothing declared them, so the manifest was not the contract it is supposed to be (invariant 4)
    // and a typo'd op id resolved to silence. Params are derived from the handlers, not invented.
    // Surfaces are deliberately empty where the shells reach these through their own screens: an op
    // with a screen does not need a slash command invented for it.
    {
      id:   'listMyOfferings', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: { chat: { hint: 'List what this person currently offers.' } , ui: { control: 'page' } },
    },
    {
      id:   'listOfferingCategories', visibility: 'authenticated', verb: 'list',
      // The offering taxonomy with localised labels; `lang` picks the label set.
      params: [{ name: 'lang', kind: 'string' }],
      surfaces: { ui: { control: 'page' } },
    },

    // ── Where you are ───────────────────────────────────────────────
    // Coarse by design: a circle knows roughly where you are, not precisely. `geocode` turns a typed
    // place into coordinates without storing anything — it is the lookup, not the setting.
    {
      id:   'setMyLocation', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'control' },   // the person's row in this circle's member map
      // One value, so the newest wins. A location is content, not a claim: two devices setting it
      // concurrently is a person moving, not a contest, and either answer is defensible.
      resolves: [{ field: 'location', policy: 'content' }],
      params: [
        { name: 'lat',   kind: 'number', required: true },
        { name: 'lon',   kind: 'number', required: true },
        { name: 'label', kind: 'string' },
      ],
      surfaces: { chat: { hint: "Set this person's coarse place by its name (label, needed); lat and lon are declared but not read." } , ui: { control: 'button' } },
    },
    {
      id:   'clearMyLocation', visibility: 'authenticated', verb: 'remove',
      writes: { scope: 'circle', what: 'control' },   // the person's row in this circle's member map
      params: [],
      surfaces: { chat: { hint: "Remove this person's stored location entirely." } , ui: { control: 'button' } },
    },
    {
      id:   'getMyLocation', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: { chat: { hint: "Show this person's stored coarse location, if any." } , ui: { control: 'page' } },
    },
    {
      id:   'geocode', visibility: 'authenticated', verb: 'list',
      params: [{ name: 'query', kind: 'string', required: true }],
      surfaces: { chat: { hint: 'Turn a typed place name (query) into coordinates with OpenStreetMap Nominatim: the name leaves the device, nothing is stored.' } , ui: { control: 'button' } },
    },
    {
      id:   'getDataLocation', visibility: 'authenticated', verb: 'list',
      // Not a place in the world — WHERE THIS PERSON'S BYTES REST (pod vs device). It sits in this
      // group only because the word collides; it answers the my-data screen's "where is my stuff".
      params: [],
      surfaces: { chat: { hint: "Where this person's data actually rests (their pod, or this device) — not a place in the world." } , ui: { control: 'page' } },
    },

    // ── Who you are in your circles ───────────────────────────────────
    // A person has ONE handle: setMyHandle writes one name, used in every circle they are in, and refuses it
    // when a bot in any of those circles has that name. listMyHandles lists the circles it is joined under.
    {
      id:   'setMyHandle', visibility: 'authenticated', verb: 'set',
      writes: { scope: 'circle', what: 'preference' },
      params: [{ name: 'handle', kind: 'string', required: true, ...STR_NONEMPTY }],
      surfaces: {
        chat: { hint: 'Set the name (handle) this person goes by in all their circles; refused when it is not a valid handle or when a bot in one of them has that name.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'setMyDisplayName', visibility: 'authenticated', verb: 'set',
      writes: { scope: 'circle', what: 'preference' },   // the person's row in this circle's member map
      params: [{ name: 'displayName', kind: 'string', required: true, ...STR_NONEMPTY }],
      surfaces: {
        chat: { hint: 'Set the full or real name (displayName) of this person, shown only to those they let see it.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'listMyHandles', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: {
        chat: { hint: 'List the names this person has joined circles under.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'getMyProfile', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: {
        chat: { hint: "This person's own profile: handle, display name, away or not, place." },
        ui:   { control: 'page' },
      },
    },

    // ── Waking a device ─────────────────────────────────────────────
    // Registration only. WHETHER something may wake you is the recipient's own attention setting,
    // enforced on the device and at the relay; holding a token buys no right to interrupt.
    {
      id:   'subscribeWebPush', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'device', what: 'preference' },
      params: [{ name: 'subscription', kind: 'object', required: true }],
      resolves: [{ field: 'subscription', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Register a web-push subscription for this device.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'unsubscribeWebPush', visibility: 'authenticated', verb: 'remove',
      writes: { scope: 'device', what: 'preference' },
      params: [{ name: 'endpoint', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        chat: { hint: 'Remove a web-push subscription by endpoint.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'subscribeExpoPush', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'device', what: 'preference' },
      params: [{ name: 'token', kind: 'string', required: true, ...ID_NONEMPTY }],
      resolves: [{ field: 'token', policy: 'content' }],
      surfaces: {
        chat: { hint: "Register this device's Expo push token (the mobile twin of subscribeWebPush)." },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'unsubscribeExpoPush', visibility: 'authenticated', verb: 'remove',
      writes: { scope: 'device', what: 'preference' },
      params: [{ name: 'token', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        chat: { hint: "Remove this device's Expo push token." },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'getVapidPublicKey', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: {
        chat: { hint: "The relay's VAPID public key, which a browser needs before it can subscribe." },
        ui:   { control: 'page' },
      },
    },

    // ── Where the bytes rest ────────────────────────────────────────
    // The pod is a SHAPE, not a place — a contract any dumb medium can hold, and always ciphertext.
    // These ops say where a circle's bytes rest and let a person carry them off; none of them can
    // read anything, because the medium never holds plaintext.
    {
      id:   'getCircleStoragePolicy', visibility: 'authenticated',
      circleScoped: false, verb: 'list',
      params: [{ name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        chat: { hint: 'Where the data of a circle (groupId) rests, and under which storage policy.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'setCircleStoragePolicy', visibility: 'authenticated',
      circleScoped: false, verb: 'set',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'groupId',       kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'storagePolicy', kind: 'string', required: true, ...STR_NONEMPTY },
        { name: 'groupPodUri',   kind: 'string' },
      ],
      resolves: [{ field: 'storagePolicy', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Admin only: set where the data of a circle (groupId) rests (storagePolicy). It writes the policy only and cannot go back to no pod.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'podSignInStatus', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: {
        chat: { hint: 'Whether this person is signed in to a Solid pod, read-only.' },
        ui:   { control: 'page' },
      },
    },

    // ── Reading a circle back ───────────────────────────────────────
    // The catch-up reads. Each is scoped to ONE circle on purpose: you fetch the circle you are in,
    // never a cross-circle view, because a cross-circle read is exactly the re-linking the design refuses.
    {
      id:   'listMyCircles', visibility: 'authenticated', verb: 'list',
      params: [],
      surfaces: {
        chat: { hint: 'The circles this person has joined.' },
        ui:   { control: 'page' },
      },
    },
    {
      // closing a circle an admin removed you from: forgets what this device held of it (refused for one you are in)
      id:   'dismissRemovedCircle', visibility: 'private', verb: 'remove',
      writes: { scope: 'device', what: 'keys' },   // this device's copy only: nothing reaches a member
      circleScoped: false,
      params: [{ name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        chat: { hint: 'Close a circle (groupId) you were removed from; what this device held of it is forgotten.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'listCirclePostsSince', visibility: 'authenticated', verb: 'list',
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'sinceMs', kind: 'number' },
      ],
      surfaces: {
        ui:   { control: 'page' },
      },
    },
    {
      id:   'getLatestPostAddedAt', visibility: 'authenticated', verb: 'list',
      // The cheap "is there anything new" probe — a timestamp, so a poll costs one number rather than a feed.
      params: [{ name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        ui:   { control: 'page' },
      },
    },
    {
      id:   'listConsentingPeers', visibility: 'authenticated', verb: 'list',
      // Who in this circle has agreed to be reachable for this purpose. Consent is the filter, not
      // membership: being in a circle is not by itself permission to be contacted.
      params: [{ name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        ui:   { control: 'page' },
      },
    },
    {
      id:   'getPrivacyNotice', visibility: 'authenticated', verb: 'list',
      params: [{ name: 'lang', kind: 'string' }],
      surfaces: {
        chat: { hint: 'The privacy notice text, in the requested language.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'getMetrics', visibility: 'authenticated', verb: 'list',
      // LOCAL counters only — this device's own tallies. Nothing is reported anywhere.
      params: [],
      surfaces: {
        chat: { hint: "This device's own local counters. Nothing here is sent anywhere." },
        ui:   { control: 'page' },
      },
    },

    // ── Joining, leaving, being removed ─────────────────────────────
    // Membership is the SPINE: signed statements every member folds for themselves, not an admin's table.
    // Five of these ops are thin wrappers whose state logic now lives in `@onderling/circles` (the §8c
    // migration, landed); pinboard keeps the key-custody seam (`grantKey`/`revokeKey`) and injects it. The
    // params below are the SUBSTRATE's contract for those — read from circles, not guessed from the wrapper.
    {
      id:   'createGroupV2', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      // Logic: @onderling/circles circleCreate.js. The circle's id is not asked: the agent mints it in this act from the
      // facts of the creation, for the persona named (the default without one), and answers it as `groupId`.
      params: [
        { name: 'groupId',               kind: 'string', ...ID_NONEMPTY },
        { name: 'personaId',             kind: 'string' },
        { name: 'name',                  kind: 'string' },
        { name: 'rules',                 kind: 'object' },
        { name: 'storagePolicy',         kind: 'string' },
        { name: 'groupPodUri',           kind: 'string' },
        { name: 'inviteExpiresInHours',  kind: 'number' },
        { name: 'inviteMaxRedemptions',  kind: 'number' },
        { name: 'keyRotationMode',       kind: 'string' },
        { name: 'rotationDays',          kind: 'number' },
      ],
      resolves: [{ field: 'membership', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Make a circle you administer directly, from a name and rules, with its storage policy and invite ceiling.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'redeemMembershipCode', visibility: 'authenticated', verb: 'submit',
      writes: { scope: 'circle', what: 'control' },
      // Logic: @onderling/circles circleMembershipWriters.js. The joiner presents their own per-circle
      // address WITH its proof; an unproven address is dropped at the substrate, never recorded.
      params: [
        { name: 'groupId',             kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'code',                kind: 'string', required: true, ...STR_NONEMPTY },
        { name: 'circleAddress',       kind: 'string' },
        { name: 'circleAddressProof',  kind: 'object' },
      ],
      resolves: [{ field: 'membership', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Machinery: redeem a code for a circle (groupId) that this device itself holds; to join with an invite use joinGroupWizard.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'verifyMembershipCodeForPeer', visibility: 'authenticated', verb: 'confirm',
      writes: { scope: 'circle', what: 'control' },
      // Logic: @onderling/circles. The ADMIN half of the peer-bridge join: when a joiner cannot redeem
      // locally, the admin verifies and answers with a statement the joiner mirrors.
      params: [
        { name: 'groupId',             kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'code',                kind: 'string', required: true, ...STR_NONEMPTY },
        { name: 'requesterWebid',      kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'circleAddress',       kind: 'string' },
        { name: 'circleAddressProof',  kind: 'object' },
        // asked over NKN: admit only into a circle whose shared pod reaches the joiner afterwards
        { name: 'mustKeepSharedPod',   kind: 'boolean' },
        // a refusal the admin's handler decided (a pair that holds two already), said after "no code here"
        { name: 'refuseWith',          kind: 'string' },
      ],
      resolves: [{ field: 'membership', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Machinery, the admin side of a peer-bridged join: check the code of a joiner (requesterWebid) for a circle (groupId) and let them in.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'recordRemoteRedemption', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      // The JOINER's local mirror of an admin-confirmed join. Carries both sides' per-circle addresses with
      // their proofs, so the joiner can reach the admin afterwards even with address-fallback off.
      params: [
        { name: 'groupId',                        kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'code',                           kind: 'string' },
        { name: 'codeId',                         kind: 'string' },
        { name: 'confirmedBy',                    kind: 'string' },
        { name: 'confirmedByCircleAddress',       kind: 'string' },
        { name: 'confirmedByCircleAddressProof',  kind: 'object' },
        { name: 'circleAddress',                  kind: 'string' },
        { name: 'circleAddressProof',             kind: 'object' },
        { name: 'peerDisplay',                    kind: 'string' },
        { name: 'expiresAt',                      kind: 'number' },
        { name: 'rules',                          kind: 'object' },
      ],
      resolves: [{ field: 'membership', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Record a join to a circle (groupId), with its code, that an admin confirmed over the peer bridge (the joiner\u2019s own mirror).' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'acknowledgeCaretaker', visibility: 'authenticated', verb: 'update',
      writes: { scope: 'circle', what: 'control' },
      // The caretaker signs for the appointment nobody made. When the last admin leaves, the roster
      // fold appoints a successor — derived, so that every device reaches it alone and offline, and
      // therefore silently: nothing recorded that it happened. This is the record.
      //
      // It grants nothing. The fold admits the statement only where it derived the same appointment
      // with the same seed, by which time the signer is already an admin. What it adds is that the
      // circle can see the new custodian KNOWS — an appointment nobody has acknowledged is a circle
      // whose custodian may not have noticed they have it.
      //
      // No `role` or seed parameter on purpose: a caller that could name the appointment it signs
      // for would be choosing one. The device reads the one its own fold reached.
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      // The acknowledgement rides the membership SPINE, like the role change it accompanies: two
      // conflicting statements from one author are a fork-proof, and every device must fold the same
      // answer to "does the person running this circle know that they are".
      resolves: [{ field: 'adminViaAcknowledged', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Confirm that you have seen that a circle (groupId) is now yours to run.' },
        // A BUTTON, on the notice that tells them. The alternative — the device signing the moment it
        // renders the line — would make "acknowledged" mean "a screen was drawn", and the whole value
        // of the signature is that the circle can see the new custodian KNOWS. So it stays a person's
        // act; until they take it the notice keeps saying so, which for "a circle became yours" is
        // the right kind of persistence rather than nagging.
        ui:   { control: 'button' },
      },
    },
    {
      id:   'setMemberRole', visibility: 'authenticated', verb: 'update',
      writes: { scope: 'circle', what: 'control' },
      // Promote a member to admin, or demote an admin back to member. The producer for the
      // membership lane's `role` statement kind, which was declared with nothing writing it.
      //
      // The op's own check is the caller's convenience; the BINDING gate is the roster fold, which
      // re-derives on every device whether the author was an admin at that point in the causal
      // chain — so a client that skips the check emits a statement everyone else refuses. The fold
      // also answers a step-down that would empty the admin set by HANDING OVER — appointing a
      // caretaker from whoever is left — rather than by refusing it: a circle with members always
      // has someone who can run it, and a refusal only made the gentler exit the one that failed.
      params: [
        { name: 'groupId',      kind: 'string', required: true, ...ID_NONEMPTY  },
        { name: 'memberWebid',  kind: 'string', required: true, ...STR_NONEMPTY },
        { name: 'role',         kind: 'enum', of: ['admin', 'member'], required: true },
        // the decision that enacted it (governance): its proposal and the settings version held (the receiver gate)
        { name: 'proposalId',    kind: 'string', required: false },
        { name: 'policyVersion', kind: 'number', required: false },
      ],
      // A role is a SPINE fact: equivocation is an attack (two conflicting promotions from one
      // author are a fork-proof), and every device must fold the same answer to who runs the circle.
      resolves: [{ field: 'role', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Admin-only: give a member (memberWebid) of a circle (groupId) the role admin, or member again.' },
        // A BUTTON on the member roster, and a confirm before it runs. The confirm was declared alone
        // for a while, which is a declaration of how to ASK before doing something nobody could do:
        // with no control and no slash command, the only way a person could reach this op at all was
        // to ask the assistant for it in words. Handing someone authority over a circle is
        // consequential and easy to do by accident from a list — hence the same confirm gate the
        // task-scoped grant carries, now in front of a control that exists.
        ui:   { control: 'button', confirm: { severity: 'warn' } },
      },
    },
    {
      id:   'removeMember', visibility: 'authenticated', verb: 'remove',
      writes: { scope: 'circle', what: 'control' },
      // Logic: @onderling/circles. Admin-only, and NOT just a roster edit — it forces a key rotation and
      // reseal, so a removed member cannot read what comes next. The island guarantee.
      params: [
        { name: 'groupId',         kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'memberWebid',     kind: 'string' },
        { name: 'memberStableId',  kind: 'string' },
        { name: 'reason',          kind: 'string' },
        { name: 'policy',          kind: 'object' },
        // the decision that enacted it (governance): its proposal and the settings version held (the receiver gate)
        { name: 'proposalId',    kind: 'string', required: false },
        { name: 'policyVersion', kind: 'number', required: false },
      ],
      surfaces: {
        chat: { hint: 'Admin-only: remove a member (memberWebid or memberStableId) from a circle (groupId); they are told, and the key is rotated and resealed.' },
        // a confirm before it runs, as making someone an admin has: a removal rotates the circle's key and cannot be
        // taken back from the list it was tapped in (the walk removed a member with one tap, 2026-11-05)
        ui:   { control: 'button', confirm: { severity: 'warn' } },
      },
    },
    {
      id:   'listGroupRoster', visibility: 'authenticated', verb: 'list',
      // Logic: @onderling/circles listCircleRoster — including the foreign-caller gate, so a non-member
      // asking for a roster is refused at the substrate rather than by the caller remembering to check.
      params: [{ name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY }],
      surfaces: {
        chat: { hint: 'Machinery: the addresses of the members of a circle (groupId), for sending to them. Refused for a caller who is not in it.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'getCurrentMembershipCode', visibility: 'authenticated', verb: 'get',
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        // one invite's code: what became of it (open · superseded · used · expired), admin-only
        { name: 'code',    kind: 'string' },
      ],
      surfaces: {
        chat: { hint: 'The current invite code of a circle (groupId): for its admin, or for members where the rules allow.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'rotateMyGroupCode', visibility: 'authenticated', verb: 'revoke',
      writes: { scope: 'circle', what: 'control' },
      // Rotating INVALIDATES the old code — that is the point, and why it is `revoke` rather than `update`.
      params: [
        { name: 'groupId',               kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'inviteExpiresInHours',  kind: 'number' },
        { name: 'maxRedemptions',        kind: 'number' },
      ],
      resolves: [{ field: 'code', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Admin only: issue a fresh membership code for a circle (groupId) and invalidate the previous one.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'editGroupRules', visibility: 'authenticated', verb: 'update',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'rules',   kind: 'object', required: true },
        // the proposal that decided this change, where the circle's rule asked for one (governance enact passes it)
        { name: 'proposalId', kind: 'string', required: false },
        // the settings version the author held: every receiver judges this change by that version's rule
        { name: 'policyVersion', kind: 'number', required: false },
      ],
      resolves: [{ field: 'rules', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Admin only: replace the rules document of a circle (groupId); every member gets the new version.' },
        ui:   { control: 'page' },
      },
    },
    {
      // The rules-update rider's RECEIVE half: land a peer-carried rules doc as the local mirror
      // head (idempotent by version; the statement's admin authority is verified at the caller).
      id:   'recordGroupRulesUpdate', visibility: 'authenticated', verb: 'update',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'groupId',   kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'rules',     kind: 'object', required: true },
        { name: 'version',   kind: 'number', required: true },
        { name: 'updatedBy', kind: 'string', required: false },
      ],
      resolves: [{ field: 'rules', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Plumbing: record a peer-carried rules update (groupId, version) locally (not user-invoked).' },
        ui:   { control: 'none' },
      },
    },
    {
      // The roster-seed rider's local write (pod-less enroll S1): land sibling-served trail rows
      // id-preserved so the roster projection has a head on a trail-less device. Device-set
      // authority is verified at the receiving module; this op guards shape + idempotency.
      id:   'recordRosterSeed', visibility: 'authenticated', verb: 'update',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        // the roster trail rows; not required when only `rules` are given (a circle whose only member is its maker)
        { name: 'rows',    kind: 'object' },
        { name: 'members', kind: 'object' },
        // the circle's rules rows (its name lives in them): taken ONLY from the device's own call (the recovery file's
        // import), refused from a peer ('rules-own-only'); a member's rules arrive by the rules lane, verified
        { name: 'rules',   kind: 'object' },
      ],
      resolves: [{ field: 'rows', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Plumbing: land roster-seed rows of a circle (groupId) from a sibling device (not user-invoked).' },
        ui:   { control: 'none' },
      },
    },
    {
      // The rules-update rider's durable-head read: the preserved signed statement the catch-up
      // serves after the governance lane's audit window compacted the entry away.
      id:   'getGroupRulesUpdateStatement', visibility: 'authenticated', verb: 'get',
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      surfaces: {
        chat: { hint: 'Plumbing: read the preserved rules-update statement of a circle (groupId) (not user-invoked).' },
        ui:   { control: 'none' },
      },
    },
    {
      id:   'postAnnouncement', visibility: 'authenticated',
      circleScoped: true, verb: 'add',
      // only an admin posts one: a surface that knows the viewer offers it to an admin only; the handler stays the gate
      role: 'admin',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'text',    kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      resolves: [{ field: 'text', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Post an announcement (text) to a circle (groupId); admin only.' },
        ui:   { control: 'button' },
        attach: { group: 'create', label: 'circle.admin.announce', fields: [{ name: 'text', kind: 'text', labelKey: 'circle.attach.post_text' }] },
      },
    },
    {
      id:   'whoAmI', visibility: 'authenticated', verb: 'get',
      params: [],
      surfaces: {
        chat: { hint: 'Who the caller is on this device — webid, stable id, handle.' },
        ui:   { control: 'page' },
      },
    },

    // ── Reaching each other ─────────────────────────────────────────
    {
      id:   'addContactFromQr', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'person', what: 'control' },
      params: [
        { name: 'linkToken', kind: 'string', required: false },   // a shared link's one-time token (L806)
        { name: 'payload', kind: 'string', required: true },   // the card as scanned or pasted (`onderling-contact://…`): every caller passes a string; the skill refuses anything else
        // Which of your personas this contact is added through — what they see of you. Optional: absent
        // means "not recorded", which is a different thing from "the default", and nothing may read it as one.
        { name: 'persona', kind: 'string', required: false },
        // …and the level that persona discloses to them (`handle` · `profile` · `full`), chosen in the add sheet.
        { name: 'revealPreset', kind: 'enum', of: ['handle', 'profile', 'full'], required: false },
        // the card's points on the own network the person chose for this contact only, on the add sheet
        { name: 'pointsChosen', kind: 'object', required: false, schema: { type: 'array', items: { type: 'string' } } },
      ],
      resolves: [{ field: 'contact', policy: 'content' }],
      surfaces: {
        chat: { hint: 'Add a contact from a scanned QR payload. `persona` records which of your personas they were added through.' },
        ui:   { control: 'button' },
      },
    },
    {
      id:   'acceptResponder', visibility: 'authenticated',
      circleScoped: false, verb: 'confirm',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'requestId',       kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'responderWebid',  kind: 'string', required: true, ...ID_NONEMPTY },
      ],
      resolves: [{ field: 'contact', policy: 'content' }],
      resolves: [{ field: 'acceptedBy', policy: 'claim' }],
      surfaces: {
        chat: { hint: 'Choose one of the people who responded (responderWebid) to your own post (requestId); the post is then marked fulfilled and closed.' },
        ui:   { control: 'button' },
      },
    },

    // ── The circle fan ──────────────────────────────────────────────
    // The send/receive halves of circle-scoped fan-out. `msgId` + `ts` are the dedup pair: replay is normal
    // on a mesh, so every receiver must be idempotent, and these carry what makes that possible.
    // The INGEST ops take `fromPeerAddr` + `fromPubKey` from the AUTHENTICATED envelope, never the payload.
    {
      id:   'broadcastCircleGovernance', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'event',   kind: 'object', required: true },
        { name: 'msgId',   kind: 'string' },
        { name: 'ts',      kind: 'number' },
      ],
      surfaces: {
        internal: true,   // machinery: relays a statement already made and signed; no person asks for it, no surface ranks it
        // carrying, never a person's act: the act is the propose, the vote, the decision (each told to the act strip in
        // its own words by the governance handle, governanceActs.js); painting the fan put "Done." over the act's line
        actState: 'none',
      },
    },
    {
      id:   'broadcastCircleKeyStatement', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'keys' },
      // The group-key lane's fan. Like the other lanes' broadcasts this goes through the circle
      // fan-out core, so the statement leaves under the sender's PER-CIRCLE address — a raw
      // sendPeerMessage signs with the canonical identity, which every receiver refuses inside a
      // circle. `only` narrows the fan to the key-event's recipients, so a member the rotation is
      // sealed away from is not sent a version they could not open anyway.
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'event',   kind: 'object', required: true },
        { name: 'msgId',   kind: 'string' },
        { name: 'ts',      kind: 'number' },
        { name: 'only',    kind: 'object', schema: { type: 'array', items: { type: 'string' } } },
      ],
      surfaces: {
        internal: true,   // machinery: relays a statement already made and signed; no person asks for it, no surface ranks it
        actState: 'none',   // background: the key fan-out a made circle or a rotation sets off; never a person's act
      },
    },
    {
      id:   'broadcastCircleMembership', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'control' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'event',   kind: 'object', required: true },
        { name: 'msgId',   kind: 'string' },
        { name: 'ts',      kind: 'number' },
      ],
      surfaces: {
        internal: true,   // machinery: relays a statement already made and signed; no person asks for it, no surface ranks it
      },
    },
    {
      id:   'broadcastCircleChatStatement', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'event',   kind: 'object', required: true },
        { name: 'msgId',   kind: 'string' },
        { name: 'ts',      kind: 'number' },
      ],
      surfaces: {
        internal: true,   // machinery: relays a statement already made and signed; no person asks for it, no surface ranks it
        // the message's own bubble carries this act's state (its delivery chip); the shared act strip stays quiet
        actState: 'bubble',
      },
    },
    {
      id:   'broadcastCircleItems', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'groupId', kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'event',   kind: 'object', required: true },
        { name: 'msgId',   kind: 'string' },
        { name: 'ts',      kind: 'number' },
      ],
      surfaces: {
        internal: true,   // machinery: relays a statement already made and signed; no person asks for it, no surface ranks it
      },
    },
    {
      id:   'broadcastCircleMedia', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'groupId',    kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'key',        kind: 'string', required: true },
        { name: 'sealed',     kind: 'string', required: true },
        { name: 'fromActor',  kind: 'string' },
        { name: 'msgId',      kind: 'string' },
        { name: 'ts',         kind: 'number' },
        { name: 'to',         kind: 'object' },
      ],
      surfaces: {
        internal: true,   // machinery: carries a file's bytes, already sealed for the circle, to its members; no person asks for it, no surface ranks it
      },
    },
    {
      id:   'askCircleMedia', visibility: 'authenticated', verb: 'get',
      params: [
        { name: 'groupId',    kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'key',        kind: 'string', required: true },
        // the digest the post's line names for the file: the device asked answers only with that copy
        { name: 'digest',     kind: 'string', required: true },
        { name: 'to',         kind: 'object', required: true },
      ],
      surfaces: {
        chat: { hint: 'Machinery: ask the member who posted a file in a circle (groupId, key, digest) for its bytes; to: that member.' },
        ui:   { control: 'page' },
      },
    },
    {
      id:   'broadcastCircleRecipe', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'groupId',    kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'recipe',     kind: 'object', required: true },
        { name: 'fromActor',  kind: 'string' },
        { name: 'msgId',      kind: 'string' },
        { name: 'ts',         kind: 'number' },
      ],
      surfaces: {
        internal: true,   // machinery: signs a recipe and fans it out to the circle's members; no person asks for it, no surface ranks it
      },
    },
    {
      id:   'broadcastCircleAddresses', visibility: 'authenticated', verb: 'share',
      writes: { scope: 'circle', what: 'control' },
      // Logic: @onderling/circles fanCircleAddresses. The send half of address announcing — each
      // announcement carries its own proof, and the receiver verifies before recording.
      params: [
        { name: 'groupId',        kind: 'string', ...ID_NONEMPTY },
        { name: 'announcements',  kind: 'object', schema: { type: 'array' } },
        { name: 'to',             kind: 'object', schema: { type: 'array', items: { type: 'string' } } },
        { name: 'msgId',          kind: 'string' },
        { name: 'ts',             kind: 'number' },
      ],
      surfaces: {
        internal: true,   // machinery: fans out address announcements, each with its own proof, to the members; no person asks for it, no surface ranks it
      },
    },
    {
      id:   'recordCircleAddressAnnouncement', visibility: 'authenticated', verb: 'add',
      writes: { scope: 'circle', what: 'control' },
      // Logic: @onderling/circles recordCircleAddress. The RECEIVE half — the proof is verified here and
      // an unproven address is dropped, which is what stops a peer claiming somebody else's address.
      params: [
        { name: 'groupId',             kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'memberWebid',         kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'circleAddress',       kind: 'string', required: true, ...ID_NONEMPTY },
        { name: 'circleAddressProof',  kind: 'object', required: true },
        { name: 'personaProperties',   kind: 'object' },
      ],
      resolves: [{ field: 'circleAddress', policy: 'spine' }],
      surfaces: {
        chat: { hint: 'Machinery: record the PROVEN address of a member (memberWebid) in a circle (groupId): circleAddress with its circleAddressProof. An unproven one is dropped.' },
        ui:   { control: 'page' },
      },
    },
  ],

  // first pinboard web page via renderWeb.
  // adopt (2026-05-21) — `dataSource` declares the section's
  // data-fetch skill in the manifest, removing the client special-case.
  // second pinboard web page via renderWeb:
  // `privacy.html` (closed-beta disclosure + data-location).  Picked
  // as the smallest read-only page (66 lines) — perfect fit for
  // `view.readOnly: true`.  Contacts (417 lines, heavy mutations) and
  // profile (591 lines, form-heavy) defer to later E.x slices.
  //
  // Pinboard has 16 web pages today (per Project Files/projects/audit-pinboard-folio-surfaces.md).
  // TWO pages are NavModel-driven (`mine.html`, `privacy.html`; the
  // settings page was removed with pinboard's settings); the rest remain hand-built
  // (`index.html` noticeboard, `chat.html`, `contacts.html`,
  // `create-group.html`, `group.html`, `profile.html`, `onboard.html`,
  // `sign-in.html`, `auth-callback.html`, `push.html`, `restore.html`,
  // `welcome.html`, `metrics.html`) and will land in follow-on E.x
  // slices.  Same discipline B.1 used for tasks-v0 (just `dag.html`).
  //
  // The `mine` view's `type: 'request'` is the broadest pinboard itemType
  // (legacy V0 — every kind of post canonicalises through it).  The
  // section is conceptually "items I posted", which is a *predicate*
  // over items, not a type — `listMyRequests` filters by addedBy=from
  // (the calling actor) and spans ALL of the user's post types
  // (ask/offer/lend), not just `request`.
  //
  // `dataSource` (locked 2026-05-21) declares this directly:
  // adapters call `fetchSectionItems(section, {callSkill})` which
  // honours `section.dataSource` and dispatches `listMyRequests({})`.
  // Removes the previous client special-case ("if section.id === 'mine'
  // then listMyRequests") — the manifest is now the source of truth.
  //
  // ──── E.2 — privacy view ──────────────────────────
  //
  // `privacy.html` is a closed-beta disclosure page: it renders the
  // privacy-notice sections + a small key/value summary of where the
  // user's data lives.  TRUE read-only — no forms, no mutations —
  // a perfect `readOnly: true` proof-point.
  //
  // The view's `type: 'group-rules'` is a placeholder (closest
  // semantic — privacy is "rules of the system").  It does NOT
  // describe the data the section renders (which is text sections,
  // not group-rules items).  Same pattern mine.html uses with
  // `type: 'request'` — the type is a manifest-shape requirement
  // (validateView pins type ∈ manifest.itemTypes) more than a real
  // descriptor.
  //
  // `dataSource: { skillId: 'getDataLocation' }` declares ONE of the
  // two fetches privacy.html performs.  `getDataLocation` takes no
  // params — perfect fit for `fetchSectionItems`'s static `args ?? {}`
  // contract.  The second fetch (`getPrivacyNotice({lang})`) needs a
  // RUNTIME-derived param (browser language) — the `dataSource`
  // contract is static args only, so the page keeps a direct
  // `callSkill('getPrivacyNotice', {lang})` for that fetch.  This is
  // a substrate gap (logged below) — may add a
  // `dataSource.argsFromContext` mechanism so language-aware skills
  // can be declared too.
  //
  // ──── substrate gaps surfaced by E.2 ─────────────────────────
  //   3. `view.dataSource.args` is STATIC (frozen at manifest-author
  //      time).  Privacy needs a RUNTIME lang param for
  //      `getPrivacyNotice`; no mechanism today to declare "fetch
  //      with browser lang".  Worked around: privacy.html calls
  //      `getPrivacyNotice` directly while the section's declared
  //      dataSource targets `getDataLocation` (param-free).  Logged
  //      as a follow-on — likely `dataSource.argsFromContext:
  //      {lang: '$lang'}` (or similar).
  //   4. `getPrivacyNotice` + `getDataLocation` are not manifest ops
  //      (they're read-only info-skills, not chat/slash-callable per
  //      's primary-flows discipline). `dataSource.skillId`
  //      is a FREE STRING (validate.js doesn't constrain it to
  //      `operations[].id`), so this is permitted but worth flagging:
  //      a manifest-driven page can call skills outside the manifest's
  //      op set. Forward-additive — could add an opt-in cross
  //      check.
  //
  // `readOnly: true` suppresses creative-verb auto-surface (
  // affordances like `register` ops would otherwise appear here).
  // Wildcard itemActions (`cancelRequest`) still surface in this
  // section's `itemActions[]` — the page IGNORES them (privacy
  // renders text sections + key/value rows, not items).
  //
  views: [
    {
      id:     'mine',
      title:  'My posts',
      type:   'request',     // broadest pinboard itemType; see note above
      filter: { open: true },
      // explicit dataSource; `fetchSectionItems` will pick
      // this up and call `listMyRequests({})` instead of the rule-b
      // fallback `listOpen({type: 'request', open: true})`.
      dataSource: { skillId: 'listMyRequests' },
    },
    {
      id:       'privacy',
      title:    'Privacy — wat je moet weten',
      type:     'group-rules',  // placeholder; see note above
      readOnly: true,           // read-only disclosure page
      // (adopted 2026-05-21) — `getPrivacyNotice` is now
      // the explicit dataSource; lang arg substituted at call time
      // from the browser-supplied context (`$lang`).  Replaces the
      // workaround that direct-called the skill.
      dataSource: {
        skillId:         'getPrivacyNotice',
        argsFromContext: { lang: '$lang' },
      },
    },

    // ──── E.4 — profile view (adopt) ─────────────────────────────
    //
    // `profile.html` is pinboard's account/identity surface: handle +
    // displayName + holiday-mode + skills picker + location + recovery
    // + my-pods.  591 lines, FIVE sections, heavy custom UX (avatar
    // resize, mnemonic reveal-once, geocoding preview).  Like
    // settings.html, auto-rendering would regress UX — the page keeps
    // its rich hand-coded layout.
    //
    // Manifest's job here = source-of-truth for WHICH editable identity
    // fields exist + their patch ops. Mirrors settings's -adopt
    // pattern (commit 9e7003b): record-shape view + fields[] with
    // per-field {opId, argName}.  Page rendering stays unchanged.
    //
    // The `profile` view's `type: 'group-rules'` is a placeholder
    // (same pattern privacy + settings use).  `validateView` pins
    // type ∈ manifest.itemTypes, but the section's actual data is a
    // SINGLETON record (the calling actor's MemberMap entry), not a
    // list of group-rules items.  Adding 'profile' as a new itemType
    // would change the frozen 8-type set (per manifest-validation test
    // line 92-101); reusing the placeholder keeps the diff minimal +
    // matches the established convention for record-shape views.
    //
    // `dataSource: { skillId: 'getMyProfile' }` — `getMyProfile()`
    // returns `{entry}`; the page already
    // extracts `.entry` (line 208 of profile.html: `r?.entry?.handle`).
    // Same "page extracts the record key from the envelope" pattern
    // settings uses with `.settings`.
    //
    // Fields chosen: 3 representative identity fields, all FLAT
    // dispatch (no argWrapper needed — getMyProfile-backed mutations
    // are all single-arg skills, not wrapped-patch like
    // updateSettings).  Avatar, mnemonic, backup, location, skills
    // picker, and my-pods sections remain hand-coded (see + signals
    // below — none of them fit fields[] cleanly).
    //
    // ──── + substrate signals surfaced by E.4 ─────────────────────
    //   7. `holidayMode` lives on the MemberMap entry (`entry.holidayMode`)
    //      — readable via `getMyProfile`.  But the dedicated reader
    //      `getHolidayMode()` returns `{holidayMode}` directly (separate
    //      skill). today assumes ONE dataSource skill per view;
    //      no slot for "field-specific read skill" alongside the
    //      record-level read.  Adapter has to either trust the record
    //      envelope or know to re-read per-field.  Out of scope here;
    //      page already reads holiday-mode separately.
    //   8. the profile PICTURE is a sealed media ref, not a primitive
    //      that fits 's `type: 'boolean' | 'enum' | string`. The
    //      avatar input is a file-picker with client-side resize
    //      (the shared `encodeImageFile`) + `onSetPicture` on the Mij persona
    //      surface, which seals it. has no `'file'` or
    //      `'image'` field type + no notion of "client-side transform
    //      before dispatch".  Stays hand-coded.
    //   9. `skills` section is a list-shape WITHIN a record-shape view
    //      (the user has many skills, each editable in 3 dimensions:
    //      checked/status/freeTags). today is a flat `'record'`
    //      vs `'list'` choice per view — no nested shape.  Splitting
    //      profile into "profile-identity" (record) + "profile-skills"
    //      (list) is possible but would change the page's mental model;
    //      keeping it ONE view for now.
    //  10. `location` is also list-/wizard-shape (search → preview →
    //      confirm) with an intermediate geocode skill call. No
    //      slot for "multi-step mutation".  Stays hand-coded.
    //  11. `mnemonic` is a SECURITY-sensitive one-shot reveal (it
    //      shows once). has no notion of "consent gate" or
    //      "one-shot read".  Stays hand-coded.
    //
    // None of these block E.4: the -adopt proof-point is the
    // record + 3 flat fields.  The signals are forward-additive
    // substrate work for later V0.x.
    {
      id:    'profile',
      title: 'Mijn profiel',
      type:  'group-rules',  // placeholder; profile is singleton-record,
                             // not a list of group-rules items.
      // shape: 'record' marks this section as a singleton.
      // `getMyProfile` returns `{entry}`; the
      // page extracts `.entry` (mirrors settings's `.settings` envelope
      // extraction).
      shape:       'record',
      dataSource:  { skillId: 'getMyProfile' },
      // (adopted 2026-05-22) — declare 3 representative
      // identity fields with patch declarations.  All FLAT dispatch
      // (no argWrapper) — getMyProfile-backed mutations are
      // single-arg skills, not wrapped-patch like updateSettings.
      fields: [
        {
          name:     'handle',
          type:     'string',
          label:    'Handle (kleine letters, 3–32 tekens)',
          // localisation key for Dutch-first surfaces.
          labelKey: 'profile.handle_label',
          // setMyHandle takes `{handle: <string>}` directly — flat fit.
          patch:    { opId: 'setMyHandle', argName: 'handle' },
        },
        {
          name:     'displayName',
          type:     'string',
          label:    'Echte / weergavenaam (optioneel)',
          labelKey: 'profile.display_name_label',
          // setMyDisplayName takes `{displayName: <string>}` directly.
          patch:    { opId: 'setMyDisplayName', argName: 'displayName' },
        },
        {
          name:     'holidayMode',
          type:     'boolean',
          label:    'Vakantiemodus (skill-match overslaat me)',
          labelKey: 'profile.holiday_label',
          // `holidayMode` is reachable BOTH via the record's
          // dataSource (`getMyProfile` returns it under `.entry.
          // holidayMode`) AND via a dedicated `getHolidayMode` skill.
          // Adapters that want a single-field refresh (e.g. after the
          // user toggles it elsewhere) call this skill instead of
          // re-fetching the whole profile.  E.4 was the originating
          // signal; closed the substrate gap.
          readSkill: { skillId: 'getHolidayMode' },
          // setHolidayMode takes `{on: <bool>}` directly — argName
          // is the *skill arg* (`on`), not the field-on-entry name
          // (`holidayMode`).
          patch:    { opId: 'setHolidayMode', argName: 'on' },
        },
        // Other profile.html fields (avatar, skills[], location,
        // mnemonic, my-pods) stay hand-coded — see
        // signals (7–11) above. Forward-additive: any of them
        // can land per-field when the substrate has a fit.
      ],
    },

    // ──── Part G dissolve (2026-06-17) — feed + contacts views ──────────
    // Folded in from the former mockPinboardManifest.  APPENDED after the
    // E.x web-page views so the existing navmodel section order
    // (mine/privacy/profile) is unchanged.  `validateView` pins
    // `view.type ∈ manifest.itemTypes`; 'post' + 'contact' are declared
    // as app-local types above.
    { id: 'feed',     title: 'Feed',     type: 'post' },

    // ──── D-mig-1a (objective D, step 1a) — project the live LIST-screen
    //      surfaces (contacts + noticeboard) FROM this manifest.  These two
    //      views make renderWeb able to project what the basis
    //      `LIST_SCREENS` literal (web/v2/circleApp.js) used to hardcode:
    //      the row LABEL field + the group/filter CATEGORY field.  The live
    //      list path now consumes these sections — `LIST_SCREENS` was retired
    //      repo-wide (D-mig-1b, 2026-07-07).
    //
    //  contacts → listContacts (appliesTo type:'contact'); the ContactBook
    //      rows carry a `category` field (LIST_SCREENS `categoryField:
    //      'category'`) and render `row.label` (default label field).
    {
      id:            'contacts',
      title:         'Contacts',
      type:          'contact',
      dataSource:    { skillId: 'listContacts' },
      labelField:    'label',
      categoryField: 'category',
      // D-mig-2 — the free-text filter grammar.  A contact row (the
      // listContacts reply adapter, realAgent.js) carries `label`
      // (displayName ?? handle ?? webid) AND a distinct `handle` field —
      // so searching by handle when the label shows a display name is a
      // GENUINE secondary field.  An item matches if the query hits label
      // OR handle (case-insensitive contains).
      searchFields:  ['label', 'handle'],
    },
    //  noticeboard → listOpen (spans ask/offer/lend; the reply adapter maps
    //      those canonical rows to the chat-shell `type:'post'`, same type
    //      the `feed` view uses).  Noticeboard rows group by `kind`
    //      (LIST_SCREENS `categoryField:'kind'`); labelField omitted — the
    //      default 'label' matches what listScreen.js renders (`row.label`).
    {
      id:            'noticeboard',
      title:         'Noticeboard',
      type:          'post',
      dataSource:    { skillId: 'listOpenRequests' },
      categoryField: 'kind',
      // D-mig-2 — the free-text filter grammar.  A noticeboard post row (the
      // listOpen reply adapter, realAgent.js) sets `label = post.text` —
      // the label ALREADY IS the full post body.  There is no separate
      // title/summary field distinct from the label to search, so we
      // declare the default explicitly (`['label']`) rather than invent a
      // field the data doesn't carry.  Formalises the default: a noticeboard
      // search matches the post body, exactly as before.
      searchFields:  ['label'],
    },
  ],

  /**
   * Declared FLOWS (Surfaces home, batch 6) — a wizard is a flow through the waist, and the manifest
   * is where surfaces are declared (invariant #4). This is the FIRST one; the shape is
   * `{ id, kind, opId, steps: [{id, next}], needs, produces }`.
   *
   * A flow here is a DECLARATION of an existing state machine, not a second implementation: the join
   * wizard still runs `joinGroupState.js`'s numeric steps, whose exported `JOIN_FLOW_STEPS` names
   * them. The flow-integrity guard (G-S3, `scripts/flowIntegrity.test.js`) holds the two together —
   * declared ids ≡ exported ids, the `next` chain acyclic and fully reachable, `opId` declared in
   * this manifest's operations — so the declaration cannot drift from the machine it describes.
   */
  flows: [
    {
      // ADD A PERSON from their card (Me → Scan, a link, a paste): the "what will they see of you" sheet FIRST — the
      // person's own disclosure act, never skipped (L125) — then addContactFromQr. The sheet is the painter of this
      // flow's needs (persona + reveal level are REQUIRED here, though optional on the op for its other callers), so a
      // shell cannot run the add without asking.
      id:    'add-contact',
      kind:  'ceremony',
      labelKey: 'circle.contacts.add_sheet.title',
      needs: [
        { name: 'payload',      kind: 'string', required: true },
        { name: 'persona',      kind: 'string', required: true },
        { name: 'revealPreset', kind: 'enum',   of: ['handle', 'profile', 'full'], required: true },
      ],
      effects:  [{ kind: 'write', target: 'contacts' }],
      produces: [{ name: 'contact', kind: 'object', from: '$steps.add.contact' }],
      steps: [
        { id: 'add', op: 'addContactFromQr', bind: {
          payload:      { from: '$flow.needs.payload' },
          persona:      { from: '$flow.needs.persona' },
          revealPreset: { from: '$flow.needs.revealPreset' },
        } },
      ],
    },
    {
      id:    'joinGroup',
      kind:  'wizard',
      opId:  'joinGroupWizard',
      steps: [
        { id: 'invite',   next: 'consent'  },   // paste/scan + decode the invite
        { id: 'consent',  next: 'identity' },   // the rules gate: rules + privacy + capability consent
        { id: 'identity', next: null       },   // handle / persona / reveal / key choice → finalSubmit
      ],
      needs:    ['invite'],                     // the op's required param — what the flow consumes
      produces: ['membership-redemption'],      // the item the successful flow writes (both sides)
    },
  ],
};

export default pinboardManifest;
