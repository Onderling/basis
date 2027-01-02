# Architecture

> **Last updated: 2027-01-01** — checked against the code on `development` that day. Every change to this file
> moves this date (`scripts/lint-architecture-date.mjs` is red otherwise), so the date says how fresh the whole
> file is, not one paragraph.

The deep version of how onderling fits together. If you only need the summary, the one-sentence model +
invariants in [`CLAUDE.md`](../CLAUDE.md) and the [project overview](../README.md) are enough. Read this when
you need to *understand the whole system* — why it's shaped this way, and how a request actually flows.

**The model in one sentence.** Every interface — AI, GUI, slash command, deterministic gate — compiles to the
same `{opId, args}` and hands it to `callSkill`; an app's `manifest.js` is the single contract, and pure
projectors turn that one declaration into every surface. Interfaces are pass-throughs; the manifest is the
contract; the functionality the op names resolves *wherever it lives*.

**How this document is organised.** Five parts, front to back — the model, then how it runs, then the domain
it models, then the system it runs on, then where it's going. Each part assumes the one before it:

| Part | Sections | What you get |
|---|---|---|
| **1 · The model** | The one idea · The manifest is the contract | the thin waist, and the single declaration every surface reads |
| **2 · How it runs** | How a request flows · The event log · Retrieval (RAG) · The help bot · Chat and screens compose | a request end to end, the record it is written into and read back from, how answers are grounded, the standing bot, and how surfaces trigger each other |
| **3 · The domain** | Circles/types/capabilities · The data plane · Tasks/roles/grants · Offerings/disclosure · Sharing | the one `(circle, type, verb)` algebra, the stores and typed items it lands on, the task + delegation substrate, the offering model, and how sealed sharing rides on it |
| **4 · The system** | The layers · Placement by trust+latency · Agents interacting · Reachability · Consistency & governance | kernel/adapters/substrates, where compute is placed, the inter-agent axis, and how a circle's state stays consistent |
| **5 · Direction** | Where this is going · Where to go next | what's being enforced next, and pointers onward |

---

