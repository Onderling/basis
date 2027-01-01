# Circles and pinboard

Circles, their membership, and what members post. This page was started 2026-11-14 with the part that changed then:
how a member's place in a sealed circle's key follows their membership. The rest of the area (making a circle, the
invite and the join, the noticeboard, requests, the roster screens) is still to be described here; its ops are in the
catalogue baseline until it is.

## What a person can do

- Join a circle with an invite; once their join stands on the circle's membership lane, a sealed circle's key is
  wrapped for them, and their devices that prove an address in the circle are added to the key's audience.
- Get in when the admin's answer to their join was lost, or the admin was away: the device says so and asks again by
  itself, with a growing wait, until the invite ends; the admin's device answers the repeat with the join it signed the
  first time, never a second admission (web, phone and box alike, also for a pair circle). Kept for one run of the app.
  Proven by `joinAnswerLost.test.js`.
- Be refused, in words, when their app does not send what they bring at a join (whose recovery words may speak for them,
  and their first person key, signed by themselves): the admitting device writes nothing. Proven by
  `joinNeedsItsPair.relay.test.js`.
- Be refused, in words, when they are out of a circle and open the invite their own device made: nobody admits
  themselves, and the invite of someone who left, was removed or is an admin no more is no longer valid for
  anyone else. Proven by
  `noJoinOnOnesOwnInvite.relay.test.js`.
- **Only a join makes a member.** Announcing where somebody can be reached puts them on no roster, gives them no voice
  and no key; the address is kept until their join is read, and counts only when it is shown to be theirs. Proven by
  `onlyTheFoldAdmits.relay.test.js`.
- Be removed, or leave: the key rotates past them, and no later grant puts them back, whichever device makes it.
- Post and change items in a circle (tasks, lists, appointments) where its switches allow it; a switch the circle
  turned off holds on every member's device, also against a changed app (the receiving device judges each statement:
  [governance.md](governance.md), "The switches on arrival").
- Talk in a circle in the kinds it allows (plain chat, asks, offers: its conversation kinds); a line of a kind it has
  off is not shown, counted or notified on any member's device, also when a changed app sends it; kept, so switching
  the kind back on shows it again.
- Be invited again after a removal (a NEW invite: the old code refuses someone removed) and rejoin: the key follows
  the new join.
- As the circle's admin, see the current invite code, and what became of an earlier one: still open, superseded by a
  new code, used up, or expired.
- Post a small file in a circle (up to about 94 KB) and have it reach every member's device, sealed: the post shows
  the thumbnail at once, the file once its bytes have arrived.
- See whether a noticeboard post they wrote has left this device: written with no connection, it says "Nog niet verzonden: wacht op een
  verbinding" under it ("bezig met versturen" for the first half minute), and the line goes when the copy goes out.
  Nothing is said once it left. Web and phone, from one follower of the log (`apps/basis/src/v2/itemDelivery.js`).
- Be told when a post that arrives in a circle fits something they offer, look for or care about, with the reason. Where
  the post shares no label with it, their own model may judge the pair on their own device, and the notification gives
  the model's own sentence. Web and phone; the box shows no match.
- Cap how many posts their own model judges a day for matching (default 30, per persona), where they set the model.
  Past it the matching goes on with shared labels only until the next day, and they are told once. Web and phone.

## Where

