# Decisions log — code & architecture (ADRs)

Short, dated records of settled technical/architectural choices, so the *why* survives after the choice is baked
into the code. One entry per decision, **newest at the bottom**. How/when to add one:
[`conventions/decision-log.md`](./conventions/decision-log.md). Organization/strategy decisions live privately
in `plans/strategy/decisions.md`.

---

## 2026-07-01 — Base platform: React Native + Expo (not Electron / Tauri / Capacitor)

**Status:** settled and shipped (`packages/react-native` + `apps/`).

**Context:** one JavaScript base had to run on both web and mobile, and carry NKN, mDNS, BLE, WebRTC, and decent
background tasks.

**Decision:** React Native, starting with Expo (new project; migrate the useful old parts).

**Alternatives / why RN won:** over Electron / Tauri / Capacitor — RN runs the **NKN client** directly (plain
JS); **mDNS** via `react-native-zeroconf` (iOS Bonjour / Android NSD); **better background tasks** than
Capacitor; **WebRTC** via `react-native-webrtc`.

---

## 2026-07-01 — Docs are private-by-function; private docs kept in an overlay repo (task #66)

**Status:** settled and implemented.

**Context:** plans/designs churn and shouldn't clutter the public repo, but moving them fully out breaks
in-repo references and fresh-clone usability.

**Decision:** a file's **function is encoded in its name/location**, and that drives git: tracked/public =
`docs/**` + `README`/`QUICKSTART` + `CLAUDE.md`/`AGENTS.md`; ignored/private = `plans/` + `_archive/` + root
private-prefix docs. Private docs are versioned + backed up in a **separate private repo** mounted as an overlay
(`git --git-dir` external, work-tree = the repo) — never on the public remote. A CI lint (`npm run lint:docs`)
enforces the split.

**Alternatives / why:** over a git submodule (ceremony; agents stumble on submodules) and a full
file-move-into-a-sibling-repo (symlink/gitignore friction) — the overlay keeps files in place, needs no moves,
and can't leak to the public remote.

**Consequences:** the doc-structure + doc-org conventions (`conventions/doc-structure.md`); the public plan
history was purged from all branches.

---

## 2026-07-02 — Decisions logged in one running file per domain (not a file-per-ADR directory)

**Status:** settled.

**Context:** setting up a decisions log (Phase 1 of the roadmap/docs restructure).

**Decision:** one running ADR-lite file per domain — `docs/decisions.md` (code, public) and
`plans/strategy/decisions.md` (org, private) — newest at the bottom, governed by
[`conventions/decision-log.md`](./conventions/decision-log.md).

**Alternatives / why:** over a `docs/decisions/NNNN-*.md` directory of one-file-per-decision (the classic ADR
layout) — a single running file is lower-ceremony and reads as a history top-to-bottom, which fits a small team.

## 2026-07-02 — Capability surface is DECLARED-AUTHORITATIVE (a manifest's `nouns` curates it)

**Status:** settled and shipped (`@onderling/app-manifest` `capabilitiesOf`, commit `f8d659dc`).

**Context:** B's gate authorises `(verb × noun)` capabilities. `capabilitiesOf(manifest)` can get a manifest's
capability set two ways: DECLARED (`manifest.nouns[noun].atoms`) and DERIVED (read off each op's verb + the noun
it names via `appliesTo.type` or a `type`-enum param). Deriving from ops is convenient but noisy — a broad
`appliesTo` mints phantom capabilities (basis `submit·nkn` / `List·en` from value-enum params; pinboard
`cancelRequest {type:'*'}` blasting `remove` onto internal itemTypes) that cluttered the freedom matrix.

**Decision:** when a manifest DECLARES `nouns`, that declaration IS its member-facing capability surface — the
returned set is exactly the declared `(noun × atom)` pairs; ops only fill in the implementing opId. A pair an op
would derive but the author didn't declare is DROPPED. Without a `nouns` declaration, ops remain the surface
(derived) — the fallback for un-migrated manifests, so the gate works app-wide before every app declares nouns.

**Alternatives / why:** over an additive UNION (declared ∪ derived) — the union can't curate: noise has to be
chased per-op (as the pinboard `cancelRequest` narrowing had to). Declared-authoritative lets the manifest author
own the surface, and is inert at ship (household's nouns already equalled its derived set; the other real
manifests have no `nouns` yet, so unchanged).

**Consequences:** the gate is default-deny, so under this model **omitting a noun DENIES its ops** — to make an
action ungated (e.g. "leave group"), reclassify its op to a DOMAIN verb, don't just drop the noun. The per-app
`nouns` migration (declare = the current clean derived set, then curate) is tracked as the `#72`/`#81` tail. Both
the freedom matrix (`buildCapabilityMatrix`) and the gate (`effectiveCapabilityKeys`) route through
`capabilitiesOf`, so it applies to enforcement AND UI consistently.

---

## 2026-07-05 — One uniform invocation route (internal transport is a fast-path), over one pure core

**Status:** settled + **implemented** (2026-07-08). `wireSkill(coreFn, manifestOp)` in `@onderling/sdk`; **household
runs the uniform wired path by default — the legacy `HouseholdAgent` is retired** (cores registered via `wireSkill`
on a dedicated in-process agent in `realAgent.js`). **Workstream B done:** `tasks-v0` and `pinboard` now call their
pure `(store,args,ctx)` cores directly on BOTH routes — the local route (`callSkill`) no longer builds a synthetic
single-`DataPart` round-trip; wire and local share one `TASK_CORES`/`PINBOARD_CORES` registry, and the A2A wire route
is byte-identical. The anti-drift guard the brief demanded ships as `@onderling/sdk/testing`'s `describeLocalWireFitness`
(`local ≡ wire` equivalence + manifest-op⟷core⟷wire parity), driven for tasks-v0 and pinboard. *Follow-up:* add a
household fitness driver (its cores already run the uniform path).

**Context:** functions were reachable two ways that had drifted apart — a legacy A2A/`defineSkill`/envelope **wire**
route (tasks, pinboard) and a direct in-process **store** route (household). An earlier framing proposed keeping *two
co-equal projections* of every function (a local caller + a wire wrapper), which invites drift and forces a
synthetic self-to-self envelope round-trip for local calls.

**Decision:** every function is **one pure core** `(store, args, ctx) → result`, invoked through **one uniform
route** — always `invoke(op, args, target)` via the transport — where the **internal transport is a fast-path**
that keeps the `callSkill` security gate and the uniform interface but **skips serialization for in-process
calls**. The separate direct-core-call route is **dropped**; the pure core survives only as the implementation the
wire-wrapper wraps (plus a unit-test / composition surface), not an app-facing route. The wire wrapper is
**generated** from the manifest op (`wireSkill(coreFn, manifestOp)` supplies args/validation/scope).

**Alternatives / why:** over "two co-equal projections" (the earlier framing, now **superseded**) — two routes
drift, and a local call shouldn't build an envelope to talk to itself. A uniform route with a local fast-path is
both cheap and singular, so there is one code path to keep correct.

**Consequences:** the inter-agent **wire is permanent** — it carries remote skill-acquisition, circle-sync, and
the bot / remote-handler integration tiers (identity + permission live in the envelope); "apps dissolve into
basis" is a **UI** consolidation, not removal of the serialization substrate. Follow-on: household regains a
first-class wire route via the uniform route (retire the legacy household agent); tasks/pinboard extract pure cores
over their stores (dropping the synthetic-envelope round-trip).

---

## 2026-07-05 — Feedback is a deployment/hosting layer, not a peer client app

**Status:** settled (architectural classification; the code carve is tracked in the roadmap).

**Context:** the apps roster listed `feedback-pipeline` alongside client apps like household. But feedback hosts a
**live Solid-pod server**, runs HTTP services (portal / activation / MCP), has a TEE aggregation boundary, and
ships a full Docker deploy stack — none of which client apps have; basis only *consumes* it. The flat "apps"
picture hid this.

**Decision:** treat feedback as a **deployment / hosting layer** — server-side services + pod-hosting + rollout —
architecturally distinct from client apps, and the concrete instance of *placement by trust + latency* (extract
what is already server-side; keep private compute client-side or in an enclave). It is destined for its **own
repo**.

**Alternatives / why:** over keeping it a peer "app" — that flattening put a full-stack deployment next to a thin
client app, obscuring the client/server boundary the eventual repo split runs along.

**Consequences:** a clear-splits-now step (before the repo split): carve **`feedback-core`** (browser-safe, with
an `exports` surface so basis stops deep-relative-importing) → **`feedback-server`** → **`feedback-deploy`**.
Recorded as a distinct layer in the architecture + repository-layout docs.

---

## 2026-07-09 — Agent registry is the single write-truth; per-agent A2A cards are derived projections

**Status:** settled and shipped (`packages/agent-registry` — `projectAgentCard` in `src/agentCard.js`).

**Context:** a user's agents need one authoritative record (ownership · grants · revocation · liveness) *and*
an externally-interoperable A2A Agent Card per agent. Two writable representations of the same agent would
drift; and the coarse `capabilities[]` display list could diverge from what an agent is actually authorized
to do.

**Decision:** the **`@onderling/agent-registry` list resource** (one pod resource holding all of a user's agent
entries) is the **single write-truth**; every per-agent **A2A Agent Card is a derived read/interop
projection** of its registry entry (`projectAgentCard(entry)`) — one truth, one view, never written directly.
And within an entry, the **signed capability token (`grants[]`) is the enforced authority**; `capabilities[]`
is only its mirrored display — `applyGrant`/`revokeGrant` update grant + mirror atomically in one write.

**Alternatives / why:** over reusing core's `AgentCardBuilder` for the card — it projects a *live in-process
Agent*, not a stored registry record; same card format, different source, so the registry gets its own
projector. Over per-agent card files as co-equal writable records — a second writable copy is a drift engine;
a projection is always re-derivable. Over making `capabilities[]` authoritative — an unsigned display list
can't be an authority; the signed token can, and the mirror keeps display cheap.

**Consequences:** card fields the registry doesn't store yet (skill descriptions, streaming capability) project
as absent/static defaults until the entry carries them; revocation is purely registry-side (`revokedAt` →
`status: "revoked"` on the next projection); serving the projected card at the A2A `.well-known/agent`
discovery path is follow-on work.

---

## 2026-07-14 — Agent property vocabulary: open JSON-LD (schema.org / FOAF / vCard / OIDC claims + W3C WoT), thin onderling policy namespace

**Status:** adopted direction (design agreed; the properties system is not yet built). See
[`conventions/property-vocabulary.md`](./conventions/property-vocabulary.md) for the how-to rule.

