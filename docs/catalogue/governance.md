# Governance

Area: who decides in a circle, and how a decision is made, carried and checked. A removal, a role change, a rules
change, a settings change and a key rotation are GOVERNED actions: each follows the class the circle's policy names
for it. Reports ride the removal class. Started by Fable, 2026-11-13, from the code after the L663 work (the doors,
the receiver gate, the drawn sample). Core or module: **core** (the decision grammar lives in shared basis code and the
kernel's roster fold; every shell composes the same binding).

## What a person can do

- See the circle's open decisions, their tally and deadline, and vote where the class lets them (the Decisions
  screen, web and phone); see the settled ones as history. **The door:** the circle's ⋯ menu, "Decisions" /
  "Besluiten", for every member (back in the alpha's menu since 2026-11-14: the screen is the only place a vote on a
  removal, a role or the rules is cast, the only place an admin sees a report, and the only place the changes made
  without the vote are listed). A member hears of an open decision as a line in the circle's conversation ("A decision
  opened: … your vote may be needed"), rendered from the proposal statement; the line itself is not a way in yet.
  A second door: Vandaag's "Wacht op jou" chip ("N stemming(en) voor jou open") opens this screen for that circle,
  where the vote is cast in one tap (web and phone, 2026-11-20; it opened the circle's settings before).
- As an admin, set WHO DECIDES each governed action: one admin (`any-admin`), the admins together (`admin-quorum`, a
  majority of the admins; a single admin is the quorum), the whole circle (`member-vote`, a majority of all members),
  or, after the alpha, a few drawn members (`random-sample`, built and held back, see below). Who decides is itself a
  setting: changing it follows the settings class.
- Remove a member, make someone an admin or an admin a member again, change the rules, change a setting: each goes
  through the circle's rule. Where one admin may decide it is done at once (with a propose + resolve trail); otherwise
  a proposal opens and the screen says so. An admin may always step down from their OWN role; that never waits.
- Past a decision's deadline, an admin may decide a stuck member vote (the override).
- File a report on a post, a message or a member; the admins see it and may act on it (a member-target ban is a
  removal, under the removal class). The member it is about never receives it, also when they are an admin; when
  they are the circle's only admin, the reporter is told nobody else can read it and nothing is sent.
- See a change someone made WITHOUT the vote the circle requires: it is listed on the Decisions screen ("X changed the
  rules without the vote this circle requires. The change is not applied.") and no device applies it.
- Switch an app, a feature or an act off for the circle and have it hold on every member's device, not only in each
  sender's app: a task added after "add task" was turned off is not shown on any other member's device, and is taken
  back on the sender's own; what was made while it was on stays. A member who joins later still gets the existing rows.
- When the last admin leaves, the circle passes to a caretaker computed from the log (every device names the same
  person; nobody is asked).
- Found a circle by answering the conflict question: "an admin decides" (the default) or "the circle votes"; the
  answer decides who removes members. ("Two random members mediate" returns with the drawn sample, after the alpha.)

## Where

- **The classes and the one rule:** `apps/basis/src/v2/circlePolicy.js` (`GOVERNANCE_ACTIONS`, `GOVERNANCE_CLASSES`,
  `DEFAULT_GOVERNANCE`, `decisionClassFor`; `changeRole` is decided by `changePolicy`'s class; `changeNeedsVote` is
  THE rule the doors and the receiving devices both ask, admins counted from the roster, an unread roster fails
  closed; `decisionSample` for the drawn sample).
- **Deciding:** `governanceDecision.js` (`resolveGovernance`, the tally per class; `drawSample` for `random-sample`,
  drawn with the caretaker succession order seeded by the proposal's hash, never the proposer or the member it is
  about), `governanceLog.js` (`foldGovernance` over the verified events; a close folds only from an admin, or from the
  proposer withdrawing their own proposal: anyone else's would freeze the vote on every device; a close this device
  folded from an admin keeps counting after a demotion: `keptCloses.js`), `governanceOrchestrator.js` (propose ·
  vote · override · tally · enact; an op that refuses closes the proposal as rejected; the deciding proposal's id
  rides into what is enacted), `governanceHost.js` (each action → its real op), `governanceView.js`.
- **The doors** (one per governed act, the same for web and phone): `governanceDoors.js` — `removeMemberDoor`,
  `changeRulesDoor` (with `readCircleRules` / `rulesForSave` over the circle's `group-rules` head), `changeRoleDoor`,
  `changeSettingsDoor`.
- **The binding:** `governanceAppWiring.js` `bindCircleGovernance` — ONE per shell (web `shellGovernance`, the phone
  launcher's binding passed to its screens); `policyEnactor` writes an enacted setting and states it on the lane;
  `view()` carries the refused changes.
- **The receiver gate:** `governanceReceiverGate.js` (`writeSkippedTheVote`, `gateCarriedWrites`,
  `refusedCarriedChanges`), applied in `rulesUpdateLane.js` `applyRulesUpdates` and `policyUpdateLane.js`
  `applyPolicyUpdates`; every shell (web, phone, box) hands them `readPolicy` and `membersOf`. A device trusts its own
  tally of the votes, never a recorded "approved" alone.
- **The membership gate:** a removal or a role change made without the vote the circle's rule asks takes effect on no
  member's device. `governanceReceiverGate.js` `membershipGateFor`, handed to the kernel's `foldRoster` as
  `governedGate` by pinboard's roster read (`membershipRead.governedGateFor`): no settings statement ever asked a vote →
  one fold as before; otherwise a two-pass read (the first pass gives the members the tally counts). Every removal,
  role change and rules change is stamped with the settings version its device had seen (`policyVersion`, at
  `membershipEmit` and the rules emitter, whichever path wrote it); an author's own later settings change draws its
  line through their own hash chain (`membershipUpTo`, `authorChainCut.js`), so what they signed before it keeps its
  stamp. Never asked for a person's own acts (leaving, stepping down, the caretaker's acknowledgement). Admissions
  (`join`) are not gated: the policy has no admission class yet. So, plainly: an admin who may admit alone can admit
  accounts and win a members' vote with them. A vote counts the roster as it is now (only the votes of members on it),
  and an open decision says how many of today's members joined since it was made (from the joins' signed times, which
  the joining device sets: a hint, not a gate). Freezing a vote on the members of its moment was tried and not adopted:
  the log cannot prove the order of a join and a proposal (docs/decisions.md, 2026-11-15). Governed admissions come
  after the alpha.
  An author's stamps bind only that author: an admin who never stamps above an older settings version keeps being
  judged by it after ANOTHER admin tightened (no device can tell them from an honest admin who was offline); it is
  signed, attributable and shown. Two admins' settings at one version merge "who decides" strictest-first per act
  (member vote, then the admins together, then any one admin): `denyWinsMerge`'s governance order.
  Accepted with it: a voted LOOSENING that arrives beside another admin's unrelated change at the same version (which
  carries the old, stricter class) loses until a later version states it again.
- **The switches on arrival (the items lane):** `contentLine.js` (which settings a content statement is judged by: the
  newest change it is not behind; `settingsForContent`), `contentJudge.js` (`judgeItemStatement`: apply · refuse ·
  wait), `itemsRail.js` (every statement judged before it reaches the store, whatever brought it; `rejudge` takes back
  by rebuilding a row from its statements still allowed), `keptPolicyChanges.js` (the settings changes the settings
  lane kept, per device, asked of the lane at a quiet start), `contentJudgments.js` (what a device proved, the act a
  statement arrived as, and the row as it was where a take-back needs it: the silent `content-judged` kind on its own
  log). A head served at catch-up carries `served` in its signed body and is taken only when this device asked
  (`frontierReplay.js` hands the rail `{asked: true}`). The settings lane is handed its rail at boot in every shell
  (`scripts/shell-seams.mjs`). The chat lane binds by the conversation kinds, a filter every reader asks
  (`conversationKinds.js`). A write into ANOTHER circle than the one the door asked (an appointment's copy into a
  pair circle) asks that circle as its receivers will (`writeIntoRefusal` in `circleActGate.js`, with this device's
  kept settings changes) and is refused in words where they would refuse; where this device does not know the kept
  changes yet, it is not refused and the receivers decide.
- **The roster and the caretaker:** `packages/core/src/security/rosterFold.js` (`foldRoster`, `caretakerOrder`),
  folded by pinboard's `deriveRoster`.
- **Screens:** web `apps/basis/web/v2/circleGovernancePanel.js`; phone `CircleGovernanceScreen.js`; the doors' callers
  in the settings, members and rules screens of both shells.
- **The create wizard:** `apps/basis/src/core/wizards/createGroupState.js` `policyPatchFromState` compiles the
  "decide together?" answer to the settings class and the conflict answer to the removal class (`CONFLICT_TO_CLASS`).

<!-- catalogue-ops
governance: governance.propose governance.vote governance.resolve governance.policyUpdate governance.rulesUpdate governance.reportFile governance.reportResolve
pinboard: removeMember setMemberRole editGroupRules recordGroupRulesUpdate getGroupRulesUpdateStatement broadcastCircleGovernance
-->

## Proof

- Who may close a proposal: `test/v2/governanceWhoCloses.test.js` (a plain member's close changes nothing, the admin
  still enacts; the proposer withdraws, never enacts; in any arrival order).
  `test/v2/keptCloses.test.js` (kept after a demotion, a restart and a compaction; a fresh device reads today's admins),
  `test/fitness/everyGovernanceFoldReadsKeptCloses.test.js`; the hostile close in `memberWithoutAuthorityRefused.relay.test.js`.
- The doors: `test/v2/governanceDoors.test.js` (removal), `governanceDoorRules.test.js` (rules), `governanceDoorRole.test.js`
  (roles), `settingsGateInForce.test.js` (the settings Save asks the rule in force, admins from the roster).
- One binding per shell, enacted settings stated on the lane: `test/fitness/governanceOneBindingPerShell.test.js`;
  an enacted removal is the whole removal: `test/fitness/governanceEnactsWholeRemoval.test.js`.
- The receiver gate: `governanceReceiverGate.test.js`, `receiverGateApplies.test.js` (a lone admin's change under
  admin-quorum is not applied; the voted one is), `test/fitness/receiverGateWiredInEveryShell.test.js`; refused
  changes shown: `refusedChangesShown.test.js`.
- The drawn sample and the wizard's answer: `randomSampleClass.test.js`.
- The membership gate: `membershipGate.test.js`, and walked with three real agents in
  `membershipGate.walk.test.js` (a lone removal under "admins decide together" holds on every device; under any-admin
  it removes; a removal made under any-admin stays after the circle tightens), and over a real relay in
  `membershipGate.relay.test.js`: a lone removal and a lone promotion hold on the other admin's device; the same
  removal and promotion, proposed and voted yes by both admins, take effect on both devices (red with the gate off);
  where the members decide, a plain member's yes approves the removal, and it lands on both devices once an admin's
  device enacts it (the admin's act; by default nothing enacts on its own).
- The switches on arrival: `itemsLaneSwitchesThreeDevice.test.js` (three real agents and a joiner: a changed sender
  that skips its own gate; a row made before the switch-off stays; one racing it is refused on the others and taken
  back on the sender's; a backdated one is refused everywhere; all three end equal; the joiner gets the existing rows,
  served in answer to its ask, with adding off), `v2/itemsLaneSwitchesBind.test.js`, `v2/contentJudge.test.js`,
  `v2/contentLine.test.js`, `v2/contentJudgments.test.js` (the kind's four conditions), `v2/itemsServedHeads.test.js`,
  `v2/itemsLaneQuietStart.test.js`. The chat lane: `chatKindsSwitchThreeDevice.test.js` (three real agents; a changed
  app sends a chat line where the circle allows asks only: kept on the log, not shown, counted or notified on any
  device, the sender's own included; back on, it shows), `v2/conversationKindsBind.test.js`. A write into another
  circle: `shareIntoSwitchedOffPair.relay.test.js`, `v2/writeIntoRefusal.test.js`.
- The door on both shells' menus: `alphaSurface.test.js` and the phone's `circleDetailActionsProjection.test.js`.
- The caretaker over a real relay: `test/v2/caretakerHandover.relay.test.js`; a removed member refused on every
  member's device, for every circle message in the wire register, the asks and offers too:
  `removedMemberRefusedEverywhere.relay.test.js` (a new one cannot land unwalked:
  `fitness/everyCircleWriteHasAHostileJourney.test.js`); the classes and tallies:
  `governanceDecision.test.js`, `governanceHost.test.js`, `governanceOrchestrator.test.js`.

## Decided, not built

- **The drawn sample is held back for the alpha** (`DRAWN_SAMPLE_ENABLED = false`): its draw was seeded by the
  proposal's own hash (the proposer could re-word until it suits them) and drawn from the roster at fold time (an
  admitting admin could steer it). No circle can hold the class until the fixed draw is in: each eligible member's
  device signs a fixed message over the proposal (a value nobody can vary), the seed covers ALL eligible members of the
  roster frozen at the proposal. The decision code is built and tested.
- **A decision is judged by the policy in force on the receiving device**, not the policy at the time it was made.
- **Polls with a real circle effect** (a typed poll item whose outcome is told or enacts a governed action): L737.
- **No view of a circle's earlier rules.** A rules change is a versioned statement on the rules-update lane; each
  device keeps the newest only. The Decisions screen lists settled decisions, a rules change among them, as history; no
  screen shows the text a change replaced. The older broadcast of the whole rules document with a merge in the editor (and a
  device-local copy with versions) was removed on 2026-11-26: nothing sent it and nothing read what it stored.

## Open rows

- L663 (the build: the membership gate, the last admin's step-down prompt) · L845 (the wizard's default conflict
  answer, Frits) · L843 (retire the old rules-broadcast path) · L737 (polls).

## Decisions that bind this area

- `docs/decisions.md` 2026-07-25 "L4 governance" (decision classes; a removal by an admin and by a vote are one action
  under two classes) and "Last-admin" (the caretaker, computed from the log).
- Frits 2026-11-10 (L663): the mediation made real as a reusable drawn sample; role changes follow the settings class;
  a write that skipped the vote is kept and shown, never applied; an admin may step down at any time.
