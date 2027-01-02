# The carrying index — every way bytes move or wait, by what you want to do

*Added 2026-10-07, after two carrying mechanisms were nearly (or actually) built beside ones that existed: a sealed
file store for the agenda link beside the companion's blob bucket, and a pub/sub question beside `protocol/pubSub.js`.
The mechanisms are all explained in [`architecture.md`](../architecture.md) — by their names. Nobody looking for "an
agenda link" searches for "blob". This index is keyed by the VERB, the twin of
[`shared-vocabularies.md`](shared-vocabularies.md) for closed word sets.*

## How to use it

Before you build anything that sends, holds, fans, syncs, serves or wakes: find your verb below. If a row fits, use
that mechanism (or extend it, and update its row). If two rows almost fit, that is the design question — ask before
building a third.

**"Used today by"** names a PRODUCTION file that reaches the mechanism (not a test, not a demo). A row with no such file
says **inert** — built, tested, reached by nothing. An inert row is kept: its PURPOSE is written beside it (what future
need it serves), so the next builder adopts it instead of building a second one. It is never deleted quietly (Frits,
2026-10-09: think about the purpose, never retire). (Measured 2026-10-07 by a sweep of the code. A guard that holds this table to the
code is the next step.)

**The base the rows ride on.** Almost every row between agents goes out through one send:
`sa.peer.sendTo(to, payload, { guarantee: 'hold-forward' })` (`packages/secure-agent/src/createSecureAgent.js`). It holds
a message on the device for a peer that cannot be reached (24 h, 50 per peer, 256 peers, persisted as the shell's
outbox) and sends it when the peer shows up. **Its order:** per peer address and per address of ours a send speaks as,
a send never goes ahead of what this device still holds: what is held goes first (a flush already under way is waited
for, and so is the reading of the outbox a previous run left), a send joins the hold behind it where the peer does not
answer, and the hold keeps the order the sends were asked in, over a restart too
(`packages/secure-agent/test/sendNeverOvertakesHold.test.js`). **Both waits are bounded**
(`packages/secure-agent/test/holdWaitsAreBounded.test.js`): a stored outbox that is not read within
`secureAgent.outboxRestoreWaitMs` no longer keeps sends waiting (it is never saved over unread, and what it holds joins
the hold in its own place when the read comes; a send that went meanwhile did go ahead of it), and a held message whose
send does not settle within `secureAgent.flushPutWaitMs` stays held while the flush ends as for a peer that does not
answer. That send is kept, not made again: a later flush waits for the same one, so a message that is only slow (a
large one in chunks) is sent once, and it leaves the hold when its send settles. Each is said in the log when it
happens. **Each address of ours is flushed by itself:** a door
that refuses one in silence stops that one only, so what is held as another address of ours, or on its own terms (a
scope with no route, a persona with no socket), keeps no send and no flush waiting
(`packages/secure-agent/test/holdFlushPerOwnAddress.test.js`). **A slot carries no order:** a send with a `holdKey` (a
request the next one under the same key replaces, such as a catch-up request at start) keeps no send waiting and is
flushed beside the messages, also right after a send to that address went. Where something is held as the same address
of ours, a slot send makes no attempt of its own: it joins the hold under its key, replacing the older one, and its lane
is flushed
(`packages/secure-agent/test/slotsCarryNoOrder.test.js`). Silence that met one address of ours while the peer
gave a sign of life is not counted as a failure of the peer. **What the hold cannot tell:** once a peer's key is known,
a message said as an address of ours the peer's door refuses goes on the wire, is dropped there unseen, and leaves the
hold as sent. A hello's answer cannot be counted per address of ours: it is handed to whichever of the person's
devices holds that address, not always to the one that asked. Only the receiver can say that it refused. A message stays in the hold, and in the stored outbox,
until it was sent, and the outbox is written when a flush ends: a device that stops mid-flush sends again what that
flush had already delivered. The receiver drops such a repeat by its message id (`seenInbound`); a payload without an
id is not de-duplicated. That is the sender's own order and no more: two sends under way at once, two routes and a
relay's queue can still swap what arrives, so a receiver folds what it gets in any order (as below, "No order is kept
across a switch"). A circle's "fan" is pinboard's `broadcastToCircle`
(`packages/circles/src/circleFanOut.js`): one hold-forward copy per member, over the relay. The relay itself sees
addresses, sizes, timing and ciphertext — never content.