> **The alpha paints a subset.** `apps/basis/src/v2/alphaSurface.js` names the surfaces that are hidden for the
> alpha (a deny-list, applied in the one tab projection both shells read, and in the circle header's view pill).
> Nothing hidden is removed: the manifests, ops, code and tests stay; only the paint is withheld, and a guard
> (`lint-alpha-surface`) keeps a shell from painting a hidden surface from a literal. Widening the alpha is one edit there.

## 1 · The model

*The thin waist, and why the two consequences that fall out of it are the whole architecture.*

### The one idea

Every way a user can ask for something — a chat/LLM turn, a GUI tap, a slash command, a deterministic phrase
gate — **compiles down to the same intermediate**, `{opId, args}`, and hands it to `callSkill`. That shared
intermediate is the **thin waist**.

```
  AI (LLM)  ─┐
  GUI tap   ─┤→   { opId, args }   →  resolveDispatch → runDispatch → callSkill  →  functionality
  slash     ─┤         ▲ the manifest is the contract         (local handler · agent · model · pod · MCP · job)
  gate verb ─┘
```

Two consequences follow from the waist, and they are the whole architecture:

1. **Interfaces are peer compilers, not privileged front-ends.** AI and GUI both *compile to* `{opId, args}`;
   neither owns the logic. They are pass-throughs. Adding a surface never means adding a `switch` over apps;
   it means projecting the manifest onto that surface.
2. **Where an op resolves is a separate axis from how it was invoked.** `callSkill` runs the op; the
   functionality it names can live *anywhere* — a local handler, an external agent, a model, the user's Solid
   pod, an MCP service, a scheduled job. The interface doesn't know or care.

This is the seam the repo will eventually split on: **interface clients above the waist**,
**functionality/substrate below it**, the **manifest between**.

### The manifest is the contract

An app declares its surface **once, as data**, in a `manifest.js`: its item types, operations, views, and
per-operation surface hints. It is the single source of truth every surface reads. Pure **projectors**
(`@onderling/app-manifest`) turn that one declaration into every surface:

| Projector | Produces | Family |
|---|---|---|
| `renderChat` | LLM tool definitions + system prompt | affordance |
| `renderGate` | deterministic pre-LLM token-gate rules (from each op's `surfaces.slash.match` verbs) | affordance |
| `renderSlash` | `/commands` + grammar | affordance |
| `renderAttachments` | the attach ("+") menu (from each op's `surfaces.attach`) | affordance |
| `createPlusDoor` | the person's own "+" conversation: the plain reading, the own gate (`renderGate` for the own place), the own model, one handler for a model's pick and a "/" line (`docs/catalogue/assistant.md`) | door |
| `renderA2A` | the ops **another agent** may invoke, one kernel skill per op (`app.opId`) | affordance |
| `renderWeb` | DOM pages + forms | shell |
| `renderMobile` | a React Native NavModel (screens/nav) | shell |

#### Two projector families

Read the projectors as **two families, not a flat list** — the flat list quietly mixes two categories, which
is what makes a reader ask "why is `renderAttachments` a peer of the chat shell?" It isn't:

- **Affordance projectors** (`renderChat` · `renderSlash` · `renderGate` · `renderAttachments` · `renderA2A`)
  turn ops into **one invocation surface each**. A tool-call, a `/command`, a gate phrase, an attach-menu tap
  or *another agent's invocation* all compile to the same `{opId, args}` → `callSkill` — the surfaces are
  interchangeable at the waist (this *is* the `web ≡ mobile` invariant on the input side).
  `renderAttachments` sits **next to `renderSlash`**: an attach-menu entry fires exactly like a slash command
  ("attach a photo" = the `embed-file` op), driven by a `surfaces.attach` declaration that mirrors
  `surfaces.slash`. One op declaration → chat + slash + attach-menu automatically.
  **`renderA2A` is the same idea pointed outward**: the declaration that becomes a chat tool also becomes the
  op a *peer* may call. Registration is per-op (`app.opId`), so a capability token for one op cannot name
  another — the existing token scoping does the work, and no second dispatch path is invented. Ops that must
  never be delegated carry `policy: 'never'` and refuse before a token is read, which is what turns a menu
  that merely omitted them into a gate. It is inert until a shell passes a manifest list, so nothing is
  exposed to a peer by default; today both shells pass the same deliberately narrow list. This is why a
  connection, a paired view and an external agent all arrive at **one** door rather than three.
- **Shell projectors** (`renderWeb` · `renderMobile`) render the **whole platform UI** — screens and nav —
  from the same manifest. `renderMobile` is literally a re-export of `renderWeb`'s NavModel, differing only in
  the platform adapter.

(`renderCoverage` is the *meta*-projector — a matrix **over** the surfaces, not a surface of its own.)

`@onderling/manifest-host` composes *N* apps' manifests at runtime
(namespaced `appId.opId`, collision detection). Because every surface is a projection, **adding an op to a
`manifest.js` makes it reachable from chat, slash, gate, web, and mobile at once** — and the coverage snapshot
(`npm run coverage` → `apps/basis/docs/surface-coverage.md`) records which surfaces each op is wired for,
so the map can't drift from the manifests.

**Web ≡ mobile, held in four layers.** A projector covers only what a manifest declares; much of what a person
sees is painted by hand on each shell, and the two drifted there unnoticed (an audit in October 2026 found five
gaps, among them a removed member who kept a circle's shares on the phone). So parity is held at four layers, each
by a guard in `npm run guards`:
- **Projector-painted ops** cannot differ: one `renderWeb ≡ renderMobile` column in the coverage snapshot.
- **Seams and host duties**: what each shell must compose or call, among them the shared decision a screen's host
  must run after an act, is listed in `scripts/shell-seams.mjs`, and `lint-shell-seams` is red when a shell lacks one.
- **What a shell says**: `lint-locale-key-parity` compares the `circle.*` keys each shell uses. A key on one shell
  only is a gap (in a baseline that only shrinks) or a declared decision.
- **What a shell shows**: a hand-painted screen's sections are declared once (`src/v2/screenSections.js`), both
  shells paint from that list, and `lint-screen-sections` checks both.

A difference that is meant is a row in `docs/conventions/web-mobile-exceptions.md`, naming the surface, its keys
or its tag. That table is the one place a difference is a decision; anywhere else it is a defect.

#### Flows — declared multi-step processes

Some things a person does are not one op but a **process**: restoring settings on a new device, enrolling
a second device, pairing a view. A manifest declares these as **`flows[]`** beside `operations[]` — a flow
is a **DAG of steps** where every step references an existing op (anything effectful *is* an op — flows add
no second way to act) or, one level deep, another flow. Routing is declared per step as **outcome → next**
edges (`null` = the flow ends; `else` = fallback), which is how one declaration covers a probe that can
branch four ways.

A flow declares three distinct faces:

- **`needs`** — its inputs and preconditions;
- **`produces`** — its outputs, bound by declared path references to step results;
- **`effects`** — the world-changes that are *not* return values (writes, key rotations, sends). Effects
  exist for honesty: they are the consent/review surface ("this flow will: …") and what the trail records.

Steps wire together by **declared path bindings** (`$flow.needs.x` / `$steps.<id>.<name>`), never an
expression language — the moment something is computational it becomes an op. Secret-kind values obey one
hard rule end to end: they bind **by reference only**, ride a caller-held transient map at runtime, and
never enter the persisted instance record — so a resumable, saved-after-every-step flow instance provably
never contains key material.

One **runner** (`createFlowRunner`) executes any flow as a resumable instance (pausing as
`awaiting-input` when a step's declared required params aren't satisfied; restarting on version drift),
and one **projector** (`renderFlow`) turns flow + instance into the view model both shells paint — a step
gets a bespoke form only the way a screen does, as a registered override beside the generic one. A
**verifier** (`verifyFlow`) checks the whole grammar — acyclicity, binding resolvability, the secrets
rule — over every manifest that declares flows, in the guards' own tests (`scripts/flowIntegrity.test.mjs`), so a bad
declaration is red before it merges; nothing checks it again when an app starts.

Composite ops (an op whose `steps` chain existing ops — the extension arc's linear mini-pipelines) are the
**linear sugar** over this: a composite compiles to a flow and executes on the same runner. There is
exactly one pipeline engine.

A flow's `effects` are readable as plain statements — they are the consent surface, "this flow will: …" —
and every string in them is localised like any other.

That is the whole of the model. The rest of this document is what happens when it runs.

---

## 2 · How it runs

*The waist in motion: a request end to end, the record everything is written into and read back from, how the
circle bot's answers are grounded, and how the two surface families compose.*

### How a request flows, end to end

1. **Invocation** — the user types in chat, taps a button, runs `/command`, or hits a gate phrase ("add milk").
2. **Compile to the waist** — the interface's projector turns that into `{opId, args}`. The gate resolves
   common phrases *without* the model; anything else goes through the LLM (`renderChat`) or the GUI form.
3. **Dispatch** — `resolveDispatch` maps `{opId, args}` to a handler via the merged manifest; `runDispatch`
   invokes it.
4. **`callSkill`** — the single entry point that runs the op. This is also the **security boundary**: an op
   only runs if it's in the caller's effective capability set (see *Circles, types, and capabilities* in
   Part 3).
   A call a **model** made is judged here too: it carries the door `model` and the ops offered for its line, and
   the waist refuses one whose op was not offered, or that carries no set (deny by default). The interpreter is the
   one place that reads a provider's tool calls; `lint-model-pick-gate` keeps it the only one and every model door
   declared (`apps/basis/src/v2/modelPickFence.js`). A pick answered later keeps its door: the circle bot's follow-up,
   form, confirm and "which one?" run through the shared `createReadyDispatch` (`src/v2/readyDispatch.js`) and
   `createClarifyingDispatch`, which hold the door with what waits for the person. A door op's own reads (the week
   overview reading the agenda) go down marked as its own (`doorOpOwnCtx`), after the op itself was judged; the waist
   lets a marked call through only for the reads that op declares (`DOOR_OP_OWN_READS`), never for a never-op.
5. **Functionality resolves** — wherever it lives: a local skill handler, a peer agent over a transport, an
   LLM, a read/write against the Solid pod, an MCP tool, or a scheduled job.
6. **Result** — flows back to the invoking surface. Verify the *result*, not just that dispatch fired: a gate
   can route correctly while the op silently fails.

**Timed work has one clock per host.** Nothing in the app code keeps an interval of its own: every timed thing a host
does is a job on its tick (`apps/basis/src/v2/hostTick.js`) — a name, a period, what to run — started in a fixed order,
never two runs of one job at once, one job's failure never stopping another's (`lint-host-tick` refuses an interval
beside it). The clock has no powers of its own: it only says *when to ask*; what is due is each job's own projection,
and what it does goes through the same calls a tap would. The box's jobs (`apps/basis/bin/device-runner.mjs`) are the
reminders, the nightly export and the export a person asks for, the model watch, the unlocked-key sweep, and planned
work. A person's own app has a clock too (`src/v2/personClock.js`, web and
mobile): the same tick with one job, planned work over the person's own rows, whose timer is the foreground cadence
(`foregroundTimers`, from `@onderling/online-cadence`) — it ticks while the app is in front and stops behind it. A phone
does not keep a loop alive in the background, so the app PAINTS what came due while it is open (the person's week
overview is a card that says so); delivering on time is the work of an always-on device of theirs.

**Planned work is a row, not a timer.** What someone wants done later is an `intention` item — a waist call
(`op`, `appOrigin`, `args`) to run AS a person (`actsAs`) when a trigger fires (`{ at }` once; `{ every: 'day'|'week',
on, at }` on the zone's wall clock; `{ everyMs, from }` an interval; `{ event: { kind: 'added'|'changed'|'any', type?,
circleId?, field? } }` once per change to an item the host holds). Its occurrences are never stored: `upcoming` and
`due` (`src/v2/intentions.js`) read them from the rows; the host's `intentions` job runs each due one through the door
as its person, with the occurrence id, and leaves an `intention-done` entry on the device log (first write wins) and
the row's `lastRunAt`. A missed run fires once; a row with a clock time may run the rest of that day. The rows of a host
live in its **own-devices store** (`src/v2/ownDevicesStore.js`) — a person's (or a bot's) own typed items, keyed by
the own-devices scope, sealed, no circle's; on a household bot it holds the rows of the people it is the device for.
The Sunday week overview is such a row (`/overzicht aan` writes it, `sendWeekOverview` delivers it).

**Four rules of planned work, learned by walking the code before building the next steps (2026-10-07).**
- **One hook for everything that reacts to a change.** A snapshot that arrived from a peer passes
  `onItemApplied(circleId, item)` in the items rail, and nothing else sees a landed row; the host's own circle writes
  pass the store's publish. The host's change feed (`src/v2/changeFeed.js`) joins the two and hands each change, with
  the item as the host last saw it and as it is now, to its consumers: the screens' nudge and the event triggers of
  planned work — the announcements are such rows (`announceRows.js`), so a member's change in their app is announced
  like the bot's own. Indexers (the noticeboard bridge) stay on `onItemApplied`. A change detector built beside it
  (around the door's own writes only) misses what a member's app sends.
- **A host ticks the rows of every store it holds, and across hosts the row is the truth.** The rule is that a planned
  row in a circle's store is held by every member and run by whichever host may; the runner reads every store its host
  holds (the own-devices store and each circle's) and reads them again each pass. A circle row's `actsAs` is a field
  any member can write — the sync proves who sent a snapshot, not who wrote the row — so a circle row carries its
  AUTHOR'S signature over `{id, actsAs, appOrigin, op, args, trigger}`, made with their circle key (`intentionSignature.js`), and a
  host runs it as `actsAs` only when the signature verifies, the roster binds that key to the author, the row acts as
  its author (or as the household, signed by the host itself, to announce), and the host acts for that person
  (`circleRowGate.js`; on a household bot: a person whose row is, or is linked to, the author). When two hosts hold one row, the claim is the task
  lifecycle's compare-and-swap on the row, and the host that claimed it keeps it; the row's `lastRunAt` is what the
  other host sees; the `intention-done` entry is bound to its host and never travels — it is each host's own
  idempotency, never the cross-host truth.
- **A row's authority is the authority that already exists for its case.** Three cases, two without any token: the op
  lives on the host that ticks it (the box running a member's overview) — the host's own door and the person's column
  decide; the executor is another device of the same person (for instance their companion, defined in the Surfaces
  home) — device enrolment decides, it presents the
  person's own identity; only when a different person's agent runs an op that lives on the author's agent does a
  task-scoped grant apply (`TaskGrantManager`: one token, no wider than the issuer's, naming its subject and its callee
  at mint time, revoked with the row). A capability token always names who may present it and to whom, so there is no
  "to whoever claims": an author names the executor, or an always-on device of theirs does.
- **The own-devices store is the store of the scope "a person and their devices", and it syncs by the sibling carry.**
  A person's devices already behave as a circle of devices: a proven sibling set, one carry for a device's own writes
  to its siblings, sibling-gated catch-up (the grants lane), and a circle founded on one device followed by the
  others. The own-devices store rides the items lane under its own scope, between the person's devices only: signed by
  the device's delegation key and verified by the device-set binding (never the person key, which a revoked device
  holds too), sealed in flight to the person's seal-to-self key, fanned by the sibling carry alone (there is no
  roster), and caught up from siblings, served to siblings only. A device that cannot sign or seal keeps it local. A
  store fans by its SCOPE, never by a per-row filter: the own-devices scope holds only the person's rows (or the host's
  own); rows a host keeps for OTHER people belong in a scope that never fans (a household bot has no siblings, so its
  one store is harmless today; the split comes the day a person's device serves a household).
- A multi-step planned thing is a row whose op starts a declared flow (`flowRunner`: a DAG of ops through the waist,
  resumable between steps); a requirement or a claim per step is designed, not built, and waits for two executors
  sharing one flow.

### The event log — one record, many projections

Underneath that flow there is one **append-only event log per device** — not one per circle, and not one per
surface. It is a *substrate*, not a feature of any surface: any part of the app can append to it, and the
chat, the cross-circle stream and the activity views are projections over it rather than stores of their own.
Every entry carries a **kind**, an **actor**, and (usually) a `circleId`; the log is the canonical record.

**Writes go through one path — the rail.** Since the convergence work (decision A, 2026-08) an entry is
not simply appended: it is **signed with the circle-scoped key, chained (parent + causal deps), appended to
the device log, and handed to the exchange** — one route, per circle, for every kind of content. That is what
makes the log a *record* rather than a cache: an entry carries who said it, provably, and a receiver folds it
only after verifying the signature and the key↔member binding. Ordering is derived at the fold from the
chain, not from arrival or from a wall clock.

Three further properties are worth knowing before you write to it:

- **Append-only, and auditable entries are immutable.** An entry is de-duplicated on the caller's id; for the
  kinds marked auditable, a repeat id is first-write-wins — a delegated agent cannot rewrite a row it already
  wrote. Ordering is a storage-assigned sequence, never a caller-supplied one.
- **Kind-classified.** Behaviour is carried by the entry's **kind**, in one shared table
  (`ENTRY_KINDS` in `@onderling/item-store`), which answers four separate questions: does it show in a
  conversation or is it system plumbing (`lane`), may it wake an offline device (`wakes`), how long is it
  kept (`retain`), and is it immutable once written (`audit`). The kind is also what the attention gate keys
  off: the silent system kinds — membership, key events, delivery state, a roster ping — never wake an
  offline device, and only human-facing kinds may. Deriving that from the kind, rather than stamping a flag
  at each write site, is what keeps the rule from drifting. An unregistered kind gets the conservative
  reading — system lane, never wakes, shortest retention — so a new kind cannot accidentally reach a phone.
  The table lives in a substrate package precisely so two apps cannot each derive the wake rule differently
  (→ [`shared-vocabularies.md`](conventions/shared-vocabularies.md)).
- **Retention is per class, not one number.** "Retention of what?" is the right question: plumbing
  (roster pings, delivery state) is kept days, the conversation longer, and the **audit** class does not
  expire by dropping — entries past the detail window **compact** into a summary that says how many it folded
  and of what. A trail that forgets silently looks complete, which is worse than one that is honestly short.

The log is deliberately a record of *pointers*, not a second copy of the data: the agent-trail entry shape is
a whitelist (`{op, target, outcome, via}`) with no arguments, message bodies or file contents. The trail says
*that* an agent wrote to something and under whose authority; the thing itself says what.

#### Three append channels for devs — spine, content, claim (plus the audit chain)

A dev's item lands on one of **three generalized channels**, chosen by how concurrent writes to it must
resolve. Each is extensible — a new item type or a plugin opts into a channel rather than inventing a fourth
mechanism (the survey that found three parallel "signed causal log" shapes is exactly the drift this names
away):

- **The log is stored in segments, and record-class entries change once at most.** On a device the whole
  log is one snapshot to the log itself, but underneath it is cut, oldest first, into segments of at most
  256 KB with a manifest naming them: an append rewrites only the newest segment, a corrupt segment loses only
  itself, and a phone's single-row storage ceiling is never reached by one value. Record-class entries never
  expire; the one thing that ever changes one is a *tombstone*: a `member-props` statement every device's fold
  computes as dead (every field it set overwritten by a later accepted statement of the same subject, no handle
  set) keeps its chain fields and sheds its payload — so the author's chain and every later statement's causal
  depth stay exactly what they were, and only the bytes go. Refused statements and handle-bearing ones are never
  dead, because their effect depends on the history around them. In the statement format v2 a statement's chain
  hash and signature are both over ONE header (`v`, kind, circle, subject, authorRef, author, parentHash, deps and the
  payload's digest, canonical at every depth), so a tombstone keeps that header and its signature and drops only the
  payload (keeping `{ authorRef }`): it PROVES ITSELF. It is checked like any statement, a lane takes it only for a kind
  it compacts (`compactableKinds`; only the membership lane's `member-props`), it hands the fold its authorRef and
  nothing else, a catch-up may serve it, and a member who joins later accepts it and keeps the causal edge, so every
  device folds the same roster (`tombstoneProvesItself.test.js`, `lateJoinerAfterCompaction.relay.test.js`). A planted
  one has no valid signature and is refused. (Compaction was paused on 2026-11-12 until this held, and is on again.)
- **The spine chain** (`createAuthorChain` + the generic `signSpine`) — for events where **EQUIVOCATION is an
  attack**: governance (proposals/votes), **roles** (admin promote/demote), **membership** (join/leave/evict),
  **key rotations**. A per-author hash-chain with fork-proofs, filterable by `kind`: each entry points at its
  author's previous spine head (`parentHash`), so two entries off the same parent with different content are a
  self-verifying FORK-PROOF anyone recomputes. Append a **signed spine statement of your `kind`** — signed by
  the **circle-scoped** key; any kind, *including one a third party adds*, signs/verifies the same way, and
  **only the FOLD is kind-aware**, so the primitive never changes to admit a new kind. Over the one chain sit
  materialised HEADS — the roster head (membership), a governance head, a roles head, the `Peer` projection.
  Realises principle 6 ("membership is proof-derived + tamper-evident: a per-author hash-chain over
  membership/key events") and principle 10 (who-is-in / who-is-admin folds identically everywhere, deny-wins).
- **Content merge** (the per-circle item-store, `wireCircleStoreInbound` / `causalMerge` by origin-timestamp +
  writer-id) — for content where **FORKING IS NORMAL**: chat, tasks, offerings, prikbord posts. Append a typed
  item; concurrent edits merge.
- **The single-writer claim fold** (`causalMerge`'s immutable-once-set path) — for a field that must have **ONE
  first-come winner** across devices: a task's `assignee`, an offering's reservation, a lend's borrower. An
  item type **declares** a field uses this fold — it is **pluggable, not task-specific**: any dev item can opt
  a field into single-writer semantics. The ops that declare it (`resolves: [{ field, policy: 'claim' }]`) are a
  task's and a post's `assignee`, a list item's done `state`, and the responder a post accepts; an offering's
  reservation and a lend's borrower do not use it yet.

Plus, **not a dev channel: the audit chain** (`auditLog`, `@onderling/secure-agent`) — the security layer's
own signed LINEAR record of key ceremonies/crypto (one author, per-entry signatures, `verify()` walks every
sig + link). It may SHARE the chain primitive, never the log; its retention COMPACTS rather than drops.

Rule of thumb: **concurrent writes must be equivocation-proof → spine · they merge → content · exactly one
must win → claim fold** (and the security layer's own integrity record → audit). A new cross-cutting ordering
need extends one of these — never a fifth mechanism.

Because the log is complete and local, the redaction question lives at the **export** boundary — a support
bundle or bug report is where identities are stripped or pseudonymised, not at the point of writing. The
device-local structured logger (`@onderling/logger`) takes the opposite approach for the layers below the
app, where there is no circle scope to key on: it is PII-safe *by construction*, accepting only event codes
and scalar fields and rejecting identifier-shaped values whatever field they arrive under.

**Reading it back is a projection, never a second store.** A projection selects on two axes, and it is worth
naming them because the function names alone do not:

- **scope** — one circle, or all of them;
- **content** — which entry *kinds* (`chat-message`, `task`, `governance`, `report`, …), and therefore which
  lane: the human-facing kinds, or also the silent system ones.

So the per-circle chat is `scope = this circle, content = the conversation kinds`, and the cross-circle
stream is `scope = all, content = everything`. A combine-and-filter surface is just a control that sets those
two arguments — not a new query path.

*(The shape in code: the kind table is `ENTRY_KINDS` (`packages/item-store/src/entryKinds.js`), and the log is read
through `query` (a filter over any field, a time window, muted kinds left out) and `entriesOf(type, circleId)`
(`apps/basis/src/eventLog.js`). No single projector takes scope and content as its two arguments by name yet; the
principle above is the design of record.)*

### The personal history mirror — the record, kept and portable

The log is the record, which raises the obvious question: what happens to it when the device is gone. The
answer is a **sealed follower**. On by default once a pod is attached (a person can turn it off), the mirror copies the device log outward,
batch by batch, into storage the person controls — the pod first, though any read/write/delete/list backend
fits. It adds no second authority: it follows, and restore hydrates those batches back through the *same*
verify-on-ingest gates a peer's statements pass, so a tampered mirror can corrupt nothing — it can only fail
to verify. The seal proves a batch is the owner's, not that each statement in it is what its author signed, so restore
is an ARRIVAL: every entry is handed to the rail that owns its lane (`restoreCheckFor`), which checks the statement's
signature, circle and declared kind (a chat line also that the text shown is the text signed); an entry it refuses
never lands and is counted. Whose key a statement is (the author↔member binding) is not judged at restore, since the
roster is being restored at the same moment; every read decides it, as for a peer's statement. A line is logged first and
signed right after, so the mirror can hold two copies of it: the signed one lands. Between two signed copies the rule of an
arrival decides (`statementSupersedes.js`: the author's own chain, then the hash).

Three properties make it worth knowing:

- **Sealed by the source, per device lane.** Batches are written under `log/<deviceId>/…` and sealed to the
  owner's own derived key, identical across their devices and re-derivable from the recovery phrase. Lanes
  never clobber each other; restore merges them by entry id.
- **Restore is a ladder, not a wait.** A fresh install hydrates the *recent window first* (last N days, or
  the newest M per circle — whichever is larger) so conversations open live, and the long tail lands in the
  background. Folds are deterministic, so arrival order cannot change any outcome.
- **Export is the same mechanism pointed at a file** — one sealed archive, opened again by the same hydrate
  door, and tested by actually re-opening it rather than by checking the file exists.

The same sealed lanes are what lets a **connection** (below) read while the acting device sleeps.

### Retrieval (RAG) — grounding the circle bot

Projections are one way a circle's own material is read back. Grounding a model in it is another. Each circle
has an assistant (the "circle bot"); before it answers via the LLM, it retrieves the circle's own relevant
items and weaves them into the prompt, so answers are grounded in the circle's real data (chores, tasks,
notes, messages) rather than the model's guesses.

**Flow.** The pre-LLM gate (`tokenGate.js`) routes each message: a deterministic command (`/done milk`) fires
directly with no model; anything else takes the `via:'llm'` path, where the gate calls `retrieve(text, ctx)`,
slices to `maxContext` (5), and injects the results as context.

**Two tiers** (`circleRetriever.js`):
- **Tier-1 lexical** — keyword match, always available, no model needed.
- **Tier-2 semantic** — ranks by meaning (a query for "car" finds "automobile"). Needs an embedder.

**Engine.** Tier-2 is backed by a per-circle `@onderling/pod-search` hybrid index (`makePodSearchRetriever`),
scoped `circle-rag/<circleId>` so circles never bleed into each other. Items are embedded once (content-hash
cache — unchanged items are never re-embedded) and each turn runs `query({mode:'hybrid'})` — reciprocal rank
fusion (k=60) over the lexical and cosine rankings. A `vectorStore` seam holds the vectors: both shells inject
a **persistent** one — web via `pickWebBackend` (IndexedDB, `@onderling/pseudo-pod/browser`), mobile via
`createAsBackend` (RN AsyncStorage) — scoped `circle-rag/<circleId>`, with an in-memory fallback under SSR / the
test env. So vectors (and the circle **items** they index, on the same persistent backend) **survive a hard
restart** instead of re-embedding; within a session, retriever rebuilds hydrate from the store (embed-once).
This closes cross-restart survival on the standalone (no-pod) posture. The other persistence path — a real
**signed-in Solid pod** — is **live-validated** too, against a local Community Solid Server: an infra-gated
`.css.test.js` (runs when a CSS is present, skipped from the default suite) confirms a circle with its items
survives an app restart on a signed-in pod, and exercises the ACP grant path against real CSS.

**Policy & privacy** (an instance of placement by trust — see Part 4):
- Gated by `llmTool: 'off'` ⇒ no LLM and no semantic retrieval.
- The embedder is policy-resolved (local Ollama / attested enclave); no embedder ⇒ tier-1 lexical only, zero
  embed calls — a graceful degrade, never an error.
- Retrieval is local; embeddings run only through the configured provider, so nothing leaves the device unless
  that provider's base URL says so. Vectors live under `private/state/search-index/`, never under `sharing/`.

### The standing help bot and onboarding

The circle bot answers inside a circle the user already has. A first run has none, so it is met by a different
standing bot: the user is dropped into a help circle ("Uitleg") whose only other member is the **Onderling
bot** — a real peer member of the circle, not a modal overlay. Onboarding is therefore *just the bot's chat*:
a guided conversation whose copy is resolved in the active language at the moment it starts (not frozen at
import), and whose "make my own circle" branch hands off to the create-circle wizard.

Two rules make the bot honest and unobtrusive:

- **Answer deterministically first, LLM only on consent.** The bot answers from a pure in-app card deck
  (`answerHelp` over `helpDeck`, ported from the onderling.org site — no DOM, no network, no storage). On a miss
  it *offers* to forward the question to an LLM; only after consent does it take the grounded help-answer path
  (`answerHelpViaLlm` — retrieval over the same cards, a plain chat call, no tool list, `null` on any failure).
  The wording is **conditional on the resolved route**: it says "via de vertrouwelijke assistent" only when a
  confidential route is actually in effect, plain wording otherwise (see `decisions.md`, 2026-07-18).
- **Tag-to-address.** Because the bot is a genuine circle member, it answers *every* line only in a real
  1:1-with-a-bot chat; in a circle with other people it answers only when the message names or @-tags it
  (`botIsAddressed`). The same gate drives the 1:1 assistant-header strip. One shared gate, both platforms.

### Chat and screens compose (and trigger each other)

Both bots live on the conversational side of the waist — which is only one of the two surface *families* over
it, and the two are not independent. There is **conversational** (chat/gate/slash) and **screen** (the
web/mobile GUI), and they don't merely render the same op in parallel — they **compose and trigger each
other**. On both shells an op that declares `surfaces.ui.screen` gets an **"Open" button** that opens
a full-screen panel (web `openCircleScreenPanel`; the phone's twin in `CircleLauncherScreen.js` over the shared
drill-down, `src/v2/screenDrilldown.js`); conversely a **row action inside a screen posts `{opId, args}`
back through the same waist** (`dispatchReady`). So a chat command can open a screen, and a screen action can
drive a chat flow. Three treatments — **inline menu · full-screen panel · chat** — are chosen per user.

*Current state:* the flat **list** surface (contacts/prikbord) is manifest-projected on both platforms — the
hardcoded `LIST_SCREENS` map is **retired**; `openCircleScreenPanel` reads its config from the projected
`NavModel.sections`. **Nav chrome has dissolved the same way and is now complete:** both the **tab bar** and the
**detail action-bar** project from one nav-chrome `NavModel` kind — `manifest.tabs[]` → `NavModel.tabs[]` and
`manifest.actions[]` → `NavModel.actions[]`, a small shared `NavItem`/`NavTarget` vocabulary (`tabProjection.js`
· `actionProjection.js`) that both shells render from. Every consumer reads the *same* roster: web's tab bar
(`web/v2/circleTabBar.js`), web's circle detail *and* the **live web kring (circle) ⋯ menu** (`circleDetail.js` ·
`circleView.js`), and the mobile tab bar + **live mobile kring ⋯ menu** (`CircleTabBar.js` ·
`CircleLauncherScreen.js` via `circleTabsMobile`/`circleActionsMobile`) — the duplicated `TABS`/action literals
are gone, and each shell only *filters* the identical roster by an action's `platforms` + `requires` gate.
A tested generic side-panel (`openPagePanel`) is the live renderer for simple `surfaces.page` ops on **web**
(e.g. the docked `set-relay` panel); its RN sibling is `OpPageModal` (`apps/basis-mobile/src/screens/v2/`),
which paints the same `surfaces.page` op over the same `buildFormSpec` — so an argument-taking op is a form
on both shells, and neither depends on a chat route to run it.
Still bespoke **by design**: the settings-hub panels (my-data, advisor) and the **circleFolio browser** (a
separate surface KIND, parked). The compose/trigger loop (open-screen button ↔ `dispatchReady`) is wired on both
shells; each paints the panel with its own renderer over the shared drill-down.

---

## 3 · The domain

*What the system actually models: one algebra of circles, types, and capabilities; the stores and typed items
that algebra lands on; and how every kind of sharing is a move over a single sealed resource.*

### Circles, types, and capabilities — one algebra

A few concepts are deliberately *the same thing*, so that data, permissions, and audience line up instead of
drifting apart:

- A **circle** is one scope worn several ways at once: the **audience** of an item (who may see it), the
  **storage key** (data is keyed by `circle + type`), the **capability-policy scope** (permissions are
  per-circle), and the **pod routing key** — all one `circleId`. (A circle is itself an item type.)
- A **capability** is a **`(verb × noun)`** pair — the **verb** is a canonical **atom** (`add` · `list` ·
  `update` · `remove` · `complete` · `claim` · `share` · …) and the **noun** is an **item type** (`task` ·
  `note` · `offer` · `contact` · …). So "who may do what" is a set of `(atom × item type)` pairs, authorized
  **per circle at `callSkill`** (default-deny).
- A manifest **declares** its `nouns` (its capability surface); its ops just fill in the implementing `opId`.
  The same item-type registry that validates stored data supplies the nouns.

The upshot: the **type axis** (item types), the **verb axis** (atoms), and the **scope axis** (circles) compose
— **storage, permissions, and surfaces are all projections of one `(circle, type, verb)` space.** That is why a
new noun added to a manifest becomes storable, gate-able, and renderable at once.

### Can this op happen here? — three layers, asked in order

"May a person do this, in this circle, right now?" looks like one question and is three, asked by three
different owners. Naming them is not pedantry: a surface that skips a layer offers something that cannot
work, and a surface that conflates two gives the wrong reason for refusing.

- **Structural — does this op exist on this surface at all?** Answered by the **manifest**, once, for
  every surface: `surfaces.slash.command` puts an op in the slash-suggest pool, `surfaces.ui` makes it a
  button or a page, `surfaces.attach` an attach-menu entry, `appliesTo` separates a row action from a
  standing one, `platforms` separates web from mobile. This is the projection layer — `renderWeb`,
  `renderChat`, `renderAttachments` — and it is settled: declared in one place and read by everyone.
- **Contextual — given it exists here, may it happen now?** Answered by the **circle**, and composed by
  `opAvailability`: is the op's app one this circle composes (`policy.apps` → the dispatch catalogue), is
  its feature switched on (`requires`), and may this member do it (the capability matrix). Deny-wins;
  hidden beats greyed. It returns a **reason**, not just a verdict, because "that app is not switched on
  here" and "I do not know that word" are different things to be told and only one of them is about
  anything the person did.
- **Authorisation — may this *caller* invoke it?** Answered by the **peer relationship**: `PolicyEngine`
  checks a skill's `visibility` (`public < authenticated < trusted < private`) against the caller's trust
  tier, plus the CapabilityToken an A2A op carries. Deliberately not folded into the layer above: *this
  circle does not do that* and *you may not ask me that* are different refusals. **`private` is self only, never
  granted:** a private skill (the recovery phrase, the owner root, enrolment, device retirement, surface grants)
  is reached only by the identities the host names as self when it builds the gate, whatever tier the registry
  holds for anyone else; `trusted` is someone who acts with standing but is not the owner (a hosting bot's admin,
  a token holder).

The order matters. A projector asks the manifest whether the op appears on its surface, then asks
`opAvailability` whether it may happen; the authorisation layer applies at the door, to a caller, and
never to the local person's own affordances.

A household bot's things live in ONE circle store under the bot's own circle id, `house-<24 hex>`, minted from the
facts of its founding at the bot's first boot and kept (`householdBotStore.js`, core `foundingId.js`) —
never a fixed name, because a circle id is the scope key on every device and two households under one name
would merge on the phone of someone in both. A person's node has no such default: an act that names no circle while
none is open is refused (`circle-required`), unless its noun is declared for the person's own place, which is their
own store. The circle's rules exist once someone takes the household into their own
app (`/in-app`, behind the admin's setting): the bot founds it, and the invite is bound to the person's chat key.

A door that acts for people (a household bot) adds checks of its own, and so will grants and the realm's
remit. Each stays where it binds — folding them into one function would move enforcement away from the place a
different client cannot skip — but the ORDER and the REASON are one thing, written here once:

**The order, written once:** `admission` · `tier` · `door-map` · `door-role` · `availability` · `op-rule` · `door-settings` · `grant` · `remit`.

- `admission` — the door lets the person in (a code, its bootstrap list); nothing reaches the waist before it.
- `tier` — the host gate: the op's visibility against the caller's tier (`private` is self only).
- `door-map` — is the op on this door at all (a bot's slim map); `door-role` — does the door narrow this role
  (an observer reads).
- `availability` — `opAvailability`: the circle composes the app, the feature is on, the capability allows.
- `op-rule` — the op's own rule (the tasks app's `rolePolicy`: who may claim, reassign, complete).
- `door-settings` — the door's household settings loosen or tighten that (who may give chores, whose names show).
- `grant` · `remit` — later: a grant carried on the lane, the realm's remit.

Every check answers "go on" or one refusal shape, `{layer, code, message?}` (`apps/basis/src/v2/refusal.js`);
a composition declares the checks it asks as an ordered list of these layers (a bot's door: `botRungs.js`) and asks
them deny-wins — the first no is the answer, and a later check never re-allows what an earlier one refused. The
layers a surface asks before the model sees any tool (tier, map, availability) are folded once per turn into what
the model is SHOWN; the rest run at the waist on the one call. A fitness test pins the code's layer list to the
line above, so the two cannot drift.

**How heavy an act is, and how far each door goes** (2026-11-19). Every op that writes declares what it writes
(`writes: {scope, what}`; [`conventions/manifest-standard.md`](conventions/manifest-standard.md)), and its weight, 1
to 6, follows from that (`opWeight`, `packages/app-manifest/src/atoms.js`): a read 1, the person's own content 2, a
circle's content 3, the person's control 4, a circle's control 5, keys 6. A door reads the weight instead of keeping
its own list of what is too much, and an op with no weight is not offered. The person's own "+" offers nothing above
its ceiling (`withinWeight`, `src/assistant/plusDoor.js`): 3 by default (a circle's things, after a yes on the card),
set per persona in the persona's editor (behind the persona button) to 0 (no model; the "+" stays), 1 (reads) or 2 (own things), kept on the persona as `_plus.ceiling` and inherited
from the general persona. A turn with several selves ticked holds to the strictest, and the ceiling cuts both what
the model is handed and every other way in (a slash line, a phrase, a form). In the own place an op whose widest
scope is a circle weighs as the person's own (`ownPlaceWeight`), since its write lands in the person's store. The
household bot's role columns agree with the weight (an observer 1 and 2, a member up to 3, an admin up to 3 and 5)
except for a closed list of ops, each naming its reason on its own manifest row (`botException`: the person's own
screens, the identity link, the household in their own app). None of them has a chat surface, so the bot's model is
never handed an op above 3, and their effect and any secret stay in the person's private chat. A test pins the
columns to the weight (`botTableByWeight.test.js`).

*Found the hard way (2026-08-28): the composer's attach menu did the structural layer and skipped the
contextual one entirely — projected once at module load, offered whole, while dispatch resolved through
a per-circle catalogue. Tapping an entry threw, and the shell answered "I couldn't turn that into an
action": the app blaming a person for its own configuration. The fix was not a fourth gate but a layer
that nobody was asking.*

### The data plane — circles, stores, items, verbs

The algebra says which axes exist. The data plane is where they land in the running code. Parts 1 and 2
describe how a *request* travels; this is what it travels **to**: one sentence, then the parts.

> **A circle owns one store; a store holds typed items; a type gets the standard verbs for free and adds
> its own where it needs them; and whatever the store holds is what syncs to the circle's other members.**

**Circle → store.** The scope axis is also the storage axis: a circle's items live in one
`CircleItemStore` (`packages/item-store`), rooted per circle. "Which circle" is not a filter applied to a
shared pile — it is which store you are holding. Two stores for one circle is a defect, not a design.
The store keeps its items in memory once read — the stored text per item, with its type as the type index, one
truth whose at-rest form is the sealed medium below — and serves `list` / `listByType` / `get` from there while
the medium's `revision` is where its own writes left it; any other change beneath it drops what it holds.

One row in that store is not synced like the others, on purpose: the roster's **trail row** (the
`membership-redemption` item a circle's membership is projected from). Its addresses enter the projection
only proven, it is patched in place by the announce receive path, and it reaches other devices by carriers
that keep that trust — the join statements on the membership lane, the announces, the roster seed between
a person's own devices. The items lane, which carries a store's rows as causally merged snapshots, neither
serves nor applies a roster row (`packages/circles/src/rosterTrail.js`): two devices of one person each
hold "the person's row" with a different primary address, and a snapshot of one replacing the other is how
a device came to refuse everything its sibling signed (2026-09-13).

**Store → items.** Items are typed, and the types are declared, not implied — `packages/item-types`
carries a schema per canonical type:

> `task` · `note` · `chat-message` · `chat-thread` · `offer` · `request` · `claim` · `calendar-event` ·
> `announcement` · `reveal-request` · `neighbourhood-job` · `view` · `circle` · `shared-ref` · `removed-list` ·
> `removed-entry` · `media` · `inbox-item` · `intention` · `rsvp` · `membership-redemption` · `group-rules` · `list` ·
> `list-item` · `board`, and in a person's own scope (`OWN_SCOPE_TYPES`) `contact` · `message-request` · `shared-card` ·
> `offering-ask` · `device-link` · `membership-code` · `post-answers` · `read-marks`

(`CANONICAL_TYPES`, `packages/item-types/src/canonical.js`; a plugin adds its own nouns, below.)

**A message and a task are siblings.** Both are typed items in a circle's store; `chatEnvelope.js` sits
beside `taskLifecycle.js` in the same package. Neither is privileged, and neither belongs to an "app".

**Items → verbs.** Every type gets the canonical atoms for free — `add · list · get · update · remove`
(`createGenericAtomHandlers`: *declare a noun → get CRUD*). A type that needs more declares bespoke ops,
and `resolveAtom` lets those win over the generic ones. So `task` adds `claim` · `submit` · `approve` ·
`reassign` over its DAG (`dag.js`, `taskLifecycle.js`), while `note` needs nothing beyond the atoms. This
is what makes "one algebra" affordable: **unify the store and the transport, never the operations.**

**State is derived, not stored.** A task's status comes from `effectiveStatus(task, …)` over its
dependencies — the row is the materialised head, the transitions are the history. Same shape as the event
log in Part 2: durable records, derived views.

**Store → the wire — READ THIS TWICE, it changed.** The sentence that used to stand here ("a store is
bridged to the circle's peer mirror by `wireStoreMirror`… this is the only fan-out path") described the
pre-convergence world and is no longer how production carries anything.

What is true now: **the device log is the record, and the rail is the carry.** Every store type publishes as
a **signed lane statement** on the rail; a receiver verifies it and folds it into its own log, and the store
row is the materialised head of that fold. The routing is decided **per composition, not per type** — when a
device log is composed (which is every production shell) everything goes as a signed statement and the legacy
mirror is never touched; only a legacy or test composition without a device log still carries over the mirror
itself.

The mirror machinery has not vanished, and knowing why avoids a wrong conclusion when you read the code:
`wireStoreMirror` is still *wired*, but for production what flows through it is the rail's own publish valve
(`routeItemsMirror` is deliberately mirror-SHAPED so the wrapper is unchanged). So the mirror is the plumbing
*shape*, not the path. Its full dissolution needs a device log in every composition, and is parked as hygiene
rather than pretended done.

**The rule survives the change, and is what matters:** there is ONE fan-out path per circle. A type that
reaches a peer some other way is a second implementation of sync and will drift from this one.

**A plugin's noun rides the items lane.** The content lane is called the **items lane** (`itemsRail.js`, lane
kind `items`) because it carries every row a circle's store holds, not one type. A plugin brings no sync code: a
noun its manifest declares with a schema joins the node's type registry when the catalogue composes it
(`registerDeclaredTypes`, under the plugin's origin, never shadowing a name already there). From then on its rows
are rows of the circle's one store like any other, and the store's publish puts them on the items lane, which has no
list of types. A receiving device that runs the plugin merges the row into its store. A device that does not run it
does not hold the row: the signed statement stays on its log, and the head picks it up when the plugin is installed
there (a rebuild re-applies what the log holds). `extensionNounSync.test.js` walks this with the example plants
plugin.

**Two axes, declared.** How an item *reaches* peers and how concurrent writes *reconcile* are separate, declared
choices — **delivery** and **resolution**. Delivery is the live fan-out above plus the companions for what it
misses: a reconnecting device **catches up** (a request/response replay, or a pod range-query for a pod-backed
circle), and a message to one named peer takes the **addressed** point-to-point path instead of the circle
mirror. Resolution — how a receiver merges concurrent writes to the same item — is the consistency layer's
concern (§4 · Consistency & governance).

**A start writes no items.** Demo data (the household's three demo items, demo members, tasks and noticeboard posts)
is written only on a boot that asks for it (`seedDemoData: true`; `apps/basis/src/core/agent/demoHouseholdSeed.js`).
The web and the phone used to write the three household items at every start, so a kept store grew by three each
time; a real start now removes those copies once per device (only items whose author is the demo author and whose
text is a demo text, deleted without a fan, since they never left the device), and a mark on the device's marker
vault (`demo-seed-swept`) says it has run.

**A store never saves over what it could not read.** Every store on a device reads what it holds through one of a few
store kinds, and each kind does the same three things: it knows its format, it treats a value it cannot read (a newer
build's shape, a torn write, a value that will not open) as **not readable** rather than as empty, and it **refuses
every save over it** until a later read succeeds or a deliberate act replaces it (the person's start-over, an upgrade
that knows the format). The kinds: a Map snapshot (`mapSnapshotGate` in `@onderling/local-store`, stamped `{v, data}`;
a missing `v` reads as today's format), one key's JSON value (`getJson` on `sealedKeyValue` and its plain twin,
`apps/basis/src/v2/localStoreSeal.js`), one versioned document (the device log gets no save; the outbox, the inbound
record and the agent registry refuse their writes), and key material (never minted over a key that is there but
unreadable). A value kept this way is **said to the person** through one register (`notReadableStores`) and one
notice every shell shows (`apps/basis/src/v2/storeNotice.js`: the web and the phone on the circles launcher, the box in
its log), naming what is affected as plain words (messages, lists, settings), never a store's name. The relay keeps a
held row it cannot read until the hold window is past; a person's always-on device (the box, their companion) keeps an
outbox it cannot read and says so in its log (`apps/basis/test/boxKeepsUnreadableOutbox.box.test.js`). `lint-store-reads` holds the rule: a stored value parsed by hand, or a persist adapter without the
gate, is red.

#### Where the runtime does NOT match this yet

Written down on 2026-08-03 because all four were live, and because prose that flatters the code is worse than
no prose. **Reconciled twice since — wave 2 (2026-08-11) and the convergence re-root (2026-08-14): all four
are now resolved, verified against the code rather than claimed.** The durable fix for this section is to make
each row a guard (fail-until-built) rather than prose that drifts; until then it is maintained by hand, and
the honest tail is named below the table rather than dropped.

| | state |
|---|---|
| Chat messages live in **both** an `EventLog` and as a `chat-message` item type | ✅ RESOLVED (the content re-root) — the log entry IS the render event: one signed entry serves both roles, what you see and the proof of who said it. The duplication is gone, and the log is the record |
| `addTask` exists on the `tasks` app-origin **and** in `HOUSEHOLD_WIRED_OPS` over the circle store | ✅ RESOLVED — the lightweight `{text, completedAt}` model folded onto the rich shape (`555bdbd5`), and the lane set then closed over every store type, so the route is decided per COMPOSITION rather than per type |
| Tasks are correctly per-circle, and their store is **not** on the fan-out path | ✅ RESOLVED (wave 2) — the one-store collapse put the tasks store on the `ensureCircleSync` fan-out; a task now crosses A→B, proven + guarded by `appTaskFanTwoDevice` (one store per circle + per-type sync arrival) |
| `household` names circle-level machinery throughout (`addHouseholdPeer`, `getHouseholdScope`) | ✅ RESOLVED (wave 2) — the circle-infra was renamed (`addCirclePeer`, `getCircleScope`, `ensureCircleSync`, …); the remaining `household` is a legitimate template/app name, not circle machinery |
| Five **in-process agents** (host, household, tasks, pinboard, folio), each with its own key and vault, two with their own policy engine and trust registry | ◐ PARTLY (found 2026-10-23; decided the same day: two agents, the peer façade and the host) — household, tasks and folio are folded onto the host. **The circle engine's agent (pinboard) is the last one beside the host**, with its own key; until it folds, its ops are judged by its own engine. `scripts/lint-agent-count.mjs` holds the count and only lets it shrink, and checks that the Agent home names the same agents |
| A send to the **person key** is allowed only for the reasons on one list (`PERSON_ALLOWLIST`, `src/v2/peerSendGate.js`) | ✅ ENFORCED (2026-11-13) — a person-key send that matches no entry does not leave: it is held as `unknown-address` (`createHeldSends`, bounded in count and lifetime) and judged again when a roster read lands; every send still records which entry let it through (`allowedBy`) |
| The **inbound handler map** (which subtype goes to which handler) is one shared composition (`src/v2/inboundWiring.js`) | ✅ RESOLVED — all three shells build it with `buildInboundWiring`: the phone (`phoneInboundWiring.js`), web (`circleApp.js`) and the box (`bin/device-runner.mjs`); `makePeerRouter` is only the router each hands that table to |
| An item **shared across circles** is read from the circle's own store | ✅ FIXED in #2190 — from 2026-09-01 (`b02db13a4`, web's lists onto the circle's one store) until then, every share op read only the lists service's private registry (`svc.stores`), which a service over the circle store does not have, so a share from web answered `no-stores`. The ops now read the store through one helper, `circleStoreOf` (`src/v2/circleShare.js`), on both shells; `shareOverTheCircleStore.relay.test.js` walks it over a real relay |
| **NKN** carries the same sealed envelopes as a relay | ◐ OVER PLAIN `ws://` — mainnet NKN nodes refuse a TLS client ("predecessor node doesn't support WSS protocol", three tries of three on 2026-12-28; without TLS two of two connected), so `NknTransport` dials without TLS (`NKN_DIALS_TLS = false`, `packages/transports/src/NknTransport.js`). What rides it is sealed and signed by the secure layer, so a node sees addresses and sizes, not content; the connection itself is plain text, so the Android app allows plain text for it (`network_security_config.xml`, #2189) |
| Every peer send leaves through the one send gate | ◐ ONE DECLARED EXCEPTION — the screen view (a granted screen on another device) runs its own secure agent and sends outside `peerSend`; `oneSendGate.test.js` names it as the only exception |
| A member removed from a circle stops being that circle's address at once | ◐ LAGS ONE READ — the gate's circle-address index (`createCircleAddressIndex`) drops a removed member's address at that circle's next non-empty roster read, not at the removal |
| Everything a shell writes to the device is **sealed with the content key** (`localStoreSeal.js`) | ✅ ENFORCED (2026-11-20) — the stores and the small key-value stores of a person's content are sealed on every shell; what stays readable is named with its reason on its row of the storage register (`lint-storage-register`); none of it as debt (the Agent home lists it) |
| The circle engine (`apps/pinboard`) keeps a **second physical store**, one pile for every circle tagged by circle id | ◐ PARTLY — noticeboard POSTS live in their circle's own store and ride its lane: pinboard is handed the host's circles (`hostCircles`) and writes and reads posts there (`apps/pinboard/src/lib/routedStore.js`); the copy into the circle store and the bridge back are gone. Who answered a post is the poster's own and stays on the poster's device. The pile still holds the circle engine's other rows (membership codes and redemptions, rules and their acceptances, the circle-chat mirror, reports), each tagged by circle id — the shared pile this section forbids, for those rows |

**The honest tail, so the table is not read as "finished":** the mirror OBJECT and the peer-roster machinery
still serve compositions that have no device log (test fixtures, the manual-pairing skills). Full dissolution
needs a device log everywhere; it is parked as hygiene, not claimed done.

**The rule these violations share:** each is a place where the code can no longer tell "did not happen"
from "happened fine". That is the failure mode this architecture is most exposed to — everything here is
composed of best-effort seams — so **a seam is not done until something crosses it**, and the guard for
this section is a per-type sync matrix: one item of every canonical type, two real peers, asserted arrival
([`apps/basis/test/perTypeSyncMatrix.test.js`](../apps/basis/test/perTypeSyncMatrix.test.js)).

**A screen's data is a head, not a read per landing.** Vandaag's blocks (and, next, Mij's) are held as last read for
the landing's key (`src/v2/screenHead.js`) — a projection in memory for the session, never persisted. What makes it
stale is what changes it: the circles' items (`agent.onCircleChanged` — this node's own writes and members' items
that landed, every shell by construction), the event log (chat, unread, news), a different key (the page, the circles
shown, the selves), and an act of the person's own that writes no store (`invalidate()`). Stale while shown is one
read after a short wait; stale while hidden waits for the next landing, so an idle screen does no work.

**Reading across circles is ONE projection per noun, rows tagged with their circle.** "My things", "my agenda" —
any item type across the circles a person is in — is `acrossCircles` (`src/v2/acrossCircles.js`): per circle the
type's own `list` (its bespoke op where the manifest declares one, else the generic store handler, through
`dispatchCapability`), each row tagged `{circleId, circleName}`, filtered by the type's presenter
(`itemPresenters.js`: its label, its moment, whether it is mine), merged, sorted, capped. It walks the circles'
stores; it never merges them. Messages are not read this way: their log entry is the render, so they stay on the
event-log projection. A person's own calendar (an appointment of no circle) is a source beside the circles'.

### Tasks, roles, and task-scoped grants

Tasks are the worked example of the algebra above, and their substrate is deliberately thin. The canonical store
is **`CircleItemStore`** (`@onderling/item-store`) — a generic, per-circle, type-indexed item store over an
injected `DataSource`; the older monolithic `ItemStore` is **retired** (kept only as a parity reference for
migration tests and the pure `computeStatus`). Every task behaviour is a **pure function over that store**, not a
method on a god-object: the lifecycle verbs (`claim` · `reassign` · `markComplete` · `submit` · `approve` ·
`reject` · `revoke`) live in `taskLifecycle`, CRUD/query in `taskCrud`, and `createTaskStore` wraps the pair back
into an ergonomic (emitter + audit + sync) surface for callers that want one.

Three capabilities fall out of that shape:

- **Co-ownership.** A task's owners are an `assignees[]` array capped by `maxAssignees` (default 1); the singular
  `assignee` is a mirror of `assignees[0]`. `claim` compare-and-swap-appends the actor, so several people can own
  one task without a second code path.
- **Cross-circle "my tasks".** A pure aggregator walks a user's circle bundles and projects a per-circle
  `{open, overdue, awaitingApproval, mine}` roll-up (mine = `assignees` includes you), sorted busiest-first — one
  view across every circle without merging their stores.
- **Sendable lists.** A whole container subtree can travel into another circle: a pre-order subtree walk
  (`collectSubtree`, depth-guarded) fans the single-item in-place share over every node
  (`shareContainerTree`), so sending a list is the sharing primitive applied N times, not a bulk copy.

Authority over tasks rides on two capability-token primitives, both enforced by the one `PolicyEngine`:

- **Roles as capability bundles.** A role is a `RoleBundle` — a named, frozen set of grant-templates; assigning
  it calls `RoleGrantManager.materializeBundle`, which signs each template into a real `CapabilityToken` scoped to
  the member and group. The display role and the enforced authority are the same object. In the kernel and tested there;
  Basis does not grant circle roles this way: there a role is folded from the membership lane, and what it may do is
  judged per act. Basis uses the bundle's shape for one thing, the grant a connected screen holds (`surfaceGrants.js`).
- **Task-scoped grants (the mandate / *entrust* primitive).** `TaskGrantManager.attachGrant` issues **one**
  capability token equal-or-narrower than the granter's, stamped `constraints.task = taskId`, **off by default**;
  `revokeTaskGrants(taskId)` revokes it on task complete/cancel. In the UI this is **entrust** (NL
  *toevertrouwen*): a task owner delegates "act as me" or "use this offering" for just this task, chosen from an
  extensible grant-kind taxonomy and routed through the confirm gate. The kring **Taken** tab surfaces both the
  task list and the entrust picker; the grant/legibility logic is shared, the web and mobile pickers are thin
  projectors over it.

### Offerings and the three disclosure axes

Not everything a person can do arrives as a task someone already wrote down. Alongside the *invocable* skills an
agent advertises (the A2A sense — see `decisions.md`, 2026-07-17), a person's own "I can do X" is an
**offering** (NL *aanbod*) — a disclosure-controlled profile property, held on the roster as `MemberMap.offerings`
and normalised against a fixed taxonomy in `@onderling/agent-registry`. It is *data*, not a callable, and it
becomes reachable to others only through the disclosure policy.

That policy is **three independent axes** per property, not one show/hide flag:

- **disclosed** `{enabled, rung}` — the only axis that releases a value, at a chosen rung on the coarsening
  ladder. A chosen rung is applied or nothing goes: what cannot be coarsened is withheld, and an offering at its
  category rung goes out under a key made from the category, never from its words.
- **matchable** — may participate in on-device matching *without* being disclosed (`matchable` can be true while
  `disclosed` is false). Matching runs on the matchable set (`matchProfilesMatchable`) and never forces a
  disclosure.
- **requestable** — decides where a member's question about it lands: in the owner's list of questions, or among their
  messages (default false; in the alpha honoured only where `disclosed` is on).

All three persist independently across a registry round-trip. **A question about an offering** never executes anything:
it is a field on an ordinary private turn (`offeringAsk` on `contact-msg`), sent to the member's address in that circle.
The contact door decides whether the turn gets in; behind it `offeringAskTurn.js` decides whether the question becomes a
row in the owner's list (an `offering-ask` item on their **own** store, never the circle's, which syncs to every
member) or stays a plain message with a remark. The owner accepts, answers or declines on that row; an accept or an
answer goes back as a turn, a decline only when the owner chooses to say it. Neither a question nor its answer ever
travels unsealed.