- **The order of a join** (`packages/circles` `circleMembershipWriters`, the redeem on the joiner's device and the
  admin's confirmation of a remote joiner): the redemption row, then the roster entry (MemberMap), then the signed
  `join` on the membership lane, then the key grant, which names that join as the admission it follows. Membership
  first, the key follows: a join that could not be written leaves no key holder who is no member.
- **The question every key change asks again** (`pinboard` op `memberStatus {groupId, webid, after?}`): is the member
  still in after the admission `after` (the join's hash; absent, their last folded join)? `in`, `out`, or null when it
  cannot be placed. Read from the same fold as the invite verdict, placed in the membership lane's own causal order
  (`causalPlace` in `packages/core` rosterFold: an ancestry path in the statements' parents, the same on every device
  that has folded both, never a clock). An exit concurrent with the admission cannot be placed: null.
- **A write into a circle the person left** (`pinboard` op `myCircleExit {groupId}`, the circle list's own reading for
  one circle, asked as that circle's self, a persona's circle as the persona): every write whose op declares
  `writes.what: 'content'` (lists, calendar, tasks, board posts, files, a line's fan) is refused at the outer waist
  (`circleActRefusal` in `apps/basis/src/v2/circleActGate.js`, layer `admission`, codes `circle-left` /
  `circle-removed`) for a person's act (a tap, a typed line, the box's bot door); the circle's control and keys stay
  open (a leave, a new join, closing a removed circle). This device's own door-less fans are not judged there (the
  receivers judge what arrives). A read that fails is no leave: the write goes on. Proven by
  `everyWriteIntoALeftCircleIsRefused.relay.test.js`.
- **Who asks**: the per-circle control-agent router (`apps/basis/src/v2/circlePodProducer.js`), on every compute of a
  join's key change and of a device's enrolment (the device's owner); out drops the change, null writes nothing and
  goes to the refusal log (`member-unknown`). Both shells and the relay harness compose it the same way.
- **The audience round** (`apps/basis/src/v2/keyAudienceCheck.js`, `runKeyAudienceCheck`): on the KEY OWNER's device only
  (the producer that holds the circle's root), after the producer's roster seed and after each membership event the
  router handles. A holder the membership lane places out whose removal never reached the key file (a crash, a device
  offline) is revoked with a ban, all of them in one rotation, and the lane is asked again inside the write. Who a key belongs to
  comes ONLY from this device's grant notes (the producer's `keyHolders`, in its vault beside the pod-agents note, never
  on the pod, the roster or the lane): written when this device's grant ADDED the key (a join, or a device enrolled with
  its owner named), never when the key was already a recipient, never re-attributed, removed by this device's revoke.
  One exception, for an owner who restored on a new phone and has no notes: a key in the file without a note, whose
  address the current person key of a member who is in vouches for, is noted for that member at the end of the round.
  **A restored owner keeps the circle's key:** a producer that finds no key file takes the key from this device's key lane
  (`keyLaneOf`) and makes a first key only when the lane answered and holds nothing; until then there is no producer, and a
  key that is there is not rotated. A new version is above the highest the file and the lane hold. A device has
  one key in the circle's key, the one of its own address; it keeps the pair the key last listed for it, so a re-key that
  was cut off is finished from there. A key that comes by the lane later
  is taken into the file; when it reaches somebody who is out, the round rotates once above it.
  An address on a roster row is not used: a link proof does not bind a person. The device's own key
  is kept; a key no grant here noted ('unmapped': a holder another instance granted) and one it cannot place are kept
  and counted; a read that fails revokes nothing. An address the member's current person key no longer vouches for
  (`droppedAddresses` on the row) leaves the key by a forward rotation once another address of theirs is vouched for; a
  vouched address without the key (`vouchedAddresses`; it arrived before the person key did) is granted it. The round
  also runs when a person key lands. In a recipient-sealed (p3) circle only that grant runs; the rest is skipped out
  loud, once per circle per start. The round's line carries counts only. Holders another instance granted wait for a link proof that binds
  the person.
  An address its person's present address just rotated past is not granted again while no hand-over is on the row yet.
  Before the round changes the key it asks the key lane for a version this device missed (`keyLaneAsk.js`), and judges again.
- **One invite's state** (`pinboard` op `getCurrentMembershipCode {groupId, code?}`): without `code`, the circle's
  current code (admins, and members when the circle's mode is peer-distributable); with `code`, that code's `state`
  (open · superseded · used · expired; `no-code` when the circle never issued it), admins only. The device that made
  an invite with no connection point asks it at each look of its NKN follower and after a rotate or a redeem, and ends
  the NKN it kept on for that invite when the answer is not open (`apps/basis/src/core/agent/realAgent.js`,
  `inviteNknEnded`).
- **Re-driven by**: the roster seed at the next producer start (`seedCircleRoster`), which grants every member on the
  roster by their last join, so a grant that failed after the join stood is made then.

- **A circle file's bytes** (`apps/basis/src/v2/circleMediaFan.js`; `pinboard` op `broadcastCircleMedia`): the post's
  media embed seals the file with the circle's seal and hands it to the circle's fan bucket, which keeps the sealed
  text in this device's blob store and sends it once to every member over the circle fan (subtype
  `circle-media-bytes`); a member's device keeps it from a member of that circle only. The post carries the pointer and
  the sealed thumbnail, never the bytes. The cap (`circleMedia.fanFileMaxBytes`, 94 KB, about 225 KB once sealed) is a cost: every member gets
  a copy, and the relay holds 5 MB for one away address. A circle with no key of its own (no pod) seals each file with a
  fresh key that rides in the post's line (`enc.fileKey`): the file is exactly as private as the post, which travels
  sealed per member, and a removed member keeps the old posts and so the old files.
- **Ask the poster for a file this device missed** (`circleMediaFan.js` `makeCircleMediaRequestHandler`; `pinboard` op
  `askCircleMedia`): a member whose device did not get a file's bytes asks the member who posted it (`circle-media-request`
  `{circleId, key}`, to the poster alone). The poster's device answers with the sealed bytes through
  `broadcastCircleMedia` narrowed to the asker, only to a member on its own roster, only for a file it holds, and one
  asker once per key per few minutes (`circleMedia.answerEveryMs`). The ask is a tap on the file (`circleFileView.js`
  `viewCircleFile`, web and phone): the thumbnail shows marked waiting, and the picture takes its place when it comes.
