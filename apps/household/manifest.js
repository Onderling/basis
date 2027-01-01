/**
 * household — app manifest.
 *
 * (proven byte-equivalent, see `test/manifest-equivalence.test.js`):
 * the five user-facing operations (addItem, listOpen, markComplete,
 * removeItem, help) reproduce the pre-manifest hand-catalogues exactly
 * (V0_TOOL_CATALOGUE + SYSTEM_PROMPT_CLASSIFY + regexParse grammar).
 *
 * (this delta, owner-approved 2026-05-19): household grows tasks +
 * named members.  Adds canonical `task` + `contact` item types, five new
 * operations (addTask, listTasks, claim, reassign, registerName) and
 * two views (tasks, members). The surface stays byte-equal because
 * `addItem`/`listOpenItems` declare their type enum **explicitly** (not via
 * the `'itemTypes'` reference) — growing the manifest's itemTypes does
 * not affect their emitted JSON Schema.
 *
 * F-SP1-a — `shopping`/`errand`/`repair`/`schedule` are app-local types
 *           (no canonical schema in `@onderling/item-types`); permitted by
 *           `validateManifest`.
 * F-SP1-b — slash grammar spec covers EN/NL aliases, multi-word verb
 *           phrases ("voeg toe"), specials, item splitting.
 * F-SP1-c — string params use `schema: { minLength: 1 }` for
 *           byte-equivalence with V0_TOOL_CATALOGUE.
 * F-SP1-d — `systemPrompt` is re-exported from `src/llm/prompts.js`.
 * F-SP1-e — `help` and `register` are non-canonical verbs (app-specific).
 * F-SP2-a — `'text-only'` body kind in `surfaces.slash.match` (whole
 *           body → `args.text`), for `addTask` and `registerName`.
 */

// The words the deterministic gate starts an op with, per language (the manifest declares the match's shape; the
// words are data beside it — see `gateVerbsOf` in @onderling/app-manifest).
import gateEn from './gate.en.json' with { type: 'json' };
import gateNl from './gate.nl.json' with { type: 'json' };

import { SYSTEM_PROMPT_CLASSIFY } from './prompts.js';

const STR_NONEMPTY = { schema: { minLength: 1 } };

// Frozen list-item types — declared explicitly so the
// byte-equivalence gate holds even after the manifest grows new
// canonical itemTypes for (and beyond).
const LIST_TYPES = ['shopping', 'errand', 'repair', 'schedule'];