### Sharing — in place, across circles, and beyond them

Tasks, offerings, and every other item type share one further problem: how an item crosses from one circle to
another without being copied, and how that crossing is taken back.

Sealed circles (postures p2/p3) encrypt content under a per-circle **group key**, kept in a *versioned*
**group-key resource** on the pod — each version wrapped to the then-current members' keys. Membership **is**
the gate: a member proves they belong by unwrapping the current version; a revoked/never member can't, so
they're denied (`readGroupKey` throws — they never see ciphertext, let alone plaintext). Every kind of sharing
is a move over this one resource, so it never copies data it needn't and revocation is real.

The same group-key seal also gates a circle's **chat history at rest**: under the `pod-signal`/`pod-only`
data-move (Part 4), each message is sealed with this exact `{seal, open}` and written to a range-queryable
per-circle log (`@onderling/pod-client` `sealedMessageLog`, over the blind `StorageBackend` port) — the store
moves opaque ciphertext, the seal is the gate, and a circle whose key can't be resolved is refused rather than
written in plaintext (invariant #7).

- **Canonical (in-place) sharing.** To share an item to another *circle* without minting a copy, the origin
  re-wraps the item's group key to the recipient and grants ACP read on the canonical resource; the recipient
  reads the single copy in place through a `shared-ref` pointer. **Revoke = rotate**: a fresh group-key version
  is wrapped to the *remaining* recipients — forward secrecy, since content sealed after revocation is
  unreadable to the dropped member. One resource, one copy, revocable. Two admins who rotate at the same moment both mint the next version with different keys; every
  device keeps both (a version is identified by its key, not its number), seals with the one whose key id sorts
  lowest so the race heals on the next write, and refuses a fourth distinct key at one version — the only place
  this concern meets an adversary. Keys minted before key ids existed count as one legacy key per version.
- **Historic keys, cross-version read.** A rotation *retains* the outgoing version (appended to the resource's
  `history[]`, still wrapped to its own recipients) instead of discarding it, so an entitled member can open
  content sealed under an older version they lived through — resolved by *authenticated trial* across the
  versions their key can unwrap. Forward secrecy is untouched: a revoked member is absent from every later
  envelope, and the live reader is gated on *current* membership — so a drop-out gets **no** historic access.
- **Out-of-circle sharing (to a person).** A recipient who is in *no* circle can be granted access, identified
  by their **published network key**. No new cipher: their X25519 sealing key is derived from their Ed25519
  network identity via the same `ed2curve` map the agent already uses for `nacl.box`, then the same re-wrap
  primitive applies. A per-circle **`shareOutOfCircle` policy** governs it — `prohibit` (blocked), `notify` (a
  revocable canonical grant **plus** a notice to the circle: its admins, or a `permission-log`-tagged pinboard
  post), or `silent` (a **copy** sealed to the recipient, leaving no ACP/pointer trace in the circle — more
  private). Pre-grant history is never handed to a new out-of-circle recipient unless explicitly opted in.
- **An own appointment, shared with a contact.** Between two nodes an appointment travels as an *item*, never a file:
  a contact is a two-member pair circle with a store, so "Delen met…" on an own appointment writes a minimal copy
  (title, when, length — no attendees, no source id) into that pair circle, carried by its lane; the link stays on
  the sharer's side (a `shared` mark on the source), so a move or a cancel there re-shares the same copy. The own
  sheet offers only contacts a pair circle already connects; the op decides, and refuses without one. The `.ics`
  feed stays for a reader that is no node.
- **The receiver — "shared with me".** A silent copy is pushed over the relay straight to the recipient's peer;
  their device receives it into a per-user, *tiered* store (local, mirrored to the pod when signed in) surfaced
  behind Vandaag's "Wacht op jou" chip. Opening it needs the device's own sealing key — derived from its network secret, which
  stays **encapsulated** in the agent identity: the kernel exposes only an opener *closure* (`sharedCopyOpener`
  hands the secret to an injected builder internally and returns just the closure), and the pod-client adapter
  supplies the derivation. The secret never leaves the identity.

---

## 4 · The system

*What it all runs on: the layer stack, the rule for where compute is placed, the inter-agent axis with the
paths that carry it, and how a circle's state stays consistent without a server.*

### The layers — kernel, adapters, substrates, apps

Code depends downward only — a project-wide invariant (full detail:
[`conventions/architectural-layering.md`](./conventions/architectural-layering.md)):

```
apps/                        thin compositions — per-app glue + UI
  ↓
packages/{substrates}        reusable building blocks — item-store, offering-match, notifier, app-manifest,
                             pod-client, sync-engine, … (a gradient: runtime-foundation → feature → facade)
  ↓
packages/core                the KERNEL — a lean set of PORTS + kernel logic
```

- **The kernel (`packages/core`) is lean.** It holds the `Agent`, envelope/parts, the skill registry, the
  inbound-permission gate (`PolicyEngine`), the inter-agent invoke (`invokeAgentSkill`), `InternalTransport`, and
  the **ports** — `Transport` · `DataSource` · `ActorResolver`, plus the narrower `StorageBackend` (a **blind
  ciphertext store**: opaque `put`/`get`/`list`, no plaintext read — see *Sharing* in Part 3 for why the seal,
  not the store's access control, is the gate).
  The ports are the **named compatibility contract**: *implement the port + pass its conformance harness =
  compatible with the kernel* ([`conventions/ports.md`](./conventions/ports.md)). The concrete **adapters** live
  OUTSIDE the kernel — network transports in **`@onderling/transports`**, Solid-pod storage + on-pod identity in
  **`@onderling/pod-client`**, the vault family in **`@onderling/vault`** — and nothing in the kernel depends *up* on an
  adapter (guarded by `test/layering.enforcement.test.js`).
- **The developer SDK is `@onderling/sdk`** — the fat, batteries-included facade, **layered**: a *low* layer
  re-exports the kernel + default adapters (pass your own explicitly → maximal clarity/compatibility), and a
  *high* layer adds `createAgent()` (run-as-agent, defaults injected) + `connectSkill(agent, name, appFn)` (map any
  app function to a skill). "Import one thing, done"; drop a layer for full control. Defaults (e.g. `VaultMemory`)
  live in the facade, never the kernel.
- **Substrates** compose the kernel + adapters into reusable pieces, building on kernel primitives rather
  than reinventing them — a parallel transport or vault implementation would drift away from the security and
  compatibility guarantees the kernel carries. They form a **gradient**: *runtime-foundation* (vault, oidc-session, pod-client — near-required for a networked
  agent) → *feature* (offering-match, notifier, pod-search — optional) → *facade* (secure-agent, agent-provisioning —
  compose others). Extracted under a **rule of two** — generalise on the second independent need, not the first.
- **Apps** compose substrates (or `@onderling/sdk`), using the kernel directly only with a justification in the app
  README.

See [`repository-layout.md`](./repository-layout.md) for the full apps + packages map.

**How the monorepo resolves — the workspace + the two scopes.** All the code lives in one pnpm **workspace**:
many packages in one repo, linked to each other on disk (not downloaded). Two npm scopes make the layer stack
visible in every import — **`@onderling/*` are the substrate PACKAGES** (`packages/*` — item-store, core,
circles, sdk, …), **`@onderling-app/*` are the APPS** (`apps/*` — basis, pinboard, tasks, folio, …). "`@onderling-app`"
is NOT a second repo; it is the app scope. An app importing `@onderling/item-store` resolves to a **symlink**
pointing at the sibling `packages/item-store`, never a published copy. The tree is deliberately **FLAT**
(`.npmrc` `node-linker=hoisted`, per-app lockfiles) because Metro/Vite + the relative cross-package imports
need packages sitting at their real locations. Caveat worth knowing before you touch installs: a partial
`pnpm install --filter …` can **shred those symlinks repo-wide** (replacing links with copies, pruning
siblings you never named) — the deterministic fix is **`node scripts/relink-workspace.mjs`**, and inside a
working tree that is the fix rather than reinstalling
(full trap + tells in [`agent-notes-known-gotchas.md`](./agent-notes-known-gotchas.md)). A green test suite
means the tree is healthy; a flood of "cannot resolve `@onderling/x`" in apps you did not change is the relink
tell — not a "broken tree".

**The relink is part of INSTALLING, not just of repairing (measured 2026-08-24).** A full, clean
`pnpm install` on a fresh clone of this repo also finishes with links missing — not only a partial
`--filter` run. Measured: from a throwaway clone, `packages/core/node_modules/@onderling/params` is absent
where the working tree has it as a symlink, and the guards aggregate lands 17/18 with
`Cannot find package '@onderling/params'` until `relink-workspace` runs. So **the install step for this repo
is two commands, not one** — `pnpm install` then `node scripts/relink-workspace.mjs` — and anything that
installs from scratch (CI above all) must do both or it is testing a tree the developers never have.

The same measurement narrows a warning that has been carried as absolute: this tree DOES survive a clean
install (1m20s; `packages/core` then passes 1563/1563, identical to a working tree). "Never reinstall" is
sound advice for a working tree, where a reinstall costs time and gains nothing — it is not a property of the
repo, and reading it as one is what made CI look unfixable without a package-manager migration first. Note many substrate packages are **pure DI** (they import almost nothing;
consumers inject the store/fan-out — e.g. `@onderling/circles`), so "this package doesn't resolve `@onderling/y`"
usually means y is simply not its dependency, not that resolution is broken.

**A fourth region the diagram omits: the deployment / hosting layer.** Client apps host nothing. Server-side
services — **pod-HOSTING**, relay/proxy, the private-LLM enclave, rollout — form a separate layer, placed by
trust + latency (below), that sits *outside* the client apps. The `feedback` deployment occupies it (a live Solid-pod
host, HTTP services and a container stack that no client app has); it is split out of this repo into its own
(github.com/Onderling/feedback). In this repo the server-side piece is the relay (`packages/relay`).

### Placement by trust + latency

*Where* functionality runs is decided by **trust and latency, not convenience** — the default is never
"put it on a server". Sensitive compute (pod
access, sealing, the confidential LLM transport) stays client-side or in an **attested enclave** (TEE);
"server-side" means *extracting* code that is already server-side (pod-hosting, relay/proxy, private LLM), not
moving private data onto an untrusted host. Correspondingly:

- **Local-only mode is the floor; the pod is portability.** Every app works fully without an authenticated
  pod. Shared-state apps without a pod replicate P2P via kernel `MergeContracts` + per-member relay
  forwards. (The relay's `group-publish` fan-out was removed 2026-07-31: the frame named a circle in
  cleartext on the wire. The sender holds the roster and addresses each member.)
- **Pod is truth, local cache is reality.** When a pod is configured it's authoritative but slow; the UI reads
  the local cache and syncs on a cadence with optimistic, queued writes, so a pod outage never breaks the app.

### Agents interacting (the inter-agent axis)

The request flow in Part 2 is **intra-agent**: one interface → the waist → dispatch → functionality. Equally
fundamental is the **inter-agent** axis — agents as **peers exchanging over a transport**, carried by an
**envelope**. One wire carries three things: it **syncs circle stores** (with no pod, a write fans out to circle
members as envelopes), it carries **direct exchanges** (offer→claim, request→respond), and it enables **remote
skill-acquisition** — an agent authenticates into *another* agent's gated skill surface over a transport, with
identity, permission, and validation travelling **in the envelope**. This is what lets functionality resolve on
an external agent (consequence #2 in Part 1), and it's the substrate the developer-integration on-ramps (a
connected bot, a remote handler) build on.

**One send waist (`deliver`).** Every message a circle emits — a chat line, a broadcast, a 1:1 DM — funnels
through one primitive rather than the parallel send paths that used to exist. There is **one canonical chat
`Envelope`** (`@onderling/item-store/chatEnvelope.js`) with declared, pure projections — `toEventLogItem`
(the in-memory render event) and `toWireEnvelope` (the peer fan-out shape) — circle chat keeps no store row, its
record is the device log — so the shapes that used to be hand-reshaped (and drift) are now views of one datum,
proven byte-identical to their old producers by round-trip tests. Over that envelope: **one circle-broadcast**
(`broadcastToCircle`) fans to a circle's members, and **one addressed send** (`addressedDeliver.js`) folds the
two former 1:1 DM paths (the ephemeral contact-thread channel and wireChat's persisted `chat.send`) into a
single `deliver` — a DM is just `deliver` to an audience-of-one. That fold also made the contact/bot thread
**durable** (it was in-memory only, lost on reload): each turn persists to a durable thread keyed by the
envelope id, which doubles as the DM dedup nonce. `wireChat` now routes through the same core.

**One send gate (`peerSend`) — the address decides the circle** (2026-11-11). `deliver` is the content side; the
address side is one function in the agent: every app-level peer message leaves through `peerSend`, and below it one
wire call (`wireSend`, the only caller of the secure agent's `sendTo`; pinned by `test/fitness/oneSendGate.test.js`).
The gate decides from what this device KNOWS, never from what a caller remembered to pass (`decidePeerSend`,
`src/v2/peerSendGate.js`), in this order: one of my own devices goes by the device map; a member's per-circle address in
one of my circles is that circle's traffic — my circle self, the circle's connection points — found through an index
fed by the roster reads, whether or not the caller named the circle; a caller's circle that disagrees with the roster
is refused (`circle-mismatch`), and so is an address two of my circles claim (`circle-ambiguous`); anything else takes
the person path. The person path is allowed only for the reasons on ONE list (`PERSON_ALLOWLIST`): the invite exchange
(a joiner to the invite it is redeeming, the inviter's one answer or refusal, the one request a scanned pairing code
sends — a registry bounded in count and time, never standing), a view this self granted, a contact in this self's book
(at an address the row names, or one the identity link proves is theirs), and the person's address-fallback setting
last. A person-key send that matches none of them is HELD, never sent (`unknown-address`): the bubble shows pending, the
send is judged again when a roster read lands, and it ends at its lifetime or the hold's bound, logged either way. A
co-member is not on that list: they are written to at their circle address, as this device's circle self (the shared
Contacten read gives their row that address, `withCoMemberRoutes`), and a co-member no shared circle shows an address
for cannot be written to from there until their card is in the book. Each send writes ONE record (`agent/send.decision`: codes and scalars, never an address or a circle id) — what was
decided, each candidate transport and why it is or is not eligible, the one chosen, the outcome — so a failure on a
phone names its branch in the copy-log door without a new instrument. The transport layer still never learns that a
circle exists; the circle travels down as points (§ Reachability). Two rules below the gate: an answer to a circle
post goes to the poster's CIRCLE address, naming the circle, and with no such address it is refused
(`no-circle-address`) rather than sent to the person key; and a send that asks to speak as an identity this device
has not registered is held or refused (`SEND_AS_UNREGISTERED`), never signed with the main key.

Anything that arrives from outside as behaviour — a downloaded extension (a mapping of composite ops, or
declared flows) — passes ONE verifier before install and again at boot: its composites compile to flows and are
checked with the flow verifier (the secrets rule), every step must name an op the catalogue has, a step naming a
never-delegable op is withheld, and a step outside an installer-named scope is refused; the consent card names
each refusal (`apps/basis/src/mappings.js`).

**A circle reaches an outside toolbox through its household bot, never from a person's device** (decided
2026-11-18; detail in [`catalogue/tools.md`](catalogue/tools.md)). One op reaches every tool (`tools.useTool
{toolbox, tool, input}`, `src/v2/toolsManifest.js`), mounted on the box's waist; the call leaves from the box over
current A2A (1.0: the card at `/.well-known/agent-card.json`, JSON-RPC `SendMessage`, a bearer key the box's operator
placed; `src/v2/toolboxClient.js`), not over core's older native A2A path. An egress gate at the box's waist
(`wrapCallSkillWithEgressGate`, `src/core/agent/egressGate.js`) lets exactly the tool and its input leave, refuses a
toolbox that is not switched on before any call, and records each call on the box (`tool-call`: who, which toolbox,
which tool, how it ended; never the words). An outside answer is read under caps: at most 24 rows (`tools.rowsMax`),
a name, detail and seller cut at 120, 160 and 60 characters. The box fetches a thing's picture itself, only from the
toolbox's own host, only jpeg, png or webp by its first bytes, at most 15 kB each and 10 a reply, and only for a door
that shows pictures; the picture travels on as bytes and its URL never does, so no door contacts a shop. The things
are shown under a head per shop; a person chooses one with a button or by its number in words. The list shown is
kept per thread (`choiceThreadOf`), "meer" (`tools.moreThings`) pages the rest of a shop from that kept list without
a new call, and "which list?" names the list by id. A toolbox's own page is a paired **screen** of the person: it
calls `useTool` through the bot, as that person, over the relay. A screen's grant may hold an op that the
management screen paints no button for (`SCREEN_NO_BUTTON`), which is a different list from what a screen can never
call (`BOT_SCREEN_NEVER`). The pairing offer names its toolbox and the grant records it: a call for another toolbox
is refused (`toolbox-not-yours`), and a screen paired without one is not granted `useTool`. Every answer a screen
asks for is measured before it is sealed, and one too large for a single relay envelope is refused as
`answer-too-large`, never cut.

**A toolbox's page is a screen through one file, the screen client** (`src/v2/screenClient.js`, built into one ESM
file with its types and version by `apps/basis/scripts/build-screen-client.mjs`). It is the web app's own screen
composition (`createScreenView` over a browser agent) without the paint, so no screen logic is copied; nothing runs
at import. Given the toolbox's name and the bot's screen start link once, it pairs by the paste route (`startPairing`
gives the line the person pastes into their own chat with the bot and the code the page shows; `waitForGrant` answers
granted, refused or expired) and later resumes from what the browser kept. It keeps everything under a prefix per
toolbox (`basis.screen.<toolbox>.`, `onderling-screen:<toolbox>:`), and sign-out removes exactly those keys. A
call never throws: it answers the op's answer or `{ok: false, code}`, the code from one table (`screenClientCode`,
`SCREEN_CLIENT_CODES`). A grant that ran out and a grant that was taken away (`/schermen los`, a pairing elsewhere)
are ONE code, `grant-expired`, because the page does the same for both: pair again; the screen is then not paired.
A toolbox's own failures fold into `toolbox-unreachable`. Each call has an abort signal and a time-out (30 s by
default), and the client's state (not paired, connected, busy, broken after a call found no connection) can be read,
heard and awaited. A screen holds no content key, so what it keeps in the browser is a bearer credential by design.