**Context:** alongside requestable *skills* (things you can do) and *data* (things you hold), an agent will
expose queryable **properties** — attributes about the user or their possessions/devices (age, place,
availability; a tool to lend; a robot's battery), legible to both humans and bots/drones. The stack is already
JSON-LD/RDF (Solid pods + the A2A agent card), and the A2A `AgentCardBuilder` already advertises tier-filtered
*skills* — properties are the missing sibling facet on the same card.

**Decision:** properties are **JSON-LD typed terms**, and the vocabulary is **OPEN, not a closed enum** — a
property key is a namespaced URI, so it is self-describing and a bot can resolve it with no prior agreement.
Standard terms are the **common baseline** (so the frequent properties are mutually understood), and any JSON-LD
term may extend it:
- **Human/personal:** schema.org (incl. `Offer`/`Product` for shareable possessions), FOAF + vCard (Solid-native
  people/contact), OIDC standard-claim *names* (`birthdate`, `address`, …).
- **Device/robot:** W3C **Web of Things Thing Description** (a thing's queryable properties/actions/events —
  "battery left", status).
- **Onderling's own thin namespace** (`cdi:` — onderling disclosure) carries only the *policy* layer no standard
  specifies: the disclosure **ladder** (coarsening rungs), **persona**, **disclosure level**.

Anything **not pre-declared** is reachable only through a consent-gated query path (deferred; the highest-risk
surface).

**Alternatives / why:** over a **bespoke onderling vocabulary** — kills interop (another app/bot/agent can't
understand our terms). Over **W3C Verifiable Credentials + DIDs as the base** — heavy, and verification /
attestation is deliberately out of scope (properties are self-asserted; VC selective-disclosure is a clean
*later* add-on at the predicate rung if a real verification need appears). Standard self-describing terms for the
*what*; a thin onderling namespace for the *policy*.

**Consequences:** properties attach as a facet to the A2A agent card, filtered by the caller's trust tier but at
a **rung** (coarsened value) rather than binary show/hide; persona / disclosure-level / ladder live under `cdi:`;
open/semantic queries over non-declared attributes are a separate, deferred, consent-gated path.

---

## 2026-07-14 — Identity: one owner root; profiles unify agent/persona via own-vs-inherit; per-circle addresses

**Status:** adopted direction (designed with the owner; not yet built). Minimal-first slice defined.

**Context:** every in-process sub-agent (`cc-chat-id:` / `cc-pinboard-id:` / …) currently has its own independent
random 32-byte seed — no shared root — so "one phrase = whole agent" does not exist, and the existing web mnemonic
reveal/restore is bound to a *different* sub-agent than the one a given feature (e.g. the feedback pseudonym) signs
with. A phrase-based backup would restore the wrong identity. Three needs share this substrate: cross-device recovery
of a no-login pseudonym, "log in to my agent from anywhere," and exporting a profile to a non-pod store.

**Decision:** a single **owner root** (a `Bootstrap` phrase) is the recovery unit. From it, per-**profile** keys are
HKDF-derived, and per-**circle** addresses are HKDF-derived from the profile key
(`root → profile → per-circle address`). A **profile is one concept that unifies "agent" and "persona"**: it carries
an open property graph (the JSON-LD [property vocabulary](./conventions/property-vocabulary.md)) where each property
(settings, relay, storage, contacts, circle memberships) is either **`own`** or **`inherit`(from a parent/default
profile)**. A persona-face inherits everything but its label/key/disclosure; a separate device-agent owns its
substrate; flipping `inherit ↔ own` re-scopes later with no migration. The set of profiles is a **registry**
(canonical on the pod as `agents/<id>.json`; exportable as one sealed file/DB). **Infrastructure attaches to a
profile-in-the-registry, never to a loaded instance** — so declining to reload a profile onto a device can never
orphan your relays/settings. Isolation for low-trust devices is a **revocable scoped delegation of one profile —
never the root key**. Every `(profile, circle)` gets a distinct derived address → **unlinkable-by-default,
linkable-by-choice**; the presented identity is a per-join **disclosure lens**, not baked into the profile.

**This reverses `Bootstrap`'s original "Track B" intent** — its docstring keeps the root deliberately independent of
the per-device agent signing identity; here the owner root becomes the **parent** of those identities. Intentional.

**Alternatives / why:** over *N independent per-app-role random seeds* (today) — no single recovery, wrong-identity
backups. Over *a rigid account→sub-agent hierarchy the user manages* — too complex; the own/inherit graph + an
invisible default profile collapse it to "just me" for the common case. Over *one profile blob shipped to every
device* — leaks high-trust keys onto low-trust gadgets (a light switch would hold your admin key). Over *one stable
address per profile* — cross-circle correlation by any software.

**Consequences:** unblocks feedback cross-device recovery as a consumer of the owner root; full unlinkability also
requires a per-circle **transport/rendezvous** address (a phased follow-on at the relay layer — the key layer alone
is necessary but not sufficient); migration is a pre-launch clean reset (no dual-mode). Builds on existing
primitives (`Bootstrap`, `AgentIdentity`, HKDF, `restoreFromMnemonic`) — no new cryptography.

---

## 2026-07-16 — Publish from the monorepo; the clients-vs-substrate repo split is superseded

**Decision.** The platform ships as versioned `@onderling/*` npm packages published *from this
monorepo*. The earlier plan (2026-06-13) to physically split the repo into thin **clients** vs a
**substrate/functionality** repo is **not pursued**; publishing achieves the same seam without it.

**Why.** A repo boundary is an *organizational* boundary (Conway's law). The feedback split was
justified by a real one — its own product identity and first external tenant — and it happened
(github.com/Onderling/feedback). No such boundary exists between "platform" and "clients": the same
person edits `@onderling/core` and the basis app in one change; a repo split would turn every such
change into a publish-bump-consume loop. The substrate seam is now *more* real than the split
imagined — a stranger can `npm install @onderling/sdk` — enforced by the manifest contract, the
package boundary, and pod ACPs, with the feedback repo as the permanent external canary.

**Reversible by.** Organizational pressure, not architecture: external platform contributors who
should not wade through app code, a second serious tenant needing platform stability at a different
cadence, or governance placing the platform under different rules. The `filter-repo` mechanics are
proven (twice), so a later split stays a cheap afternoon. Standing policy: every package publishes
eventually, in waves, when its API settles. Supersedes the "clients/substrate" carve in the former
`REMAINING-WORK.md` "Architectural spine"; the gated `kring-host` carve follows the same logic.

---

## 2026-07-17 — "Skill" is the invocable capability (A2A-aligned); a person's offering is a property

**Decision.** The word *skill* names the **invocable capability** an agent advertises — matching the
[A2A](https://github.com/google/A2A) `AgentCard.skills` sense the platform already builds on. What a
person *can do* ("I fix leaks") is a **profile property** (an *offering*), disclosure-controlled like
any other. A person's offering becomes an advertised skill only when their **companion agent**
projects it, under that person's disclosure policy. Every advertised skill carries an **execution
mode**: `immediate` (a device/agent acts on invocation — no consent step), `requestable` (the default
for a person — invocation raises a consent/judgment step they can accept, adapt, negotiate, or
refuse), or `standing` (a person who pre-consented via a role, so the judgment step collapses to an
urgent obligation).

**Why.** Two unrelated subsystems currently share the noun "skill": the kernel's
`defineSkill`/`callSkill` capability dispatch, and `MemberMap.skills` / persona skill-drivers (offering
data). Left ambiguous, the code actively misleads. A2A is our discovery anchor, so its usage wins:
skill = invocable. The person/device difference is then not a separate subsystem but a **mode tag** on
one advertised-skill shape — and the offering stays distinct as privacy-controlled data that only
*becomes* a skill through the companion + disclosure gate. This keeps the persona/disclosure model as
the single permission layer over capability, rather than bolting on a second one. Observability
(watchdog, confirmation, sensor) is an **orthogonal** instrumentation choice applied to whichever
actuator is used — not what distinguishes person from device; the honest distinction is
consent+judgment vs automatic execution, and *neither* guarantees the action.

**Consequences / not yet built.** The offering→skill bridge and member-to-member invocation in a
circle are **design-together, deferred** (`plans/NOTE-skills-vs-capabilities.md`). Before that bridge
is built, the naming is paid down: rename so "skill" = the invocable/A2A sense throughout and the
person-profile datum reads as *offering*/property. Compatibility for third-party companions is the
**published contract** (AgentCard + the execution-mode extension + disclosure-gated invocation), not
the Basis UI — Basis ships the default and lets others build the fine-grained (e.g. professional /
emergency) workflows. The skills→property fold-in already shipped (persona layer) is the offering
half; this decision fixes the vocabulary and the bridge's shape for when it lands.

---

## 2026-07-18 — The skill/offering rename is executed; the requestable bridge is live

**Status:** the rename is settled and shipped; the bridge is replaced (2026-12-23, "A question about an offering is a
typed private turn") (`packages/agent-registry`, `packages/identity-resolver`,
`packages/offering-match`, `apps/basis`, `apps/pinboard`).

**Context:** the 2026-07-17 decision fixed the *vocabulary* (skill = the invocable/A2A capability; a
person's "I can do X" is a disclosure-controlled **offering**, NL *aanbod*) but left the rename and the
offering→skill bridge as paydown / deferred. Both have now landed.

**Decision:** "skill" means the invocable capability throughout the code; the human offering is a
profile property. Concretely: `MemberMap.skills` → `MemberMap.offerings` (transitional `skills`
read-alias); `@onderling/skill-match` → `@onderling/offering-match` (class `OfferingMatch`); the profile
driver kind is `offering`; the fixed offerings taxonomy lives in `agent-registry`
(`OFFERINGS_TAXONOMY`). The offering→skill **bridge** is the `requestOffering` dispatcher on the host
agent: invoking a *requestable* offering does **not** execute it — it mints a `request`-kind task the
owner can accept, adapt, or refuse (the consent/judgment step from the 2026-07-17 execution-mode model).

**Alternatives / why:** over leaving the two "skill" meanings colliding — the code actively misled.
Over building member-to-member direct invocation now — a requestable offering is a *request for a task*,
not a remote function call, so it converges on the existing task substrate rather than standing up a
second invocation path.

**Consequences:** legacy `skills` fields and op ids are read-accepted (the `skills` alias, the
`listSkillCategories` legacy op id) so stored data and third-party callers keep working; the disclosure
axes (below) decide whether an offering is *requestable* at all.

---

## 2026-07-18 — Kernel agent-to-agent invocation renamed `callSkill` → `invokeAgentSkill`

**Status:** settled and shipped (`packages/core`, commit `b8457e56`).

**Context:** two unrelated functions were both named `callSkill`: the kernel's outbound A2A capability
dispatch (`protocol/taskExchange.js`, wrapped by the public `Agent.call()`) and the app-dispatch **thin
waist** every interface compiles to (`web-adapter`'s `callSkill`, injected into `runDispatch`). One
symbol, two concerns — the kernel one even collided with the app-dispatch parameter of the same name.

**Decision:** rename the *kernel* export to `invokeAgentSkill`; the app-dispatch / manifest-waist
`callSkill` keeps its name. So: inter-agent, over-the-wire invocation = `invokeAgentSkill`; the local
`{opId, args}` → dispatcher the architecture calls the "waist" = `callSkill` (unchanged). Public
`Agent.call()` is unchanged.

**Alternatives / why:** over renaming the waist instead — the waist name is load-bearing across these
docs and app dispatch, whereas the kernel export was the newer, narrower, core-internal one (only
`Agent.call` and the index re-export consumed it). Over leaving them ambiguous — a shared symbol across
two subsystems misleads every reader.

**Consequences:** no external consumer changed (no package or app imported the kernel function). The
"which `callSkill`?" ambiguity the glossary and architecture carried is resolved; the enforced
per-inbound permission check on the invoke path remains `PolicyEngine.checkInbound`.

---

## 2026-07-18 — Roles are capability bundles that materialize signed cap-tokens on grant

**Status:** settled and shipped (`packages/core/src/permissions` — `RoleBundle`, `RoleGrantManager`).
Reversed 2026-12-25 by "The trust route: roles hand out no tokens (Frits decided)"; the code is not changed yet.

**Context:** role names (admin / coordinator / member) gated actions via a per-skill `requiredRole`
check, but a "role" was not a first-class object you could grant and revoke as a unit, and nothing bound
a role to the capability tokens the security gate actually enforces.

**Decision:** a role is a **`RoleBundle`** — a named, frozen bundle of capability grant-templates
(`defineRoleBundle` / `registerRoleBundle`). Assigning a role calls `RoleGrantManager.materializeBundle`,
which **signs each template into a real `CapabilityToken`** scoped to the member and group. Granting a
role therefore produces the same enforced cap-tokens as any other grant; `PolicyEngine` stays the single
enforcement point.

**Alternatives / why:** over keeping `requiredRole` string-matching as the whole story — it couldn't
express "grant this whole role to this member" or revoke it atomically, and left the *display* role
disconnected from the *signed* authority (the drift the 2026-07-09 registry decision warned about, now
closed on the enforcement side too).

**Consequences:** roles compose with the task-scoped grant primitive below (both mint attenuated
cap-tokens through the same substrate); `ADMIN_ROLE_BUNDLE` ships as the built-in.

---

## 2026-07-18 — A property carries three independent disclosure axes: disclosed / matchable / requestable

**Status:** settled; what `requestable` does is amended (2026-12-23, "A question about an offering is a typed private
turn"); shipped (`packages/agent-registry` — `disclosure.js`, `resource.js`).

**Context:** "what I share" had been a single knob. But three genuinely different questions hang off one
property: may its *value* be shown, may it participate in on-device *matching* without being shown, and
may another agent *invoke or ask* about it.

**Decision:** three independent axes on each property. **disclosed** = `{enabled, rung}` — the only
value-releasing axis (`rung` is the coarsening ladder). **matchable** — may be used in on-device
matching while staying undisclosed (`matchable` can be true while `disclosed` is false). **requestable**
— another's agent may invoke or ask about it (default false; this is the axis the `requestOffering`
bridge reads). The three are preserved **independently** across a registry round-trip.

**Alternatives / why:** over collapsing them into one show/hide flag — that conflates "you may see it",
"you may match on it", and "you may act on it", which users want to set separately (match me without
revealing my location; let a neighbour request my drill without publishing that I own one).

**Consequences:** matching runs on the *matchable* set (`matchProfilesMatchable`) and never requires
disclosure; the *requestable* axis gates whether `requestOffering` will mint a task; the persistence
allowlist was widened so `matchable` / `requestable` stop being silently dropped on save.

---

## 2026-07-18 — Task-scoped delegation: code term "mandate", UI term "entrust" (NL *toevertrouwen*)

**Status:** settled and shipped (`packages/core/src/permissions/TaskGrant.js` + the basis mandate UI).

**Context:** to hand someone authority to act on *one specific task* — act as you, or use one of your
offerings — without granting a standing capability, the delegation must be attenuated, task-scoped, and
auto-revoked when the task closes.

**Decision:** the primitive is **`TaskGrantManager`**. `attachGrant` issues **one** cap-token
equal-or-narrower than the granter's, stamped `constraints.task = taskId`, **off by default**;
`revokeTaskGrants(taskId)` revokes every token minted for the task and is called on complete/cancel. The
user-facing concept is **entrust** (NL *toevertrouwen*); the code / domain term is **mandate**. The
picker's "what for" is an extensible **grant-kind taxonomy** (act-as, an offering, and a not-yet-active
resource kind), and the grant is routed through the same confirm/consent gate as any sensitive action.

**Alternatives / why:** over a standing role grant — too broad, and it doesn't self-expire. Over a
bespoke per-feature permission — this reuses the one cap-token / `PolicyEngine` substrate, so the
delegation is enforced and revocable like everything else.

**Consequences:** the grant / legibility logic lives once (the shared basis mandate module) with web and
mobile pickers as thin projectors; the kring Taken tab exposes *entrust* per task to the task owner.

---

## 2026-07-18 — The help assistant's wording is conditional on the resolved LLM route

**Status:** settled and shipped (`apps/basis` — `helpChat.js`, `userLlmRuntime.js`).

**Context:** the standing help bot answers first from a deterministic in-app card deck; on a miss it can,
**with consent**, forward the question to an LLM. Whether that LLM is *confidential* depends on the
resolved route (a confidential enclave proxy vs a plain provider).

**Decision:** the assistant never claims confidentiality it does not have. The consent card and
provenance wording are chosen by the route's **actual** confidentiality — a confidential preset in effect
picks the "via de vertrouwelijke assistent" copy; otherwise the plain wording, with **no** confidential
claim. The LLM forward is consent-gated per question.

**Alternatives / why:** over a fixed "confidential assistant" label — it would lie whenever the
confidential route is not the one actually in effect. Honesty about the route is a privacy property, not
cosmetic copy.

**Consequences:** the label keys are route-derived (`helpLlmLabelKeys`), so a deployment not wired to a
confidential proxy automatically shows honest wording rather than an aspirational claim.

---

## 2026-07-19 — The bot is addressed directly only in a 1:1; in a group it must be tagged

**Status:** settled and shipped (`apps/basis` — `botAddress.js`, `botChat.js`).

**Context:** the Onderling bot is a **real peer member** of a circle (e.g. the help circle "Uitleg"). In
a 1:1 with the bot every line is for it; in a circle with other people, treating every message as
bot-directed would make the bot talk over the humans.

**Decision:** the **tag-to-address** gate. In a genuine 1:1-with-a-bot (you + exactly one agent member)
the bot always answers. In a circle with two or more members it answers **only** when the line names or
@-tags it; otherwise it stays silent. The same rule drives the 1:1 assistant-header strip — shown only
in a real 1:1-bot chat.

**Alternatives / why:** over always-on in every circle — the bot would spam group chat. Over never-auto
in a 1:1 — you would have to tag a bot you are plainly talking to alone.

**Consequences:** one shared gate (`botIsAddressed` / `oneToOneBotLabel`) is used by both web and mobile,
so the addressing behaviour and the header cannot drift between platforms.

---

## 2026-07-25 — Circle consistency & governance: one log, four layers, decision-classes

**Status:** settled (design of record); building (Wave C — L4 first, then L3). Substrate: the one-stream
`EventLog`, the per-circle signing key, key-rotation-on-membership-change (Phases 1–3) already exist.

**Context:** a circle's shared state is a signed log with **no central arbiter**. It must stay consistent
under network partitions and misbehaving members, and a circle must be able to *govern itself* — remove a
member, rotate a key, change a rule — without a server to adjudicate and without deadlocking.

**Decision.** State lives in **one log stream**; consistency is four layers (weakest concern → strongest):
- **L1 concurrent edits** — deterministic merge (full content-merge deferred to folio versioning).
- **L2 forgery** — every event signed by the author's per-circle key + proof-of-membership. (Already true.)
- **L3 equivocation** — a **per-author hash-chain**: each governance-spine event carries a `parentHash`; two
  events sharing a parent are a self-verifying **fork-proof**, folded → author **disputed** → resolved by L4.
  **Scope: only the governance / membership / key event types are chained** — chat stays on the mergeable L1
  path (forking chat is normal, not an attack), so the machinery sits exactly where equivocation does harm.
- **L4 governance** — a per-action **decision-class** map in the circle policy: `governance = { removeMember,
  rotateKey, changeRule, changePolicy }`, each `any-admin | admin-quorum | member-vote`. So "an admin removed
  someone" and "the circle voted someone out" are the **same action** with a different *who-decides* knob —
  not two features. A `member-vote` tallies signed `governance` events over the **full proof-derived
  membership** (not the reachable subset) so a partition can't unilaterally decide; an unreachable threshold
  **pends** (safety over liveness), with an **admin-override valve** once the vote passes its deadline.
- **Last-admin** — if the last admin departs (self-removal or vote-out), a **deterministic caretaker** is
  appointed immediately (not a fresh vote — that needs quorum and leaves an adminless gap). The successor is
  computed identically by every replica from the log (member whose per-circle address hashes closest to the
  departing admin's final event hash; next-in-line if that member is unreachable/declines), so the appointment
  can never itself fork. It is a **caretaker** — a member-vote circle can reassign admin afterward.

**Alternatives / why.** Central-server arbitration — rejected (the whole point is no central trust).
Hash-chaining *all* events including chat — rejected: cost with no security gain, and it complicates the
mergeable chat path; equivocation only harms decisions, so chain the decisions, not the conversation.
Reachable-subset thresholds — rejected: a partition could then railroad a decision. Pure pend with no valve —
rejected: a sparse circle would deadlock on governance; the deadline + admin-override trades a small trust
cost for liveness. Truly-random caretaker — rejected: independent local dice diverge, so the *fix* would be a
new fork; deterministic-agreed is the only partition-safe pick.

**Consequences.** The **guiding invariant**: anything that must be *agreed* — the tally, the caretaker, the
fork verdict — is computed identically everywhere from the log, never decided locally. The decision-class map
is admin-set per circle and defaults to `removeMember/rotateKey → any-admin`, `changeRule/changePolicy →
admin-quorum`, member-vote opt-in. Reporting (a member↔admin lane → ban) is a governance action, so it rides
L4. This layer is invisible to `deliver`/the `Peer`/the event shapes — it's how the fold resolves, plus a
`parentHash` field on the governance-spine events.

---

## 2026-07-26 — Three decisions from the three-device adversarial stories

**Status:** settled + built (`58a085fc`). Each closed off a live alternative, so each is recorded rather than
left in a commit message. All three surfaced the same way: a multi-actor story exposing a promise that was
never kept, invisible to 4000+ single-actor tests.

### 1. A governed decision has a DEADLINE by default — `circlePolicy.decisionDeadlineDays`, default 7

**Context.** The L4 design (above) specifies an "admin-override valve once the vote passes its deadline" as
the answer to a sparse circle deadlocking. It was built and role-gated correctly — and was unreachable: no
shell ever passed a `deadline` to `propose()`, so `expired` was never true, `canOverride` never true, and a
proposal short of quorum stayed open **forever**. The valve existed and could never open.

**Decision.** The default lives in the circle policy and is applied in `makeGovernanceOrchestrator.propose`.
**Amended same day:** it is an ENUM axis `decisionDeadline` ∈ `1d|3d|7d|14d|30d|open-ended` (default **7d**),
resolved to days by `decisionDeadlineDays(policy)` — not a raw number. The reason is reachability: a bare
number needs a bespoke control, so it would have stayed admin-INVISIBLE, which is the same failure as the
unreachable valve this decision exists to fix. The enum drops into the shared settings radio/consequence
renderer, so an admin can actually change it. `open-ended` disables the hatch.

**Alternatives / why.** A hardcoded constant in the orchestrator — rejected: circles differ (a household
decides in a day, a neighbourhood association in a month), and this is exactly the kind of knob an admin
should own. Per-action deadlines — rejected for now: no evidence anyone wants `removeMember` and `changeRule`
to expire differently, and the axis can be widened later without a migration. **Passing it from the shells —
rejected outright: that is how it broke.** Three call sites each had to remember; none did. Deriving it in
the model keeps web ≡ mobile by construction (invariant 1/2) rather than by vigilance.

**Consequences.** Every member-vote/admin-quorum proposal now carries a deadline unless a circle opts out, so
the override valve is live for the first time. Existing open proposals (deadline `null`) stay open-ended —
the default applies at propose time, not retroactively. The enum trades expressiveness (a circle cannot ask
for exactly 5 days) for a surface an admin can reach; **the DEFAULT VALUE itself is still Frits' call** —
tracked as REMAINING-WORK P4 item 12a.

### 2. A report is fanned to the admins UNION the reporter — never to the person reported

**Context.** §8 reporting fanned each report event to **every** circle member, and every device ingested it.
The person being reported therefore held the reporter's identity and the free-text reason about themselves;
the only thing between them and it was an `if (isAdmin)` in each shell. That is presentation, not access
control — the same class as the members-list name leak and the profile-picture leak.

**Decision.** Two layers. **Routing:** `appendReportEvent` fans only to the circle's admins ∪ the reporter
(`opts.to` → `broadcastKringReport`'s `to` → `only` in the fan-out helpers). **Access:** `reports.list` is
viewer-scoped — admin sees all, anyone else only what they filed — and returns `scope: 'all' | 'own'`.

**Alternatives / why.** Fan to admins ALONE — rejected once it broke a real property: the reporter never
receives the `actioned`/`dismissed` event, so their own report sits open on their device forever. Sealing
reports to the admin set instead of narrowing the fan — rejected as heavier for the same result, and it does
not survive the admin set changing (a key sealed to yesterday's admins is the wrong shape for a mutable
role). Filtering only in `list` — rejected: the payload would still be on the reported person's disk, which
is the actual leak. Filtering only in the fan — rejected: a demoted admin or a replayed log still holds it,
so the read path must refuse independently.

**Consequences.** The shells' `isAdmin` check is now redundant rather than load-bearing. `act`/`dismiss` read
an unfiltered `listAll` so an admin can still act on what they can see. A circle with **no** admins fans a
report to the reporter only — the safe end, not a broadcast.

### 3. A share REFUSES when the circle's posture promised sealing and the pod is gone

**Context.** `buildCircleShareEnforcement` returns `null` without a podRoot — which is what a device looks
like after the person signs out mid-flow. The share then fell through to a plain `shared-ref` write and
returned `{ok:true}`, byte-identical to a sealed, granted share: no ACP grant, no key wrap, and the person
sharing was told it worked. A mid-flow sign-out was indistinguishable from never having had a pod.

**Decision.** Both cross-circle share ops refuse with `{ok:false, error:'seal-unavailable', posture}` when the
source circle's `storagePosture` is p2/p3 (the postures that promise client-side sealing) and the enforcement
is absent.

**Alternatives / why.** Refuse whenever enforcement is absent — rejected: it would break the deliberate
no-pod/in-memory mode, which is a supported configuration and the DEFAULT (p0). Return a `degraded: true`
flag and write anyway — rejected: the content would still be sitting in plaintext under a policy that
promised otherwise; a flag the shells might not render is not consent. Gate on whether a pod was *ever*
configured — rejected: that describes the device, and the promise belongs to the **circle**.

**Consequences.** The refusal is scoped to circles that made the promise, so p0/p1 are untouched (guarded by
a control test against over-reach). `storagePosture` becomes load-bearing at share time, not only at rest.

---

## 2026-07-27 — What per-circle addressing actually promises

**Status:** settled (design of record); not built. Relates to `PLAN-peer-connectivity.md` G12/G13.

**Context.** A member presents a different address in every circle, derived from a secret profile seed
(`deriveCircleSeed` → HKDF). The intent is that two circles cannot correlate the same person. Today those
addresses are derived, proven at join and stored on the roster — but **never used for routing**; every send
resolves to the member's global signing key, so a relay sees one identity across all their circles.

Fixing that requires the relay to accept several addresses for one device, and **every shape of that leaks
to the relay**. One socket carrying N addresses correlates them outright. N separate sockets do not — but a
device has exactly **one push token**, and the wake path must map *address → token*, so registering N
addresses writes N rows carrying the same token. A push token cannot be fragmented: the OS issues one per
device.

**Decision.** The promise is:

> **Your circles are unlinkable to everyone except the one relay you chose — and you can choose yourself.**

Concretely: unlinkable to other members, to anyone observing the wire, and to every relay you did not use.
The relay you do use can correlate your circle addresses and **can read nothing**.

*Corrected 2026-11-14 (Frits; see the entry "A circle link proof names the member"):* "unlinkable to other members"
holds per PERSONA, not per person. A member is listed in each circle under their persona's key, the same in every
circle that persona is in, so someone in two of your circles sees it is the same persona. Who wants two circles kept
apart uses a persona per each. Circles where members know each other only per circle are a later design (after the
alpha).

Because the relay correlates anyway, the cheap implementation is also the right one: **one socket carrying
several registered addresses**, not N connections.

**Alternatives considered.**
- *Per-circle opt-out of push* (no token ⇒ nothing to correlate) and *polling instead of push* — both trade
  wake for unlinkability, per circle, and both fit the existing per-circle policy pattern. **Parked**, not
  rejected: they add real complexity for a property the next option delivers outright.
- *Running your own relay / companion node* — **this is the real answer.** If the relay is yours, "the relay
  correlates" stops mattering, and the promise above becomes unconditional. It is already a planned
  direction (`NOTE-companion-node.md`), so the honest framing is that per-circle addressing is
  meaningfully private today and *fully* private once you host your own connection point.
- *Doing nothing* — rejected: the current state is worse than either, because the design implies a property
  the system does not have.

**Consequences.** Product copy must not claim unlinkability against the relay; it may claim it against
members, the wire and other relays, and it may point at self-hosting for the rest. The per-circle address
becomes load-bearing at the transport, so hold-forward, the push-token registry and the ForwardQueue all
multiply per (member × circle). Migration is dual-addressing with a webid fallback, dropped last — the
fallback is not only a safety net: members who joined before the address-proof work have no per-circle
address at all.

## NKN is the contact-to-contact transport; circles ride relays or pods (2026-07-28)

*Amended 2026-12-03, see "NKN per persona, switched on by the person; a contact chat may ride it".*

An NKN client *is* an address — per-circle addressing over NKN would mean one client per circle, with each
client's websocket set and fan-out, running on a phone. Rather than measure that cost, the decision is that
it is the wrong shape: **NKN reaches a person; a circle is reached through a relay or through its pod.**
The pod case is the built exception for relay-less circles: NKN carries the join handshake to the admin,
and the pod is the circle's connection point thereafter.

Cost, accepted: a peer whose only transport is NKN is reachable as a contact, not per-circle.
Consequences: `NknTransport.supportsAliases` stays `false` as a design fact, not a pending item; per-circle
addressing (G13) is a relay concern only.

## Relay diversity is an unlinkability strategy; registration must not defeat it (2026-07-28, Frits)

The G12/G13 promise conceded that *the relay you chose* can correlate your circles. Frits' sharpening:
that concession is **per relay** — someone whose circles ride different relays is unlinkable to every one
of them, because no single relay sees two of their addresses.

The design rule that follows: **a per-circle address is registered ONLY on relays that circle rides.**
Registering all addresses on every socket would hand each relay a linkage it could never observe on its
own — quietly converting a per-relay concession into a global one. The connection-points store
(`circlesFor(url)`) is the scoping source; a circle with no recorded point rides the deployment default
and registers there alone.


## An agent is owned by a KEY, and a circle's authority over it is scoped (2026-07-28, Frits)

Frits' proposal: *ownership is a secret key on the agent, given to it in order to control it — maybe
rotate it at handover. Or is joining a circle enough for the agent to follow instructions?*

Both, as two tiers — with one refinement that removes the leak surface: make it **asymmetric**. If the
agent held a shared secret, the agent would be the weakest link (anyone who reads its storage owns it),
and the secret cannot be shown to it without also being leakable by it. So:

1. **Owner = whoever signs with the agent's OWNER key.** The agent stores only the owner's PUBLIC key,
   stamped at provisioning; agent-wide control ops must arrive signed by it. "Giving the key to the
   agent" becomes "stamping a pubkey" — nothing on the agent to leak. This is what answers *who owns an
   agent that sits in no circle*: the key does, with no circle involved.
2. **Handover = rotation**: the old key signs a replace-owner instruction carrying the new pubkey, so
   the previous owner provably loses control.
3. **A circle gets SCOPED authority only** — its admins govern what the agent exposes *in that circle*,
   never agent-wide. Membership-as-full-control would let circle B's admins reach into circle A: the
   cross-circle authority leak the identity design exists to prevent.

Details: a per-agent owner keypair (not the reused identity key), so owning an agent does not advertise
the owner's global identity to every circle it joins; lost-key recovery is re-stamping with physical
access to where the agent runs (possession is root, as with any device). The registry's existing
`ownerFingerprint` is tier 1 — no new identity concept was needed. The agent trail's `via: 'owner'` now
has a definition: signed by the owner key.

## If another app version can get it anyway, it is not enforcement (2026-07-28, Frits)

*"Could someone with a different app version get what they want anyway? If so, we shouldn't act as if we
have power to enforce it."*

A UI that promises what a modified client can ignore produces false confidence, which is worse than an
honest "this is a convention". The rule is therefore: name client-side controls as conventions or
filters, and put the real gate where it holds regardless of the other side's client — the seal, the key,
the roster, the relay.

First consequences, both built:
- **Per-skill exposure is a discovery FILTER, not access control.** Hiding a skill removes it from the
  cards and catalogues others read and stops nothing; someone who knows the skill id can still dispatch.
  What refuses an unauthorised call is the grant/token check. Hiding therefore also does **not** revoke:
  a hidden skill keeps its grant on the card, because telling someone they had revoked something they
  had not would be the same lie in the other direction.
- **C13's fast rung stays unilateral.** Adding a contact is a note in my own address book; *reachability*
  is the other side's to govern, because that is enforceable on their device.

## A conversation is a projection the reader narrows — chat included (2026-07-28, Frits)

The long-open product call ("does a conversation mean only `chat-message`, or chat + tasks + questions?")
is answered by neither option: *"everything should be filterable, even chat itself — in case you have an
automated agents chat and you are not interested in their interactions."*

So the conversation is not a fixed set of kinds decided once; it is a **projection the reader narrows**,
and `chat-message` is itself one of the filterable kinds.

His example forces a second axis. "Agent chatter I don't want to read" cannot be expressed as a kind
filter — those rows are the same kind and differ only by **who wrote them**. Hence:
- **kinds** — what the row is (chat / tasks / questions / offers …);
- **authors** — people vs agents (and the inverse, for auditing what the agents said).

The circle's own `conversationKinds` remains the **ceiling**: a reader narrows within it, never past it,
so "what this circle is" stays an admin question while "what I want to read" stays the reader's. The
filter is device-local and never fanned — a filter that told the circle what you skip would be a new
disclosure. Two guarantees keep it from eating the conversation: the last remaining kind cannot be
switched off, and an actor that cannot be resolved counts as a person (a roster hiccup must never make
people disappear).

## Retention exposes ONE control, because the other two would be dishonest (2026-07-28)

Retention is per-kind underneath (`short` plumbing · `chat` · `audit`). The **setting** offers only the
chat window (7/14/30/90 days, default 14).

Why not three controls: plumbing retention is an implementation detail nobody should have to reason
about, and an "audit window" control would **promise a deletion it does not perform** — audit entries
(governance, reports, the agent trail) compact into a counted summary rather than disappearing, because
a trail that quietly forgets looks complete. One number therefore governs all three honestly: chat takes
the choice, plumbing follows it (never longer than the conversation it describes), and audit uses it as
the *detail* window. The user-facing note says exactly that, since "older messages are removed" alone
would be untrue about decisions and reports.

## Naming: no "canopy" identifiers anywhere; backwards compatibility is not required pre-launch (2026-07-28, Frits)

Product and platform naming in code, comments, labels, schemes, storage keys, namespaces and
key-derivation inputs is **onderling**. Nothing is live — no external users, no data worth migrating —
so the rename landed as a **clean break**: no dual-write windows, no legacy read-fallbacks, no
deprecated aliases, since those are dead weight that reads as caution while hiding which path is real.

This included inputs that would otherwise be frozen forever (HKDF/PRF salts, export info strings): they
are hashed and never displayed, but renaming them re-derives every per-circle address and orphans
sealed data. Accepted, because pre-launch is exactly when that is cheap.

**The no-backwards-compatibility licence is dated: it expires 2026-07-31**, after which breaking a
persisted or wire format needs an explicit decision again. A standing "compat doesn't matter" would
quietly outlive the condition that made it true.

## The push-token concession: its escape is the companion, and the UI owes the user the trade (2026-07-29)

Per-circle addressing registers several addresses on one socket, so a relay has no addressing reason to
think they are one person. Push notifications reintroduce exactly that: a device gets **one** push token
from the OS, and waking it for any of those addresses means registering the same token under each
(`PushTokenRegistry` is keyed by address; the relay writes one row per address the socket owns). Group by
token and the circles fall out as one device — one person.

You cannot fragment a push token, so this is not an implementation gap to close later:

> **G13 cannot deliver unlinkability against a relay you are connected to, while push notifications are
> enabled on that device.**

**The escape is the companion node, not a cleverer protocol.** The concession is *"the relay you chose can
correlate your circles"* — so the answer is that the relay is **yours**: a user-hostable node
(`plans/NOTE-companion-node.md`) makes the one party who can correlate the same party who already knows
everything. That is a hosting decision, not a cryptographic one, and it is why self-hosting sits in the
promise as the real answer rather than as a footnote. Relay diversity (2026-07-28) is the weaker version
available to someone who does not self-host: split circles across relays and no single one sees two.

*Amended 2026-12-22:* "the companion" here is your always-on device as defined on 2026-11-10 (architecture.md, the
Surfaces home), not the companion-node app, which is being retired. The escape stands: the relay you run yourself is
the only one that can link your circles.

**What the UI owes the user.** Because the trade is *made by turning notifications on*, it has to be
visible where that choice is made — on mobile, where push actually exists:

- enabling notifications is the moment the relay gains the ability to link that device's circles, and the
  surface must say so, in the same breath as the benefit, the way the address-fallback offer states its
  cost;
- it must not be buried in a privacy page the user reaches later, and it must not be framed as a warning
  that discourages a normal choice — most people should probably turn notifications on;
- it must say what is NOT learned (no content, no circle names, no roster), because a bare "this affects
  your privacy" invites people to imagine something worse than the truth;
- and it should name the escape rather than leaving a dead end: a relay you host yourself, or circles
  spread across relays.

A privacy property the user cannot see themselves trading away is not a property they can act on.

---

## 2026-07-29 — four calls the evaluation walks forced

The S2/S3/S4 walks each ended at a question that code could not answer, because either answer was
defensible. All four were put to Frits together and settled in one sitting; each closed off alternatives,
which is why they are here rather than in a commit message.

### 1 · The delivery ladder admits doubt, and never claims arrival

**Only `maybe-received` gets wired. A positive transport ack is never reported to the UI.**

The ladder declares seven states; the send path produced five, and the two missing ones were exactly the
two that carry uncertainty. So the app said *"sent"* both for "their phone took it" and for "we never
heard anything back" — the over-claim the vocabulary exists to prevent (S2/J-D2).

Wiring the acks naively would have broken a second promise. A device acknowledges a message whatever its
owner's receipt setting says, so a peer with receipts **off** would settle at `reached-device` while an
offline peer stayed at `sent`. No string would announce the setting; the *shape of the ladder* would
(S2/J-D5). The two journeys pull against each other and cannot both be satisfied by adding rungs.

The call keeps the privacy property and fixes the honesty one: report the **downgrade** (we asked, heard
nothing, sent anyway) and never the confirmation. `reached-device` stays in the vocabulary as a state
nothing produces — listed as a dated gap in the producer guard, so it cannot be mistaken for an oversight.

What it costs: a sender never learns from the ladder that a message actually arrived. `stored` still
exists, and still arrives — but only from a peer who chose to send receipts. That is the honest position:
the only positive evidence we have is evidence somebody chose to give us.

**Addition, 2026-11-26: a relay's give-up never moves the ladder.** A relay that drops a message it held (its
time limit, a cap, or the over-rate resends running out) reports it to the sender, and the app used to answer with
`failed`. But that report is the relay's word, not this device's knowledge: the message may have reached the other
side some other way, and `failed` under-claims exactly as `sent` over-claimed. So the relay's report never changes the
delivery state. The bubble keeps the rung it had and gets a retry hint beside it, a side fact on the delivery map
(`relayGaveUpOf`). It is not a rung, not a reason, never synced and not logged: it is this device's own view. Both
shells paint it from the one shared presentation (`deliveryPresentation`). The box has no bubble, so it only logs the
report. A later real receipt moves the bubble on and clears the hint. A retry re-sends under the SAME message id, so
a receiver that already has the message keeps one copy. `failed` stays for what this device itself knows: its own
hold queue let the message go.

**Addition, 2026-12-29 (Frits, 2026-12-28 and 2026-12-29): how far a line got is a mark, in the grey of the line.**
Under my own line the rung is a small text mark: a clock while it is still here (or waits and goes by itself), one
tick once it left, two ticks once their app has it. Two ticks say exactly what "Their app has it" says, never that it
was read: there is no third mark and the ticks never take a colour, so nobody reads "blue = read" into them. The words
are always the screen reader's label, the pointer's title, and come back in the line after a tap. A mark alone only
where nothing is asked of the person: a failure, a line that cannot be delivered, a relay's give-up and a hold that
waits on the person keep their words in view, and a failed line's tap stays the retry. One table decides it for both
shells (`DELIVERY_PRESENTATION`, `deliveryPresentation` in `apps/basis/src/v2/deliverySettings.js`).

### 2 · Reachability-on-this-circle is answered ABOVE the send path

An NKN-only member of a relay circle dropped out silently: a relay reports it can reach anyone, so the
send was attempted there, failed, and landed in a generic offline hold (S4/J-CS7).

**The fan-out answers it, not routing.** The fan-out already holds the roster, so it marks a recipient
unreachable-on-this-circle and never calls `sendTo` for them. Routing stays circle-blind and keeps its one
job — pick the best transport for a person — which is what the circle-scope design was written to protect.

The cost is accepted knowingly: two places now decide reachability, and they must not drift. The
alternative (passing a member→transport map down with the scope) would have put roster knowledge inside
routing, which is the coupling the scope exists to avoid.

### 3 · The conversation-kinds list is the truth; `features.chat` derives from it

`features.chat` and `conversationKinds` were two vocabularies for one fact — the wizard wrote the first,
the conversation read the second, and neither reached storage (S3/J-CW2, J-CW3).

**`conversationKinds` is authoritative.** Whether a circle has chat is whether `chat-message` is in its
list; `features.chat` becomes a derived view, not a second source. One list, one place, and the
duplicate-vocabulary trap that `shared-vocabularies.md` exists to prevent is closed rather than
documented.

This changes what "turn chat off" means in the wizard: it removes a kind from the conversation rather than
flipping a feature. That is the more accurate description of what actually happens to the conversation.

### 4 · A template switch re-fills what the user never touched

Picking `buurt` and then switching to `vriendenkring` moved nothing but the label — ten axes kept the
first template's values, because the merge rule could not tell "the user chose this" from "the first
template chose this" (S3/J-CW1).

**Track provenance.** Remember which axes the user actually touched; a kind switch re-fills the rest from
the new template. This makes the wizard's own promise true — a template is a starting point, not a track —
and it makes picking the wrong kind first recoverable.

A switch now visibly moves things, which is the point, and should be said out loud in the UI rather than
happening quietly.

### 3a · `SETTING_KINDS` gains `multi`, and why that does not break the freeze

Building decision 3's surface needed a control the manifest could not express: a set of options where any
number may be on. `SETTING_KINDS` is described in `validate.js` as a **frozen allow-list**, so extending it
deserves stating.

The freeze is mechanical rather than a policy. Its stated reason is that "the wizard/form renderer picks a
control per kind" — i.e. the list is closed so that nothing can be *declared* without something able to
*render* it. Renderers for `multi` landed in both shells in the same commit, so the property the freeze
protects is intact.

One thing `multi` does differently, and it is the interesting half: it names its option source
(`optionsFrom`) instead of listing options (`of`). The conversation-kinds axis is driven by the entry-kind
registry, and a list frozen into a manifest drifts the moment that registry gains a member. The validator
**refuses** both a `multi` with no source and a `multi` that supplies `of` — making the drift
unrepresentable rather than merely discouraged.

---

## 2026-07-30 — Two token kinds, and only two: role tokens for authority, mandate tokens for acting on behalf

**Status:** settled (design); first implementation target chosen, not yet built. Sits on the settled
2026-07-18 substrate — roles are capability bundles that materialize signed cap-tokens on grant
(`RoleBundle` / `RoleGrantManager`), with `PolicyEngine` as the single enforcement point.
Role-token half reversed 2026-12-25 by "The trust route: roles hand out no tokens (Frits decided)"; the mandate half
stands.

**Context:** with a capability-token substrate in place, the open question was *which* operations carry a
token. Left unanswered, every new operation re-argues it, and the answer drifts per surface. The decision
was taken on 2026-07-30 and until now lived only in a private design document (the ops · flows · nav
design), which two later documents already leaned on — precisely the drift
[`conventions/decision-log.md`](./conventions/decision-log.md) exists to prevent.

**Decision:** exactly two kinds of token, each with a reason to exist.

- **Role tokens** gate the few operations that assert **authority beyond membership** — evict a member,
  rotate a key, change policy, change the rules. Standing, held for as long as the role is held.
- **Mandate tokens** gate anything an agent does **on someone's behalf**. Task-scoped and inherently
  expiring — the task ends, the mandate ends. (Code term *mandate*, UI term *entrust* / NL *toevertrouwen*
  — 2026-07-18.)
- **Ordinary posting needs neither.** Membership plus the seal already establish entitlement: to post into
  a circle you must be able to seal to it, and the roster already says who that is. A token there would
  restate what the seal proves.

Enforcement runs **on the device that owns the state** — the admin's device for authority verbs, the
producer's device for content — never in the caller's UI, per
[`conventions/enforceability.md`](./conventions/enforceability.md).

**Alternatives / why:** over *"every operation carries a token, with membership issuing a baseline token at
join"* — uniform, and every action would carry the same auditable shape. Rejected on two counts. It makes
ordinary conversation **ceremonial**: sending a message would mint, present and check a credential to
re-derive a fact the seal already carries. And a token that is **always present stops carrying
information** — if everything is token-gated, the token no longer marks the operations that deserve a
second look, and the audit trail it was supposed to produce says only that people were members.

**Consequences:** the "may admit new members" grant is the same shape as evict/rotate/policy/rules — a
capability in a bundle, not a mechanism of its own. The **first implementation target is one
mandate-gated operation**, not a role-gated one: the journey that needs it exercises an *expired* grant
being refused, and expiry is inherent to a mandate while a role token is standing — so the mandate path
exercises issue, present, check **and** expire, where the role path would exercise only the first three.

---

## The push-token concession is ACCEPTED and stated in the product, not engineered around (2026-07-31, Frits)

The 2026-07-29 entry above established the concession — one device, one OS push token, so a relay you are
connected to can group N per-circle addresses as one person once notifications are on. The remaining call
was what to *do* about it, and it was blocking a verification session.

**Decision: accept it, bound it, and say it plainly.** Per-circle addressing still hides your circles from
**each other** and from every relay you do **not** use, so the concession is bounded to the relay you chose
— that is the honest sentence, and it is the one the product should carry. Notifications stay **on by
default**, and the settings surface where they are enabled says that the relay you use can tell your
circles apart.

**Rejected, with reasons:**

- *Notifications off by default.* Most people never change a default, so most people would silently get no
  notifications — a failure of its own, and a worse one than the linkage it avoids.
- *Per-circle push tokens.* Expensive to build, and the OS may defeat it anyway; a mitigation that may not
  hold is worse than a stated limit, because it invites a claim we cannot support.

**The honest limit is pinned as a test rather than as prose** (`perCircleAddressingConcession`), so it
cannot drift away from what the code actually does. That is the same pattern as the other privacy claims:
the claim is the journey, the guard is the test.

---

## A wake notification carries NOTHING but the fact of a wake (2026-07-31, Frits)

The offline-delivery ladder ends in an OS push, and the question was what that push may say. The candidate
payloads were `hint:'message-pending'` and a bare `{wake:true}`.

**Decision: bare.** A wake tells the device to come and look; it does not say what it would find. The
`hint` field looks harmless because it carries no content, but it tells the push provider — Google or
Apple, outside anything we control — that a *message* is waiting, and doing that on every delivery leaks a
communication-pattern trace about a person to a third party who is not part of the conversation. The
functional gain is nil: the app has to open the connection and look either way.

**Consequences:** the wake is a doorbell, not an envelope. Anything that wants richer local notification
copy must derive it **after** waking, from what the device already holds — never from the push payload.
Timing remains the residual channel, and is addressed separately by throttling and digests rather than by
the payload.

**Status:** settled and built (2026-12-26). Every wake sends `CONTENTLESS_WAKE` = `{ wake: true }`
(`packages/relay/src/push/wakePayload.js`): the relay's offline wake and the companion inbox's wake. The payload check
refuses any other key; the fitness test `apps/basis/test/fitness/wakeCarriesNothing.test.js` pins the shape and that
no sender writes a wake payload of its own. No receiver read the old `hint`.

---

## Pods are SELF-HOSTED (Community Solid Server), not a hosted provider (2026-07-31, Frits — ratified)

Long-standing in practice, never written down: development, the hardware walks and the pod-backed circle
journeys all ran against a self-hosted CSS pod with WAC. The alternative was a hosted provider (Inrupt,
ACP).

**Decision: ratify what practice already chose.** Self-hosting keeps the pod on infrastructure the
deployment controls, which is what invariant 7 asks for — sensitive data does not move onto an untrusted
host. It also keeps the access-control model as WAC, which the storage layout and the grants work already
assume.

**Superseded in part, 2026-08-27:** the access-control model is ACP, and only ACP — see that entry. Self-hosting on
Community Solid Server stands; a pod hosted for Onderling is served with CSS's ACP configuration.

**Recorded rather than decided:** this entry exists because the choice was made by doing, and an unwritten
choice is one that gets silently re-opened. Revisit only if hosting a pod becomes the thing standing
between a real neighbourhood and using this.

---

## An envelope carries the FULL signing key, not a key id (2026-08-02, Frits)

Boundary-authentication decision 1 made every envelope carry the key its signature must verify against
(`_signedBy`), so that `_from` can be a routing hint that nothing trusts. The remaining choice was what
that field holds.

**Decision: the full public key.** Measured cost is 58 bytes — a minimal encrypted message goes from 404
to 462.

**Why not a key id.** A key id is smaller, but it needs somewhere to resolve ids into keys, and **a
resolver is an observer**: whoever answers "which key is this?" learns who is asking about whom. That is
precisely the linkage per-circle addressing exists to prevent, so the saving would be paid for in the
currency this project is trying not to spend. A key id also cannot serve genuine first contact — an
unresolvable id is an unverifiable envelope, where a carried key needs nothing but itself.

**Consequences:** verification is self-contained. Nothing has to be looked up, fetched, or cached to check
that a message is genuinely from the key it claims — which is what lets the authorize step be a separate,
injectable decision rather than a lookup entangled with verification.

**Revisit when:** high-frequency small envelopes appear (presence beats, telemetry), where 58 bytes stops
being noise. The choice is isolated in two functions in `senderKey.js` and the lookup path is already
threaded, so changing it is small.

---

## A circle address and a circle signing key are ONE derivation (2026-08-02, Frits)

`deriveCircleAddress(profileSeed, circleId)` returns a public key, and in a circle that key is both **where
you are reached** and **what verifies your signatures**. `circleAddress.js` has asserted this since it was
written; this entry ratifies it rather than leaving it as an assumption the design leans on.

**Decision: one derivation.** Routing and verification are the same fact. Knowing where to reach someone in
a circle means already holding the key that verifies them — no directory to consult, no key distribution
step, nothing to fetch before you can check a signature.

**Why not two.** The benefit of separating them is rotating one without disturbing the other, and two
earlier decisions already cover that ground. *Re-prove in place* made re-announce, adding a device and key
rotation a single operation, so rotation does not need the separation. And *per-device keys under one
identity* resolves a member to a SET of addresses, having explicitly rejected the shape where devices share
one address (delivery becomes ambiguous, revocation all-or-nothing) — which is the shape two derivations
pulls back toward.

### The consequence: `_signedBy` is redundant on circle traffic, on purpose

Because the address is the key, the `_signedBy` field that boundary-authentication decision 1 puts on every
envelope **repeats `_from`** for circle traffic. Two names for one value, 58 bytes apiece.

**This is kept deliberately, and it is worth understanding why**, because "remove the redundant field" is an
obvious-looking cleanup that would quietly reintroduce a defect:

- **Deriving the verification key FROM the address ties the two namespaces together.** That equivalence
  holds for per-circle addressing and is **already false elsewhere** — a canonical identity on a mesh
  transport has an address that is not its key. Code that reads the key out of `_from` would be correct on
  one path and wrong on another, which is the worst shape a security check can have.
- **The whole point of decision 1 is that `_from` is a routing hint nothing trusts.** Reading the
  verification key out of the field we just finished refusing to trust would undo the inversion while
  looking like a simplification.
- **The redundancy is where the check lives.** Two independent statements of the same fact can disagree,
  and a disagreement is exactly what we want to catch — a single field can only be believed.

So: the bytes buy the property that verification never depends on what the routing layer claims. If this
ever needs to change, the field is resolved in one place (`senderKey.js`), not read inline anywhere.

**What would reopen this:** answering L2 the other way later. If addresses and signing keys ever become two
derivations, `_signedBy` stops being redundant and starts carrying information `_from` does not have — the
field is already correct for that world, which is the other reason it was not collapsed.

---

## Membership authorization lives in the APP, and its absence is loud (2026-08-02, Frits)

Boundary-authentication decision 1 verifies an envelope against the key it carries and then **authorizes**
that key against a roster. Authorization needs to know who is in a circle, and invariant 5 says concrete
membership knowledge does not belong in `packages/core`.

**Decision: the kernel holds a port, the app holds the implementation** — which is what was built, so this
ratifies it. A fitness test asserts that no membership word appears as an identifier anywhere in
`packages/core`.

**The question that was actually open** was whether the implementation should move down into a substrate
package, so that anything built on the published SDK inherits it rather than reimplementing it. **Not yet:**
the substrate has no membership concept either, so pushing it down recreates the same invariant-5 problem
one floor lower. Revisit when SDK publishing lands and there is a third-party consumer to protect.

**Because we chose that, the absence had to stop being silent.** An agent with no authorizer installed
verifies that a message is genuinely signed by the key it carries — and then accepts it from anyone. That is
reasonable for a test rig or a single-peer tool and serious for an app with circles, and nothing
distinguished the two. `SecurityLayer` now **warns once, naming the fix**, and keeps a count
(`senderAuthorizationsByAbsence`): a counter survives a lost console, a warning survives an unread counter.

**One constraint that survives either answer, and explains a limitation elsewhere:** the port is
**synchronous**, because the receive path is. An authorizer cannot do I/O; it answers from state already in
memory. That is why the roster has to be assembled ahead of time — and why assembling it as a side effect of
opening a screen is a real gap rather than a detail.

*Amended 2026-11-10 (Frits, "ok", in the review of the July–September decisions):* **a circle address whose roster
this device has not read is REFUSED, never allowed.** The old rule (refuse only where a roster IS known, never on the
strength of not knowing) admitted any well-signed sender into a circle this device had not read yet, counted and
warned; it is reversed. Because the port is synchronous and a roster can be behind, the port gains a THIRD answer
beside allow and refuse: `stale`, carrying an opaque bucket the kernel never reads (`staleSender`; the kernel stays
circle-blind). The secure agent PARKS a stale envelope per bucket, signature verified but not delivered (no handler,
no acknowledgement, no receipt), at most 64 per bucket for at most 60 s (internal parameters), the oldest dropped first
and counted. The app answers `stale` for a circle address with no roster read and for a sender not on the roster that
was read, reads that circle's roster again, and the parked envelopes are judged ONCE more: accepted ones are delivered
in arrival order, the rest are dropped and counted, nothing is parked twice. Every circle-identity install reads that
circle's roster, and the boot primer reads rosters before it installs identities.
*Amended 2026-11-12 (Fable, keeping the decision; the fast start):* every install still reads its circle's roster, but
the reads run in turn, not all at once: one at a time, giving the thread back between them, the circle on screen first;
a held message moves its circle first (its read starts at once). Nothing is let in unchecked.

---

## A member is present on ANY of a circle's connection points, not all (2026-08-02, Frits)

A circle may have several connection points (relays). The sender-side half was decided on 2026-07-31: a
sender uses **the fewest points that achieve delivery** — try where the recipient is known reachable, fall
back sequentially, stay sticky, back off from what keeps failing. Not "race them all", because *trying* a
point reveals you to it.

**Decision: a member must be present on at least ONE point, and may be on several by choice.**

**Why not "all".** Requiring every member on every point makes delivery deterministic, and pays for it in
exactly the currency the sender-side answer was protecting: every relay would then see every member of the
circle, so adding a point would tax every member's privacy and every member's device (N open connections,
on phones). It also defeats a reason to have several operators at all.

**What it commits us to.** Delivery is best-effort across points. "I could not reach them" becomes a real
outcome the interface has to be able to state — the same honesty requirement as the delivery-state ladder,
not a new one.

**Resilience is a member's choice, not a circle-wide tax.** Someone who wants to survive their relay going
down joins a second point. They do not impose that cost on everyone else.

**Consequence for invites:** an invite carries the connection point(s) **the sharer is on**, and it is fine
that this is not exhaustive — a joiner learns more as they meet more members. Under "all" an incomplete
invite would have been a defect; under "any" it is the honest thing to send.

---

## 2026-08-06 — The seal-scope (D2) gate covers EVERY out-of-audience share; cross-circle sharing re-seals a COPY, never re-wraps the group key

**Status:** decided (Frits 2026-08-06). The out-of-circle *person* door is already bound (`assertScopedScheme`
at `apps/basis/src/v2/circleShareEnforcement.js:188`, guard `G-P1` passing); the circle→circle *canonical*
door + the copy-path fallback are the open work.

**Context:** group-key-sealed circle content is readable by anyone holding the circle key. Sharing OUT of the
circle must never hand out that key — it must re-seal a COPY under a scoped scheme (`pairwise` /
`per-resource-CEK`) for the specific recipient. The D2 gate (`assertScopedScheme`, `packages/pod-client/src/
sealing/scopedSchemes.js`) enforces exactly this on the out-of-circle person share (`onShareToPublishedKey`).
But the circle→circle canonical share (`onShareCanonical`) re-wraps the group key to *another circle's roster*
WITHOUT the gate, on the reasoning "in-circle re-wraps are not audience extension" — which silently hands
circle B the key to all of circle A's history and retained versions.

**Decision (Frits):**
1. **Cross-circle sharing follows the same procedure as sharing to one person: a re-sealed COPY, not a
   group-key re-wrap.** The circle→circle canonical door must route through the copy/re-seal path (scoped
   scheme) and be covered by the D2 gate. Handing another whole circle the combination is the same leak as
   handing one person the combination. **Distinction to preserve:** a *same-circle* roster grant (adding a
   member to their OWN circle) is NOT audience extension and stays a re-wrap; only a *cross-circle* share is
   gated/copied.
2. **A group-key circle's out-of-circle share FALLS BACK to the copy path, not a hard error.** Today it
   throws `share-grant-failed`; instead it should transparently make the re-sealed copy. The UI should make
   clear that sharing OUTSIDE a circle differs from sharing inside it.

**Consequences:** the D2 gate becomes a *router*, not only a refusal — group-key content leaving its audience
→ re-seal copy; already-scoped content → in-place grant. `G-P1` gains a twin for the canonical door.

**Reverse it by:** this is the security posture; reverting reopens the cross-circle group-key leak. The
mechanical revert is dropping the canonical-door gate + restoring the hard error, but do not without a
replacement.

## 2026-08-16 — ONE decision table; the settings-change default is the LIVED any-admin (Frits — ratified)

**Context.** The 2026-07-25 governance design gave every governed action a decision-class
(`any-admin | admin-quorum | member-vote`), with `changePolicy` recorded as defaulting to
`admin-quorum`. In the shipped product, though, a separate `consensusRequired` boolean (default
off) gated whether a settings save routed through governance at all — so the lived default was a
DIRECT admin save, and the recorded `admin-quorum` default never actually bound. Two vocabularies
answered one question, and the answer on paper was not the answer in the product.

**Decision.**
1. **`DECISION_KINDS` is the one declared table**: every governed decision kind maps to the
   governance action whose policy class decides it — the four actions themselves, plus
   `settings-change → changePolicy` and `report-ban` / `fork-resolution → removeMember`. A new
   governed thing gets a ROW here; a bespoke boolean or an ad-hoc admin check beside the table is
   a defect. `requiredClassFor` and `settingsChangeNeedsProposal` are the two lookups every gate
   consults.
2. **`consensusRequired` is retired from the policy shape.** A stored `true` lifts to
   `changePolicy: 'admin-quorum'` at normalize (an explicit class wins); the create-wizard's
   "decide together?" axis remains as template vocabulary and COMPILES to the class at the policy
   boundary. Both shells' consensus toggle became the three-way who-decides picker, which writes
   the table.
3. **The default `changePolicy` is `'any-admin'` — the lived default — amending the 07-25
   record's aspirational `admin-quorum`.** No existing circle's behaviour changes; a circle opts
   INTO quorum or a member vote through the picker, exactly as it used to opt into consensus. The
   single-admin quorum degeneracy (one admin IS the majority → direct save) lives inside the one
   gate.

**Alternatives / why.** Keeping the boolean beside the class map — rejected: two vocabularies for
one question is precisely the drift class this log keeps recording. Adopting the paper default
(`admin-quorum`) — rejected: it would silently convert every multi-admin circle's settings saves
into proposals, a behaviour change no one chose.

**Reverse it by:** re-adding the boolean and its gate reads (the mechanical revert), or flipping
the default back — but flip it as a conscious migration, because by then circles will have chosen
classes through the picker.

---

## 2026-08-18 — Per-circle addressing: what is now BUILT (amends the 2026-07-27 entry)

**Status:** settled; the mechanism is built. Amends "What per-circle addressing actually promises"
(2026-07-27), whose status line — *"design of record; not built"* — is now out of date and was
understating the system when read fresh.

**What changed.** That entry said the per-circle addresses were "derived, proven at join and stored
on the roster — but **never used for routing**". Since then the routing half landed:

- `Transport.addAddress` + replay-on-reconnect (the alias mechanism), and its production caller,
  which registers this device's per-circle addresses on a relay socket.
- A member's per-circle address is **bound to their identity key** on the roster read, so a peer can
  seal to it; without that binding, routing to a per-circle address fails at the transport.
- Circle traffic is **signed with the per-circle identity**, and the receive side actively refuses
  canonically-signed sends into a circle — a member's own global key is not accepted as a circle
  author. Unlinkability is enforced by refusing to hear the linkable thing, not merely by not
  sending it.

**The relay-diversity rule (2026-07-28) is part of the promise, not an optimisation.** A per-circle
address is registered **only on relays that circle actually rides**. The G13 concession — "the relay
you chose can correlate your circles" — is therefore **per relay**: someone whose circles ride
different relays is unlinkable to each of them, because no single relay ever sees two of their
addresses. Registering every address on every relay would hand each relay a linkage it could not
otherwise observe, and would silently convert a per-relay concession into a global one.

**The promise is unchanged** — *your circles are unlinkable to everyone except the one relay you
chose, and you can choose yourself* — but it is now a description of behaviour rather than of intent.

**The two honest leaks that remain, unchanged and still open:**
1. **One push token per device.** The wake path maps address → token, so registering N addresses
   writes N rows carrying the same token. Parked mitigations (per-circle push opt-out; polling
   instead of push) trade wake for unlinkability and fit the existing per-circle policy pattern.
2. **Addressed traffic uses the GLOBAL identity.** DM, RPC and presence are signed by the global
   chat key by design, so a direct message is the one act that is not per-circle-scoped. Anyone
   relying on per-circle unlinkability should know that messaging someone directly steps outside
   it. (Noticed 2026-08-18 while answering how a DM from a circle relates to a direct contact.)

---

## 2026-08-19 — A connection belongs to the person, not to the device that paired it; the companion is a device of yours (Frits)

*Recorded 2026-11-12: decided in a session on 2026-08-19 and written into `docs/architecture.md` the next day, but never
entered here.*

Two rulings. **A connection is a property of the person**, not of the device it was paired on: grants and revocations
are entries on the device log's grants lane, the active-grant set is a projection folded from them (never a second
store), so revocation survives a restart and restore carries it; the person's own devices exchange the lane live, so a
revoke made on the phone reaches the laptop's door — "unpairing the kitchen tablet on your phone must not leave your
laptop still admitting it", and a revoke that waits for a reboot is not a revoke. The trust base is add-a-device
enrolment (only an enrolled, unrevoked device's statements count) and revoke wins. Telling the view to drop is a
convenience, never the gate. **The companion is a device of yours**, enrolled with add-a-device like any other; the
blind holder for a host you do not own (a rented server) is parked as a variant. Where it runs today:
`docs/architecture.md`, the Surfaces home ("A connection belongs to the person").

## 2026-08-27 — Pod access control is ACP, and only ACP: no WAC path (Frits)

*Recorded 2026-11-12: decided 2026-08-27 and written only into `docs/architecture.md` (which gave the date as
2026-08-26), never here, so the 2026-07-31 entry's "WAC" stood unchallenged in this file.*

Frits: "ACP is the way to go, no compatibility with older methods." A circle grants a member read access by writing
a Solid Access Control Resource (`<container>/.acr`) directly. WAC honours a different resource (`.acl`), and on a
WAC-served pod the `.acr` write succeeds as an ordinary file and grants nothing: members cannot read their own circle.
It fails closed, and the writer now refuses out loud when a container advertises a WAC control resource. So a pod
hosted for Onderling must be served with an ACP configuration (CSS: `@css:config/file-acp.json`), a provisioning
choice. **There is deliberately no WAC compatibility path:** two access models would mean two implementations of
every grant, revoke and rotation, each able to drift. Supersedes the access-model sentence of 2026-07-31 (self-hosted
CSS stands). Kept honest by `apps/basis/test/circlePod2Pod.css.test.js`, which needs an ACP server and fails on WAC.

## 2026-09-03 — A thread is keyed by IDENTITY, and one person may not present as several (Frits)

**Status:** settled and built (both shells).

A person reaches you from whichever address the route used — their canonical one, or the per-circle
address a circle gives them. Every surface that names a PERSON — a DM thread, a contact row, the
sender of a circle message — used to key on the address the message happened to arrive at. So the same
member of the same circle, answering twice over two routes, became two contact rows, two threads, and
two apparent people. Found on a phone, replying twice to the same noticeboard post.

**The rule.** Threads and senders are keyed by identity. And the reason is not tidiness:

> If you look like one person from your data, we are not going to let you artificially look like
> multiple people. If someone really wants to hide their shared id behind different personas, then
> those personas need different webIDs too.

Presenting one person as several is a misrepresentation the app should not manufacture, so the app
resolves the addresses it *already knows* belong together and shows one person. The legitimate need
behind "I want to be two people here" is met at the identity layer — a separate webid, a separate
person in the data — not by letting one identity fragment itself across transport addresses.

**What this does NOT change.** Per-circle unlinkability is untouched. The linkage lives exactly where
it already lived: device-local, in the secure agent's own alias map (`sa.resolver`), never derived on
the wire and never read from a shareable MemberMap — *"the RESOLUTION of an address to a person is not
portable"*. Other people's devices, and relays, learn nothing new. What changed is only that a surface
on THIS device may now ask this device what it already knows.

**How it is built.** `realAgent.identityOfAddress(addr)` exposes the existing resolver; the inbound DM
doors take it as a seam and emit the person alongside the route; the circle stream indexes every
identifier a member can prove (`circleAddressSetOf` + pubKey + stableId) rather than the first address
recorded. An unresolvable address still keys on itself — a stranger is a stranger, not an error.

---

## 2026-09-25 — A key that forks loses its standing from the fork onward, not retroactively

**Context.** Every member's circle statements form a signed chain; two statements off the same parent are a
self-verifying fork — almost always a stolen key (a thief signing beside the owner), sometimes a malicious build.
The roster fold used to discount EVERYTHING a forking author had ever signed. Since any admin may admit (the same
day's change to admission authority), that reached every admin: a key stolen in September took down, on every
device, every member its owner had admitted in March.

**Decision (Frits).** From the fork onward. The author is removed at the fork's causal depth — founder or not,
member and admin rank alike, deny-wins over anything concurrent — and nothing they sign from there counts. What
they signed before the fork stands: the people they admitted stay. If the removal empties the admin set, the
caretaker rule hands over exactly as for a departure.

**What it does not cover.** A thief who does NOT fork (signs only on a stolen device while the owner is silent) is
not caught by this rule; revocation is the answer there, as it always was. Who is TOLD about a fork is a separate,
open question (the person, the admins, the group).

**Where.** `packages/core/src/security/rosterFold.js` (`equivocators` returns the fork siblings; `forkAt` / the
removal in the depth loop); spec in `test/rosterFold.test.js`.

## 2026-10-22 — The household bot reads several items in one sentence with the MODEL, not a deterministic rule (Frits)

A member wrote "balkondeur isoleren, gangdeur isoleren" and got ONE chore; the proposal was a deterministic split on
comma / "en" / newline. Frits: no — people also say "add doing dishes to the tasks list, except for the plates", and a
rule cannot read that. The reading of a sentence stays with the bounded model reader (multi-item is a fixture case of
the language pipeline). What the bot owes instead: the reply lists exactly what was made, every time; a correction
("those are two chores") is understood as "split this", never as a remove; when the model is unavailable the bot says it
cannot read several items right now rather than guessing. Ledger: L413. Already decided by Frits on 2026-10-18 (commit b62b3d22b removed the comma split: "what is one item is the model's call"); this entry records it in words. Reply shape since 64b354b2a: "2 toegevoegd aan Klusjes: … en …".

## 2026-10-23 — One agent per person: two in-process agents with one gate truth, the host key as the one token issuer, every op declares its visibility (Frits)

Basis ran five agents in one process (basis, household bot, pinboard, …), each with its own trust and token story;
`docs/architecture.md` never described that (one agent per person, one `PolicyEngine`, one store per circle; PR #832
wrote the invariant down). Frits decided on Fable's recommendation (`plans/notes/NOTE-one-agent-target-2026-10-23.md`
§3, §6): (a) TWO agents remain for now — the peer façade and the host — but with ONE gate truth: one trust registry
(`cc-host-trust:`), one revocation resolver over agents, task grants, bot tokens and the grants lane, on both engines;
reach structural first, gated the same everywhere. (b) The HOST key is the one issuer of every capability token
(role, mandate, bot); tokens minted by any other in-process key stop working — an alpha reset, no migration.
(c) A manifest op without a declared `visibility` fails `manifestConformance`: the surface the security self-review
audits must be complete by construction. Frits: "great idea"; asks what the fold changes for the person using the app
(answer owed with the fold: nothing to decide for the user; at most a one-time re-grant where a token died).
Ledger: L407 (answered), L433 (the fold, Opus).

## 2026-10-23 — Settings: a gear "Instellingen" on Mij, four groups, two non-settings move out (Frits)

Mij → "Mijn gegevens →" held one page of 21–22 sections (settings, custody, diagnostics mixed; the order differed per
shell). Frits decided on Fable's proposal (`plans/notes/NOTE-settings-regroup-L436.md`): (a) the door is a gear named
"Instellingen" in Mij's header; (b) four screens behind it — Weergave · Verbinding · Apparaten & sleutels · Mijn gegevens
(the old name survives for the data group); (c) the per-circle parameter screen stays per circle, reached from the
circle's ⋯ menu, with a reference row under the gear ("Per kring") that lists the circles and opens each one's own
screen — a door, never a copy; (d) "Met mij gedeeld" is an inbox and becomes a chip on Mij; "Geblokkeerd" moves to
Contacten. Both shells paint the groups from one manifest declaration (no shell lists a section by hand); rows are
styled by kind (door · switch · fact). Custody-guarded sections stay guarded. Ledger: L436.

*Amended 2026-12-26 (Frits):* the settings home follows the all-tabs drawing: one page with three labelled bands — This
app (Appearance, Notifications, Assistant, Per circle) · This device and your account (Connection, Devices, Recovery,
My data) · Help (Help, the introduction, Give feedback, Report a problem) — and a Developer band (Advanced) shown only
with the developer switch on. The four screens of (b) stay, as rows in those bands; "Apparaten & sleutels" is two
rows, Devices and Recovery. The bands are declared once in the manifest (`settingsBands`, each row's `band`) and both
shells paint them. The settings pages show no gear and no lit tab; "Copy log / report a problem →" is "Report a
problem" (the row draws its own mark). On 2026-12-27 Frits named the third band "Help and feedback" (its first
row stays "Help") and had web show the tab bar on these pages too, no tab lit, as the phone does. (The door itself had
already moved: the settings button beside the persona button on every tab, not a gear on Mij.) Ledger: L1147.

Limits for a person: unchanged

## 2026-10-23 — The help bot is a contact, not a circle tile (Frits)

The help circle "Uitleg" (`cc-help`, `helpCircle.js`) is a real 1:1 circle whose only other member is the
Onderling-bot; it holds the onboarding conversation and sat as a tile among the person's circles. Frits: a contact,
"as it is supposed to be improved by an LLM as well, which fits the bot route". So: the help bot shows under
Contacten like every other bot (one shape for every Onderling bot); the onboarding thread stays that contact's
conversation (the create-wizard step still opens from it); when the feedback bot lands (L419) the help persona becomes
a real remote one with the local deck as the offline fallback. A local contact with no card/address is one synthetic
row (bot-only, never fanned); `enrolForgets` keeps its cc-help special case. Ledger: L435.

## 2026-10-24 — Sitting: relays refer and never host feeds; feedback is its own contact, help stays internal; the realm never holds a credential (Frits)

Three calls from the Saturday sitting. (1) **Relays refer, never host.** A relay forwards a feed ask to the node that
announced it serves feeds (the companion, the person's always-on device) and never holds or serves a feed itself; a
desktop relay from the installer is the same relay role. *Amended 2026-11-10 (Frits):* the relay is its own installer
and its own process, never in one process with the companion; companion and bot share one process with role flags.
(2) **Feedback ≠ help.** Help is internal to Basis (the help bot, the
local deck, L435 as a contact). Feedback is a SEPARATE contact, "Onderling", the maker's agent persona on an always-on
device (L419), seeded in every install in place of the accidental household-bot card (L397); a feedback door is
reachable from any place in the app (the gear, the + sheet), and a circle or bot may offer its own feedback command as
long as it routes to the same contact and is not confusing; a feedback message is an ordinary sealed contact message,
nothing is collected automatically, a log excerpt is a user action through the one redaction pass. The HQ channel
(L447) rides the same contact; opting out = deleting the contact, the person's own risk. (3) **The realm never holds
a credential.** Frits: "the realm requests something and the surrounding functions, user-managed trusted pieces of
code, do the sensitive work and only hand the result to the realm — could even be a stream." So vault access is a
CONNECTOR: a first-party, pinned op on the node that holds the credential handle, performs the fetch and streams the
result; the realm asks through a scoped capability and receives data, never the secret (the enforceability test:
realm code is reconfigurable, connectors are not). Vault adapters sit behind the connector (OS keychain first, KeePass
file second, Bitwarden CLI third), layered so no single file holds everything. Ledger: L373, L377, L397, L419, L447.

## 2026-10-25 — The roster trail becomes a fold over membership statements (Frits)

Found in fold step 5c-2a: the `membership-redemption` rows are the roster TRAIL (`packages/circles/src/rosterTrail.js`),
a mutable row patched in place by the address-announce receive path, carried by three carriers of its own (join
statements, announce envelopes, the roster seed between own devices) and refused by the task lane by hand. Frits, after
a sitting: the end state is (b) — the row is a PROJECTION folded from signed membership-lane statements, nobody patches
it. Three rulings. (1) **Field ownership at the fold.** A new kind `membership.address` (self-subject; address, proof,
primary flag): an address enters only when its proof verifies (deny-by-default); the primary changes only when a
statement says so or the row has no proven primary yet. The ceremony commitment rides `membership.personKey`,
first-write-wins. Released properties ride `membership.props`; withdrawal is a props statement that omits the field.
Retirement stays `membership.addressRevoke`, authority the committed root. No other path may touch these fields; the
fold is a pure function, a wrong statement is refused, never half-applied. (2) **Where statements live.** The
membership lane of the device log, beside the nine kinds it carries today; no new store. The folded row lands in the
circle's OWN store as a read projection (the same place 5c-2a's ruling (a) puts it now), written by nothing but the
fold; the 14 readers read it there. (3) **The roster seed** retires as a row copy: a new own device pulls the membership
lane from a sibling over the own-devices lane, verifies and folds. What goes: the announce envelope fan-out and the
in-place patch (and its per-row chain), the task lane's hand-written refusal of trail rows, the seed's row copy.
Acceptance: the enrol-race story (one enrol in ten, 2026-09-13) and the pairing walk red-first, then a phone + box
walk. Order: 5c-2a as (a) now, the fold through 5d, then this as the first post-fold arc; `docs/architecture.md`'s
data-plane section is rewritten from the code AFTER it lands, not before. Ledger: L467.

## 2026-10-31 — The stable point: one address per persona per circle, spine statements only from the point (Frits)

A member's devices used to hold a circle address each, so co-members saw a device count, a revoke re-keyed the circle,
and two devices signing at once forked the member's chain. Rulings. (1) **One address per persona per circle.** The
per-circle key derives from the persona's circle root (root → persona → circle, epoched), not from a device seed; every
FULL device of the persona (a phone, a companion) holds it, a LIGHT device (a web login, a borrowed laptop) does not
and works through the point. Co-members see one member, one address. (2) **The point.** One device per persona signs
the circle's SPINE statements (membership, role, key, governance): the companion if there is one, otherwise the device
the person chose as main; the first device writes itself as point when a second enrols, and the "main device" tap moves
it. The point is its own record, apart from the primary contact address. A device without the circle root cannot be the
point. (3) **Spine statements only from the point.** The other devices hand the ACT (kind, subject, payload — never key
material, never an identity of their own choosing) to the point over the own-devices lane; the point signs it as the
member, on its own head, and fans it. Chat and items stay any-device (they are not chained). An act waits for an
offline point and is re-sent for seven days on connect and when the point moves; the point remembers an act id for the
same seven days, so a re-send is signed once. Past seven days the act is dropped and the person is told it was not sent.
A double sign after a forgotten id is accepted as the cheaper failure: the acts settle the same applied twice, on one key
and one head. (4) **Revoke.** A light device: stop its fan, drop its delegation, no re-key. A full device: the ceremony
re-keys (only the remaining full devices get the new epoch).

**This is a convention, not an enforcement** (the enforceability test): a STOLEN full device that ignores rule (3) can
fork the shared key on purpose. By the fork rule (2026-09-25) the person then loses standing from that depth and is told
— the same as a stolen per-device key before this — and the re-key plus an admin's re-admit is the way back.

## 2026-11-06 — A word where a key would be: a person nobody has named is "someone", never a piece of their key (Frits)

From the two-phone walk's sitting. Until now the reveal ladder's last resort was the key, shortened (`peer-PflwUn`):
honest, and distinguishable, as Nearby had settled (2026-08-31, when the invented default names went). Frits reverses
it: **a person is shown by the name on their card, else the handle they use in a circle you share, else "someone"
(iemand) — never a key or the first characters of one.** One resolver holds the rule (`apps/basis/src/v2/personLabel.js`)
and every place a person is painted reads it: the contact list, the chat title and composer, "Share with…", the
membership notices, the members list, the chat sender, the circle list's preview, the admin page. An identifier a
person chose to be known by — a `webid:`, a `did:`, a URL — is still a name. The cost is accepted: two unnamed people
both read "someone" and are told apart by their faces. Ledger: L650 (closes L621).

## 2026-11-06 — The name in a circle is for people: no format rule, no '@', and joining says one line (Frits)

From the two-phone walk's sitting. The name a person uses in a circle was an identifier: lowercase, digits, `-`/`_`,
3 to 30 characters, painted `@name`. "Tester B" could not be used. Frits: **the name is for people. Any letters,
spaces and capitals, 1 to 40 characters, no '@'.** One rule in the join wizard (`isValidName`) and the same rule where
the circle store saves it (`validateHandle` in pinboard); a test pins the two together. Join step 3 says one line,
"You join as Frits.", under the chosen persona's name or your own; the rest waits in a fold: another name for this
circle (an optional mask), the persona, how much you show, the address, and joining as a new persona. The address
sentence is honest about what a new address hides: the link from the relay, not from members who are in both circles
(the default persona's identity stays the same across circles, 2026-11-07). A new persona is the real separation.
Uniqueness of the name within a circle still holds for now; dropping it waits for a suffix that tells two equal names
apart on screen. Ledger: L718 (with L629, L633).

## 2026-11-09 — Two people may share a name in a circle; a bot's name stays its own (Frits 2026-11-06, Fable)

Follows from the name being for people. **The name in a circle is no longer unique: uniqueness stays on the key.**
Three places used to refuse a name another member held: the save-name op (`setMyHandle`), the admin's redeem of a
join, and the roster fold's `member-props` rule. The first two refuse no person's name. One case stays: **a bot's name is its own** (a bot is addressed by its name in
chat). The admin's redeem refuses a joiner named like a current bot (case-blind, from the folded roster's proven kind),
and the fold refuses a statement that would give a bot and anyone else one name, deny-wins. Two
members with one name are told apart on screen by the avatar and, only on a collision, a small number: the first
in roster order is "Jan", the next "Jan · 2" (`withNameNumbers` in the roster normaliser, painted by the reveal
ladder). Ledger: L718.

## 2026-11-10 — The companion is your always-on device, nothing more; node roles are composed per person (Frits)

**The companion is the person's always-on device: nothing more, nothing less.** Its one defining property is that it
stays online, so the person stays reachable (hold and forward) while their phone or browser is away. It is not a
privileged broker, matcher or router.

**Functions that only a node can run** (serving a feed, holding a connector to a credential, other Node-only work)
are separate roles. Their natural home is often the companion, because it is the person's node, but that is a
default, not a rule: a person may run a plain always-on agent on device A and another agent on device B that serves
feeds and holds connectors. Which device carries which role is the person's choice. The code keeps these roles
modular so an agent is composed from them (the SDK side of this repo), while the Basis app stays one app. The relay
is a separate installer and process (the 2026-10-24 entry, amended today). A relay refers a feed ask to whichever
node announced it serves feeds, as decided on 2026-10-24; that node need not be the companion.

## 2026-11-10 — Bots and apps bring their own nouns and words; Basis's screens show what nouns declare (Frits)

**The rule, for every bot and app, the household bot being the first:** a bot or app brings its functions as nouns
and verbs in its own manifest. Its functions reach people through every surface that projects the manifest: a chat
(Telegram, the assistant thread behind the "+"), the circle screens, a slash command. Basis's own screens (Today,
Mij, the "+") never name a noun. A noun DECLARES how it shows (`presents`: label, moment, order, mine) and its own
words (`names`), and Basis builds its views from those declarations; a person decides per block which nouns appear
there. A new bot's "chore" therefore needs no change to Basis, and Basis's locale carries no bot vocabulary.

This joins three earlier calls into one. 2026-09-05: the household bot's functions (lists by chat, nudges, a daily
summary) keep working in Telegram and inside Basis; nothing is deleted. 2026-09-16: household is broken up into
standard nouns and verbs, the first realm extension; the name stays only as a wizard suggestion. 2026-10-16: the
facets above are how Basis shows any noun (built). The in-app bot of 2026-09-05 is the assistant thread: it reads
the same phrases as the Telegram bot from one shared rule set. Mij's "open" count includes unfinished list items.
The household manifest's device and identity actions move out of it after the alpha (a move, no behaviour change).

## 2026-11-11 — One send gate: the address decides the circle, and every send says why it went where it went (Frits, Fable)

Every app-level peer message leaves through one function in the agent (`peerSend`, realAgent), and below it one wire
call. The gate decides by what this device KNOWS, not by what a caller remembered to pass: a member's per-circle
address in one of my circles is that circle's traffic (my circle self, the circle's connection points), whether or not
the caller named the circle; a caller's circle that disagrees with the roster is refused; my own devices are reached as
siblings; anything else keeps the person path, so a first message to a new card still goes. The transport layer still
never learns that a circle exists: the circle travels down as points (architecture §4, "Per-peer is not enough for a
circle"). Before this, the circle was an optional extra beside a raw address and ~40 callers could forget it; such a
send was reported delivered and refused at the other end.

Each send writes ONE record (`agent/send.decision`, codes and scalars only, never an address or a circle id): what the
gate decided, each candidate transport by kind with why it is or is not eligible and whether it reaches, the one chosen,
and the outcome. It shows in the copy-log door and, on a test build, in logcat, so a failure on a phone names its branch
without a new instrument. Connection points compare in one form (`samePoint`): spellings of one relay match, two names
for one host do not.

## 2026-11-12 — A first message from someone you did not choose is a request; the persona decides who may write first (Frits)

A first contact turn from someone the person did not choose is HELD as a message request (`message-request`, in the
self's own-devices store, beside the contact book and never in it), decided at the contact channel's door before
anything is kept: no contact row, no pair circle, no thread turn, no delivery receipt. Before this, the card riding a
first message went straight into the book and the pair roster made a circle, so "in the book" meant "wrote first", and
the receipt and the person key's allowlist could not tell a chosen contact from a stranger. Known, and so let on as
before: one's own devices, a member of a circle one is in, a contact in the book (hidden ones too), and anyone one wrote
to first. The person accepts (the held card goes into the book as a scanned card does, the held turns move into the
thread in order), ignores (kept, still acceptable), or blocks. A file or a threaded answer from someone not known is not
kept; a request holds no files.

**The persona is the policy** for who may write first: a profile property `firstMessages`, `request` or `open` (anyone,
within the stranger budgets), reaching every device of the person with the profile's facts and never released by a
reveal preset. A person's persona is `request` until they choose; a function profile's is `open` (a bot is a persona
whose door is open; its own admission still decides). The persona a message is for is the one whose identity answers
on the address it arrived on. The feedback persona ("Onderling") is open; the general persona is not bridged to it.
A box is managed through its profile like any device, not through environment settings.

**People in my circles may write to me** (a second profile property, `circleMembersMayWrite`, default on): a member of
one of THAT persona's circles, seen on this device's own roster, gets a thread when they write privately, but no contact
row; the person's answer is the choice that makes them a contact. Off: their first private message is a request.
Circles of another persona do not count, so being in a circle with one persona does not open the others.

**Switched off after a member already wrote** (2026-11-14, found walking the phone: the member's next message landed
nowhere). Answered: the answer made them a contact, and a contact is let on whatever the switch says. Never answered:
their next message is a request (the person turned the switch off to stop exactly this), held WITHOUT a card (their card
rode only their first message), shown by the name they have in the circle; their earlier turns stay in the thread.
Accepting a request without a card puts no row in the book: the held turns move into the thread and the request goes;
the book row comes when the person answers, as for a member who may write. **Reversed for a member by Frits, 2026-11-14:**
Accept on a circle MEMBER's request counts as the choice: it makes the contact (their identity, named as in the circle),
as an answer would, so their next message lands in the thread and does not ask again. A stranger's request without a
card (a turn held after a refusal) is unchanged: Accept puts the turns in the thread and no one in the book.

**Nothing at the contact door is dropped silently** (same day). A turn the request's hold refuses (no card on a new
request, a card naming someone else, a file, too large, or the hold failing) is written to the refusal log with its
reason code from a closed set, then held anyway, marked with that reason: what made it unholdable is left off (the
card, the file) or cut to the bound (the text). Only a turn there is no self to hold it for is dropped, and both
refusals are logged. The stranger budgets in front of the door still drop past their bounds, with their own count line.

**Block is about direct contact, never a circle** (Frits, after comparing Signal, WhatsApp and Telegram, which all keep a
block one-on-one). The block list (`/block`) is kept by the secure agent, alias-aware, but enforced only by the app's
DIRECT doors: the contact channel (before anything else: no request, no thread, no receipt), files and threaded answers,
and the person's own direct send to them (refused, with the reason). Circle traffic never asks it, so every member's
device keeps the same view of the circle; before this, a block dropped everything from the person and refused every send
to them, circle traffic included: a silent half-removal on one device. In a circle the person can hide someone's posts
on their own device; removal stays the admin's. The block is on this device for now: a block reaching all the person's
devices is a later step. A block is by identity and the addresses it had; a fresh key gets past it as a new stranger,
and the stranger budgets are the defence there. Ledger: L806, L807, L808.

## 2026-11-12 — One strict rule for a valid signature; no remembered verdicts (Frits, the L619 fast-start brief)

**One rule.** Ed25519 libraries disagree on crafted signatures: on the 12 published edge-case vectors tweetnacl (what
every device ran) accepted seven, node:crypto and WebCrypto five, libsodium one. A faster check on one device would
then accept what another refuses, and a member could split a circle's roster. So every signature check in the platform
applies one rule first, as byte checks: S < L, the key and R canonically encoded and not of small order, then the
cofactorless equation (`verifyEd25519Strict`, rule set `ed25519-strict-1`, written out in
`docs/conventions/signed-bodies.md`, the vectors in `@onderling/core/conformance`). It accepts less than before and
nothing an honest signer makes. It ships on all three shells at once, by construction (it is in `AgentIdentity.verify`
and the three checks that called the library directly), and before any device uses a faster check behind it.

**No remembered verdicts.** A "this signature checked out" mark that survives a restart (verify-once step C1, or the
same for membership and keys) is not built: stored chat is never re-verified on read, so it saved nothing; the
signed lanes are covered by checking each signature once per process (the shared memo) and, later, by checking a
circle when it is first needed; and a remembered mark would travel with a history restore, a verdict from another
device. Ledger: L619, L829.
## 2026-11-12 — A signature verdict is remembered only in memory, once per process; nothing persisted, nothing from another device (Frits)

What a start costs on a phone is first-time signature checks (measured on a mid-range Android phone: one Ed25519 check in pure
JavaScript is about 61 ms, and a start with 18 circles does about 90 of them in its first 15 seconds). Repeats were
already answered from memory. What may be remembered, and what may not:

- **Only the pure check is remembered**: (the verifier, the key, the signature, the sha-256 of the signed bytes) →
  true. One memo per process (`processSignatureMemo` in the kernel), bounded by bytes (8 MiB, a parameter), used by
  every rail, a circle-link proof, a ceremony reveal and a device delegation under their own verifier names, so one
  verifier's "true" is never another's. A failure is never remembered. The only writer is the real check, after it
  returned true.
- **No verdict is persisted**, inside or beside the log, and none is accepted from another device or a restore: a
  remembered mark in the device log would travel with a history restore, a verdict made elsewhere. Considered and
  dropped: remembering the verdict of chat and item statements in the sealed log record (it saved nothing, since stored
  chat is not re-verified on read, and the rail lanes have a way with no new trust).
- **What binds is re-decided on every read**: the binding of a key to a member, the fold, fork detection, revocation,
  the admin check. Only the cryptographic fact is remembered.
- A read that asks for some kinds drops the others before checking signatures (the kind is inside the signed bytes);
  a read that computes a chain, a fork or a lane's head over the whole lane keeps checking the whole lane.

Ledger: L619, L821.

## 2026-11-12 — One strict rule for a valid signature; no remembered verdicts (Frits, the L619 fast-start brief)

**One rule.** Ed25519 libraries disagree on crafted signatures: on the 12 published edge-case vectors tweetnacl (what
every device ran) accepted seven, node:crypto and WebCrypto five, libsodium one. A faster check on one device would
then accept what another refuses, and a member could split a circle's roster. So every signature check in the platform
applies one rule first, as byte checks: S < L, the key and R canonically encoded and not of small order, then the
cofactorless equation (`verifyEd25519Strict`, rule set `ed25519-strict-1`, written out in
`docs/conventions/signed-bodies.md`, the vectors in `@onderling/core/conformance`). It accepts less than before and
nothing an honest signer makes. It ships on all three shells at once, by construction (it is in `AgentIdentity.verify`
and the three checks that called the library directly), and before any device uses a faster check behind it.

**No remembered verdicts.** A "this signature checked out" mark that survives a restart (verify-once step C1, or the
same for membership and keys) is not built: stored chat is never re-verified on read, so it saved nothing; the
signed lanes are covered by checking each signature once per process (the shared memo) and, later, by checking a
circle when it is first needed; and a remembered mark would travel with a history restore, a verdict from another
device. Ledger: L619, L829.

## 2026-11-12 — Compacting superseded member properties is paused until a tombstone can prove itself (Frits's brief)

A device compacts a `member-props` statement the roster fold calls dead into a tombstone: chain fields kept, payload
and signature gone. The tombstone keeps the causal edge on the device that made it, but a member who joins LATER
cannot accept it (nothing to verify), so it lacks that parent, and the fold skips a missing parent: the late joiner
gives the author's later statements a lower causal depth. Proven (`apps/basis/test/v2/lateJoinerFoldOrder.test.js`):
an admin who evicts a member right after seeing their newest name folds as an eviction on the devices that were there,
and as no eviction on a device that joined later. Two devices of one circle, two rosters, nobody misbehaving.

So compaction is OFF (`COMPACT_SUPERSEDED_PROPS` in `apps/basis/src/v2/membershipRail.js`): dead statements stay
whole, are served to late joiners like any other, and every device folds the same. The price: the log keeps old
member properties (a face thumbnail per change). It turns back on with the statement format whose signature covers a
header that a tombstone keeps, so a tombstone proves itself and can be sent on. The decision to pause on a red finding
was set in advance in the L619 fast-start brief (Frits, 2026-11-12). What the pause does NOT undo: tombstones made
before it stay on the devices that ran with compaction on, and nothing serves a tombstone (a catch-up sends only what
it can vouch for), so a member who joins such a circle later still lacks those parents. That is pre-launch state with
no compatibility owed: the alpha starts from fresh circles (and the statement format change founds every circle again).
Ledger: L827, L833.

*Amended 2026-11-13 (the statement format v2, L833 — the condition this entry named):* compaction is ON again
(`COMPACT_SUPERSEDED_PROPS = true`). A tombstone now keeps the signed header (its payload dropped, its digest and
authorRef kept), so it proves itself, a catch-up serves it, and a member who joins later accepts it and folds the same
roster: `apps/basis/test/v2/tombstoneProvesItself.test.js` and the relay walk `lateJoinerAfterCompaction` (with
tombstones on the admin's side) are green. Every circle is founded again by the format change (no compatibility owed).

## 2026-11-13 — Who decides is enforced on every member's device, judged by the rule the act was made under (Fable, Opus; the governance work Frits set)

The circle policy names a decision class per governed act (remove a member, change a role, change the rules, change the
settings). Until now only an honest app asked for the vote; a modified app, or a path that skipped the door, could
remove a member or change the rules alone, and every device applied it. Now every member's device checks it:

- **The device's own tally.** A governed statement that needed a vote names its proposal; the receiving device
  re-tallies that proposal from the votes it holds, about the same subject. A recorded "approved" counts for nothing
  on its own. Where one admin may decide (any-admin, or admin-quorum while the circle has one admin) the statement stands alone.
- **The rule the act was made under.** Every removal, role change and rules change carries the settings version its
  device had seen (`policyVersion`), stamped where the statement is built, whichever path wrote it (a screen, the
  box bot, a slash command, the assistant). It is judged by that version, so a decision taken under a looser rule is
  not undone when the circle tightens later. A stamp the device has not seen yet waits; no stamp is judged by the rule
  in force now. An author's stamps never go back, and an author's own later settings change draws a line through
  that author's hash chain: what they signed before it keeps its stamp, what they sign after it does not.
- **No clock.** A tally reads the votes, and an admin's override after the deadline is judged at the resolve's own
  signed time, so every device reaches the same answer about the same statements.
- **The settings themselves.** Two admins' settings at one version merge "who decides" strictest-first per act, so a
  tightening beside an unrelated change is never lost to hash order.
- **Shown, never silent.** A refused change stays on the lane and is listed in the circle's governance view.

Not covered yet: admissions (`join`) are not gated (the policy has no admission class), and the drawn sample is held
back for the alpha. Residues, accepted: an admin can sign an override with a false time, and an admin who never stamps
above an old version keeps being judged by it; both are signed, attributable and visible. And a settings change
written on a device whose copy of its author's membership chain lags names an older tip, so that author's acts in
between are refused everywhere (a removal among them leaves the member in; L855). Where it lives:
`apps/basis/src/v2/governanceReceiverGate.js`, the kernel's `foldRoster` (`governedGate`), `docs/catalogue/governance.md`.
Ledger: L663, L855, L856, L858.

## 2026-11-13 — What the history mirror keeps is declared per kind; the conversation with the assistant and what was heard nearby stay out (Fable's ruling, recorded at Frits's request)

**Status:** decided; the build is its own change, before the alpha. Frits can reverse it here.

**Context:** the "+" now opens on the person's kept conversation with the assistant (`assistant-turn` entries on the
device log, the chat retention class, with "Forget this conversation"). Measured while reviewing it: a turn is never
carried to a member or another device and is never in a bug report, but the personal history mirror and the export
archive follow the whole device log with no filter. So the conversation would sit, sealed, on the person's pod or in
a file: past the chat retention window, and past Forget (a restore would bring a forgotten conversation back; the
build's red-first test measures that).

**Decision:** every entry kind declares whether the mirror keeps it (one required field in the entry-kind table,
`packages/item-store`; a guard is red for a kind without it). The mirror and the export read only that field. Left
out:

- **the conversation with the assistant** (`assistant-turn`): Forget has to be final, and the sheet says the
  conversation ages out;
- **what was heard nearby** (`nearby-line`, `nearby-card`): those are other people's lines with the room's retention;
  a copy on a pod outlives the room.

Everything else is mirrored as before, the audit kinds included. What a line to the assistant MADE (a list entry, an
appointment) is a store row and is mirrored as before.

**Alternatives:** filter on the kind's sync policy `none` (rejected: that policy says what is carried between devices
and members, not what a person's own record keeps; 14 kinds declare it, and the filter would drop the audit trail the
mirror exists for); filter the one kind by name (rejected: a list of one that the next kind forgets).

**The price:** after a lost device the conversation with the assistant is gone, also for someone who would have
wanted it kept; and the "earlier, nearby" block in a contact's thread does not come back on a restored device. A
mirror written before this still holds such entries on the pod; a restore never brings them back. Ledger: L875, L668.

## 2026-11-13 — A posture's name is a promise: no "central pod" circle type until members stop learning each other's addresses (Fable's ruling, recorded at Frits's request)

**Status:** decided for the alpha; what comes after is Frits's call.

**Context:** a circle on one central pod was asked for as "members not exchanging contact data, just a central
storage place". A walk over the relay and one shared pod measured what the existing pod-only data move does: with
two repairs (the pod listing and the pod chat read-back each read the wrong shape, so no chat was ever read back from
a real pod) a chat line crosses on the pod alone. But a join and a removal still travel member to member, a removal
does not arrive without the relay, and a task does not cross without the relay either (measured; items have no pod
read-back, so by reading they are fanned as in any circle). So only chat keeps to the pod, and members still learn
each other's device and relay addresses.

**Decision:** the repairs land; the posture gets no name of its own and is not offered when a circle is made. Naming
it "central" now would promise the privacy property it does not have. The name and the offer come together with
membership and items on the pod (new carriers), after the alpha, if the posture is wanted at all.

**Where it stands in the code:** the pod-only data move is reachable only under the policy value `personal`
(`apps/basis/src/v2/circleDataPolicy.js`). The create wizard does not offer that value (`OFFERED_STORAGE_POSTURES`
is none and shared, and the wizard's choice overrides a template's `personal` preference); a circle that already
holds it, or one made programmatically, can still have it. The two walks pin what crosses and what does not
(`apps/basis/test/centralPodCircle.relay.test.js`, `centralPodMembership.relay.test.js`). Ledger: L745, L610.

## 2026-11-14 — A circle link proof names the member; one address, one member in a circle (Frits, ledger answer; Fable ruled the shape)

*Amended 2026-12-04: the member's key signs the link too; see "A new address for a member needs the member's own signature".*

**Status:** decided and built.

**Context:** the proof that a per-circle address belongs in a circle was a signature by the address's key over the
circle and the address only. Leaving the member out was deliberate (2026-08-02, recorded in
`circleAddressAnnouncement.js`): naming the member's key in a signature would prove to anyone that address and person
are one. Two facts reversed it. Every membership statement (join, leave, role, profile) is already signed by the
per-circle key over a payload that names the member, since the membership lane became circle-scoped, so that link
already exists inside the circle. And an unbound proof could be COPIED: a member put another member's address and its
proof on their own roster row, the roster listed it as theirs, and a device bound that address to the copier as a
person (measured: accepted).

**Decision (Frits):** the key on the roster is the PERSONA's key; recognising one persona across its circles is
natural, and who does not want that makes a persona per circle. So the proof names the member:
`onderling-circle-link-v2 | circle | address | member`, the member being the persona's identity in that circle. A
verifier takes the member from the ROW it writes or reads (the redeem's sender, the announcement's member, the trail
row's `redeemedBy` / `confirmedBy`), never from a field travelling with the proof. The earlier proof is refused; a
device that meets one writes `earlier-link-proof` to its device log (no circle id, no address). Circles made before
this lose their addresses and are made again (pre-launch, no compatibility).

**And one address, one member in a circle:** the key holder could still sign a second proof naming another member.
An address a member's row already holds stays theirs: an announcement placing it under another member is refused
(`address-held-by-another-member`), and a joiner presenting it at redeem records none (the join goes on).

**Not decided here:** complete unlinkability between circles (members knowing each other only per circle) is a
design for after the alpha. Code: `packages/core/src/identity/circleLink.js`, `circleAddressAnnouncement.js`,
`packages/circles/src/circleAddress.js` (`addressHolderIn`). Ledger: L917, L919, L921.

## 2026-11-14 — The circle key: who makes the first one, when it is granted, who may hold it, and never plain text (Fable's rulings, recorded; Frits told the same day)

**Status:** decided and built.

**Context:** the first walks of a shared-pod circle and of two phones in a circle without a pod found four faults in
how a circle's key is made and handed out. A joiner's device made its own first key on opening the circle and sealed a
post under it, so the founder saw ciphertext. A join rebuilt the key's audience from one device's memory and dropped
holders it did not know. Nothing removed a holder whose removal was lost. And a sealed circle with no key yet stored
its posts unsealed.

**Decision:**

- **Only a device that may admit makes a circle's first key.** The same authority check as the receivers' key rail
  decides who may establish it. A member's device takes the key from the key log and never makes its own; until it
  holds one, its posts are refused with the existing sentence.
- **The key is granted after the join is recorded, never before.** A failed join used to leave a key holder who was no
  member; now the worst case is a member without the key, which the next start repairs. Every key change that adds
  someone asks again whether they are still in after the admission it acts on (pinboard's internal `memberStatus`).
- **The key's audience follows the membership.** On the key owner's device the stored audience is compared with who
  should hold it, and a holder the membership places out is revoked with the existing revoke. (Since 2026-12-18 it also
  adds one kind: an address the member's current person key vouches for.) If any of
  the lists it compares against cannot be read, nothing is revoked that round. It runs for group-key circles only.
- **A sealed circle never falls back to plain text.** With no seal strategy a scoped write is refused, not stored in
  the clear. A joined circle's posture is NOT KNOWN until its policy arrived (the join's reply carries it, a mark holds
  it meanwhile), and not known refuses the write.

**The price:** a member cannot post in a circle until the founder's or an admin's device has been reachable once after
their join; a joiner whose grant failed once waits for the next start.

Code: `apps/basis/src/v2/keyRail.js`, `circleControlAgent.js`, `circlePodProducer.js`, `keyAudienceCheck.js`,
`circlePolicyStore.js` (`markPending`). Ledger: L934, L899, L907, L909.

## 2026-11-14 — An approved decision is enacted by an admin, and now there is a button for it (Fable; keeps the choice of 2026-07-26)

**Status:** decided and built.

**Context:** a browser walk showed a removal approved by a member's yes (2 of 3) that never landed. The choice of
2026-07-26 stands that a received message never removes someone by itself: an admin's device enacts. But that step had
no control anywhere; it only ever ran when the completing vote was an admin's own.

**Decision:** keep the explicit step, and give it a control: an approved, open decision shows an Enact button to an
admin on both shells, and a waiting line ("awaiting an admin") to everyone else. The Decisions entry is back in the
circle's menu, and the "A decision opened" line in the conversation leads to the Decisions screen.

**The price:** a voted removal needs one more tap by an admin, and with no admin around it waits (the absent admin is
a design for after the alpha). Enacting automatically on an admin's device would reverse the July decision; that is
Frits's to choose, and it is one value in `circlePolicy.js`.

Code: `apps/basis/src/v2/governanceView.js` (`canEnact`), `governanceHost.js`. Ledger: L893, L887.

## 2026-11-15 — No vote freeze for the alpha: a vote counts the members as they are now, and the screen says who joined since (Frits; reverses his choice of 2026-11-14)

Admissions are not governed, so an admin who may admit alone can admit accounts and win a members' vote with them. On
2026-11-14 Frits chose to freeze a vote on the members of the moment it was proposed (the proposal naming the
membership statements it was made under). It was built and reviewed, and is NOT adopted, because the log cannot prove
the order of a join and a proposal: each lane is its own hash chain, and the statements a proposal would name are a
floor its author chooses. So a proposer could name an old snapshot in which they and their allies were the majority,
and every device would agree (a new power for every member); and the freeze never stopped an admin who admits first and
proposes after. Any rule that lets the left-out members count lets packed accounts block or win; any rule that does not
lets an old snapshot leave real members out. The order can only come from governing admissions.

So, for the alpha:

- **A vote counts the roster as it is now**, and only the votes of members on it (a vote by someone who has left or was
  removed since counts for nothing).
- **The limit is said and shown.** An open decision on the Decisions screen says how many of today's members joined
  since it was made ("3 members joined since this proposal was made"), counted from the joins whose signed time is after
  the proposal's. A join's time is set by the device that wrote it, so this informs and decides nothing.
- **Governed admissions** (who may admit is decided like who may remove) are designed after the alpha.

Where it lives: `apps/basis/src/v2/governanceDecision.js` (the tally), `governanceView.js` (`joinsSince`,
`joinedSinceLine`), `packages/circles/src/circleMembershipWriters.js` (the join's `at`). Ledger: L856, L945.

## 2026-11-15 — Pinboard's own store is not written through to the person's pod (Fable; privacy, before the alpha)

**Status:** decided and built; the sealed design is for after the alpha.

**Context:** signing in to a pod attached pinboard's own store to it, and that store writes through unsealed, so the
pod's host could read what landed there.

**Decision:** neither shell attaches pinboard's own store to the person's pod. That store gets pod routing again only
together with a seal (sealed, per field), as a design after the alpha.

Code: the attach is gone from both shells' sign-in; `scripts/lint-no-pinboard-pod-attach.mjs` (in `npm run guards`)
fails if it comes back. Ledger: L935.

## 2026-11-15 — How the app reads and writes a pod: ask the pod, one response for body and version, remember what you wrote (Fable ruled the shapes; Opus measured)

**Status:** decided and built.

**Context:** two members' changes to one pod resource were sometimes lost although every write was conditional. It was
first read as the pod server returning an old body under a new ETag, and a double read was built around that. Measured
the next day, the fault was ours, three times over:

1. A browser's HTTP cache (and the phone's networking cache) answered a read with an old copy for seconds after the
   same page wrote a new version.
2. Our read took the body from one request and the ETag from a second one sent after it. A write landing between the
   two gave the old body under the new ETag. Counted on a real pod: 13 lost of 40 with the second request, 0 of 40 with
   the ETag from the body's own response.
3. A pod answers a write with no version at all (measured on the Community Solid Server 7.2.0), so our client took
   "its" version from a later request, which could be another writer's, and its next write then passed over their
   change.

**Decision:**

- **Every pod request asks the pod.** Reads and existence checks are sent to revalidate; a cached copy is never the
  answer.
- **A read's version comes from the response that carried the body.** Never from a second request.
- **After a write the client remembers what it WROTE** (a digest of the bytes), never a version. At its next default
  write or delete of that resource it reads once: still what it wrote, it writes on that response's version; changed,
  it refuses with a conflict and the caller reads and merges. A write-once resource costs no extra request. A read
  always replaces what is remembered; a not-found read clears it.
- **A plain write names no version** and sends no request after it.
- **The pod server version is pinned** (7.2.0) in our own pod image and every test harness: a new release does not
  change what our pods do without a test run on it.

The double read and the read-back of 2026-11-14 are removed: they worked around our own fault. No report went to the
pod server's maintainers; there was nothing of theirs to report.

**What this says about method:** the first diagnosis blamed the server on a probe that saw the symptom and not its
cause. The count that settled it ran both variants in one loop.

Code: `packages/pod-client/src/SolidPodSource.js`, `PodClient.js` (`#conditionFor`, `#rememberRead`),
`apps/basis/src/web/podStorage.js`, `deploy/css-pod/Dockerfile`, `scripts/css-harness.mjs`;
`docs/agent-notes-known-gotchas.md` (React Native turns a revalidating read into a query on the URL).
Ledger: L899, L936, L941, L942.

## 2026-11-16 — A person's own lists live in their own store, are the self's that made them, and are reached from the "+" thread (Frits named the place; Fable ruled the shape)

**Status:** decided and built.

**Context:** Frits, round 2 of the walk: lists are not on Today; a circle's lists get a tab, and the person's OWN lists
are reached in the assistant thread (the "+"). Nothing was recorded on own lists before (grepped "own list", "eigen
lijst").

**Decision:** a person's own lists are the lists ops over their own store, beside their own agenda: no new store. The
own scope named as the circle reaches them; a door never does, and a persona's own lane is not a place. A list is the
self's it was made AS (the self ticked in the "+", the waist's `actAs`), as an own appointment or note is: it rides that
self's own lane to that self's devices only, and only that self's lists are read (personas are only loosely
connected, so a list made as one persona is never shown with another ticked). The "+" reads a line against the ticked
self's own lists FIRST, with the same phrase table the box reads; a list name held both as own and in a circle gets the
which-circle card with 'mine' first; "nieuwe lijst <naam>" makes an own list unless the line names a circle. A read of a
list answers in the thread with its entries, the done ones marked; an own list keeps a done entry until it is taken off.
An own list adds no entry kind: its rows are store items on the own lane, which the history mirror keeps.

**Not built (open ideas for Frits):** own lists in a block on Me; sharing or moving an own list into a circle. Code:
`apps/basis/src/v2/vandaagPlus.js` (`plusLineOutcome`'s `own`, `plusOwnLists`, `plusDoneLine`),
`apps/basis/src/core/agent/realAgent.js` (`ownListsCall`, `ownStoreAsSelf`). Ledger: L670.

## 2026-11-16 — Where an act is offered is declared once, on the op; a button may only narrow it (Fable ruled; Frits agreed the plan)

An op (or a noun, for its generic atoms) says WHERE it is offered in one field, `scopes`: `own` (the person's own "+"
and, later, their own assistant thread), `circle` (a circle's composer and bot; the default), `contact` (a contact
thread). The model's tools (`renderChat`), the "/" list and the plain phrases (`renderSlash`, `renderGate`) and the
buttons (`renderAttachments`) all read it, through `@onderling/app-manifest`'s `scopes.js`. A button that shows in fewer
places than its act says so with `surfaces.attach.buttonIn`, which must be a subset of the op's places; no surface may
name a place of its own. The validator refuses both (`scope-on-surface`, `button-wider-than-op`), so a place is decided
in one spot and an app that declares an own-scope op appears in the "+" without code in Basis.

**Why not one place per surface:** the place lived only on `surfaces.attach`, so the chat and "/" surfaces had none, and
the "+" got a hand-written model prompt instead of the manifests' tools. **Why not one place for button and act alike:**
an appointment is a circle act AND an own act, but its button is only in the "+"; one shared field would either drop
circle appointments from chat or add an appointment button to every circle composer. **Why not split ops:** two ops for
one act is the duplication the manifest exists to prevent.

A projection asked without a scope offers every op, as before; the "+" asks for `own`. Code:
`packages/app-manifest/src/scopes.js`, `validate.js` (`checkPlaces`). Ledger: L668.
*Amended 2026-12-31 (Frits), see "Through the '+', any op up to circle control is reachable, by a card the app writes":
it read "the '+' asks for `own`"; the "+" now also asks for `circle` and `contact`, each reached through the card that
names the circle or the contact.*

---

## 2026-11-17 — In the person's own "+", setting your own model route is the agreement (amends 2026-07-18 for the "+")

**Status:** settled (Frits agreed the assistant-thread plan, 2026-11-16) and shipped in the "+" door
(`apps/basis/src/assistant/plusDoor.js`, the route line `plusRouteLine`).

**Context:** 2026-07-18 made the help bot's LLM forward consent-gated per question: there the person had not chosen a
route for that purpose. In their own "+" the person sets the route themselves, for this conversation.

**Decision:** the own "+" asks no consent per question. Setting your own route is the agreement. The thread shows at
its top which route answers and whether it is confidential, by the route's actual confidentiality (2026-07-18's
wording rule, unchanged). With no route set, nothing goes to a model: the fixed phrases and the buttons work, and the
"+" says where to set one.

**Alternatives / why:** a consent card per question in a conversation the person opened with a route they chose
themselves would ask the same thing every line. The honesty part of 2026-07-18 is what protects them, and it stays.

**Consequences:** 2026-07-18's per-question consent stays for the help bot. The own "+" sends the person's own
things only (own notes, appointments, lists, as the ticked self), never a circle's rows. Area page:
`docs/catalogue/assistant.md`.

---

## 2026-11-17 — The Solid pod is no longer a pillar: a store keeps sealed bytes, the agent is the door, and the pod's roles are replaced in stages after the alpha (Frits; Fable wrote it up; a second opinion by a fresh reader)

**Status:** decided; nothing is built or removed by this entry. Amends 2026-07-14 (identity: "the registry canonical on
the pod") and narrows 2026-11-13 (no "central pod" circle type).

**Context:** the pod began as a centrepiece: the place that is always there and where a person and others keep things.
Since then the always-on companion took "always there" (and it can act, which a store cannot), circles moved to fanning
out and syncing, and the pod server we use is kept up by a small group, with defects we had to work around (2026-11-15).
What kept the pod attractive was reuse of a person's data by other apps, with grants. That does not work through a pod
here: what Basis stores is sealed, so an outside app that reaches the pod reads nothing; it needs something that can
answer on the owner's say, which is an agent. Frits: "maybe the pods were more like an inspiration than a vital
component."

**Decision:**

1. **Everything works without a pod** (2026-05-14, 2026-08-21) is now the direction, not only the floor. The Solid
   server stops being something the product depends on or is built toward. The system stays compatible with pods:
   a pod remains a supported way to keep things, reached through the same surfaces as any other storage method.
2. **A store keeps; it never decides.** A blind store, a place that holds sealed bytes and can do nothing else, stays
   as a role: a backup must not require trusting a hosted, always-on device with keys.
3. **Permission is checked by the person's agent, never by a store.** One permission language: the grants enforced
   where every interface hands over its op, and capabilities for a single resource. No second set of access rules kept
   at the store.
4. **Other apps come through the agent.** The picture for reuse: an app built for our runtime, without online access
   of its own, reaches a bot or companion that represents a persona, and through it circles and other bots. No
   unsealed corner on a Solid pod for outside apps.
5. **What stands at the edge for a person carries, it does not hold.** An outward-facing, always-on node passes sealed
   things on and checks a grant before it does; the owner's own device seals the answer to the one who asked. It is
   never handed a key. In a person's words: a personal relay.
6. **The pod is the example, with three habits left behind.** A replacement may copy what the pod taught us:
   addressing by function, the same store with or without a server, write locally and write through, a conditional
   write, a change signal. It does not copy: a global name (the WebID) as the subject of a grant; access rules kept and
   enforced by the store; readable names and listings that show the shape of what is kept.
7. **Per role one surface, and two implementations from the first day.** Each role the pod had gets a stable surface
   between the app and what serves it. A store contract is what the pod AND one carrier without a pod can both do; the
   pod stays behind it as one implementation among others.
8. **Nothing is shed before the alpha.** Shared-pod circles stay as they are, offered only to a person who connected a
   pod; their replacement is some shared storage, so the idea does not change. "Syncing through a pod" is not part of
   the alpha's promise: it works for who has a pod. The welcome keeps naming the pod beside the backup file as a way to
   carry on elsewhere, for as long as that is what exists.
9. **Measure before building:** a new device catching up from a phone (bytes, time, battery); what a host can tell
   from a week of one person's history mirror; a circle of thirty with photos, full fan-out against one write.

**Carried to the replacement (open, not dropped):** what identifies a person at a store and whether it links their
personas; what a store must guarantee when a read overlaps a write, and on compare-and-swap, as a conformance test for
any backend; freshness (a store, or whoever can write to it, can serve an old sealed registry from before a device was
revoked: a seal proves content, not that it is the latest); a store credential that can be replaced, so a revoked
device does not keep it; what a hosted store still sees (account, sizes, the rhythm of writes); how a box or a bot takes
part where a circle's content sits at a store; where a person keeps their recovery file.

**Alternatives / why:** *Keep the pod as a home and repair it* (a pod per persona, another server): it pays twice for
access, once in keys and once in the store's rules, and only the keys bind; the second way for content to reach a
member stays the half that gets less testing. *Remove the pod now:* about thirty apps and packages import the pod
packages, the sealing of circle content (the envelope and the group keys) lives in the pod client, and pod-backed
mirrors and circles are in use; a removal
before the alpha buys nothing. *One structure in the pod's place:* its roles differ (keeping, a second device, a
circle's shared store, grants to another person, bytes, files edited with other tools, reuse by other apps), and so do
their replacements. *A node that asks for keys when someone knocks:* receiving a key is holding it; a breached node
keeps what it was handed.

**Consequences:** the Pod home in `docs/architecture.md` is rewritten when the first store contract lands, not before.
The sealing of circle content moves out of the pod client before any pod package changes its place. The pod-specific defects found so far (a
read that overlaps a write, a shared-pod post that shows only on opening the circle, the key file races, the sign-in on
a box) are kept as a list of what a replacement must not repeat. No new pod feature without asking. Ledger: L995
(L943 answered; L939, L941, L938 carried).

## 2026-11-18 — Nothing that is not Basis runs on the web app's origin (Frits)

**Context:** a toolbox's page was proposed to be hosted beside the web app. A browser separates pages by origin, never
by path: everything a page keeps (local storage, IndexedDB, the service worker) is shared by every page on its origin,
and a script on that origin can use the keys kept there, sealed or not (the root key's wrap key is usable by any
same-origin code). Frits: "make this foolproof". Found while reading for it: the web app itself loaded its NKN library
from a CDN, without an integrity hash and in a different version from the one the transport is tested against.

**Decision:** the web app's origin runs the Basis bundle and nothing else. A toolbox's page, a plugin's view, any
bundle we did not build gets an origin of its own (the realm, `docs/extending.md` §4, is the designed form). The page
loads no script from another origin; its script policy names only its own scripts; the main app refuses to run in
another page's frame. The one exception is a SCREEN address: Telegram's web client and some desktop clients show the
screen's Web App ('Open het scherm') in a frame, a framing page cannot read into a frame of another origin, and a
screen holds one screen's grant, never a person's keys, so a framed screen starts.

**Consequences:** NKN is built into the web app from the installed package. The script policy allows `'unsafe-eval'`
until the item-type validator's checks are compiled ahead of time. A frame rule in a response header waits on the web
app's host (the static host sends no headers today). Whether the web app keeps its address beside the public site
(`onderling.org/basis`, the site's origin) or moves to one of its own is Frits's to decide. When a toolbox's record
names a page, switching it on is refused if that page's origin is the web app's. Ledger: L1041.
## 2026-11-18 — A circle uses an outside toolbox: one op for every tool, placed by the operator, switched on by the admin (Frits decided; Fable ruled the shapes)

**Status:** decided; the door half built (the tool call from the box, `/toolbox`, the words); choices and a screen's
call built 2026-11-19 (the entries of that date below); the screen client a toolbox's own page imports, one file,
built 2026-11-19 (its entry below). A link from Basis to a toolbox's own page is not built.

**Context:** Frits's grocery app (a toolbox) should be usable from the household bot. Nothing in the repo called an
outside agent from the box: `contactSkills.js` turns a contact's skill cards into commands at runtime (web and phone,
the native dialect), and `remoteHandlers.js` binds an op to a remote agent by key on the native path; neither reaches a
bearer-key HTTP endpoint from the box.

**Decision:** the words: a TOOL is one callable function; a TOOLBOX is the program that offers them (it answers when
asked, keeps nothing of the circle, acts for nobody); a DOOR is an input route (Basis, Telegram, a screen); a NODE is a
machine that is on, which doors end at and tools are called from; the household bot is the circle's COMPANION. Tools
never call tools: a person's act calls a tool, and the person's choice becomes an ordinary op. One op reaches every
tool (`tools.useTool {toolbox, tool, input}`), so the bot's closed op map stays closed; the word that reaches a tool is
data of the toolbox. No capability row and no feature per toolbox: switching a toolbox on is the switch. The box's
operator PLACES a toolbox (one file with its name, address and words, beside its key); no chat line carries an
address, a tool id or a key; a placed toolbox is off until the admin's yes in their own private chat. The wire is
current A2A (1.0, JSON-RPC `SendMessage`) through one small client with no dependency: Basis turns to current A2A,
and core's older transport (`packages/core/src/a2a`, an earlier REST draft) keeps its name. A tool's answer that is a list
of things is a schema.org `ItemList` of Things; a list entry made from one refers to it as `{type: its @type, ref: its
identifier}`, as given, with the toolbox beside it as `source` (never identity, so the toolbox's own page and the chat
land on the same entry). The answer borrows the property vocabulary's TERMS (schema.org), not its disclosure policy. A
price shows on a choice's detail line, a total only as the answer to "what does this list cost", and is never stored in
an entry.

**Consequences:** `docs/catalogue/tools.md`. The help phrases for new ops are an op's description until the frozen
phrases move into the descriptions. A key handed over from a person's own app is later work.

---

## 2026-11-19 — An op's weight follows from what it writes, and a door offers by weight; an exception is named on its op (Fable ruled)

**Status:** settled and built for the person's own "+" and the household bot's table.

**Context:** the "+" kept a hand-written fence (an `adminLike` test and four named exceptions), and the household
bot's role columns were a list of op ids with nothing tying them to what an op does. A new op was safe at a door only
if someone remembered to list it.

**Decision:** every op that writes declares `writes: {scope, what}`, and its weight (1 to 6) follows from that and from
`reveals` (`opWeight`); it is never declared by itself. A door offers up to a ceiling: the own "+" up to 3 by default,
set per persona to 0, 1, 2 or 3 and kept on the persona (`_plus.ceiling`, inherited from the general persona, the
strictest of a turn's selves holding); the bot's columns are observer 1 and 2, member up to 3, admin up to 3 and 5. An
op a door offers beyond its column is an exception from a closed list, each named with its reason on its own manifest
row (`botException`), without a chat surface, and with its effect kept in the person's private chat. An op with no
weight is not offered. A toolbox's ops are a circle's control (5): a toolbox decides where the circle's questions go,
and scope is the widest place an op affects, not where its record is kept.
*Amended 2026-12-31 (Frits), see "Through the '+', any op up to circle control is reachable, by a card the app writes",
"The '+' ceiling gains step 4, the default for every persona" and "Settings by conversation: one op over the
declared settings, weighed by the setting it reaches": it read "the own '+' up to 3 by default, set per persona to 0, 1,
2 or 3"; the "+" now offers up to 5 by card, the steps are 0 to 4 with 4 the default; and the settings op is weighed per
call by the setting it reaches, never above its row.*

**Alternatives / why:** *a weight declared per op* would be one more value to keep honest beside `writes`; derived, it
cannot disagree. *Lists per door* (the old fence, the old columns) let a new op through by default and kept the reason
in a reviewer's head. *No exceptions at the bot* would take away a person's own screens and identity link at the door
they use.

**Consequences:** the convention is in `docs/conventions/manifest-standard.md`; tests pin the "+" fence
(`plusModelFence.test.js`) and the bot's columns (`botTableByWeight.test.js`). Code: `packages/app-manifest/src/atoms.js`,
`apps/basis/src/assistant/plusDoor.js`, `apps/basis/src/v2/assistantOps.js`.

---

## 2026-11-19 — A faster crypto implementation is vetted against fixed bytes in the source, never against tweetnacl at start; tweetnacl answers until then and on any refusal (Fable ruled)

**Status:** settled and built for all three: the signature check, secretbox, and signing (2026-11-19: three seeds by
three messages, the key pairs and signatures written as bytes, `SIGNING_VECTORS`), so no install runs tweetnacl.

**Context:** the signature check, signing and key derivation, and secretbox each stand behind a port a shell may fill
with a native implementation (libsodium on the phone, `node:crypto` on the box). The check used to mint a random key
pair and signature with tweetnacl at every install, which is the slow work the port exists to avoid, and on the web it
vetted tweetnacl against itself.

**Decision:** an implementation is taken only if it gives the expected answers on vectors written in the source as
bytes: the twelve Ed25519 edge cases, one honest signature and three refusals for the check; fixed boxes for three
small messages, three forgeries and one 768 KiB message (built from a byte formula, its parts pinned) for secretbox.
Otherwise tweetnacl stays and the answer says why. After the vetting, a call that throws (or a secretbox open the
implementation refuses) is answered by tweetnacl and said once in the log, so a broken native module never breaks a
start or a send. A shell with no implementation that gives the same bytes keeps tweetnacl: the box for secretbox, the
web for signing and secretbox.

**Alternatives / why:** *compare with tweetnacl at start* costs the start what the port saves, and a reference computed
at run time is only as fixed as the library that computes it. *Trust a well-known library without vetting* fails on
the point that made the check strict: Ed25519 libraries disagree on crafted signatures, and a device that answers
differently forks the circle's view. *Small vectors only* would pass a bridge that is wrong for a device-log segment.

**Consequences:** `packages/core/src/crypto/` (`ed25519Strict.js`, `ed25519Sign.js`, `secretbox.js`); guards
`lint-one-signing` and `lint-one-secretbox`. Amends nothing in 2026-11-12's one-rule entry; it says how a faster
equation is admitted.

---

## 2026-11-19 — A toolbox's pictures reach a door only as bytes the box fetched from the toolbox's own host (Frits asked; Fable ruled)

**Status:** settled and built (`fetchThumbs`, `apps/basis/src/v2/toolboxClient.js`).

**Context:** a toolbox's answer names a picture per thing, usually on a shop's own site. A door that loads that URL tells
the shop the person's address and when they looked.

**Decision:** the box fetches the picture, only from the toolbox's own placed host (the origin of its endpoint, with its
key), only jpeg, png or webp by the first bytes, within a size, count and time cap, and only for a door that shows
pictures. It travels on as bytes; the URL never does. Anything else is left out and the thing is shown in words.

**Alternatives / why:** *let the door load the URL* leaks the person to the shop. *Let the box fetch from any host*
widens the box's egress from one host per toolbox to the whole web. *No pictures* was the fallback; a door that shows
them is how people choose groceries.

---

## 2026-11-19 — A toolbox's page is a screen bound to its own toolbox (Fable ruled)

**Status:** settled and built (`apps/basis/src/v2/screenActing.js`, `botScreens.js`).

**Context:** a toolbox's own page calls `tools.useTool` through the household bot as a paired screen of the person. One
list, `BOT_SCREEN_NEVER`, both kept an op off a screen's buttons and made it uncallable by any screen, and a screen's
grant did not say which toolbox it was for.

**Decision:** two lists: what a screen holds without a button (`SCREEN_NO_BUTTON`, where `useTool` is) and what a
screen can never call (`BOT_SCREEN_NEVER`). The pairing offer names its toolbox, an offer for a toolbox that is not on
is refused before anything is asked, and the grant records the toolbox: a call for another toolbox is refused
(`toolbox-not-yours`), and a screen paired without a toolbox gets no `useTool`. An answer too large for one relay
envelope is refused as `answer-too-large`, never cut.

**Alternatives / why:** *one list for both* either gives every screen a button for a raw tool call or takes the call away
from the page that needs it. *An unbound grant* lets one toolbox's page drive another toolbox as the person. *Cutting a
large answer* hands the page a list that looks complete and is not.

---

## 2026-11-19 — A toolbox's page lives on an origin of its own, never beside the Basis web app (Fable ruled)

**Status:** decided; not built. Basis hosts no toolbox page today; where and how one is hosted is Frits's.

**Context:** a toolbox's page keeps its screen key in the browser, and browser storage is per host, not per path.

**Decision:** a toolbox's page is served from an origin of its own (one per toolbox), never from the host of the Basis
web app.

**Alternatives / why:** *a path beside the web app* would let the page's code read the web app's own storage, where a
person's Basis keeps its keys.

---

## 2026-11-19 — Everything a shell writes to the device is sealed, unless it must be read before a key exists (Frits)

**Status:** decided and built (2026-11-20). The stores and the small key-value stores of a person's content are
sealed on every shell. Since 2026-11-25 the ruling sits on each row of the storage register (`seal`), held by
`lint-storage-register` (it replaced `lint-sealed-key-value` and its baseline); the two trust-level vaults, its
last debt, are sealed since the same day (the key holder keeps them readable across a ceremony). What stays readable is listed in `docs/architecture.md`, the Agent home.

**Context:** the agent's vaults and the shells' stores were sealed, but small key-value values the shells write
(settings, caches, marks) were decided one by one, and one of them held the person's own model endpoint with its API
key in plain text.

**Decision:** sealed is the default for whatever a shell writes to the device, with the device's content key
(`apps/basis/src/v2/localStoreSeal.js`). The exception is a value that must be read before that key exists, and what a
paired screen keeps, since a screen holds no content key. A write before the key is refused rather than stored plain;
a read before it says "nothing kept" or waits for the key; an old plain value is resealed once.

**Alternatives / why:** *decide per value* is how a key ended up in plain text: nothing failed when a value was left
out. *Seal only what looks sensitive* asks each writer to judge, and contact ids, circle ids and usage are sensitive
together even where each is not.

**Consequences:** the remaining plain stores are listed in `docs/architecture.md` under "Where the runtime does NOT
match this yet" until the guard holds them.

---

## 2026-11-19 — A toolbox's page is a screen through one client file; a grant that ran out and one taken away are one refusal

**Status:** settled and built (`apps/basis/src/v2/screenClient.js`, built by `apps/basis/scripts/build-screen-client.mjs`).

**Context:** a toolbox's own page, possibly opened from disk, has to pair with the household bot, call `tools.useTool`
as the person and handle every way that can fail. The web app's screen shell already held all of a screen's logic
(`createScreenView`), but only inside the app.

**Decision:** the page imports one ESM file (with its types and version), which is the web app's screen composition
without the paint; no screen logic is copied. Every refusal carries a fixed code from one table (`screenClientCode`),
and a call never throws. A grant that ran out and a grant that was taken away are ONE code, `grant-expired`, since the
page does the same for both: pair again. A toolbox's own failures fold into `toolbox-unreachable`. The client keeps
its storage under a prefix per toolbox, and sign-out removes exactly that.

**Alternatives / why:** *a client written apart from the app* would be a second screen implementation to keep in step.
*Separate codes for expired and revoked* would ask every page to tell apart two cases it handles the same way.
*Throwing on a refusal* leaves each page to catch errors whose
shape it cannot know.

**Consequences:** `docs/catalogue/tools.md`. A screen holds no content key, so what it keeps in the browser is a bearer
credential; that is why a toolbox's page lives on an origin of its own (the entry above).

---

## 2026-11-20 — A toolbox's page may be served from the box itself: localhost only, entered with a one-use entry from the bot's link (Frits decided the reach; Fable ruled the shape)

**Status:** decided; the page server and the entry built (`apps/basis/src/v2/toolboxPages.js`); the https server in
front, its certificate and the address on the home network are the operator's and not built.

**Context:** a toolbox's page needs https (its client uses the browser's `crypto.subtle`) and should be reachable on the
home network only, by the people of the household only. Until now the box opened no port at all.

**Decision:** the box serves a placed toolbox's page from `<data-dir>/toolboxes/<name>/page/`, on 127.0.0.1 only and
only while that toolbox is on; an https server in front, run by the operator, is what the home network reaches. The
link `/scherm <toolbox>` sends carries an ENTRY in its query beside the pairing ticket in its fragment, made together and
equally short-lived, but only when the box serves that page itself. The page server spends the entry once into a cookie
for that toolbox's path (`HttpOnly; Secure; SameSite=Strict`, 30 days) and asks on every request whether the person is
still in the household and their role may use the toolbox. Entries and cookies are rows in a sealed store of the box,
removed when the person is revoked or the toolbox switched off. They decide only who may load the page's files; the
page's data still comes only through its paired grant.

**Alternatives / why:** *serving on the home network directly* needs a certificate in the box's own process and opens a
port before anything checks it. *The ticket alone* would put the pairing secret in the server's request line and logs;
the fragment keeps it in the browser. *A cookie without a server-side row* could not be ended when a person leaves.
*An entry for every placed page* would hand a working secret to a host that is not this box.

**Consequences:** `docs/catalogue/tools.md`. One origin per toolbox (the entry of 2026-11-19) is the front server's to
give (one name or one port per toolbox); the box's page server routes by path and cannot enforce it.

---

## 2026-11-20 — A toolbox's cards: an album per shop with one message under it; slot words in the operator's file (Frits said yes to all three; Fable shaped them)

**Status:** settled and built (`thingCards.js`, `fetchThumbs`, `takeSlots` in `apps/basis/src/v2/`).

**Context:** Frits's first look in Telegram: few pictures, the photos drawn huge (a lone photo is drawn at the chat's
width), and `zoek hagelslag bij Albert Heijn` found a gift card because the whole line went on as the query.

**Decision:** the box fetches pictures for the rows shown as cards first (3 per shop), within the existing caps. Per
shop a door that shows pictures sends ONE group of pictures (Telegram: an album) and ONE message with the numbered
lines and the buttons, since an album carries no buttons; fewer than two pictures send no group. The shared model
(`thingCardGroups`) decides; a door only sends. Phrases that fill a tool parameter are SLOTS on a word in the
operator's placed file (`slots: [{param, list?, values: {value: [phrases]}}]`), taken off the line only as whole words
at its start or end, longest first; Basis knows no shop.

**Alternatives / why:** *one photo per card* is what came out huge. *One picture alone* when a shop has one is drawn
huge too; the words carry it. *The slots on the toolbox's card* would let the toolbox decide what the door hears; the
words are the operator's, so their slots are too. *A phrase anywhere in the line* takes 'bij ah' out of 'koekjes bij ah
bonus'.

## 2026-11-20 — A circle's settings changes are kept for good; the rest of the governance lane still compacts (Fable ruled, on Opus's finding)

**Decision:** a `policy-update` statement on the governance lane is RECORD class: it never expires, while rules changes,
proposals and votes on the same lane keep their audit window and compact into the summary. The exception is one declared
table (`RECORD_STATEMENTS` in `@onderling/item-store`'s `entryKinds.js`), read by the event log's prune through
`retentionOfEntry`; the governance catch-up serves those statements first, so a joiner or a long-away device gets the
whole settings history, never a head alone.

**Why:** a circle's switches bind on every member's device by judging a content statement under the settings in force
when it was made (the content line: each settings change names the content lanes' tips). With the changes compacted
after 14 days, "which settings applied" became unknowable for anything older, and the circle's creation settings (the
first change) lived nowhere durable. A settings change holds no content: the settings, the version, its author, the
proposal that decided it, and the lanes' tips. They are rare and small.

**Alternatives:** *keep the head only* (as before) cannot place a line. *Make the whole governance lane record* keeps
every vote forever for no reader. **Not migrated:** circles whose older changes already compacted keep what they hold
(fresh circles before the alpha); a device holding only a head treats everything older as unknown.

**Addition (2026-11-27, Fable ruled):** the propose, votes and closing of the decision a KEPT settings change names
(`payload.proposalId`, same circle) are kept with it and do not compact (`keptDecisionKeys` / `isKeptDecision` beside
`RECORD_STATEMENTS`, read by the same prune). A device that receives a settings change tallies its decision itself and
never takes a recorded outcome alone, so a joiner after the audit window refused every voted change whose decision had
compacted. Other decisions keep compacting. A governance serve that withholds statements it cannot vouch for now says
how many and which kinds.

**Addition (2026-11-27, the same rule one lane over):** a voted REMOVAL or ROLE CHANGE names its decision the same way
(the membership statement's `payload.proposalId`), and the roster fold re-tallies that proposal (`membershipGateFor`).
The membership statement never expires, so its decision is kept with it (`DECISION_NAMING_STATEMENTS`: the settings
change in the governance lane, `evict` and `role` in the membership lane). Without it a joiner after the window found
no proposal, refused the removal, and showed the removed member on its roster.

## 2026-11-21 — The items lane judges what it applies; each device keeps its own proofs; a served head is taken only when asked (Fable ruled)

**Status:** settled and built (`contentJudge.js`, `contentJudgments.js`, `keptPolicyChanges.js`, `itemsRail.js`,
`frontierReplay.js` in `apps/basis/src/v2/`).

**Decision:** every items statement is judged before it reaches the store, by the settings at its place on the content
line, on every path that applies from the log (the live fan, a catch-up, the re-apply when a store opens). Refused: kept
on the log, not applied. A later settings change that refuses an applied one takes it back locally, never by a
corrective publish: the row is rebuilt from its statements still allowed, in the store's own merge order, so a later
allowed change survives; only where no allowed statement of the row is left does a kept copy of the row as it was come
back. The author's own device takes back too. What a device proved ("behind change k" / "not behind"), which act a
statement was when it arrived (an add of a row not held, a change of a held one), and that kept copy are a SILENT entry
kind on the device's own log (`content-judged`), not a store: never carried (not even to the person's other devices),
accepted from no peer, not mirrored or exported, never counted or a wake; it ages out with the items statements, and a
lost entry only means judging again. The kept settings changes are noted per device, and at a start the rail asks the
settings lane for them. A head a member SERVES at catch-up carries `served: true` inside its signed body; the catch-up
remembers which circles this device asked of which peer (until the last batch, or a window) and hands the rail
`{asked: true}` only then; a served head is taken only when asked, judged only by "the type's app is on", and goes
through the store's causal merge; in a live fan or an unasked batch it is refused.

**Why:** the sender's gate binds only the sender's app. A served head is signed by the server, not the writer: judged
as an add behind no line it was refused wherever adding was off, so a joiner missed the existing rows old members keep.
The act is kept because a later judging cannot read it from the log (the row's making ages out, and a sender picks its
own links).

**Alternatives:** *a sealed store per circle* for the proofs (proposed first): a second place beside the log, named in
every forget list. *Restore the kept copy always*: a take-back of one change would wipe a later allowed one. *Judge a
served head as an act*: the joiner case above. **Residuals** are in `docs/conventions/enforceability.md`.

## 2026-11-26 — A person can lock their own Basis in the browser: optional, a short code allowed, no lock on the phone or the box (Frits decided; Fable briefed, Opus built)

**What:** in the web app a person may switch on a lock and choose a code or a passphrase. From then on the app asks
for it at every open, a reload included, before anything starts. The lock is real: the secret wraps the browser key
door's key (one slot of the passphrase kind, the key derived by Argon2id at 46 MiB and t 2, parameters stored in the
slot), so while it is locked no key in the browser can be used, also not from the developer tools or a copied profile.
A short code is allowed, with a plain line that it stops someone at the computer and not someone who copies the
browser's files. A forgotten code is not recoverable from the device: the way out is "start over" with the recovery
phrase, reachable from the lock screen. Switching the lock on re-keys the door once; the old key is deleted only after
a read back through the new slot. To change the code: switch it off and on again.

**Why:** today whoever has the browser profile has the keys, and anyone at the computer opens the app. A lock that is
only a screen in front of the app would stop neither: the key must not be usable while locked. Optional, because a
person alone at their own computer may not want it; a short code allowed, because a lock nobody switches on protects
nobody (Frits, 2026-11-26).

**Not on the phone or the box:** the phone's key sits in the OS keystore behind the phone's own screen lock; the box
starts unattended and has no person to ask. Both doors answer `unlocked` and have nothing to open.

**Alternatives:** *a code screen without the wrap*: stops nobody who opens the developer tools. *The backup's 64 MiB at
t 3*: about two seconds at every open in a browser (measured 2.08 s). *A passkey*, *an idle lock*, *changing the code
in place*: later, in the full design; the slot format (an array with a `kind`) leaves room for them.

## 2026-11-27 — A closed decision stands on its admin's closing (Fable ruled; Frits confirmed)

**Decision:** a CLOSED decision is tallied against the members its closing counted, when an admin signed that closing
(an admin on the roster now). The admin who closes a decision names the members it tallied against AND the role each
had then, signed in the closing (`counted` on the resolve: ref and role); the tally uses those roles, never today's, so
a promotion or a departure since changes nothing (admin-quorum counts the full admin set). A closing signed by anyone else, or one that names no members, keeps the roster as
it is now. When two closings compete, an admin's wins over anyone else's. OPEN decisions are unchanged: the
2026-11-15 entry ("No vote freeze") still holds for them, and the "joined since" line informs only.

**Why:** every device re-tallied every decision against the roster as it is NOW, open or closed. A settings change voted
1 of 1 needed 2 of 2 after one join, and every device refused it, the deciding admin's own included: one join quietly
undid the circle's decisions (two phones and a browser walk, 2026-11-27). The join's own time could not mark the line:
a same-device redeem signs the join as the joiner, with the joiner's clock, so a joiner could backdate itself into
every closed decision.

**The price:** an admin can close a decision on a roster of their choosing. An admin who admits alone could already
reach any roster by admitting, so this gives an admin nothing new. Governed admissions (after the alpha) remove both.
The closer must be an admin on the roster NOW: when the closing admin leaves or loses the role, their closed decisions
are counted against today's roster again (open, after the alpha: it needs governed admissions or a provable order of
roles).

**Alternatives:** *the join's signed time against the closing's*: a joiner sets its own join's time. *A device keeps a
change it kept once*: does not converge (a late joiner never saw the smaller roster). *Leave it*: a circle on
member-vote loses its decided settings at every join.

Where it lives: `apps/basis/src/v2/governanceReceiverGate.js` (`tallyRosterOf`), `governanceLog.js` (the closing's
`counted`, an admin's closing first), `governanceOrchestrator.js` (the closer names its roster).

## 2026-11-28 — A circle's name lives in its rules doc (Fable ruled, on Opus's reading)

**Decision:** a circle's name is `rules.name` in its rules doc. The maker writes it (`createGroupV2`), a rules change
keeps it (`editGroupRules` carries the current name on when the saved doc has none), and a rename is a rules change under
the circle's own rules: no second mechanism. A rules head's text follows the name. The ONE name read
(`circleNamesFromRules`, `@onderling/circles`) is the highest-version rules head that carries a name: `rules.name`, or,
for a head from before, its text unless that text is the circle's key or a joiner's placeholder. Every place that shows
a circle's name reads it through that one function (`listMyCircles`' `names`, which the shells, the invite and the
recovery file's screen read).

**Why:** a name is a fact of the circle that every member must agree on, so it belongs to the item that already travels
to every member and folds by version. Measured over a real agent: a rules change wrote a newer head whose text was the
circle's key, and the old read took the FIRST rules row, so a real rename would never have shown, and a nameless newer
head would have shown the key had the read taken the newest.

**Alternatives:** *the name in the registry's membership record*: it never carried one (`normaliseCircleMembership`
keeps address, handle, proof, relays, key, sight), and it is one person's record, not the circle's. *A separate name
item*: a second writer of a governance fact beside the rules doc.

Where it lives: `packages/circles/src/circleName.js`, `packages/circles/src/circleCreate.js`,
`apps/pinboard/src/skills/index.js` (`listMyCircles`, `editGroupRules`).

## 2026-11-30 — With a pod attached, the person's history rides along: the history mirror is on by default (Frits decided; Fable ruled the shape, Opus built)

**Decision:** the history mirror (`history.mirror`) is ON by default. It runs only with a pod session, so in effect it is
on once a pod is attached, and a person can turn it off. The mirror copies the device log to the person's own pod,
sealed: their messages, their circles and their memberships, the founding statement and every removal included. A
restored device hydrates that history ONCE, by its own mark (`history-hydrated` in the sealed host vault), not "only
into an empty log". The shells write what is waiting when the app is put away (`flushOnLeave`: the local stores and the
mirror). Frits, 2026-11-30: *"Turning on the history mirror by default after signing in to a pod sounds great, as that
is one of the promises of attaching a pod."* and, on a restore: *"restoring without history is barely restoring."*

