# Surface coverage — op × chat / slash / gate / web·mobile / inline

_chat = LLM tool · slash = /command · gate = deterministic NL verbs · web/mobile = screen (renderWeb ≡ renderMobile) · inline = button affordance_

| app | op | verb | reads | chat | slash | gate | attach | web/mobile | inline | control | gate verbs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **basis** | `help` | help | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `help-with` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `embed` | add | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `embed-file` | add | · | ✅ | ✅ | · | ✅ | ✅ | · | generated |  |
|  | `embed-time` | add | · | ✅ | ✅ | · | ✅ | ✅ | · | generated |  |
|  | `logs` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `feedback` | get | read | ✅ | ✅ | · | ✅ | · | · | · |  |
|  | `scanQr` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `find` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `brief` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `signin` | add | · | · | ✅ | · | · | ✅ | · | generated |  |
|  | `whoami` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `me` | list | read | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `send-file` | add | · | ✅ | ✅ | · | ✅ | ✅ | · | generated |  |
|  | `lookup-peer` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `publish-peer` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `security-status` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `set-relay-code` | submit | · | · | · | · | · | · | · | · |  |
|  | `set-relay` | submit | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `transport-mode` | submit | · | ✅ | ✅ | · | · | · | · | hand-built |  |
|  | `transports` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `remove-everything-here` | remove-everything-here | · | · | · | · | · | · | · | · |  |
|  | `settings` | list | read | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `mute` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `unmute` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `muted` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `debug-dump` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `audit-tail` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `peer-connect` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `test-peer` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `signout` | remove | · | · | ✅ | · | · | · | · | hand-built |  |
|  | `screen-add-page` | add | · | · | ✅ | · | · | ✅ | · | generated |  |
|  | `screen-remove-page` | remove | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-rename-page` | update | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-set-active` | update | · | · | ✅ | · | · | · | · | hand-built |  |
|  | `screen-set-personas` | update | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-set-circles` | update | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-pin` | add | · | · | ✅ | · | · | ✅ | · | generated |  |
|  | `screen-unpin` | remove | · | · | ✅ | · | · | · | · | hand-built |  |
|  | `screen-add-block` | add | · | · | ✅ | · | · | ✅ | · | generated |  |
|  | `screen-remove-block` | remove | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-move-block` | move | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-set-block-config` | update | · | · | ✅ | · | · | · | · | · |  |
|  | `screen-undo` | undo | · | · | ✅ | · | · | · | · | · |  |
| **tasks** | `addTask` | add | · | ✅ | ✅ | ✅ | ✅ | ✅ | · | generated | add, add task, add a task, todo, new task, voeg, voeg taak, voeg een taak, zet, maak taak, maak een taak, nieuwe taak |
|  | `claimTask` | claim | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | claim, i'll take, i'll do, pak, neem, ik pak, ik doe, ik neem |
|  | `confirmClaim` | confirm | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | confirm, bevestig, keur, keur goed, ken toe |
|  | `completeTask` | complete | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | done with, done, complete, completed, finished, klaar met, klaar, voltooid, gedaan |
|  | `removeTask` | remove | · | ✅ | · | · | · | · | · | · |  |
|  | `attachTaskGrant` | update | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `reassignTask` | reassign | · | ✅ | · | · | · | · | · | · |  |
|  | `submitTask` | submit | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | submit, hand in, indienen, inleveren, ter review |
|  | `approveTask` | approve | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | approve, goedkeuren, akkoord |
|  | `rejectTask` | reject | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | reject, afkeuren, afwijzen, weiger |
|  | `revokeTask` | revoke | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `listOpen` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listMine` | list | read | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `listClaimable` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `listClaimConflicts` | list | read | · | · | · | · | · | · | · |  |
|  | `resolveClaim` | reassign | · | ✅ | · | · | · | · | · | · |  |
|  | `listAwaitingApproval` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `listMyMasteredTasks` | list | read | · | · | · | · | · | · | · |  |
|  | `listMyPendingClaims` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `listMyInbox` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `clearInboxItem` | remove | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `approveSubtaskRequest` | approve | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `declineSubtaskRequest` | reject | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `approveSubtaskProposal` | approve | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `declineSubtaskProposal` | reject | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `clearInbox` | remove | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `getDagTree` | tree | read | · | · | · | · | · | · | · |  |
|  | `archiveCircle` | archive | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `unarchiveCircle` | unarchive | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `editTask` | edit | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `provisionMyCircle` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `myInbox` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `getMyAvailability` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `setMyAvailability` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `setAvailabilityOptIn` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `suggestSchedule` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `acceptSchedule` | add | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `getMyCircles` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listMyTasksAcrossCircles` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `getCircleConfig` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listCircleMembers` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `pauseCircle` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `unpauseCircle` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `issueInvite` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `redeemInvite` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `addSubtask` | add | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `proposeSubtask` | add | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `forceSpawnSubtask` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
| **household** | `addItem` | add | · | ✅ | ✅ | ✅ | · | ✅ | · | generated | add, toevoegen, noteer, voeg toe |
|  | `listOpenItems` | list | read | ✅ | ✅ | ✅ | · | · | · | · | list, show, lijst, toon |
|  | `markComplete` | complete | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | done, complete, bought, did, finished, klaar, gedaan, gekocht |
|  | `removeItem` | remove | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | remove, delete, cancel, nope, verwijder, weg |
|  | `registerName` | register | · | ✅ | ✅ | ✅ | · | ✅ | · | generated | register, registreer, naam |
|  | `revokeDevice` | revoke-device | · | · | · | · | · | · | · | · |  |
|  | `pairCirclePeer` | pair-peer | · | · | · | · | · | · | · | · |  |
|  | `stashEnrollOffer` | stash-enroll-offer | · | · | · | · | · | · | · | · |  |
|  | `bindCirclePersona` | bind-circle-persona | · | · | · | · | · | · | · | · |  |
|  | `claimCompanion` | claim-companion | · | · | · | · | · | · | · | · |  |
|  | `companionGrantChoices` | list-companion-grants | read | · | · | · | · | · | · | · |  |
|  | `grantCompanion` | grant-companion | · | · | · | · | · | · | · | · |  |
|  | `companionGrantList` | read-companion-grants | read | · | · | · | · | · | · | · |  |
|  | `revokeCompanionGrant` | revoke-companion-grant | · | · | · | · | · | · | · | · |  |
|  | `listRecoveryCircles` | list-recovery-circles | read | · | · | · | · | · | · | · |  |
|  | `exportRecoveryFile` | export-recovery-file | · | · | · | · | · | · | · | · |  |
|  | `listReceivablePersonas` | list | read | · | · | · | · | · | · | · |  |
|  | `removePersonaHere` | remove-persona | · | · | · | · | · | · | · | · |  |
|  | `ownSpineOutbox` | read-own-spine-outbox | read | · | · | · | · | · | · | · |  |
|  | `setNearbyLevel` | set-nearby-level | · | · | · | · | · | · | · | · |  |
|  | `listPersonasHere` | list | read | · | ✅ | · | · | · | · | · |  |
|  | `pausePersona` | pause-persona | · | · | ✅ | · | · | · | · | hand-built |  |
|  | `resumePersona` | resume-persona | · | · | ✅ | · | · | · | · | · |  |
|  | `markRead` | mark-read | · | · | · | · | · | · | · | · |  |
|  | `listReadMarks` | list | read | · | · | · | · | · | · | · |  |
|  | `receivePersonas` | receive-personas | · | · | · | · | · | · | · | · |  |
|  | `importRecoveryFile` | import-recovery-file | · | · | · | · | · | · | · | · |  |
|  | `restoreStatus` | restore-status | · | · | · | · | · | · | · | · |  |
|  | `restoreSource` | restore-source | · | · | · | · | · | · | · | · |  |
|  | `podSessionReady` | pod-session-ready | · | · | · | · | · | · | · | · |  |
|  | `flushHistoryMirror` | flush-history-mirror | · | · | · | · | · | · | · | · |  |
|  | `restoreIntent` | restore-intent | · | · | · | · | · | · | · | · |  |
|  | `replaceDevice` | replace-device | · | · | · | · | · | · | · | · |  |
|  | `confirmAloneInCircles` | confirm-alone | · | · | ✅ | · | · | · | · | · |  |
|  | `enrollDevice` | enroll-device | · | · | · | · | · | · | · | · |  |
|  | `buildEnrollOffer` | get | read | · | · | · | · | · | · | · |  |
|  | `revealOwnerPhrase` | reveal-owner-phrase | · | · | · | · | · | · | · | · |  |
|  | `confirmOwnerPhrase` | confirm-owner-phrase | · | · | · | · | · | · | · | · |  |
|  | `getNknChoices` | list | read | · | ✅ | · | · | · | · | · |  |
|  | `setNknChoice` | set-nkn-choice | · | · | ✅ | · | · | · | · | · |  |
|  | `restoreOwnerPhrase` | restore-owner-phrase | · | · | · | · | · | · | · | · |  |
|  | `restoreFromMnemonicWizard` | submit | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `grantSurface` | grant-surface | · | · | · | · | · | · | · | · |  |
|  | `revokeSurface` | revoke-surface | · | · | · | · | · | · | · | · |  |
|  | `listSurfaceGrants` | list-surface-grants | read | · | · | · | · | · | · | · |  |
| **pinboard** | `postRequest` | add | · | ✅ | ✅ | ✅ | ✅ | ✅ | · | generated | ask the circle whether, ask the circle if, ask the circle, ask whether, ask if, post, ask, borrow, vraag aan de kring of, vraag de kring of, vraag aan de kring, vraag de kring, vraag of, vraag, plaats, leen, bied aan |
|  | `listOpenRequests` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listMyRequests` | list | read | ✅ | ✅ | ✅ | · | · | · | · | mine, mijn |
|  | `respondToItem` | claim | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | help with, respond to, offer, ik help, help met, reageer op, bied hulp |
|  | `cancelRequest` | remove | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | withdraw, intrekken, annuleer |
|  | `assignLend` | reassign | · | ✅ | ✅ | · | · | · | · | hand-built |  |
|  | `markReturned` | complete | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | returned, mark returned, teruggebracht, terug |
|  | `leaveGroup` | remove | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `getItemTree` | tree | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `signOutOfPod` | remove | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `listFeed` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `getPinboardProfile` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `startDm` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `setHolidayMode` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `getHolidayMode` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listContacts` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `addContact` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `setContactTrust` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `setContactHidden` | submit | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `listMessageRequests` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `ignoreMessageRequest` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `listOfferingAsks` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `decideOfferingAsk` | submit | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `listSharedCards` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `withdrawSharedCard` | remove | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `setContactPersona` | submit | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `setContactPersonKey` | submit | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `getContactShareQr` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `conflictDisputeWizard` | add | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `postAudienceWizard` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `createGroupWizard` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `joinGroupWizard` | add | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `getCurrentGroup` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listGroupMembers` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `getGroupRules` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `acceptGroupRules` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `listMyOfferings` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `listOfferingCategories` | list | read | · | · | · | · | ✅ | · | generated |  |
|  | `setMyLocation` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `clearMyLocation` | remove | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `getMyLocation` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `geocode` | list | read | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `getDataLocation` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `setMyHandle` | set | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `setMyDisplayName` | set | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `listMyHandles` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `getMyProfile` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `subscribeWebPush` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `unsubscribeWebPush` | remove | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `subscribeExpoPush` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `unsubscribeExpoPush` | remove | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `getVapidPublicKey` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `getCircleStoragePolicy` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `setCircleStoragePolicy` | set | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `podSignInStatus` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `listMyCircles` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `dismissRemovedCircle` | remove | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `listCirclePostsSince` | list | read | · | · | · | · | ✅ | · | generated |  |
|  | `getLatestPostAddedAt` | list | read | · | · | · | · | ✅ | · | generated |  |
|  | `listConsentingPeers` | list | read | · | · | · | · | ✅ | · | generated |  |
|  | `getPrivacyNotice` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `getMetrics` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `createGroupV2` | add | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `redeemMembershipCode` | submit | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `verifyMembershipCodeForPeer` | confirm | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `recordRemoteRedemption` | add | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `acknowledgeCaretaker` | update | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `setMemberRole` | update | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `removeMember` | remove | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `listGroupRoster` | list | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `getCurrentMembershipCode` | get | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `rotateMyGroupCode` | revoke | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `editGroupRules` | update | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `recordGroupRulesUpdate` | update | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `recordRosterSeed` | update | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `getGroupRulesUpdateStatement` | get | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `postAnnouncement` | add | · | ✅ | · | · | ✅ | ✅ | ✅ | generated |  |
|  | `whoAmI` | get | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `addContactFromQr` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `acceptResponder` | confirm | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `broadcastCircleGovernance` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleKeyStatement` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleMembership` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleChatStatement` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleItems` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleMedia` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `askCircleMedia` | get | read | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleRecipe` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `broadcastCircleAddresses` | share | · | ✅ | · | · | · | ✅ | · | generated |  |
|  | `recordCircleAddressAnnouncement` | add | · | ✅ | · | · | · | ✅ | · | generated |  |
| **folio** | `deleteFromPod` | remove | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `deleteLocally` | remove | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `forceRepush` | sync | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `syncOnce` | sync | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | sync, synchroniseer, synchroniseren |
|  | `watchStart` | watch | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | watch, watch folder, let op, bewaak, bewaak map |
|  | `watchStop` | watch | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `verifyPodState` | read | read | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `readNote` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `shareFolder` | add | · | ✅ | ✅ | ✅ | · | ✅ | · | generated | share, deel |
|  | `downloadFile` | list | read | ✅ | · | ✅ | · | ✅ | ✅ | generated | download, haal, haal op, download bestand |
|  | `saveToMyPod` | add | · | ✅ | · | ✅ | · | ✅ | ✅ | generated | save, save to my pod, bewaar, opslaan, bewaar in mijn pod |
|  | `folioStatus` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listFiles` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `searchNotes` | list | read | ✅ | ✅ | ✅ | · | · | · | · | search, find, zoek, zoeken |
| **calendar** | `addEvent` | add | · | ✅ | ✅ | ✅ | ✅ | ✅ | · | generated | schedule, add event, new event, add appointment, new appointment, afspraak, plan, zet afspraak, nieuwe afspraak |
|  | `listEvents` | list | read | ✅ | ✅ | ✅ | · | · | · | · |  |
|  | `rsvpAccept` | claim | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | accept, accept invite, yes, accepteer, ja |
|  | `rsvpDecline` | reject | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | decline, decline invite, no, wijs af, nee, ik kom niet |
|  | `rsvpTentative` | submit | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | tentative, maybe, misschien, onder voorbehoud |
|  | `cancelEvent` | remove | · | ✅ | ✅ | ✅ | · | ✅ | ✅ | generated | cancel event, cancel appointment, cancel, annuleer afspraak, annuleer, zeg af |
|  | `updateEvent` | edit | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `shareEvent` | share | · | · | · | · | · | ✅ | ✅ | generated |  |
|  | `briefSummary` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `searchEvents` | list | read | ✅ | · | · | · | · | · | · |  |
| **lists** | `createList` | add | · | ✅ | ✅ | · | ✅ | ✅ | · | generated |  |
|  | `addToList` | add | · | ✅ | ✅ | · | ✅ | ✅ | · | generated |  |
|  | `listLists` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `markListItemDone` | complete | · | ✅ | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `makeChore` | update | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `entryReminders` | update | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `shopVisit` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listEntries` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `listDone` | list-done | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `removeFromList` | remove | · | ✅ | ✅ | · | · | · | · | hand-built |  |
|  | `removeList` | remove | · | ✅ | ✅ | · | · | ✅ | · | generated |  |
|  | `restoreList` | unarchive | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `restoreEntry` | unarchive | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `editEntry` | edit | · | ✅ | ✅ | · | · | · | · | · |  |
| **agents** | `listAgents` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `viewAgent` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `setAgentSkillExposure` | update | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `getAgentSkillExposure` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `createProfile` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `setProfileProperty` | update | · | ✅ | · | · | · | · | · | · |  |
|  | `getProfileProperties` | get | read | ✅ | · | · | · | · | · | · |  |
|  | `setPlusCeiling` | update | · | · | · | · | · | · | · | · |  |
|  | `getPlusCeiling` | read-plus-ceiling | read | · | · | · | · | · | · | · |  |
|  | `setSentUnasked` | update | · | · | · | · | · | · | · | · |  |
|  | `getSentUnasked` | read-sent-unasked | read | · | · | · | · | · | · | · |  |
|  | `setProfileDriver` | update | · | ✅ | · | · | · | · | · | · |  |
|  | `removeProfileDriver` | remove | · | ✅ | · | · | · | · | · | · |  |
|  | `getProfileDrivers` | get | read | ✅ | · | · | · | · | · | · |  |
|  | `setProfileCircleMembership` | update | · | ✅ | · | · | · | · | · | · |  |
|  | `removeProfileCircleMembership` | update | · | ✅ | · | · | · | · | · | · |  |
|  | `setProfileDisclosure` | update | · | ✅ | · | · | · | · | · | · |  |
|  | `getProfileDisclosure` | get | read | ✅ | · | · | · | · | · | · |  |
|  | `getPersonaView` | get | read | ✅ | · | · | · | · | · | · |  |
|  | `getPersonaRelease` | get | read | ✅ | · | · | · | · | · | · |  |
|  | `revokeAgent` | revoke | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `grantAgent` | update | · | ✅ | · | · | · | · | · | · |  |
|  | `grantRole` | update | · | · | · | · | · | · | · | · |  |
|  | `revokeGrant` | revoke | · | ✅ | · | · | · | · | · | · |  |
|  | `purgeAgent` | remove | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `listCatalogue` | list | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `installAgent` | add | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
|  | `listDataVersions` | list | read | · | · | · | · | · | · | · |  |
|  | `restoreDataVersion` | update | · | ✅ | · | · | · | ✅ | ✅ | generated |  |
| **params** | `set-param` | set-param | · | · | · | · | · | · | · | · |  |
|  | `get-param` | get-param | read | · | · | · | · | · | · | · |  |
|  | `list-user-params` | list-user-params | read | · | · | · | · | · | · | · |  |
|  | `setAppearance` | set-appearance | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `restore-probe` | restore-probe | · | · | · | · | · | · | · | · |  |
|  | `restore-merge` | restore-merge | · | · | · | · | · | · | · | · |  |
|  | `restore-resolve-mismatch` | restore-resolve-mismatch | · | · | · | · | · | · | · | · |  |
| **messages** | `passLine` | pass-line | · | ✅ | ✅ | · | · | · | · | · |  |
| **assistant** | `assistant-memory` | set-memory | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `assistant-forget` | forget-conversation | · | · | ✅ | · | · | · | · | · |  |
|  | `weekOverview` | week-overview | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `sendWeekOverview` | send-week-overview | read | · | · | · | · | · | · | · |  |
|  | `assistant-feedback` | hand-off-feedback | read | ✅ | · | · | · | · | · | · |  |
|  | `assistant-hello` | greet | read | · | · | · | · | · | · | · |  |
|  | `announceChange` | announce-change | read | · | · | · | · | · | · | · |  |
|  | `assistant-reminders` | set-reminders | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `remindMe` | remind-me | · | ✅ | · | · | · | · | · | · |  |
|  | `sayReminder` | say-reminder | read | · | · | · | · | · | · | · |  |
|  | `cancelReminder` | cancel-reminder | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `assistant-quiet` | set-quiet | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-overview` | set-overview | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `assistant-language` | set-language | · | ✅ | ✅ | · | · | · | · | · |  |
|  | `assistant-apps` | set-apps | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-settings` | set-settings | · | · | ✅ | · | · | ✅ | · | generated |  |
|  | `assistant-role` | set-role | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-status` | status | read | · | ✅ | · | · | · | · | · |  |
|  | `assistant-usage` | show-usage | read | · | ✅ | · | · | · | · | · |  |
|  | `assistant-users` | list-users | read | · | ✅ | · | · | · | · | · |  |
|  | `assistant-planned` | list-planned | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `assistant-people` | list-people | read | ✅ | ✅ | · | · | · | · | · |  |
|  | `assistant-cohort` | open-cohort | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-invite` | invite | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-rotate` | rotate | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-circle` | join-circle | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-circles` | list-circles | read | · | ✅ | · | · | · | · | · |  |
|  | `assistant-toolbox` | toolbox | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-revoke` | revoke-user | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-menu` | show-settings | read | · | ✅ | · | · | · | · | · |  |
|  | `assistant-view` | set-view | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-agenda-link` | agenda-link | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-screen` | connect-screen | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-screen-paste` | paste-screen | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-screen-confirm` | confirm-screen | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-export-key-set` | set-export-key | · | · | · | · | · | · | · | · |  |
|  | `assistant-export-key-unlock` | unlock-export-key | · | · | · | · | · | · | · | · |  |
|  | `assistant-link` | link-identity | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-link-confirm` | confirm-link | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-inapp` | invite-to-app | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-unlink` | unlink-identity | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-companion` | set-companion | · | · | · | · | · | · | · | · |  |
|  | `assistant-screen-approve` | approve-screen | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-screens` | manage-screens | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-exports` | list-exports | read | · | ✅ | · | · | · | · | · |  |
|  | `assistant-export` | export-household | · | · | ✅ | · | · | · | · | · |  |
|  | `assistant-import` | import-household | · | · | ✅ | · | · | ✅ | · | generated |  |
| **tools** | `useTool` | use | read | ✅ | · | · | · | · | · | · |  |
|  | `pickThing` | pick | · | · | ✅ | · | · | ✅ | ✅ | generated |  |
|  | `moreThings` | list | read | · | ✅ | · | · | · | · | · |  |
|  | `listTools` | list | read | ✅ | · | · | · | · | · | · |  |
|  | `addToolbox` | add-toolbox | · | · | · | · | · | · | · | · |  |
|  | `removeToolbox` | remove-toolbox | · | · | · | · | · | · | · | · |  |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **totals** | 355 ops | | 121 | 231 | 193 | 29 | 10 | 146 | 70 | 7 hand-built | |