The confidential LLM route for a Node process (the bots, the Telegram shell) is
`@onderling/llm-client/providers/privatemode`: the Ollama provider's wire and parser with Privatemode's SDK as the
transport, which attests the enclave and encrypts end-to-end on the caller's machine — no proxy; the key comes from the
environment or a key file, never from code. The assistant a door talks to is one composition
(`apps/basis/src/v2/assistantEngine.js`): the deterministic gate, retrieval over the items the door can see, the
last turns of the thread re-sent with every call (the model is stateless), and the interpreter when a route is
configured — the Telegram shell runs on it. Basis has a third shell beside
web and mobile, and it is not a shell so much as a DEVICE: `bin/device-runner.mjs` boots the same agent
headless on a machine that stays on, joins the relay, registers its per-circle addresses there and announces
them (the same three acts a shell performs on connect), holds its owner's circles, and hands each contact-thread
turn to their other devices. It is enrolled from the owner's other device — for the alpha, the web app —
(`--enrol`, once: that device's offer pasted, the phrase typed with echo off and never written; the next
start consumes the offer the way a shell consumes a scanned one); the other direction, the box created
first and handing its offer out (`--show-offer`), waits on a registry the box and the web app share (the
pod mirror), because a circle created on one device reaches a sibling only that way. It follows a circle's traffic
live the way every device of the person does: the circle fan delivers to one address per member, and the device that
received a statement carries the original, signed, on to its own siblings (the one sibling carry, `circleLanes.js`
`carryLandedStatement`), where it is verified as if it came from the circle — a sibling is a carrier, never an
authority. With a Telegram token present the same process also answers there — that is the
**Telegram shell** (`apps/basis/src/telegram/runner.js`), where a
`MessagingBridge` turn goes through the same compilers (`parseInput → resolveDispatch → runDispatch → renderReply`)
and, for free text, the circle composer's engine (`createCircleDispatch` with the deterministic gate); a button
tap returns as `opId:itemId` and dispatches like a typed command; chats pair by allow-list. Its words follow the
person, not the box: the thread's language (`/taal`) rides on every call the door makes (`ctx.lang`), and the agent
hands the shell's one translator that language for that call — the runner's own lines and an app's reply alike, never
a shared "current language", so two people's turns in flight cannot cross. A contact whose
card asks for it (`x-onderling.redact`) gets the **pre-send floor**: the channel redacts the turn on the sender's
device with `@onderling/redaction` before it leaves (the platform's default ruleset, or the ruleset the card
ships as data), the thread says so under its header, and the echo and the durable copy are the redacted text —
what left is what is remembered (`presendFloor.js`). Membership is
**proof-derived** from a per-circle signed log — a member is targeted for fan-out because the log proves they
belong, not because an ambient list names them.