**Why:** a restore from the registry snapshot alone brought back the circle list and not the circle: a founder of a
circle they made alone came back with no role, no name and no invite (measured on the phone and in a walk over the
pod copy), because the snapshot leaves the membership trail out. The log carries membership as signed statements, and a restore
checks each one as an arrival, so with the mirror on the restored founder is admin again (measured). The old empty-log
rule skipped the whole restore after a single setting changed before the pod door opened (measured,
`historyMirrorByDefault.test.js`).

**What it closes and what it does not:** this is the fix for a pod-restored founder who is no longer admin. The
registry snapshot stays the quick start only: it is NOT widened. Its member-list switch (`pod.carriesMemberLists`)
stays OFF and is to be REMOVED, with the snapshot's roster part, after the alpha: the log carries membership.
*(Reversed for the member list on 2026-12-25, Frits decided: the switch stays and is ON by default; see that entry.)* A phone
lost while offline loses what it did offline: the mirror can only write when the pod can be reached (said, not fixed).

**Alternatives:** *carry each circle's own rows in the snapshot always*: a second carrier of membership beside the log,
older than the circle the moment it is written. *Keep the mirror opt-in*: a restore without history, which Frits ruled
out.

Where it lives: `apps/basis/src/v2/paramsService.js` (the default), realAgent's `historyMirrorSync` (the hydrate mark)
and `flushHistoryMirror`, `apps/basis/src/v2/flushOnLeave.js` (both shells), `apps/basis/src/v2/historyMirror.js`.