- **A file over the fan's cap goes to the box alone** (`circleMediaFan.js` `createFanMediaBucket` with `boxes`
  (`circleBoxesOf`), `keepFannedMedia` with `keepsOverCap`): a file between the cap and `circleMedia.askedFileMaxBytes`
  (5 MB) is kept on the poster's device and sent to the circle's box members alone (the rows the roster proves a
  function), never fanned to every member; the box keeps it unasked (the box's door alone, `keepsOverCap`), so it gives it
  while the poster is away. A circle with no box keeps it on the poster's device. A member gets it only by the ask above. The tap notes the ask on this device's bucket first (`bucket.expect`), and the member's
  door keeps a file over the cap only as the answer to that ask, for that circle, once. The answer travels in chunks (the
  secure agent's `peerChunking.js`); its reassembler holds no more for one transfer than such an answer
  (`CHUNK_TRANSFER_MAX_CHARS`, handed by `realAgent` as `chunkMaxTransferChars`). Proven by
  `boxKeepsBigFiles.relay.test.js` (a ~200 KB file, the poster away, the box gives it).
- **The box keeps a circle's files** (`apps/basis/bin/device-runner.mjs`, `attachmentBlobStore.js` `createFileBlobStore`):
  what a member fans is kept on the box's disk, sealed at rest, and a member who missed a file can ask the box, which
  answers by the same rules as a phone. A post deleted on a device takes its files from that device only
  (`forgetPostFiles`); the other members keep theirs. The box keeps them within a total on its disk, all circles
  together (`circleMedia.boxKeptMaxBytes`, default 1 GB, `createFileBlobStore` `maxTotalBytes`): over it, the oldest
  kept file goes first; it is still on the poster's device (`fileBlobStore.test.js`).

- **The match judge on an arrived post** (`apps/basis/src/v2/matchJudge.js`, called from
  `apps/basis/src/core/handlers/circlePost.js`; web and phone hand in `ownModel` and `circlePolicyOf` through
  `buildInboundWiring`). Built for the closed route only: it runs when the persona said yes (`modelConsentFor`), the
  person's own route is local or confidential on this machine (`routeAsksFirst` false), and the circle is not set to
  `llmTool: 'off'` (its default; a policy not arrived counts as off). It sends the post's words, labels and side and the
  one driver's kind, words and labels; never the author or the circle. The board's line under a post uses the same
  judge (`apps/basis/src/v2/boardResonance.js`, web and phone); a verdict is kept in memory
  (`match.judge.keptVerdictsMax`), so a paint does not ask again what the arrival or an earlier paint asked.
- **The daily cap** (`apps/basis/src/v2/matchJudgeBudget.js`): the person's param `match.judge.postsPerDay` (the
  register, `paramsService.js`), each persona its own count on this device (sealed, `basis.matchJudgeCount`), a post
  counted once a day; a kept verdict costs nothing. The count rides `ownModelIn`; the field is in the model settings
  (web `circleMyData.js`, phone `CircleMyDataScreen.js`). Proven by `apps/basis/test/matchJudgeCap.test.js`.

## Proof

- `apps/basis/test/matchJudgeCirclePost.test.js`: with a scripted model, a post with no shared label notifies through
  the model's yes and its reason; a no says nothing; a yes without a reason is told as unusable; a circle set to off,
  a route a company can read and a persona's no never call the model; the request holds neither the author nor the circle.
- `apps/basis/test/boardResonanceJudge.test.js`: the board shows the model's reason under such a post, asks once
  however often it paints, and asks nothing in a circle set to off or on a company's route.

- `apps/basis/test/v2/plainCircleFiles.test.js`: a circle with no key of its own composes; each file its own key, in
  the post's line and nowhere in what the fan carries; a member opens the file and the thumbnail.
- `apps/basis/test/v2/circleMediaFan.test.js`: a file through the real `uploadBlob` / `openBlob` and gatekeeper, on the
  poster's device and a member's; the member's door keeps only from a member of that circle, only a sealing envelope;
  the cap against what the relay holds for one away member.
- `apps/basis/test/keyGrantFollowsMembership.test.js`: three real agents, the real join and removeMember: a stale grant
  after a removal is dropped; a removed member's device is not enrolled while a member's is; the founder is in; a
  removed member re-invited on a new code gets the key; a status that cannot be read writes nothing.
- `apps/basis/test/removedDeviceReadsNothing.relay.test.js`: a lost phone after the retire, and a revoked tablet, open
  nothing sealed later with any key they ever held, also when the app was closed in the middle of the re-key;
  `ownKeyInTheCircle.test.js` the same for every step of a re-key, and an older build's second key taken out once.
- `apps/basis/test/retiredPhoneStaysOut.relay.test.js`: a lost phone that was retired does not get the key back when
  another member is put out; `packages/pod-client/test/controlAgentRemovalGivesNothingBack.test.js` the same for any
  device taken out before.
- `apps/basis/test/removedMemberLosesEveryKey.relay.test.js`: a removed member's every device loses the key in one
  rotation, graceful and ban; a removal that did not reach the key file, or failed there, is finished by the next round.
- `apps/basis/test/restoredOwnerNamesWhoseKeys.relay.test.js`: a real restore on a new phone, the key file on the pod: the
  owner's round notes whose the keys are, and a removal takes both devices of a member out.
- `apps/basis/test/restoredOwnerKeepsTheKey.relay.test.js`: a real restore, with and without a pod: the key stays the
  circle's own, a new device can be let in, and a member put out after it cannot read what the others write;
  `circlePodProducerKeyLane.test.js` the same rules one by one; `lateKeyOnTheLane.relay.test.js` a key that comes late,
  and two admins who rotate at the same moment.
- `packages/core/test/causalPlace.test.js`: after / before / concurrent / not held, and the fold's last exit and join
  by statement.
- `apps/basis/test/sharedPodJoinerOpensKey.relay.test.js`: through the app's join, the joiner opens the stored key.
- `apps/basis/test/keyAudienceCheck.relay.test.js`: a lost removal and the removed member's device taken out
  together; a member keeping the key; an unnoted key kept and counted; a holder another instance granted kept and counted;
  a grant that finds the key already there leaves no note. `keyAudienceCheck.test.js`: one rotation for all who are out, the
  status asked again inside the write, counts, a failed read revokes nothing, p3 said once, a non-owner does nothing.

## Decided, not built

- The three widenings of the match judge (decisions.md 2026-12-23, "A company's model may judge a match when the person
  chooses it"): any route, per persona; past a circle's closed routes, per circle; past a circle's "no model", per
  circle. Each with its warning, kept on the persona. Until they are built no company route is used for a match and a
  circle set to off is never judged.

## Open rows

- Holders nobody can name (unmapped keys): the count is in the device's log only; showing it to an admin is a row for
  after the alpha. The grant record for recipient-sealed (p3) circles: its own row.

## Decisions that bind this area

- The invite door: a peer redeem reaches all of a person's devices (one address); a device that has never held a code for the circle stays silent, so the code holder's answer is the one heard. The price: an answer now tells someone who already has the circle id and the address that this device holds an invite for it (accepted 2026-11-14; the id travels only in invites).
- One sealing key family: a member's key is wrapped to the image of their proven per-circle address (2026-09-04).
- A per-circle address is proven by a signature that names the member (circle, address, member); a copied proof verifies for no one else, the earlier proof is refused, and one address belongs to one member in a circle (2026-11-14).

<!-- catalogue-ops
pinboard: memberStatus
pinboard: myCircleExit
pinboard: getCurrentMembershipCode
pinboard: broadcastCircleMedia
pinboard: askCircleMedia
-->
