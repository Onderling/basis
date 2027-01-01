/**
 * basis — own manifest.
 *
 * The chat shell composes OTHER apps' manifests at runtime via
 * `manifestMerge`.  Its own manifest declares ops the shell itself
 * owns (thread management, mute, etc.) — populated in phase v0.2+.
 * v0.1 ships a minimum manifest so the validator passes.
 *
 * Per `Project Files/basis/coding-plan.md` § Phase v0.1.
 */

export const basisManifest = {
  app:        'basis',
  // The network hosts this app's code reaches: the sign-in issuers it offers as presets (reached when
  // the person picks one), and Telegram's bot API for a box's alert chat (only when the box's operator set
  // one). The person's own pod and relay are endpoints they configure, not fixed hosts.
  hosts:      ['login.inrupt.com', 'solidcommunity.net', 'solidweb.org', 'api.telegram.org'],
  itemTypes:  ['chat-thread', 'chat-message'],

  // B · Layer 1 — domain (non-atom) verb: `help` (meta / shell command).
  // Every other op maps to an SDK atom.
  domainVerbs: { help: 'read', undo: 'write', 'remove-everything-here': 'write' },

  // §1a (declared-authoritative capability surface): INTENTIONALLY no `nouns` block.
  // This is the shell/unifier manifest — every op is an app-level command (help/settings/
  // mute/newthread/…) that names NO item noun, so it has ZERO (atom × noun) capabilities to
  // curate. The person's pages (the screen ops) are a device setting kept as versions, not
  // items in a store, so they name no noun either. Adding `nouns:{}` would flip it to
  // declared-authoritative and silently DROP any future chat-thread/chat-message capability.
  // The `noun-declaration discipline` fitness guard (test/atom-discipline.test.js) enforces
  // exactly this: a `nouns` block is required the moment an op here starts naming a noun (via
  // appliesTo.type or a `type`-enum param), not before.

  operations: [
    /**
     * `/help` — list every command available in the merged catalogue.
     *
     * Chat-shell built-in (handled locally by the web entry; not
     * routed to any app agent).  The handler lives in
     * `src/core/localBuiltins.js` and introspects the merged catalogue
     * to produce its reply, so it picks up new apps automatically.
     */
    {
      id:    'help', visibility: 'authenticated',
      group: 'help',
      verb:  'help',
      params: [],
      surfaces: {
        slash: { command: '/help' },
        chat:  {
          reply: 'text',
          hint:  'list every available command',
        },
      },
    },
    {
      id:    'help-with', visibility: 'authenticated',
      group: 'help',
      verb:  'add',
      writes: { scope: 'device', what: 'content' },   // a thread on this device; the post itself is not touched
      params: [
        { name: 'postId', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/help-with' },
        chat:  {
          reply: 'text',
          hint:  'Open a private thread on this device about a pinboard post (postId); nothing is sent to its writer.',
        },
      },
    },

    /*
     * Feedback is an EXTERNAL bot (its own repo, github.com/Onderling/feedback). It is not a slash
     * command and basis carries none of its code: a bot reaches basis as a contact that exposes its
     * skills, like any other bot. The manifest is the source of truth for surfaces (invariant #4);
     * an op with no live surface does not belong here.
     */

    /**
     * `/newthread <name>` — create a new chat thread.
     *
     * Default filter is wildcard ({}); the user can refine via the
     * sidebar's Configure (rename / filter / permissions) — v0.3+.
     * After creation, the new thread becomes active.
     */


    /**
     * `/help-with <post-id>` — v0.7.cc.  Spawn (or activate) a chat
     * thread whose filter targets a specific pinboard post.  The user
     * who tapped "Ik help" on Anne's post ends up in a private
     * thread on that post.  Chat-shell builtin (no
     * pinboard-side skill needed: filters on itemRef.id).
     */


    /**
     * `/threads` — list every chat thread in the workspace.
     */


    /**
     * `/dm <webid>`. Slash-only entry in the
     * basis manifest; the per-row [DM] button is declared in
     * pinboard's mock manifest because that's where the 'contact' and
     * 'member' item types live (appliesTo validates against
     * itemTypes).  Chat-shell-internal — main.js intercepts the
     * button + localBuiltins handles the slash.
     */


    /**
     * `/embed <itemId> [--claim]` — v0.5 J7 demo.  Posts an embed-
     * card to the active thread using the snapshot returned by the
     * item's `cardSnapshotSkill`. `--claim` is the sender
     * claim-on-behalf path (per OQ-5): the embed is issued AND
     * claimed by the sender atomically.  Without `--claim`, the
     * receiver claims via the [Claim] button on the rendered card.
     */
    {
      id:    'embed', visibility: 'authenticated',
      verb:  'add',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'itemId', kind: 'string',  required: true,
          // bare `/embed` → list household chores (default app);
          // user can switch app via /apps before invoking.  Each row
          // becomes a [pick] button that auto-submits.
          pickerSource: { listOp: 'listOpen', appOrigin: 'household' } },
        { name: 'claim',  kind: 'boolean', required: false },
        // Which app's item — the row action knows (the card carries its origin) and says so, instead of
        // letting the snapshot search take whichever app declares one first.
        { name: 'app',    kind: 'string',  required: false },
      ],
      surfaces: {
        slash: { command: '/embed', body: 'flags' },
        chat:  {
          reply: 'embed-card',
          hint:  'Put a card of an item (itemId) in this conversation; claim only marks the card as yours.',
        },
        // A ROW ACTION on the item, not an entry in the "+".
        //
        // It was a "+" entry, and could not work as one: it takes `itemId`, so the menu opened a form
        // asking a person to type an id. Nobody knows item ids. A picker would have been a new surface
        // for a question the app already answers — the item is on the screen, and it knows its own id.
        // So "share this in the conversation" lives ON the task, the post, the event; the "+" is for
        // things that do not exist yet, and this is for things that do.
        ui: { control: 'button', labelKey: 'circle.item.share' },
      },
      // ANY item with a card, deliberately typeless. `appliesTo.type` is validated against the
      // declaring app's OWN `itemTypes`, and rightly — an app may not claim to act on nouns it does
      // not define. But this action is not about a noun: putting a thing in the conversation is true
      // of a task, an event, a file and a post alike, and none of them are basis's to declare. An
      // `appliesTo` with no type is the contract's existing way to say "any item" (`matchesAppliesTo`
      // returns true when type is absent), which is exactly what a device-level row action means.
      appliesTo: {},
    },

    /**
     * `/embed-file` — file-card.  v0.7.13: three modes:
     *   embed-file --path=<existing> → look up via folio's
     *                                    getFileSnapshot; embed the
     *                                    real file metadata
     *   /embed-file --pick             → opens browser File API
     *                                    picker; user selects local
     *                                    file; reads bytes inline
     *   /embed-file --name=X [...]     → synthesises (back-compat)
     *
     * --share=<peer> routes the card to the peer's thread.
     */
    {
      id:    'embed-file', visibility: 'authenticated',
      verb:  'add',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'path',  kind: 'string',  required: false },
        { name: 'pick',  kind: 'boolean', required: false },
        { name: 'name',  kind: 'string',  required: false },
        { name: 'mime',  kind: 'string',  required: false },
        { name: 'share', kind: 'string',  required: false },
      ],
      surfaces: {
        slash: { command: '/embed-file', body: 'flags' },
        chat:  { reply: 'embed-card', hint: 'Put a file card in this conversation: path of a file in your files, or pick to choose one now.' },
        // (J4) — attach-menu entry "Bestand". The projected file entry is the
        // ONE the web composer routes back through the media pipeline
        // (createMediaEmbed / sealed upload); every other entry dispatches
        // straight to callSkill. `itemType: 'file'` names the attachable noun.
        // `via: 'media'` — this entry does NOT go through dispatch. The composer hands it to the media
        // pipeline (`onAttachMedia`), so the circle's dispatch catalogue has no say over whether it
        // works, and a surface gating attach entries on that catalogue must not hide this one.
        // Declared here rather than hardcoding the op id in the shell + the probe, which had already
        // begun to disagree about it (2026-08-28).
        attach: { label: 'circle.attach.file', itemType: 'file', group: 'media', via: 'media' },
      },
    },

    /**
     * `/embed-time` — appointment maker.  v0.7 catch-up: user F:
     * "calendar lookup as an appointment maker (can be shared with
     * others too)".  Until a real calendar app exists, /embed-time
     * CREATES an appointment card client-side with the supplied
     * title + when + duration + location, optionally shared with a
     * peer.  Future: when a calendar app exists, /embed-time accepts
     * either an existing eventId (lookup) OR creation params.
     */
    {
      // The person's own week overview: their clock runs it — a planned row in their own store, switched on Mij →
      // Gepland — while the app is open. Not typed, not a button: `internal` keeps it out of coverage and the drawer.
      id:    'personWeekOverview', visibility: 'authenticated',
      verb:  'list',
      params: [{ name: 'occurrence', kind: 'string', required: false }],
      surfaces: { internal: true },
    },
    {
      id:    'embed-time', visibility: 'authenticated',
      verb:  'add',
      writes: { scope: 'circle', what: 'content' },
      params: [
        { name: 'title',    kind: 'string', required: true  },
        { name: 'when',     kind: 'date',   required: true  },
        { name: 'duration', kind: 'string', required: false },
        { name: 'location', kind: 'string', required: false },
        { name: 'share',    kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/embed-time', body: 'flags' },
        chat:  { reply: 'embed-card', hint: 'Make an appointment (title, when) and put its card in this conversation.' },
        // (J4) — attach-menu entry "Afspraak". Its required params (title
        // when) trip the composer's form machinery (buildFormSpec) on tap, then
        // dispatch — exactly like `/embed-time` with no flags does today.
        attach: { label: 'circle.attach.appointment', itemType: 'event', group: 'media',
          // the form it opens, in a person's words (not the op's param names)
          fields: [
            { name: 'title', kind: 'text', labelKey: 'circle.attach.appt_title' },
            { name: 'when', kind: 'date', labelKey: 'circle.attach.appt_when' },
            { name: 'duration', kind: 'text', labelKey: 'circle.attach.appt_duration' },
            { name: 'location', kind: 'text', labelKey: 'circle.attach.appt_location' },
            { name: 'share', kind: 'text', labelKey: 'circle.attach.appt_share' },
          ] },
      },
    },

    /**
     * `/logs [--since=...] [--app=X] [--type=Y] [--mute=app:type]` —
     * v0.7.1 D.1 network-events log.  Lists every event the
     * EventRouter delivered in the last 14 days (OQ-7.B retention),
     * with optional filter flags.  `--mute=app:type` adds a kind to
     * the mute set + reports.  Without args, shows the 20 most-recent
     * events.
     */
    {
      id:    'logs', visibility: 'private',
      verb:  'list',
      params: [
        { name: 'app',   kind: 'string', required: false },
        { name: 'type',  kind: 'string', required: false },
        { name: 'actor', kind: 'string', required: false },
        { name: 'since', kind: 'string', required: false },
        { name: 'mute',  kind: 'string', required: false },
        { name: 'limit', kind: 'number', required: false },
      ],
      group: 'overview',
      surfaces: {
        slash: { command: '/logs', body: 'flags' },
        chat:  { reply: 'list', hint: 'Recent events from the apps here, filtered by app, type, actor or since; mute=app:type hides a kind from now on.' },
      },
    },

    /**
     * `/scan-qr` — open the camera + scan a QR code (2026-05-27).
     * Pure UI host-op: the chat-shell catches this in localBuiltins,
     * triggers `openQrScanner()`, and the scanner modal classifies the
     * scanned text against the registered URI schemes (onderling-contact://,
     * onderling-invite://, …).  Web shell renders nothing today — the
     * platform-specific implementation lives in
     * apps/basis-mobile (and a future browser implementation
     * via getUserMedia + jsQR if desired).
     */
    /**
     * Feedback about the app: opens the feedback contact's thread (the build's card, seeded into every fresh install)
     * with "[<screen> · <version>] " prefilled — the person writes and sends it themselves, nothing is collected or
     * sent on its own. No card in the build: the door says so, honestly, and stays (testers report the gap). Its
     * doors: `/feedback` in any composer, the "+" sheet, the foot of Instellingen. Its reach is the opener's own thread.
     */
    {
      id:    'feedback', visibility: 'authenticated',
      verb:  'get',   // it opens a thread and writes nothing
      params: [
        { name: 'screen', kind: 'string' },
      ],
      // offered in a circle and in the person's own "+"; its BUTTON only in the "+" (attach.buttonIn narrows)
      scopes: ['circle', 'own'],
      surfaces: {
        slash:  { command: '/feedback' },
        chat:   { reply: 'text', hint: 'open the thread to Onderling to give feedback about the app; never sends anything itself' },
        attach: { label: 'circle.feedback.plus', buttonIn: ['own'] },
      },
    },

    {
      id:    'scanQr', visibility: 'authenticated',
      reveals: 'none',
      group: 'device',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/scan-qr' },
        chat:  { reply: 'text', hint: 'open the camera to scan a QR' },
      },
    },

    /**
     * `/find <text>` — v0.7.5 user-requested search.  Fans across
     * apps with `surfaces.chat.search.searchSkill` declarations;
     * queries cached items first (instant).  An [Extensive search]
     * button on the result surfaces deeper queries (pod/network)
     * when those skills land.
     */
    {
      id:    'find', visibility: 'authenticated',
      verb:  'list',
      params: [
        { name: 'query', kind: 'string', required: true },
      ],
      group: 'overview',
      surfaces: {
        slash: { command: '/find' },
        chat:  { reply: 'find', hint: 'Search everything the apps keep on this device for a query.' },
      },
    },

    /**
     * `/brief` — v0.7 morning-brief aggregator.  Fans across all
     * enabled apps that declare `surfaces.chat.brief.summarySkill`
     * ; aggregates replies into a single brief-shape card.
     * Cache TTL: 60s per OQ-7.A (use --refresh / click [Refresh] to
     * bypass).
     */
    {
      id:    'brief', visibility: 'authenticated',
      verb:  'list',
      params: [
        { name: 'refresh', kind: 'boolean', required: false },
      ],
      group: 'overview',
      surfaces: {
        slash: { command: '/brief', body: 'flags' },
        chat:  { reply: 'brief', hint: 'morning summary across all apps' },
      },
    },


    /**
     * `/signin` — v0.6.2 external-flow demo (J6 framework).
     *
     * Opens a mock external page that simulates an OIDC sign-in
     * round-trip; the callback wakes this thread with a fake
     * webid.  Real Inrupt OIDC binding lands when @onderling/oidc-session
     * is composed into the chat-shell (v0.7+).
     */
    {
      id:    'signin', visibility: 'private',
      group: 'identity',
      verb:  'add',
      writes: { scope: 'device', what: 'control' },
      params: [
        { name: 'issuer', kind: 'string', required: false },
      ],
      surfaces: {
        // No CHAT surface, deliberately (2026-09-01). Signing in navigates the browser to an issuer;
        // that is an act a person takes, not one a model proposes on their behalf, and a tool the LLM
        // can call is a tool it can call unprompted. The panel reaches it through the waist like any
        // other op — the door is the screen, not the sentence. `deleteFromPod` in folio's manifest is
        // the same shape for the same reason.
        slash: { command: '/signin', body: 'flags' },
      },
    },

    /**
     * `/apps` — v0.6 OQ-4.B chat-inline app-toggle.  Subcommands:
     *   /apps             → list every catalogue app + enabled state
     *   /apps on <name>   → enable an app
     *   /apps off <name>  → disable an app
     *
     * Disabled apps disappear from /help + dispatches fail with a
     * friendly error.  Toggle persists across reloads.  Side-panel
     * UI lands with RN port (v0.6.7+).
     */
    /**
     * `/reset-thread` — v0.7.-followup. Clears the active
     * thread's message history (in-memory + IDB).  Useful when
     * accumulated routed-event bubbles polluted Main during the
     * permissive-filter era.  Future: replace with per-thread
     * settings panel.
     */


    /**
     * `/whoami` — v0.7.. Returns the current Solid webid (if
     * signed in) or a hint to /signin.
     */
    {
      id:    'whoami', visibility: 'authenticated',
      group: 'identity',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/whoami' },
        chat:  { reply: 'text', hint: 'Show which pod account (webid) you are signed in with.' },
      },
    },

    /**
     * `/me` — v0.7.P3a.  Shows the user's persistent agent identity
     * info: chat-agent stableId + pubKey + NKN address.
     *
     * D / consumer-switch (second surface) — the "Me" op ALSO
     * surfaces as the "Mij" (Me) profile screen, the top-level self
     * surface (handle · skills · location).  Declaring `surfaces.page`
     * makes the manifest the source of truth for that screen's header:
     * the Me panel (the persona button's window) derives its
     * label from renderWeb(manifest).pages[].labelKey via t(), instead
     * of a hardcoded tr('circle.profile.title').  `kind: 'screen'` (a
     * full nav destination, not a side-panel/modal); `route` is the
     * mobile nav route carried for renderMobile (the web adapter ignores
     * it).  `title` stays as the English fallback for consumers without
     * a t() (renderWeb's Page.title passthrough).
     */
    {
      id:    'me', visibility: 'authenticated',
      group: 'identity',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/me' },
        chat:  { reply: 'text', hint: 'show your agent identity (pubKey, NKN address)' },
        page:  { kind: 'screen', route: 'mij', title: 'Me', labelKey: 'circle.profile.title' },
      },
    },

    /**
     * `/send-file <peer-addr>` — v0.7.P3f.  Opens a file picker;
     * dispatches the picked file via a chat-p2p envelope (subtype
     * 'file-share') to the peer.  Receiver renders a file-card embed
     * in Main with [Download]/[Save to my pod] buttons.  Small
     * files (under ~512 KB) inline as base64; larger require a pod
     * URL (deferred).  Peer can be an NKN address or (when WebID
     * resolution succeeds) a webid.
     */
    {
      id:    'send-file', visibility: 'authenticated',
      // sent in a circle and in a contact thread; its BUTTON only in a contact thread (attach.buttonIn narrows)
      scopes: ['circle', 'contact'],
      group: 'connectivity',
      verb:  'add',
      writes: { scope: 'circle', what: 'content' },   // delivered to another person: it leaves this person, the widest reach of the three
      params: [
        { name: 'peer', kind: 'string', required: true },
        { name: 'contactId', kind: 'string', required: false },   // from a contact's thread: whose contact they are
      ],
      surfaces: {
        slash: { command: '/send-file', body: 'flags' },
        chat:  { reply: 'text', hint: 'Send a file to one person: opens the file picker; peer is their address or webid.' },
        // the sent file's own bubble carries this act's state (its delivery chip); the shared act strip stays quiet
        actState: 'bubble',
        // the "+" in a CONTACT thread (Frits: one attach affordance everywhere; a walk found no way to send a file to a
        // contact but the slash): the same projector the circle composer reads, offered only where a contact is
        attach: { label: 'circle.attach.file', itemType: 'file', group: 'media', buttonIn: ['contact'] },
      },
    },

    /**
     * `/lookup-peer <webid>` — v0.7.P3d.  Resolves a peer's NKN
     * address by fetching their WebID profile + reading the
     * onderling:peerAddr triple from their pod's identity.ttl file.
     * Used to bridge webid → NKN cross-peer (so users don't have
     * to paste raw NKN addresses).
     */
    {
      id:    'lookup-peer', visibility: 'authenticated',
      group: 'connectivity',
      verb:  'list',
      params: [
        { name: 'webid', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/lookup-peer', body: 'flags' },
        chat:  { reply: 'text', hint: 'resolve a peer\'s NKN address from their webid' },
      },
    },

    /**
     * `/publish-peer` — v0.7.P3d.  Re-publishes the user's NKN
     * address to their pod's identity.ttl (auto-runs on sign-in;
     * this command is for a manual re-publish).
     */
    {
      id:    'publish-peer', visibility: 'authenticated',
      group: 'connectivity',
      verb:  'add',
      writes: { scope: 'person', what: 'control' },
      params: [],
      surfaces: {
        slash: { command: '/publish-peer' },
        chat:  { reply: 'text', hint: 'publish your NKN address to your pod' },
      },
    },

    /**
     * `/security-status` — v0.7.P3d.  Reports SecurityLayer state:
     * wired? known peers? identity pubKey + stableId.  Post-factory-
     * migration: also reports mute count, audit chain size, claim
     * binding, vault encryption — everything the secure-agent factory
     * has wired.
     */
    {
      id:    'security-status', visibility: 'private',
      group: 'diagnostics',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/security-status' },
        chat:  { reply: 'text', hint: 'show cryptography state (signed/encrypted peer messages)' },
      },
    },

    /**
     * A1 (2026-05-23) — relay-server configuration.  basis uses
     * NKN by default; a WebSocket relay can be added as a second
     * cross-peer transport.  Frits 2026-05-23: "users must be able to
     * choose either relay or nkn when connecting through internet."
     *
     *   /connection-point <ws://ip:port>   persist + connect to a relay
     *   /connection-point --clear          disconnect + clear persisted URL
     */
    /**
     * A relay operator's tester code, kept with that relay's address (`src/v2/relayCodes.js`, the device vault):
     * sent on every register to that relay and to no other. Never shown after entry, never in a log or an error.
     * NO surface at all: a typed slash line is written to the thread, the screen and the history before it runs (and a
     * contact thread sends it on), and a chat surface would hand it to a model. Only the shells' own field, the invite
     * link and the box's ONDERLING_RELAY_CODE call it; a door is refused (not on any door's map). Blank or `clear`
     * removes it.
     */
    {
      id:    'set-relay-code', visibility: 'private',
      group: 'device',
      verb:  'submit',
      writes: { scope: 'device', what: 'control' },
      params: [
        { name: 'code',  kind: 'string',  required: false },
        { name: 'url',   kind: 'string',  required: false },
        { name: 'clear', kind: 'boolean', required: false },
      ],
      // one device's own value, not a synced item: the last write on this device is the code
      resolves: [{ field: 'code', policy: 'content' }],
      surfaces: {},
    },
    {
      id:    'set-relay', visibility: 'private',
      group: 'device',
      verb:  'submit',
      writes: { scope: 'device', what: 'control' },
      params: [
        { name: 'url',   kind: 'string',  required: false },
        { name: 'clear', kind: 'boolean', required: false },
      ],
      surfaces: {
        // the typed name says what a person reads (a connection point); the op id stays
        slash: { command: '/connection-point', body: 'flags' },
        chat:  { reply: 'text', hint: 'set the relay URL (or --clear to drop it)' },
        // Objective D / Surface 4 — first LIVE consumer of openPagePanel's
        // simple-form path (web `pagePanel.js`).  The docked side-panel auto-builds
        // a form from these params (url · clear) and dispatches via callSkill.
        // `title` is the English fallback; a consumer with a t() localises via
        // `labelKey` (as the running my-data control does when it opens the panel).
        page:  { kind: 'side-panel', title: 'Relay server', labelKey: 'circle.mydata.relay_set' },
      },
    },

    /**
     * A1 — transport routing choice.  When both NKN + relay are
     * connected, picks which one sendToPeer uses.
     */
    {
      id:    'transport-mode', visibility: 'private',
      // a control the shells paint themselves: the coverage snapshot cannot see it, so the op says where it is
      control: { handBuilt: 'settings: the choice of how this device connects (web and phone)' },
      group: 'device',
      verb:  'submit',
      writes: { scope: 'device', what: 'control' },
      params: [
        { name: 'mode', kind: 'enum', of: ['nkn', 'relay', 'both'], required: true },
      ],
      surfaces: {
        slash: { command: '/transport-mode' },
        chat:  { reply: 'text', hint: 'Choose the mode for messages to others: nkn, relay or both.' },
      },
    },

    /**
     * A1 — status reporter for both transports.  Shows NKN + relay
     * state side-by-side: connected? address? URL? + current mode.
     */
    {
      id:    'transports', visibility: 'private',
      reveals: 'none',
      group: 'device',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/transports' },
        chat:  { reply: 'record', hint: 'show NKN + relay transport status' },
      },
    },

    /**
     * REMOVE EVERYTHING FROM THIS DEVICE: the person's own way to take Basis off a device (no server account exists to
     * delete). Asked twice in the shell (the button, then the confirm that says what goes and what stays), and refused
     * here without `confirmed`. It marks and restarts; the next start clears before any store opens
     * (`src/v2/removeEverythingHere.js`). No chat or slash surface: a clear of everything is a tap, never a typed or
     * suggested line. The box hands in no device and says so.
     */
    {
      id:    'remove-everything-here', visibility: 'private',
      group: 'device',
      verb:  'remove-everything-here',
      writes: { scope: 'device', what: 'keys' },   // the widest of what goes: this device's keys, stores and files
      params: [
        { name: 'confirmed', kind: 'boolean', required: true },
      ],
      surfaces: {},
    },

    /**
     * first consumer of surfaces.page. Opens a
     * Settings side-panel where the user can change locale + a few
     * other preferences without typing slashes.  V0 proves the panel
     * infra works; future settings (transport-mode picker, mute
     * audit, identity rotation date) layer in.
     */
    {
      id:    'settings', visibility: 'private',
      group: 'device',
      // with `lang` it switches the app's language on this device (`settingsHandler`): a write, never a read
      verb:  'update',
      writes: { scope: 'device', what: 'preference' },
      // one device's own choice, not a synced item: the last write on this device is the language
      resolves: [{ field: 'lang', policy: 'content' }],
      params: [
        {
          name: 'lang',
          kind: 'enum',
          of:   ['en', 'nl'],
          required: false,
        },
      ],
      /**
       * Connectivity Phase 4 §9 — circle/admin transport + route + policy controls, ADDED to
       * the existing settings op as MANIFEST controls (invariant #4 — declared here, never a
       * per-shell switch). Both shells (web `circleSettings.js` + RN `CircleSettingsScreen.js`)
       * render this list; the ONE new mechanism is `enabledWhen` — a predicate folded over the
       * circle's route + data-policy (`src/v2/circleSettingsControls.js`, reusing C9's
       * `resolveCircleDataPolicy`) that greys out incompatible options per the §7 route ×
       * capability matrix. `scope` marks a control device-applied (dispatches the transport/relay
       * op) vs circle-policy (`policyField`, saved with the rest of the policy).
       */
      controls: [
        // Transport-mode picker — device-scoped; dispatches the `transport-mode` op. Relay first: the
        // hosted build ships with a relay preset and the first walks showed NKN degrading while the relay
        // held (2026-09-07), so the relay is what "standaard" means now; `nkn` stays always available;
        // `relay`/`both` grey out with no relay endpoint (optionEnabledWhen: 'transportAvailable').
        {
          id: 'transport-mode', kind: 'choice', scope: 'device',
          opId: 'transport-mode', arg: 'mode', of: ['relay', 'nkn', 'both'],
          labelKey: 'circle.settings.transportMode', hintKey: 'circle.settings.transportMode_hint',
          optLabelPrefix: 'circle.settings.transportMode_opt',
          enabledWhen: 'always', optionEnabledWhen: 'transportAvailable',
        },
        // Relay endpoint — device-scoped; dispatches the `set-relay` op (blank clears).
        {
          id: 'relay-endpoint', kind: 'text', scope: 'device',
          opId: 'set-relay', arg: 'url',
          labelKey: 'circle.settings.relayEndpoint', hintKey: 'circle.mydata.relay_hint',
          enabledWhen: 'always',
        },
        // Wake nudges — device-scoped, ON by default (docs/decisions.md 2026-07-31: off by default would
        // leave most people silently without notifications). On registers this device's push token on
        // the relay so a pending message can send a CONTENTLESS wake through the platform's push
        // service; the hint says what that service learns (that something is pending, and when — never
        // from whom or what) and what the relay you use learns (that your circles there are one
        // device). Greys out where the platform has no OS push path (web: an open tab receives live).
        {
          id: 'wake-nudges', kind: 'toggle', scope: 'device',
          opId: 'wake-nudges', arg: 'enabled', stateKey: 'wakeNudges',
          labelKey: 'circle.settings.wakeNudges', hintKey: 'circle.settings.wakeNudges_hint',
          disabledHintKey: 'circle.settings.wakeNudges_disabled',
          enabledWhen: 'pushCapable',
        },
        // What this circle's conversation contains — circle-policy field, admin-only, options resolved
        // from the entry-kind registry at render time (`optionsFrom`). Added 2026-07-29 as decision 3's
        // missing surface: the axis was persisted and read, and `setConversationKind` had no call site,
        // so nobody — admin included — could change it (S3/J-CW5).
        {
          id: 'conversation-kinds', kind: 'multi', scope: 'circle', policyField: 'conversationKinds',
          optionsFrom: 'conversationKinds', adminOnly: true,
          labelKey: 'circle.settings.conversationKinds',
          hintKey: 'circle.settings.conversationKinds_hint',
          enabledWhen: 'always',
        },
        // Decision 4 — the per-kind "tell me" default for the lines the conversation renders from the
        // log (removed / promoted / demoted / someone joined / a decision opened); members override privately.
        {
          id: 'notices', kind: 'multi', scope: 'circle', policyField: 'notices',
          optionsFrom: 'notices', adminOnly: true,
          labelKey: 'circle.settings.notices',
          hintKey: 'circle.settings.notices_hint',
          enabledWhen: 'always',
        },
        // Member↔member private chat — circle-policy field; enabled only when a relay/rendezvous
        // route can carry the peer pairwise key (§7). Greys out under pod-only (no relay).
        {
          id: 'private-dm', kind: 'toggle', scope: 'circle', policyField: 'privateDm',
          labelKey: 'circle.settings.privateDm', hintKey: 'circle.settings.privateDm_hint',
          disabledHintKey: 'circle.settings.privateDm_disabled',
          enabledWhen: 'relayRoute',
        },
      ],
      surfaces: {
        slash: { command: '/settings' },
        chat:  { hint: 'switch the app\'s language on this device (en or nl)' },
        // localisation passthrough (D consumer-switch): the
        // running Settings surface (renderCircleSettings) derives its
        // header label from renderWeb(manifest).pages[].labelKey via
        // t(), instead of a hardcoded tr('circle.settings.title') call.
        // `title` stays as the English fallback for consumers without a
        // t() (renderWeb's Page.title passthrough).
        page:  { kind: 'side-panel', title: 'Settings', labelKey: 'circle.settings.title' },
      },
    },

    /**
     * `/block <peer>` — block a peer.  Accepts NKN address, pubKey,
     * webid, or stableId — when identityResolver is wired, the block
     * fans out across all aliases (one webid blocks every device).
     * Persisted across reloads.
     *
     * Slash dedup (2026-06-19): renamed `/mute` → `/block` so it no longer
     * collides with pinboard's `/mute` (a LOCAL, hide-only mute that does NOT
     * block). `/block` is also the accurate verb — this drops the peer's
     * messages AND refuses to send. The op id stays `mute` (skill + its
     * "muted" wording unchanged), so only the user-facing command moved.
     */
    {
      id:    'mute', visibility: 'authenticated',
      group: 'people',
      verb:  'add',
      writes: { scope: 'device', what: 'control' },
      params: [
        { name: 'peer', kind: 'string', required: true },
        // the name the person saw (a post's author): kept with the block so the blocked list names them, never matched on
        { name: 'label', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/block', body: 'argline' },
        chat:  { reply: 'text', hint: 'block a peer (drops their messages + refuses to send)' },
      },
    },

    /**
     * `/unblock <peer>` — remove a peer from the block set.  Use the
     * same identifier you blocked with (NKN addr / pubKey / webid).
     */
    {
      id:    'unmute', visibility: 'authenticated',
      group: 'people',
      verb:  'add',
      writes: { scope: 'device', what: 'control' },
      params: [
        { name: 'peer', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/unblock', body: 'argline' },
        chat:  { reply: 'text', hint: 'remove a peer from the block set' },
      },
    },

    /**
     * `/blocked` — list everyone in the block set.
     */
    {
      id:    'muted', visibility: 'authenticated',
      group: 'people',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/blocked' },
        chat:  { reply: 'text', hint: 'list blocked peers' },
      },
    },

    /**
     * `/debug-dump` — print a triage-friendly snapshot for bug
     * reports.  Pastes nicely into a chat / issue / DM so Claude
     * can diagnose without asking "what does securityStatus
     * report?" twelve times.  Includes: securityStatus, last 5
     * wire sizes (inbound + outbound), peer state, mute count,
     * audit chain size, vault prefix.
     */
    {
      id:    'debug-dump', visibility: 'private',
      group: 'diagnostics',
      verb:  'list',
      params: [],
      surfaces: {
        slash: { command: '/debug-dump' },
        chat:  { reply: 'text', hint: 'print a triage snapshot for bug reports' },
      },
    },

    /**
     * `/audit-tail [N=20]` — show the last N entries from the signed
     * audit chain (default 20).  Verifies the chain on every call:
     * if the chain is tampered, the result includes the failure
     * point + reason.
     */
    {
      id:    'audit-tail', visibility: 'private',
      group: 'diagnostics',
      verb:  'list',
      params: [
        { name: 'n',     kind: 'number', required: false },
        { name: 'event', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/audit-tail', body: 'flags' },
        chat:  { reply: 'text', hint: 'show recent entries from the signed audit log' },
      },
    },

    /**
     * `/peer-connect` — v0.7.P3b.  Initiates the NKN cross-peer
     * transport (takes 5-30s; up to 90s on first connect).  Runs
     * automatically on sign-in but the user can re-trigger via
     * this command.
     */
    {
      id:    'peer-connect', visibility: 'private',
      group: 'connectivity',
      verb:  'add',
      writes: { scope: 'device', what: 'control' },
      params: [],
      surfaces: {
        slash: { command: '/peer-connect' },
        chat:  { reply: 'text', hint: 'Start the connection of this device to the peer network again.' },
      },
    },

    /**
     * `/test-peer <addr> [text]` — v0.7.P3b.  Send a one-way
     * chat-p2p envelope to another peer's NKN address (their /me
     * output).  The receiver's NKN transport renders it as an
     * incoming bubble in their Main thread.
     */
    {
      id:    'test-peer', visibility: 'private',
      group: 'connectivity',
      verb:  'add',
      writes: { scope: 'circle', what: 'content' },   // delivered to another person: it leaves this person, the widest reach of the three
      params: [
        // 2026-05-27 slash audit close-out — param renamed
        // `address` → `addr` to match the user-facing locale
        // contract (`peer.no_address` reads "/test-peer <addr> [text]").
        { name: 'addr', kind: 'string', required: true  },
        { name: 'text', kind: 'string', required: false },
      ],
      surfaces: {
        slash: { command: '/test-peer', body: 'flags' },
        chat:  { reply: 'text', hint: 'Send a test message to another device at an address (addr).' },
      },
    },

    /**
     * `/signout` — v0.7.. Clears the local OIDC session.
     */
    {
      id:    'signout', visibility: 'private',
      // a control the shells paint themselves: the coverage snapshot cannot see it, so the op says where it is
      control: { handBuilt: 'My data: sign out of the pod (web and phone)' },
      group: 'identity',
      verb:  'remove',
      writes: { scope: 'device', what: 'control' },
      params: [],
      surfaces: {
        // No CHAT surface — see `signin`. Ending a session is the person's act.
        slash: { command: '/signout' },
      },
    },

    /**
     * `/page-add` — a new page of the person's own (Vandaag), optionally showing only some circles.
     */
    {
      id:    'screen-add-page', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'add',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'name', kind: 'string' },
        { name: 'circleIds', kind: 'object' },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-add', body: 'flags' },
      },
    },

    /**
     * `/page-remove` — remove one of the person's pages.
     */
    {
      id:    'screen-remove-page', visibility: 'private',
      group: 'device',
      verb:  'remove',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-remove', body: 'flags' },
      },
    },

    /**
     * `/page-rename` — rename a page.
     */
    {
      id:    'screen-rename-page', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'update',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
        { name: 'name', kind: 'string', required: true },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-rename', body: 'flags' },
      },
    },

    /**
     * `/page-show` — the page the home opens on.
     */
    {
      id:    'screen-set-active', visibility: 'private',
      // a control the shells paint themselves: the coverage snapshot cannot see it, so the op says where it is
      control: { handBuilt: 'the home screen: tapping a page of your own (web and phone)' },
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'update',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-show', body: 'flags' },
      },
    },

    /**
     * `/personas` — which of this device's selves the app shows now (the header switcher; none named = all). Kept on
     * the screens book, so it is a page change like the others: logged, undoable.
     */
    {
      id:    'screen-set-personas', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'update',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'ids', kind: 'object' },
      ],
      surfaces: {
        slash: { command: '/personas', body: 'flags' },
      },
    },

    /**
     * `/page-circles` — which circles a page shows (none named = all).
     */
    {
      id:    'screen-set-circles', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'update',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
        { name: 'circleIds', kind: 'object' },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-circles', body: 'flags' },
      },
    },

    /**
     * `/pin` — pin to the "+" sheet ("Vastgezet"): an own act (`actId`), or a BOOKMARK to an op in one of the person's
     * circles (`circleId` · `appOrigin` · `opId` — the address only, never the op's args). A bookmark only ever OPENS
     * its circle with that op's form; it is never invoked from the sheet.
     */
    {
      id:    'screen-pin', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'add',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'kind', kind: 'string', required: true },
        { name: 'actId', kind: 'string' },
        { name: 'circleId', kind: 'string' },
        { name: 'appOrigin', kind: 'string' },
        { name: 'opId', kind: 'string' },
      ],
      surfaces: {
        slash: { command: '/pin', body: 'flags' },
      },
    },

    /**
     * `/unpin` — take a pin off the "+" sheet, by its key (`pinKey`).
     */
    {
      id:    'screen-unpin', visibility: 'private',
      // a control the shells paint themselves: the coverage snapshot cannot see it, so the op says where it is
      control: { handBuilt: "the home screen: an act's pin, tapped off (web and phone)" },
      group: 'device',
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'remove',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'key', kind: 'string', required: true },
      ],
      surfaces: {
        slash: { command: '/unpin', body: 'flags' },
      },
    },

    /**
     * `/page-block-add` — add a block from the block table (only those the person's pages may hold).
     */
    {
      id:    'screen-add-block', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'add',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
        { name: 'type', kind: 'string', required: true },
        { name: 'config', kind: 'object' },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-block-add', body: 'flags' },
      },
    },

    /**
     * `/page-block-remove` — remove a block from a page.
     */
    {
      id:    'screen-remove-block', visibility: 'private',
      group: 'device',
      verb:  'remove',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
        { name: 'blockId', kind: 'string', required: true },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-block-remove', body: 'flags' },
      },
    },

    /**
     * `/page-block-move` — move a block to another place on its page.
     */
    {
      id:    'screen-move-block', visibility: 'private',
      group: 'device',
      verb:  'move',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
        { name: 'blockId', kind: 'string', required: true },
        { name: 'index', kind: 'number', required: true },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-block-move', body: 'flags' },
      },
    },

    /**
     * `/page-block-set` — change a block's settings (its circles, mine/all, horizon, limit…).
     */
    {
      id:    'screen-set-block-config', visibility: 'private',
      group: 'device',
      // one book per device, one writer: the latest edit stands
      resolves: [{ field: 'book', policy: 'content' }],
      verb:  'update',
      writes: { scope: 'device', what: 'preference' },
      params: [
        { name: 'pageId', kind: 'string', required: true },
        { name: 'blockId', kind: 'string', required: true },
        { name: 'config', kind: 'object', required: true },
      
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-block-set', body: 'flags' },
      },
    },

    /**
     * `/page-undo` — undo the newest change to the person's pages (each change is kept as a version and logged).
     */
    {
      id:    'screen-undo', visibility: 'private',
      group: 'device',
      verb:  'undo',
      writes: { scope: 'device', what: 'preference' },
      params: [
      ],
      surfaces: {
        // the person's own pages — no chat surface yet (a model reordering a page comes later, through these ops)
        slash: { command: '/page-undo', body: 'none' },
      },
    },


    /**
     * `/send-to <peer> <itemId>` — v0.5.6 simulated cross-peer demo.
     * Fakes a J7 round-trip by routing an embed-card into the named
     * peer's thread (per the simulated cross-peer simPeers config).
     * Lets the user test issued-by + receiver-claim UX in a single
     * browser tab without real network.  Real cross-peer delivery
     * happens through each hosting app's chat surface (v0.5.3 audit).
     */

  ],
  views: [],   // chat shell does not surface its own views in nav;
               //   threads are managed via the chat UI, not a section

  /**
   * Nav-chrome (D / Surface 1) — the top-level TAB BAR.  The tabs WERE hardcoded IDENTICALLY in both shells (web
   * `web/v2/circleTabBar.js` + mobile `src/screens/v2/CircleTabBar.js`) — invariant #3 violated by construction.
   * Declared ONCE here, the shells project the bar from `renderWeb(manifest).tabs` (via `src/v2/plusDial.js`
   * `barSlots`, with the "+" from `plus` below) so web ≡ mobile by construction. Every tab is an app-nav root that
   * maps to NO op (the shell owns the surface): `target: {kind:'nav', to}`. The `me` op's page is the persona panel,
   * reached by the persona button, not a tab.
   */
  // THE RULE for every nav-chrome row (tabs · actions · meActions): `nav` is for a VIEW no op backs (a screen, a list,
  // back); an act an op performs targets the OP — never a nav row with the same meaning. That is what makes a button, a
  // slash command and a chat line one door (strict validation refuses a nav `to` that names an op: `nav-shadows-op`).
  tabs: [
    // Vandaag — the person's own pages (the screen book), the home: first, so the bar reads Vandaag · Kringen · Contacten · Mij
    { id: 'screens',   labelKey: 'circle.tab.vandaag',   target: { kind: 'nav', to: 'screens' } },
    { id: 'circles',   labelKey: 'circle.tab.circles',   target: { kind: 'nav', to: 'circles' } },
    { id: 'contacten', labelKey: 'circle.tab.contacten', target: { kind: 'nav', to: 'contacten' } },
    // Nearby — the room this device is in (mDNS / BLE). The screen existed on both shells with no door
    // (found 2026-08-30, story 8); a tab for now, declared here so both shells get it from one line. After Contacten
    // (Frits 2026-11-19): Vandaag · Kringen · + · Contacten · In de buurt.
    { id: 'nearby',    labelKey: 'circle.tab.nearby',    target: { kind: 'nav', to: 'nearby' } },
    // NO Mij tab (Frits 2026-11-20): the `me` view is the persona panel behind the persona button, top right on every
    // tab (`src/v2/personaPanel.js`); what Me said about now is on Vandaag (`todayBlocks` below).
  ],

  /**
   * Me — the two things a person does with someone in the room, at the top of their own page (2026-10-09): show their
   * card, or take someone else's code. Declared HERE so both shells paint them from the declaration (`meActions` →
   * renderWeb → `meActionsFor`), never because a screen file lists them.
   *   share-contact — the existing Share-my-contact view (the QR, the code, the link).
   *   scan          — the scanQr op: ONE scanner (web: the paste prompt), routed by what it reads (`scanRoute.js`: each
   *                   kind to its declared op or flow).
   */
  meActions: [
    { id: 'share-contact', labelKey: 'circle.profile.share_contact', target: { kind: 'nav', to: 'shareContact' } },
    // NOT Scan: it is in the "+" only (`plus.dial`), the scanQr op — one door with `/scan-qr`.
    // NOT the assistant: the "+" button is the one way into the person's conversation (Frits 2026-11-16: a second door
    // from Me confused more than it helped)
  ],

  /**
   * THE "+ ADD" WINDOWS of the two lists (Circles and Contacts are one kind of list, Frits 2026-11-20): one "+ Add"
   * button in each list's header opens its window; the window is the shared window part (src/v2/uiParts.js), painted by
   * both shells from this declaration through `addWindowFor` (src/v2/addWindows.js), never from a list in a screen.
   *   rows  — what the window opens, each with a quiet line saying what it does. With no circle yet, the Circles rows
   *           stand in the empty list itself.
   *   field — Contacts only: a person's card, an invitation or a bot's address, pasted (or scanned, on the phone: web
   *           has no camera, a listed exception) and routed by the one scan router for `for`.
   */
  addWindows: [
    {
      id: 'circles', buttonKey: 'circle.add_window.button', titleKey: 'circle.launcher.add_title',
      rows: [
        // the create wizard and the join (scan or paste an invite): views no op backs, as the Today card's doors
        { id: 'new',  labelKey: 'circle.vandaag.onboarding_begin_create', subKey: 'circle.launcher.add_new_sub',  target: { kind: 'nav', to: 'createCircle' } },
        { id: 'join', labelKey: 'circle.vandaag.onboarding_begin_join',   subKey: 'circle.launcher.add_join_sub', target: { kind: 'nav', to: 'joinCircle' } },
      ],
    },
    {
      id: 'contacts', buttonKey: 'circle.add_window.button', titleKey: 'circle.contacts.add_title',
      field: { for: 'contacts-add', leadKey: 'circle.contacts.add_lead', scanKey: 'circle.contacts.add_scan', hintKey: 'circle.contacts.add_hint', submitKey: 'circle.contacts.add_submit' },
      rows: [
        // adding a contact takes two people: the own card is in the same window (the same view as Me's "Share my card")
        { id: 'share-contact', labelKey: 'circle.contacts.show_my_card', subKey: 'circle.contacts.show_my_card_sub', target: { kind: 'nav', to: 'shareContact' } },
      ],
    },
  ],

  /**
   * THE "+" — docked IN the tab bar (Frits 2026-11-19), so it never floats over a Save button or a composer. One tap
   * opens it into round buttons; the button on the "+"'s own spot (`middle`) is what a second tap runs, so a double
   * tap lands in the person's own conversation. Declared here, once, so moving the "+" or changing its buttons is a
   * data change both shells follow (`src/v2/plusDial.js`); where exactly a button lands is the shell's drawing.
   *   place  — 'bar-middle' (between the tabs; with an even count, as many on each side) · 'bar-end'
   *   dial   — the buttons, in order. Scan and My QR are the SAME targets as Me's actions above (one door each).
   *   middle — the default for the middle spot; a person may choose another, or none, per device (`plus.middle`).
   */
  plus: {
    place: 'bar-middle',
    middle: 'chat',
    dial: [
      // the person's own conversation (the "+" thread): a view no op backs
      { id: 'chat',  labelKey: 'circle.plus.chat',  target: { kind: 'nav', to: 'plusThread' } },
      { id: 'scan',  labelKey: 'circle.plus.scan',  target: { kind: 'op',  opId: 'scanQr' } },
      { id: 'share', labelKey: 'circle.plus.my_qr', target: { kind: 'nav', to: 'shareContact' } },
    ],
  },

  /**
   * The settings home's labelled bands (Frits 2026-12-26: the drawing's three groups, and a developer one): each row of
   * `settingsGroups` below names its band, and the home paints the bands in this order, each under its label. A band
   * marked `developerOnly` shows only with the developer switch on (`app.developer`).
   */
  settingsBands: [
    { id: 'app',       labelKey: 'circle.settings_home.band_app' },
    { id: 'device',    labelKey: 'circle.settings_home.band_device' },
    { id: 'help',      labelKey: 'circle.settings_home.band_help' },
    { id: 'developer', labelKey: 'circle.settings_home.band_developer', developerOnly: true },
  ],

  /**
   * The person's settings, behind the settings button beside the persona button ("Instellingen"): groups of sections,
   * and doors (the circles' own settings, help, the introduction, feedback, the copy-log report, Advanced), each in a
   * band of `settingsBands` above, in the order they stand here.
   * Both shells paint the home and each group from this declaration (`settingsHomeFor`), one painter per section id;
   * no shell lists a section by hand. A section lives in exactly one place: once declared here it is gone from the old
   * My data page. Kinds say how a row behaves, so it looks like what it is:
   *   door    — opens another screen (text + →)            switch  — on or off (a real switch)
   *   control — a picker or a small form (theme, language)  fact    — plain text, nothing to do
   * `custody: true` marks a section of the owner's keys, devices or sign-in: its painter reaches only `private` ops, and
   * only through the waist (the fitness test reads both shells). A step-up before it paints is a later design.
   * Each section's `labelKey` is the name its painters show (`settingsSectionNames` fitness pins it) and what "Find a
   * setting" searches (`src/v2/settingsSearch.js`), with its `keywordsKey` (other words a person may look for it by).
   */
  settingsGroups: [
    // how the app looks and where it opens
    {
      id: 'appearance', band: 'app', labelKey: 'circle.settings_home.appearance',
      sections: [
        { id: 'theme',         kind: 'control', labelKey: 'circle.mydata.theme', keywordsKey: 'circle.settings_search.kw.theme' },
        { id: 'language',      kind: 'control', labelKey: 'circle.mydata.language', keywordsKey: 'circle.settings_search.kw.language' },
        { id: 'start-screen',  kind: 'control', labelKey: 'circle.mydata.start_title' },
        // which round button sits on the "+"'s own spot (or none: a second tap closes it) — the `plus.middle` setting
        { id: 'plus-middle',   kind: 'control', labelKey: 'circle.params.key.plus_middle' },
      ],
    },
    // what the app tells me, and when
    {
      id: 'notifications', band: 'app', labelKey: 'circle.settings_home.notifications',
      sections: [
        { id: 'notifications', kind: 'switch', labelKey: 'circle.mydata.notifications' },
        { id: 'week-overview', kind: 'switch', labelKey: 'circle.profile.week_switch' },
      ],
    },
    // the assistant: my own model endpoint, and how the bot shows actions
    {
      id: 'assistant', band: 'app', labelKey: 'circle.settings_home.assistant',
      sections: [
        { id: 'assistant',     kind: 'control', labelKey: 'circle.userLlm.title' },
        { id: 'bot-actions',   kind: 'control', labelKey: 'circle.mydata.surface_pref' },
      ],
    },
    // the circles' own settings: a door to the chooser, never a copy (it ends the app's band, as drawn)
    { id: 'per-circle', band: 'app', kind: 'door', labelKey: 'circle.settings_home.per_circle', target: { kind: 'nav', to: 'circleSettingsChooser' } },
    // how this device reaches the others (availability is on Vandaag: its screen opens from that block)
    {
      id: 'connection', band: 'device', labelKey: 'circle.settings_home.connection',
      sections: [
        { id: 'connection-points', kind: 'door', target: { kind: 'nav', to: 'points' }, labelKey: 'circle.nearbyScreen.points_open' },
        { id: 'relay',             kind: 'control', labelKey: 'circle.mydata.relay', keywordsKey: 'circle.settings_search.kw.relay' },
        { id: 'address-sharing',   kind: 'switch', labelKey: 'circle.mydata.address_sharing' },
        { id: 'delivery',          kind: 'control', labelKey: 'circle.nearbyScreen.delivery_section' },
      ],
    },
    // my devices, screens, agents and bots
    {
      id: 'devices', band: 'device', labelKey: 'circle.settings_home.devices',
      sections: [
        { id: 'devices',         kind: 'control', custody: true, labelKey: 'circle.mydata.devices' },
        { id: 'device-add',      kind: 'control', custody: true, labelKey: 'circle.mydata.enroll_device' },
        { id: 'device-replace',  kind: 'control', custody: true, labelKey: 'circle.mydata.replace_device' },
        { id: 'device-primary',  kind: 'control', custody: true, labelKey: 'circle.mydata.make_primary' },
        { id: 'connections',     kind: 'control', labelKey: 'circle.mydata.connections' },
        { id: 'connection-add',  kind: 'control', labelKey: 'circle.mydata.connection_add' },
        { id: 'agents',          kind: 'control', labelKey: 'circle.companionGrant.nodes' },
        { id: 'companion-claim', kind: 'control', custody: true, labelKey: 'circle.companionClaim.button' },
        { id: 'bot-link',        kind: 'control', custody: true, labelKey: 'circle.identityLink.open' },
      ],
    },
    // the way back: what a person looks for in a panic, in a group of its own
    {
      id: 'recovery', band: 'device', labelKey: 'circle.settings_home.recovery',
      sections: [
        { id: 'recovery-phrase',  kind: 'control', custody: true, labelKey: 'circle.mydata.view_mnemonic', keywordsKey: 'circle.settings_search.kw.recovery_phrase' },
        { id: 'restore',          kind: 'control', custody: true, labelKey: 'circle.mydata.restore' },
        { id: 'recovery-file',    kind: 'control', custody: true, labelKey: 'circle.mydata.recovery_export' },
        { id: 'personas-receive', kind: 'control', custody: true, labelKey: 'circle.mydata.receive_personas' },
        // the person's own lock on this browser (a code or passphrase wraps the key door; the web paints the switch and
        // "lock now", the phone says its own screen lock does this job, the box has no settings page)
        { id: 'app-lock',         kind: 'control', custody: true, labelKey: 'circle.lock.section_title' },
      ],
    },
    {
      id: 'my-data', band: 'device', labelKey: 'circle.settings_home.my_data',
      sections: [
        { id: 'history-mirror',  kind: 'control', labelKey: 'circle.mydata.history' },
        { id: 'message-cleanup', kind: 'control', labelKey: 'circle.mydata.cleanup' },
        { id: 'privacy',         kind: 'fact', labelKey: 'circle.mydata.privacy' },
        { id: 'usage',           kind: 'fact', labelKey: 'circle.mydata.usage' },
        { id: 'frequent',        kind: 'control', labelKey: 'circle.mydata.frequent' },
        // the person's own record of what they do in the app (ownActions.js): its switch, how much is kept, export, wipe
        { id: 'own-actions',     kind: 'control', labelKey: 'circle.params.key.ownActions_record' },
        // what this device keeps of what the person's devices sync
        { id: 'device-keeps',    kind: 'control', labelKey: 'circle.mydata.sync' },
        // where the data lives: the pod (status, sign in, disconnect)
        { id: 'storage',         kind: 'control', custody: true, labelKey: 'circle.mydata.storage', keywordsKey: 'circle.settings_search.kw.storage' },
        // take everything off this device (`remove-everything-here`, after a confirm): any device, not only the keeper
        { id: 'remove-everything', kind: 'control', labelKey: 'circle.remove_everything.title', keywordsKey: 'circle.settings_search.kw.remove_everything' },
      ],
    },
    // help: the Help circle, where the Onderling bot answers questions about the app (walk row 78: findable from Settings)
    { id: 'help', band: 'help', kind: 'door', labelKey: 'circle.settings_home.help', target: { kind: 'nav', to: 'help' } },
    // the introduction's seven cards again (src/v2/introDeck.js): once seen, Today's card is gone, so this is the way back
    { id: 'intro', band: 'help', kind: 'door', labelKey: 'circle.introDeck.reopen', target: { kind: 'nav', to: 'intro' } },
    // feedback about the app: the feedback op (its thread to Onderling, prefilled), the same act /feedback and the "+" run
    { id: 'feedback', band: 'help', kind: 'door', labelKey: 'circle.feedback.plus', target: { kind: 'op', opId: 'feedback' } },
    // …and beside it "Report a problem": this device's log to copy (codes and numbers only; nothing is sent from it)
    { id: 'log-report', band: 'help', kind: 'door', labelKey: 'circle.profile.logReport', target: { kind: 'nav', to: 'logReport' } },
    // Advanced: raw parameter keys and values, a developer tool — in a band of its own, shown only with the switch on
    { id: 'advanced', band: 'developer', kind: 'door', labelKey: 'circle.advanced.title', target: { kind: 'nav', to: 'advanced' } },
  ],

  /**
   * Me — the PERSONA PANEL behind the persona button (top right on every tab): ONE declared short view. These blocks
   * are filled by the one screen materializer (`mijScreenBlocks`); what the panel lists from them is the shared
   * `mePanelView` (src/v2/personaPanel.js), painted by both shells in the shared window. No shell lists a row by hand.
   *   identityLine — the person's (or the persona's) name: the window's title
   *   agents       — this person's devices, companions and linked bots: counted on the one "Your devices" row, which
   *                  opens the devices settings group (the list itself lives there only)
   */
  meBlocks: [
    // the name only: the readings went (the availability to the panel's own row; the counts were dropped)
    { type: 'identityLine', config: {} },
    { type: 'agents',       config: {} },
  ],

  /**
   * Vandaag's top, above "Nieuw voor jou" (Frits 2026-11-20). Materialized by the same screen materializer and painted
   * by each shell's block painter; not blocks of the stored page (a person does not place or remove them), and a block
   * with nothing to say is not shown. The availability is no block: one quiet line under the page title
   * (`availabilityLine`), a tap opens the availability screen.
   *   awaiting     — "Wacht op jou", first: a vote open to the person (its chip opens the circle's open votes), an
   *                  appointment to answer, a device offer, what was shared with them — each a chip that opens where it
   *                  lives
   */
  todayBlocks: [
    { type: 'awaiting', config: {} },
  ],

  /**
   * Nav-chrome (D / Surface 2) — the circle DETAIL ACTION BAR + the live circle
   * ⋯ overflow menu.  These sibling-screen buttons WERE hand-written and had
   * DIVERGED across THREE places: web detail bar (`circleDetail.js`
   * `.circle-detail__bar`), the LIVE web circle menu (`circleView.js`'s
   * hardcoded `MORE_ITEMS`), and the mobile (`CircleLauncherScreen.js`
   * `CircleDetail` ⋯-menu).  Same drift the tab bar killed (invariant #2/#3, by
   * construction the roster lived in multiple files).  Declared ONCE here; all
   * consumers project the bar/menu from `renderWeb(manifest).actions` via the
   * shared `circleActions` selector (`src/v2/actionProjection.js`), so the
   * web live menu ≡ mobile menu ≡ detail bar by construction.
   *
   * Targets: most destinations are shell-owned nav screens (the shell owns the
   * surface, no op backs them) → `{kind:'nav', to}` app-nav roots, exactly like
   * the screens/circles/contacten tabs.  `settings` reuses the existing
   * `settings` op (its `surfaces.page` side-panel) → `{kind:'op', opId:'settings'}`.
   *
   * ORDER mirrors the live web circle menu (the surface users see): back is FIRST
   * (the detail-bar back button; both ⋯ menus filter it out — the shells render
   * back as a header affordance, not a menu row), then the web menu order
   * invite · settings · lists · contacts · override · viewAs · advisor · skills ·
   * files · rules · recipes · admin, then the mobile-only `share`.
   *
   * Gating (`requires`) carries the EXISTING feature-flag gates verbatim
   * (`isFeatureEnabled(policy, …)`, OR semantics), NOT the finer capability
   * matrix — those keys are what the shells gate on today, so behaviour is
   * byte-for-byte preserved.  This is now the SINGLE feature gate (the web
   * shell's `showCircle` no longer recomputes it).  `platforms` DECLARES a
   * platform gap so it lives in the manifest, not a divergent hardcoded list:
   * `share` is mobile-only (no web CircleShareScreen yet — see
   * circle.share.screen_title locale doc).  `invite` + `contacts` exist on BOTH
   * platforms (each shell wires its own mechanism as the callback — web
   * showCircleInvite / openCircleScreenPanel, mobile openCircleInvite /
   * setScreenPanel — the doorgeefluik model), so neither is platform-flagged.
   *
   * A menu item shows iff (a) its `requires` gate passes for the policy AND
   * (b) the host wired a callback for its id (web `more[id]`, mobile handler) —
   * so a shell that has no screen for a destination simply omits the callback.
   *
   * Ids + locale keys preserved EXACTLY (the ones the hand-written rosters used).
   */
  actions: [
    { id: 'back',     labelKey: 'circle.tab.circles',          target: { kind: 'nav', to: 'back' } },
    { id: 'invite',   labelKey: 'circle.invite.menu',          target: { kind: 'nav', to: 'invite' },     role: 'admin' },
    // settings + admin carry NO role: a member opens settings to adopt a pending policy, and the admin panel is the roster every
    // member reads (its controls are decided per viewer). Only invite is reserved — it refuses a member when opened.
    { id: 'settings', labelKey: 'circle.settings.title',       target: { kind: 'op',  opId: 'settings' } },
    { id: 'lists',    labelKey: 'circle.lists.title',          target: { kind: 'nav', to: 'lists' } },
    { id: 'contacts', labelKey: 'circle.screen.open.contacts', target: { kind: 'nav', to: 'contacts' } },
    { id: 'viewAs',   labelKey: 'circle.viewAs.title',         target: { kind: 'nav', to: 'viewAs' },   requires: ['memberDirectory'] },
    { id: 'advisor',  labelKey: 'circle.advisor.title',        target: { kind: 'nav', to: 'advisor' } },
    { id: 'skills',   labelKey: 'circle.offerings.editor_title',  target: { kind: 'nav', to: 'skills' } },
    { id: 'files',    labelKey: 'circle.folio.title',          target: { kind: 'nav', to: 'files' },    requires: ['lists', 'notes'] },
    { id: 'rules',    labelKey: 'circle.rules.title',          target: { kind: 'nav', to: 'rules' },     requires: ['houseRules'] },
    { id: 'recipes',  labelKey: 'circle.recipe.editor.book_title', target: { kind: 'nav', to: 'recipes' } },
    // for a member the same page is the members list, and is called that (`memberLabelKey`)
    { id: 'admin',    labelKey: 'circle.admin.title',          target: { kind: 'nav', to: 'admin' },    memberLabelKey: 'circle.admin.members' },
    { id: 'governance', labelKey: 'circle.governance.title',   target: { kind: 'nav', to: 'governance' } },
    { id: 'share',    labelKey: 'circle.share.screen_title',   target: { kind: 'nav', to: 'share' },     platforms: ['mobile'] },
  ],
};

export default basisManifest;