## 2026-12-02 — Several people or personas on one pod: each person's Basis copies sit in their own opaque space (Frits decided; Opus built)

**Decision:** several people or personas, each with their own keys, may use one pod (Frits, 2026-11-27: no rule of one
pod per person, no check at sign-in, Basis reads and judges nothing outside its own names). Everything Basis keeps on a
pod for a person (the settings mirror's `shared.json` and device files, the history mirror's lanes and its `head.json`)
sits under `s/<40 hex>/`, a name derived from the person's recovery seal identity (a hash over a deterministic signature,
domain `onderling-pod-space-v1`), the identity those copies are sealed to. Every device of the person derives the same
name; another person cannot compute it; the host learns only that a space exists. The registry's copy keeps its own
opaque name (`registryPodName`, its own domain), one resource beside the space.

**Why:** with fixed paths the second person on a pod had their settings HELD (the pod copy would not open under their
key, so nothing of theirs was ever mirrored), the history head was last-writer-wins, and a restore listed the other
person's batches, could not open them and answered `failed`, which kept the restore's hold.

**What it does not do:** the pod login and the host still see that the spaces share one pod; separation is by key and
name, not by access control. A file Basis cannot open is left alone. No compatibility: copies written under the old fixed
paths are not read (a pod written before this change restores its circle list, through the registry, but not its
settings or history). Built in `apps/basis/src/v2/podSpace.js`, wired in `realAgent`; pinned by
`apps/basis/test/personasShareOnePod.test.js`.