## Between the members of a circle

| I want to… | Mechanism | Lives in | Who learns what | Used today by | Not for |
|---|---|---|---|---|---|
| put an item in a circle so every member has it (tasks, lists, appointments, the noticeboard) | the circle's store, carried as signed snapshots on the items lane | `apps/basis/src/v2/itemsRail.js` (`routeItemsMirror`, `onItemApplied`), `noticeboardCarry.js`, `noticeboardFan.js` | each member's device: the signed item; the relay: size and timing | `core/agent/realAgent.js`, `circleLanes.js` (every shell) | one person only (→ contact thread) |
| say who joined, left or was evicted | membership statements on the membership lane | `membershipRail.js`; fan: pinboard `broadcastCircleMembership` | every member; an evicted person also gets their own evict | `realAgent.js`, `circleLanes.js` | anything but membership |
| tell a circle's members the address my device moves to (a re-key after a device was revoked), before they refuse the one it leaves | the address introduction: a proven announcement of the next address, said on the membership lane by the address that still binds, and tried once more after the move where that failed | `apps/basis/src/core/agent/addressIntroductions.js` (the move itself: `circleRootHandOver.js`); folded by pinboard `deriveRoster.js` | every member: the old and the new address and their proofs; the relay: size and timing | `personaRekey.js`, `realAgent.js` | a new member's first address (→ the join); holding my own signing or sealing while the move or a restore settles is not a carrier (`restoreHold.js`, `sealHold.js`, see docs/architecture.md, the Circle home) |
| let a person who left (or was removed) count themselves in again on a re-join | the admin's signed `join`, carried on the redeem reply | pinboard `verifyMembershipCodeForPeer` → `groupRedeem.js` reply → `recordRemoteRedemption` → `membershipRead.ingest` (the rail's full gate) | the one joiner: they no longer hear the circle's fan, and their own fold still holds their exit. The first case of a statement travelling with the act that caused it; a general carry of that shape will replace it | `groupRedeem.js`, `joinGroupState.js` | any other statement |
| carry chat, governance, keys, a circle's rules or policy | the statement lanes | `chatRail.js`, `keyRail.js`, `governanceAppWiring.js`, `policyUpdateLane.js`, `rulesUpdateLane.js` | every member | `realAgent.js`, `circleLanes.js`, mobile `CircleLauncherScreen.js` | content for one person |
| catch up on what I missed while offline | pull-all (governance) and windowed frontier replay (tasks, chat) | `governanceCatchUp.js`, `frontierReplay.js`, `catchUpTargets.js` | the peer asked learns who asked and their frontier | `realAgent.js`, `circleLanes.js`, `enrollOffer.js` (the shells kick it through the agent) | a live push (→ the lanes) |
| get what a member sent before my device held their per-circle key | no buffer: the circle is noted in memory when an envelope, or a key statement inside one, is refused for a key not on its roster, and its lanes are pulled once (debounced) when the roster next gains a key | `catchUpAfterRefusal.js` | the members asked learn who asked and their frontier, as in any catch-up | `realAgent.js` (the sender check's refusal, `keyRail.js`'s `onUnknownSigner`, the roster record), `circleLanes.js` (hands the pull) | keeping refused envelopes (→ the secure agent's park, one re-judge) |
| get what a member's device still said as an address I already folded as retired (a re-key's rotation) | no buffer and no wait for a key: the door refuses a retired address plainly, and that refusal pulls the circle's lanes from the live addresses of the member who retired it, at most once per window per circle (at once, or once more at the window's end); the window doubles up to a ceiling while such pulls bring nothing | `catchUpAfterRefusal.js` (`refusedRetired`), `circleLanes.js` (`pullCircleLanesFromMembers`) | as any catch-up, to one member; whoever holds a lost device's key can cause one such pull per window, nothing goes to the retired address | `realAgent.js` (the sender check's refusal for `SENDER_REASON.RETIRED`) | holding the envelope for a second judgement (a retired address never comes back), asking the retired address back (decided against, 2026-12-29) |
| hold a sealed photo or file for the members who hold its key | the blob bucket behind a gate (token → ACL → presigned URL; the client opens) | `@onderling/blob-gateway` (`uploadBlob`, `openBlob`, `gatekeeper`), `circleMediaGateway.js` | the bucket: ciphertext and size; the gate: who holds a token | `core/handlers/mediaEmbed.js`, `profileMediaReseal.js`, mobile `circleMedia.js` | serving plaintext (→ link-sealed blob) |
| put a small file (up to about 150 KB) on every member's device beside the post | the fan bucket: the sealed bytes fan once to the members over the one circle fan (hold-forward per member), and each member's device keeps them in its own blob store | `circleMediaFan.js` (`createFanMediaBucket`, the `circle-media-bytes` door); fan: pinboard `broadcastCircleMedia` | the relay: address and size; the members: the sealed bytes (opened with the circle's key, or the file's own key carried in the post) | web `circleApp.js`, mobile `circleMedia.js` | a file over the cap to every member (→ to the circle's box alone, `boxes`; the box keeps it, `keepsOverCap`, and answers an ask) |
| get a circle file my device missed, from the member who posted it | an ask to the poster alone (`circle-media-request {circleId, key}`); the poster's device answers with the sealed bytes to the asker alone, only to a member on its roster, one asker once per key per few minutes | `circleMediaFan.js` (`makeCircleMediaRequestHandler`, `circleMediaDoors`); pinboard `askCircleMedia`, `broadcastCircleMedia` with `to` | the relay: address and size; the poster: who asked, and for which file | a tap on a file (`circleFileView.js`, web and phone); the poster's door in the inbound wiring (`inboundWiring.js`) every shell composes; the box composes it too, and keeps the circle's files for those away | anyone outside the circle; a file the poster's device no longer holds |
| be told when another agent publishes on a topic (offer matching) | protocol pub/sub — the publisher keeps the subscribers (in memory, no offline hold, not sealed by the secure layer) | `packages/core/src/protocol/pubSub.js` (`publish`, `subscribe`) | the publisher learns its subscribers | `packages/offering-match/src/OfferingMatch.js` (built by pinboard's and tasks' agents) | anything that must reach an offline member (→ the lanes) |

## Between me and one other person

| I want to… | Mechanism | Lives in | Who learns what | Used today by | Not for |
|---|---|---|---|---|---|
| talk one-to-one with a contact or a bot | contact threads over the points on the contact card | `contactThreadChannel.js` | the relay: address and size; the other end: the text | `bin/device-runner.mjs`, mobile `agentBundle.js`, `src/index.js` | a circle (→ the lanes) |
| have a bot write first (a reminder, a link sent privately) | the door's reach to a person's own chat | `doorReach.js` (`createPersonReach`) | Telegram learns the text on a Telegram door; the inbox path learns the turn | `bin/device-runner.mjs` | anything a person did not ask the bot for |
| call a skill on another agent (an op, with a token) | task exchange (A2A-style) | `packages/core/src/protocol/taskExchange.js`, `secure-agent/peerSkillCalls.js` (`peer.invoke`) | the callee learns the op, its args and the token | `core/src/Agent.js`, the box (`bin/device-runner.mjs`), `screenView.js`, the box's agenda link through the runner (`feed.put`, presenting the token its companion's owner granted it) | a broadcast |
| let another person's agent act for me on one task | a task grant | `packages/core/src/permissions/TaskGrant.js` | the holder learns the scope | `apps/tasks-v0/src/Agent.js` (loaded by `realAgent.js`), `mandate.js`, mobile `CircleDetailScreen.js` | standing access (→ surface grants) |
| get a file a contact sends me | the file rides in the message itself, sealed to me (`file-share`); nothing is fetched from the sender afterwards: the one-to-one fetch (`attachment-request` / `attachment-response`) was deleted 2026-07-11 | `core/handlers/fileShare.js` | the relay: address and size | `inboundWiring.js` (web, mobile), `localBuiltins.js` | a circle's file (→ the fan bucket, or ask the poster) |
| ask the people in the room (Nearby) | the nearby ask channel over the local network | `nearbyAskChannel.js` | any peer on the LAN: the ask's text and tags | `nearbyRoomBinding.js` (composed by the mobile shell and `src/index.js`) | anything private |