**Where a message moves is a policy branch.** A circle's data-policy (`policy.pod`) selects one of three
send-path branches, resolved in one place (`circleDataPolicy.js`, which derives the store mode and catch-up
strategy off the same posture):

- **`fan-out-full`** (no-pod) — the full-body envelope fans to every member. This is also the **honest degrade
  target** for the other two.
- **`pod-signal`** (shared / hybrid pod) — the body is written once to the circle's shared pod as a sealed row,
  and members receive a lightweight **ref** envelope pointing at that row.
- **`pod-only`** (pod-only) — the row is written and *no* fan happens; members read the pod on catch-up.

What the pod row holds is the **signed statement** (chat and the items lane alike, each lane on its own rows:
`<circleId>/…` for chat, `<circleId>~items/…` for lists, tasks and the other item types). A member who resolves a ref, or
reads the pod back (on opening a circle, on coming to the front: `podLaneCatchUp.js`), hands that statement to the
lane's rail, which judges it exactly as a fanned one: signature, chain, roster, removal rules. The pod is transport,
never authority. A pod circle's store still writes its rows through to the pod (the cache medium), but a row enters a
member's store only through a statement the rail accepted: nothing lists pod rows into the store.

**Honest degrade — read this before assuming pod-signal is on.** `pod-signal`/`pod-only` take effect only when
a real shared-pod writer is wired *and* the write succeeds. **Both shells wire it** (2026-08-24), over one
shared custody resolver rather than a per-platform copy: `circlePodCustody.js` resolves the per-circle
`{backend, sealed, strategy}` triple with **live member-side key custody** — this device's vault-backed X25519
identity unwraps the circle group key — and each shell supplies only its own `ensureCirclePod` seam (web from
`circleApp.js`, mobile from `circlePods.js`) before handing the resolved data-move to the agent. The write is
**seal-or-refuse**: a sealed circle whose group key can't be resolved *throws* rather than write
plaintext (invariant #7). Whenever the writer is absent, the pod has no backend, or the seal is unavailable, the
branch **degrades loudly to `fan-out-full`** (logged, never silent) so the message still reaches every member.
The pod round-trip is proven against a MockPod and with live member keys in tests; on-device verification against
a live running pod is still forward work.

The paths that carry the envelope are below.

### Reachability

Two peers exchange over whichever path is currently usable; a **per-peer picker** chooses
(`RoutingStrategy.selectTransport`), no app code does. A peer is **one `Peer` with an address map**, not a scatter
of per-transport handles: `PeerGraph` holds each peer's `transports` (name → config), and
`PeerGraph.addressesOf(peerId)` flattens it to `{ transport → wire address }`, so the picker resolves the
transport-appropriate address for the peer it already knows.

The picker classifies its choice into **reachability tiers** (`ReachabilityTier`), an ordered ladder from
closest to most indirect:

- **direct** — WebRTC / BLE / mDNS / Local / Internal: no third party between the two agents once the link is up.
- **mesh** — relay (`@onderling/relay`) / NKN (the public messaging network, no operator to run) / MQTT /
  offline store-and-forward: an indirect, third-party-mediated link.
- **hop** — peer-as-relay (a third agent forwards a sealed or plaintext payload, hop-count + policy gated); a
  *routing* decision, not a transport class.
- **companion** — your own always-on device (the companion, defined in the Surfaces home) carries for you; the
  last-resort carry when no closer rung reaches the peer. Carrying for other people is the hop rung.

**Per-peer is not enough for a circle.** The picker answers *"how do I reach this person?"*, which is the
wrong question for circle traffic: a circle is reached the way **that circle** is reached. Left per-person,
circle content rides whatever transport wins for that peer — including one the circle does not live on,
where its per-circle address means nothing and the message is undeliverable.

So circle traffic carries a **scope**: the circle's own **connection points**. The constraint travels as
points (urls), never as a circle id downward or a transport name upward — the app owns points, the transport
layer owns transports, and neither learns the other's vocabulary. A circle with no recorded point rides the
deployment default; *"unconfigured"* means the default, never nowhere.

The scope **narrows** the candidate set; reachability still decides. (Replacing selection rather than
narrowing it makes an offline peer look routable and silently disables hold-forward.)

**What the scope refuses, and why it is a user's choice.** Per-circle addressing only works where a
transport can bind aliases — a relay can; NKN cannot, because an NKN client *is* an address, so per-circle
addresses would mean one client per circle. Routing a circle over a transport that cannot carry them does
not fail loudly: it silently strips **member-level unlinkability**, since everyone in two of your circles
would route to the same address. That is not a decision the router should take, so it is bound to the
existing **per-user address fallback** (default off, offered with its cost): with the fallback off a circle
whose points cannot carry per-circle addressing is honestly undeliverable — and the person is *offered*
the fallback the first time that holds a message, because holding silently is indistinguishable from the
app being broken; with it on, the user has accepted the trade and an NKN circle works. Concretely, on such
a transport the message goes **person to person on the wire** — to the identity the roster bound the
member's alias to, and *from* the canonical identity, since the transport binds the sender it authenticated
to the envelope's `_from` and would drop a per-circle one as a spoof — while the circle statement inside is
still signed by the circle key and roster-verified on landing. Accepting also re-drives what was held under
the old terms: those holds wait on *us*, not on the peer, so no presence signal would ever release them.
Same vocabulary as every other fallback in the product — no new concept, and the cost is stated where it
is incurred.

**The one exception is the join request itself.** A second persona may ask to join over NKN when the
circle keeps its data in a pod: after the join the pod reaches it, not NKN. The rule is that a circle reaches each member
over some route, so members on a relay and members on NKN may share one. An invite that names a relay is still asked
over that relay only. The request is
between two people, so no per-circle address speaks. The admin names the joiner by the key that signed the request's
envelope, never by the NKN address, which says only where someone is; the join pair must be signed by that same key.

**A different address is not enough on its own: a circle also signs with its own key.** A member holds a
**per-circle identity** derived from the profile seed (`circleIdentity`), and it is that key — not the
profile's global one — that signs a circle envelope and that content is sealed to. Without this the routing
address differs per circle while the keys in the header do not, so anything carrying the traffic can line the
circles up by key alone and the per-circle address buys nothing. Selection is by address: the transport
stamps one of its own bound addresses on the envelope and the security layer picks the identity that answers
there, so nothing below the app learns that a circle exists. Contact and pairing traffic still uses the
profile identity — there is no circle to speak as.

`RoutingStrategy.routeLadder(peer)` exposes the full `direct → mesh → hop → companion` ladder. **Built vs.
forward:** direct + mesh resolve from real transports (NKN end-to-end, relay, `InternalTransport`); the **hop**
rung resolves only when a peer-as-relay bridge resolver is wired, else it reports itself unavailable; the
**companion** rung is a declared **seam — its adapter is not built**, so it degrades honestly rather than
pretending to carry. Offline **hold-and-forward** exists today as a send *guarantee* (`sendTo(…,
{guarantee:'hold-forward'})` — a briefly-offline member has the message held and flushed on reconnect); a
*dedicated* hold-and-forward port is forward work.

**A refusal the sender cannot see is a known gap.** A receiver refuses a validly signed sender it has no roster row
for *silently* — a stranger learns nothing — so the sender cannot tell that refusal from "offline". When the refused
send opened with a handshake (the sender had not met the receiver), the handshake times out and the message is
held: a hold sent from a *young* address of ours (one registered less than `secureAgent.youngAddressWindowMs` ago,
whose introduction may not have reached every member yet) re-flushes on a short bounded back-off
(`secureAgent.youngAddressRetryMs`), then waits for presence as any hold. When the sender *already knew* the
receiver, no handshake goes first and the send reads **delivered**: nothing is held, and the message is **lost
silently**. Re-sending such sends blindly is not safe — not every receiver drops a repeat by `msgId` — and the
delivery receipt that would let a send stay held until confirmed exists only for chat messages, and only while the
person keeps receipts on. Closing it needs an acknowledgement that every kind of send carries.

The receiver does say one thing to a refused stranger: once per address, within a window per circle, it asks them
back for the circle's membership lane (`restoredCircleAskBack.js`; decisions 2026-12-29). Only the answer to that ask
passes, and what it carries folds as any statement does. A newcomer whose admin went off before her introduction left
her device is heard this way: he answers with her signed join of him and his own address statement.

**The relay has two limits, and a sender learns something different from each.** The first is a rate per
connection: a token bucket per socket (`relay.msgRatePerSec` 30, `relay.msgRateBurst` 60). A frame over it is
refused at once with `OVER_RATE`, written only to the socket it came in on and naming only that frame's envelope id,
so it says nothing about the receiver. `RelayTransport` keeps each frame it wrote for a short while
(`transports.overRateKeepMs`, 10 s) and re-sends a refused one after a second, one at a time at 10 a second, at most
five sends in all; after that, or when the frame was no longer kept, or the transport is stopped with it queued, it
tells the give-up path (`onUndelivered`, reason `over-rate`), and the bubble says failed. A waiting frame is also given
up and said when it is too old to be taken (`transports.overRateMaxAgeMs`, 5 min from its signed `_ts`, under the
receivers' 10 min replay window; checked while the socket is down too: reason `over-rate-too-old`) or when the queue
is full (`transports.overRateQueueMax`, 1000: `over-rate-queue-full`). A frame written in the last two seconds before
its socket closed (`transports.unansweredAtCloseMs`) may have lost its refusal with the socket: it is sent once more on
the next socket, never twice for a close; a receiver drops a copy it already holds by its id. Order is kept among re-sent
frames, not between a re-sent frame and a newer one. A relay that names no frame in `OVER_RATE` gets no re-send. The
second limit is the hold for a receiver that is not connected: the relay keeps the frame for up to 24 h
(`relay.queueTtlMs`), at most 50 per address and bucket, the oldest given up first (`relay.queueCap`), and within byte
caps per address, per sender, for addresses not yet seen and for the whole queue (`relay.queueBytesPerAddress` 5 MB,
`relay.queueBytesPerSender`, `relay.queueBytesUnknownPerSender`, `relay.queueBytesTotal`; over one the frame is
refused at once). When it gives up or refuses, it sends the sender an `undelivered` frame with
the envelope id if that sender is still connected. It reports only that give-up, never "queued" or "delivered" now:
that answer on demand would tell anyone whether an address is online.

**A circle address this device cannot place yet is parked, not dropped** (2026-11-10/11). A receiver that has not
read a circle's roster, or has read it but does not find the sender on it, used to drop the envelope — the old rule
was "refuse only where a roster is known", so the first messages from a member who had just joined were lost. The
roster port now has a third answer beside allow and refuse: `stale`, with an opaque bucket the kernel never reads (it
stays circle-blind). The secure agent PARKS such an envelope per bucket — signature verified, not delivered, capped by
count, bytes and age, no acknowledgement to the sender — the app reads that circle's roster again, and every parked
envelope is judged ONCE more: accepted ones are delivered in arrival order, the rest are dropped and counted. A sender
whose circle address is not yet bound (`unbound-sender`) is parked the same way.

**Two unrelated "hop"s — don't conflate them.** The **transport-hop** above (the `hop` rung) is peer-as-relay
*routing*: forwarding a payload through an intermediary peer to reach a target. A **social match-hop** —
relaying a skill query one degree further through a contact who allows it — would be *discovery* and would never
appear in this reachability ladder. None is built: the inert stance toggle and hop-prompt that stood for it were
removed, and relaying for others is to be designed as a rung with its tier policy and sender binding.

Transport details: [project overview → Reachability](../README.md#reachability--transports).

### Consistency & governance

Reachability gets a message to a peer. What happens when several peers write at once, or when one of them lies,
is the last system-level concern.

A circle's state lives in **one signed log stream** (the `EventLog`) — chat, membership, key rotations, and
governance events all ride it; no central server arbitrates. Four layers keep it consistent under partitions
and bad actors, weakest concern to strongest:

- **L1 · concurrent edits** — benign divergence (two people editing offline) is a deterministic merge, not a
  conflict; eventual connectivity converges. The merge is a **declared resolution policy** per
  `(item-type, field)`, receiver-enforced so a sender cannot pick a weaker one: **content** (last-writer-wins —
  posts, notes, task text) · **claim** (first-wins / immutable-once-set — a task's assignee, a reservation) ·
  **field-clock** (a declared field-set merges by its own `*At` clock, whichever row won — a contact's hidden
  mark on one device and its persona on another both survive; declared on the type, `CANONICAL_FIELD_CLOCKS` in
  `@onderling/item-types`) · **set-union** (a grow-only set on an own-devices type, pruned below a shared floor
  that merges by max — the person's read marks, so read on one device is read on all) · **spine** (deny-wins —
  membership, roles, keys; enforced by the L3 hash-chain below). (Rich collaborative
  content-merge — sequences, text — lands later with folio versioning.)
- **L2 · forgery** — every event is signed by the author's **per-circle key** + proof-of-membership, so
  non-members can't inject and members can't forge each other's events.
- **L3 · equivocation** — a member signing two contradictory events (telling different peers different things —
  double-voting, key-splitting) is caught by a **per-author hash-chain**: each governance-spine event carries a
  `parentHash`, so two events sharing a parent are a self-verifying **fork-proof**. Any replica holding both
  halves mints it; the fold removes the author at the fork's depth (what they signed before it stands) —
  the circle's governance layer below decides what happens next.
  *Scope: the hash-chain covers only the governance/membership/key event types — chat stays on the mergeable
  concurrent-edit path (forking chat isn't an attack).*
  **Membership first, the key follows.** A join is written in this order: the redemption row, the roster entry, the
  signed `join` on the membership lane, then the sealed circle's key grant, which names that join as the admission it
  follows. Every change to the key that adds someone (a join's grant, a device's enrolment by its owner) asks again,
  on each compute, whether they are still in after that admission (`memberStatus`, placed in the lane's causal order by
  ancestry, never a clock); a removal that came after it stands, and an answer that cannot be placed writes nothing.
- **L4 · governance** — each governed action maps to a **decision-class** in the circle policy
  (`governance: { removeMember, rotateKey, changeRule, changePolicy } → any-admin | admin-quorum | member-vote`).
  A `member-vote` tallies `governance` events over the **full proof-derived membership** (not the reachable
  subset), so a partition can't unilaterally decide; an unreachable threshold **pends** (safety over liveness),
  with an **admin-override** valve once a vote sits past its deadline. If the **last admin** departs, a
  **deterministic caretaker** is appointed — the member the whole circle independently computes from the log (a
  hash-of-the-departure pick, next-in-line if unreachable), never a locally-rolled random that would itself fork.
  **Every member's device enforces the class, not only the author's app** (2026-11-13): a removal, a role change, a
  rules change or a settings change that skipped the vote its class asks takes effect on no member's device. Each
  device judges it by its OWN tally of the proposal the statement names (a recorded "approved" alone counts for
  nothing), and by the settings version the statement carries (`policyVersion`, stamped by construction at the
  emitters), so a removal made under any-admin stays valid after the circle tightens. An author's own later
  settings change draws its line through that author's hash chain (what they signed before it keeps its stamp), and
  no device clock enters a tally. For the membership lane the gate is a predicate the kernel's roster fold takes
  (`governedGate`); the host builds it from the circle's settings chain on its governance lane, so the kernel holds
  no policy. A person's own acts (leaving, stepping down, the caretaker's acknowledgement) are never asked.

**Circle state an admin sets rides the same governance lane, as carried facts rather than decisions:** the rules
document (`rules-update`) and the circle **policy** (`policy-update` — storage posture, pod, features, sharing, the
decision classes above). Each is a signed statement carrying the whole document and a monotonic version; a receiver
applies it only when its author is an admin on its own roster, the highest version wins, and two admins at one
version fold **deny-wins** per axis (sealed over plaintext, off over on; "who decides" strictest-first per act:
a member vote, then the admins together, then any one admin). A joiner and a following device catch it
up exactly as they catch up the roster, and a device keeps the winning statement so it can serve it after the lane's
audit window — so a policy is the same on every member's device, not a per-device setting that only a settings save
ever broadcast.

**A circle's switches bind on every member's device, not only in the sender's app** (2026-11-21). The settings say
which apps, features and acts are on; the sender's gate asks them, and so does every receiving device. Each settings
change names the content lanes' tips as the admin's device held them (`contentUpTo`); a content statement is judged by
the settings after the newest change it is not behind, and one behind every change by the creation settings. Only an
admin's signed line puts a statement "before" a change, so nothing a sender writes can backdate it, and the verdict is
the same on every device in any arrival order (`contentLine.js`). On the items lane the rail judges every statement
before it reaches the store, whatever brought it (the live fan, a catch-up, the re-apply when a store opens):
refused, it stays on the log and is not applied; where its place is unknown and the readings differ, it waits; a later
settings change that refuses one already applied takes it back by rebuilding the row from its statements still
allowed, on the author's device too (`itemsRail.js`, `contentJudge.js`). What a device proved about a statement's
place, which act the statement was when it arrived, and, only where a take-back needs it, the row as it was, it keeps
on its own log as a silent kind (`content-judged`) that no door accepts and nothing carries. A head SERVED at catch-up
(a row whose statements aged out) is not an act: it carries `served` inside its signed body, is taken only in answer to
this device's own ask, is judged only by its app being on, and goes through the store's causal merge. Chat binds by
the circle's conversation kinds, a view filter every reader asks (`showsInConversation`: the thread, the tile's count,
Today's news, the notification rows, the assistant's recent turns): a line of a kind the circle has off is kept on the
log and is not shown, counted or notified on any member's device, the sender's own included; switched back on, it
shows (`chatKindsSwitchThreeDevice.test.js`). What this does not bind is named in
[enforceability.md](conventions/enforceability.md).

**Whose item it is binds on every member's device too** (2026-11-21). Each item type declares who may change and remove
a row (`changedBy` on its schema, `packages/item-types/src/canonical.js`): `author` (the member who added it, and any
admin: a post, a note, an ask, a message) or `circle` (any member: a list and its entries, a task, an appointment); a
type with none counts as `author`, and a test is red for a canonical type without one. The maker of record is `madeBy`:
the verified author of the statement that added the row (the circle-scoped ref the items lane checked), stamped by the
store on a local new row with the lane's own signing ref and set by every receiver from that statement; `createdBy`
stays the writer's own id, for display. On arrival a change must keep the held `madeBy`, and for an `author` type a
change or a removal is taken only from the maker or an admin (`itemsRail.js`, `whoseRefusal`). A served catch-up head
is not an act; a row whose maker is not known here takes any member's change (`docs/conventions/enforceability.md`).

Anything that must be *agreed* is computed identically everywhere (the tally, the caretaker), never decided
locally — the same discipline the hash-chain enforces. Full record: [decisions.md](decisions.md) (2026-07-25).

---

## 5 · The five homes

*The system organised by **place**: Agent · Circle · Pod · Surfaces · Connectivity, plus the shared type
dictionary. Everything above describes mechanisms; this section describes where each mechanism lives and
what its home guarantees. Written chapter by chapter, only as each home's description matches the running
code — a chapter here is a claim about reality, not a plan.*

### The Agent home

*Your agent is the thing that acts as you: it holds your identity, signs what you say, remembers what
other agents did with your things, and can always be rebuilt from one secret you keep.*

**One agent per person per process — apps are not agents.** A running shell (or the box) holds ONE agent that is
the person: it owns the identity above, every store, every skill, and the one gate (`PolicyEngine` over one trust
registry, one revocation resolver, one token-issuing key). An app — household, tasks, the circle engine, folio — is
a manifest, its cores and the item types it registers on the per-circle stores, all REGISTERED ON that agent;
an app never gets a key, a vault, a trust registry or a store of its own. Two things in a process are deliberately
not that agent: the **peer façade** that sits on the wire under the chat identity and carries only the allow-listed
skills (a remote caller cannot name a host skill, whatever tier it holds — reach is structural before it is gated),
and, later, a **realm peer** per extension (`extending.md`), which holds its own key and reaches items only
through token-scoped ops.

**Today, and the target** (decided 2026-10-23): the target is TWO agents in the bundle — the peer façade and the
host — with one gate truth between them (one trust registry, one revocation resolver) and the host's key as the one
issuer of every capability token. Household, tasks and folio were separate apps with their own agents and are folded
onto the host. One is left: the circle engine's agent (pinboard), which still has its own key until it folds. The
in-process agents adopted today are <!-- lint-agent-count: in-process = hostAgent, pinboardAgent.bundle.agent -->
`hostAgent` and `pinboardAgent.bundle.agent`, beside the peer façade. `scripts/lint-agent-count.mjs` holds that list:
it is red when an agent appears that the list does not name, the list only shrinks, and it checks that the marked
sentence here names the same agents, so this paragraph cannot go stale when one folds.

**Where the security boundary is — and where it is not.** The split between the peer façade and the host is not a
wall: both run in one process, share its memory, and code in the signed bundle is trusted as a whole (decided
2026-09-10), so anything in the bundle could call the host directly. The boundaries that hold are these: **the edge**
— everything from outside (another person, a relay, a bot) enters only through the peer façade's gate, in a fixed
refusal order (*Can this op happen here?*, Part 3), and the façade carries only allow-listed skills; **the keys** —
what is not signed by a key the roster or the device set proves is not admitted, whatever path it took; **every op
declares its visibility** (`manifestConformance` fails an op that does not), so the surface a remote caller can reach
is complete by construction; and **asking first** — a question about an offering runs nothing: it is a sealed private
turn that waits for the owner's own answer (§ Offerings). "May someone else make my agent do this?" is
decided per op at the edge, not by which agent receives the call. A real wall belongs where untrusted CODE would run:
a third-party extension runs as its own realm peer, with its own key, reaching items only through token-scoped ops
over the in-process transport and the same gate.

**One secret, everything derived.** An account has exactly one root secret, shown once to its owner as a
24-word recovery phrase (the *herstelzin*). Every key the agent uses derives from it deterministically:
the default profile's chat identity, a **distinct signing key per circle** (so two circles cannot
correlate you by pubkey — see the Connectivity notes on the limits of this today), and the key that
encrypts the agent's stored secrets at rest. Owning the phrase *is* owning the account, and the phrase
alone rebuilds every one of those keys on any device.

**One address per persona per circle — co-members see one member, not your devices** (decided 2026-10-31, the
running code since). The per-circle keys (address, signing identity, sealing pair) derive from the
persona's **circle root** — root → persona → circle root at an epoch → circle — not from a device seed
(`personaRuntime.js`). Every FULL device of the persona (a phone, the box) holds that root, so all of them present the
SAME address in a circle; a co-member cannot tell how many devices you run. What still differs per device is the
**device address and delegation**: each device has its own, used only between your own devices (the device map,
below) and revocable on its own.

- **The point.** Because several devices now speak as one member, one device per persona signs that member's SPINE
  statements in a circle (membership, role, key, governance): the box if there is one, else the device chosen as main.
  The other devices hand the act to the point over the own-devices lane and the point signs it, so two devices never
  fork the member's chain. Chat and items stay any-device (they are not chained). This is a convention, not an
  enforcement: a stolen full device that ignores it can fork, and the fork rule then costs the person standing from
  that depth until a re-key and an admin's re-admit.
- **Revoke.** A LIGHT device (one without the circle root: a web login, a borrowed laptop) is revoked by dropping its
  delegation and its fan; nothing re-keys. A FULL device takes the ceremony: the persona moves to the next epoch of
  its circle root, the new address is introduced in every circle, and the new root is handed only to the remaining
  full devices. The ceremony is authorised by the owner root itself — a member's roster row carries a per-circle
  *commitment* to the root (from what the member signed when they joined, and from nothing later), and a revocation carries the root's public key and its signature over exactly that
  circle, subject and member. The root exists only inside a ceremony, reconstructed from the phrase, so no device —
  stolen or not — holds anything that can revoke a sibling. The one exception: the device where the account was
  created keeps the root until the person types every word of the phrase back (household `confirmOwnerPhrase`, the
  same cutover a ceremony makes); until then it can show the words, behind its own lock where one is set. A persona's runtime computes its commitment once per
  circle and keeps it in memory (bounded, never written down), and the membership lane asks for it only when a stored
  address-revoke statement names the author it is checking; those statements come from an index rebuilt per log
  version.
- **Older devices.** A delegated device from before the circle root keeps its own device-derived circle addresses
  until a phrase ceremony hands it the root. No such devices are in use; the fallback is due to be removed.

Unlinkability is therefore **between circles AND, by address and key, between your own devices within one circle**.
Two things are not covered by that sentence: the relay you use sees each of your devices register the address from
its own connection (it hands no client a list of who is connected — peer discovery is off by default); and whether
anything a device sends on its own — a delivery receipt from each device a message lands on, for instance — lets a
co-member count your devices is being checked, not yet established.

**One person, one name — many devices.** The **chat identity is derived from the profile on every device**, and
so is the circle root, so both are the same on all of them. That is what makes every other device operation
possible: a second device — or a replacement one — presents the member's existing address in every circle and is
*the same member*, rather than arriving as a stranger who must be admitted again.
Someone who wants to be two people is two profiles with two identities, deliberately (a profile presented to others is what the UI calls a **persona**; see the glossary); a person does not
get to look like several by owning several devices, and the app will not manufacture that appearance.

**One person, many personas — a persona is a profile with its own key.** The registry holds one or more
**profiles** per person; the default profile is the one every device starts as. Keys derive
`root → profile → per-circle address` (decisions 2026-07-14), so two profiles are **two people on the wire**:
different chat identities, different per-circle addresses, nothing a co-member can join up — unlinkable by
default, linkable only by the person's choice. "Persona" is the user-facing word for a profile you present.
**The persona is the unit of linkability** (decided 2026-11-14): within one persona, its circles are recognisably the
same persona to someone in two of them (the roster lists the persona's key in each), and a circle's proof that an
address is a member's names that member (`circleLink.js`: circle, address, member; the verifier takes the member from
the row, so a copied proof verifies for no one else). One address belongs to one member in a circle.
**Every persona runs as its own person on the wire.** The agent starts a runtime (`personaRuntime.js`) for every
persona the registry holds: under root custody each derives from the resident root; a delegated device runs only
the personas a ceremony handed it. Each has its own chat identity, person key, device delegation and per-circle
addresses; a circle recorded under a persona takes its keys from that persona, and the persona's person address is
registered only on that persona's own relay sockets (a socket holding two selves' addresses would link them at the
relay). Those sockets are reopened at every connect, not only by the join: each running persona dials every relay point
of the circles it holds, and a circle that maps to a persona after the connect dials at once, so a restart does not
leave a persona's circles silent. A persona also issues its grants as itself (2026-10-31): each held self keeps its own grant set on its own
lane, a capability token is signed by the self that grants it, and an act that issues names its self — the screen
asks, the single self is preselected, and with several selves and none named the act is refused, never defaulted to
the general persona, because a grant issued by the default would let its holder link the persona to it. Four properties
follow from the design, and all four are in the code:

- **Own or inherit.** A profile is an open property graph; every property is `own` or `inherit` from the
  default profile (`profileProperties.resolveProperty`). A persona overrides its label, its key and its
  disclosure and inherits the rest — settings, relay, storage — so making one is cheap and nothing migrates.
- **A circle is joined AS one profile.** The join records the persona (`joinGroupState.setPersona`; `null`
  is the protective default, "join minimally") and releases what that persona discloses there; the
  circle's address for you derives from that profile's seed, and the roster
  row's `said` group — handle, displayName, the face — is that profile's name *in that
  circle*, carried by `member-props` on the membership lane. There is no global handle, on purpose, and within a
  circle two PEOPLE may share a name (2026-11-09: uniqueness stays on the key, and the members list tells two equal
  names apart); a BOT's name stays its own, because a bot is addressed by its name in chat — the fold refuses a
  statement that would give a bot and anyone else one name, case-blind (`rosterFold.js`). (The picker's logic is shared; painting it is on the persona brief.)
- **Disclosure is a setting on the profile, per context.** What a circle sees of your background
  (`personaProperties`, the reveal ladder) is the profile's disclosure policy for that context, pushed from
  Mij; the name-class fields are not part of it. Mij paints the persona: its card, its contexts, its releases.
- **Devices carry profiles, not the other way round.** Every device of the person derives every profile's
  identity, so a persona is the same on all your devices; a device is never a persona (see the paragraph
  above). Infrastructure attaches to a profile-in-the-registry, never to a loaded instance.

**A contact knows one of you — the persona it is filed under** (2026-10-12; a lens over one identity from
2026-09-24 until then). Every contact row records its persona (`contactPersona.js`), and that persona is WHO the
contact talks to: turns are authored by and sent as it, carry its own card, are sealed from its person key, and the
pair circle is the persona's with them (`pairCircleIdFor(persona.webid, them)`, founded AS it). Nothing of the default
rides along. The add sheet chooses the persona and the disclosure level, with the default prefilled; the thread header
changes it afterwards — which gives the contact a NEW contact on their side, while what they knew of the old one stays.
The contact book is still one list with a persona column. The honest sentence is "this contact knows a different you".

**Out of sight is a mark that follows the person, never a statement to anyone else.** Hiding a contact is a
mark on the book row, carried between the person's own devices newest-wins; their next message brings them
back, marked. Deleting a contact is that hide plus leaving the pair circle, so its route and keys stop; the
thread stays; a return re-forms the pair circle, and any admin of it may re-admit. Putting a circle away is a
`sight` facet on the circle's registry record, carried inside the circle-follow entry, so a restored device puts
the same circles away; the kring opt-out is the device's own value of the same fact. None of these reach a
circle's lanes.

**Adding, replacing and revoking a device — one family of operations.** They share a shape: the recovery
phrase is the authority, it is typed on the device that is *gaining* it, and it never travels.

- **Add a device.** The phrase is entered on the new device, which mints its own delegation (its device address)
  and derives the persona's circle root, so it presents the member's EXISTING address in every circle. It then needs
  what the phrase cannot give it: *which circles you are in*, and the circle root's current epoch. An existing device
  supplies that as an **enrollment offer** — a QR carrying a relay hint and, per circle, the id, the handle you use
  there, and one existing device's address to catch up from; the personas and each persona's epoch ride sealed to the
  phrase. The offer names facts every member of those circles already holds, and holding it grants nothing, because
  enrolling still takes the phrase. The new device joins the device map, catches up, and both devices work.
- **Revoke a device.** Run on a device you still hold, with the phrase as the second proof. It tombstones the
  device's delegation, so it leaves the device map and no own-device lane serves it. A light device is done then. A
  full device held the circle root, so the persona moves to the next epoch (see *One address per persona per circle*
  above): the new address is introduced in every circle while the old one still speaks, the new root goes only to the
  remaining full devices, and sealed circles rotate their key to them. The revocation binds only by the root's reveal
  against the row's commitment, so a stolen device can neither revoke you nor counter-revoke — it holds no root.
  **What a revoked device can still do, stated plainly:** it holds the profile's chat key, which is one per person and
  no ceremony retires; on a relay it can register the profile address again and take the person's direct messages
  until a live device registers it back, and nothing it says reaches the person's devices — but what a person sends
  to that address in the meantime lands on it. A compromised box is stopped, not only revoked; a stolen phone's
  window closes only with a new phrase. The relay's registration knows nothing of revocation.
- **Replace a device.** Restoring onto a new phone is the *add* case, and then one ceremony on it, with the phrase,
  retires every other device the registry lists — the registry that came back from the pod or the recovery file.
  Before retiring, the ceremony unwraps the circle keys those devices could open with keys the phrase derives and
  keeps them locally, so sealed history opens on the replacement with nobody else online; where this device is an
  admin it rotates the circle key to the survivors first. Two devices never share a DEVICE key, so any one of them
  can be retired on its own; the circle root they do share is what the epoch moves.

**What a phrase alone cannot bring back.** It rebuilds every key, and therefore every identity — but not
the *list* of circles those keys belong to. That list lives in the owner's registry, so a person whose only
device is gone and who kept no copy of it comes back as provably themselves with nothing to re-open. The
honest paths out are a registry that survives the device (mirrored to the owner's pod, sealed to the owner —
see the Pod home), the **recovery file** (the registry sealed to the phrase, exported by the person from My
data), or an offer from another device they still hold; a recovery screen that promises more than that is
promising the wrong thing.

**The recovery file also carries each circle's member list** (2026-09-13). The list of circles alone gave a
restored device a circle (not its name: a circle's name lives in its rules doc, and the registry's membership record
never carried one) and nobody to reach: its own roster is empty because the trail lived on
the lost phone, and before the circle root its per-circle addresses were fresh, so no roster named them either. So the export offers, per circle and on by default, to carry that circle's
roster — the trail rows and the member rows, the same a sibling would serve as a seed — together with
the device's own proven address announcement, minted while it still holds the key. The person chooses
when the artefact is written; the file is sealed to the phrase. The import lands the rows through the
seed's own ingest and the announcement through the announce's own receive door (proof re-verified),
then runs the add-a-device consume: announce the fresh address to every member, pull every lane from
them. The snapshot is as old as the file; what happened since folds on top as signed statements as
soon as one member is online. No new trust admission anywhere.

**A device added with a persona rejoins that persona's circles, as it** (2026-10-15). The add-a-device offer is
public, so it lists only the default's circles in the clear; the person's personas — each with its circles — ride
sealed to the phrase and padded, so the offer does not say whether there are personas or how many. On the new
device the phrase opens them at the ceremony; the picked personas' circles go into that device's own stashed
offer, each tagged with its persona, and the boot's consume binds each circle to its persona before it records,
announces or asks for anything. The roster seed between siblings runs per circle self: a persona's circle is asked
of, verified against and answered by that persona's devices only, with that persona's device key and record. A
persona the device was handed writes its own registry entry at boot, so its circles reopen from it.

**The phrase is never stored.** What a device persists is the 32-byte root **seed**, kept behind the
strongest door the platform offers: the OS keystore on mobile (Android Keystore / iOS Keychain,
device-only — never a cloud keychain backup, because the phrase re-derives it anywhere and a synced copy
would be one more place the secret lives); on the web, the seed sits in IndexedDB only encrypted under a
**non-extractable** WebCrypto key. Stated honestly: its bytes cannot be read by script, but the browser
writes it into the profile on disk and any code on the origin can use it, so without a lock a copied
profile opens the seed. **The browser lock** (optional, the person's choice): the person's code or
passphrase wraps the door's key (one slot, Argon2id), so the door has four states, `empty` · `open` (no
lock) · `locked` · `unlocked`. A locked door holds no usable key and answers `KeyLocked`, never "no
identity". The web shell asks the door before it builds the agent: on `locked` it paints the lock screen
and nothing starts until the secret opens it, and the same open door is handed to the agent. The phone
and the box have no lock (their doors answer `unlocked`). On hosts with no key door at all (a headless Node agent), the
gain is containment — the recovery artifact the product promises "exists only in your hands" is off the
disk — not hardware secrecy. An install that predates this custody model has its stored phrase adopted
into the door on first boot, read-back-verified before the cleartext is deleted: a keystore that loses
the write keeps the phrase rather than losing the only copy of an identity.

**Everything else the agent stores is sealed.** Vaults holding key material or capability tokens — chat
seed, host identities, per-app identities, token registry — read and write encrypted under a key derived
from the root each boot (never persisted). The seal is bound to the root's fingerprint: restoring a
*different* phrase is an identity switch, and those vaults start clean rather than carrying the previous
person's seeds, tokens, or mute lists — entries sealed to the old root are undecryptable to the new one
by construction. Trust levels are sealed too: they are metadata about people. A trust vault that does
not read stops the boot, since without it the host has no gate.

**What a shell keeps on the device is sealed with the device's content key** (decided 2026-11-19: everything, unless
it must be read before a key exists). The agent mints that key at boot and publishes it to the shell
(`src/v2/localStoreSeal.js`, `setShellContentSeal`); a reader that may run earlier, such as a screen's first frame,
reads again when it arrives (`onShellContentSeal`). A store wraps its backend once (`sealedLocalBackend`, over
`sealedPersist` in `@onderling/local-store`). It seals only the rows that changed since the last save, so a save of an
unchanged store writes nothing; a row it cannot open (sealed under another key) is kept and written back byte for
byte, never handed on as content, until the caller writes that key itself. A small key-value store goes through
`sealedKeyValue` (values sealed, keys legible, a write before the key refused rather than stored in the clear) or,
for one JSON value per key, `sealedJsonIo`, which also answers a read before the key as "nothing kept" without
overwriting anything and reseals an old plain value at its first read. A value nothing reads in a start would stay
plain, so a strict store can name the keys it owns (`resealAtStart`): once the content key is there they are listed and
read once, which reseals a plain one and writes nothing for a sealed one (the policy heads, on web, phone and box, and
the availability do; the other strict stores are a follow-up). The seal is bound to its key and to the device's
history: the storage key is sealed inside every value, so a value copied under another key does not open there; and a
content key minted from now on is stored with a form mark (`kv1:`), on which device a plain or unbound value was
planted and is refused ("not readable", kept). A bare key is an older one, whose plain and unbound values are the
upgrade's, read once and rewritten sealed and bound (`localStoreSeal.js`, `openStoredValue` for a tool that reads raw
storage). The sealed ROW stores (a circle's item store, the search index, the device-log snapshot) bind the same way:
the store's name and the row's id are sealed inside each row (`SealingBackend.js`). A store of a person's content uses the strict
mode: a read before the key, or of a value that will not open with this key, answers "not readable yet" and writes
nothing over it; where an empty answer would be read as "nothing there" (the page book, a contact's name, the
person's availability, the pins, the contact seen-marks) the read waits for the key instead.

Sealed this way, on every shell that keeps them: the page blocks cache (appointment titles, task texts, the last chat
line), the person's own model setting with its API key, the policy head, the pending recipe and rules, member
overrides, availability, shared-with-me, the page book and its versions, contact names, the shared disclosure memo,
which ops the person used, the offering draft, the agent request queue, the ask-match skips, the peer graph, the circle
and contact seen-marks, the pins, the circle policy, recipe and rules, the fallback offer, and on the phone the
calendar id map and the connection points; the box seals its key-value files. What stays readable, and why: what is
read before a key exists (on the web the connection points and the chosen relay, both read at module load; on the
phone the chosen relay and the extension mappings, which the boot loads before the agent publishes the key; the web's
mappings are sealed), the enrol offer (stashed under the throwaway self's key and read after the enrol, across the key
change; its personas and devices parts are sealed by the phrase), what a paired screen keeps in its own browser (its
grant, and the screen client's storage), because a screen holds no content key, and device flags, settings and view
state that are not a person's content (the theme, the language, the last tab, first-run flags, delivery-receipt
preferences, the Nearby switches). The ruling sits on each row of the storage register (`src/v2/storageRegister.js`,
its `seal`): `'sealed'`, or a reason under `not content:`, `not sealable:` (a key itself, or read before one exists),
`unwritten:` or `debt: L<n>`. `lint-storage-register` holds it: a raw `.setItem(` in the shells and the shared code must
name a register row that is not `'sealed'`, and a helper that writes under a key its caller hands it is listed with who
seals. No row is debt today. The two trust-level vaults were until 2026-11-25: a ceremony reseals every sealed backing
under a new key, and a vault opened at boot kept the old one; now every sealed vault reads the key from one key holder
(`createKeyHolder`, `@onderling/vault`) that the ceremony switches inside one window, so they are sealed too.

**Seen-marks are "not known" until they are loaded** (`src/v2/circleSeenMarks.js`, one holder for both shells). The
circle marks are sealed, so a shell loads them once the content key exists. Until then `current()` is `null`, and the
unread projections (the tiles, Today's circles-with-news block, the contact badge) count nothing and say no "nothing
new" line: `null` is "not known", `{}` is known and empty. An open before the load is remembered and applied to the
loaded map, so no write ever starts from an empty map over the stored marks; the load writes only when an open was
pending. A read that failed (the storage threw, or no key yet) is not "nothing stored": the marks stay `null`, the
early opens are kept, nothing is written, and the load can run again. The contact marks and the pins follow the same
rule.

**Two records of what happened, one retention vocabulary.** The agent keeps two append-only records with
different readers: the **security audit** (a signed hash chain of key ceremonies and crypto events — its
`verify()` walks every signature and link) and the **agent trail** (the record that an agent *acted*:
which op, on what pointer, under which authority, with what outcome — never arguments or content,
because a trail that carries content becomes a second copy of the data under different access rules).
The trail is fed at the one dispatch membrane every skill exercise crosses, in-process and remote alike;
the owner's own surfaces are filtered out — a bot-audit surface must not become self-surveillance — and
the per-agent activity card opens one deliberately chosen actor's trail, never a firehose. Both records
derive their retention window from the **same** shared class table, and audit-class entries never
silently drop: past the detail window they **compact** into a summary that says how many entries it
folded and of what, because a trail that forgets silently looks complete, which is worse than honestly
short. Compacting the signed chain re-chains it so verification still passes end to end.

**Profiles and delegation.** The registry (the single write-truth for a user's agents, with a derived
A2A card per agent) records which profiles exist; a full-trust device loads the root and can run any of
them, while a low-trust device receives a revocable delegation of one profile — never the root, so it
cannot derive or reach the others. Restore is two writes in a fixed order: the root seed into the key
door first (a failed second step still leaves the next boot able to recover everything from the door),
then the default profile's identity re-derived from it — never from the phrase's raw entropy, which
would mint a different key than the roster knows.

### The Circle home

*A circle is a group that shares one store and agrees on what happened in it — without any member's
device being the boss.*

**One circle, one store, one log.** A circle owns exactly one item store; whatever that store holds is
what syncs to the members. Underneath, the source of truth is each device's append-only event log: circle
statements are **signed and chained** (each carries its author's per-circle signature, a parent link, and
causal dependencies), and ingest verifies before anything lands — the signature itself, that the signed
kind matches the declared kind, and that the signing key belongs to the roster member it claims to be.
Nothing a peer sends is trusted for *being sent*; it is trusted for *verifying*.
Verify-on-read verifies each distinct signed statement once per process; what binds is re-decided every read. Only the
pure signature check is remembered (`createSignatureMemo`, keyed by the exact signed bytes, so a statement changed after
it was checked is checked again); whose key it is, whether it is still bound, retired or revoked, is decided afresh.
A statement that PASSED, asked exactly the same again, is also answered from a verdict memo without its canonical form
and hashes (`createVerdictMemo`: a spine statement, a circle-link proof; keyed by the exact inputs, a refusal never
remembered). **One signature check, one rule.** Every Ed25519 check passes one strict byte rule first
(`packages/core/src/crypto/ed25519Strict.js`); behind it sits ONE equation per process: tweetnacl unless a shell hands
a faster one, which the kernel takes only if it gives the reference answer on twelve edge-case vectors and accepts an
honest signature and refuses it tampered. The box hands `node:crypto`, the web WebCrypto (as a batch, after its own
self-test; without Ed25519 in the browser tweetnacl stays), the phone libsodium's C over JSI
(`react-native-libsodium`, pinned). On the phone that took one check from about 60 ms to about 0.1 ms; a
`lint-one-signature-check` guard keeps any other check from appearing.

**Signing, key derivation and secretbox stand behind ports of the same shape** (`crypto/ed25519Sign.js`,
`crypto/secretbox.js`). tweetnacl answers until a shell installs a faster implementation, and the kernel takes it
only if it gives exactly the expected bytes on fixed vectors (decided 2026-11-19). For secretbox that is one key and
nonce over messages of 0, 29 and 300 bytes and one of 768 KiB built from a byte formula, because a native bridge
that is right for small inputs and wrong for a device-log segment would otherwise pass; it must also refuse a
flipped ciphertext byte, a flipped authenticator and a wrong key. The signature check's honest and tampered cases
are fixed bytes in the source (`SIGNATURE_VECTORS`), and so are signing's: three seeds by three messages (empty,
short, 1 KB), each with its public key and signatures written down (`SIGNING_VECTORS`), which a candidate must give
byte for byte for the key pair and every signature. Installing any of the three runs no tweetnacl; a test pins that
tweetnacl still gives exactly the written bytes. An installed implementation that
throws after its vetting answers that call by tweetnacl, said once in the log; a secretbox open it refuses is asked
of tweetnacl again, so a box that does not open is `null` to every caller whichever ran. The port never chooses a
nonce: the caller does, as before. Which shell installs what: the phone libsodium over JSI for all three; the box
`node:crypto` for the check and for signing, and tweetnacl for secretbox (`node:crypto` has no XSalsa20-Poly1305);
the web WebCrypto for the check only, because its Ed25519 is asynchronous while every signing path is synchronous,
and it has no XSalsa20-Poly1305. `lint-one-signing` and `lint-one-secretbox` keep other call sites from appearing;
the vault's two secretbox calls are that guard's baseline, since `@onderling/vault` cannot import the kernel
without a cycle. Per peer, the Curve25519 image of its key and the shared box key are remembered for the session
(`AgentIdentity`), in memory only and bounded, the shared key per identity and keyed by the peer's full key; neither
is written down.

**The lanes.** Four kinds of circle state ride the same rail with per-lane semantics: **membership**
(catch-up is pull-everything, because completeness is the point of a roster), **governance** (proposals
and votes as typed events; a changed vote supersedes along its author's own chain), **chat** (one entry
per message *is* the conversation's record — see retention below), and **tasks** (full-item snapshots,
so a late joiner needs no verb replay). Conflicts resolve **identically on every device**: ordering
rides one logical clock rather than wall clocks, same-author revisions resolve by chain ancestry, and
genuinely concurrent writes settle by deterministic tiebreaks — never "whoever heard it first wins."

**Membership is proof, not an admin table.** Joining is a redemption against a signed invite; an invite
admits at most its own cap, within the circle's ceiling, within a system-wide cap — three levels, each
only stricter than the one above. Eviction is a **signed, replayable statement** that rotates the
circle's group key (what's shared after the eviction is unreadable to the evicted). Membership
transitions are signed with a **circle-scoped identity carrying the member's verified ref**, and the
roster is the **authoritative causal fold** over those statements: ordered by causal depth over the
statement graph, authority checked at the fold point, deny-wins applied only to genuinely concurrent
acts — so a causally later re-join re-admits, a concurrent evict-vs-rejoin resolves to the eviction,
and every device computes the same roster. An equivocating author (two statements off one parent) loses
standing FROM THE FORK: removed at the fork's causal depth, with nothing they sign from there counted — while
what they signed before it stands, so the members an admin admitted earlier are not taken down with a key
that was stolen later (decided 2026-09-25). Compositions without the log rail keep a strengthen-only fallback (drop or
demote, never admit) — safe, and honestly weaker. A founder is never evictable. A join signed by someone other than its subject — an admin confirming a remote joiner — stands
on that author's authority at its causal depth: an admin before the depth, a member before it, and not demoted
in it, the same test an evict answers to; a self-signed join stands on its redemption row. A fork is counted per
SIGNING KEY, never per person: a member's devices each sign with their own key and are separate chains, so two
devices writing at once is not equivocation (2026-09-25).

**When a device's address changes.** A member has one address per persona per circle, derived from the persona's
circle root at an epoch (decided 2026-10-31). Three acts move it: a **re-key** (a device of the person is revoked, or
the person retires their other devices), a **restore** from the recovery phrase, and a restore followed by a retire.
One rule holds for all three: *a member who was away ends with the person's live address, and a device that was cut
off ends with no address it can speak from.* The door stays as strict as it is throughout: an envelope to a circle
address is admitted only from a key on that circle's roster (`circleSenderAuthorization.js`), whatever it carries.
Everything below exists to keep that rule true around a strict door, with no server to ask.

**Who a catch-up is served to** (decided 2026-12-15): at the person's and the device's own address that check asks no
roster, so every circle lane asks before it answers: an address the same record lists now, or another device of this
person (`serveMembersOnly`, `circleLanes.js`). Nobody else gets an answer, not even an empty one, and a roster not read
yet serves nobody.

*The re-key, in order* (`personaRekey.js`; it needs the phrase, so it runs inside a ceremony). The members learn both facts,
the next address and that the old one is retired, before this device moves (decided 2026-12-24):
1. **Above every epoch ever used.** The next epoch is one higher than any the person's rows show, live or retired, so a
   lost device never already holds the root the person moves to.
2. **Keep first what a later start needs.** Before anybody hears of the next address: the next root, as `next` in the sealed
   slot that holds the present one, and what only the phrase can sign (the retirements, the hand-over's proofs).
3. **Introduce the next address while the old one still binds**, in every circle, twice: live, as a self-verifying address
   announcement (the address's key signs the link to the member, the member's current person key vouches for it at its
   version, decided 2026-12-04 and 2026-12-14; a carrier is never what is trusted), and on the membership lane as the member's own `membership.address`
   statement with that word (decided 2026-12-07), so a catch-up brings the successor together with the retirement, and an
   admin's device may grant the next address the circle key.
4. **Hand the next root to the person's surviving devices**, with a proof for every circle: they stand at the old address too.
5. **Retire the old address in every circle where the introduction is on the lane**, said by the old address itself, by a
   statement the root reveals (the reveal is the authority, whichever key signs). It stops at its introduction. Deny-wins: a
   retired address never comes back through a statement.
6. **Move the root**, for every circle of the persona at once, under the **seal hold** (`sealHold.js`): from the move on
   the device seals nothing in those circles until a key version newer than the one the old address held is in its
   key store. No time-out and no way back to the old key; a write in the hold is answered as a write with no key yet.
7. **An introduction that failed is tried once more**, from the address just left.
8. **Rotate the circle key past the old address**, signed by the new one, where the introduction worked. A circle
   where it did not stays held; the rotation is tried again when a seal is refused by the hold and at the next start,
   and that try introduces the address again first.
9. **Say the retirement by the new address**, with the ban of the old key: the same reveal again where it went out in step 5,
   for the first time elsewhere. With it go the other addresses of the phrase still live on the own row, so also one that an
   earlier re-key introduced and never moved to. A device of the person with no circle root keeps its own address.

*Closed before the end* (`unfinishedMove.js`, `owedRetirements.js`): a start that finds a `next` root whose address stands on
the own row makes the move before the device signs anything, and then does what is left of steps 4 to 9. From step 5 until
the move, whoever opens that slot is the person in every circle, and a device that cannot read it needs the phrase again.

*What a row keeps after a revoke.* A revoke rotates the person key, and a row shows only the addresses the member's
CURRENT person key vouched for (decided 2026-12-14): each address keeps the member's words for it, written only by the
device's own receive door after it checked them, and once the fold knows the member's person key an address with words
stays only when one of them is at the current version and verifies. So an address a lost device gave the person while
it was still enrolled leaves every row when the revoke is folded. The rotation statement itself carries the word for
the address the person answers on, so a member who folds the new version holds the word in the same fold. An address
that came by a path that carries no word (the founder's in the creation statement, the admin's on a join reply, the
owner's own in a recovery file) is judged by that path. Two limits stand: a device restored from the phrase vouches
for nothing new until its retire, and a box that keeps its owner root derives every later version itself.

*A member who missed it* reaches the person by one of three paths. From the lane: the successor is a statement, so
any member's catch-up carries it. From the address the member still knows: the device goes on listening at the one
address it moved off and speaks to that member from it, introducing the current address again, until the member
writes to the current one (`speakAsHeard.js`); one previous root is kept sealed beside the current one so this
survives a restart (decided 2026-12-07). And after a refusal: a device that refused an unknown key remembers only that
the circle refused something, and pulls the circle's lanes once when its roster next gains a key
(`catchUpAfterRefusal.js`); it keeps no refused envelopes. An address its member retired is not waited for, since the
roster never gains it back: the door refuses it plainly (only an address that member's own row held counts), and that
refusal pulls the lanes by itself from that member's live addresses, at most once per window per circle; the window
grows while such pulls bring nothing. So a member that folded the retirement before what the old address still
carried (the rotation) ends where one that took them in the order sent does, after that one pull. Around a retirement
the device also says its present address once more, before it as the address each member still admits and after it
as itself, and it answers an ask-back as the address that was asked (decided 2027-01-01).

*A restored device* derives the person's address keys again and would fork its own chain if it signed before its
history arrived. So it starts under the **restore hold** (`restoreHold.js`, decided 2026-12-03): nothing is signed as
an address the registry lists in a circle until the pod's history read or a member's catch-up answered that lane in
full. A circle it founds while held is not held; a circle the recovery file lists with only this person is released
by the person (they confirm nobody else was in these). The recovery file names no epoch and
carries no root (a removed device keeps the recovery seal and could open a newer file). When the person gives the file
in the phrase step, the restore finds the epoch while the phrase is in hand: per self, the highest epoch whose root
derives one of the file's own addresses, within the bound the seek below uses (`restoreEpochFromFile.js`, decided
2026-12-14); a file whose own addresses prove nothing under this phrase is refused in words, never read as the first
epoch. Without the file the device comes back at its persona's first epoch. A persona received later comes back at the epoch
its own rows prove by the same rule; with none proven, at its first. Any of these may be one the members have retired. So before the retire
ceremony re-keys, it asks every circle that has another member, held or not, from the epoch it stands at and from the
other epochs' addresses side by side (`restoreEpochSeek.js`). Only another member's answer counts: the person's own other devices answer from any epoch,
whatever the members' doors say. The other epochs are the highest its own rows show live, the ones above every epoch those rows prove, then the rows' other live ones
(`otherEpochs.js`). The likeliest of them are asked from first, the rest only when nobody answered: a member's phone has to work
through every question, also the ones it refuses. A member who greeted an address asked from is waited for longer. It stays where it is meanwhile and listens at those addresses too, as many in one answer window as a
relay lets one connection hold. They are closed again whatever comes of it, and the connection is renewed, because a
relay keeps an address's place until the connection ends. It moves once, to the HIGHEST epoch a
member's answer arrived at, writes that down, and the ceremony then re-keys above it. Not to the first: a member who
missed the last re-key still admits the epoch before it, and a re-key from there goes to the epoch the lost phone holds.
So a search goes on until every member answered or its window ends; one press searches once, in every circle. Only an
answer to this phone's own question counts, for the search and for lifting the hold: each question carries an id and
the answer repeats it (`ownAsk.js`), because a member keeps what it could not deliver to the former phone. A member who answered
at a lower epoch is told the next address from there, as the address they admit, and that address is retired too
(`addressIntroductions.js`). Who answered nowhere is named when the retire is done, and Today's card comes back when a later
history shows that the address the retire went to was the lost phone's. A hold that was answered earlier
does not count for this: the answer must be a fresh one, and say at which address it arrived. When none answers (the
members are all away), the device has not moved. The next press seeks again, however soon. A hold the pod
lifted meanwhile lets the ceremony go on without a member's answer: it then speaks from the highest epoch the person's
own rows prove, live or retired (`standWhereRowsProve`, `membersEpoch.js`). Where that address is retired too, in a circle
with another member, the retire signs nothing and names the circle.

*What the person writes meanwhile* is kept, unsigned, says what it waits for, and goes by itself (`signHeld` in
`chatRail.js`). It waits while the chat or the member list of the circle has not answered, and while the address this
device stands at is retired there on its own membership lane, or while a search runs that may move it (`addressStanding.js`, decided
2026-12-15). No member answers a retired address, and none says why, so a restored device whose retire is still due names
both waits on the line: a member's answer, or retiring the other devices. The second question is asked where the line is signed and never by a ceremony: the retire is what moves the
address. The person's other device is in the same place between a re-key elsewhere and its own new root. An item needs no
such check: it is served from the new address afterwards.

*Where the runtime does not match this yet:* a re-key run on a device that does not sign for the circle at that
moment says the next address by announcement only, and retires the old one there only after its own move; a restored device keeps no previous root, so in a circle of two
nobody else can carry its new address to a member who missed the announcement, and that member's door refuses the
announcement itself when it comes from the new address. The cases (which act, whether the member was away, a circle of
two or three) are one table of tests, `addressChangeTable.relay.test.js`. The capability page has each mechanism's files and proofs:
[`catalogue/keys-devices-and-recovery.md`](catalogue/keys-devices-and-recovery.md).

**Mute hides, eviction refuses.** Muting a person is a view-time filter at the one projection every chat
surface reads: their messages still land on the log (an append-only record never silently discards), and
unmuting restores the history intact. Eviction and blocking, by contrast, refuse at the door. Chat
entries are record-class — nothing auto-deletes; the only way messages leave a device is the owner's
explicit delete-older-than action.

### The Pod home

*The pod is where your data can live so it survives your devices — storage and transport, never
authority.*

**Authority stays on the device log; the pod carries and keeps.** A sealed pod row transports the
*signed statement itself*, so whatever comes back from a pod re-enters through the same verification
gate as a peer message — a pod (or whoever operates one) cannot originate circle truth. Pod-only
circles never fan peer-to-peer at all: members read the statement rows back with a watermark and verify
each on ingest.

**A pod is optional, and the store beneath it is the same either way.** Every device carries a local
Solid-shaped store — the *pseudo-pod* — addressed as `pseudo-pod://<device>/…`, and it runs in one of
three modes per resource: **standalone** (device-local and canonical), **replication-ring** (every write
fanned to peers), or **cache** (written locally at once, queued for write-through to a real pod, read
falling through to the pod on a local miss, the queue draining when the pod is reachable again). Because
the mode is per URI, one device can keep circle items on one mode while a single resource rides the pod.
That is the whole of "with a pod" versus "without": not two code paths, one carrier setting. Resources
are addressed through `pod-routing` where the app has adopted it; a few producers still build their
`pseudo-pod://` root by hand, and the settings mirror does branch on being signed in.

**What actually rides the pod today, and what does not.** The parameter register and the personal history
mirror are pod-backed when you are signed in, sealed to you, and local-only when you are not. The **owner's
registry** — the single write-truth for your profiles, your enrolled devices' delegation records, and, per
circle, the handle and address you use there plus a reference to your wrapped circle key — rides the same
way (`registryCarrier.js`, composed by the agent on every shell): sealed at rest locally, and when you are
signed in, mirrored to the pod in cache mode, sealed to self with the settings mirror's strategy and stored
under an **opaque name** only a holder of the owner's key can compute, so the host learns that a resource
exists and not what it is. It carries the settings mirror's restore gate too: before the first write-through
it probes the pod copy, and a copy sealed under another key (a fresh install without the phrase) holds rather
than being overwritten by a one-device list. A copy under OUR key that this device has not read yet (a restored or new
device signing in after its first start) is MERGED in, its circles taken in, never written over by a newer local clock;
last-write-wins holds only between copies this device has read (2026-11-28). The mirror attaches when the pod session is
ready, not only at boot: the sign-in op asks for it (`podSessionReady`), so a phone that signs in in place gets its
circles in the same start. The pod copy also carries, per circle, the rows the recovery file carries (one snapshot,
one landing, sealed in the same single body so the host cannot count circles): the circle's rules rows always (its
name, so a circle whose only member is its maker is listed again), and its member list and this device's own
announcement unless the person's `pod.carriesMemberLists` says not (on by default since 2026-12-25), so a restore from the pod reaches the circle's members as one from the file does. Without a pod, the pod-less carrier of the same fact is the
**recovery file** — the registry (and each circle's roster) sealed to the recovery seal, never the root itself, exported and
imported from My data on both shells. A person with neither loses the list, not the identity.

**Sealed to the recovery seal, not to a persona.** The registry's pod mirror (every persona's profile and circles in
one body) and the recovery file are sealed to a key derived from the root under its own label (`recovery-seal`), and
the mirror's opaque pod name derives from it too. A device may hold a chosen set of personas, the default among them or
not, so no persona's key could open them on every device; every phrase ceremony leaves the seal on the device instead
(a device with the root resident derives it). The settings mirror and the history mirror (and its exported archive) use the same seal: one
key for everything the person seals to themselves, so one thing to hand over at a ceremony. A device enrolled before
the seal existed has none until its next phrase ceremony — My data → "Persona's op dit apparaat" with nothing ticked
hands over only the seal; until then its mirrors stay local, and the export and the history status say how to get it.
The person's OWN scope (their device map, their own appointments, the planned book) rides one lane per self the device
holds — each row the lane of the self that wrote it, carried as that self to that self's devices only, sealed to the
recovery seal; the device map's row is on every held self's lane, so a device that shares only one persona with a lost
one can still revoke it under every self (the ceremony reads the lost device's internal id there). The person's own
devices find and reach each other through that device map, never through a circle (2026-10-31): each self's device
address is its delegation key on that device — one per (self, device), registered only on that self's relay sockets
and on no roster — and a device that learns a record hands the map to that self's other devices, so three devices
without a pod still meet. A receiver keeps a record only when that self's authority binds it, and a revocation
travels as the authority's signed statement, which wins over any live record whatever arrives first. What stays per SELF is what the file is REPLAYED into: a circle's own address announcement
names the circle's self, and the restore bootstrap announces a device only in the circles of a self it runs.

**Where a resource lives is resolved, not hard-coded — and that indirection is the hook for hiding
structure.** Apps address a **storage function** ("this circle's items", "my notes"), and a routing layer
resolves it to a URI, consulting a per-pod mapping config where an explicit override wins. Two properties
follow, and they pull in opposite directions on purpose. It means a person (or another app) may lay their
pod out their own way without the apps knowing — the canonical layout is a *default*, not a requirement. And
it means the physical names are ours to choose, which is what any scheme for hiding structure needs: a
logical register that stays stable for interoperability, mapped onto physical names that need not be
readable at all. One caveat: a second, deliberately pure resolver encodes the canonical layout without
consulting the mapping, because an access-control grant's target must be computable synchronously — so a
writer that goes through it reintroduces readable names, and any move to opaque naming has to account for
both paths.

**A sealed index is the answer to what a host can still see, and it is not adopted.** Sealing hides
contents, not shape: a host still sees how many resources a container holds, how they are named, and when
they change. The intended answer is a small queryable index stored as **one sealed blob** — the client
decrypts that, queries it in memory, and fetches only the matching resources, with opaque ids on the host
side and shards so you decrypt only what you need. The index exists and is tested; nothing consumes it,
and adopting it is not a drop-in: it implies opaque resource naming across the storage layout, so it is a
deliberate step rather than a switch. One layout leaks by construction and would have to move with it: a
circle's sealed message rows are keyed `<circleId>/<paddedTs>-<msgId>` so that a lexicographic listing is
also chronological — which hands the host the circle id and the timing of every message in clear, however
well the bodies are sealed. Until this is adopted, "sealed" means contents; **shape is a known leak, and
what would remain even afterwards is the size of each part.**

**Sealed by default, keyed to people.** The sealing envelope encrypts every resource under a fresh
content key, wrapped either to each recipient's public key (the writer needs only public keys; the host
is blind) or to a circle **group key** that is itself distributed by recipient-wrapping — one resource,
O(1) per member, rotation on eviction. Portable crypto, one implementation across Node, browser, and
mobile.

**Access control is ACP, and only ACP (decided 2026-08-27).** A circle grants a member read access by
writing a Solid **Access Control Resource** — `<container>/.acr` — directly, over the owner's
authenticated fetch. Solid's older model, **WAC**, honours a different resource (`<container>/.acl`),
and the two are not interchangeable: on a WAC-served pod the `.acr` write SUCCEEDS, because the server
simply stores it as an ordinary file, and grants nothing. Members are then unable to read the circle
they belong to. It fails closed rather than open, so nothing leaks — but it used to fail silently, and
now refuses out loud when a container advertises a WAC control resource.

**What this obliges, and it is a hosting fact rather than a code one:** a pod hosted for Onderling must
be served with an ACP configuration. Community Solid Server ships WAC in its default configurations and
serves ACP only from `@css:config/file-acp.json`, so this is a choice someone makes at provisioning
time, alongside the TLS relay and the push credential. **There is deliberately no WAC compatibility
path.** Carrying two access models would mean two implementations of every grant, revoke and rotation
for the rest of the system's life, each able to drift from the other — for a case we control. The
cross-pod integration proof (`apps/basis/test/circlePod2Pod.css.test.js`) declares that it needs an ACP
server and fails on a WAC one, which is what keeps this honest rather than aspirational.

**The store rides the pod as a cache feed.** A pod-backed circle's store attaches the pod as a
write-behind medium: local is reality, the pod catches up. It reads no row back from the pod: any member can
write there, so a row enters a member's store only as a signed statement its rail judged. For the owner's own settings
the same idea gets a **restoration gate**: before the attach's bulk flush may touch the pod, a
read-only probe classifies the blob — openable, missing, sealed-under-another-key, or unreachable —
and only the first two attach. A key mismatch (a fresh install without the phrase) *holds*, surfaces a
three-choice dialog (recover with the phrase / this device only / explicit overwrite), and a transport
error is never treated as a mismatch. When both sides hold different values, the pod's copy is captured
*before* the local-wins flush, so a per-setting merge list can still honour "use the pod's value."

### The Surfaces home

*Everything a person (or model) touches compiles to the same `{opId, args}` — the manifest is the
contract, and every surface is a projection of it.*

**The frame.** The tab bar is Vandaag · Kringen · **+** · Contacten · In de buurt, declared in the manifest's `tabs`
with the "+"'s place and buttons in `plus` (`src/v2/plusDial.js`). Top right on every tab sit the **persona button**,
which opens the persona panel over the tab (the declared `meActions` and `meBlocks`, one tab per persona when there
are several; `src/v2/personaPanel.js`), and beside it the **settings button**, which opens the settings home from
anywhere and returns to the tab it came from. What Me said about now moved: "Wacht op jou" is first on Vandaag's top
(`todayBlocks`), titled by the kinds in it now ("Stemmen en uitnodigingen", `awaitingTitle`), hidden when empty; the person's presence is a coloured ring around the persona button (`availabilityRing`: away > quiet > available and
connected > available but not connected, the connection being the relay fact `connectedAtRelay`; existing theme tokens;
the button's label names the state) and one row in the persona panel, the state in words and a tap to change it.

**One declaration, six projections.** An app's manifest declares its operations once; pure projectors
turn that declaration into the chat tool, the slash command, the deterministic gate verbs, the attach
menu, the ops another agent may invoke, and the web/mobile screens. Neither AI nor GUI is privileged —
both are compilers to the waist, and so is a peer. Screens, list→detail drill-downs, and record views
render generically from the declaration; a capability matrix (circle policy × app) decides what shows.
The coverage snapshot records which op has which surface, and its guard fails when it drifts from the
manifests (the guard is in the `npm run guards` aggregate, which CI runs as the first job of the merge gate).

**One origin, Basis only.** A browser separates pages by origin (scheme, host and port), never by path: every
page on an origin shares its storage, and its scripts can use the keys kept there. So the web app's origin runs only
the Basis bundle. A toolbox's page, a plugin's view, any bundle we did not build gets an origin of its own (the realm
is the designed form of this); the page loads no script from another origin, not even a library from a CDN; it
declares a script policy naming only its own scripts; and the main app refuses to run inside another page's frame (a screen address starts there, since Telegram shows
the screen in a frame). Held by
`apps/basis/test/webOwnOrigin.test.js`, `apps/basis/test/web/ownWindow.test.js` and the browser spec
`apps/basis/test-browser/web-own-window.spec.js`. The decision: `docs/decisions.md` 2026-11-18.

**Every op has a default place, by construction.** An op with no bespoke screen is still visible and
reachable: the **advanced surface** (the settings home → Geavanceerd, behind the developer switch, both platforms) lists exactly the
coverage-matrix's complement — a no-argument op runs straight through the waist from there; an
argument-taking op shows its chat form, because the chat route is the argument-taking executor every op
already has. The same surface exposes the parameter register: every user-tunable value, editable
through the one kind-gated `set-param` (which refuses internal params and unknown keys, and routes the
new value to its scope's sync home). A registered param nobody reads fails CI; so does a user-facing
param with no UX home.

**Parity is structural for the MODEL, disciplined for the PAINT** (measured 2026-08-27; this paragraph
previously said "structural, not disciplined" without qualifying which half). Web and mobile share the
model by construction and at scale — ~171 modules under `apps/basis/src/` are imported directly by
`apps/basis-mobile/src/`, plus one locale source (every user-facing string through `t()`, Dutch and
English) and one manifest. `renderMobile` is literally `export { renderWeb as renderMobile }`, so
anything reaching a shell through the NavModel cannot differ between them.

The **widgets**, though, are written twice: each shell paints its own, and what keeps them in step is a
fitness test per capability, added after each incident (`apps/basis/test/fitness/shells*.test.js`).
Those tests are grep-over-source guards — a control deleted from mobile leaves web fine and, since
`src/screens/**` has no runtime test coverage, a guard is all that stands between a removed line and a
platform going quiet. So a capability on one shell and not the other is still a finding rather than an
idiom, but it is caught by inspection, not prevented by construction. The distinction matters when
judging what a green suite is evidence of.


**Connections — a screen that is yours, somewhere else.** A paired view (a browser tab, a client on a machine
you host) is not a device and not a member: it holds no ceremony, no roster row, and signs no circle
statements. It holds a **standing grant** — one signed capability token per operation its owner ticked — and
it works on two separate rails that are deliberately not one:

- **Acting** travels as a signed envelope carrying `{opId, args}` plus the presented token, verified at the
  acting agent's door and dispatched through the ordinary waist. There is no second dispatch path. The
  view's code is untrusted by construction: it may send anything, and nothing outside its picks verifies. Each grant
  carries a **ceiling** the owner picks on the form (an op weight, 1 to `connections.maxWeight`, 3 by default),
  signed with it on the grants lane (`connectionCeiling.js`). An act up to the ceiling runs; an act above it, up
  to circle control (weight 5), is offered on the form marked "asks you first" and at the door is **held**: the
  program hears `{pending, id}`, the owner gets a card in the granting self's "+" thread on the device that took
  the call, and only a yes runs it, once, as that self (`connectionActing.js`, `connectionYes.js`, the shared
  `stepUp.js` holder). No, expiry, a newer request or a restart drops it; with the "+" memory off it is refused
  `not-asked`; the answer op itself is on the door's never list. Keys (weight 6), an act that states no weight,
  a device op and the withheld ops (`NEVER_DELEGABLE`, `renderA2A.js`) are no connection's: not on the form, and refused at the door before a token
  is read, so an older grant does not reach them.
- **Reading** does not travel at all — the view hydrates a **filtered lane of the sealed history mirror**,
  sealed to its key, containing only the sections the owner granted. What crosses the network is a
  **contentless nudge** carrying a lane id and nothing else.

The gate is where it binds: revoking a connection is the owner's act, the door refuses while its grant
state is still loading rather than guessing, and telling the view to drop is a convenience — never the
gate. What the view already read, it read — the honest semantics of stopping a subscription, not of
erasing the past.

**A connection belongs to the person, not to the device that paired it** (decided 2026-08-19). Grants
and revocations are entries on the device log's **grants lane** — the active-grant set is a projection
folded from those entries (never a separate store), which makes revocation survive a restart by
construction and makes restore carry it for free. A person's own devices exchange the grants lane the
way circle peers exchange circle lanes, so a revoke made on the phone reaches the laptop's door live —
"unpairing the kitchen tablet on your phone must not leave your laptop still admitting it." The trust
base for that exchange is the add-a-device enrollment: a grant or revoke statement counts only when
signed by one of the owner's enrolled, unrevoked devices, and on any ordering conflict **revoke wins**.
This is the running model: the grant registry is a projection folded from the device log's grants
lane, statements sign with the device-derivation key (the delegation key: minted at enrolment, or by the first
device itself at its first boot; the profile key, which a revoked device keeps, never binds here),
a device's statements carry their root-signed delegation record so a sibling verifies the
chain without the owner's registry (the registry supplies only the deny-wins tombstone), and the
fan targets the device map: each of the owner's enrolled, unrevoked devices at its own device address. Revoke-wins is
CAUSAL: a grant stands only when every revoke of that view is in its causal past, so a concurrent
re-grant loses to the revoke it never saw, and re-admitting the view is a deliberate new grant made
after the merge. Because the device map does not depend on circles, a person in no circles still has
their devices in reach of each other.

**The companion is your always-on device** (decided 2026-08-19 and 2026-11-10; one definition, here). It is the same
agent your phone runs, with no screen, joined with add-a-device and speaking as you. Its one defining property is that
it stays online, so you stay reachable while your phone or browser is away. Your apps run on it as they run on any
device of yours. Other node-only work (serving a household's agenda files, the media edge, a bot's node) are roles that
may run on the same machine; the companion is not their broker, and a household bot's node is the bot's, not anyone's
companion. It is never vital: everything keeps a path without it. In the code it is the box running a person's profile
(`apps/basis/bin/device-runner.mjs`, the `assistant` role). `apps/companion-node`, the original, had its own key, an
owner claim and an owner-signed pod token; it is being retired, its parts moving to the device or to roles of their own.

**Who you know belongs to the person too** (2026-09-13). A greeting binds a key on the ONE device it
landed on, and a card scanned on the phone is a contact on the phone; on a relay the person's address
maps to one socket, so the next message from that contact can land on a device that has never heard
of them — and be refused as a stranger's. So a device's bindings (the security layer's, read-only)
and its contact rows ride the same sibling set as the grants lane, over hold-forward
(`apps/basis/src/v2/knownPeersSync.js`): live as a greeting lands or a contact is added, in full to a
device of yours that just announced its address (the enrol moment), and on request at connect. A
sibling's row ESTABLISHES a binding and never replaces one (`learnPeerKey`), and adds a contact it
lacks without touching one it has. The same gate as the contact-thread fan admits it: a proven
sibling address. Two substrate facts this made true: the secure agent's transports now say `peer` on
an accepted greeting (they never handed a HI to the kernel's dispatch, so the kernel's event never
fired on the wire), and their `security-error` reaches the agent, where basis counts it per reason and
warns once per sender — a refused envelope is no longer indistinguishable from one that never arrived.
**And the bindings survive a reload** (2026-09-14): they lived in memory only, so every web session and
every restart of a box forgot every contact, and their next message was refused as a stranger's —
silently, since a sender greets once per session of its own. The snapshot (public keys) is kept in the
sealed chat vault and restored establish-never-replace; a proof-verified roster row is still the last
word on any address it covers.

**A device speaks to its sibling at its device address — never through a circle.** Every own-device message —
the grants fan and its catch-up, the contact-thread fan, who-you-know, the own-devices store, the hand-over of an act
to the point — leaves as this device's own device address, to the sibling's device address in the device map
(`sendToSibling`). The map is folded from the root-signed delegation records, per persona; a device not in it is no
sibling, and the send is refused rather than routed some other way. There is no circle path, on purpose: every full
device of a persona presents the SAME address in a circle, so "my address there, to its address there" would be a
send to myself. (Until 2026-10-31 own-device messages did ride a shared circle, as each device's own per-circle
address; before 2026-09-14 they left as the profile key, which a revoked device keeps forever and which a relay hands
to whichever device registered it last.) Two messages still speak as the person, deliberately: an enrolling device's
first announcement to its sibling, and the sibling's roster seed back — the fresh device's gate knows nobody until
that parcel lands, and the parcel is what it verifies by (the root-signed delegation). A device that verified a
sibling's carried delegation keeps the record in its registry, which is what My data lists and the revoke door acts on.

**Own devices and circles: one store, two memberships.** A person's own devices hold an **own-devices store**
(`src/v2/ownDevicesStore.js`) — the contact book, read marks, the person's own appointments and planned work, grants —
built with the same store code as a circle's (`createCircleStores`), holding typed items validated against the same
dictionary, riding the same items lane, fanned and caught up. What differs is exactly two things: **who belongs** (a
circle's roster, folded from membership statements, versus the device map, folded from delegation records) and **how
a member is reached** (a per-circle address versus a device address). The store is deliberately not a circle: no
circle owns it and nothing in it reaches a circle's members. The fan and catch-up between own devices (the sibling
carry) are written apart from a circle's fan and catch-up today, and how much of them repeats a circle's is being
measured; the direction is one core that takes the membership source and the
addressing as its two settings, so a protocol change reaches both.

### The dictionary

*The shared nouns every home speaks — one table per vocabulary, one home per table, a guard on each.*

**Entry kinds** classify every log entry once: its lane (human conversation vs silent system), whether
it may wake an offline device (silent kinds never do), whether it is auditable, and its **retention
class** — `short` (housekeeping, drops), `chat` (windowed by the person's one retention setting),
`audit` (never drops — **compacts** into a summary that says how many entries it folded and of what),
`record` (membership, chat messages: the entry *is* the record; pruning one would silently rewrite
history), and `room` (a Nearby room conversation this device chose to keep — the person's setting, default 7 days —
then dropped; local only, never carried). Beside them, `keepAside` is not a log class but a store row put aside to be
restored for a while (the trash), one window for every keep-aside. **Resolution policies** classify every (item-type, field) write: `content` (last-writer-wins,
the conservative default), `claim` (first-wins, immutable-once-set — a task's assignee), `field-clock`
(a declared field-set by its own clock), `set-union` (a grow-only set on an own-devices type, pruned below a
floor that merges by max — read marks), `spine` (deny-wins — membership and authority), each implying its delivery tier (best-effort / at-least-once /
reliable). The policy is declared by the app's manifest but **enforced by the receiver** against the
substrate's table, so a sender cannot shape an item to dodge the intended merge. Item types get the
standard verbs for free and add their own; new closed vocabularies need a home and a guard before they
ship — the locale file is the fastest index of what already exists.

## 6 · Direction

*Where this is going, and where to read next.*

### Where this is going

> **The five-homes description is complete** (§5): Agent · Circle · Pod · Surfaces · Connectivity, plus the
> shared type dictionary — each chapter written only once it matched the running code. What is *not* complete
> is the mapping of code onto those homes: much of `apps/basis/src/v2` is home code still living in the app,
> the circle engine still sits in `apps/pinboard`, and the event log is app code that belongs in a package. That
> migration rides ordinary work — boundaries before directories, nothing relocated just to relocate — and no
> guard yet fails a module for living outside its home, so this paragraph is the honest record of it.

Two directions are settled and already shaping the work described above:

- **Apps consolidate into the Basis shell.** The manifest-per-app split is an *engineering*
  boundary, not a product one: each `manifest.js` stays the source of truth every projector reads,
  while the app names become navigation labels inside one unified surface. New functionality means
  adding manifests and projectors to Basis, not standing up new app silos.
- **The platform is a published surface.** The kernel and substrates are versioned
  `@onderling/*` packages, meant for npm and for external applications (npm holds one early, incomplete upload; see
  [`packages.md`](packages.md)) — the
  [feedback app](https://github.com/Onderling/feedback) is the first external tenant and the
  permanent proof that the public surface suffices. More packages publish as their APIs settle;
  the invariants above are enforced by CI fitness functions rather than review discipline.
  Settled choices and their reasoning live in [`decisions.md`](decisions.md).

### Where to go next

- [`principles.md`](./principles.md) — the *why* behind all of the above: the load-bearing values + the rule
  for deriving a design fork from them. Read it first when a decision needs a value, not a mechanism.
- [`CLAUDE.md`](../CLAUDE.md) — the working conventions + the invariants, for agents editing code here.
- [`conventions/`](./conventions/) — the detailed project-wide rules.
- [`extending.md`](./extending.md) — the contract for adding functionality: extensions, what they may declare and
  reach, where they run, how they are checked (each section marked built · designed · direction).
- [`glossary.md`](./glossary.md) — every term used above, defined.
- [project overview](../README.md) — the apps, the status, how to run things.