## 2026-12-03 — A restored device holds its own statements until its history answered; a circle it founds meanwhile is not held (Fable ruled, on Opus's probe)

**Decision:** a device restored or enrolled from the person's phrase starts under the restore's hold: it signs nothing as
an address the registry lists in a circle until that history has answered (the pod's history read, or a catch-up that
answered the lane in full). A circle the device FOUNDS while held is the one exception the hold knows itself: its address
has no history before its own creation, so nothing can fork. Only a real founding counts: the creation passes the same
check as any statement (the registry did not list the circle at that moment); a creation for a circle the registry
already lists is held like the rest. From the founding on, every lane of that circle chains. The founded circles are kept
in the hold's own mark, so a restart between the founding and the first invite does not hold the founder again. A
statement the hold refuses is logged, never dropped in silence.

A vote or a proposal can decide at once, and what it enacts is signed on other lanes (added 2026-12-19): a removal and a
role on the membership lane, the key change on the key lane. So a governance act waits until all three answered, or says
the history is still loading. A decision enacted when it is seen stays open until then. Before, it waited for the
governance lane alone: a removal said "done" while nobody was removed.

**Why:** before this, the creation slipped through (the registry row is written right after it) and the founder's next
statements, the newcomer's join and role, were held for good. A box enrolled by phrase that made a pair circle with a
contact never admitted the contact, and the contact's reply reached none of the person's devices.

**Alternatives:** *mark each lane of the founded circle answered* (`answerCircle` per lane): lost on a restart, and a lane
added later is not covered. *Exempt any creation whose local lane is empty*: on a restored device every old circle's lane
is empty too, so it would let a fork through.

**Open:** a creation a non-point device hands to a point that is itself held is judged on the point by the same check,
and can be held when the founder's circle-follow carry wrote the point's registry row first. Where it lives:
`apps/basis/src/v2/restoreHold.js`, its wiring in realAgent (`mayChain`, the hold's mark), the log line in
`apps/basis/src/v2/circleEntryRail.js`; pinned by `apps/basis/test/v2/restoreHold.test.js` and
`apps/basis/test/heldFounderAdmits.relay.test.js`.

## 2026-12-03 — NKN per persona, switched on by the person; a contact chat may ride it (Frits decided; Fable ruled the shape)

Two people can reach each other over NKN when no relay is available, and privacy is not given up for it.

**One NKN address per persona, never the main identity's.** The persona's NKN key is derived from the persona's SECRET under a label; the contact card carries the resulting address, signed by the card's key. No NKN address or seed is computed from public material: until this decision the seed was made from the identity's public key, so anyone holding a chat key could open a client on that person's NKN address and see who wrote to them and when (not the content). A fitness test holds that no NKN seed follows from a public key.

**NKN is off until the person switches it on:** per contact, for an hour, a day, a week or always; for the persona itself, always; and for "my own devices", as one more entry with the same periods. A client runs only while one of those says on, also for a person with no connection point. One reader answers "is NKN on for this persona now"; a later rule (on by itself without a connection point) is one more value in that reader, nothing else. Someone with no connection point and NKN off can be reached by nobody, and the app says so.

**A pair circle may ride NKN** between the two personas' NKN addresses. This amends 2026-07-28 ("NKN reaches a person; a circle is reached through a relay or through its pod"): a contact chat is a pair circle, so the old rule left two people without a relay unable to continue a contact made nearby. Larger circles stay on relays and pods; `supportsAliases` stays false.

**The main-address fallback is retired for NKN:** nothing speaks over NKN as the main identity. What that client carried moves to the persona: an invite made with no connection point carries the NKN address of the persona that admins and keeps NKN on for that persona until the invite ends, and the admin is told so.

**The card lists its routes,** and when sharing a contact each route is a tick, with at least one left on. A sender who has a relay reads from the card that a contact has only NKN, and is asked to switch NKN on for that person.

Cost, accepted: every persona with NKN on is one more client on the device; a person who never switches it on and has no connection point is unreachable.

## 2026-12-04 — A new address for a member needs the member's own signature (Fable ruled, on Opus's read)

**Status:** decided; built with this entry. AMENDED 2026-12-14: the signature is the member's current person key, not the member key.
AMENDED 2026-12-16: an announcement never makes a member (at the end of this entry).

**Context:** the proof that an address belongs to a member in a circle is signed by the ADDRESS's key over circle,
address and member (2026-11-14). The member's own key signed nothing. So anyone who could reach a device could mint a
fresh address key, sign a proof naming an existing member, and announce it: the device moved that member's row to the
new address, sent their messages there, and let that key through as the member. Found while closing the stranger
writes (the inbound table's read of 2026-12-04); a stranger could no longer make a NEW row, but could still take an
existing one.

**Decision:** an announcement carries `memberProof`: the member's own key's signature over the same link message. A
device keeps a NEW address for a member already on its roster only when `memberProof` verifies against the member key
on that row. The member signs where it states its address: on its own announcement and in its join (the redeem
request). The roster row keeps the signature beside the address it came with, so a relay built from the row (the
admin's re-tell to a member who missed the join, a person's other device) carries it on unchanged. Whoever carries
it, it is checked against the member key: nobody's relay is trusted, the admin's included. An announcement without the
field is refused for a new address and kept for one the row already holds. A row that does not exist yet keeps its
own rule: only from a sender on that circle's roster, or one of the person's own devices.

**Why:** the link now holds from both sides: the address says "I am this member's", the member says "this address is
mine". Either alone can be made by someone else.

**Alternatives:** *a sender rule alone* (only from the member, a co-member, or my own device): it breaks a restored
device rejoining as its persona (a key nobody knows yet), and it trusts every co-member with every other member's
row. *The self's device list as the vouch:* only the person's own devices hold it. *The identity link:* it is not
per circle and names no circle address.

**Alternatives, also:** *the field on the member's own announcement only:* a member who missed a join learns the
newcomer's address only from the admin's re-tell, so they would wait for the newcomer's next start (four relay walks
red).
*The admin's relay counts as a vouch:* a second rule, and an admin's device taken over could move any member.

**Open:** the founder's own address has no join; it reaches others through its own announcement. Pinned by `apps/basis/test/memberKeyOnEveryDevice.test.js` (an enrolled and a restored
device both hold the member key). The wire changes
with this (the next release breaks the wire anyway); circles keep their rows, a device on an older build cannot
announce a new address to a newer one.

**Amended 2026-12-16: only a folded join makes a member (Fable ruled).** This replaces "A row that does not exist yet
keeps its own rule". An announcement brings an address and never a membership, with or without a device log:
- An address for someone who is not a member here is kept on the trail (from a member or an own device only, as before).
  It gives them no row, no voice and no key, and the announcement is answered as not taken yet.
  The same for someone who was a member and is out: the address is kept in an announce row of its own, never in the
  row of the join they made before (2026-12-17; written there, it stood on their row when they were let in again).
- When their join folds, the kept address counts only if it is shown to be theirs: the join that let them in names it
  (the admin checked it and signed it), until their person key changes; or the member's current person key vouched for
  it. Any other falls away. The check that ties a signature to a member, which reads the trail without the fold, asks
  the same of an announced address.
- A join a person signs themselves stands on an admission row only, never on the row an announcement made.
- One exception, on one device only: the person whose device it is. A device just added knows itself only from its own
  announcement until its circle's record arrives, and with no roster it would hold back the answer that brings it.
  That row says no role, so an admin's restored device may still let people in on an invite it holds: it refuses only
  when it has read that the person left, was removed, or was made a plain member again; also when they were let in
  again afterwards, until somebody makes them an admin.

*Alternative:* refuse an early announcement outright: a newcomer whose address arrives before their join would then be
unreachable until the next announcement.

## 2026-12-04 — After a fork, an admission gives the voice back for the new address it names (Frits decided)

**Status:** decided; built with this entry.

**Context:** a key that signs two statements off one parent (a fork) is taken as stolen: the person is removed at the
fork, and nothing their key signs from there counts (2026-09-25). An admin could admit them again, but the discount
was by person and had no end: back on the roster, nothing they signed counted, on the forked key or a new device's,
and they could not even leave. A legitimate restore can fork (a restored device signing before its history arrived).

**Decision:** an admission of the forked person, signed by someone else and causally after the fork, that names the
address it admits (the joiner's proven circle address, which an admin's join from a redeem now carries) gives the
person's voice back for what THAT address signs after the admission. The forked key stays dead: an admission naming
a key that signed the fork gives it nothing, and the person cannot name their own way back. Only an admission the
fold ACCEPTS counts (a plain member's or a removed person's join names nothing), decided in the fold's own order. An
address given back that forks in turn is dead from that fork and puts the person out again, as the first fork did; a
further admission naming another address is the way back again. A key already dead that forks again removes nobody.

**Why:** the circle decides whom to trust again (an admin admits), and the trust goes to a key that did not fork.

**Alternatives:** *no way back* (as before): a person put out by a restore stays unheard for good. *Lift the discount
for the person:* the stolen key would be heard again too.

**Open:** an end-to-end walk (a fork, a re-admission by code, the new device heard on every member's device) is not
written yet; the fold and the writer are tested on their own.

## 2026-12-05 — A restored device does not keep the recovery phrase (Frits decided)

**Status:** built; also when the ceremony's last step (the key door taking the device's own key) fails: the device
is put back as it was before and the person is told the restore did not finish, never left holding the root.

**Decision:** a device restored from the recovery phrase uses the words once and does not keep the seed behind them,
like a device added from another device. It cannot show the words again; My data says so in plain words, and that
the written-down words still work. Only a device that holds the owner root shows them (`revealOwnerPhrase`).

**Why:** a phone that is taken while unlocked cannot give the words away.

**Alternatives:** *a restored device keeps the seed like a first device* and can show the words: one rule for every
full device, more to lose with the phone. Parked to consider after the alpha.

## 2026-12-06 — A forked key's acts on others count only from before its fork; the retire's new address is clean (Fable ruled, on Opus's read)

**Status:** decided; built for the rules and settings lanes, the roster read and the items lane's admin moderation (an
admin's change or removal of someone else's row). A fork is read from the spine lanes only (membership, governance),
where one device per person signs; the items lane is any-device under the persona's one circle key, so two siblings
there are two devices, not a fork.

**Context:** two checks of a fork disagreed. The membership rail marks a person disputed for two statements off one
parent of any kind, but only from statements whose binding to the person still holds. The roster fold removes the
author of a fork it sees. A restore that chains from an older head forks the old address, and its retire moves the
person to a new one. On the next read the old sibling no longer binds, so neither check saw the fork, and a key that
had forked kept an admin's reach over the rules. The dispute was also by person with no end. Applied as it was, an
honest restored admin would have lost authority for good.

**Decision:** the rail names the **forked key** from the signatures alone (whatever it binds to now), with each parent
it forked off. What that key signs **acting on others** (a rules or settings change, an admission, a removal, a role
change) counts only when it is the fork's parent or a causal ancestor of it (through parents and deps, on any lane).
Concurrent with or after either sibling, it does not count. This is read from the statements alone, so every device
that holds them judges the same. So that an honest act on one lane can be placed before a fork on the other, a statement
on the membership or governance lane also names its author's own heads on the other one and on the items lane, in its signed payload
(`laneHeads`). It is not a parent (`deps` stays this lane's own: the fold's depth and the gap ask read those), so a
receiver asks nobody for it. Statements signed before this link stay unplaceable across lanes. The person stays on the roster; their own acts stand. **What lifts it:** the
person's next address, admitted by the retire ceremony (it takes the phrase, which a thief does not have), never
forked, so what it signs counts. Votes are still discounted by the person's ref (`disputed`). A fork the roster fold
sees still removes the author there (2026-09-25, 2026-12-04).

*Amended 2027-01-02, see "A retirement cuts the future at once; the cut of the past waits while its chain has a gap":
while the chain back to the named end has a gap, arrival position stands in.*

**A statement of the phrase is not the key's act (2026-12-24):** a retirement (`address-revoke`) and a person key bind by
the root's reveal, checked before the roster reads them, whoever's key signed the envelope. So a fork of that key does
not take them away. Otherwise a lost phone, which holds the retired address's key, undid its own retirement with one
statement off the same parent. The exemption is by the statement's kind, never by a field on it: a field is the signer's
to add. Where an address has two retirements that say differently where it stopped, the earlier in its chain counts, on
every device, in whatever order they came.

**Why:** a fork proves the key, not the person, is no longer trusted. A causal cut keeps what the key did before the
fork (an old removal stays a removal) and is the same on every device. Arrival order would differ per device for good.

**Alternatives:** *skip every act the forked key ever signed:* an honest restorer's old removals undone, the removed
back in. *Skip by arrival order:* devices fold differently for good. *Only membership-kind forks count* (the old
reading): a forked key keeps its reach over the rules.

## 2026-12-07 — A re-key says the next address on the membership lane, before it retires the old one (Fable ruled, on Opus's read)

**Status:** decided; built with this entry.

**Context:** a re-key introduced the next circle address by a live announcement only, then retired the old address
on the membership lane. A member that missed the announcement (its phone off for two re-keys, or its device not yet
admitting the sender) folded the retirement from catch-up and ended with a retired address and no live one: nothing
on the lane named the successor, and the address it still held for the person was refused from then on. Found by a
red test that keeps a member off the bus through two re-keys (red 2 to 3 runs in 6).