### Flows

| app | flow | kind | scope | steps | declared effects |
|---|---|---|---|---|---|
| **household** | `enroll-device` | ceremony | device | 2 | overwrite:owner-root, write:device-delegation, write:registry |
|  | `restore-finish` | ceremony | device | 4 | write:registry, write:history-keys, send:circle-address-revoke, send:circle-key-rotate |
|  | `replace-device` | ceremony | device | 1 | write:registry, write:history-keys, send:circle-address-revoke, send:circle-key-rotate |
|  | `claim-companion` | ceremony | device | 1 | send:companion-claim, write:registry |
|  | `revoke-device` | ceremony | device | 1 | write:registry, send:circle-address-revoke |
| **pinboard** | `add-contact` | ceremony | device | 1 | write:contacts |
|  | `joinGroup` | wizard | device | 3 |  |
| **params** | `restore-settings` | ceremony | device | 3 | write:settings, overwrite:pod-settings |

## Ops without a control

_An op that changes something, has a slash command, and no control: none generated, none declared hand-built (`control: { handBuilt }`), no declared reason for having none (`control: { none }`). Reads are not listed._

**56**: basis:screen-remove-page, basis:screen-rename-page, basis:screen-set-personas, basis:screen-set-circles, basis:screen-remove-block, basis:screen-move-block, basis:screen-set-block-config, basis:screen-undo, tasks:setMyAvailability, tasks:setAvailabilityOptIn, tasks:pauseCircle, tasks:unpauseCircle, household:resumePersona, household:confirmAloneInCircles, household:setNknChoice, pinboard:leaveGroup, pinboard:setHolidayMode, pinboard:setContactTrust, pinboard:ignoreMessageRequest, pinboard:decideOfferingAsk, pinboard:withdrawSharedCard, lists:makeChore, lists:entryReminders, lists:restoreList, lists:restoreEntry, lists:editEntry, agents:setAgentSkillExposure, params:setAppearance, messages:passLine, assistant:assistant-memory, assistant:assistant-forget, assistant:assistant-reminders, assistant:cancelReminder, assistant:assistant-quiet, assistant:assistant-overview, assistant:assistant-language, assistant:assistant-apps, assistant:assistant-role, assistant:assistant-cohort, assistant:assistant-invite, assistant:assistant-rotate, assistant:assistant-circle, assistant:assistant-toolbox, assistant:assistant-revoke, assistant:assistant-view, assistant:assistant-agenda-link, assistant:assistant-screen, assistant:assistant-screen-paste, assistant:assistant-screen-confirm, assistant:assistant-link, assistant:assistant-link-confirm, assistant:assistant-inapp, assistant:assistant-unlink, assistant:assistant-screen-approve, assistant:assistant-screens, assistant:assistant-export