## Between my own devices

| I want to… | Mechanism | Lives in | Who learns what | Used today by | Not for |
|---|---|---|---|---|---|
| give my other devices what this one wrote (grants, a circle's traffic, keys, a profile's facts, a circle I joined or left, which device is primary, a member's proven per-circle address this device recorded) — and ask them for theirs on connect | the sibling carry (the ONE fan to my own devices; `lint-one-sibling-carry` holds it), device address to device address (each device's delegation key under the self, from the registry's device map — never a circle address, on no roster) | `siblingCarry.js`, `grantsRail.js`, `contactTurnFan.js`, `knownPeersSync.js`, `personKeySync.js`, `primaryDevice.js`, `profileFactsSync.js`, `circleFollowSync.js`, `circleAddressAnnounce.js` | the relay: address and size; my other devices: everything | `realAgent.js`, `src/index.js` | other people |
| let my devices know each other without a pod (three devices where only one met each of the others) | the device map (a self's delegation records) on the sibling carry, under the self's own lane; each receiver keeps a record only if its own device-set verifier binds it | `realAgent.js` (`carryDeviceMap`, `ownDeviceRecordsHandler`), `circleLanes.js` | my devices: the self's device records (device id, delegation key, the authority's signature) | `realAgent.js` | other people; any circle |
| make a circle I joined appear on my other devices | circle follow | `circleFollowSync.js` | my devices: the circle's id, handle, address and relays | `realAgent.js` | other people |
| make a circle I left leave my other devices too | circle follow (`device-circle-left`) | `circleFollowSync.js` | my devices: the circle's id and my own SIGNED `leave` statement, which the receiver ingests through its membership rail (its fold then says left) — no marker, one record. Retires when membership statements fan to a person's own devices (the roster-fold work) | `realAgent.js` | other people |
| keep my own rows (my appointments, my planned work) on all my devices | the own-devices store, on the items lane under its own scope, fanned by the sibling carry | `ownDevicesStore.js` (+ `grantsRail.js`'s sibling-gated catch-up) | my devices only; a household bot has no siblings, so there it stays local | `bin/device-runner.mjs`, `realAgent.js`, mobile `agentBundle.js`, `assistantOps.js` | anything a circle should see |
| back up my device's log to my pod, and let a connected screen read its slice | the history mirror and view lanes | `historyMirror.js` (`provisionHistoryMirror`), `surfaceGrants.js` (`viewLaneId`), `surfaceNudge.js` | the pod: ciphertext and batch sizes | `realAgent.js`; only web hands it a provider (`circleApp.js`); off by default | live traffic |
| write through to my pod (registry, settings, a shared-pod circle) | pod write-through | `registryCarrier.js`; pinboard's pod writes (`pinboardPodWrite`) | the pod: sealed blobs under opaque names | `realAgent.js`, mobile `core/circlePods.js`, web `circleApp.js` | anything that must reach another person live |

## To a reader that is no agent

| I want to… | Mechanism | Lives in | Who learns what | Used today by | Not for |
|---|---|---|---|---|---|
| serve something at a link to a program that holds no key (a calendar app) | a link-sealed blob in the companion's bucket, opened at serve time with the key the request brings; the link is at the RELAY (`/feed/<node>/<id>.<k>.ics`), which forwards it to the node over its live session (`feed.serve`, the companion's one public op) and holds nothing — the companion's own `/feed/<id>.<k>.ics` route stands until it moves off the public box | `@onderling/blob-gateway` `linkSeal.js` (`sealForLink`), `linkPath.js`; companion `feedShelf.js`; relay `feedForward.js` | the companion: what it serves, while it serves it; at rest only ciphertext; the relay: the request in flight, as the proxy in front of it (no log, no store); whoever holds the link reads it | `companion-node/src/index.js` (when `COMPANION_FEEDS` is on); `relay/src/server.js` (the forward; both relay boot doors turn it on); the bot's agenda link (`personFeed.js` seals it, the bot puts it, the link built from the companion's contact: `feedCompanion.js`) | anything an agent could fetch itself (→ the blob bucket) |

## Inside one host

| I want to… | Mechanism | Lives in | Who learns what | Used today by | Not for |
|---|---|---|---|---|---|
| be told when an item this host holds changed (its own write, or one that landed) | the change feed | `changeFeed.js` (joins the store's publish and `onItemApplied`) | nothing leaves the host | `bin/device-runner.mjs` (the screens' nudge, the planned work's event rows, the agenda link) | another agent (→ the lanes) |
| keep an arriving contact turn back until this device knows the circle its address belongs to (just after an enrolment), then judge it again | the unplaced turns: kept as it came, handed to the same door on a circle change here, judged as it is after the wait | `src/v2/unplacedTurns.js` (composed by `contactThreadChannel.js` over `messageRequests.placesAddress` / `onCircleChanged`) | nothing leaves the host | every shell's contact channel (web `circleApp.js`, mobile `agentBundle.js`, `bin/device-runner.mjs`) | a stranger (the door still decides), a restart (in memory only) |
| tell a connected screen to read again, without content | the screen nudge | `screenNudge.js` (sends), `screenView.js` (receives) | the relay: that a nudge went to that screen | `bin/device-runner.mjs`, web `screenShell.js` | carrying content |
| wake a sleeping phone | push (contentless wake) | relay `PushSender` / `ExpoPushSender`, `PushTokenRegistry`; `react-native/push/wakeNudges.js` | the relay and Expo / APNs / FCM: token ↔ address and wake timing, no content | the relay when `PUSH_PROVIDER=expo`; mobile `nativePush.js`; web `webPushClient.js` (a no-op in the browser) | content |

## Held by a server

| I want to… | Mechanism | Lives in | Who learns what | Used today by | Not for |
|---|---|---|---|---|---|
| keep a message for an address that is offline, at the relay | the relay's forward queue | `packages/relay/src/ForwardQueue.js` (+ `SqliteForwardStore`) | the relay: addresses, size, timing, ciphertext; 24 h | `relay/src/server.js` (every `RelayTransport`) | anything longer than a day (→ the device's own hold) |

## Inert — built, reached by nothing in production (measured 2026-10-07; all KEPT, Frits 2026-10-07 — before building something like them, use these)

| What it would do | Mechanism | Lives in | Only reached by | Its purpose — the need it is kept for |
|---|---|---|---|---|
| pub/sub for skills | `SkillsPubSub` | `packages/core/src/SkillsPubSub.js` | the core index re-export | a person's own feed of what changed for them across circles, without polling — the per-person feed topic the household-in-your-own-app design settled on (served by the person's companion) |
| stream a task's output | streaming | `packages/core/src/protocol/streaming.js` | the core index re-export | an answer that arrives in pieces: a model's long reply shown as it is written, or a large export/restore read in chunks instead of one message |
| go through a third agent | the hop tunnel | `packages/core/src/routing/hopTunnel.js`, `callWithHop.js` | `mesh-demo`, `sdk-smoke` (its seal, `security/tunnelSeal.js`, is live: task exchange, `tunnelReceiveSealed`, the link seal) | reach someone through a friend when no relay is shared — two households on different relays, or a phone that only its owner's companion can see |
| fetch from several recipients at once | the relay's multi-recipient queue | `packages/relay/src/MultiRecipientQueue.js` | no client sends `multi-request` | one fetch for many addresses after being away — a device or a companion catching up on every circle address it holds in one round trip |
| drop sealed mail for an away owner at a companion | the sealed inbox | `apps/companion-node/src/sealedInbox.js` | tests (`boot.js` never turns it on) | mail for an owner whose phone is off, held by their own always-on companion — live once companions run beside the bot on the household's tablet |
| serve the photo edge over HTTP | the blob gate's HTTP mount | `blob-gateway/httpGate.js`, `relay/blobGateMount.js`, companion `mediaEdge.js` | tests (no shipped boot passes a `blobGate`) | a file or photo at a link a program without a key can open (as the agenda link is) — sending a file to a contact once the media edge is deployed |
| carry items the old way | the secure-mesh envelope adapter | `apps/basis/src/core/sync/secureMeshEnvelopeAdapter.js` | nothing: its SEND is superseded (task and noticeboard writes go through the items lane) and its INBOUND wire is cut since #510 — the handler exists, the router no longer calls it | with notify-envelope's pending-upload queue: a real Solid pod behind a writer that is offline (the items lane already carries whatever a store holds, of any type) |
| BLE, MQTT transports | the transports | `@onderling/transports` | `mesh-demo` (basis builds them with `ble: false`) | BLE: two phones in one room with no network at all (the nearby room without Wi-Fi). MQTT: a household's own broker, or small devices (a sensor, a doorbell) as peers |

**Which goes live first:** the sealed inbox and the pub/sub feed — both arrive with the companion beside the bot on the
household's tablet (the inbox holds mail for an away owner; the feed carries "what changed for me"). The rest wait for
the need named beside them.

**Transports actually built by the shells:** the relay WebSocket everywhere; NKN on web (when its script loads) and
mobile, never on the box; WebRTC rendezvous on web and mobile; mDNS on mobile (browse by default) and on a companion
started with `--nearby`.

**Sender bound** (a frame's `_from` must be what its connection proved — `assertSenderBindingConformance`): the relay
yes (server-side: key-proof at register, refused `send` from an unregistered address); NKN yes (its authenticated
`src`); mDNS yes (the key its challenged hello proved — a mismatching frame is dropped and counted as a
`security-error`); WebRTC rendezvous yes (the channel's peer is the key that signed the offer, verified by the signalling transport's
security layer — unsigned signalling is refused; every frame on the channel is bound to that peer); the in-process bus has no sender to prove.

**Switching between them (the LAN/relay hybrid):** the secure send path's one picker routes a peer over mDNS while the
transport holds a live connection to it, over the relay when it leaves, and back when mDNS rediscovers it; a send that
fails on the way is resent on the next tier, and the peer's return lifts that penalty at once
(`packages/secure-agent/test/lanRelayHybrid.test.js`). **No order is kept across a switch:** one-way sends promise
none, so what rode the relay can land after what rode the LAN later — the app orders by time, never by arrival.

## Where servers keep things

- **The relay:** the forward queue (SQLite at `QUEUE_DB`, else memory), push tokens (SQLite at `PUSH_TOKENS_DB`, else
  memory), the blob gate's ACL (memory by default) and whatever bucket it is handed.
- **The companion** (its config dir): `host-identity.json` (with the tokens it issued, which it revoked, and which an
  agent it granted holds); `owner.json` once claimed (the owner root's public key and
  the devices it revoked); `sealed-inbox.json` when the inbox is on; `feeds/` (a
  file bucket, ciphertext only) when feeds are on. Its media bucket and registry pseudo-pod are in memory.
- **A device:** its outbox (the hold-forward queue), the device log, the stores — all sealed at rest on the box; a
  household box also keeps the grants its companions gave it (`companion-grants.json`).