**Decision:** the re-key appends the member's own `membership.address` statement for the next address (address, link
proof, `primary`), said by the address being left while it still binds, before the retirement. This is the kind the
2026-10-25 decision named and had not built: an address enters a row through its member's own statement, the fold
admits it only when the link proof verifies and only on the author's own row, and a `primary` statement moves the
primary (the last one in the fold's order). The statement is signed by the member's address on the row, so it carries
the member's own signature as 2026-12-04 asks of a new address. The retirement still never waits for anything: deny-wins
folds at once, and a retired address never comes back through a statement. Beside it, a device keeps hearing at an
address it moved off while it holds that key (the sender check records the circle's roster there too, the same members),
so a member's catch-up request sent to the old address is answered.

**Why:** the retirement is on the lane, so its successor must be too: catch-up then always brings both, in any order.

**Alternatives:** *the successor inside the retirement's payload:* a second path that writes an address, against
2026-10-25 ("no other path may touch these fields"). *The retirement waits until the successor is admitted:* an
attacker stalls a retirement by withholding a message. *The announcement rides the lane's catch-up:* announcements are
not lane statements and carry no chain.

**Open:** a join's address and a second device's address still enter by announcement and the join's payload only.
A re-key run on a device that does not sign for the circle at that moment: settled on 2026-12-25, "A removal waits until this
device has caught up" and "A removal while another device signs".

## 2026-12-07 — A proposal's close counts from an admin or its own proposer; a close this device folded from an admin stays counted (Fable ruled, on Opus's read)

**Status:** decided; built with this entry.

**Context:** the governance fold took a close (`resolve`) from anyone. It ranked an admin's above another's, but with
no admin close a plain member's stood, and a closed proposal is frozen on every device: the admin's sweep skips it,
`tally` returns its recorded status without enacting, `override` refuses, and no admin path closes it again. So any
member held a veto over every vote, and could show an outcome ("approved", "rejected") nobody decided. The receiver
gate was not skewed: it tallies a closed decision from its votes again.

**Decision:** a close folds only from an admin (it enacts or rejects) or from the proposal's own proposer, withdrawing
it (never recording it approved); anyone else's is not folded, in any arrival order. `governance.resolve` is accepted
from `['self', 'admin']`, with a hostile journey. "Admin" is read off the roster as it is now, OR the close is one
this device already folded while its author was an admin: that close is noted on the device's own log
(`governance-close-kept`, a silent record kind, never dropped, never carried; `keptCloses.js`), and every governance
fold reads those (a fitness test holds that each `foldGovernance` call passes them). Competing closes rank: an admin's now,
then a kept one (it holds its proposal closed when nothing better exists, never beats a current admin's), then the
proposer's withdrawal; the smallest hash within a rank. Without it, a close by an admin
who was demoted or removed since would stop counting, and its proposal would open again: the admin's sweep would enact
it a second time, and an op that then refuses would record a rejection nobody made. The settings changes live by the
same rule (today's admins, the result kept: their head is stored).

**Why:** only an admin enacts, and a proposer may take back their own word; a member closing someone else's proposal
is a veto the circle never gave.

**Risk, named:** the kept closes are per device. A device that first folds a close after its author's demotion (a late
joiner, a phone offline through the demotion, a fresh or restored device) does not count it, and disagrees with a
device that folded it before. Judging each governance statement's authority at its causal place (its `laneHeads`
against the roles fold) makes every device agree; that is a row (L1430), for settings changes and closes together.

**Alternatives:** *today's admins alone:* reopens every proposal an admin closed and left. *Any former admin:* a
demoted admin could still close what comes after the demotion. *The closer's role from the close's own `counted`:*
the closer signs that list itself.

## 2026-12-07 — A device keeps the one circle root it moved off, so a member who missed a re-key reaches it after a restart (Fable ruled, on Opus's read)

**Status:** decided; built with this entry.

**Context:** a re-key moves this device to a new address in each circle. A member who was away through it knows only
the old one. While the device runs, it keeps listening at the old address and hands the member over (it speaks to
it from there and introduces the new address again). A restart ended that: the vault slot held only the current
root, so the restarted device held no key for the old address. It could neither listen there nor speak from it,
and what it had held for the away member died with the run. In a circle of two, no one else carries the new address
over.

**Decision:** the persona's vault slot keeps exactly ONE previous root `{epoch, seed}` beside the current one,
sealed the same way, never logged or mirrored. The next re-key replaces it; a step back to an earlier epoch and a
restore keep none. With it, after a restart the device:

- re-installs the previous root's per-circle identities (so what is sealed to the old address opens);
- registers the old address on the relays that circle rides, beside the current one, never on another circle's;
- hands a member that writes there over to the current address at once.

It signs nothing in the circle with the old key; only the envelope of the hand-over is.

**Why:** the hand-over is the only path for the member of a two-person circle, and a restart is ordinary (a phone
that is closed). The seed adds no exposure: the revoked device that the re-key answered knew it already.

**Path through a third member (kept):** a device without the previous root (restored, fresh) still reaches the
member through the lane: the next address is said there as a `membership.address` statement, which a third member's
catch-up carries over.

**Not done here:** after a circle is left, the old address stays registered on its relay (traffic to it meets no
roster and is refused) until the next re-key replaces it. Taking it off would add it to every leave path.

## 2026-12-07 — A retired address's key version binds when the live chain builds on it (Fable ruled, on Opus's finding)

**Context:** a retired address binds on content lanes by position: what landed on a device before the retirement did.
A statement arriving has no position, so a device that folded a re-key's retirement before the key versions the old
address signed refused them all. Measured: a member catching up after a re-key held only the new version, and a box
that heard its own rotations after its retirement refused two of them; what was sealed under those versions was
unreadable there.

**Decision:** on the key lane only, a retired address's version binds when a version bound by an address that is not
retired descends from it, through parents (its author's `parentHash` and its `deps`), among the statements the lane
holds. Never a tip with no such descendant. The authority rule (who may establish, who may rotate) is applied first, the
same as for any version. A version refused only because its live descendant has not landed yet is kept by the rail, in
memory and bounded per circle (`keys.keptAwaitingDescendantPerCircle`, 16: each landing judges every kept one again), and judged again each time a statement lands; a
restart loses it, and the lane's catch-up brings it again. Chat, items and grants keep the position rule.

**Why:** the key chain is what every later message is opened with; losing a version loses what was sealed under it.
A live address building on an old version vouches for it. A thief holding the retired key can sign, but nothing live
builds on what it signs.

**Risk, named:** a version the old address signed after its retirement that a live version then builds on binds; only
an honest live signer builds on it, and it signed what it held. The fork rule and the recipients fold see only bound
statements: a forgery is refused at ingest, so it never shows as a fork of the old chain.

**Alternatives:** *the position rule alone:* the case above. *Asking the circle again when a parent is missing (the gap
ask):* tried; in the box's forced order it asked one peer and the version did not come back. *Binding every retired
address's version:* a thief's forgery would bind.

## 2026-12-11 — What a member brings is set once, by the join that admitted them, and signed by them (Fable ruled, on Opus's finding)

**Status:** decided; built with this entry.

**Context:** two things on a member's row say who they are beyond the address: the commitment to their phrase (who may
retire their devices) and their person key. Both could be set by things that prove too little. The commitment rode an
address announcement, signed by the circle's key, which every full device of the person holds. The person key rode any
join or creation, unsigned by the member, and the highest version won. So a device that was enrolled, and later lost,
could give its person a key of its own without the phrase.

**Decision:** what a member brings is one pair, the commitment and the first person key, signed by the member's own key
over the circle and the member (`joinPair`). It counts from two places only: a join that the fold accepts and that
somebody else signed, or a founder's own creation of the circle. The first that counts is the one; a later one changes
neither. An admin's later fork does not take it away: the pair is the member's own signature. A join a person signs
for themselves sets none. An announcement and the roster seed carry no commitment. Every
later person key needs the phrase (a root reveal against the commitment), as before.

**This is the static key naming at first contact, never later:** the member names the phrase that speaks for them once,
when they come in, and the circle keeps that name. After it, only that phrase changes anything.

**Why:** the member's signature says the pair is theirs, so an admin cannot hand a member a key; the other signer says
it came with an admission, so the member's own lost device cannot hand itself one.

**Alternatives:** *the member's signature alone:* a device of the person holds that key, so it signs a new pair.
*The highest version wins:* a version is a number anybody can write. *The announcement keeps the commitment:* it is
signed by a key a lost device keeps.

**Amends:** 2026-10-25 (the commitment rides the person-key statement, first one wins): it rides the join. 2026-12-04
(a new address needs the member's own signature) stands, and what it says about the admin's relay holds here too: the
admin carries the pair, and the pair is checked against the member's key.

## 2026-12-13 — A circle's founder is the one its id names (Fable ruled, on Opus's read)

**Status:** decided; built with this entry.

**Context:** a circle's founder was whoever wrote a creation statement for it, or whoever confirmed its first admissions.
A device of the founder that was lost, and not revoked, holds the founder's member key, so it could write a second
creation at a place in the lane that comes first, carrying a commitment and a person key of its own. Nothing in the lane
said which creation was the real one.

**Decision:** a circle's id is made from the facts of its creation: the founder's member key, the commitment to their
phrase, their first person key and a nonce (`core/identity/foundingId.js`). Every way of making a circle mints its id
that way and keeps the facts. The founder is the author of a creation whose signed pair says facts that give the id, and
nobody else: confirming admissions founds nothing, and neither does a creation for an id somebody chose. The founder's
pair (whose phrase speaks for them, their first person key) comes from that creation only. A creation that gives the id
can be said again by a lost device; what the founder says about themselves in it (their address, handle and kind) counts
only while every such creation says the same, and none of it counts once two disagree.

A founder who leaves is gone like any member: a second creation, the real one said again, or their own join without an
invite does not bring them back, and the other admins, or the caretaker, carry on. A founder let in again by an admin is
a member, and keeps the pair of their creation. A device that does not hold a circle's creation yet knows no founder
there: it shows the members its lane admits, and an act that needs the founder waits for the creation to arrive.

**Why:** the id is the one fact every member already holds and nobody can change. Binding the founder to it ends the
question of which creation came first: only one gives the id, and a lost device cannot make another that does.

**Alternatives:** *the first creation by place in the lane:* a parentless creation has no place. *The lowest hash:* a
lost device can search for one. *Creations that disagree set nothing (the rule of 2026-12-11):* it held the pair back
but left the circle with a founder whose phrase spoke for nothing.

**What it does not stop:** two people who each deleted the circle they shared (a pair circle) are first contacts
again. The next invite makes a new circle, and a lost device that was not revoked can be the one to make it: nothing on
either side remembers the other by then. And a founder's lost device that was not revoked can say the real creation
again with an address of its own: it cannot take the founder's place that way, but the two creations then disagree, and
the founder's row shows no address from either until the founder's retire (with the phrase) says the address it moves
to and retires the lost one (`circleIdGate.test.js`). Until then members reach the founder by nothing on that row.

**Amends:** 2026-12-11 (what a member brings is set once): a founder's pair comes from the creation that gives the id,
not from the first creation that agrees with the others.

**Amended 2026-12-16 (Fable ruled): the creation proves itself.** A founder never joins, so a device let in by another
admin had nobody's statement for the founder's address. The creation now also carries
the word of the founder's first person key over the address it is written from (`memberProof`). It binds when its pair
gives the id and that word verifies under the pair's person key (`creationProof.js`). The word ages like every other
(2026-12-14): a lost device keeps that key, so once a later person key is read, an address binds by that version's word
or up to its retirement's cut. "Refuse a second creation where one has landed" was left out: the order of arrival would
decide. A creation written before this carries no word; those circles are not repaired.

## 2026-12-13 — The first device stops keeping the root once the words are typed back, and the reveal asks for the device's own lock (Frits decided; Fable ruled the shape)

**Status:** decided; built for the web with this entry, then the phone's screens and the phone's lock.

**Context:** the device where an account was created was the one device that kept the root, for as long as it lived. It
could show the words again with one tap on an unlocked screen, and nothing asked the person to prove they had written
them down. The reveal op's own comment said it took nothing on purpose: "possession of an unlocked device IS the
authority, and asking for a secret to reveal a secret would be theatre". No entry here recorded that stance.

**Decision:** once the person types EVERY word of the phrase back (household `confirmOwnerPhrase`), the device makes the
same cutover a phrase ceremony makes: its storage is resealed under its own key, its delegation is written, and the root
is dropped, and it is handed what a phrase ceremony hands (every persona it ran, their person keys, the recovery seal), so it
still adds a device and exports a recovery file. Its next start is a delegation start; the words cannot be shown on it again. "Check my words" stays, on any
device: the typed words are compared with the authority the device speaks as, without the network, and the root they
make is dropped at once (`restoreOwnerPhrase` with `checkOnly`). Until the words are typed back, the reveal asks for the
device's own lock where one is set, checked in the op, so a call that goes past the screen asks too: a browser's lock
code (`revealOwnerPhrase` `lockCode`), the phone's screen lock through the phone's own prompt (the device credential
counts, not biometrics only; the op takes no code there). A device without a lock is told so and offered one.

**Why:** the device's lock is not the secret being shown. It is the difference between a device picked up unlocked and
a person who knows its code. And a root kept for good on the first device makes that one device worth more to a thief
than any other; typing every word back (not two of them) is also the only way to find a copying mistake before the day
of need.

**What it does not stop:** a check inside the op runs in the same process as the key. It stops the tap and the console
line; it does not stop a person with tools on an unlocked browser. Nor does it slow a guess: a short lock code can be
tried by a console loop, about a second a try (the lock's key derivation), so a four-digit code falls within hours.
What would stop both is storage: the root on a device that has
not confirmed kept under a key only the unlock releases (the phone's keystore with user authentication, the browser's
lock slot). Not built here: larger than this step. After the cutover no device can show the words; the paper is the
only copy until a second factor exists.

**Alternatives:** *two words typed back:* they check 2 of 24, and a mistake elsewhere shows only on the day of need.
*Keep the root and only ask the lock:* the first device stays the one worth stealing.

**Amends:** the reveal's stance in `apps/household/manifest.js` (that it takes nothing), which had no entry here.

## 2026-12-14 — A member's word for a new address is signed by their current person key, not the member key (Frits decided; Fable's proposal)

**Status:** decided; built with this entry. Amends 2026-12-04 (a new address for a member needs the member's own
signature): what signs changes, the rule stays.

**Context:** since 2026-12-04 a new address goes on a member's row only with `memberProof`, the member's own signature
over it, made with the member key. Every device of the person holds that key, a lost one and a revoked one too, and it
never changes. So a revoked device could still vouch for an address of its own, at any member who had not folded the
revoke yet, and the address stayed on the row after the fold. The person key is the key a revoke rotates (2026-09-16):
after the rotation, the key a lost device holds is an old version.

**Decision:** `memberProof` is signed by the person key the device holds now, over the circle, the address, the member
and the key's version, and it names that version (`<version>:<signature>`). A receiver checks it against the person key
the member's row shows, at that version, and nothing else: an older version is refused for good; a newer one is a
rotation this device has not folded yet, so the announcement is answered as not taken and the copy that comes again
after the fold is taken. A row with no person key takes no new address; a word
that names a key version is then answered as not yet, so the copy comes again once the join is folded (2026-12-16). At the join the proof is checked against the
first person key the joiner's own pair brings (2026-12-11). A device that holds no person key vouches for nothing.

An announcement vouched at a newer version than the receiver folded carries the root-revealed statement that made it
current; the receiver's own lane checks that statement and folds it, then the proof is checked again.

**Why:** the key that vouches has to be one a revoke takes away. The member key names the person at first contact; it
is never asked again later.

**What it does not do yet:** an address that was vouched before the rotation stays on the row, and so does one a lost
device planted at a member who had no key for the person yet; that is the next step (a row shows only what the current
version vouched for: the entry below). A restored device holds version 1 until its first ceremony
(the retire), which rotates above every version its rows show; until then it vouches for no new address, and the address
it restored with is already on the row.

**Alternatives:** *a root reveal per address* (the phrase vouches every address): the same holes close, but the honest
paths that need no phrase (a restore without the retire, the announce at every start, the way back after a fork) would
need a reveal kept and passed on. *Keep the member key and retire everything at the re-key:* closes only what the
re-key sees.

## 2026-12-14 — A row shows the addresses the member's current person key vouched for (Frits decided; Fable's proposal)

**Status:** decided; built with this entry. Follows the entry above (part 3 of the same proposal).

**Context:** with the entry above, a new address needs the word of the member's current person key. What an older
version vouched for stayed on the row after a rotation, though every device of the person held that version, a lost
one too: an address a lost laptop gave the person while it was still enrolled stayed after its revoke.

**Decision:** each address keeps the member's words for it (`memberProof`), written only by the device's own receive
door after it checked them. Once the fold knows the member's person key, an address that has words stays only when
one of them is at the current version and verifies under that key; a word the fold cannot verify neither keeps an
address nor displaces one that verifies. A rotation says the word for the address the person answers on in the
rotation statement itself (`payload.vouches`, signed by the new key; the reveal does not cover it and needs not), and
the fold reads those words only from the statement that is the member's current key, so a member who folds the
version holds the word in the same fold. A rotation followed by a re-key
moves the address and vouches the next one in the re-key's own introduction.

An address that came by a path that carries no word is judged by that path, as before (the founder's address in the
circle's creation statement carries one since 2026-12-16, see 2026-12-13): the admin's address on a join reply, a sibling's own address in a roster seed, the
owner's own address in a recovery file.

**Why:** the rotation is what a revoke does to the person's authority; a row that keeps what the old version said keeps
the revoked device's word.

**Limits, named:** (1) a device restored from the phrase holds person key version 1 until its first ceremony (the
retire), which rotates above every version its rows show: until then it vouches for nothing new, and its announce at
start is ignored where the rows show a later version. (2) A box that keeps its owner root derives every later version
itself, so under this rule a stolen box still vouches addresses a rotation cannot drop: that is the root, the phrase's
equal, not the person key, and the box's limit stands on the keys page until a phrase ceremony takes the root off it.

**Alternatives:** *every address must carry a word at the current version, whatever path brought it:* the paths
above carry none, so the founder's and the admin's addresses would leave every row at the first rotation. *The
rotating device announces the standing address again after the rotation:* measured, the member folds the version first
and drops the address in between, refusing what the person sends in that window.

## 2026-12-14 — A restore finds its circle-root epoch from the file's own address, proven by the phrase (Fable agreed; Opus's proposal)

**Status:** decided; built with this entry.

**Context:** a re-key moves a self's circle root to the next epoch, and the members retire the address of the epoch
before. A restore handed epoch 0: a device restored from a file written after a re-key came back on a retired address,
and read nothing until its retire's seek found the epoch. The later roots derive only from the phrase, and a restored
device keeps no phrase.

**Decision:** the restore's phrase step takes the recovery file too, optionally (web, phone). While the phrase is in
hand it opens the file with the seal the phrase derives and, per self, takes the highest epoch whose root derives one
of the file's own addresses, searching up to `CIRCLE_ROOT_EPOCH_BOUND` (the bound the ceremony's seek uses). Nothing
is added to the file. An epoch is per self: a self with one proven address has its epoch, whatever its other circles
say. A file this phrase does not open, or one that names own addresses of which NONE is proven, is refused with words
that say to restore without it; it is never read as epoch 0. Without the file the restore is as before.

**Why not the root, or the epoch, in the file:** a removed device keeps the recovery seal and could open a newer file;
a root there would undo the removal, and a number there would be the lost device's word. The address is only a hint,
proven at root level: nothing a lost device holds decides the epoch.

**Limits, named:** (1) only the general self comes back at the file's epoch; a persona received later
(`receivePersonas`) comes back at epoch 0 and is found by the ceremony's seek. LIFTED the same day: `receivePersonas`
proves each received self's epoch from its own row in its circles, by the same rule (`epochsFromOwnAddresses`); none
proven, epoch 0 and the seek, as before. (2) The box restores by enrolment, whose
offer hands the enrolling device's epochs; it has no phrase restore. (3) A file from a device that had no circle root
(its addresses derived from the device seed) is refused here; it loads after a restore without it.

**Amended 2026-12-15: what a retire does when no member answered (Fable ruled; Opus found it).** A restored phone could
cut itself off: its retire re-keyed from an address the members had already retired, so no member took it, and the lost
phone's address stood. (a) Every press of the retire seeks; before, a seek in vain was not repeated for five minutes.
(b) When nobody answers and the pod lifted the hold, the device re-keys from the highest epoch its own rows prove, live or
retired, not from the one it came back at. (c) Where that address is retired too, in a circle with another member, the
retire signs nothing and says the history is still loading, naming the circle. (d) An answer counts only when it arrived
at the address presented now: a member who was away answers late, at an epoch tried before. (e) The wait before a second
attempt to a peer never seen alive is counted per address of ours it is sent from, or the ask from the right epoch is
held back by the one from the wrong epoch. Limit, named: a pod copy older than the re-key proves nothing later, so with
every member away such a phone can still cut itself off.

## 2026-12-15 — A line written under the restore's hold waits for the member list too, and is kept in the log (amends 2026-12-03, "A restored device holds its own statements until its history answered"; Fable ruled the first part)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** the hold lifts per lane. A person's line was signed and sent as soon as the chat lane answered, also when
the membership lane had not. A restored member list is as old as the recovery file, so that line went to someone removed
since (seen over a relay, 2026-12-15). Held lines were also remembered in memory only: after a restart the line was never
sent, and its bubble said it was.

**Decision:** (1) a line a person writes in a held circle is signed when the circle's chat AND its membership answered.
(2) The wait is a mark on the line's own log entry (`payload.heldFor`), read by `signHeld`, so a restart keeps it. (3) The
bubble says what it waits for, not "Send failed"; the words move on when the log shows the line signed.
(4) A line is signed once, whoever asks: the entry is read again after the last await, and a statement put there meanwhile
stands. (5) Only the device that wrote a kept line signs it. The line stays out of the person's mirror and export until it
is signed, and one that arrives is refused. (6) Every start signs the kept lines whose hold is gone.

**Where:** `heldForHistory` and `signHeld` in `apps/basis/src/v2/chatRail.js`. Not in the hold itself (`mayChain`,
`heldOf`): the retire asks the hold first and would wait for itself.

**Limits, named:** only the chat lane asks for the member list. The other lanes a person writes in (items, governance)
still go on their own answer; not measured yet. A phone lost while it keeps a line loses that line: it was never sent, and no
copy holds it.

## 2026-12-15 — The retire card stands outside Today's folded line, and the key card shows only where the words are (Frits decided the first; Fable ruled the second)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** Today folds its set-up cards into one closed line that counts them. After a restore whose retire was held,
the card that finishes the retire sat in that fold, among cards that can wait, while the old device still counts as the
person. The restored device also showed the key card, whose button opens words that device does not hold.

**Decision:** (1) the retire card is visible at once, above the line, and the line does not count it. Only that card; the
others stay folded. (2) The key card shows only on a device that still holds the recovery words. A restored device, and
one whose words were typed back, shows none.

**Where:** `materializeOnboarding` (`standing` beside `cards`) and `keyCardPending` in `apps/basis/src/v2/`; the agent
answers `recoveryWordsHere` without showing the words or asking for the device's lock. Web and phone paint the same lists.

## 2026-12-15 — What a person writes while their own address in a circle is retired is kept until it has moved (amends 2026-12-03, "A restored device holds its own statements until its history answered"; Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** a phone restored from a file older than the last re-key comes back at an address the members have retired.
A member's answer lifted the hold there, the line was signed with the retired address, was shown as sent, and reached
nobody, also after the retire (seen over a relay in circles of two and three). No member answers a retired address any
more (the entry below), so there the hold itself now keeps the line.

**Decision:** (1) what counts is not who answered, but what this device's own membership lane shows. While the address it
stands at in a circle is retired there, or is only being tried by the epoch seek, a line the person writes is kept, not
signed. (2) It is signed from the new address and sent after the act that moves the address: the retire, the revoke of a
device, or the next root taken from another device. (3) The bubble says which: on a restored device "Waiting until you
retire your other devices", on any other "Waiting for your new address in this circle, from your other device".
*Amended 2026-12-16:* since a circle's history is served to members only, nobody tells a restored device that its address
is retired, unless its own history, read back from a pod, says so. While its retire is due and no member
answered, the bubble names both ways out: a member's answer, or retiring the other devices.
(4) A device that reads its own person's retirement of an address speaks to no member from it any more, as the device
that retired it already did: the first lines after the move went out from the old address and were refused.

**Where:** `ownAddressRetired` (`membershipRail.js`) and `addressStanding.js`, asked by `chatRail.js` where a line is
signed. Not in `mayChain` or `heldOf`: the retire asks the hold first, and would wait for itself.

**The other lanes, measured from the retired address:** a task reaches every member after the retire (the items lane
serves it again from the new address), so it has no check. A proposal is refused in words while its lane has no answer,
and passes after the retire.

**Limits, named:** a person who never retires their other devices sends nothing in such a circle; the retire card on Today
asks for it. A device that was itself removed cannot tell that from waiting for its new address: it keeps its line and
says "once it is here", which never comes. Before this the line was shown as sent.

## 2026-12-15 — A circle's history is served to its members and the person's own devices only (Fable ruled; Opus found it)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** the sender check asks a circle's roster only for what arrives at a circle address. At the person's and the
device's own address anyone may write, because that is where a contact begins. A catch-up request was answered there
without asking who sent it.

**Decision:** (1) every circle lane (membership, governance, keys, items, chat) asks one function before it answers: the
asker is an address the circle's record lists now, or another device of this person. Nobody else gets an answer, not even
an empty one. (2) The record is the sender check's own; there is no second list. A roster not read yet, or a lane composed
without the function, serves nobody. (3) The record is replaced by every read that found somebody, ourselves included:
when the only other member is removed, or an own address is retired in a circle of one, the old key goes. A read that
found nobody is a failed read and changes nothing. (4) A restored device asks the members from the circle's own address,
never as the person: its retired devices hold that person key too.

**Where:** `serveMembersOnly` (`circleLanes.js`), `maySpeakIn` and `recordCircleRoster` (`circleSenderAuthorization.js`),
`consumeCircleEntry` (`enrollOffer.js`).

**Limits, named:** what a member received before their removal stays with them. A member's device that has not read a
removal yet still answers the removed one. A device restored from a file older than the last re-key gets no history, and
is not told that its address is retired, until its own retire moved it to an address the members hold.

## 2026-12-16 — Nobody becomes a member without what they bring at the join (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** a joiner's request carries a pair signed by their member key: whose recovery words may speak for them, and
their first person key (`joinPair.js`). It was optional: an app that left it out was let in. Such a member's later keys
can be checked by nobody. Seen on two phones, in circles joined before the pair existed: after a retire the other member
kept sending to an address the person had left, and the old address stayed admitted, so a lost device was not shut out.

**Decision:** (1) the admitting device refuses a new join whose pair is missing, is signed by somebody else, or is
signed for another circle, before any row, key grant or statement exists. (2) The joiner reads why, in words
(`join-pair-missing`, one of the closed set of refusals). (3) Circles joined before the pair are not repaired: there are
no users yet, and the next release starts fresh. Joining again on a new invite brings the pair.

**Where:** `verifyMembershipCodeForPeer` (`circleMembershipWriters.js`), `inviteRefusals.js`.

**Limits, named:** the check is the admitting device's. An admin on an older app can still sign a join without the pair,
and the other members count that person in. Someone who is a member already and opens the invite again is answered as
before, without the check.

**Nobody admits themselves either (same day, Fable agreed; Opus measured it):** a join its own subject signs carries no
pair, and no other member takes it. An admin who had left and opened the invite their own device made read "Joined",
while the others never saw them. The device now refuses its own person an invite it holds itself, for a circle they are
not in (`own-invite`, `redeemMembershipCode`), and says to ask another admin. Someone still in is answered as before.

**Only an admin admits (same day, Fable ruled; Opus measured it):** the device of an admin who left, was removed, or was
made a plain member again still held the code of their invite, and a newcomer who opened it read "Joined". After a leave
no other member ever saw them. That device now answers as for any invite that is no longer valid. A device that has
not read the change yet still admits.

## 2026-12-16 — A conversation says "you were removed" only while the person is out, and "A decision opened" only while it is open (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** a signed statement carries no time, so a device's log dates it when it lands. A restored phone caught up on
a removal and a decision of nine days before, and told both under "today" to someone who was back in the circle.

**Decision:** (1) the removal line shows only while the circle's member list has others in it and not this person; a list
not read yet says nothing. "New for you" on Today does the same: no removal row for a circle the person is in. (2) The
decision line shows only while the governance fold calls that decision open. (3) No
signed time is added to the statements. (4) The notices read the rows a screen holds, which name a person `id`: one
reader (`memberRef.js`) takes every shape. Before this they looked for `webid` only, so a new member was not named, and an
admin was never told that a member's key forked.

**Where:** `membershipNotices.js`, `governanceNotices.js`, `openDecisions.js` (one per open circle, in both shells).

**Limits, named:** once the person is back in, or the decision is closed, the line is gone from the conversation; the
statement stays on the log, and a closed decision stays on the Decisions screen. Someone removed twice who is out reads
the line twice. Other lines ("you are now an admin", "someone joined") still carry the day they landed.

## 2026-12-16 — A retire goes above the highest epoch any member answers at, not the first (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** changed, Remove a lost device

**Context:** the lost phone retired a device after the recovery file was made, and one member was away then. Restored from
that file, the new phone asked where its members stand, and that member answered first, at the epoch before the re-key
they missed. The retire went one up from there: to the very epoch the lost phone holds. It said it was done, and the
lost phone's keys opened the new addresses. Seen in a test with two members in one circle.

**Decision:** the epoch the phone stands at is asked beside the others, so an answer there no longer ends the search. A
search goes on until every member asked has answered, or its window ends, and the highest epoch answered wins. Both lanes
a ceremony signs in are asked from every address: a member who is behind cannot answer where the phone goes, and their
circle would stay held for good. One press searches once, in every circle with another member.

**An answer names its question** (Fable ruled). A member keeps an answer it could not deliver, also one the former phone
asked for, and it arrives as soon as the restored phone listens at that address. It says what was so when it was
written. So a held phone's questions carry an id of this start, a search's questions an id of that search, and every
catch-up answer repeats it, in all five lanes. Only such an answer counts in a search, and only such an answer lifts the
restore's hold. What an older answer carries is still read: each statement proves itself.

*Alternative:* drop what is held for an address once that address is retired: the member may not have read the
retirement yet, and that is the case this is about.

**Limits, named:** a member whose app does not repeat the id counts as one that did not answer. With one member away every retire waits the whole window (15 s; more than one where the addresses do
not fit in one round). When ONLY the member who is behind is there, the retire still goes to the epoch the lost phone
holds (the entry after this one says how the person hears of it).

**Where:** `restoreEpochSeek.js` (`createMemberAnswers`), `membersEpoch.js`, `otherEpochs.js`, `ownAsk.js`.

## 2026-12-16 — A retire speaks to a member who is behind from the address they answered at (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** changed, Remove a lost device

**Context:** a member who missed a re-key admits only the address from before it, and refuses the one the phone goes
to. With others in the circle they hear of the move from them. Alone in a circle with this person nobody tells them, so
they never admitted the new phone, and went on admitting an address the lost phone can speak from. A member whose app
answers at every address it is asked from had the same effect on the others: it pulls the phone above what they hold.

**Decision:** for every lower epoch a member answered at in this press's search, in every circle, the retire sends that
member the same signed introduction of the next address, as the address they answered at. Only as that address, to who
answered there, and never held for later. The old address is retired there in the same step, unless the lane says it
already is: its first retirement names where it stopped, and a second one could only let more of it stand. The receiving
side is unchanged: a member who holds a newer epoch refuses the older address.

**The person hears who did not answer**, once, by name, when the retire is done, and that one more press may be needed.
Per circle: who answered in a shared circle and not in one alone with this person is named; they may be behind there.
No card stands for every member who is away: most people have one, and it would never go. The card on Today comes back
when a history arrives that shows this address was another device's: the lane then holds two first statements by it,
where a device that takes an address over goes on from its last one (`ownAddressUsedElsewhere`). The next press goes one
above. Only on a device whose own retire went through: an added device has nothing to retire.

**Where:** `addressIntroductions.js` (`introduceWhereTheyAnswered`), `personaRekey.js`, `otherEpochs.js` (`say`),
`membersEpoch.js` (`pressSearches`), `membershipRail.js`, `restoreFinishView.js` (`silentMembersLine`, both doors).

**Limits, named:** a member who is behind, alone in a circle with this person, and away at the press is not told: until a
later press finds them they admit the older address, and the lost phone counts as the person with them. They are named,
but their history shows nothing newer, so no card comes back for them. A lost phone that signed nothing on a circle's
membership lane from the shared address leaves nothing there to see. Where the addresses do not fit in one round,
a later round asks the lower epochs only in circles with a member still silent (2026-12-18).

## 2026-12-16 — An epoch is read off a row or a file up to 64, not 16 (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** every retire and every device removal moves a person one epoch on. Past 16 their own recovery file was
refused as not from this phrase, and their rows proved nothing.

**Decision:** `CIRCLE_ROOT_EPOCH_BOUND` is 64. A self's circles move together, so the epochs found already are tried
first (`createEpochReader`): one circle is searched, the next ones mostly take one derivation.

**Limits, named:** past 64 it is as it was past 16. A file that is not from this phrase costs the whole search for each
of its circles before it is refused.

## 2026-12-16 — A restored device asks from every address it may have had at once, and moves only when a member answers (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** before a retire, a restored device looks for the epoch its members hold. It moved to each in turn and waited
one answer window there, so with everybody away a press took minutes. It counted up from where it stood: restored with the
phrase alone it stood at the first epoch, its own rows showed the eleventh, the members held the twelfth, and it never
asked from there. And every address it had tried kept its place at the relay, which lets one connection hold 64, so in
nine circles the relay refused the rest.

**Decision:** the device stays where it stands. For one answer window it also listens at the addresses the other
epochs give each circle, as it does at a former one, and asks every member from each of them at once, on the
two lanes a retire signs in. It moves once, to the highest address a member's answer arrived at. The epochs: the highest its own rows
show live, six above every epoch those rows prove (or above where it stands, if that is higher), then the rows' other
live ones. What does not fit in a relay's 64 goes in a next round. Every extra address is closed again whatever comes
of it, and the connection is renewed after each round: a relay has no frame that gives an address back. The new connection holds every address before the old one closes, so nothing sent meanwhile is lost. An answer
counts only from another member, and only when it says at which address it arrived. A question may leave only as the
address it is asked from (`requireSendAs`), never held for later.

**Rejected:** walking past every address and waiting once at the end. From an address a member refuses, the greeting is
waited for in vain and later questions queue behind it, so a member who was online was missed.

**Where:** `otherEpochs.js`, `membersEpoch.js`, `restoreEpochSeek.js`, and `renewSocket` in `RelayTransport.js`.

**Limits, named:** for the time of one search the relay sees one device register all these addresses together, where it
saw them one after the other on the same connection before. A member who answers after the window is found by the next press.
An epoch is read
off a row or a file only up to `CIRCLE_ROOT_EPOCH_BOUND`: past it they prove nothing, and a file is refused.

## 2026-12-17 — A search asks from the likeliest addresses first, and waits for a member who greeted (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** on two phones the first retire after a restore said nobody had answered, with the member online. Her phone
works through every greeting and question it gets, also from addresses it refuses: asked from some sixty at once, it came
to the right one nine seconds after the window. The second press worked. Nothing was signed in between.

**Decision:** a first round asks only from the two epochs below the highest the person's rows show live, that one, the
two above what they prove, and the one the phone stands at, in every circle. The two below come first: a recovery file
made after a re-key shows that re-key's epoch, and a member who missed it admits only the one below (2026-12-17, found
by a check of the rulings: the retire stopped in that circle at every press). When nobody answered, or a member is still
silent, a second round asks from all of them, the likely ones again in front, and EVERY epoch below the highest live
one, down to the first: a member three re-keys behind the file admits none of the likely ones, and with nobody else in
that circle both presses ended held, nothing revoked anywhere (2026-12-17, measured by a check of the rulings). Where the
relay splits a round, finding somebody does not end that: the lower epochs go on being asked in every circle with a member
still silent (2026-12-18, measured: with room for eight, the same circle was held again). A greeting
that comes just after the first window would else reach a closed address. Both rounds are one search with one id, so an answer to the first that comes
in the second counts. And a greeting a member
sends to an address asked from keeps the window open for them, four windows (a minute) at most: a door greets back only an address it
admits. It stays a sign. Only an answer with the search's own id counts.
So does an answer to an earlier search of this start that comes in at an address asked from now: a member back after
being away works through what the last press asked first, and in CI that took the second press past its first window.
It never counts as found (ruling of 2026-12-17: it says what was admitted then); same four-window ceiling.

**Where:** `restoreEpochSeek.js`; the greeting comes as the agent's `peer` event, which now says which address was greeted.

**Limits, named:** a member three or more re-keys behind the file is found in the second round only, a window later. With nobody there, or one member away, a
press takes one window more; with eight circles, one relay round more, and one more for each time the lower epochs of a
circle with a silent member do not fit. An answer to an earlier press does not count in
the next one: a member who answers only after a press ended is found by the next one. A member whose app greets and never answers
keeps each of its searches open for the full four windows.

## 2026-12-18 — A vote closed by an admin who has since left is counted again on today's members, as a named limit (Frits ruled)

**Status:** decided; nothing built. The behaviour is the one of 2026-11-27, now written on the limits page.

**Limits for a person:** changed, An old vote whose admin has left

**Context:** since 2026-11-27 a closed decision is tallied against the members its closing counted, when the admin who
signed the closing is an admin on the roster now (`tallyRosterOf`, `governanceReceiverGate.js`). When that admin has
left or lost the role, the decision is tallied against today's roster again, and a change it allowed can be refused on
every device. Except one an admin pushed through past its deadline: a device that folded the closing while that admin was
one keeps it (`keptCloses.js`), a new or restored device refuses it. That entry named this as open until governed admissions or a provable order of roles.

**Decision:** no build before the alpha. It stays as it is and is told to the person on the limits page, under "An old
vote whose admin has left": what happens, and that a change which no longer stands can be voted on again.

**Why:** keeping such a closing would need a rule for whose word anchors an old closing once its admin is gone. Any such
rule either lets a former admin's closing outlive their role, or needs an order of roles that no device can prove yet.
Both belong with governed admissions, after the alpha.

**Alternatives:** *keep the closing of any admin who was one when they closed it*: the device cannot prove when a role
ended, so a removed admin could still close on a roster of their choosing. *Ask the remaining admins to confirm old
closings*: a new act and screen, after the alpha with governed admissions.

## 2026-12-18 — A membership copy that was already held when the sender gave up on its address is told again too (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** after some deliveries unanswered a device gives up on an address until it shows life. Since 2026-12-17 a
membership statement refused in that time is remembered and told again when the address is back. A copy that was held
just before it was not: the flush that gave up dropped it, and the fan had heard "held". A slow member then never got
that statement, a lost phone's revoke for one, until a catch-up.

**Decision:** the secure agent hands a held message it drops for this reason back with its payload (`onHeldRefused`), and a
membership copy is remembered like a refused one (`membershipLateRecipient.js` `heldRefused`): told again at the address's
next sign of life, to that member when the roster names the address, else to the whole circle.

**Limits, named:** the memory of what to tell again is this run's alone, while the verdict that an address is given up on is
kept over a restart (six hours). After a restart in between, the statement reaches the member by the catch-up only. A
copy dropped because it was held too long, or because the hold was full, is not told again: the catch-up covers it.
The group-key statements' fan has no such memory.

## 2026-12-18 — A catch-up names what it lacks in the middle, and a late statement does not undo what followed it (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** the catch-up of the chat and the items names the newest statements a device holds (its frontier), and the
member who answers takes everything before them as held. A line or a list item missed in the middle (its copy refused
when the sender had given up on the address, the next one landed) was therefore never sent again. Measured over a relay.

**Decision:** the ask also names its holes, in one optional field, `lacks` (`laneHoles.js`): statements a held one points
back to that are not held here, at most 20, the newest first. The answerer's walk does not enter a named one, so it and
what only it leads to are served. A missing predecessor is a hole only while something older of the same writer is
held: otherwise it aged out or was cleared, and would be brought back at every connect. When the members asked first
leave a named hole open, three more are asked, once per start.

With it, in the items lane: an add that lands after its removal is not put on the list again, and a removal that lands
after the row was put back does not take it away. The statements' own links say which came later. Where a link is still
missing, the statement lands as before and is looked at again when the next one arrives.

A late removal is not void because something follows it: it takes away the row that was there before it, and the row is
then what the statements after it make of it, each judged as it stands after the removal. One that was refused on
arrival (it changed another's row) can be a new row of its own there; one the circle's switches refuse leaves no row. The
answer is the same in every order of arrival, live and when the list is opened again.

**Why the second half:** the store keeps no trace of a removed row. A catch-up that fills holes brings adds after their
removals, and without this each would have put the removed item back.

**Alternatives:** *the frontier alone, computed differently*: once the device has written after the hole, its own line
points past it. *Pull everything, as the governance lane does*: those lanes are small, a conversation is not.

**Limits, named:** a writer's first statements, missed with nothing older of theirs held, are not seen as a hole. A hole
nobody can fill (an earlier wording of an edited line) is named at every connect. A hole is filled at a connect, not
before. An answerer on an older build ignores the field.

## 2026-12-18 — A circle restored from a file stays marked until another member's statement lands, also over a restart (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** a circle restored from a recovery file may miss a member who joined after it was written, so a stranger
refused there is asked back for the membership lane. The mark that allows it was kept in memory, and any answer cleared
it, also one that held nothing.

**Decision:** the mark is kept in the device's own vault, beside the restore's other keys (`restoredCircleAskBack.js`). It
is cleared only when a statement by another member landed there and the folded roster names its author as a member. At
most 20 addresses are asked back per circle in ten minutes (`restore.askBackMax`, `restore.askBackWindowMs`).

**Why a window:** a fixed number would let a stranger with that many addresses shut the real member out until the app is
started again. With a window they can only hold that member up.

**Limits, named:** a member who was in the file and comes back first clears the mark. Someone who joined later and whom
that member does not know of is then not asked back.

## 2026-12-18 — A sealed circle's key follows the member's current person key (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** when a member's device announced an address, the key owner's device gave it the circle's key at once, also
when the roster only kept it as waiting for a person key not folded yet. A made-up word was enough. And when a person
key moved on after a lost device, the addresses only the old one vouched for left the roster but kept the key: the
owner's round looked at retired addresses alone.

**Decision:** the roster names both sets on the row, `vouchedAddresses` and `droppedAddresses`. The announcement gives the
key only to an address the roster shows. The owner's round (`keyAudienceCheck.js`), which now also runs when a person
key lands, does the rest:

- it gives the key to a vouched address that does not have it, the member being in, both asked again inside the write,
  in a recipient-sealed circle too. An address that came without a word is not given it by the round, and neither is a
  device this device banned itself;
- it takes the key from a dropped address, once another address of that member is vouched for, where this device's own
  grant note ties the key to that member. All dropped ones go in one rotation, in every round that finds
  any: a lost device can have planted many, and no later round is promised.

**Why a rotation and not a ban for a dropped address:** it may be a good second device that has not said its new word
yet. A ban takes it out of the history as well, and it would lose what it could read. When the address is retired after
all, the ban still reaches the history.

**When such a device comes back** with a word of the current person key, it also gets the versions since it last held the
key, in the key file and on the key lane. Only a device this round took out itself, and only in the same stay of its
member: the mark beside the grant note names the join that stay began with, so a member who left and joined again never
gets what was sealed while they were out. A newcomer, and a device that was banned, get the current version only. The
device is put among each version's recipients, not in an extra envelope beside them: a later ban looks for it there,
and a ban of somebody else drops the extras.

**On the key lane** two wraps of one key are now both kept when each reaches somebody the other does not (at most 8).
Before, the larger one won: a version sealed again for a returning device, after a lost device was banned from it, is as
large as the first, and which of the two stayed was chance.

**Why apart from `retiredAddresses`:** a retirement is signed and has a place in the lane; what a retired address signed
before it still counts. A dropped address has neither.

**Alternatives:** *ask the door again when a person key lands*: the announcement is not kept, the row is. *Take a dropped
address out at once*: a member whose own new word is still on its way would be without any device in the circle.

## 2026-12-18 — A chat line or a list item refused or dropped when the sender gave up on an address is told again too (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** a membership statement whose copy to a given-up address was refused, or dropped from the hold, is told again
when that address shows life. A chat line and a list item in the same case were remembered by nobody, so the member
waited for a catch-up.

**Decision:** the same memory keeps them (`membershipLateRecipient.js` `notReached` and `heldRefused`), each told again by
its own lane's fan, under the same message id, once, to that member when the roster names the address, else to the
whole circle. No new store.

**Two bounds, not one:** per circle the memory keeps the newest 200 membership statements and, apart from them, the newest
50 chat lines and items. A refused line stays until its address shows life, so in one shared bound 200 lines pushed out an
older address revoke. Content has the lower number because each line is a fan of its own when the address comes back; the
member's catch-up brings the rest. A line the log still says somebody waits for is kept outside both, as before.

**Limits, named:** the memory is this run's alone: after a restart of the sender in between, the member's catch-up brings
it (the entry above).

**The bubble (Fable ruled, the same day):** telling a line again is a retry, so its bubble does what a tap on retry does:
from failed, through sending, to maybe-received, and never further without a receipt. Only when nobody's copy is refused
or failed any more; a copy this device let go because its time ran out or the hold was full keeps the bubble on failed.
The sender's memory says it on the log (`delivery-state`) and the bubble follows the log, on every shell.

## 2026-12-18 — A removal takes the key from every device of the removed member (Fable ruled)

**Status:** decided; built with this entry, also for the removal the point carries out for another device of the person
(the act carries the addresses that device read from the member's row; the point adds its own roster's, one shared
reading, `removalAddressesOf`).

**Limits for a person:** changed, A member you removed

**Context:** a removal rotated out the one key the key owner's member list holds for a person and then dropped every
grant note about them. Their other devices kept the circle's key, with a ban too, and no later round could say whose
those keys were.

**Decision:** the removal names every key this device noted for that person. They leave in the same rotation, and a ban
seals the history again without any of them. The notes go only after that write: when it failed or never ran, the
owner's round still finds the keys. That round, which took out one holder a time, now takes out everybody the membership
lane places out, in one rotation, each asked again inside the write.

**Also without an entry in the member list:** that list is filled at a start and can lack the person; the noted keys are
taken out all the same. A key that a member who stays holds in the list is never among them.

**Limit, named:** the removal takes every address on the member's row too, vouched, dropped and retired. A key neither
noted here nor an address on that member's row (another admin granted it, to an address the row does not name) is still
kept and counted, as before.

## 2026-12-18 — An owner restored on a new phone notes whose the keys in the file are (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** changed, A member you removed

**Context:** the notes that say for whom a key was granted are on the owner's phone only, and the recovery file does not
carry them. Restored on a new phone, with the key file on a pod, the owner had no notes, so removing a member left that
member's second device in the key.

**Decision:** the owner's round notes a key that is in the file without a note, when its address is one the current person
key of a member vouches for (`vouchedAddresses`) and that member is in, asked in the same round. There the address and
the person each name the other: the address signed for the person, the person's key for the address. A note that is there
is never changed. Nothing on this device's own person's row is noted: those addresses move by that person's re-key,
which bans the old one itself.

**Limits, named:** an address already dropped or retired before the restore, and one without a word, have nothing that ties
them to the person: their keys stay, counted as unmapped, until a later key file leaves them out. So do the owner's own
other addresses, until the owner's next re-key. The memory of devices taken out or banned is gone with the lost phone as
well: a device taken out before the restore gets the current version when it comes back, not the ones it missed.

**Alternative:** *carry the notes in the recovery file*: a file is as old as its last export, so a note in it can be
missing or name a key that has moved on; the roster says it now.

## 2026-12-19 — A restored owner takes the circle's key from the key lane (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** changed, A member you removed

**Context:** the recovery file carries no circle key. Without a pod, an owner's new phone found no key file and made a new
version 1 beside the circle's own versions; the next removal made a second version 2, and the removed member could go on
reading what the others sealed under the first. With a pod the file was there, but the new phone's controller key was not
in it, and every grant opens the key with that one: nobody could be let in until a removal rotated the key.

**Decision:**
- No key file: the key comes from this device's key lane. A first key is made only when the lane answered and holds
  nothing; "answered" is the restore hold's word, so "I was alone here" counts as an answer. Until then there is no
  producer, and both shells build it when the hold answers.
- While the hold stands no version is changed where the file is there either (`KEY_HISTORY_PENDING`); the round that runs
  when the circle answers takes out who left.
- A new version is above the highest the file AND the lane hold.
- A key that the lane holds at or above the file's version and the file does not (it came late, or another admin without a
  pod made it in their own file) is taken INTO the file, no rotation. When it reaches a key this device took out or
  banned (and the roster does not have standing again), or one this device NOTED for a person who is out, the owner's
  round rotates once, above both: to the file's holders, less who is out, and less whom the late key does not reach
  unless this device's roster has them standing. So two admins who each took out another device arrive at the same
  holders. A brake besides (`keys.rotatePastMax` in `keys.rotatePastWindowMs`, per key
  taken out), for rosters that differ for a while. A device whose self is no admin any more rotates past nothing. The
  round also runs when a key statement lands.
- The new phone opens, grants and rotates with the key of its own address, which the circle's key already lists (the entry
  below).

**Limits, named:** the hold also lifts when the person's own history was read back from a pod and the answer window ended;
a circle whose members were all offline then counts as answered. A late key that reaches a removed person's device which
this device never noted is taken, not rotated past. The round looks at its own notes and at what it took out, not at the
addresses the removed person had vouched for, so such a device reads on under that key, also where its address is known.
Until the round has run, a member can seal under a late key that a removed person holds; where the brake held, until a
round after the window.

**Alternative:** *rotate past every key the file does not know*: two admins without a pod would go on above each other for
ever. *Carry the key in the recovery file*: the file would then open the circle for whoever finds it, and it is
as old as its last export.

## 2026-12-19 — A device has one key in the circle's key: the one of its own address (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** changed, Remove a lost device

**Context:** each device made a random second key per circle, the controller key, and kept it in its vault. It stood in the
circle's key without an address, a person or a device. A retire takes out the addresses of a lost phone and could not see
this one: measured over a real restore, the lost phone opened the next version of the key and read what a member sealed
under it, with and without a pod; a revoked tablet that had opened the circle on the shared pod too.

**Decision:**
- There is no controller key. The key of the device's own address in the circle opens, grants and rotates, as a share
  outside the circle already did. A retire takes that one out.
- A re-key moves the address first and changes the key after it, and the app can be closed in between. So the device keeps
  in its vault the pair the key was last SEEN to list for it. Every change of the key first seals the own key in by that
  pair, every version, in the same write; the pair is let go when the key is seen to list the new one. Also at the start.
  A kept pair that cannot be read is not written over while the key lists no other address of this device.
- **Only a device the key lists changes it.** A device that was put out may still reach the pod. It is not let in by the
  random key of an older build, and it makes no rotation, which would list its own key again. The price: a device whose
  address was left out of the key cannot rotate itself back in; a device that is listed lets it in.
- The rotation a cut-off re-key still owes is tried again on a restored device when its history there answered.
- A key file of an older build: each device takes its OWN controller key out, once, with one rotation, history too, and
  then deletes it from its vault.

**Limits, named:** the controller key of a device that is gone already cannot be named by anybody and stays in the key,
counted as unmapped: only circles from before this build have one. An older device's own key file that it does not
administer keeps its controller key as well.

**Alternative:** *keep the controller key and take every key nobody can name out at a retire*: a share outside the circle
stands in the same file and would go too. *Announce each device's controller key*: one more key to bind to a person, for
nothing the address key does not do.

---

## 2026-12-20 — A proposal, a vote and a report are told again to a member whose address lands later (Fable ruled)

**Status:** decided; built with this entry.

**Limits for a person:** unchanged

**Context:** a fan reaches the members whose circle address the sender holds at that moment. Membership statements, chat
lines and list items are remembered for the others and told again (the entries of 2026-12-18); governance statements were
not. A vote cast just after somebody joined did not reach them, and a removal it decided did not hold on their device until
their next catch-up.

**Decision:** the governance and report fans go into the same memory (`lateRecipientWaits.js`), the same signed statement
under the same message id, to that member when the roster names the address, else to the whole circle, also when a
copy was refused or dropped. They share the bound of 50 per
circle with chat lines and items.

**A report is told again to its readers only**, the admins and the person who filed it, worked out at that moment
(`reportLane.js` `reportRetellTo`, the rule the catch-up serve applies). When nobody can be named, nobody is told; it is
never the whole circle.

## 2026-12-23 — A circle's files are kept by every device, the box included; deleting a post deletes its file on that device only (Frits ruled)

**Context:** a file posted in a circle travels to the members' devices (the fan bucket, up to about 150 KB) or is asked
for from the member who posted it (`circle-media-request`). A member who was away asks while the poster may be away too.
The box is the device that is on all along, and it kept no file.

**Decision:** the box keeps a circle's files as the shells do (one file per key under its data folder, sealed at rest,
`createFileBlobStore` under `sealedBlobStore`) and answers a member's ask for a file it holds, by the same rules as a
phone: only a member on its own roster, only for the circle the file is held for, one asker once per key per few
minutes. **Deleting a post deletes its file on the device where it is deleted, and nowhere else**: the other members'
copies are theirs, as the post they already read is.

**Not:** a delete that reaches other devices (a member who has the file keeps it, as they keep the post's words); a box
that keeps what no member posted.

Limits for a person: changed, Files in a circle

## 2026-12-23 — Quiet on Nearby is not seen and not seeing (Frits gets a later choice)

**Context:** on two phones a device on Quiet still made a newcomer show "1 more here". The quiet device dialled every
device it discovered; a dial hands the newcomer its key and a link, and names come over links. A link opened before it
went quiet kept carrying its key, and a hello that reached it was answered with a challenge it signs, which shows its key.

**Decision:** while a device hides on an open Nearby view (Quiet, no level chosen yet, or appearing as nobody), it opens
no link, answers no hello, and closes every link it holds except a sibling's (another device of the same person, proven
by the whisper). The room lists only devices that announce right now. So a quiet device is not seen, and it sees nobody
either; the screen says so. At rest (the view closed) it dials again, so a phone still finds its own siblings. Siblings
both on Quiet meet over their other routes (relay, NKN).

**Not:** seeing the room while unseen. That would need names without a link; Frits may choose it later.

Limits for a person: changed, Quiet on Nearby

---

## 2026-12-23 — The person's own "+" and a circle's chat send other people's words to a model by the ROUTE; acting in a circle is by card (amends 2026-11-17)

**Status:** settled (Frits, 2026-12-23, after a discussion on a clickable sketch); not built yet.

**Context:** 2026-11-17 let the own "+" send the person's own things only, never a circle's rows, because setting your
own route is your agreement about YOUR data and a circle's rows are other members' words too. Frits wants the "+" to be
the one place to start anything, safely, with risks that can be explained. Two questions were mixed in that sentence:
what the "+" may DO in a circle, and what a model may READ.

**Decision:**
1. **Doing.** The model may propose an act in a circle; it is shown as a card the person approves, except as rules 2
   and 4 say. Proposing sends the person's line and the names of the acts, not the circle's rows, so this needs no
   consent beyond 2026-11-17. The four levels per persona (off · look things up · own things · things in my circles
   when I approve them) stay as they are, for now.
   *Amended 2026-12-31 (Frits), see "The '+' ceiling gains step 4, the default for every persona": it read "the
   four levels per persona … stay as they are, for now"; a fifth, "also my settings and my circles' settings, each after
   my yes", is added and is the default.*
2. **Without asking.** A card carries a box "next time, send to this one without asking". It is a yes for ONE target
   (this bot, this circle), kept on the persona, listed and removed in the persona's settings; the "+" is never offered
   the act that changes it. For a target with other people in it, the yes covers only a line the person typed
   themselves: when a model wrote or changed the words, the card shows them. For a bot that is the person's alone it
   also covers a line a model worded.
3. **Reading.** Other people's words (a circle's rows, a reply from a circle or a bot that carries them) go to a model
   only on a route nobody outside can read: a model on the person's own machine, or a confidential route this app has
   checked itself. On a company's route they are not sent; the "+" says why and offers to send them for this one
   question, with the senders' names left out. A confidential route the app has NOT checked counts as a company's
   route.
   *Amended 2026-12-23: except as rule 4 says, see "The circle says how its members' assistants behave in it".*
4. **A circle whose members are all the person or bots of theirs** has no other person's words in it: there the "+"
   reads and acts without a card, on any route. It is judged every turn; a bot that brings in messages from outside
   (a chat service) does carry other people's words.
   *Replaced 2026-12-23, see "The circle says how its members' assistants behave in it".*
5. **A reply is a quote.** What a bot or a circle answers is shown in the "+" as a quote from that thread, with a link,
   and is not kept in the "+" conversation's memory.
6. **The person's own things** still go as written (2026-11-17). Before text that has the form of a bank account
   number, a citizen number, a phone number (Dutch mobile or landline, or international with + or 00) or an e-mail
   address goes to a company's route, the "+" asks, once per kind if the person says so. It knows the form of such a thing, not its meaning.
7. **A circle's own chat follows rule 3**, the same rule in the same place. Until now it sent the circle's items to
   whichever model the circle's policy names (the circle's own machine, a company's, or each member's own), with no
   look at who can read that route.

**Alternatives / why:** a new level per persona for "acts at once" — the levels measure how heavy an act is, and a
stored level 3 would have changed meaning under people. A filter on names instead of a rule by route — it only
strips sender fields, names inside a text stay, and it protects nothing where the text is read anyway. A consent
card on every question — rejected in 2026-11-17 for the same reason as then. Persona types (a "work" persona that is
stricter by default) — the risk of a work persona is its route, which the route line already says.

**Consequences:** rule 7 changes a shipped behaviour. The page on what a person's account can and cannot do gains a
heading on what a model the person set reads. The name hiding on "send this once" covers sender fields only, and the
words must not promise more. Nothing is built by this entry, so the line below says unchanged; each PR that builds
rule 3, 4 or 7 writes that heading on the page and a line here that names it.

Limits for a person: unchanged

---

## 2026-12-23 — A match always states its reason, and two seekers do not meet

**Status:** settled (Frits, 2026-12-23). Rule 1 has been in the code since the matcher was written
(`packages/agent-registry/src/driverMatch.js`); it was never recorded here. Where a judge gives no sentence the code
says a fixed "a semantic match", which is not the judging model's own sentence. Rules 2 to 5 are not built yet.

**Context:** a person's phone compares what arrives (a post on a circle's board, an ask from someone nearby) with that
person's own offerings and interests, including ones they show nobody. Nothing is sent to anyone for it; a
model reads it only as rule 5 says.

**Decision:**
1. Every match is shown with the reason it was made: the shared label, or the judging model's own sentence. A score is
   never a reason.
   *Amended 2026-12-27 (Frits): a model's reason may be loose (a synonym, a related word), but there must be one. A
   model's yes without a reason, or an answer that is not a yes or a no, is dropped, and the person is told, so they
   can judge their model; a setting of theirs (`match.judge.dropUnusableSilently`) drops such answers without a word.*
2. What meets what follows the two sides of a thing: an ask meets an offering; an offer meets something the person is
   looking for; a post on a hobby or an interest meets the people who share it. Two people looking for the same thing
   do not meet.
   *Amended 2026-12-27 (Frits): a post that states neither side, nor that it is on a topic, meets nobody.*
3. A match on the category alone is weaker than one on a label: it is worded differently and never notifies.
4. The person steers it per offering or interest, per circle: off, quietly, or with a notification; and every match
   can be dismissed, for this post or for that label. All of it stays on the person's own device.
5. A model may judge a match only when the persona has said yes to that, as today, and only on a route nobody outside
   can read (rule 3 of the entry above: the person's own machine, or a confidential route this app has checked itself):
   the post is another person's words. There is no "send this once" for a match.
   *Amended 2026-12-23, see "A company's model may judge a match when the person chooses it".*

**Alternatives / why:** matching on labels alone, as built — a person looking for a hammer was matched with another
person looking for one. A count for the asker ("3 people match") — in a small circle a count is a name.

**Consequences:** the matcher reads a post's intent and a driver's kind. Labels come from one shared word table
(Dutch and English onto one label); hobbies and interests have labels and no category.

Limits for a person: unchanged

---

## 2026-12-23 — "Use for matching" is a three-way choice with a key of its own; its default is read on the owner's device only (amends 2026-07-18)

**Status:** settled in the design Frits agreed (2026-12-23: off, quietly, notify me; a new offering notifies, hobbies
and interests are quiet); built with this entry. The wording of this entry is the builder's and waits for Frits's reading.

**Context:** 2026-07-18 gave a property three independent boolean axes: disclosed, matchable, requestable. Nothing on
the owner's own device read `matchable`: the phone compared every driver with every post and notified on every match.
Frits wants to steer that per driver per circle in three steps, and a boolean cannot hold three values (the setter and
the reader both coerce it).

**Decision:**
1. The choice is one of `off`, `quiet`, `notify`, kept under a key of its own (`matchMode`) beside the three axes, per
   driver per circle. Setting it moves `matchable` with it: `off` is false, `quiet` and `notify` are true. The three
   axes of 2026-07-18 stay three booleans and stay independent of each other.
2. `off`: the owner's phone does not compare that driver with what arrives in that circle. `quiet`: a match shows as a
   line under the post and never notifies. `notify`: it also notifies the owner. Nothing is sent for any of the three.
3. Where the owner chose nothing, the value is the default of the driver's kind: what a person offers or looks for
   notifies, a hobby, an interest or a motivation is quiet. Outside any circle (an ask from someone nearby) the default
   holds too.
4. That default is read by ONE function, on the owner's own device (`onDeviceMatchMode`). It is never part of
   `isMatchable`: that predicate decides what may be handed to another device for matching (`releasedForMatching`), and
   a default there would hand over every driver its owner never chose for.

**Alternatives / why:** a third value in `matchable` itself — every reader of the boolean would have to change, and the
entry of 2026-07-18 says booleans. Writing the default into every existing driver's record — it changes what people
have stored without their doing, and a later change of the default could not tell a choice from a leftover. Putting
the default in `isMatchable` — see rule 4.

**Consequences:** a hobby, an interest or a motivation that matched and notified until now is quiet until its owner
says otherwise. A match's notification can be switched off per driver per circle. The profile screen gains a line per
driver per circle. The box sends no match notification at all today (it composes no handler for a post that lands);
this entry does not change that.

Limits for a person: unchanged

---

## 2026-12-23 — A company's model may judge a match when the person chooses it (amends rule 5 of "A match always states its reason")

**Status:** settled (Frits, 2026-12-23); not built yet.

**Context:** rule 5 of that entry let a model judge a match only on a route nobody outside can read, with no way past it.
Frits: a company's route may judge a match too, and that is up to the person in the end, because the app cannot enforce
it. A circle's own settings, for where its words may be read and for "no model" (a circle's default), still count, until
the person goes past each on purpose.

**Decision:** rule 5 becomes:

> 5. A model judges a match only when the persona has said yes to that, as today. By default it judges only on a
>    route nobody outside can read. The person may widen that to any route, per persona, after a warning that names
>    what is then sent to a company: the other person's post and the person's own offering or interest, a hidden one
>    included. A post from a circle whose words stay on closed routes (rule 4) is then still not sent, unless the
>    person widens that too, per circle, with the circle's setting named in the warning. A post from a circle set to
>    "no model" is not judged at all, on any route, unless the person overrides that, per circle, after a warning that
>    names that setting; it is the same yes as for their own "+". Each yes is kept on the
>    persona, listed and removable there, holds until the person switches it off, and is never offered to the "+".
>    A nearby ask from a stranger has no circle: the persona's widening alone decides. There is no "send this once"
>    for a match.

**"Rule 4" in that text** is the circle's setting "Where this circle's words may be read", whose default is: only on a
route nobody outside can read. It is in the new rule 4, in the entry below, not in the rule 4 the "+" entry began with.
Until the setting is built, every circle counts as one whose words stay on closed routes.

**Not enforced:** the judging happens on the member's own device, where nobody else sees it. A changed app can send a
circle's post to any model. So the circle's settings are norms here, not locks, and the app must not present them as one.

