# Keys, devices and recovery

The person's own key: where it is kept on each device, what guards it, and the ways back when a device or a code is
lost. Started 2026-11-26 with the browser lock; the recovery phrase added 2026-12-13. Not written here yet, and
belonging here: start over, the recovery file, and enrolling, replacing and retiring a device.

## What a person can do

- Lock their own Basis in the browser (optional): in Instellingen → Herstel, a switch asks a code or a passphrase
  twice, with a plain line that a short code stops someone at the computer and not someone who copies the browser's
  files. From then on every open, a reload included, shows the lock screen before anything starts.
- Open it with the code. A wrong code says so and asks again; the right one opens the same person.
- Lock it now (while the lock is on): the tab forgets the key and reloads onto the lock screen.
- Switch the lock off: the code is asked once. To change the code: switch it off and on again.
- Forget the code: "forgot" on the lock screen opens the start-over page; the recovery phrase brings back the same
  person on a cleared browser. The code itself cannot be recovered from the device.
- On the phone: a line in the same section says the key is guarded by the phone's own screen lock. The box shows nothing
  (it starts unattended).
- See the recovery phrase, on the device where the account was made, until its words are typed back: from the key card
  on Today (only a device that holds the words shows it) and from My data. In a browser with a lock code, the code is asked first; on the phone, its own screen lock
  (the PIN, pattern, password or fingerprint, by the phone's prompt). Without a lock, the words are shown with a line
  that says so and where to set one.
- Type every word back once they are on paper: from then on this device no longer keeps the root, its next start goes
  on without it, and the words cannot be shown here again.
- On the box: it never shows words and nobody types them back there, so a box keeps the root on disk until a phrase
  ceremony runs (`--enrol` with the phrase, or a device added from the box's offer, which types the phrase). Whoever
  holds the box holds that account.
- Check my words, at any time and on any device: type them, and the device says whether they are right. Nothing goes
  over the network.
- Restore from the phrase on a device, or bring this device back to the person the phrase names.
- Remove everything from this device: in Instellingen → Mijn gegevens, a button, then a confirm that says what goes
  (what Basis keeps here: the key, the circles, messages and files, this device's settings) and what stays: the
  person stays a member of their circles and they are not told; this device stays in the device list on their other
  devices until it is removed there; what is on a pod stays; a connection point may hold messages for a while; files
  saved outside Basis (a recovery file) stay; and what the other members have. Only the recovery phrase brings the
  person back. The app stops at once, the way it stops after a restore (other browser tabs start again too); the next
  start asks once more with one tap ("keep it" removes the request), then removes everything before it opens a store
  and goes on as a first start. On the web that is also the pod sign-in, the service workers with their push
  subscription and the caches; on the phone the app's whole documents and cache folders. A start that cannot finish
  (a browser tab holding a database) says so, and the next start goes on. There is no server account to delete: the
  account is made on the device. Leaving the circles and removing the device elsewhere as part of the removal is not
  built. On the box the op says it has no screen to do this from; a box is removed by deleting its data folder.
- Read what the account cannot do for them, in plain words: [`limits-for-a-person.md`](../limits-for-a-person.md) (a
  found paper, a lost paper, a removed device, a box). Every later decision says whether it changes that page.

## Where it lives

- **The door**: `packages/vault/src/RootKeyStoreWebCrypto.js`, the browser's root-key door. The lock is a slot of the
  passphrase kind that wraps the door's key (Argon2id, parameters stored in the slot): `status`, `unlock`, `lock`,
  `setLock`, `clearLock`. While locked, no key in the browser is usable.
- **The boot step**: `openKeyDoorAtBoot` in `apps/basis/src/core/agent/ownerRootCustody.js` (a shell seam, web only):
  it asks until the door opens. `pickRootKeyStore` there builds the door with the passphrase derivation.
- **The web shell**: `apps/basis/web/v2/circleApp.js` builds the door once at the start, right after the start-over
  check, paints the lock screen while it is locked, and hands the same open door to the agent. The settings acts
  (`appLock`: set, clear, lock now) are host acts onto that door, not ops: the code never passes the waist. The section
  `app-lock` is in the recovery group of the basis manifest; painted by `apps/basis/web/v2/circleMyData.js`, and on the
  phone by `apps/basis-mobile/src/screens/v2/CircleMyDataScreen.js` (the fact line).
- **Words**: `circle.lock.*` in the shared locale (`apps/basis/src/locales/`).

The removal is one op, `remove-everything-here` in the basis manifest (`apps/basis/manifest.js`), private, in its
`device` group (so never delegable) and with no chat or slash surface; refused without `confirmed`. It marks (the
start-over's own mark, with the stage `remove`) and answers `reloadRequired`; the shells hand in only their marker vault
and, at the start, their clear (the start-over's clear). The order is decided once, in
`apps/basis/src/v2/removeEverythingHere.js`; the section `remove-everything` is in the my-data group, painted by
`apps/basis/web/v2/circleMyData.js` and `apps/basis-mobile/src/screens/v2/CircleMyDataScreen.js`; the start runs it in
`circleApp.js` (`boot`) and `apps/basis-mobile/App.js` (the first-run probe). Words: `circle.remove_everything.*`.

The lock has no op. The recovery phrase has four, in the household manifest (`apps/household/manifest.js`), all
private, in its `device` group and never delegable (`NEVER_DELEGABLE`, `packages/app-manifest/src/renderA2A.js`):
`revealOwnerPhrase` (the words; `lockCode` where the door has a lock), `confirmOwnerPhrase` (the words typed back: the
self-enrol cutover, `apps/basis/src/core/agent/selfEnrolCutover.js`), `restoreOwnerPhrase` (a restore, or with
`checkOnly` the check) and `restoreFromMnemonicWizard` (the wizard that runs the restore). Whether typed words are the
person's, and whether the device's lock lets the words be shown, are decided once, in
`apps/basis/src/core/agent/ownerPhrase.js`.

## Proof

- `apps/basis/test/v2/removeEverythingHere.test.js`: without `confirmed` nothing is marked; a shell with no device (the
  box) says so; confirmed, the mark lands and the restart is asked while nothing is cleared; a mark that does not land
  asks no restart; at the start the clear runs and then the mark goes; a refused clear (another tab) or a shell that
  cannot list its databases keeps the mark; a start-over's own mark is left to the start-over page.
- `apps/basis/test/v2/browserRemoval.test.js`: the pod sign-in keys, every service worker (its push subscription
  first) and every cache go, the origin's other keys stay; a refused unregister fails the clear.
- `apps/basis-mobile/test/removeEverythingPhoneFiles.test.js`: the documents folder (a saved circle file at its root)
  and the cache folder are emptied; a start-over still removes only the attachments.
- `apps/basis/test-browser/remove-everything.spec.js`: in a real browser, the op stops the page, the start asks once,
  and the start clears Basis's part of the origin, a pod sign-in key, the service worker and a cache; a new person
  starts with no circles; the site's own keys stay.
- `apps/basis/test/mappings.test.js`: a downloaded mapping that chains any device-group op is withheld.

- `apps/basis/test/firstDeviceDropsTheRoot.test.js`: a device whose words were typed back starts again as the same
  person and cannot show them; one that was not still can; one wrong word or another person's phrase changes nothing;
  the check says yes to the right words and no to one wrong word after the root is gone; the words are never written to
  the console; with a lock, no code and a wrong code are refused and the right one shows the words; without one, the
  answer says so.
- `apps/basis/test/keyDoorLock.test.js`: while locked, the stored data holds no usable key; a wrong secret does not
  unlock; the right one opens the same seed; a failure while switching the lock on still leaves a door that gives the
  seed; switching it off leaves the seed unchanged; start over still deletes the database with the door open.
- `apps/basis/test/keyDoorBoot.test.js`: the boot step asks until the door opens; a door built by `pickRootKeyStore`
  can be locked.
- `apps/basis/test-browser/app-lock.spec.js`: on a real browser, the switch on, the lock screen at a reload with nobody
  behind it, a wrong code, the right code (the same person), a wrong code to switch off, lock now, and "forgot" through
  the start-over page back to the same person.

## Decided not to build (yet)

- A passkey to open the lock, an idle lock (after a time without use), changing the code in place: later; the slot
  format leaves room for them.
- A second person on the same browser: not in this lock.
- A lock on the phone or the box: the phone's key is behind the phone's own screen lock; the box has no person to ask.
  Both doors answer `unlocked`.

## Open rows

- The rest of this page: start over, the recovery file, enrolling a device.

## Decisions that bind this area

- `docs/decisions.md` 2026-11-26: a person can lock their own Basis in the browser: optional, a short code allowed, no
  lock on the phone or the box.

## Circles back from the pod

- A restored or new device that signs in to the person's pod gets the list of their circles from it, in the same start:
  the sign-in asks the agent to attach the registry's pod mirror (`podSessionReady`), and a pod copy this device has
  not read is merged in (its circles taken in, never written over by a newer local list), then the circles open.
  Lives in `apps/basis/src/v2/registryCarrier.js` (`mergeUnreadPodCopy`, `attachMedium`) and the sign-in op
  (`apps/basis/src/core/localBuiltins.js`). Proof: `apps/basis/test/registryPodAfterRestore.test.js` (the phone's order:
  a first start not signed in, then a sign-in in place; and with a restart).

- With a pod attached, the person's HISTORY rides along: the history mirror is on by default (a person can turn it off),
  copies the device log to the pod sealed, and a restored device hydrates it once (its own mark, not an empty log), so
  messages and memberships come back, the founder admin again. The shells flush it when the app goes to the background
  (`flushHistoryMirror`). Lives in `apps/basis/src/v2/historyMirror.js` and realAgent's `historyMirrorSync`. Proof:
  `apps/basis/test/historyMirrorByDefault.test.js`. A phone lost while offline loses what it did offline.
- WITHIN ONE DATA VERSION, on every host: the mirror's head and every batch carry the data mark (`DATA_MARK`, one
  reading of the declared `*.data-break.json` files, generated and held by `lint-data-mark`). A restore of another
  mark, or of a mirror that names none, lands nothing and My data says why; a batch of an older mark beside a newer
  head is skipped. Proof: `apps/basis/test/historyMarkEveryHost.test.js`,
  `apps/basis-mobile/test/historyMarkOnThePhone.test.js`.

- A box runs the same mirror into a sealed folder on its own shelf (`exports/history/`, carried by the box's snapshot).
  A box enrolled again from the phrase, with that folder put back before its first start (`deploy/box/README.md`),
  hydrates it the way a phone hydrates its pod, within one data version: its record, the reminder done-marks, and each
  thread's memory and language setting (in the mirror's head). The people's conversations with the bot stay out, as
  in a person's mirror. The head carries the same data mark: a folder of another mark is
  refused whole and set aside, so across a break only the household file crosses. A head the box cannot open (sealed by
  another box) counts as another mark: set aside once, not tried at every start. Only the newest set-aside folders stay
  (`boxHistory.setAsideKept`, 3). A `/vergeet` clears the thread's row down to the person's chosen settings and writes the head
  again, so the backup keeps the settings and none of the conversation. Lives in `apps/basis/src/v2/boxHistory.js`, composed by `bin/device-runner.mjs`. Proof:
  `apps/basis/test/boxHistoryRestore.test.js`, `boxHistorySetAside.test.js`, `boxHistoryForget.test.js`.

## Alone in a circle after a restore

- A restored device holds its own statements in a circle until that circle's history answered. A circle with no pod and
  no other member can never answer, so the retire stayed refused there. The recovery file's import keeps the circles it
  lists with only this person. A held retire names them (`aloneCircles`), and the finish screen (web and phone) says so
  with one button, "I was the only one in these". The household op `confirmAloneInCircles` (one circle, also typed as
  `/alleen`) lifts the hold for that circle only. A circle the file lists with someone else, or one that is no longer
  held, is refused with the reason. Lives in `apps/basis/src/v2/restoreHold.js` (`answerAlone`),
  `recoveryBootstrap.js` (`aloneCirclesOf`), `restoreFinishView.js` and realAgent. Proof:
  `apps/basis/test/restoreAloneInCircles.relay.test.js`.

## The epoch a restore comes back at

- A re-key moves the person's per-circle addresses to the next epoch, and the members keep the old ones as retired. The
  later roots derive only from the phrase, and a restored device keeps no phrase, so the epoch is settled in the phrase
  step. The restore wizard (web and phone) takes the recovery file there too, optionally. The file names no epoch and
  carries no root: a removed device keeps the recovery seal and could open a newer file. It carries the person's own
  address in each circle, and that is only a hint: an epoch counts when the phrase's root derives that very address, up
  to `CIRCLE_ROOT_EPOCH_BOUND` epochs. The restore then comes back on the address the members hold now and reads at
  once. An epoch is per self: one proven address is enough, whatever the self's other circles say. A file this phrase
  does not open, or one whose own addresses none of this phrase's epochs derives, is refused in plain words (restore
  without the file, then load it), never restored at the first epoch. Without the file the restore comes
  back at epoch 0, as below. A persona received later (`receivePersonas`) is found the same way, the phrase in hand
  again: its own row in each of its circles (the rosters the file landed) names its address, and an epoch counts when
  the phrase derives it; none proven, epoch 0 and the seek below. The box restores by enrolment, not from a phrase: the enrolling device hands it the
  epochs it holds. Lives in `apps/basis/src/core/agent/restoreEpochFromFile.js` and realAgent
  (`restoreOwnerPhrase`, `receivePersonas`). Proof: `apps/basis/test/restoreEpochFromFile.test.js`,
  `apps/basis/test/restoredDeviceStaysAtV1.relay.test.js`, `apps/basis/test/personaReceivedAtItsEpoch.relay.test.js`.

## A recovery file older than a re-key

- A device restored from a file written before a re-key, or without the file in the phrase step, comes back at an
  older epoch: the members refuse what it sends and it
  does not hear what they send, so its history never answers. In the retire and revoke ceremonies (the phrase is in
  hand), a circle with other members that did not answer is asked again from the addresses of the epochs
  above the highest its own rows prove, up to `circle.restoreEpochSeekSteps`, and of the ones those rows show live: side
  by side, as many in one answer window as a relay lets one connection hold. The device moves once, to the epoch a member answers at, and
  the ceremony then re-keys above it. When none answers, it has not moved. Lives in
  `apps/basis/src/v2/restoreEpochSeek.js`, `apps/basis/src/core/agent/membersEpoch.js` (`seekMembersEpoch`) and
  `apps/basis/src/core/agent/otherEpochs.js`. Proof: `apps/basis/test/restoreFromFileBeforeRekey.relay.test.js`,
  `apps/basis/test/restoreSeekCutOff.relay.test.js`, `apps/basis/test/restoreSeekManyCircles.relay.test.js`.

## A removal that the app closing cut short

- A re-key tells the members both facts before the device moves: the next address, and that the old one is retired. So a
  device that never starts again leaves no address behind that a lost one can speak from, in every circle that had heard.
  Before the first of it the device keeps, sealed, the next circle root (`next` in the slot of the present one) and the
  retirements the phrase signed. A start that finds them makes the move first, before it signs anything, and then hands on,
  rotates and retires what is left. A next root whose address the own row shows retired or left is given up. Lives in
  `apps/basis/src/core/agent/personaRekey.js`, `unfinishedMove.js`, `owedRetirements.js` and `addressRetirement.js` beside
  it. Proof: `apps/basis/test/rekeyCutOffBeforeMove.relay.test.js`, `apps/basis/test/rekeyCutOffSecondDevice.relay.test.js`,
  `apps/basis/test/personaRekeyOrder.test.js`, `apps/basis/test/unfinishedMove.test.js`.

## A member who missed a re-key

- A re-key says the address it moves to twice: live, as an address announcement, and on the membership lane, as the
  member's own `membership.address` statement, said by the address being left before its retirement. A member that
  missed the announcement (its phone was off, or its device had not admitted the sender yet) learns the new address
  from the lane's catch-up, so it never ends with a retired address and no live one. The fold admits the address only
  on a verified link proof and only for the author's own row; a retired address never comes back through it. The
  device also keeps hearing at an address it moved off while it holds the key, so the member's catch-up request
  reaches it there. Still by announcement only: a join's address and a second device's address. While another device that
  is kept signs for the circle, the re-key hands it the introduction and the retirement (`introducedByThePoint.js`); is that
  device away, the next address goes by announcement only. A device that takes the signing over from the
  removed one first catches up, for a bounded time (`caughtUpBeforeRekey.js`); past it the re-key goes on, the screen says
  the removal is not finished, and at the catch-up the address is said again from the one left, then the old one is
  retired, in the same session (`rekeyCutOffSecondDevice.relay.test.js`). Lives in
  `apps/pinboard/src/lib/deriveRoster.js`, `apps/basis/src/v2/circleSenderAuthorization.js` and realAgent
  (`rekeyPersona`). Proof: `apps/basis/test/revokeTwoRekeysWhileAway.test.js`,
  `apps/pinboard/test/deriveRosterAddressStatement.test.js`.
- A member that folds the retirement before what the old address still carried ends where one that took them as sent
  does. The device's door refuses an address its member retired plainly (not held for a second judgement, not asked
  back; only an address that member's own row held counts, so nobody retires a newcomer's address for them), and that
  refusal pulls the circle's lanes from that member's live addresses, at most once per window per circle, with a
  window that grows while the pulls bring nothing; the rotation comes back from the member's present address. Around
  a retirement the re-keyed device says its present address once more: before it as the address each member still
  admits, and once after it as the present address, which a member that does not know it asks back; the answer to
  that ask leaves as the address that was asked. Lives in `apps/basis/src/v2/circleSenderAuthorization.js`, `catchUpAfterRefusal.js` and
  `apps/basis/src/core/agent/addressIntroductions.js` (`aroundRetirement`). Proof:
  `apps/basis/test/retiredAddressEitherOrder.relay.test.js` (a circle of two, both orders),
  `apps/basis/test/v2/circleSenderAuthorization.test.js`, `apps/basis/test/v2/catchUpAfterRefusal.test.js`,
  `apps/basis/test/presentAddressAroundRetirement.test.js`.
- **Through a restart.** The persona's vault slot keeps exactly one previous circle root beside the current one,
  sealed the same way, replaced at the next re-key; a restore keeps none, and a step back to an earlier epoch keeps
  none. With it a device that restarted after a re-key still holds the key of the address it moved off: it registers
  that address on the relays the circle rides (beside the current one, never on another circle's relay), listens
  there, and a member that writes to it is handed over to the current address at once. It signs nothing in the
  circle with it, only the envelope of that hand-over. The revoked device the re-key answered knew that root already.
  Without it (a restored or fresh device) the member learns the new address from the lane, through a third member's
  catch-up; in a circle of two that path does not exist. Lives in `apps/basis/src/core/agent/personaRuntime.js`
  (`switchCircleRoot`, `previousCircleAddressFor`), realAgent (`installCircleIdentities`, `formerCircleAddressesFor`,
  the hand-over on admit) and `apps/basis/src/v2/circleAddressRegistration.js` (`formerAddressesFor`). Proof:
  `apps/basis/test/rekeyThenRestart.test.js`, `apps/basis/test/personaRuntime.test.js`,
  `apps/basis/test/v2/circleAddressRegistration.test.js`.

## Key versions an address signed before its retirement

- A retired address binds what landed on a device before the retirement did. On chat, items, rules and votes it also binds
  what the address provably signed before it stopped, whatever arrived first: the retirement's last membership statement
  names its last statement on each of those lanes, and its own chain leads back from there. A line that comes before that
  proof is kept in memory and judged again. Lives in `apps/basis/src/v2/retiredContentCut.js`, `keptToJudgeAgain.js` and
  `linesOfTheAddressLeft.js`; proven by `test/oldAddressActsReachTheOneAway.test.js` and `test/v2/retiredContentCut.test.js`.
  An act on others (a rules or settings change, a proposal, a vote, a report's close, an admin's hand on someone's item) needs
  that proof: having landed first is not enough. A rules or settings change a device had applied before it heard the
  retirement goes back to the last one that counts, when a retirement lands. Lives in `membershipRail.js` (`actUnprovenOnRow`),
  `governanceAppWiring.js` (`actWithdrawn`) and `circleLanes.js` (`membershipLanded`); proven by `test/forgedRulesGoBack.test.js`
  and `test/v2/forgedActOfARetiredAddress.test.js`.
  The key lane adds one rule of its own: a version a retired address signed also binds when a version signed by a live address builds on
  it (through its parents). So a member whose catch-up brings the retirement before the key lane, and a device that
  hears its own rotations late, still hold every key the circle sealed with. A version the old address signs after its
  retirement has nothing live built on it, so it never binds, and it does not make the old chain a fork. One refused
  only because its live descendant had not arrived yet is kept in memory and judged again when a statement lands. Lives
  in `apps/basis/src/v2/keyRail.js` (`liveVersionDescends`, `makeKeyRail`). Proof:
  `apps/basis/test/v2/keyLaneRetiredDescent.test.js`, `apps/basis/test/keyStatementsOfARetiredAddress.test.js`,
  `apps/basis/test/spineFromThePointSealed.relay.test.js` (both arrival orders).

## The seal hold after a re-key

- From the moment a device moves to its next circle root until a key version newer than the one its old address held
  is in its key store, it seals nothing in that circle: the circle key it held until then is one the revoked device
  holds too. A write in the hold is refused the way a write with no key yet is (`sealed-circle-key-not-ready`); reading
  still works. There is no time-out and no way back to the old key. The hold is set before the move runs and taken back
  when the move did not happen; it is kept in the vault, so a restart inside it stays held. A seal the hold refused asks
  for the rotation to be tried again, once per refused seal. Not covered, on purpose: the other members seal under the
  old version until the rotation reaches them.
- Lives in `apps/basis/src/v2/sealHold.js` (`hold`, `heldNow`, `heldAbove`), recorded by the re-key in
  `apps/basis/src/core/agent/realAgent.js`, asked at every seal by the shells' one strategy wrapper
  (`apps/basis/web/v2/circleApp.js`, `apps/basis-mobile/src/core/circlePods.js`) over `apps/basis/src/v2/keyEventStore.js`.
  Proof: `apps/basis/test/sealHold.test.js`.

## A connection point's tester code

- A connection point whose operator hands out one shared tester code takes only devices that bring it. A device keeps
  the code it was given for that point's address only, in its vault (sealed), and sends it there at every register and
  nowhere else. It is entered with the address in the question asked when a device knows no connection point, arrives
  beside the address in an invite link (`?relay=…#relaycode=…`, the code in the fragment so no server log holds it; only when the inviter uses that point), and is given to the box as
  `ONDERLING_RELAY_CODE`. All three go through the `set-relay-code` op, which has no surface (a typed line would land
  in a thread) and which no door reaches. It is never shown after entry and never logged. A point that turns the device away says why on the Connection line (no code, a wrong
  code, no places left). Lives in `apps/basis/src/v2/relayCodes.js` and `apps/basis/src/v2/inviteDeepLink.js`, sent by
  `packages/transports/src/RelayTransport.js`, checked by `packages/relay/src/testerAdmission.js`. Proof:
  `apps/basis/test/relayTesterCode.relay.test.js`, `apps/basis/test/v2/relayTesterCodeApp.test.js`.

<!-- catalogue-ops
household: revealOwnerPhrase confirmOwnerPhrase restoreOwnerPhrase restoreFromMnemonicWizard
household: podSessionReady
household: flushHistoryMirror
household: confirmAloneInCircles
membership: membership.address
basis: set-relay-code
basis: remove-everything-here
-->