/** @type {import('@onderling/app-manifest').__types__} */
export const householdManifest = {
  app:       'household',
  gateWords:  { en: gateEn, nl: gateNl },
  // The network hosts this app's code reaches: the language-model providers the household web server
  // can be started with (a local model needs no host). The person's pod is theirs to configure.
  hosts:     ['api.anthropic.com', 'api.openai.com'],
  itemTypes: [...LIST_TYPES, 'contact', 'note'],

  // B · Layer 1 — domain (non-atom) verbs this manifest ships (F-SP1-e).
  // `help` (meta) + `register` (identity act, not a plain `add contact`) +
  // `enroll-device` (the add-a-device ceremony — an identity act on the host).
  // Every other op maps to an SDK atom; the `{atoms:true}` validator enforces it.
  // The ceremonies and the authority grants are their own verbs on purpose. None of them maps onto an SDK
  // atom without lying: revealing a recovery phrase is not a `list`, and granting a connection the right to
  // act as you is not an `add`. Declaring them here is what the atom-discipline guard asks for — it refuses
  // an undeclared verb rather than letting one drift in under a borrowed atom.
  //
  // Each domain verb says whether it reads or writes (the atom catalogue cannot say it for them); an op
  // whose verb writes declares where (`writes: { scope }`). `restore-status` and `restore-source` write:
  // the first clears the note the restore ceremony left on this device, the second lands a recovery file.
  domainVerbs: {
    help: 'read',
    register: 'write',
    'enroll-device': 'write',
    'confirm-alone': 'write',
    'receive-personas': 'write',   // the picked personas' keys, into this install's sealed slots
    'pause-persona':    'write',   // a device entry: which held personas do not run here
    'resume-persona':   'write',
    'mark-read':        'write',   // the self's own read-marks row (carried to that self's other devices)
    'remove-persona':   'write',   // this device's delegation under one persona, tombstoned; its keys here wiped
    'set-nearby-level': 'write',   // a self's Nearby level, on its disclosure
    'set-nkn-choice':   'write',   // a self's NKN switch, sealed on this device
    'revoke-device': 'write',
    'claim-companion': 'write',
    'stash-enroll-offer': 'write',   // keeps an add-device offer on this device for the ceremony
    'bind-circle-persona': 'write',   // which persona a circle is joined as, on this device
    'pair-peer': 'write',            // adds a peer to a circle's item sync
    'list-companion-grants': 'read',
    'grant-companion': 'write',
    'read-companion-grants': 'read',
    'read-own-spine-outbox': 'read',
    'revoke-companion-grant': 'write',
    'reveal-owner-phrase': 'write',
    'confirm-owner-phrase': 'write',
    'restore-owner-phrase': 'write',
    'replace-device': 'write',
    'list-recovery-circles': 'read',
    'export-recovery-file': 'write',
    'import-recovery-file': 'write',
    'restore-status': 'write',
    'restore-source': 'write',
    'pod-session-ready': 'write',
    'flush-history-mirror': 'write',
    'restore-intent': 'write',
    'grant-surface': 'write',
    'revoke-surface': 'write',
    'list-surface-grants': 'read',
  },

  // B · Layer 1 — the (verb × noun) capability surface (PLAN-capability-arc.md).
  // Each key is one of `itemTypes`; each `atoms` entry is a CANONICAL SDK atom
  // verb (not an alias) from `@onderling/app-manifest`'s ATOM catalogue.  This is
  // the forward-additive declaration the atom-validator keys off — `add` is ONE
  // atom resolved per noun (addItem for the list nouns, addTask for `task`),
  // both now routed through the single shared `createHouseholdItem` create path.
  nouns: {
    shopping: { atoms: ['add', 'list', 'complete', 'remove'], names: { nl: { one: 'boodschap', other: 'boodschappen' }, en: { one: 'shopping item', other: 'shopping' } } },
    errand:   { atoms: ['add', 'list', 'complete', 'remove'], names: { nl: { one: 'klusje', other: 'klusjes' }, en: { one: 'errand', other: 'errands' } } },
    repair:   { atoms: ['add', 'list', 'complete', 'remove'], names: { nl: { one: 'reparatie', other: 'reparaties' }, en: { one: 'repair', other: 'repairs' } } },
    schedule: { atoms: ['add', 'list', 'complete', 'remove'], names: { nl: { one: 'punt op het rooster', other: 'rooster' }, en: { one: 'schedule item', other: 'schedule' } } },
    contact:  { atoms: [] },   // only the `register` domain verb
    // §1b "declare a noun → get CRUD free" — a free-form circle note. Declares CRUD atoms with NO
    // implementing op: `createHouseholdService.callCapability` serves it via `createGenericAtomHandlers`
    // over the per-circle CircleItemStore (zero handler code). This is the live proof that a new noun
    // added to a manifest becomes storable + gate-able at once (docs/architecture.md L84).
    // what the household's people want everyone to know, in their own words ("de vuilnis gaat dinsdag buiten"): written by
    // PEOPLE, never the model (no tool to write or remove one), changed or removed only by its maker or an admin
    note:     { atoms: ['add', 'list', 'get', 'update', 'remove'], writtenBy: 'people',
      // offered in a circle and in the person's own "+"; its button only in the "+" (an own note, in the own store)
      scopes: ['circle', 'own'],
      attach: { label: 'circle.vandaag.plus_own', buttonIn: ['own'],
        fields: [{ name: 'body', kind: 'text', labelKey: 'circle.vandaag.plus_note_ph' }] },
      presents: { primary: 'edit', label: 'text', moment: 'updatedAt', order: 'desc', mine: ['createdBy', 'author', 'actor', 'by'] },
      names: { nl: { one: 'notitie', other: 'notities' }, en: { one: 'note', other: 'notes' } } },
  },

  // F-SP1-d: verbatim, sourced from the same module classifyAndExtract reads.
  systemPrompt: SYSTEM_PROMPT_CLASSIFY,

  operations: [
    // ── ops (byte-equal to V0_TOOL_CATALOGUE) ────────────────────
    {
      id:   'addItem', visibility: 'authenticated', group: 'compose',
      verb: 'add',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'type', kind: 'enum',   of: LIST_TYPES, required: true },
        { name: 'text', kind: 'string', required: true, ...STR_NONEMPTY  },
      ],
      surfaces: {
        chat:  { hint: 'Add an item (text) to one of the four fixed household lists — type is one of shopping, errand, repair, schedule. Use this for "add X to the shopping/groceries/errand/repair list".' },
        slash: {
          command: '/add',
          match: {
            body:       'type+text',
            splitItems: true,
          },
        },
      },
    },
    {
      reads: { scope: 'circle' }, id:   'listOpenItems', visibility: 'authenticated', group: 'data',
      verb: 'list',
      params: [
        { name: 'type', kind: 'enum', of: LIST_TYPES, required: true },
      ],
      surfaces: {
        chat:  {
          hint: 'List the open items of the fixed household lists: one type, or without it everything open in the circle, tasks too.',
          // household's slot in the morning brief. /brief fans
          // across apps that declare `surfaces.chat.brief`; the
          // `household_briefSummary` skill (skills/briefSummary.js)
          // returns a count of open items + the topmost row.
          brief: { summarySkill: 'household_briefSummary', order: 10, label: 'Household' },
        },
        slash: {
          command: '/list',
          match: {
            body:    'type-only',
          },
        },
      },
    },
    {
      id:        'markComplete', visibility: 'authenticated',
      verb:      'complete',
      writes: { scope: 'circle', what: 'content' },
      // surface as per-item button across all list-type
      // sections + tasks.  Multi-type via F-SP3-a; safe vs renderChat
      // byte-equivalence (toolCatalogue ignores appliesTo).
      appliesTo: { type: [...LIST_TYPES] },
      params: [
        { name: 'match', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Tick off an open item on the fixed household lists or a task.  match = id, id-prefix, or keyword.' },
        slash: {
          command: '/done',
          match: {
            body:       'match',
            splitItems: true,
          },
        },
        ui: { control: 'button', labelKey: 'circle.button.household.markComplete', label: 'Done' },   // web surface
      },
    },
    {
      id:        'removeItem', visibility: 'authenticated',
      verb:      'remove',
      writes: { scope: 'circle', what: 'content' },
      appliesTo: { type: [...LIST_TYPES] },   // same as markComplete
      params: [
        { name: 'match', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Remove an open item (match: its id or a word from it) from a fixed household list or the tasks, for good and for everyone.' },
        slash: {
          command: '/remove',
          match: {
            body:       'match',
            splitItems: true,
          },
        },
        ui: { control: 'button', labelKey: 'circle.button.household.removeItem', label: 'Remove' },  // web surface
      },
    },

    // ── ops (tasks + contacts; co-equal to the list ops) ───────
    {
      id:        'registerName', visibility: 'authenticated', group: 'compose',
      verb:      'register',                                   // F-SP1-e
      writes: { scope: 'circle', what: 'preference' },
      appliesTo: { type: 'contact' },
      params: [
        // `text` matches the F-SP2-a 'text-only' body shape; the contact
        // item's text field carries the display name.
        { name: 'text', kind: 'string', required: true, ...STR_NONEMPTY },
      ],
      surfaces: {
        chat:  { hint: 'Not served: nothing registers this op (text would be the name); setMyDisplayName and setMyHandle set a name.' },
        slash: {
          command: '/register',
          match: {
            body:    'text-only',                            // F-SP2-a
          },
        },
      },
    },
    {
      id:   'revokeDevice', visibility: 'private', group: 'device',
      verb: 'revoke-device',
      writes: { scope: 'circle', what: 'keys' },   // widest of what it writes: the registry tombstone, and an address-revoke statement in every circle
      // The device-revocation CEREMONY (the eviction machinery pointed inward): phrase-proven on a
      // SURVIVING device; tombstones the delegation and retires the device's per-circle addresses
      // from every roster set (fold-enforced at every member's end — the device becomes an island).
      params: [
        { name: 'mnemonic', kind: 'secret', required: true },
        { name: 'deviceId', kind: 'string', required: true },
      ],
      // CEREMONY-ONLY, like enrollDevice: reached through the revoke-device flow.
      surfaces: {},
    },
    {
      id:   'pairCirclePeer', visibility: 'authenticated', group: 'device',
      verb: 'pair-peer',
      writes: { scope: 'circle', what: 'keys' },   // the peer joins this circle's item sync, both ways (a __pairReq asks it back)
      // Pair a device or agent into one of the person's circles: the code another device shows (`onderling-pair://…`, or
      // a bare address). The circle is PICKED from the person's own circles — the form paints the pick-list from the
      // param's pickerSource, skipped when there is only one. Reached from Me → Scan.
      params: [
        { name: 'circle', kind: 'string', required: true, labelKey: 'circle.share.pick_label', pickerSource: { listOp: 'listMyCircles', appOrigin: 'pinboard' } },
        { name: 'addr',   kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'stashEnrollOffer', visibility: 'authenticated', group: 'device',
      verb: 'stash-enroll-offer',
      writes: { scope: 'device', what: 'keys' },   // this device's own storage: the offer waits there for the add-device ceremony
      // An add-device OFFER read off another device of the person's (its QR, its link, or pasted): kept on THIS device
      // so the ceremony that follows bootstraps the circles it names. Public data, never authority — the ceremony asks
      // for the recovery phrase. The first step of the enroll-device flow; absent offer → 'no-offer', nothing written.
      params: [
        { name: 'offer', kind: 'string', required: false },
      ],
      surfaces: {},
    },
    {
      id:   'bindCirclePersona', visibility: 'authenticated', group: 'device',
      verb: 'bind-circle-persona',
      writes: { scope: 'device', what: 'control' },   // this device's own map of which persona a circle is joined as
      // JOINING AS A PERSONA: before the redeem goes out, the circle is the persona's — its address, its link proof, its
      // "me" — and the persona is on the circle's relay on a socket of its own. `personaId` null gives the circle back to
      // the default (a join that did not happen). A persona this device does not run → 'no-such-persona'.
      params: [
        { name: 'circleId',  kind: 'string', required: true },
        { name: 'personaId', kind: 'string', required: false },
        { name: 'relayUrl',  kind: 'string', required: false },
      ],
      surfaces: {},
    },
    {
      id:   'claimCompanion', visibility: 'private', group: 'device',
      verb: 'claim-companion',
      writes: { scope: 'device', what: 'keys' },   // the person's own list of the nodes they own; the node records its owner itself
      // Become the owner of a companion node: the claim it printed (`<code>@<address>`), signed by THIS device's
      // delegation key with its root-signed delegation alongside — the node records the person's owner ROOT, so
      // every device of theirs manages it and a revoked one does not. Reached through the claim-companion flow.
      params: [
        { name: 'claim', kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'companionGrantChoices', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'list-companion-grants',
      // What a node the person owns can let another agent do there: its op FAMILIES, asked of the node itself (a
      // statement signed by this device). The tick list of the grant on My data is made of these.
      params: [
        { name: 'node', kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'grantCompanion', visibility: 'private', group: 'device',
      verb: 'grant-companion',
      writes: { scope: 'person', what: 'control' },   // nothing on this device: the person's node keeps the grant, the agent its tokens
      // Let another agent (a household bot) do a family of a node's ops: signed by THIS device for the node the person
      // owns (`grants.mint`); the node mints one token per op to that agent's key and delivers them over the relay.
      // Owner-only and unreachable from chat, like every grant of authority.
      params: [
        { name: 'node', kind: 'string', required: true },
        { name: 'to',   kind: 'string', required: true },
        { name: 'families', kind: 'object', required: true, schema: { type: 'array', items: { type: 'string' } } },
      ],
      surfaces: {},
    },
    {
      id:   'companionGrantList', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'read-companion-grants',
      // Who holds a grant on a node the person owns, and for which families — asked of the node (one truth), signed by
      // THIS device. The line under each agent on My data ("mag: agenda-bestanden plaatsen · intrekken").
      params: [
        { name: 'node', kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'revokeCompanionGrant', visibility: 'private', group: 'device',
      verb: 'revoke-companion-grant',
      writes: { scope: 'person', what: 'control' },   // nothing on this device: the node revokes the agent's tokens
      // End what an agent holds on a node the person owns (`grants.revoke`), signed by THIS device: on `node`, or on
      // every node the person owns (a contact deleted). The agent's next call there is refused.
      params: [
        { name: 'to',   kind: 'string', required: true },
        { name: 'node', kind: 'string' },
      ],
      surfaces: {},
    },
    {
      id:   'listRecoveryCircles', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'list-recovery-circles',
      // The circles a recovery file would carry, with their names — what the export door lists with its
      // per-circle choice (carry the member list so a new device can find the circle again).
      params: [],
      surfaces: {},
    },
    {
      id:   'exportRecoveryFile', visibility: 'private', group: 'device',
      verb: 'export-recovery-file',
      writes: { scope: 'device', what: 'keys' },   // reads the registry into a file; nothing shared is written
      // THE RECOVERY FILE, out: the registry (circles, devices, wrapped-key refs) sealed exactly as the pod
      // mirror seals it — to the profile-derived key the phrase re-derives — so the phrase is the only
      // secret. Reached from My data → "Save a recovery file" (both shells); no chat/slash surface.
      // `rosters`: the circle ids whose MEMBER LIST the file carries (the per-circle choice, default all)
      // — a restored device lands it, announces itself to every member and pulls the lanes from them.
      params: [
        { name: 'rosters', kind: 'string', required: false },
      ],
      surfaces: {},
    },
    {
      id:   'listReceivablePersonas', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'list',
      // THE RESTORE PICKER's list: the person's personas (their registry, as a restore brought it back) that THIS device
      // does not run yet — names and ids only. Reached from My data → "Persona's op dit apparaat"; no chat/slash surface.
      params: [],
      surfaces: {},
    },
    {
      id:   'removePersonaHere', visibility: 'private', group: 'device',
      verb: 'remove-persona',
      writes: { scope: 'person', what: 'keys' },   // this device's delegation under that persona, tombstoned on its record
      // REMOVE A PERSONA FROM THIS DEVICE — a ceremony with the phrase, scoped to one persona: this device tombstoned
      // under it alone, its addresses in its circles retired, its device-map row removed, its keys and local content
      // wiped. Not undoable here. Refused: root custody, the primary (`key-holder`), a paused persona (resume first).
      params: [
        { name: 'mnemonic',  kind: 'secret', required: true },
        { name: 'personaId', kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'ownSpineOutbox', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'read-own-spine-outbox',
      // WHAT THIS DEVICE HANDED THE MAIN DEVICE AND HAS NOT SEEN SIGNED — counts only: still waiting, waiting over a day,
      // and given up on (not sent: the main device was unreachable for the whole window). The admin panel's one line.
      params: [],
      surfaces: {},
    },
    {
      id:   'setNearbyLevel', visibility: 'private', group: 'device',
      verb: 'set-nearby-level',
      writes: { scope: 'person', what: 'control' },   // a self's disclosure under the reserved context `nearby` — travels with the persona
      // WHAT THE NEARBY ROOM SEES OF A SELF: none · handle (the floor) · profile · full. The one writer of the `nearby`
      // context (the general disclosure op refuses it). Reached from Nearby → "Jij hier"; no chat/slash surface.
      params: [
        { name: 'personaId', kind: 'string' },
        { name: 'level',     kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'listPersonasHere', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'list',
      // THE PERSONAS ON THIS DEVICE — every self it holds, running or paused, and which is its primary (the self it
      // speaks as). Reached from My data → "Persona's op dit apparaat", and typed as `/hier` (this device's own line —
      // a device op is on no bot's door and never delegable).
      params: [],
      surfaces: { slash: { command: '/hier' } },
    },
    {
      id:   'pausePersona', visibility: 'private', group: 'device',
      // a control the shells paint themselves: the coverage snapshot cannot see it, so the op says where it is
      control: { handBuilt: 'the personas-on-this-device sheet: pause one here (web and phone)' },
      verb: 'pause-persona',
      writes: { scope: 'device', what: 'control' },   // a device entry: which held personas do not run here
      // PAUSE A PERSONA ON THIS DEVICE — local and reversible, no phrase: from the next boot it does not run here (its
      // circles not reopened or served, out of the switcher); its keys and data stay, nothing reaches the registry or a
      // peer. The primary cannot be paused (`primary`), nor a self not held here (`not-held`). Typed by NAME (`/pauze Werk`):
      // the name resolves over this device's own list; two selves with that name → the question, never a guess.
      params: [ { name: 'personaId', kind: 'string', required: true, pickerSource: { listOp: 'listPersonasHere' } } ],
      surfaces: { slash: { command: '/pauze' } },   // the positional body binds to personaId; no gate words (typed only)
    },
    {
      id:   'resumePersona', visibility: 'private', group: 'device',
      verb: 'resume-persona',
      writes: { scope: 'device', what: 'control' },
      // The inverse: from the next boot the persona runs here again. Typed by name too (`/hervat Werk`).
      params: [ { name: 'personaId', kind: 'string', required: true, pickerSource: { listOp: 'listPersonasHere' } } ],
      surfaces: { slash: { command: '/hervat' } },
    },
    {
      id:   'markRead', visibility: 'private', group: 'device',
      verb: 'mark-read',
      writes: { scope: 'person', what: 'content' },   // the self's own read-marks row, carried to that self's other devices
      // WHAT I READ, ON ALL MY DEVICES — the ids just read in one group (a circle, a contact), each with its source's
      // own time; a grow-only set that merges as a union, pruned the same way everywhere. Called by the shells when a
      // circle or a conversation is opened; no chat or slash surface (reading is not an act a person types).
      params: [
        { name: 'group',  kind: 'string', required: true },
        { name: 'read',   kind: 'object', required: true },
        { name: 'selfId', kind: 'string', required: false },
      ],
      // background: a screen marks what it showed; never a person's act (no strip, no tap, no own-action; actState.js)
      surfaces: { actState: 'none' },
    },
    {
      id:   'listReadMarks', visibility: 'private', group: 'device',
      reveals: 'none',
      verb: 'list',
      // every read-marks row this device holds (all selves): the one read set the news, the tiles and the badges test
      params: [],
    },
    {
      id:   'receivePersonas', visibility: 'private', group: 'device',
      verb: 'receive-personas',
      writes: { scope: 'person', what: 'keys' },   // the picked personas' keys, into this install's sealed slots
      // THESE PERSONAS HERE TOO — a phrase ceremony (the root is in hand only now): the picked personas are handed to
      // this device (their chat identity, person key and their own delegation of it); the next boot runs them. The
      // phrase is SECRET-kind; the runner never persists it. CEREMONY-ONLY: no chat/slash surface.
      params: [
        { name: 'mnemonic', kind: 'secret', required: true },
        // the picked persona ids (from `listReceivablePersonas`); none picked hands over only the recovery seal
        { name: 'personas', kind: 'object', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'importRecoveryFile', visibility: 'private', group: 'device',
      verb: 'import-recovery-file',
      writes: { scope: 'circle', what: 'keys' },   // widest of what it writes: the registry on this device, and the rosters the file carries into each circle
      // THE RECOVERY FILE, in: opens the file with this device's key, upserts every entry through the
      // registry handle, and runs the boot re-open loop. Refuses `not-your-file` / `unreadable-file`.
      // Reached from My data → "Load a recovery file" after a phrase restore.
      params: [
        { name: 'file', kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'restoreStatus', visibility: 'private', group: 'device',
      verb: 'restore-status',
      writes: { scope: 'device', what: 'keys' },   // clears the note the restore ceremony left on this device
      // The restore-finish flow's first step: what came back after a phrase restore (circles from the
      // pod or a file, other devices on the registry) — and it clears the note the ceremony left.
      params: [],
      surfaces: {},
    },
    {
      id:   'restoreSource', visibility: 'private', group: 'device',
      verb: 'restore-source',
      writes: { scope: 'circle', what: 'keys' },   // a file source lands like importRecoveryFile
      // When nothing came back: load a recovery file now, or later (the honest "your circles are not
      // here" screen). Never "ask an admin" — that is the fallback of last resort, not an offered route.
      params: [
        { name: 'source', kind: 'enum', of: ['file', 'pod', 'later'], required: true },
        { name: 'file',   kind: 'string' },
        // the pod's provider the person chose on the screen (source 'pod'): required there, never guessed
        { name: 'issuer', kind: 'string' },
      ],
      surfaces: {},
    },
    {
      id:   'podSessionReady', visibility: 'private', group: 'device',
      verb: 'pod-session-ready',
      writes: { scope: 'device', what: 'control' },
      // THE REGISTRY'S POD MIRROR, attached when the pod session is ready (not only at boot): the sign-in op calls it on a
      // sign-in in place; a pod copy this device has not read is merged in, and the circles it brings open in this start
      params: [],
      surfaces: {},
    },
    {
      id:   'flushHistoryMirror', visibility: 'private', group: 'device',
      verb: 'flush-history-mirror',
      writes: { scope: 'device', what: 'control' },
      // THE HISTORY MIRROR WRITES WHAT IT HOLDS NOW, not in two seconds: the shells call it when the app goes to the
      // background, beside the local stores' own flush, so the last acts before the phone is put away reach the pod
      params: [],
      surfaces: {},
    },
    {
      id:   'restoreIntent', visibility: 'private', group: 'device',
      verb: 'restore-intent',
      writes: { scope: 'device', what: 'keys' },
      // The question: could anyone else still use the old device? Broken and lost run the same ceremony
      // and differ in what the screen says; adding means the other devices keep working, nothing retires.
      params: [
        { name: 'intent', kind: 'enum', of: ['broken', 'lost', 'adding'], required: true },
      ],
      surfaces: {},
    },
    {
      id:   'replaceDevice', visibility: 'private', group: 'device',
      verb: 'replace-device',
      writes: { scope: 'circle', what: 'keys' },   // widest of what it writes: retires the other devices in every circle and rotates keys
      // THE REPLACE CEREMONY (one ceremony for both restore intents — a phone that broke, a phone that
      // walked away): on THIS, the restored device, phrase-proven; retires every other device the
      // registry lists (and the first device's profile-derived addresses) in every circle, absorbs the
      // group-key history those devices could read, and rotates the key where this device is an admin.
      params: [
        { name: 'mnemonic', kind: 'secret', required: true },
      ],
      // CEREMONY-ONLY, like revokeDevice: reached through the replace-device flow.
      surfaces: {},
    },
    {
      id:   'confirmAloneInCircles', visibility: 'private', group: 'device',
      verb: 'confirm-alone',
      writes: { scope: 'device', what: 'control' },   // the restore's hold on this device, nothing leaves it
      // THE PERSON SAYS THEY WERE THE ONLY ONE IN A CIRCLE (the retire's finish screen, one tap): after a restore, a
      // circle with no pod and no other member can never have its hold answered, so the retire never finishes there. The
      // person's word lifts the hold for that one circle, only where the recovery file lists the circle with only this
      // person and the circle is still held; otherwise refused with the reason (not on the file's list, not held).
      params: [ { name: 'circleId', kind: 'string', required: true } ],
      surfaces: { slash: { command: '/alleen' } },   // a device op: on no bot's door, never delegable
    },
    {
      id:   'enrollDevice', visibility: 'private', group: 'device',
      verb: 'enroll-device',
      writes: { scope: 'person', what: 'keys' },   // this install's delegation, sealed to the person's owner root
      // The add-a-device CEREMONY (a host identity act, like restoreOwnerPhrase): restores the
      // owner root from the phrase — typed on THIS, the NEW device — and writes this install's
      // delegation blob, so the next boot derives per-circle keys from the delegation seed and
      // presents this device's own address in every circle. The phrase is SECRET-kind: the flow
      // pauses for it and the runner never persists it.
      params: [
        { name: 'mnemonic', kind: 'secret', required: true },
        { name: 'label',    kind: 'string' },
        // WHICH PERSONAS this device is handed (a list of persona ids, picked from the offer's sealed list — opened with
        // the phrase on this device); absent or empty = the default only, the low-trust device's set
        { name: 'personas', kind: 'object' },
        // …and whether the GENERAL persona comes too (absent = yes). Off only beside a picked persona: the first picked is
        // then the device's primary — the self it speaks as.
        { name: 'withDefault', kind: 'boolean' },
      ],
      // CEREMONY-ONLY: reached through the enroll-device flow (the first-run/settings shells
      // start it); no chat/slash surface — a phrase does not belong in a chat box.
      surfaces: {},
    },
    {
      id:   'buildEnrollOffer', visibility: 'private', group: 'device',
      reveals: 'keys',   // the offer is itself a credential: it adds a device
      verb: 'get',
      // The add-a-device OFFER (`onderling-enroll://`) shown on the EXISTING device as a QR/copy
      // string: relay hint + per-circle {id, handle, this device's per-circle address} — the
      // transport bootstrap the freshly enrolled device consumes after its ceremony. PUBLIC BY
      // DESIGN (no secret, no phrase — enrolling still takes the phrase, typed on the new device).
      params: [
        { name: 'relayUrl', kind: 'string' },
      ],
      // Reached from the my-data screen beside the enroll ceremony; not a chat/slash act.
      surfaces: {},
    },
    {
      id:   'revealOwnerPhrase', visibility: 'private', group: 'device',
      verb: 'reveal-owner-phrase',
      writes: { scope: 'device', what: 'keys' },   // shows the phrase; nothing is written
      // Shows the owner recovery phrase on the one device that keeps it (where the account was created, the words not
      // typed back yet). It asks for the DEVICE'S OWN LOCK first where one is set (decision 2026-12-13): the lock is not
      // the secret being shown, it is the difference between a device picked up unlocked and a person who knows its
      // code. Checked in the op, so a call past the screen asks too; a shell only paints the question. A device without
      // a lock answers `noLock`, and the screen offers one. Owner-only at the dispatch gate.
      params: [
        { name: 'lockCode', kind: 'secret', required: false },
      ],
      // No chat/slash surface, for the same reason as the ceremonies: a phrase does not belong in
      // a transcript. Reached from the my-data screen on both shells.
      surfaces: {},
    },
    {
      id:   'confirmOwnerPhrase', visibility: 'private', group: 'device',
      verb: 'confirm-owner-phrase',
      writes: { scope: 'circle', what: 'keys' },   // widest of what it writes: this device's keys, and its new address in each circle
      // THE WORDS TYPED BACK, every one: the person has them on paper, so this device stops keeping the root (the same
      // cutover a phrase ceremony makes). Its next start is a delegation start, and the words cannot be shown here again.
      // "Check my words" is restoreOwnerPhrase's check (checkOnly), on any device.
      params: [
        { name: 'mnemonic', kind: 'secret', required: true },
      ],
      surfaces: {},
    },
    {
      // NKN IS SWITCHED ON BY THE PERSON (decision 2026-12-03, "NKN per persona"): what the switches say for a persona,
      // the one reader's verdict, and whether nobody can reach the person (no connection point and NKN off). Read by the
      // contact screen, Settings and the Today card; never a screen's own reading of the store.
      // Typed as `/nkn` on this device; NOT an assistant tool (a route goes on by the person's own tap). On the box (its
      // shell hands no choices) it says plainly that it runs no NKN.
      id:   'getNknChoices', visibility: 'private', group: 'device', verb: 'list', reveals: 'none',
      params: [
        { name: 'persona', kind: 'string', required: false },   // which of you; absent = the primary; one not held is refused
      ],
      surfaces: { slash: { command: '/nkn' } },
    },
    {
      // A switch flipped: a contact's period, "my own devices", or the persona's own always. The choice is stored sealed on
      // this device and the persona's NKN client follows it at once.
      id:   'setNknChoice', visibility: 'private', group: 'device', verb: 'set-nkn-choice',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'scope', kind: 'enum', of: ['contact', 'ownDevices', 'persona'], required: true },
        { name: 'contactId', kind: 'string', required: false },   // the contact's key, for scope contact
        { name: 'period', kind: 'enum', of: ['hour', 'day', 'week', 'always', 'off'], required: true },
        { name: 'persona', kind: 'string', required: false },
      ],
      // typed as `/set-nkn`; a persona or contact this device does not hold is refused; `off` removes the choice
      surfaces: { slash: { command: '/set-nkn', body: 'flags' } },
    },
    {
      id:   'restoreOwnerPhrase', visibility: 'private', group: 'device',
      verb: 'restore-owner-phrase',
      writes: { scope: 'circle', what: 'keys' },   // widest of what it writes: the owner root on this device, and retiring this device's old row in the circle member map
      // The other direction: adopt an owner root from a phrase typed on THIS device. Distinct from
      // enrollDevice, which also writes a delegation blob for a device joining an existing account.
      params: [
        { name: 'mnemonic', kind: 'secret', required: true },
        // a check restores nothing: it says whether the phrase is the one this device already is (`alreadyYou`)
        { name: 'checkOnly', kind: 'boolean', required: false },
      ],
      surfaces: {},
    },
    {
      // The wizard a person types the phrase into: it runs restoreOwnerPhrase above, the one op that takes a phrase
      // onto this device. Declared beside it, so the phrase has one owner.
      id:   'restoreFromMnemonicWizard', visibility: 'private', group: 'device', verb: 'submit',
      writes: { scope: 'device', what: 'keys' },   // restores the identity onto this device
      params: [],
      surfaces: {
        slash: { command: '/restore-from-mnemonic' },
        chat:  { hint: 'recover from a saved mnemonic phrase (DESTRUCTIVE)' },
        page:  { kind: 'side-panel', title: 'Restore identity' },
      },
    },
    {
      id:   'grantSurface', visibility: 'private', group: 'admin',
      verb: 'grant-surface',
      writes: { scope: 'person', what: 'control' },   // a connection is the person's: the grants lane travels between their own devices
      // CONNECTIONS — a thing that is not this device (a screen, a bot, an always-on companion)
      // acting as you within limits you ticked. `ops` is the boundary: the pick IS the grant, and
      // nothing outside it verifies at the door. `reads` names which sections its lane may carry.
      params: [
        { name: 'viewPubKey', kind: 'string', required: true },
        // There is no list KIND in the vocabulary (string · number · boolean · enum · date · webid ·
        // file · image · secret · object). `schema` is the documented escape hatch — keywords the
        // per-kind switch does not model ride through it — so the array shape is declared there
        // rather than by inventing a kind, which would need its own home and guard.
        { name: 'ops',        kind: 'object', required: true, schema: { type: 'array', items: { type: 'string' } } },
        { name: 'reads',      kind: 'object' },
        { name: 'label',      kind: 'string' },
        { name: 'nonce',      kind: 'string' },
      ],
      // Owner-only and deliberately unreachable from chat: granting authority by talking to an
      // assistant is exactly the escalation this vocabulary exists to prevent.
      surfaces: {},
    },
    {
      id:   'revokeSurface', visibility: 'private', group: 'admin',
      verb: 'revoke-surface',
      writes: { scope: 'person', what: 'control' },   // a connection is the person's: the grants lane travels between their own devices
      // Unpairing. Revoke-wins: the grant stops working regardless of what the other side still holds.
      params: [
        { name: 'viewPubKey', kind: 'string', required: true },
      ],
      surfaces: {},
    },
    {
      id:   'listSurfaceGrants', visibility: 'private', group: 'admin',
      verb: 'list-surface-grants',
      // What is currently connected, and what each may do — the read behind the connections list.
      params: [],
      surfaces: {},
    },
  ],

  // ── FLOWS — the enroll-a-device ceremony, BORN a flow (the add-a-device model): one declared
  // step whose op does the whole ceremony; the reload after it lets boot finish the job by
  // existing machinery (derivation cutover · registry record self-heal · reopen · re-announce).
  // Declared effects are the consent surface: what this ceremony changes.
  flows: [
    {
      id: 'enroll-device',
      kind: 'ceremony',
      scope: 'device',
      labelKey: 'circle.enroll.title',
      effects: [
        { kind: 'overwrite', target: 'owner-root' },
        { kind: 'write',     target: 'device-delegation' },
        { kind: 'write',     target: 'registry' },
      ],
      produces: [
        { name: 'deviceId',       kind: 'string',  from: '$steps.ceremony.deviceId' },
        { name: 'reloadRequired', kind: 'boolean', from: '$steps.ceremony.reloadRequired' },
      ],
      // An add-device offer handed in (Me → Scan, a link, a paste) — optional: the phrase-only path has none.
      needs: [{ name: 'offer', kind: 'string', required: false }],
      steps: [
        // An offer handed in (Me → Scan read another device's add-device code) is kept first; without one the flow
        // goes straight to the phrase, as it always has.
        { id: 'stash', op: 'stashEnrollOffer', bind: { offer: { from: '$flow.needs.offer', optional: true } },
          next: { stashed: 'ceremony', 'no-offer': 'ceremony', 'bad-offer': null } },
        { id: 'ceremony', op: 'enrollDevice', labelKey: 'circle.enroll.ceremony' },
      ],
    },
    {
      id: 'restore-finish',
      kind: 'ceremony',
      scope: 'device',
      labelKey: 'circle.restore_finish.title',
      // THE RESTORE, END TO END, after the reload a phrase ceremony asks for: what came back → (nothing:
      // a file, or later) → the question → the replace ceremony for a broken or lost phone. Every branch
      // ends on a screen that says what happened; a quiet one for a broken phone, a plain one for a lost one.
      effects: [
        { kind: 'write', target: 'registry' },
        { kind: 'write', target: 'history-keys' },
        { kind: 'send',  target: 'circle-address-revoke' },
        { kind: 'send',  target: 'circle-key-rotate' },
      ],
      produces: [
        { name: 'circles',        kind: 'number', from: '$steps.status.circles' },
        { name: 'otherDevices',   kind: 'number', from: '$steps.status.otherDeviceCount' },
        { name: 'source',         kind: 'string', from: '$steps.source.source' },
        { name: 'intent',         kind: 'string', from: '$steps.intent.intent' },
        { name: 'retiredDevices', kind: 'string', from: '$steps.retire.retiredDevices' },
        { name: 'retiredIn',      kind: 'number', from: '$steps.retire.circles' },
      ],
      steps: [
        { id: 'status', op: 'restoreStatus', labelKey: 'circle.restore_finish.step_status',
          next: { ready: 'intent', empty: 'source' } },
        { id: 'source', op: 'restoreSource', labelKey: 'circle.restore_finish.step_source',
          next: { ok: 'intent', later: null, 'not-your-file': null, 'unreadable-file': null, 'pod-empty': null, 'pod-failed': null, 'pod-opening': null, 'issuer-required': null, error: null } },
        { id: 'intent', op: 'restoreIntent', labelKey: 'circle.restore_finish.step_intent',
          next: { broken: 'retire', lost: 'retire', adding: null, error: null } },
        { id: 'retire', op: 'replaceDevice', labelKey: 'circle.replace.ceremony' },
      ],
    },
    {
      id: 'replace-device',
      kind: 'ceremony',
      scope: 'device',
      labelKey: 'circle.replace.title',
      effects: [
        { kind: 'write', target: 'registry' },
        { kind: 'write', target: 'history-keys' },
        { kind: 'send',  target: 'circle-address-revoke' },
        { kind: 'send',  target: 'circle-key-rotate' },
      ],
      produces: [
        { name: 'retiredDevices', kind: 'string',  from: '$steps.ceremony.retiredDevices' },
        { name: 'circles',        kind: 'number',  from: '$steps.ceremony.circles' },
        { name: 'historyKeys',    kind: 'number',  from: '$steps.ceremony.historyKeys' },
      ],
      steps: [
        { id: 'ceremony', op: 'replaceDevice', labelKey: 'circle.replace.ceremony' },
      ],
    },
    {
      id: 'claim-companion',
      kind: 'ceremony',
      scope: 'device',
      labelKey: 'circle.companionClaim.title',
      effects: [
        { kind: 'send',  target: 'companion-claim' },
        { kind: 'write', target: 'registry' },
      ],
      produces: [
        { name: 'node', kind: 'string', from: '$steps.ceremony.node' },
      ],
      // The claim line handed in (Me → Scan read it) — optional: without it the flow asks for it, as before.
      needs: [{ name: 'claim', kind: 'string', required: false }],
      steps: [
        { id: 'ceremony', op: 'claimCompanion', labelKey: 'circle.companionClaim.ceremony',
          bind: { claim: { from: '$flow.needs.claim', optional: true } } },
      ],
    },
    {
      id: 'revoke-device',
      kind: 'ceremony',
      scope: 'device',
      labelKey: 'circle.revoke.title',
      effects: [
        { kind: 'write', target: 'registry' },
        { kind: 'send',  target: 'circle-address-revoke' },
      ],
      produces: [
        { name: 'deviceId', kind: 'string', from: '$steps.ceremony.deviceId' },
        { name: 'circles',  kind: 'number', from: '$steps.ceremony.circles' },
      ],
      steps: [
        { id: 'ceremony', op: 'revokeDevice', labelKey: 'circle.revoke.ceremony' },
      ],
    },
  ],

  views: [
    // four list-type views. These let the
    // household web surface (`PLAN-gui-chat-uplift.md` Slice A) render
    // one section per canonical list-type.  `addItem` / `markComplete`
    // `removeItem` surface in each section via renderWeb's type
    // enum fallback (see DESIGN-navmodel-sketch.md). No impact
    // on renderChat output (toolCatalogue + systemPrompt unchanged).
    //
    // adoption (2026-05-21) — `dataSource` makes the
    // per-section list skill EXPLICIT.  The four list-types could
    // rely on `fetchSectionItems`'s rule-b default
    // (`listOpen({type, ...filter})`) but the manifest-author intent
    // is to drive section→skill mapping declaratively; this also
    // future-proofs against any default-fallback change.  (Tasks
    // are the tasks app's: its own sections list them.)
    {
      id: 'shopping', title: 'Shopping', type: 'shopping', filter: { open: true },
      dataSource: { skillId: 'listOpenItems', args: { type: 'shopping' } },
    },
    {
      id: 'errand',   title: 'Errands',  type: 'errand',   filter: { open: true },
      dataSource: { skillId: 'listOpenItems', args: { type: 'errand'   } },
    },
    {
      id: 'repair',   title: 'Repairs',  type: 'repair',   filter: { open: true },
      dataSource: { skillId: 'listOpenItems', args: { type: 'repair'   } },
    },
    {
      id: 'schedule', title: 'Schedule', type: 'schedule', filter: { open: true },
      dataSource: { skillId: 'listOpenItems', args: { type: 'schedule' } },
    },
    // Members section — LIMITATION (signal for):
    //
    //   introduced `readOnly: true` to suppress creative
    //   affordances on sections without a list-skill. then
    //   made `register` a creative verb so `registerName` auto-
    //   surfaces here.  These two collide: setting `readOnly: true`
    //   here would suppress the `registerName` affordance (the
    //   only way to populate a member from the UI), but leaving
    //   `readOnly` off leaves the section's items list empty
    //   (listOpen's KNOWN_TYPES guard rejects 'contact'; no
    //   listMembers/listContacts skill exists yet).
    //
    //   Three paths could unblock this cleanly:
    //     (a) add a list-contacts skill + `dataSource: { skillId:
    //         'listContacts' }` here;
    //     (b) widen listOpen's KNOWN_TYPES to include 'contact';
    //     (c) split so readOnly suppresses ONLY non-register
    //         creative verbs (less coherent — the substrate would
    //         need per-verb flags).
    //
    //   Until then we keep members as-is: registerName affordance
    //   visible, items list empty (V0 gap acknowledged in
    //   web/main.js).  `test/navmodel.test.js` § members section
    //   pins the registerName-affordance expectation.
    { id: 'members',  title: 'Members',  type: 'contact' },
  ],

  slashGrammar: {
    // Strip ONE leading prefix.  Matches `regexCommands.js`
    // ADDRESSED_PREFIX_RE: /^(?:@household\s+|\/|!)/i.
    addressedPrefixes: ['@household\\s+', '/', '!'],

    // "what do we need [in/at <where>]?" / "wat hebben we nodig …" →
    // listOpen({ type: 'shopping' }).  Matches WHAT_DO_WE_NEED_RE.
    specials: [{
      pattern: '^(?:what\\s+do\\s+we\\s+need|wat\\s+hebben\\s+we\\s+nodig)\\b.*$',
      flags:   'i',
      skillId: 'listOpenItems',
      args:    { type: 'shopping' },
    }],

    // Mirrors `regexCommands.js` TYPE_ALIASES (EN + NL).  The `task` key
    // here resolves to the LIST type 'errand' (grammar, unchanged);
    // the new `task` ITEM type is reached via the addTask verb, not
    // this alias map.
    typeAliases: {
      shopping:     'shopping',
      groceries:    'shopping',
      buy:          'shopping',
      boodschappen: 'shopping',
      winkel:       'shopping',
      errand:       'errand',
      task:         'errand',
      todo:         'errand',
      klusje:       'errand',
      boodschap:    'errand',
      repair:       'repair',
      fix:          'repair',
      reparatie:    'repair',
      repareren:    'repair',
      schedule:     'schedule',
      event:        'schedule',
      appointment:  'schedule',
      agenda:       'schedule',
      afspraak:     'schedule',
    },
    defaultType: 'shopping',
  },
};

export default householdManifest;