**Alternatives / why:** closed routes only, as rule 5 said: stricter on paper, but it binds only people who keep this app
as it is. The persona's yes alone, for every circle: it would pass over what a circle chose without the person noticing.
An offer per match, as the "+" has for one question: a match is judged when a post arrives, with nobody there to ask.

**Consequences:** three standing choices, each with its own warning: any route (per persona), past a circle's closed routes,
and past a circle's "no model" (both per circle). The last lifts "no model" only, not the route. The author of a post is
not told that a member's model at a company may read it. Nothing is built by this entry, so the line below says
unchanged; the PR that builds it changes the limits page and says so.

Limits for a person: unchanged

---

## 2026-12-23 — The circle says how its members' assistants behave in it (replaces rule 4 of the "+" entry, amends its rule 3)

**Status:** settled (Frits, 2026-12-23); not built yet.

**Context:** rule 4 of the "+" entry let the "+" read and act without a card, on any route, in a circle whose members are
all the person or bots of theirs. Frits asked whether that is too strict: he wants to steer things from his assistant in a
circle of housemates with home automation, a public game circle, and a work circle of people and agents. In none of
those is "everyone here is me" true, and whose bot a bot is cannot be proven. What matters is what the circle agreed.

**Decision:** rule 4 becomes:

> 4. **The circle says how its members' assistants behave in it**, in two settings changed as any setting of the
>    circle is. "An assistant asks first" (default: yes): when a circle switches it off, a member may let their "+"
>    do the circle's ordinary acts without a card, also in words a model chose; a role, a removal, the rules and a
>    key are a card everywhere. "Where this circle's words may be read" (default: only on a route nobody outside can
>    read): when a circle widens it, rule 3's offer is not asked there. Both are what this app does by default. They
>    are not locks: a member who runs another app, or who copies the words out, is not stopped, and the app says so
>    where the settings are shown.

And rule 3 gains "except as rule 4 says". Rule 7 stands: a circle's own chat follows rule 3, and so reads the same setting.

**Settled with it (Frits, 2026-12-23):**
- One admin may widen either setting for everyone, where the circle lets any admin change its settings (the default).
- A circle's "no model" is its default, and by default it holds for a member's own "+" and for the match judge too. A
  member may override it, per circle, after a warning that names the circle's setting (Frits, 2026-12-24). It is one yes
  for both: for their own "+", and for judging that circle's posts (rule 5, the entry above). The yes is kept as
  rule 5's widening is: on the persona, listed and removable there, never offered to the "+". It lifts "no model" only:
  on which route the words may then go is still rules 3 and 4. The circle's own chat stays without a model.
- Someone about to join is told, by the app and not by the circle, when either setting is wider than its default.

**What ends:** the automatic case. A circle of only the person and their bots starts with both defaults like any other;
its one admin widens both in one save. Nothing of the old rule 4 was built, so no circle changes.

**Not enforced:** nobody can see whether a member's app showed a card, whether it kept to a circle's "no model", or where
it sent the words it may read. What does bind is who may change the settings, and every act the circle puts to a vote. The line at joining repeats what the
inviter's device said. On a company's route the senders' names are replaced; a name inside a text stays.

**Alternatives / why:** ownership as the test, as rule 4 had it: it needs proof that a bot is "mine", and it helps none of
the three circles. Making every member agree to each act before it runs: the game and the light switch would stop working,
and it still could not see how an act was made. The person alone decides: other members' words are not theirs alone.

**Consequences:** which acts are "ordinary" is said per act, in the act's own declaration, with no as the default; how heavy
an act is does not say whom it touches. In a circle that widens the second setting, what a member writes may be read at
a company by another member's model. Nothing is built by this entry, so the line below says unchanged; the PR that builds
the second setting changes the limits page and says so.

Limits for a person: unchanged

## 2026-12-23 — A question about an offering is a typed private turn, kept on the person's own devices (amends two entries of 2026-07-18)

**Status:** settled (Frits, 2026-12-23, after a second opinion that compared seven ways); built with this entry.

**Context:** two entries of 2026-07-18 describe the requestable bridge: an op `requestOffering` on the host agent that
mints a `request` task the owner accepts, adapts or refuses. As built it was a local demo: no other person's device could
reach it, and it did not check who asked. Making it real by minting into a circle's store would show every member of
that circle who asked whom, because a circle's store syncs to all of them.

**Decision:**
1. The op `requestOffering` is gone.
2. A question about an offering mints no task. It is a field on an ordinary private turn (`offeringAsk` on
   `contact-msg`; the answer is `offeringAnswer`), so it passes the contact door as any private turn does, and it is
   kept as one row on the person's own devices. Accept, answer and decline are state on that row. It travels SEALED or not
   at all: where no seal can be made for that member the asker is told it cannot go privately now and nothing leaves, and
   one that arrives unsealed is not listed. The same holds for an answer. There is no option to allow it.
3. In the alpha `requestable` is honoured only where `disclosed` is on, for the same offering in the same circle. The
   axes stay three in the data. An offering shown as a category only has no text a member can name, so it cannot be
   asked about: a question that names it ends as unknown.
4. `requestable` decides where a member's question LANDS: in the person's list, or among their messages. It gives nobody
   the right to write, and takes it from nobody; that is the door's. In the alpha no bot asks on someone's behalf.
5. A question goes to the member's address in the circle it names, never over the route two contacts share: that route
   names the persona, not the circle the offering is shown in.
6. A question that does not reach the list (another circle, not a member of it, an offering that is unknown, not shown or
   not askable) is not dropped: its words are a plain message with a remark only the owner sees, and one code goes to
   the refusal log. Nothing different is sent back, and no question gets a delivery receipt, kept or not, so the asker
   cannot tell a hidden offering from none. The owner does see that someone named an offering they do not show.
   A persona that does not let circle members write first holds the turn as a message request, with its words only: it
   never reaches the list, and accepting the request later gives a plain message.
7. The person who declines decides whether it is said: "Decline and say so" sends one turn, "Decline quietly" sends
   nothing, and a question can simply be left. An answer is taken only for a question this person asked, from the address
   it went to.
8. There is no daily number for questions. A question the list takes does not count against the door's budget for
   someone the person never wrote to; there is one open question per member per offering, and a second one updates the
   first. A member who keeps asking is blocked, the whole person, per device. A question the list does not take is an
   ordinary message and counts as one; otherwise naming anything at all would be a way past the budget.
   *Amended 2026-12-27 (Frits): no question counts. A question from a member of the circle it names, to my address
   there, never counts against that budget, whether the list takes it or not; a turn that only claims to be a question
   (its sender is no member there) is an ordinary message and counts. The device's own cap on turns per hour from people
   it does not know still holds for these questions: it protects the device, whoever writes. A member's question the
   door refuses for real (too large, over that cap, nowhere to hold it; never a repeat of one already decided) is told
   to its sender as not delivered, once per question (not when the person's list already holds that question), by a
   notice that is not stored as a turn (so the sender does not count as written to), with fixed words that say nothing
   about the offering.*
9. The setting does not travel. Ask on something a member shows always sends the question; the asker's phone does not know,
   and does not say, whether questions about it are on. Switching it on for something not shown is refused by the op. An
   offering shown as a category only has no Ask button.

**Alternatives / why:** the task in the circle's store: see the context. A message kind of its own: it would need its own
door, and the contact door already decides who may write. A plain message with nothing typed: simplest, and what every
failed question falls back to, but then there is no row, so no list, no accept a later step can build on, and nothing for
the switch to decide. Telling the asker why a question failed: it would let any
member find out what someone offers and does not show. Asking about something that is not shown, the 2026-07-18 entry's
own example (a drill): it needs a way to say that something can be asked for without saying what, which nobody designed.
Publishing the setting on the roster row, so that Ask could open the conversation where it is off: a new field every
member reads, stale after a change, for something the owner's own phone already settles.

**Later direction:** a task may follow an accept, never precede it. Once the owner accepts, the two may make a task of it,
with accept, counter and decline; that keeps the 2026-07-18 idea that a request to a person is a task, at the point where
the person has said yes. Not built.

**Consequences:** a device on an older version shows a question's words as a plain message. The door's daily budget for
someone the person never wrote to holds for messages, and not for members' questions (amended 2026-12-27). A function profile (a bot) keeps no such list: the words
reach its assistant as any message's. `requestableBridge.js` is deleted from
`packages/item-store`: only tests reached it.

Limits for a person: changed, Who can put a question in your list

## 2026-12-24 — A re-key says both facts before it moves: the next address, and that the old one is retired (the coordinator ruled, after two second opinions)

**Status:** decided; built with this entry.

**Limits for a person:** changed, Remove a lost device

**Context:** a re-key retired the address it left as its last act, signed by the new address. An app closed in between left the
old address standing, and a lost phone holds that address. The same day the retirement was made to survive that: signed and
kept before the move, finished at the next start. What stayed open is the device that never starts again.

**Decision:**
- Three rounds over all circles, before this device moves: every introduction, the hand-over of the next root to the person's
  other devices, every retirement. The retirement is today's `address-revoke`, sent by the old address itself: it binds by the
  root's reveal, not by its envelope. The statement only; the ban of the key follows the move.
- Its cut is the introduction. The reveal kept beforehand is replaced in the write that follows each introduction, so no two
  cuts for one address leave the device. An introduction that went by the live announcement only has no place in the chain:
  that circle's retirement waits until after the move, as before.
- The whole statement is signed then, by the address being left, and kept with the reveal (added 2026-12-25). An app closed
  before it was said sends that very statement at a later start. Signed only at that start, it was a first statement on the
  next address's chain, beside one of the person's other device that had moved on: a fork, and a role that device had given
  was undone. The re-key that runs on still signs one of its own right after its move: by that first statement a restored
  device sees that a lost one had been at the address too.
- From the first introduction until this device has moved, the person's own acts in those circles wait, and are then signed by
  the next address (added 2026-12-25). Signed in between by the old one, past its introduction, no member took them: a role
  given in that moment never counted. So one statement of the old address follows its introduction, the retirement.
- The next root is kept sealed from before the first introduction, as `next` in the one circle-root slot. The start makes the
  move with it when the own row shows that address, and gives it up when the row shows it retired or left.
- The lane's introduction carries the person key's word, so another admin's device may grant the next address the key without
  the person's device. A word that does not verify counts for nothing, neither for the address nor against it.
- A re-key retires every live address on the own row that the phrase derives at some epoch, except the one it moves to: an
  address that was introduced and never moved to may have its root on the device that is now lost. An address of a device
  that holds no circle root derives from that device's own seed, and stays.

**The price:** from the first retirement the kept next root alone is the person, in every circle, for whoever opens it; and
the device has to finish the move, or the phrase is typed again. It is recoverable: the phrase re-keys above every epoch.

**Alternatives:** *the reveal inside the introduction:* one statement, but a reveal kind of its own and a second carrier for
every reader of a retirement. *Leave it at the next start:* a phone that is lost or broken in the middle of a removal leaves
the person open to the device they were removing.

**Not closed:** a circle with no other admin's device, while the person's own is off: the lost device cannot speak there, and
reads on under the old key until the key changes.

## 2026-12-25 — A connection is held to the circles ticked for it, at the person's own device

**Status:** decided (the coordinator ruled the shape, from the designer's view); built with this entry.

**Limits for a person:** unchanged

**Context:** the pairing form shows the person's circles to tick beside the acts. The ticked circles only chose what the
view's mirror lane carries: the act tokens named no circle, so a program allowed to list the open items for one circle
could name another circle in its call and be answered. The screen said something the app did not do.

**Decision:**
1. The circles ticked bind the acts. The person's own device checks every call a connection makes, reads included, at
   its A2A door, against the circles in the grant the call's token belongs to (the active entry on the grants lane, so
   a grant made earlier is held too). A refused call is refused before the op runs.
2. A one-circle act must name a ticked circle as `circleId`; a call naming another circle, none, or the circle only as
   `groupId` is refused (`circle-not-held`).
3. Every read says what it ranges over: `reads: { scope: 'circle' | 'circles' | 'person' | 'device' }`, the read's twin
   of `writes.scope`. A read across circles is refused unless every circle is ticked (`across-circles`), never filtered
   to the ticked ones afterwards. A read that declares nothing counts as across circles; a guard holds that every read
   on the pairing form declares one. Acts on the person's own things and on this device need no circle.
4. "Every circle" is a tick of its own (`reads.circles: '*'`), made on purpose. With no circle ticked a connection
   reaches no circle: only the person's own things and this device.
5. The form greys an act the circles ticked leave off, with one line of reason, and grants only the acts left on.

**Alternatives:** *filter the answers to the ticked circles:* the larger version; it belongs with the lanes, and an act
that runs half-way is harder to read than one refused. *No circle ticked means every circle:* what the form never said;
nothing used a connection yet, so nothing breaks.

**Not closed:** the household bot's screens are held to a person's role, not to circles.

## 2026-12-25 — The pod copy carries each circle's member list by default, sealed (Frits decided)

**Status:** decided; built with this entry. The switch moved to My data in #2171 (Frits, 12-25 answer sheet item 12): a
plain switch in the pod section, no longer on the Advanced screen.

**Limits for a person:** changed, The words alone do not bring back your circles

**Context:** the pod copy of the registry carried each circle's rules rows (its name) and, only when the person turned
it on, the member list. Off was the default (2026-11-30: the history mirror was to carry membership). On a phone walk a
circle came back from the pod named, with nobody to reach: the restore had no member to announce itself to, and the
mirror is not there when the pod was attached late or the history was never written.

**Decision:** `pod.carriesMemberLists` is on by default. The member list rides in the one sealed body of the pod copy, as
the recovery file carries it. A restore from the pod makes the same bootstrap offer a restore from the file makes: each
circle's other members are told this device's new address and asked for every lane, and a circle the person is alone in
still has its connection point taken up. The switch is on the Advanced screen (developer mode only, for now).

**The price:** the person's pod now holds, sealed, who else is in each of their circles. The host sees one sealed body and
cannot read or count it; whoever has the person's recovery words can.

**Alternatives:** *keep it off and rely on the history mirror* (2026-11-30): a restore with nobody to reach whenever the
mirror is missing. *Carry it unsealed:* never; the pod host would read other people's names.

**Not closed:** a persona's circles come back through the file only; the pod path makes the offer for the general self.

Where it lives: `apps/basis/src/v2/paramsService.js` (the default), realAgent's `bootstrapRestoredFromPod` (the offer
after a pod pull in a restore's start), `recoveryBootstrap.js` (one offer for the file and the pod). Proven by
`test/restoreFromPodReachesMembers.relay.test.js`.

---

## 2026-12-25 — The "+" asks before text with the form of a number or an address goes to a company's model (builds rule 6 of 2026-12-23)

**Status:** built, web and phone; the question and its answers settled by Frits (2026-12-23), the details below by the
builder and open to review.

**Decision:**
- The check stands around the model call, on the device, so it judges all one call carries: the line, the person's own
  things looked up for it, a read handed back. It asks on every route a company can read, and on a route it cannot tell.
- "Do not ask again" keeps the ANSWER, not only the kind: a kind ticked with "without it" is left out from then on. The
  list stands on the persona (`_send.unasked`), is written by its own op only, and is the one list for whatever is later
  sent without asking.
- An answer covers the values the card showed. Earlier turns are not asked about again: their values go as placeholders.

**Alternatives:** *always leave the values out, without a question:* a person who asks about a number would get an answer
about a placeholder and not know why. *Ask about earlier turns too:* one number would bring the card back on every turn.

**Not covered:** the box's Telegram assistant does not ask; it has no such card.

Limits for a person: changed, What a company's model reads

---

## 2026-12-25 — A circle's chat keeps other people's words off a route somebody outside can read (builds rules 3 and 7 of 2026-12-23 for the circle's chat)

**Status:** built, web, phone and the box's Telegram door (its model's route comes with the model, confidential and
checked on the box); search by meaning follows the route in one place (`resolveCircleEmbedder`), also folio's note search
on web (the phone's is by words only). The rule is Frits's (2026-12-23), the details below are the builder's and open to review.

**Decision:**
- One rule for both doors, `routeAsksFirst`: a model on the person's own machine, or a confidential route this app checked
  itself, gets what it got before. Every other route, an unknown one too, does not. This changes what the app did: until
  now a circle's chat sent the circle's items to whichever model was set.
- What stays: the items looked up for a line, what others said, the assistant's own earlier answers (they hold the
  circle's lists), and a list the model asks to see before it acts. That list is shown to the person instead. The line the
  person typed and their own earlier messages go.
- The chat says so, with the offer to send them for this one question, when the assistant did not act and something had
  stayed. Not when it acted, and not when it showed a list: then there is nothing to miss.
- "Send it for this one question" asks the same line again with those words. The senders' names are not in them: a looked-up
  item is its kind and its text, another person's message goes without its sender, and a read that is not a list is not
  handed back. A name inside a text stays.
- Search by meaning would give its model every item of the circle, so on such a route search is by words, also after
  "send once".
- An address set in the build and not by the person counts as local only when it is on this machine.

**Alternatives:** *Ask before every line:* rejected on 2026-11-17 for the "+", for the same reason. *Refuse the line:* a
request such as "add milk" needs nobody's words and would stop working. *Say it on every answer:* it would stand under
every "added" too.

**Not covered:** the circle's own setting that widens this is not built, so every circle has the default. The "+" does not
read a circle's items yet; when it does, it takes the same rule. Nobody can see what another member's app sends.

Limits for a person: changed, What a company's model reads

---

## 2026-12-25 — What an address said before a re-key binds on the content lanes by its own chain, whatever arrived first (the coordinator ruled)

**Status:** decided; built with this entry.

**Limits for a person:** changed, Remove a lost device

**Context:** on the content lanes (chat, items, rules and votes) a retired address bound only what had landed on a device before
its retirement did. A member who was away hears the retirement first and the lines after it, from another member. Walked with
three real agents: the line was refused at every try, one member had it and the other never got it.

**Decision:**
- No new field. A retirement names the address's last membership statement (`upTo`), and a membership statement names, signed,
  its author's last statements on the other lanes (`laneHeads`). Chat joins those. A content lane binds what the retired address
  signed up to those statements, back along its own chain (`retiredContentCut.js`).
- `laneHeads` names every last statement of the author, not one: a second device of the person at the same address has its own.
- The position rule stays beside it. What a member already has does not disappear.
- A line that arrives before its proof is kept in memory and judged again when the line its author signed after it lands: the
  key lane's rule, now one shared helper (`keptToJudgeAgain.js`). At most 500 per lane and circle.
- What the person signs on these lanes while the re-key moves their address waits for the move, as their membership acts do.
  It is asked in the check every rail already makes before it signs, so a rail a shell builds itself waits too.

**Alternatives:** *the chain instead of the position rule:* it would also refuse a line forged with the lost device's key that
reached a member before the retirement did, but it takes away lines a member already has, wherever the chain has a gap.
*A field of its own on the retirement:* the same facts signed twice.

**Not closed:** that forged line still stands. A retirement whose last membership statement was signed before the newest lines
(an introduction that went out by the live announcement only) does not name them, and they bind by position alone. A gap in
the chain, such as a line sent again under the same id or one past its keeping time, ends the proof there.

---

## 2026-12-25 — A preference the person sees change runs at once from the "+", with the way back (the coordinator ruled)

**Status:** decided; built with `setAppearance`.

**Context:** nothing the "+" proposes runs without a yes. For how the app looks, a card asking "shall I make it dark?" asks
about something the person sees a moment later and can judge better then.

**Decision:** an own preference (weight 2, kind `preference`) whose effect is on the screen at once runs without a card, and
the answer's button puts back what stood there, through the same op. Only that: an own item is still a form or a card, and
what decides who reaches what stays on its settings screen.
*Amended 2026-12-31 (Frits), see "Through the '+', any op up to circle control is reachable, by a card the app writes":
it read "what decides who reaches what stays on its settings screen"; such a setting is now also reachable from the "+"
by a card, never at once and never "without asking".*
How the "+" itself talks (its memory of the conversation, the language it answers in) is not such a look: the memory is what it
keeps of the person. The person's own command changes it at once; a model's pick is a card that says what would change.

**Alternatives:** *a card as for every write:* one tap more for something undone in one tap. *No undo, "say it again":* the
person would have to remember what stood there.

Limits for a person: unchanged

---

## 2026-12-25 — A line passed on from the "+" is one op, always a card, sent by the sends that exist (the coordinator ruled)

**Status:** decided; built with this entry: the op and its card. "Next time without asking" came after it (its own entry below). The
reply as a quote came last (rules 2 and 5 of 2026-12-23 on the "+").

**Context:** a message to a circle had a card whose yes sent it outside the waist, so the person's model and the "/" list could
not reach it, and there was nothing for a person or a bot.

**Decision:**
- `passLine` takes the words and a place (a circle, or a contact, who may be a bot). It replaces the old card's own way out.
- It holds no send. A shell gives the agent its two: a circle line's and a contact turn's, with the contact's address and filter.
- Who the line comes from is decided there: the person's self in that circle, or the persona that contact knows. The persona
  chosen in the "+" does not change it.
- It weighs as a circle's content (3), so a persona kept to its own things has none of it. A connection from outside never gets it.
- Every line is a card, also to a bot: whose bot a bot is cannot be shown, and a model may have worded the line.

**Alternatives:** *an op per kind of place:* three names for one act. *A send of its own:* a second way out that could miss
the filter or the signature.

Limits for a person: unchanged

---

## 2026-12-25 — A removal waits until this device has caught up, and finishes by itself when that comes late

**Status:** built, web and phone.

**Context:** when the removed device was the one that signed for the person, the device in hand takes the signing over and
signs nothing until it has caught up. The re-key did not wait for that. It moved, and the person key that proves the new
address was not said yet, so members refused the person at the new address and went on admitting the old one, which the
removed device holds. It was not repaired while the app stayed open.

**Decision:**
- The re-key waits for the catch-up before it says anything, at most 15 seconds (`ceremony.rekeyCatchUpWaitMs`).
- Past that it goes on. At the catch-up the address is said again from the address left, and only then is that one
  retired, in the same session. Until then nothing owed is said in that circle.
- The screen says the removal is not finished, in place of "every circle refuses its keys".

**Alternatives:** *Wait without a bound:* with nobody online a removal would never end. *Retire at once and introduce
later:* the members would hold no address of the person at all.

**Not covered:** a device that is kept and signs for the person: the next entry.

Limits for a person: changed, Remove a lost device

---

## 2026-12-25 — A removal while another device signs: that device says the next address, and retires the old one

**Status:** built, web, phone and the always-on device.

**Context:** spine statements come only from the point, and an always-on device is the point when there is one (2026-10-31).
A removal run on the phone then said its next address by announcement only, and could not retire the old one before it
moved: an app closed right after the move left the removed device's address standing until the next start.

**Decision:**
- The phone does not take the signing over from a device that is kept. It hands the introduction of the next address to it
  and waits for the answer, at most 8 seconds (`ceremony.introducedByPointWaitMs`); a device that cannot be reached is not
  waited for.
- The answer names the signed statement. There the old address stops: the phone signs the retirement with that cut, while the
  recovery words are in hand, and hands it over too, before it moves.
- An introduction is good for that short time only. Signed later it would stand past the cut, so nobody signs it then.
- Between that statement and its own move, the signing device keeps the person's other acts in that circle waiting, as the
  phone does.

**Alternatives:** *The phone takes the signing over for the removal:* against 2026-10-31, and the two devices could fork the
chain. *The signing device runs the whole re-key:* it would need the recovery words.

**Not covered:** the signing device is away or silent. The removal goes on as before, with the announcement only, so an app
closed before its end finishes it at the next start. The validity time is read on two clocks: a signing device whose clock is
ahead refuses the introduction, with the same result; one whose clock is behind can still sign an introduction that came late,
and that statement then stands past the old address's end.

Limits for a person: changed, Remove a lost device

---

## 2026-12-25 — "Next time without asking" for a line passed on: a place on the one list, and only for typed words

**Status:** built, web and phone.

**Context:** every line the "+" passes on is a card. The rules of 2026-12-23 give the person a "next time without asking".

**Decision:**
- The place goes on the persona's list `_send.unasked`, beside the kinds of value, by the same op (`setSentUnasked`, `to`). One
  list, one row on the persona's card in Mij, each place taken off by a tap.
- A line goes at once only when it came by a command or a fixed phrase, the words stand in it as they were typed, and it means one
  place that is on the list of every self the turn reads for. A line a model worded is a card, also for that place.
- The box to tick stands only on a card with one place. With a choice the same words would be asked again.
- It is kept once the line went out, and the answer to every later line says to whom it went.

**Alternatives:** *a list of its own for places:* two lists behind one promise. *Also for a model's lines:* a wrong line would
leave with nobody having read it.

**Not covered:** the same words, typed for one circle, are asked again once the person is in a second circle.

Limits for a person: unchanged

---

## 2026-12-25 — The trust route: roles hand out no tokens (Frits decided)

**Status:** decided, not built. Reverses 2026-07-18 "Roles are capability bundles that materialize signed cap-tokens on
grant" and the role-token half of 2026-07-30 "Two token kinds, and only two".

**Context:** who may do what is answered in several places at once: role vocabularies, door limits beside each other,
and a role that was to mint signed tokens on grant. In a circle a ladder already exists: `acceptedFrom` on the lane
statements, judged by the device that receives them. Membership stays tokenless (2026-07-30).

**Decision:** Frits, 2026-12-25:
- Roles hand out no tokens.
- The op weight (`opWeight`) is the ladder at a person's own doors (a connection, a bot's screen, an agent, the "+"),
  not in a circle.
- In a circle a role is a signed role definition in the circle's settings, judged through `acceptedFrom`.
- `external` leaves the role templates; it becomes a task grant to a non-member.
- A ceiling per own device comes later.

Nothing is built with this entry.

**Limits for a person:** unchanged

---

## 2026-12-26 — The reply to a line passed on is a quote, read from its own thread and kept nowhere else

**Status:** built, web and phone.

**Context:** the "+" sends a line on and says so; what came back was only in the other thread. The rules of 2026-12-23 ask for a
quote with a link, outside the "+" memory.

**Decision:**
- The "+" keeps with its own turn where the line went and when. The sheet reads the first line by somebody else that came in
  there after it and shows it under that turn: where it is from, the words between quotes, a button to the thread.
- Nothing is copied. The model's memory of the conversation is made of the "+"'s own turns, so the quote is not in it; a line
  erased in its thread is gone from the "+" too.
- A contact's line counts by when it arrived here. In a circle it is the first line by another member, which need not be an
  answer, so the heading says "after your line".

**Alternatives:** *the reply as a turn of the conversation:* the model would get other people's words on any route. *Every line
that follows:* the "+" would become a second inbox.

**Not covered:** a reply that comes in while the sheet stands open shows after the next turn or the next opening.

Limits for a person: unchanged

---

## 2026-12-26 — An address its own person just rotated past is not given the key again, before anything says it was left (the coordinator ruled)

**Status:** built, in the shared round every shell runs.

**Context:** a removal cut off by a closing app rotates the circle's key past the lost device at the next start, before the
hand-over and the retirement have reached the members. Another member's device then saw the old address on the row, vouched
for, without the key, and granted it: the lost device got the new version and could open what was sealed under it until the
next rotation.

**Decision:**
- The round does not grant a key that stood in a version before and that a rotation by the row's present address left out.
- It is skipped, not banned, and only until a hand-over that names either address is on the row; from then on the existing
  rules decide.
- An address added after that rotation was in no version before it, so it is let in as before.

**Alternatives:** *a ban at once:* a lost device that is the present address could put a good one out for good. *Only after the
hand-over:* that is the gap itself.

**Not covered:** in the same window a lost device that is the present address can keep a good device waiting for the key. A
wait can be made up; a key that was handed out cannot be taken back.

Limits for a person: unchanged

---

## 2026-12-26 — A device asks a circle's key lane before it changes the key by itself (the coordinator ruled)

**Status:** built, in the shared round; web and phone hand it the ask.

**Context:** a member's device that missed a key version, and then took the same lost device out by itself, made a second key
of that version. Both are true and every device seals with the same one of the two; whoever lacks that one could not read
what was sealed under it until their next pull of the lanes.

**Decision:**
- Before the round takes anyone out, or rotates past a late key, it asks the key lane once (own devices first, then the
  members) and judges the whole round again with what came. The ask asks every member to answer, also one with
  nothing newer (the empty answer the restore hold already uses).