## Gaps for the gate/LLM + inline-menu work

- **missing gate** (326/355): basis:help, basis:help-with, basis:embed, basis:embed-file, basis:embed-time, basis:logs, basis:feedback, basis:scanQr, basis:find, basis:brief, basis:signin, basis:whoami, basis:me, basis:send-file, basis:lookup-peer, basis:publish-peer, basis:security-status, basis:set-relay-code, basis:set-relay, basis:transport-mode, basis:transports, basis:remove-everything-here, basis:settings, basis:mute, basis:unmute, basis:muted, basis:debug-dump, basis:audit-tail, basis:peer-connect, basis:test-peer, basis:signout, basis:screen-add-page, basis:screen-remove-page, basis:screen-rename-page, basis:screen-set-active, basis:screen-set-personas, basis:screen-set-circles, basis:screen-pin, basis:screen-unpin, basis:screen-add-block …
- **missing inline** (285/355): basis:help, basis:help-with, basis:embed-file, basis:embed-time, basis:logs, basis:feedback, basis:scanQr, basis:find, basis:brief, basis:signin, basis:whoami, basis:me, basis:send-file, basis:lookup-peer, basis:publish-peer, basis:security-status, basis:set-relay-code, basis:set-relay, basis:transport-mode, basis:transports, basis:remove-everything-here, basis:settings, basis:mute, basis:unmute, basis:muted, basis:debug-dump, basis:audit-tail, basis:peer-connect, basis:test-peer, basis:signout, basis:screen-add-page, basis:screen-remove-page, basis:screen-rename-page, basis:screen-set-active, basis:screen-set-personas, basis:screen-set-circles, basis:screen-pin, basis:screen-unpin, basis:screen-add-block, basis:screen-remove-block …
- **missing chat** (124/355): basis:signin, basis:set-relay-code, basis:remove-everything-here, basis:signout, basis:screen-add-page, basis:screen-remove-page, basis:screen-rename-page, basis:screen-set-active, basis:screen-set-personas, basis:screen-set-circles, basis:screen-pin, basis:screen-unpin, basis:screen-add-block, basis:screen-remove-block, basis:screen-move-block, basis:screen-set-block-config, basis:screen-undo, tasks:revokeTask, tasks:listClaimConflicts, tasks:listMyMasteredTasks, tasks:clearInboxItem, tasks:clearInbox, tasks:getDagTree, household:revokeDevice, household:pairCirclePeer, household:stashEnrollOffer, household:bindCirclePersona, household:claimCompanion, household:companionGrantChoices, household:grantCompanion, household:companionGrantList, household:revokeCompanionGrant, household:listRecoveryCircles, household:exportRecoveryFile, household:listReceivablePersonas, household:removePersonaHere, household:ownSpineOutbox, household:setNearbyLevel, household:listPersonasHere, household:pausePersona …