- The wait ends at the first of: a key statement lands; every own device and member asked has answered; or the cap of
  10 seconds (`keys.askBeforeRotateWaitMs`). *Amended 2026-12-31 (Frits yes): it read "nothing new is sent" and "after
  2.5 seconds: a member with nothing newer stays silent"; on a loaded device the answer came 1.3 s after the wait ended
  and a second key of one version was made (#2250).*
- A circle asked within the last minute is not asked again before a rotation, or a round that cannot write would never stop.
- After a new version of its own a device asks once more, without waiting.
- A person who removes a member or a device does not wait for the ask: that change is always needed. The ask after it covers it.

**Alternatives:** *only after the rotation:* the second key is made each time and has to be carried by everybody. *Keep refused
statements:* a store an outsider could fill.

Limits for a person: unchanged

---

## 2026-12-26 — A search for the members' epoch ends when they answered in both lanes, not in one (amends 2026-12-17, "A search asks from the likeliest addresses first"; the coordinator ruled)

**Status:** built with this entry.

**Context:** the search a restored device's retire makes asks each member about the membership and about the keys. It ended when
every member had answered in ONE lane, moved the device and closed the addresses it had asked from. The last circle's key
answer could still be on its way; the retire then gave that circle one answer window, and a member with a full queue did not
get to it. The retire was refused with one circle of eight held (three runs, each time the last circle).

**Decision:** a member has answered when they did in every lane asked. One who answered in one lane is on their way with the
other: asked again halfway, and waited for as one who greeted, four windows (a minute) at most. Which epoch is found, and who
counts as silent, is unchanged: one answer still settles that.

**Alternatives:** *a longer window after the search:* the answer comes to an address the search closed, and a fixed time is too
short again for a slower member. *Keep the addresses open after the search:* they take places at the relay the retire needs.

**Limits, named:** a member whose app answers in one lane only keeps each of its searches open for the full four windows.

Limits for a person: unchanged

---

## 2026-12-26 — What a retired address decided for others counts only when it is proven, not because it landed first (amends 2026-12-25, "What an address said before a re-key"; the coordinator ruled)

**Status:** built with this entry.

**Context:** a retired address binds what its own chain shows it signed before it stopped, and beside that whatever landed on a
device before the retirement did. The second differs per device. A rules change forged with a lost device's key counted for the
member who heard it before the retirement and not for the one who heard it after, and nothing brought them together. A device
that had applied it never went below that version again. Walked with real agents.

**Decision:**
- As for a forked key (2026-12-06): what an address SAID stays by position; what it decides for OTHERS counts only when its chain
  shows it came before the statement the retirement ends at. That is a rules or settings change, a proposal, a vote, a close, and
  an admin's change or removal of someone else's item. A report being filed says something, so it stays.
- An end that names no line means nothing was said there, so an act that turns up does not count. A retirement that names no
  end proves nothing either way, and keeps the position rule.
- A device goes back to the last rules or settings change that counts when the one it applied is an unproven act, or one of a
  forked key past its fork. For no other reason: an admin who lost the role since keeps what they changed.
- That is looked at when a retirement, or the statement it ends at, lands. The statement itself is kept, so a later proof
  makes it count.

**Measured first:** over the 32 test files with a removal or a restore, 218 addresses were retired; 81 of them had lines of
their own on the removing device, and none of those was left unnamed.

**Alternatives:** *the proof for everything said:* takes away messages members already have. *A named limit only:* members end
with different rules for good.

*A limit added 2027-01-02, see "A retirement cuts the future at once; the cut of the past waits while its chain has a gap".*

**Limits, named:** an act signed on the lost device that never reached the removing device stops counting. A forged one that did
reach it before the removal is named with the rest, and counts. When no earlier change is held here any more, the applied one
stays until an admin's next. An item an admin's forged act had already changed or removed here is not put back.

Limits for a person: changed, Remove a lost device

---

## 2026-12-26 — A connection does no heavy act, until there is a yes per act (a stopgap; Frits agreed to one 2026-12-25, the coordinator ruled the shape)

**Status:** built with this entry. It goes when an act can ask its person first.
Ended 2026-12-27: each heavy act now asks its person first (the yes card, #2147, #2152); see the 2026-12-27 entry "A
connection's heavy act asks its person first (the yes card)".

**Context:** a connected screen acts for its person without them at hand. Of the 77 acts its form offered, 13 weigh 5 or 6: any
setting, putting settings back from the pod, an invite (also as admin), pausing or archiving a circle, a task grant. None
asked for a yes, on any shell.

**Decision:** an act above weight 3 (`opWeight`), or one that states no weight, is no connection's. The form does not offer it, and
the person's own device refuses it before a token is read, so a grant made earlier does not reach it either. One function
answers both (`connectionCeiling.js`), from the weight and not from a list of names, so a new heavy act is out by itself.

**Alternatives:** *a yes per act now:* the better end, and it needs a question on the person's device that no shell has yet.
*A list of names:* the next heavy act is missed. *Off the form only:* another version of the app would still ask, and be answered.

**Limits, named:** a connected screen changes no setting, only how the app looks. An older grant still lists the act it can no
longer do. The household bot's screens are held to a person's role, not to this.

Limits for a person: changed, What a connected screen may not do

---

## 2026-12-26 — Personas on one device are walled from each other; they meet only as contacts (Frits decided)

**Status:** decided. Not built yet: the device today shares one contact book, one alias map, one peer graph and one "known" set
across personas, and signs with the owner key when a sender is not registered. Each crossing is fixed in its own change.

**Context:** a persona's own NKN client greeted contacts with the device's main key, and a second persona could send to an
NKN address only another persona had learned. An audit then found the same root in more places: an incoming message is matched
to the first contact row for its address in a book that holds every persona's rows, so a contact of one persona who writes to
another can get a reply signed as the first. 2026-11-14 already said "a new persona is the real separation"; the code did not
keep it.

**Decision:** on one device, every lookup, send and answer acts for exactly one persona. It uses only that persona's contacts,
peer keys and addresses, circles, items, grants and "known" set. To a persona, another persona's contact is a stranger. Nothing
sent or answered is signed by, or names, another persona or the owner key. The general persona is a persona like any other.
Personas meet only through named gates, as two contacts exchanging cards.

- **A contact two personas know is two contacts,** each with its own row and its own thread.
- **A block is per persona.** The block screen offers "all my personas" as an explicit choice.
- **Named exceptions:** (1) the person's own screens may list across personas, read only; that view never feeds a door, a wire
  check or a model. (2) The owner root keeps custody: derivation, restore, the recovery file, own-device sync, one sealed device
  log and one pod space. (3) A model turn sees several personas only when the person ticked them. (4) The NKN switch and the
  history mirror are per persona; "all my personas" only by the person's choice. (5) Settings may still inherit from the general
  persona.
- **A circle may mix relay, pod and NKN members.** At admission the admin's device checks that each member has a route. An NKN
  member is reached at the persona's NKN address.

**Alternatives:** *one block for the whole person:* a contact could test whether two personas are one person by being blocked by
one and probing the other. *One contact row with a thread per persona:* the shared row is where the wrong-name reply came from.
*The general persona as "you", seeing the others:* anything it sends could carry what the others know.

**Limits, named:** one IP address or one relay socket can still tie personas together.

Amends 2026-07-14 (a persona inherits contacts and circle memberships), 2026-07-28 and 2026-12-03 ("larger circles stay on relays
and pods"), 2026-10-31 (one address per persona per circle: an NKN member has one address in all its circles) and 2026-11-12 (one
block list per device). Sharpens 2026-11-14. Sharpened 2026-12-27: the wall stands at the outward edge; to the person, personas are masks of one self.

Limits for a person: unchanged

---

## 2026-12-26 — A board write is sealed at the shell's one agent call, not in the board's screen (builds "never plain text" of 2026-11-14 for every door; the coordinator ruled the scope)

**Status:** built with this entry, web and phone; the box refuses.

**Context:** only the board's own screen sealed. A post typed in the conversation, one the assistant or the "+" placed, and an
admin's announcement were stored and carried in plain text in a circle that promised sealing. Measured in the web app.

**Decision:**
- Each shell wraps its one call into the agent (`sealBoardWrites`). A board write is sealed by the circle it names, or refused
  with the board's own sentence when the key is not there. A new door is covered without knowing of it.
- What a person reads back through that call is opened. What a model may see of a list is still decided by its route
  (2026-12-25).
- The box builds no key producer, so it refuses a board write into a sealed circle.

**Alternatives:** *Seal at each door:* rejected, a forgotten door is what happened. *Seal inside the agent:* the keys and the
circle's policy are the shell's; moving them is a larger change.

**Not covered:** posts stored in plain text before this stay so. The labels made from a post's words: the next
entry. An answer to a post (`body`) goes to its poster and is not sealed with the circle's key.

**Limits for a person:** unchanged

---

## 2026-12-26 — What is made from a sealed text is sealed with it (the coordinator ruled it: labels opened only on a device that holds the circle's key)

**Status:** built with this entry, web and phone.

**Context:** a sealed post carried its own words beside it. The board's form makes labels from what is typed, all on by default,
and they were stored and sent in plain text: "bord-woord tent" was sealed, with the labels `bord`, `woord`, `tent` next to it.

**Decision:**
- A board write's labels, tags, category and match signature are sealed with its text, as one sealed string, and opened where
  the text is opened. Nothing derived from the words stays readable.
- A post is opened as it arrives, before the driver match reads it. The match runs on the device that holds the key.
- A copy shared to another circle or person has every string sealed, at any depth, except the item's own structural fields
  (`SEAL_RESERVED_KEYS`). Before, only the top-level strings were.
- Guard: every argument a board write takes is either sealed or named in the test with the reason it is not taken from the
  words. A new argument fails until somebody says which it is.

**What stays readable beside a sealed post:** who posted, when, in which circle, whether it is an ask, an offer or a loan, the
date it is due, a photo's kind and size. In a shared copy also numbers, flags and the names of its fields.

**Alternatives:** *No labels in a sealed circle:* rejected, matching would stop there. *A hash of each label:* rejected, a short
word is found by trying words.

**Not covered:** posts stored before this keep their readable labels. A post that arrives before the circle's key is on the
device is not matched later. A device on an older version shows no labels on a new post.

**Limits for a person:** unchanged

## 2026-12-26: A membership act names what it rests on

**Status:** built (`membershipGrounds`, `packages/core/src/security/rosterFold.js`).

**Context:** the roster fold orders statements by their parents and skips a parent it does not hold. An act chained only to its
author's previous statement sat at the start of the lane when that one never arrived. A leave then came before the join it
ends, and the person stayed a member on that device: seen in CI, repeated on two real agents. A removal, a role change
and an admission after an exit had the same hole.

**Decision:** a join, a leave, a removal and a role change name in `deps` the latest admission or exit and the latest role
of the person they are about and of the person who signs. The fold is unchanged. Whoever holds everything computes the
same roster as before: what is named was an ancestor already.

**Not chosen:** a fold that puts an act with a missing parent at the end. It would let an old leave undo a newer join.

**Consequences:** a few hashes more in each such statement. Statements signed before this keep their old place.

**Limits for a person:** unchanged

---

## 2026-12-27 — The repo's licence is MPL-2.0, and contributions come under the DCO (Frits decided)

**Status:** settled (`LICENSE`, every package `LICENSE`, the `license` field of each non-private `package.json`,
`CONTRIBUTING.md`).

**Context:** the tracked files said Apache-2.0, but no entry here recorded that choice. Before the first packages are
published, Frits wanted to settle it: closed services built on the platform are fine, contributing should be encouraged,
and a commercial party should not be able to take the code over by forking it closed.

**Decision:** the repo's own code is under the Mozilla Public License 2.0. Contributions come under the Developer
Certificate of Origin (each commit carries `Signed-off-by:`, `git commit -s`), not under a contributor licence agreement.

**Alternatives / why:** MPL-2.0 is copyleft per file: a changed version of one of our files stays open under MPL-2.0, while
others can still combine our files with their own code under any licence. Apache-2.0 (the unrecorded choice this
replaces) lets a fork close our files too. A whole-work copyleft (GPL, AGPL) would close off combining with closed code,
which Frits wants to allow. The DCO over a CLA: no agreement to sign, and each contributor keeps the copyright in their own
change.

**Consequences:** third-party and vendored code keeps its own licence. The licence does not protect the name; whether
to register it as a trademark is a separate question, not decided here. A check that every PR commit is signed off is
not built yet.

**Limits for a person:** unchanged

---

## 2026-12-27 — The persona wall stands at the outward edge; to the person, personas are masks of one self (Frits decided)

**Status:** decided (direction). It sharpens 2026-12-26 "Personas on one device are walled from each other". Before
anything is built on it, a second opinion and a design note come first.

**Context:** 2026-12-26 walled personas from each other after an audit found leaks: a persona greeting with the device's
main key, a second persona sending to an address only another had learned, a reply signed as the wrong persona. Every
one of those is a leak towards OTHER people: it lets someone outside link two personas or see the wrong mask. From the
person's own side, personas are not different agents: one agent, one owner, one device log and one pod space, with
several masks.

**Decision:** the wall stands at the outward edge. Whatever goes OUT under a persona (a send, an answer, a door, a
connected program, a model turn, a device that holds only that persona) carries only that persona's keys, contacts,
circles and data. Inside, for the person, the personas are one self: the person sees and holds what all of them have,
without copies between them. Which masks an outward act may draw from is a rule the person sets (for example: the
work persona's contacts, assistant and a work device never get the private persona's files).

**Alternatives / why:** *a circle of one's own personas:* it would make copies between personas and devices, and it
would need circle rules (invites, admission, reports) that mean nothing among one's own selves. *A master persona the
others write to:* rejected 2026-12-26; anything it sends could carry what the others know. *The person split as
strictly as the outward edge:* the person would have to share with themself.

**Consequences:** the 2026-12-26 named exceptions still hold, and exception (1) (the person's own screens across
personas) is the rule, not an exception: still never feeding a door, a wire check or a model unless the person picked
those masks. Data a persona made stays that persona's at the edge, so moves keep a row with the persona that made it.
How the "which masks may this draw from" rule looks is not designed yet.

**Limits for a person:** unchanged

## 2026-12-27 — A card's connection point serves that contact only, and a card changes no setting without a yes (Frits decided)

**Status:** decided. It narrows 2026-10-30 "the relay travels with every share and a device without one adopts it".

**Context:** a contact card names the connection points its writer chose. Two paths let a card change something of the
person's own: a device with no point of its own saved the card's point as its own at the add, silently; and the add
sheet's tap on a card's point on the person's own network made it one of her own points, where all her circle
addresses were then registered.

**Decision:** Frits, 2026-12-27: "it's all about choice, so changing settings should always ask the user to accept", and
a stranger's point serves that one contact only. (1) The device without a point is asked first (`adoptInheritedPoint`'s
`accept`, the words in `adoptPointQuestion`); no yes, nothing is saved or dialled. (2) The sheet's tap on a left-out
local point chooses it for that contact only: it is kept on that contact's row (`pointsChosen`), the send to them may
use it (`contactRelayScope`'s `chosen`), it is not listed as one of the person's points and no circle address is
registered there. (3) The add sheet says that a new point is dialled right after the add, to check that the card works.

**Alternatives / why:** *keep the silent adoption:* a card would reconfigure the device. *Keep the tap making the point
hers:* a stranger's address would carry all her circles. A relay's owner decides who uses it; a personal relay (a box
role) is an idea for after the alpha.

**Limits for a person:** unchanged

---

## 2026-12-27 — A connection's heavy act asks its person first (the yes card)

**Status:** built (#2147, #2152). Ends the 2026-12-26 stopgap "A connection does no heavy act, until there is a yes per act".

**Context:** the stopgap kept every act above weight 3 off a connection's form. Frits wanted both: a ceiling the person
sets per program, and heavy acts after a yes.

**Decision:**
- Each grant carries a ceiling, picked on the form and signed with the grant on the grants lane (`connectionCeiling.js`):
  only reading (1), also the person's own things (2), or also changes in the circles ticked (3, the default; at most
  `connections.maxWeight`). An act up to the ceiling runs without asking.
- An act above the ceiling, up to circle control (weight 5), can be ticked; the form marks it "asks you first". At the
  door it is held: the program hears that it waits, and a card in the "+" thread of the self that granted it, on the
  device that took the call, asks the person. Examples: changing a setting, an invite, pausing, archiving or bringing
  back a circle. Yes runs it once, as that self (`connectionActing.js`, `connectionYes.js`, the shared `stepUp.js`).
- No, no answer within ten minutes (`assistant.stepUpTtlMs`), a newer request from the same program or a restart drops
  it; it never runs. With the "+" memory off no card can be kept and the act is refused (`not-asked`). The answer op is
  on the door's never list, so a program cannot answer its own card.
- Never, with or without a yes, also for a grant made earlier: keys and anything that reveals one (weight 6: the
  recovery words, the recovery file, putting settings back from the pod), a device op (adding or removing a device,
  connecting another screen), the withheld ops (`NEVER_DELEGABLE`) and an act that states no weight. The form does not
  offer them and the door refuses them before a token is read.

**Alternatives / why:** *a ceiling only:* a heavy act stays out of reach of every program. *A yes for every act:* a
reading program would ask all day. *The card in the household bot's chat:* that holder answers the bot's own question;
the card is keyed by (person, asker), so a /bevestig never answers a program's card.

Frits agreed 2026-12-30.

**Limits for a person:** changed, What a connected screen may not do

---

## 2026-12-28 — A person's node has no tasks circle of its own; a task names its circle

**Status:** decided by Frits 2026-12-27 (no default store keeps a person's things; claimed tasks go to the person's own
list). This entry records the data that is no longer read.

**Context:** the tasks engine gave every node a circle of its own, 'cc-default' ("Onderling tasks"). A task call that
named no circle landed there, an invite or a pause named it by itself, and the "Tasks → My things" switch copied claimed
tasks into it. No decision kept it.

**Decision:** on a person's node (web, phone, a person's box) the engine has no such circle. A task call that names no
circle is asked in the circle that is open, as a household call is, and refused with `circle-required` ("Which circle is
this for?") when none is open. A door's call (a Telegram line on a person's box) never borrows the open circle, also
when the host reads again on the door's behalf. A household bot keeps its own circle. The tasks kept in 'cc-default' are
not read (declared in `apps/tasks-v0/src/browser.data-break.json`). A task claimed with "Tasks → My things" on is
copied into the person's own personal list ("My things", the list the old household rows moved into) as an entry that
says the circle it came from; the circle's "On your list" block reads it from there, on the web and the phone alike.

**Alternatives / why:** *move the old tasks into the own store once, as the household rows moved:* nothing asked for it,
and the household move was decided for rows a person's box held from Telegram. *Keep 'cc-default' as the person's
"mine":* that is the private home circle Frits said he did not intend.

**Limits for a person:** unchanged


## 2026-12-29 — A stranger refused in any circle is asked back once; a newcomer carries their admin's signed join (Frits decided)

**Status:** decided by Frits 2026-12-29 ("ok", on the second of three options).

**Context:** an admin alone signs a newcomer's join, and only her device sends it out. When nothing of it left her device
before she went off, nobody else in the circle held it: every other member, the circle's box included, refused the
newcomer's validly-signed envelopes as a stranger's, his catch-up ask too, until she came back. The newcomer holds that
signed join himself (the redeem's reply). A device already asked a refused stranger back once, but only in a circle
restored from a recovery file.

**Decision:** a stranger refused in any circle is asked back once, per address, for the membership lane, within the same
window as before (`ASK_BACK_MAX` addresses in `ASK_BACK_WINDOW_MS`, per circle). The one envelope let through from that
address is the membership answer naming that ask; it carries what the stranger holds (the admin's join of him) and his
own address statement. They fold as any statement does: the join counts only with the admin's signature and the admin
admin at that point of the lane. The carrier vouches for nothing. The restored-from-file mark stays for what else it
says; it no longer decides the ask. A newcomer is heard as soon as any one device, his own included, can show the
admin's signature on his join.

Only an address the circle's fold NEVER bound is asked (coordinator ruling 2026-12-29 17:44): a removed member's, and a
retired or revoked device address, stay refused at the door, unasked. That list (`boundAddressesOf`, deriveRoster.js)
is read off the same fold as the roster and cached and dropped with it; when it cannot be read, nobody is asked (fail
closed). What an asked address sends besides the answer is held (`restore.askBackHoldMax`, within the window) and
delivered once the roster gains a key and the sender may speak; it is not dropped (a re-keyed member's lines were lost
that way). On the asked side an ask-back is no sign that the asker admits the address it was sent to (it asks because
it does not), so a re-keyed device does not move its speech to that address for that member (speakAsHeard.js).

**Alternatives / why:** *another admin or the box carries the introduction:* before her word leaves her device nobody
else holds it, so nobody has anything to carry. *A signed invite the box checks:* the invite carries no signature, the
box could not know an invite is still good without the admin's later statements, and it would make the box an admitter
(only a join makes a member; the admitting device checks the pair before any row exists, 2026-12-16).

**Cost:** anyone who knows a device's circle address and the circle id can make it send one ask per address, inside the
window. The asked learn nothing they did not already know (they wrote to that address in that circle).

**Limits for a person:** unchanged

## 2026-12-30 — An act the admin chose nothing for binds every member; a member is asked only where an admin asked (Frits decided)

**Status:** decided by Frits 2026-12-30 (option (a) of two), built 2026-12-31.

**Context:** every act a circle's apps declare took freedom 'optional' when the admin's freedom template said nothing
about it (`DEFAULT_ROW` in `packages/app-manifest/src/freedom.js`), so a default circle showed each member 77 "What I
take part in" rows, most of the settings page. Frits: keep the feature for advanced users and communities, but when an
admin chose nothing, members are not bothered.

**Decision:** the default freedom is 'required'. A member gets a row, and the join and recipe consent cards ask, only
for an act an admin (or a recipe) made 'optional' explicitly, or a privacy floor. An opt-out a member already holds
for an act at the default stays in force and keeps its row, so they can undo it; only an admin's explicit 'required'
for that act ends it. Nothing a person declined comes back on without an act.

**Alternatives / why:** *keep 'optional' by default:* every act is a row nobody asked for. *Drop held opt-outs at the
new default:* an act the person declined would silently come back on.

**Cost:** a member can no longer opt out of an act the admin left at the default; they can still decline what the
admin made optional, and every privacy floor.

**Limits for a person:** unchanged

---

## 2026-12-31 — Basis's mark: the light disc with one low line (Frits)

**Status:** built for the app (#2084 launcher, web tab and manifest, notification shape; #2086 start screen); the site
still shows the old green ring and follows.

**Decision:** Basis's mark is a near-white disc with one dark line low in it, the "only the line" idea of the 2026-12-24
sketches, on the start screen as the line that runs out and becomes the edge of the bottom bar. It is the base for now and
may be refined later; a refinement keeps the disc and the line.

**Alternatives:** a dot on a line, a circle on a line, a small "b" on its line (the 12-24 sketches).

Limits for a person: unchanged

---

## 2026-12-31 — A shape rule for code files, as a guideline that is reviewed (Frits)

**Status:** decided; the guard is not built yet.

**Context:** some files grew so large that an agent spent most of an edit reading them, and packing several statements on
one line kept a line-count cap quiet while the file grew.

**Decision:**
- A file's size is counted in code tokens (from the parse), so packing and comments do not move it; a no-grow cap holds on
  the large files.
- Code lines stay within 140 characters; long strings, URLs, regexes, imports and data tables are exempt.
- A file may carry 3 longer lines without a marker; the rule judges the lines a change adds or touches.
- These are guidelines, not iron rules: the numbers are reviewed when they get in the way, and changed in the guard's header.

**Alternatives:** statements or bytes as the size (statements missed a third of one file's growth in December; bytes move
with comments); a marker comment on each long line.

Limits for a person: unchanged

---

## 2026-12-31 — Through the "+", any op up to circle control is reachable, by a card the app writes (Frits)

**Status:** decided; not built.

**Context:** the "+" offered its model only the own place's ops, up to weight 3; settings that decide who reaches what
stayed on their screens. Frits: "through chat, any op should be callable. An AI going rogue (taking control of the chat
and opids) is prevented by these inline menu's that ask for confirmation, of which the LLM should ofcourse never get
control over." Asked whether that means settings only: "Ok. And actions too." Asked about a circle's admin acts: yes,
within the circle's rules.

**Decision:**
- Through the "+" every op of weight 1 to 5 is reachable, settings and acts alike, a circle's admin acts included. Reads
  and an own preference seen at once run as before; every other act is a card.
- The app writes the card from the manifest and the values: the op's description for a person, each argument under its
  own phrase, the old and new value of a setting, a fixed line per weight. The model's own words never become the
  card's question; words a model supplied are shown as such.
- Only a tap answers a card. Its answer is not an op, a typed "ja" is a line for the model, and the yes runs the exact
  act it showed.
- Weight 4 and 5 are never "next time without asking".
- A circle's act stays within the circle's rules: an act the person's role there does not allow is not offered; an act
  the circle decides together (`changeNeedsVote`) becomes the proposal, and the card says so.
- The door refuses a model's pick it did not offer this turn, also one read from the reply's text.
- The "+" also asks for `circle` and `contact`, each through the card that names the circle or the contact.

**Alternatives / why:** *every op offered to the model at once:* about 25,000 to 33,000 tokens on every line; the door
offers a few, ranked on the device. *Settings on their screens only:* the "+" would not be one door to the app.

**Consequences:** amends 2026-11-16 ("the '+' asks for `own`"), 2026-11-19 (the "+" offered up to 3) and 2026-12-25 ("what
decides who reaches what stays on its settings screen"); each carries a note. Nothing is built by this entry, so the line
below says unchanged; the PR that builds it changes the page on what a person's account can do.

Limits for a person: unchanged

---

## 2026-12-31 — The "+" ceiling gains step 4, the default for every persona (Frits)

**Status:** decided; not built.

**Decision:** the ceiling per persona gains a step: 4, "also my settings and my circles' settings, each after my yes".
It stays a choice per persona, and 4 is the default for every persona. Frits: "Configurable per persona. I would say all
personas should be able to reach its own settings and its circles too." A persona with no value of its own (and none on
the general persona it inherits from) reads 4; a value the person set stays as set, so a chosen 3 keeps meaning what it
meant. The "+" never changes the ceiling: under a lower one it points to the ceiling's row.

**Alternatives / why:** *3 as the default, step 4 by choice:* settings by conversation would be off for nearly everyone.
*Changing what 3 means:* rejected on 2026-12-23 for the same reason as then: a stored value would change meaning.

**Consequences:** amends 2026-11-19 (the default 3, the steps 0 to 3) and rule 1 of the 2026-12-23 "+" entry ("stay as they
are, for now"); both carry a note.

Limits for a person: unchanged

---

## 2026-12-31 — Keys stay out of the chat (Frits)

**Status:** decided.

**Decision:** an op of weight 6 (keys, devices, recovery, identity, what is deleted for good) is never offered in the
chat, with or without a card. The "+" may name its screen and open it. Frits: "Keys out of chat is fine."

**Consequences:** the "+" keeps the rule 2026-12-27 set for a connection's heavy acts.

Limits for a person: unchanged

---

## 2026-12-31 — Opening a screen delegates nothing; what is never offered to a model (Frits)

**Status:** decided; not built.

**Context:** Frits asked: "When the chat only triggers a menu, nothing is delegated right?" Right: a screen or a menu
opened is a place shown; the person acts there.

**Decision:**
- An op withheld from every peer (`NEVER_DELEGABLE`) is reached from the chat only by opening its screen, filled where
  the screen takes a value. It is never a card a model proposes.
- Never offered to a model at all: the reach of an assistant (the "+" ceiling, the "sent without asking" list, the model
  route, the phrases it learned, the parameters that say which apps or roles an assistant has, a member's per-circle
  override of a circle's "no model", the circle's settings for its members' assistants); the answer to any card or held
  request; the ops that pair another screen; and the steps inside other acts (the lanes, ops marked internal).

**Consequences:** builds on rule 2 of the 2026-12-23 "+" entry, on "The circle says how its members' assistants behave in
it" ("never offered to the '+'") and on 2026-12-27 (the answer op on the never list; connecting another screen never).

Limits for a person: unchanged

---

## 2026-12-31 — A highly consequential act asks twice, the second time by the device's lock (Frits)

**Status:** decided; not built.

**Decision:** an act that cannot be undone or that cuts a tie (an irreversible delete; replacing or retiring a device;
leaving or ending a circle, or leaving it without an admin; an act next to keys) asks twice, whatever the door it came
by. After the first yes the request is held as a connection's heavy act is held (one per person and asker, ten minutes,
a restart drops it, no op answers it). The second yes is the device's own lock, through the check the recovery words
already use (`deviceLockLets` in `apps/basis/src/core/agent/ownerPhrase.js`): on the phone the OS prompt, fingerprint,
face or the device code (`apps/basis-mobile/src/core/deviceLockPresence.js`); on the web the browser lock's code. Where the
device has no lock (a browser without one set, a phone without a screen lock), a second card that names the act again.
The op says it is such an act on its own row (`consequence: 'grave'`), with the reason. Frits: "highly consequential acts
need double confirmation or maybe even a verification (asking for biometrics or a code)", and the lock code that exists is
reused.

**Alternatives / why:** *the slash command only, as for "forget this conversation" today:* the chat would still not reach
them, and a typed command is no stronger a yes than a tap. *A new lock check:* one exists and every door already calls it
for the recovery words.

**Consequences:** builds on 2026-12-27 "A connection's heavy act asks its person first" and 2026-12-13 "The first device
stops keeping the root once the words are typed back, and the reveal asks for the device's own lock". It replaces the
code comment that a model is never handed a tool that deletes.

Limits for a person: unchanged

---

## 2026-12-31 — Settings by conversation: one op over the declared settings, weighed by the setting it reaches (Frits)

**Status:** decided; not built.

**Context:** Frits: "About the settings: arent those params? And dont we have a general param editor function? Would it be
simpler to make a settings-oriented wrapper for this param editor, which can then be called through the chat?" Later: "Ok,
but only if you really think its useful." It is: one op of about 100 tokens reaches the 55 settable parameters and the
settings rows, where an op per setting would add about 60.

**Decision:**
- One op, `change-setting {setting, value}`, over the settings rows the manifest declares and the settable parameters.
  "Find a setting" and the chat read the same rows.
- Its row declares the widest it may write, as `set-param` does (circle control, 5). Each call is weighed by the setting
  it reaches, never above the row, and that weight decides: at once, a card, or not offered.
- Every settable parameter declares what it is (`preference` or `control`; in doubt `control`), says when it is an
  assistant's reach (then never by chat), and carries a hint and keywords beside its label, in every language.

**Consequences:** amends 2026-11-19 (a second way of weighing, by the call's target); the entry carries a note. It takes up
the "deliberate future opt-in" for settings by conversation, noted in the parameters manifest on 2026-08-10.

Limits for a person: unchanged

---

## 2026-12-31 — The person's own-action record: raw events, kept 13 weeks by default (Frits)

**Status:** decided; the record is built (#1378 to #1381); the self on each entry is not.

**Context:** the record of what a person did in Basis was first planned as counters per day (2026-10-30). Frits then
chose raw events, from which summaries are computed and of which only a summary leaves, and 13 weeks. That was not in this
file. Asked for the keeping time: "8 or 13, i dont know. Just choose a sensible default and let users configure
themselves."

**Decision:** one entry per act on this device's log: the op, the door it came by, an outcome where it did not run, the
circle, the time, and the self it was made as. Never the arguments, the words or another person. Local, never fanned to a
circle or a contact; copied to the person's own storage only when the history mirror is on. On by default, kept 13 weeks
by default, both changeable in My data. A weekly summary the person sends is computed from it, and only that summary
leaves, after their yes.

**Alternatives / why:** *8 weeks:* an act done once a month would count twice; 13 holds a quarter, three counts, and the
entries hold no words. *Counters per day:* summaries could not be recomputed from them.

**Not decided:** phrases the "+" learns from the person stay on this device for now. Frits: "in the future it would be
cool when learned phrases are part of your persona maybe anyway? Or even cross persona? Lets think about this after the
alpha."

Limits for a person: unchanged

---

## 2027-01-01 — The hold sends in the order the sends were asked, per peer address and per address of ours (Frits agreed, on the coordinator's advice)

**Status:** decided; built with #2300. Two waits bounded with #2307; slots without order decided 2027-01-02, build pending
(both added below).

**Context:** a send that found a live route went out at once, ahead of messages this device still held for the same
peer. A restarted device sent the retirement of its old address straight to a member while its rotation for that member,
said as the old address, was still held. The member folded the retirement first and refused the rotation when it came:
the rotation was lost for good. Found through the flaky re-key relay test. Nothing in this file gave the hold an order.

**Decision:** a hold-forward send never goes ahead of what this device still holds for the same peer address as the same
address of ours. What is held goes first, and a send joins the hold behind it where the peer does not answer, over a
restart too. Each address of ours is flushed by itself, so a door that is silent to one stops only that one. A message
stays held, and in the stored outbox, until it was sent; a receiver may therefore get one twice, and hands it on once by
its message id (a payload without an id is not de-duplicated). This is the sender's own order and no guarantee of arrival: nothing may be correct only when messages
arrive in the order they were sent (the 2026-12-07 entry "A re-key says the next address on the membership lane, before
it retires the old one" stands: catch-up brings both, in any order). The rule is written out in
`docs/conventions/carrying-index.md`.

**Alternatives / why:** *one order per peer across all our addresses:* a door silent to one address of ours would stall
what the others hold. *No order, as before:* it is what lost the rotation. *A receiver-side fix only:* the receiver's
refusal is owed its own fix (below), but a sender that knows the order it was asked in has no reason to send out of it.

**Open:** the receiver still refuses for good a rotation said as an address whose retirement it folded first; owed as
its own fix. *(Closed the same day: the next entry.)*

Limits for a person: unchanged

---

## 2027-01-01 — An address its member retired is refused plainly, and that refusal pulls the circle's lanes (Frits agreed)

**Status:** Frits agreed 2027-01-01, to the fourth of four options (put to him by the coordinator, after a second
opinion).

**Context:** the order in which a device takes in what a circle said must not change where it ends (2026-12-07). A
re-keying device says its rotation as the address it is leaving, because the members may know no other yet, and then
says that address's retirement. A member that folds the retirement first refuses those envelopes at its door. The
rotation inside is signed by the next address and would count; it is the envelope that is refused, before anything is
read. When that member already held the next address, nothing made it ask again: the pull after a refusal waits for
the roster to gain a key, and it gains none. The rotation stayed away until the next start. Seen as the relay case
that failed one run in some (`rekeyCutOffSecondDevice.relay.test.js`), and repeated in a circle of two
(`retiredAddressEitherOrder.relay.test.js`). A second fact found beside it: the door treated a retired address as a
stranger whose roster read may be behind, and held its envelopes for a second judgement (64 envelopes or 1 MB per
circle), though no roster read can ever admit it.

**Decision:** three parts, none of which admits anyone new.
- *The door knows a retired address.* The roster snapshot it judges by also holds the addresses that the members on
  it retired. Such a key is refused with a reason of its own: not held for a second judgement, and not let in as an
  awaited answer either, also when an ask to it is still open from before its retirement
  (`circleSenderAuthorization.js`). Nothing of the envelope is read or kept. The same where the door has no roster
  recorded for the circle (the only other member shows no live address).
  *A retirement counts there only for an address its author's own row held.* A member can name any address in a
  retirement of their own. It counts at the door when the fold marks it as one the row held (proven with a link that
  names the member, its primary, or the address that signed the hand-over to the next: `held` on the row's entry,
  `deriveRoster.js`), or when the door itself read it as a live address of that same member earlier in the run. Any
  other named address is judged as before, as a stranger's. So one member cannot get a newcomer's address refused
  plainly, where a stranger is held and asked back.
- *That refusal pulls from the member who retired the address.* From the live addresses of that member's row and
  nobody else: it is that member's device that holds what the old address carried. At most once per window per circle
  (`circle.retiredRefusalPullWindowMs`, 30 s): at once when the window is free, otherwise once more when it ends, so
  a refusal after the last pull always gets a pull (`catchUpAfterRefusal.js`). *The window grows while the pulls bring
  nothing:* when a pull is about to run and the circle's lanes hold what they held at the pull before, the window is
  multiplied (`circle.retiredRefusalPullBackoff`, 2) up to a ceiling (`circle.retiredRefusalPullWindowMaxMs`, 30
  minutes); when they hold something else, it is the first window again. A member who shows no live address is not
  asked, and that does not count as a pull that brought nothing. Nothing goes to the retired address.
- *A device says its present address around a retirement.* Right before it says the retirement of an address it
  left, as the address each member still admits; and once after the retirement has left, or after it folded one that
  another device of the person said, as the present address itself (`addressIntroductions.js`). A member that does
  not know the present address refuses it as a stranger's and asks it back, as decided 2026-12-29. That second one
  names the address it must leave as: a member who wrote to the old address after its retirement was said would
  otherwise be spoken to as the old address again. A send that names its address is not held for a member who is
  away; that member gets the first one, held ahead of the retirement. Each is said once per circle and present
  address in a run, not once per retired address (a device that takes in many past retirements says it once), and
  counts as said only when it reached someone.
- *What answers an ask-back leaves as the address that was asked.* The asker lets in only the answer from the
  address it asked. The answering device otherwise speaks to a member from the address that member last wrote to,
  which can be the retired one when a request of the member's crossed the retirement on the way: that answer was
  refused, and the member never learned the next address (`governanceCatchUp.js`). For the same reason a device that
  introduces its present address again to a member it speaks to from a retired address says it as the present address
  too (`realAgent.js`).

2026-12-29 is not amended: a retired address stays refused at the door, unasked. No wire format changes.

**Alternatives / why:** *a retired address of a current member may still carry announcements and lane statements,
each judged by its own proof:* the only one that needs no round trip, but it lets the holder of a lost device's key
past the door into three doors written for members as carriers, and changes a sentence decided three days before.
*Ask the retired address back:* works only while the member's device still holds the old key, tells whoever listens
at that address that the asker is there, and amends the same sentence. *A signed refusal
frame, after which the sender says it again from its present address:* covers every kind of message, but it is a new
wire frame on both sides and the door is no longer silent to a retired key.

**Cost:** whoever holds a retired address's key and knows the circle can make a member ask the retiring member's
live addresses for the circle's lanes: five requests per live address of that one member, once per window. While
those pulls bring nothing the window doubles to its ceiling, so a key that keeps sending ends at one such pull per
30 minutes. "Brought nothing" is read from how much the circle's lanes hold, so in a circle where other statements
arrive in the meantime the window stays at the first one (one pull per 30 s, still from that one member). The hold
for a second judgement is not made safer by this: the retired key no longer lands in it, but whoever knows the
circle's address can still fill it with any key the roster does not know (64 envelopes or 1 MB per circle, as
before). A member that folds a retirement first ends as one that did not only after a round trip with a device that
holds what is missing: the pull, or the ask-back and its answer. In a circle of two that device is the re-keyed
member's own. A retirement of an address the fold cannot tell was the member's own (no link proof in the fold, no
hand-over statement) and that the door never read as live in this run is judged as a stranger's: held once, then
dropped, as before this decision.

**Not decided:** whether a device should also keep a key statement whose signer it does not know yet. Today it is
refused and asked again; kept, a third member's catch-up alone would close this in a circle of three or more, without
the re-keyed member's own device.

**Added 2027-01-02 (Frits agreed, on the coordinator's advice):**
- *A slot carries no order.* A slot is a send with a `holdKey`: a request that the next one under the same key replaces,
  such as a catch-up request at start. It keeps no send waiting and is flushed beside the messages. Without this, held
  catch-up requests went ahead of a person's own message at start, while their order means nothing.
- *The two waits of the order are bounded* (`packages/secure-agent/src/createSecureAgent.js`). (1) If the stored outbox a
  previous run left is not read within `secureAgent.outboxRestoreWaitMs` (30 s) of a start, sends and flushes go on
  without it, with a warning in the log. Only then can a new message go ahead of one held from before the restart; what
  the outbox holds joins the hold in its own place when the read comes. (2) A held message whose send does not finish
  within `secureAgent.flushPutWaitMs` (2 min) stays held and the flush ends, as for a peer that does not answer; nothing
  counts against the contact. Without a bound, a store or transport that never answers would keep every message waiting.
  Neither is reached on the three shells today (their stores answer from memory, the relay's send is bounded); they are
  for a host with a slow store or an unbounded transport.

Limits for a person: unchanged

---

## 2027-01-02 — A retirement cuts the future at once; the cut of the past waits while its chain has a gap (Frits decided, on the coordinator's advice and a second opinion)

**Status:** decided; build pending (ledger L2271).

**Context:** a retirement (`address-revoke`) names the last statement of the old address that counts (its end). When a
member folds the retirement before it holds that statement, the walk back along the old address's chain cannot reach it,
and today everything the old address ever signed stops binding there. Seen with real agents: a member who was admin fell
to member, others fell off her roster, her door admitted none of them, and she made a key version of her own. It heals only
when an ask-back brings the missing piece. The cause: the statement was signed in a session cut off before its fan ended
(the re-key of 2026-12-24, "A re-key says both facts before it moves"), and at the next start only the retirement was said
again. Order in transit is not the sender's either (2027-01-01, above), so a fix at the sender alone does not close it.

**Decision:**
- The retirement takes effect at once for the FUTURE: nothing the old address sends after it counts. The 2026-12-07 rule
  ("A re-key says the next address on the membership lane, before it retires the old one": the retirement never waits) is
  untouched.
- Only the cut of its PAST waits. While the chain back to the named end has a gap (the end itself, or any link on the way,
  is not held here), what a member already had from that address keeps counting by its arrival position, as a retirement
  that names no end does. The device asks for the missing piece (the gap ask that exists; the retirement's end counts as a
  parent for it). Once the gap is closed, the chain alone decides again, and what is not on it stops counting, as before.
- A statement of the old address that arrives after the retirement has no position, so during the gap nothing new of that
  address is taken, except the named end and what the chain then shows below it.
- No standing rule "no new key version in that state". First seen whether the double key goes away by itself with this
  rule.
- The sender says again everything the old address signed in the cut-off session, ahead of the retirement, not only its
  last statement.

**Amends:** the 2026-12-24 paragraph of the 2026-12-06 entry ("A forked key's acts on others count only from before its
fork"): arrival order is never the cut where the chain can say; it stands in only while a statement the retirement names is
missing, and ends by itself. **A limit added to** 2026-12-26, "What a retired address decided for others counts only when it
is proven": during the gap, an act on others (a rules change, an admission, a removal, a role) that already reached a member
counts there by position, though it is not proven. That entry's own line "a retirement that names no end proves nothing
either way, and keeps the position rule" now also covers an end that is named and not held yet.

**Alternatives / why:** *the sender fix alone:* the statement may exist on one device only, and that device may never start
again (the very case 2026-12-24 was written for); a relay that holds back one frame would still collapse a member's roster.
*"What the old address signed keeps binding until the end arrives", whenever:* a holder of the lost key could sign new
statements after the retirement and have them bind wherever the end is missing. *Hold the retirement until its end is
here:* breaks 2026-12-07 (a retirement is stalled by withholding one message), and a lost end keeps the lost device a member
for good. *The gap read as "the end is not held" only:* a cut-off session can leave two statements unsaid, and the roster
would collapse again when the end lands and its parent is still missing.

**Limits, named:** members can hold different rosters while the gap lasts, and for good where the end was lost with its only
holder. What the lost key signed and delivered to a member before the retirement reached them keeps counting there until the
gap closes, also an act on others. It gains nothing new: what arrives after the retirement does not count. The limits page
says this under its heading when it is built.

**Limits for a person:** changed, Remove a lost device

## 2027-01-02 — A retirement names the person-key version its ceremony ended at; from its fold no word below it counts (Frits decided, on the coordinator's advice and a second opinion)

**Status:** decided; built with this entry. Amends both 2026-12-14 entries ("a receiver checks it against the person key
the member's row shows, at that version, and nothing else"; "a row shows the addresses the member's current person key
vouched for").

**Context:** a member can fold a device's retirement before the person-key rotation of the same ceremony. The row then
shows the OLD person-key version, which every device of the person held, a lost one too. Until the rotation folds there,
an address that the lost device vouches with that old key is taken: through the announce door (the word verifies against
the key the row shows) and through the ask-back's own announcement. It became the row's PRIMARY address and stood in the
addresses the sealed circle's key follows. An address planted BEFORE the retirement, while the member had heard of no
rotation, survived the retirement too. Frits chose option (a), "a retirement counts only with its re-key". Taken as
worded, that holds the retirement back, which 2026-12-07 and the 2027-01-02 entry above both reject. It was rephrased so
that it waits for nothing (second opinion, 2027-01-02).

**Decision:**
- An address retirement (`address-revoke`) names the person-key version its ceremony ended at (`payload.keyVersion`). The
  root's reveal covers it, with the cut (`upTo`). It is named only where that ceremony said the rotation in that circle.
  A retirement made without a rotation names none and works as before.
- From the moment such a retirement folds, no word below that version counts on the author's own row, whatever key the
  row still shows. Every address that has words is not live, not vouched and not the primary there until the rotation
  folds. The row shows the version (`personKeyFloor`). The rotation, when it folds, brings what it vouches for.
- From then on, an address the member's OWN lane gave the row (an `address` statement) stands only on a word at the
  current version, also once the rotation has folded. A lane statement carries such a word whenever the device holds a
  person key; one with an old word, or none, is what a lost device says, also before the retirement.
- The announce door refuses such a word for good ("below-retired-key-version"), however well it verifies under the key
  the row shows.
- A ceremony rotates the person key BEFORE it retires: the replace ceremony and a persona's removal now do it in that order,
  as the general removal already did.
- The retirement still cuts at once (2026-12-07 and the 2027-01-02 entry above are untouched). The wire form of the
  retirement changes; no compatibility is kept: an older app refuses every retirement that names a version (the reveal's
  facts differ), so a member on an older app does not take the removal until it updates.

**Amends 2026-12-14:** the key the row shows is no longer the only thing a word is checked against. A retirement of the
member that names a higher version takes every word below it out, before that version itself has folded.

**Why:** the retirement is what a member is sure to get of a removal (it is said again at later starts); the rotation is
said once. Joined, a member that has the retirement has the rotation's effect, in either order, and the rule leans on the
phrase alone, never on a key a lost device keeps.

**Alternatives:** *(a) as worded, the retirement folds only with its rotation:* the retirement would wait, against
2026-12-07, and while it waits the old address itself stays live, held by a full lost device. *(b) a row with a retired
address takes no new address on an old-version word:* closes the plant after the retirement only, not one made before.
*(c) accept it as the 2026-12-14 window:* the lost device would be the member there, served and sent what the person is sent.

**Limits, named:** until the rotation itself folds at a member, the person's other honest devices are off that member's row
too, as right after any re-key. After it, a kept device whose address only the lane gave the row, with a word of the old
version, is off until it says its address again with the new key: at its next start or reconnect, or when it next speaks
to that member. This applies only to a device on its own address; the persona's shared address is vouched by the rotation. A ceremony whose rotation was not said in a circle names no version there, so that circle
keeps the old window until the rotation is said. A member who has heard nothing of the removal is helped by no rule.

**Limits for a person:** changed, Remove a lost device

## 2027-01-02 — Own devices are asked first, by device address, in every lane at every connect (Frits agreed, on the coordinator's advice and a second opinion)

**Status:** decided; built with this entry. Amends 2026-10-25 ruling 3 (the roster seed: "a new own device pulls the
membership lane from a sibling over the own-devices lane"): that pull is not only a new device's, and not only the
membership lane's.

**Context:** Frits, 2027-01-02: "many things should be exchanged by your own devices by default". The rule existed (the
sitting of 2026-09-16: the person's device set is a standing peer of every channel, also as a catch-up target; the
carrying index, "Between my own devices": "and ask them for theirs on connect") but was built only as the carry of a
statement, sent once (`siblingCarry.js`), and as the pull of a device that becomes a persona's point. The ordinary connect
pull asked other members only in the membership, governance and key lanes, and asked "own devices" at the own row's
circle addresses in the content lanes. Since one address per persona (2026-10-31) those are the address every device of
the persona shares, or a retired one: a device spoke to its own circle address as to a member, and was refused as the
retired address it spoke from. A box that missed a carry (away longer than the relay keeps a message, or a receive that
failed) saw nothing until a point move, and in a circle of one person with two devices nothing at all.

**Decision:**
- Every lane's catch-up (`JOIN_PULL_LANES`: membership, governance, keys, tasks, chat) asks its targets through ONE
  function, `catchUpTargets`: first the person's other live devices of the circle's self, by DEVICE address, from the
  device map (the agent's `ownDevicesIn`); then the other members at their per-circle addresses, as before.
- At every connect and start pull, at a join, at a point move, in a held restore's ask: the same targets, so no caller
  keeps an own-device list of its own.
- The own row is never a target, and neither is this device's own circle address on any row. A device never speaks to
  its own circle address as to a member (`speakAsHeard`): an own address is spoken to, if at all, from the current one.
- Stays refused: every envelope signed by a retired circle address, the own row's too; nothing is asked at a retired
  address; a device whose record is revoked, or that the person retired on a lane, is not in the device map and is not
  asked. A sibling only carries: each lane judges every statement by its author, as from anyone.
- The content lanes count an own device's answer as before: it ends the wait only when no other member can be asked.

**Why:** the carry is sent once; without a pull from the siblings a device that missed it stays behind for as long as no
other member happens to hold and serve the statement. A pull that every lane makes through one function cannot be
forgotten by a new lane: a fitness test walks the lane registry.

**Alternatives:** *(a) let the own row's circle addresses stand as the own-device route:* they are the device's own
address since 2026-10-31. *(b) accept an own row's retired address as a sibling's:* rejected in #2303, a lost device holds it.
*(c) carry more often instead of pulling:* a carry that fails is not known to have failed; the pull is what reconciles.

**Limits, named:** which kinds of device count as own (a light device, a borrowed one) stays apart. The person-key rotation
still vouches only the address the rotating device answers on; a kept device on an address of its own (a device-derived
one from before one address per persona) is not vouched by it yet, because the rotating device cannot tell which circle
address belongs to which sibling in its device map.

**Limits for a person:** unchanged
