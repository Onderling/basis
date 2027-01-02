/**
 * shell-seams — the seams every shell composes, declared once; `lint-shell-seams.mjs` checks the three shells.
 *
 * The rule (CLAUDE.md invariant #2): web ≡ mobile ≡ box. The shells are thin adapters over one shared substrate,
 * and the substrate exposes SEAMS — the lane table, the contact channel, the pair roster, the own-devices
 * catch-ups — that a shell composes with its adapters. A seam a shell forgets is invisible: nothing fails,
 * the device just does not do the thing. Measured twice in one week on the box (2026-09-18/19): the device
 * runner never composed the pair roster, and keyed a contact thread by the wire address while both shells
 * key by identity. Both were found by walking, days after the seams landed on web and mobile.
 *
 * This is a text guard, on purpose: the three composition files have no runtime coverage in common (the
 * browser walks reach web, the mobile tests reach the bundle, the relay walks reach the runner — never
 * the same seam in all three). A distinctive name per seam, present in each shell's file SET, is the fact
 * this guard can check cheaply. Mobile is a set of files, not one — the pair roster's `onAdmitted` and the
 * primary-device kick live in `ChatScreen.js`, not in `agentBundle.js` — so a shell is `{ name, files }`.
 *
 * A gap a shell is KNOWN to have goes in `BASELINE` with the brief that closes it; the guard reports it and
 * stays green, and goes red when a NEW gap appears — or when a baselined gap is gone and its entry is stale.
 *
 * WHERE A NEW SEAM GOES: in id order, never at the end. The list is GROUPS — a comment block and the
 * one-line entries under it — ordered by their first id, and the entries inside a group by id too (plain string
 * order). A new seam with its own comment is a new group, put where its id falls; a seam under an existing comment
 * goes inside that group in id order. Two new seams then touch different lines and do not conflict.
 * `node scripts/lint-shell-seams.mjs` is red on a list out of order; `--fix` sorts it (a pure reorder). BASELINE is
 * kept in (seam, shell) order the same way.
 */

/** A seam: what it is, why every shell needs it, and the text that proves a shell composes it. `shells` narrows a
 *  seam to the shells it applies to (a view seam has no meaning on the box) — with the reason beside it. */
export const SEAMS = Object.freeze([
  // ONE READ PER BURST OF MEMBERSHIP CHANGES: what a shell reads again when a member's statement lands goes through the one
  // window. The box reads nothing for a screen: its reaction lets go of a circle's content, per statement.
  { id: 'act-state-has-a-strip', pattern: /cc-act-state|<ActStateBar\b/, shells: ['web', 'mobile'], why: 'a wrapped waist with nothing painting the store is feedback computed and never shown' },
  { id: 'dm-landing-answers-with-a-receipt', pattern: /[cC]ontactChannel\??\.setLandedHook(\?\.)?\(/, shells: ['web', 'mobile'], why: 'without the receipt a DM can never reach "their app has it" on the sender\'s side, whatever the sender\'s setting says' },
  { id: 'lists-add-keeps-text', pattern: /submitListAdd\(/, shells: ['web', 'mobile'], why: 'a refused "+ add" took the typed text with it (seen 2026-11-27): the add goes through the one op, and the text is cleared only when it answered ok' },
  { id: 'open-votes-counted-one-round-at-a-time', pattern: /createProposalCounts\(/, shells: ['web', 'mobile'], why: 'a phone that joined a circle of 20 read every circle\'s open decisions for each new circle list, four rounds at once, up to 5 s for one read' },
  { id: 'pod-session-ready', pattern: /'podSessionReady'/, shells: ['web', 'mobile'], why: 'a phone that signs in in place, or restores its session after its boot, never mirrors its circle list, settings or history to the pod: a restored device gets nothing back' },
  { id: 'shell-reads-once-per-burst', pattern: /createShellReads\(/, shells: ['web', 'mobile'], why: 'a phone that joined a circle of 20 built its circle list again for each member\'s statement, 25 times, 10 s of work while the join sheet waited' },
  // EVERY ACT PAINTS ITS STATE (sitting Part 2 §4): the waist is wrapped once per shell (`wrapCallSkillWithActState`) and one
  // strip paints the store (`cc-act-state` on web, `ActStateBar` on mobile). A shell that composes neither has screens whose
  // Save says nothing again. The box has no screen.
  { id: 'acts-paint-their-state', pattern: /wrapCallSkillWithActState\(/, shells: ['web', 'mobile'], why: 'an act with no pending · done · failed is a Save that says nothing and a join that shows nothing for 23 seconds' },
  // A DRIVER'S ADD FORM ASKS "USE FOR MATCHING": both add forms paint the shared `addFormMatchChoice` (the kind's usual
  // value pre-selected), and both hosts hand a tapped value to `saveDriver` with the circles the person is in now
  // (`matchChoiceTargets`); a circle joined later keeps the usual value, not chosen. The box has no add form.
  { id: 'add-form-asks-matching', shells: ['web', 'mobile'], pattern: /addFormMatchChoice\(ds/, why: 'without it one shell adds a driver without asking how it is used for matching' },
  { id: 'add-form-matching-refusal-said', shells: ['web', 'mobile'], pattern: /matchUnwrittenNote\(model, section, res, t\)/, why: 'without it a circle that refused the add form\'s matching choice is silent on one shell, and shows the usual value' },
  { id: 'add-form-matching-written-per-circle', shells: ['web', 'mobile'], pattern: /matchTargets: matchChoiceTargets\(model\)/, why: 'without it the matching value picked in one shell\'s add form is dropped, and the circles show the usual one' },
  { id: 'left-address-never-let-in', shells: ['web', 'mobile'], pattern: /leftKeys: \(\) =>/, why: 'without it a lost phone can get the circle\'s new key back after a retire that was cut off' },
  // WHAT A CIRCLE SHARED OUT, under its admin's hand: the outbound list and "Stop sharing", decided once
  // (`adminOutboundShares`: revocable only under a canonical posture). Web had it in its admin panel; the phone did not
  // (found by the buttons assessment, 2026-10-19). A host duty — the shell binds its resolvers — so it is a seam.
  { id: 'admin-outbound-shares', pattern: /adminOutboundShares\(|outboundSharesForAdmin\(/, shells: ['web', 'mobile'], why: 'an admin sees and can stop what the circle shared out, on every person\'s shell' },
  // …AND THE AGENDA ASKS IT: each appointment row asks the line by `agendaRowItem(event)` (its store id and circle). Without it
  // an appointment added offline said nothing in the agenda while it waited on the device.
  { id: 'agenda-item-line', pattern: /agendaRowItem\(/, shells: ['web', 'mobile'], why: 'an appointment added offline said nothing in the agenda while it waited on the device' },
  // A turn to a household bot the person's identity is linked to (`/koppel`) carries a statement from THIS device over
  // exactly that turn: the bot takes it as the person only by that, so a device they revoke stops speaking as them. A
  // shell whose contact channel lacks it sends turns the bot takes for a stranger's.
  { id: 'agent-translator', pattern: /createRealHouseholdAgent\(\{(?:(?!\n\s*\}\);)[\s\S])*?\n\s+t(?::\s*[\w.]+)?,/, why: 'the agent\'s own lines follow the person\'s language' },
  { id: 'linked-turn-auth', pattern: /authFor:\s*agent\.linkedTurnAuth/, why: 'a person\'s turns to the bot their identity is linked to count as them — from every device of theirs but one they revoked' },
  // AN INVITE THAT NAMES NO RELAY SAYS SO beside "Also announce": nobody nearby can join it yet (a join leaves as the
  // joiner's circle address, which a local network does not carry). Painted under the invite; the box shows no invite.
  { id: 'announce-says-point-needed', shells: ['web', 'mobile'], pattern: /announceReachNote\((?:r|inviteFor), t\)/, why: 'without it the announcer offers a circle nobody nearby can join, and is not told why' },
  // A change that concerns others (a new, moved or cancelled appointment; a chore given) is told to them by the door
  // that hosts the bot, at once; a person's device writes first to nobody.
  { id: 'announcer', pattern: /createAnnouncer\(/, shells: ['box'], why: 'the household hears of a shared appointment, a move or a cancel, and a chore given to them, when it happens' },
  // THE MATCH JUDGE: the person's own model reads an arrived post beside their own offering, only under the rules of
  // `matchJudge.js` (their yes, a closed route, a circle not set to "no model"). The box shows no match.
  { id: 'arriving-post-judged', shells: ['web', 'mobile'], pattern: /ownModel: ownModelIn\(/, why: 'without it a post that shares no label with what a person offers never meets it, even where their own model may judge' },
  { id: 'nkn-choices', pattern: /sealedNknChoiceStore\(/, shells: ['web', 'mobile'], why: 'without the choices no persona\'s NKN client ever starts, and a person with NKN on and no connection point is unreachable' },
  // A SEALED POST IS OPENED AS IT ARRIVES: the match reads its words and labels, which are sealed; unopened it meets nobody's
  // driver and says nothing. The box holds no circle key and shows no match.
  { id: 'arriving-post-opened', shells: ['web', 'mobile'], pattern: /openPost: /, why: 'without it a post in a sealed circle never meets what a person offers, and nothing says so' },
  // Who offers what I asked: the matches under the asker's own open ask, from the members' released offerings only,
  // computed on the asker's device (`askMatchChoices`). A shell matching any other way could read what was not released.
  { id: 'ask-matches', pattern: /askMatchChoices\(/, shells: ['web', 'mobile'], why: 'matches under my own ask come from released offerings only, and only the asker sees them' },
  { id: 'contact-person-seal', pattern: /sealFor:\s*agent\.contactSeal\?\.sealFor/, why: 'a contact turn — the bot\'s replies included — is readable only with the contact\'s current person key, never by a device they revoked' },
  // The assistant takes a thread's lines one turn at a time. A line the door answers itself (its pending ask, a
  // confirmation, a command) is claimed in that lane, so a line typed while the turn that asks is running answers it.
  { id: 'assistant-lane-claims-the-ask', pattern: /\bclaim:\s/,              why: 'an answer typed during the turn that asks is the answer — not a new request, not a chat line for the circle' },
  // THE CIRCLE'S POLICY is circle state on the governance lane (2026-09-26): every shell builds the one lane, folds
  // it on the governance change (live fan + catch-up), and serves its head at catch-up — the box above all, the
  // always-on member a joiner catches up from after the lane's audit window has aged the statement out.
  { id: 'assistant-reply-line',  pattern: /(assistantReplyText|circleAssistantReply)\(/,               why: 'the line a door speaks when the assistant did not act or was cut short ("en verder?") — one answer for every door' },
  { id: 'circle-policy-lane',        pattern: /makeCirclePolicyLane\(/,         why: 'the circle policy as a signed admin statement on the governance lane — one composition, a shell injects its stores' },
  { id: 'circle-policy-lane-folds',  pattern: /circlePolicyLane\??\.apply\(/,     why: 'the policy is applied where governance changes land — a shell that never folds it keeps the default posture' },
  { id: 'circle-policy-lane-serves', pattern: /circlePolicyLane\??\.preserved\(/, why: 'the winning statement is served at catch-up after the audit window — a later joiner converges from any peer' },
  // the box has no moment of being put away: it runs until it is stopped (a stop does NOT flush the mirror yet: known gap)
  { id: 'banner-recheck-on-open', pattern: /\.recheck\(\)/, shells: ['web', 'mobile'], why: 'a banner raised before its thread or circle was opened stays over the header of that screen and takes the taps meant for it' },
  { id: 'circles-list-hears-new-lines', pattern: /subscribeTileChanges\(/, shells: ['web', 'mobile'], why: 'a line that lands while the circles list is on screen stays off its tile (old preview, old count) until the person leaves and comes back' },
  { id: 'flush-on-leave', pattern: /flushOnLeave\(/, shells: ['web', 'mobile'], why: 'an app put away (backgrounded, a page hidden or closed) must write what is waiting: the local stores AND the person\'s copy on their pod, or the last acts before it is put away are lost' },
  // THE BOARD'S MATCH LINES come from one composition (`boardResonance`), with the person's own model where the judge's
  // rules let it, so a post the model matched shows its reason under it as the notification did.
  // THE MODEL'S DAILY MATCH CAP is set where the person sets their model, on every shell that paints settings, through
  // one reading of what was typed (`matchCapInput`); the count itself rides `ownModelIn` (both doors).
  { id: 'board-posts-judged', shells: ['web', 'mobile'], pattern: /boardResonance\(\{[\s\S]{0,400}?ownModel: ownModelIn\(/, why: 'without it a post the person\'s own model matched notifies but shows no line under it on the board' },
  { id: 'match-cap-setting', shells: ['web', 'mobile'], pattern: /matchCapInput\(/, why: 'without it a person in a busy circle cannot stop their model from spending their credits on every post' },
  // A BOARD WRITE IS SEALED AT THE SHELL'S ONE AGENT CALL, so no door (typed, the assistant, the "+", an announcement, the
  // next one) can store plain text in a sealed circle. The box cannot seal, and refuses there.
  { id: 'board-writes-sealed', pattern: /sealBoardWrites\(/, why: 'without it a post typed in a sealed circle, or an admin\'s announcement, is stored and carried in plain text' },
  // A SETTING ONLY WHERE IT CHANGES SOMETHING: 'How the bot shows actions' is about a bot that acts; Help only answers.
  // Each host reads the contact book through one predicate before it offers the setting (a walk saw it with no bot).
  { id: 'bot-actions-only-with-a-bot', pattern: /showsBotActionsSetting\(/, shells: ['web', 'mobile'], why: 'a person whose only bot is Help sees a bot setting that changes nothing' },
  // Without its model a hosted bot says what does work (the word rules, the commands) instead of "only commands".
  { id: 'bot-basic-help', pattern: /basicModeLines\(/, shells: ['box'], why: 'a person learns what to type when the model is off or down' },
  // THE EGRESS GATE (L1035): what leaves for a toolbox passes one gate at the box's waist. Web and phone hold no
  // toolboxes (the tools app is a door manifest of the box): a screen reaches a tool through the box's door.
  { id: 'bot-forget-contact-turns', pattern: /forgetPerson\(/, shells: ['box'], why: '/vergeet on the bot also takes the lines its inbox kept as contact turns; without it the bot says the conversation is gone while it stays' },
  { id: 'bot-inbox-door', pattern: /createInboxDoor\(/, shells: ['box'], why: 'a function profile\'s contact inbox is answered by its assistant; a person\'s never is' },
  { id: 'egress-gate', pattern: /wrapCallSkillWithEgressGate\(/, shells: ['box'], why: 'exactly a toolbox\'s tool and its input leave, an off toolbox is refused before the call, and every call is recorded' },
  // What is coming for me, wherever it lives (my circles' appointments, my own, my chores) — Vandaag's seeded page,
  // read on the person's device, no bot (the household bot is optional). The box hosts no person, so it has no Vandaag.
  { id: 'bot-reminder-tick', pattern: /createReminderTick\(/, shells: ['box'], why: 'a hosted bot reminds its people of what they dated, on their own door; a person\'s device never writes first' },
  { id: 'planned-for-me', pattern: /ensureVandaagBook\(/, shells: ['web', 'mobile'], why: 'a person sees what is coming for them on Vandaag, from every circle and their own calendar' },
  // A household bot WRITES FIRST (reminders of what people dated): only a shell that hosts a bot runs the tick. Web and
  // mobile are a person's devices and write first to nobody.
  // A hosted bot's first message is derived from what it does for that person (their role's tools, the settings).
  { id: 'bot-welcome', pattern: /welcomeLines\(/, shells: ['box'], why: 'a hosted bot tells a new person what it does for them; a person\'s device has no door to greet on' },
  // A FILE OVER THE FAN'S CAP GOES TO THE BOX (Frits 2026-12-29): each painting shell hands its fan bucket the circle's
  // box members (`boxes`, the shared `circleBoxesOf`), and the box's door keeps such a file unasked (`keepsOverCap`). A
  // shell without `boxes` keeps a big file on the poster's device alone; a box without `keepsOverCap` refuses it.
  { id: 'box-keeps-big-files', pattern: /circleMedia: \{ blobs: boxCircleFiles, keepsOverCap: true \}/, shells: ['box'], why: "the poster's device sends a big file to the box, and the box refuses it: with the poster away nobody can give it" },
  { id: 'circle-big-files-to-box', pattern: /boxes: \(\) => circleBoxesOf\(/, shells: ['web', 'mobile'], why: "a file over the fan's cap stays on the poster's device alone, so with the poster away nobody can give it, though the box is on" },
  // The box has no add-contact screen: a card reaches it with a message, nobody is there to read a line, and its agent
  // leaves a local point out by the same rule.
  { id: 'card-point-answers-at-add', pattern: /cardPointAnswers/, shells: ['web', 'mobile'], why: 'the card\'s point is tried right after the add; without it a dead address shows only when the first message does not arrive' },
  { id: 'card-point-on-add-sheet', pattern: /cardPointFor/, shells: ['web', 'mobile'], why: 'the add-contact sheet names where the first message will go before the contact is added; without the agent\'s reading the sheet says nothing and a new connection point is dialled without a word' },
  { id: 'card-point-take-up', pattern: /takeUpPoint: /, shells: ['web', 'mobile'], why: 'a card\'s point on the own machine or network is left out; without her own take-up on the sheet a housemate\'s card naming the box at home can never be used' },
  { id: 'contacts-list-rereads-after-add', pattern: /onContactAdded\(/, shells: ['web', 'mobile'], why: 'an add through the sheet happens outside the Contacts list; without this the open list keeps showing the book as it was and a search does not find the new contact' },
  // One place a host hears that an item it holds changed — its own write or a member's that landed — for its event rows
  // and its screens' nudge. Only a host that runs planned work composes it today (the box); web and mobile join with
  // their clock.
  { id: 'change-feed', pattern: /createChangeFeed\(/, shells: ['box'], why: 'a change a member makes in their app reaches the bot\'s event rows and its screens, not only the bot\'s own writes' },
  // A CIRCLE'S BACK LINKS SAY WHERE THEY GO: the circle's own back names the Circles tab it returns to, a screen inside
  // the circle names the circle (src/v2/circleHead.js); both said "← circles", also where the tap went back to the
  // circle. The box paints no back link.
  // A LINE IN A CIRCLE'S CHAT IS THE SHARED READING: the grey line under the bubble (who can read it · how far it got ·
  // when), the small face beside someone else's line and a file said in words come from src/v2/chatLine.js; a shell
  // that paints its own puts pills back in the bubble or a media id in place of a name. The box paints no chat.
  { id: 'chat-line-face-shared', shells: ['web', 'mobile'], pattern: /chatLineFace\(row/, why: 'without it someone else\'s line has no face beside it, or a face of another colour than on the other shell' },
  { id: 'chat-line-file-in-words', shells: ['web', 'mobile'], pattern: /chatLineFile\(/, why: 'without it a file in the chat shows its media id and its mime instead of its name and kind' },
  { id: 'chat-line-foot-shared', shells: ['web', 'mobile'], pattern: /chatLineFoot\(row/, why: 'without it a bubble says who reads it and how far it got its own way, as pills inside it' },
  // Each self on its own sockets: a persona's circle registers its per-circle address (and the persona's person address)
  // on the persona's OWN relay sockets, never the default's — or replies to it land on the default's socket and the
  // relay sees two selves on one connection (2026-10-10).
  // A contact filed under a persona talks to THAT persona: the contact channel sends as it (`selfFor`) and the pair roster
  // founds the persona's pair circle with them (`selfWebidOf`). A shell without them would answer every persona's contact
  // as the default — the very link a persona exists to prevent (2026-10-12).
  { id: 'circle-address-per-self', pattern: /relaysOf:\s*\(cid\)\s*=>\s*agent\.relaysFor/, why: 'a persona\'s circle traffic crosses the wire on the persona\'s own socket, from every shell' },
  { id: 'contact-self-per-persona', pattern: /selfFor:\s*\(peerAddr\)\s*=>\s*agent\.contactSelf/, why: 'a contact filed under a persona hears from that persona, never the default, from every shell' },
  { id: 'pair-roster-per-persona', pattern: /selfWebidOf:\s*\(personaId\)\s*=>\s*agent\.personaWebid/, why: 'a persona\'s contact gets the persona\'s own pair circle, from every shell' },
  // A CIRCLE'S APPS ARE READ ONCE: `circleAppsNarrowing` / `circleAppsOn` (circleCatalogueScope.js): unset `policy.apps` is
  // every circle app, an explicit empty list is none; the shells read [] differently (circleAppsReadOnce.test.js holds copies out).
  { id: 'circle-apps-one-reading', shells: ['web', 'mobile'], pattern: /circleAppsNarrowing\(|circleAppsOn\(/, why: 'a shell that reads policy.apps by hand reads an empty list differently from the other shell' },
  // A PERSON'S WRITE IN A CIRCLE ASKS THAT CIRCLE (L1042): the agent decides at the outer waist; a shell hands in only
  // the stores it alone has. The box hands none until the box row (L1050): one circle's rule at every door is Frits's call.
  { id: 'circle-capability-inputs', pattern: /circleCapabilityInputs:/, shells: ['web', 'mobile'], why: 'a write a circle switched off must be refused when tapped, as when typed: the waist reads the circle\'s policy through this reader' },
  // A CONVERSATION CARD'S FILE (a PDF, a song) this device does not hold is asked of the message's author the same way:
  // web's card View and the phone's card open through the shared read (src/v2/circleFileView.js), which asks.
  { id: 'circle-card-file-asks', pattern: /openCircleCardLine\(|readCircleCardFile\(/, shells: ['web', 'mobile'], why: "a member taps a PDF or song posted over the fan's cap and hears it is not here: nobody asks the poster" },
  // THE BOX AND THE "+": every `plus-*` seam names web and the phone only. The box (the always-on household device) does
  // not compose the person's own "+": a declared exception until after the alpha (docs/catalogue/assistant.md,
  // "Decided, not built"); its Telegram door runs the same engine over the household's things.
  // THE "+" IS ONE KEPT CONVERSATION: each read of its line is one exchange in the person's own thread (`exchange` on
  // `createPlusThread`: the line heard, the read run, what it answered kept as the bot's own turn entries). A shell that
  // records the turns any other way says different things in its thread. The box has no "+" sheet: its door already
  // keeps the same turns through `botThreads` (the Telegram thread), so it is not a shell of this seam.
  // (since the shared "+" door, the door keeps each exchange in the conversation of the self it is read as: a shell composes
  // the door with the device's bot threads)
  // THE "+" SAYS WHICH ROUTE ANSWERS (`plusRouteLine` over `ownRouteOf`): the line at the top of the conversation,
  // confidential only when the route guard accepts a confidential preset. A shell that words it itself, or leaves it
  // out, says something else about where the person's words go. The box's door has its own route line.
  // A CIRCLE'S CHAT FOLLOWS THE ROUTE: the shell names the route its model answers by (`circleRoutesOf`), and the engine keeps
  // other people's words here where somebody outside can read it. A shell that names none sends them. The box's
  // Telegram door names the route its model came with (`buildAssistantLlm`'s `route`, confidential and checked there).
  { id: 'circle-chat-route', pattern: /createAssistantEngine\(\{[\s\S]{0,1600}?\broute: \(\) =>[\s\S]{0,200}?\bembedRoute: \(\) =>/, why: 'a circle\'s items and other people\'s messages do not go to a company\'s model unless the person sends them for one question' },
  // SEARCH BY MEANING FOLLOWS THE ROUTE TOO: the embedder for a circle's items and for folio's notes comes from the shared
  // `resolveCircleEmbedder`, which gives none on a route somebody outside can read; a shell that does not name the route
  // gets none at all. The box searches by words only (it builds no embedder).
  { id: 'circle-chat-send-once', pattern: /sendOnceLine\([\s\S]{0,260}?\.sendOnce\b/, shells: ['web', 'mobile'], why: 'the offer to send them for one question does something when tapped' },
  { id: 'plus-asks-before-sensitive', pattern: /createPlusDoor\(\{[^}]*ownRoute:/, shells: ['web', 'mobile'], why: 'the "+" asks before text that looks like a bank account or a phone number goes to a company\'s model' },
  { id: 'plus-card-door', pattern: /plusCardDoor\(/, shells: ['web', 'mobile'], why: 'the yes to a card a model\'s line made goes to the waist with the ops that line was offered; without them the waist refuses it (deny by default)' },
  { id: 'plus-card-rows', pattern: /plusCardRows\(/, shells: ['web', 'mobile'], why: 'a "+" card shows each value its yes runs with, in the op\'s own words; a shell that paints only the question asks a yes to values the person never saw' },
  { id: 'plus-kept-thread', pattern: /createPlusDoor\(\{[^}]*threads:/, shells: ['web', 'mobile'], why: 'the "+" opens on the person\'s kept conversation; each read is one shared exchange that keeps the line and the answer' },
  { id: 'plus-reply-quote', pattern: /replyRows: \{ circle: \(id\) => circleReplyRows\(/, shells: ['web', 'mobile'], why: 'the reply to a line passed on is shown as a quote read from its own thread, on both shells; the box has no "+" sheet' },
  { id: 'plus-route-line', pattern: /plusRouteLine\(/, shells: ['web', 'mobile'], why: 'the "+" names the route that answers and whether it is confidential' },
  { id: 'plus-send-answer', pattern: /plusDoorNow\(\)\.answerSend\(/, shells: ['web', 'mobile'], why: 'the answer on that question goes back through the shared door, which covers only what the card showed' },
  { id: 'plus-sent-unasked-row', pattern: /p\.sentUnasked/, shells: ['web', 'mobile'], why: 'what a person ticked "do not ask again" for is listed and taken off, on both shells' },
  { id: 'search-by-meaning-route', pattern: /resolveCircleEmbedder\(\{[\s\S]{0,300}?\broute: /, shells: ['web', 'mobile'], why: 'search by meaning hands its model every item of the circle; on a company\'s route it would read other people\'s words' },
  // The collect window is for a chat app (the box's Telegram door, where quick lines arrive as separate messages).
  // A circle composer passes 0: a person types one line on purpose there, and a wait on every reply reads as slow.
  { id: 'circle-composer-does-not-collect', pattern: /collectMs:\s*0\b/,   shells: ['web', 'mobile'], why: 'a circle composer does not wait for more lines before the bot answers' },
  { id: 'contact-channel',       pattern: /createContactThreadChannel\(/,        why: 'direct messages: durable threads, the person seal, the own-devices carry' },
  // THE WAKE SWITCH SHOWS WHAT THIS BUILD CAN: on by default (decisions 2026-07-31), so a phone build without push must
  // show it off and greyed (wakeSwitchShown + pushBuilt into the route), never on while nothing can wake the phone. The
  // web has no push path (canWakePush: false) and the box no switch.
  // the circle composer's "+ → File" (the entry declaring via: 'media'): sealed into the circle's media by the one shared
  // step; a shell that sends it through the waist instead makes an unsealed folio card (the box has no composer)
  { id: 'circle-file-is-sealed', shells: ['web', 'mobile'], pattern: /circleFileMessage\(/, why: 'without it a file added in a circle becomes an unsealed folio card instead of the circle\'s own sealed picture' },
  // A TAP ON A CIRCLE FILE this device missed asks the member who posted it, and shows the picture when it comes; the
  // decision is shared (src/v2/circleFileView.js). A shell that opened the gateway itself would leave the thumbnail
  // saying it fetches while nothing is asked. The box paints no files.
  // THE CONFIRM QUESTION is the shared window (src/v2/uiParts.js): web paints it with renderConfirmDialog (paintWindow),
  // the phone mounts ConfirmWindowHost (PartWindow) once; both close the four declared ways, each a cancel, and decide a
  // swipe with the shared swipeCloses. A shell on the system's own alert asks in other colours with a Cancel button.
  // The box asks nobody.
  { id: 'circle-file-view', pattern: /viewCircleFile\(/, shells: ['web', 'mobile'], why: "a member who missed a file's bytes taps it and gets the thumbnail forever: nobody asks the poster" },
  { id: 'confirm-in-window', pattern: /renderConfirmDialog\(|<ConfirmWindowHost\b/, shells: ['web', 'mobile'], why: "a confirm question in the system's alert on one shell and in the app's window on the other" },
  // A CIRCLE FILE'S BYTES reach the members through the fan bucket each painting shell hands its circle media composition
  // (src/v2/circleMediaFan.js); the members keep them through the door the inbound wiring builds over the same store. A
  // shell that kept the session bucket would post pointers whose bytes never leave it. The box posts no file and paints
  // none, so it composes no fan bucket; it KEEPS files (the seam below).
  { id: 'circle-files-fan', pattern: /createFanMediaBucket\(/, shells: ['web', 'mobile'], why: "a file posted in a circle shows its thumbnail to the members and never opens for them: the bytes stayed on the poster's device" },
  // A CIRCLE'S FILES ARE KEPT, AND A MEMBER WHO MISSED ONE IS ANSWERED, by every shell (circleMediaDoors in
  // src/v2/circleMediaFan.js): web and mobile hand the shared inbound wiring their circle files (`circleMedia: { blobs }`;
  // the wiring adds the doors only then, circleMediaFan.test.js), the box hands the same wiring its own store. The box is
  // the device that is on while the poster is away (Frits 2026-12-23), so it holds for those away.
  { id: 'circle-files-keep', pattern: /circleMedia: (?:\{ blobs: (?:circleMediaBlobs|boxCircleFiles)(?:, keepsOverCap: true)? \}|circleMediaBlobs \? \{ blobs: circleMediaBlobs \})/, shells: ['web', 'mobile', 'box'], why: "a member who was away asks for a file while the poster is away too, and the box that was on all along has nothing to give" },
  // Siblings follow a circle (L109, 2026-09-21): a circle founded or joined on one device reaches the others. A shell
  // that hands no consume in hears the carry and joins nothing; one that never asks misses what happened while it was off.
  { id: 'circle-follow-consume', pattern: /circleFollowSync\??\.setConsume\(/, shells: ['web', 'mobile', 'box', 'harness'],   why: 'a circle a sibling founded or joined: this device joins it by the enrol consume\'s per-circle step, composed with the shell\'s seams' },
  { id: 'circle-follow-request', pattern: /circleFollowSync\??\.requestFromSiblings/, why: 'the circles the siblings are in that this device is not — asked at connect' },
  // NEARBY THE FIRST TIME SAYS WHAT IT IS FOR: the first open on a device paints the introduction's own Nearby words under
  // the title, from the shared `nearbyFirstOpenIntro` (src/v2/introDeck.js) over the first-run flag; a shell that skips it
  // leaves a first user with no idea what Nearby can do. The box paints no Nearby.
  { id: 'circle-head-back-shared', shells: ['web', 'mobile'], pattern: /circleHeadBack\(t/, why: 'without it the circle\'s back link says a word of the shell\'s own, not the tab it returns to' },
  { id: 'circle-inner-back-names-circle', shells: ['web', 'mobile'], pattern: /backToCircle\(/, why: 'without it a screen inside a circle (settings, decisions, files) says "circles" while it returns to the circle' },
  { id: 'circle-long-press-menu-shared-rows', shells: ['web', 'mobile'], pattern: /tileMenuRows\(/, why: 'without it a circle\'s long-press menu lists rows of the shell\'s own, and one shell misses Invite or Put away' },
  { id: 'circle-more-menu-shared-rows', shells: ['web', 'mobile'], pattern: /moreMenuRows\(circleActions/, why: 'without it the "⋯" reads the projected actions its own way, and a greyed row loses the line that says why' },
  { id: 'circles-add-window-declared', shells: ['web', 'mobile'], pattern: /addWindowFor\(basisManifest, 'circles'\)/, why: 'without it the Circles "+ Add" holds rows of the shell\'s own, and "Make a circle" or "I have an invitation" goes missing on one shell' },
  { id: 'composer-plus-menu-shared-rows', shells: ['web', 'mobile'], pattern: /attachMenuRows\(/, why: 'without it the composer\'s "+" decides on its own which rows get "Pin to +"' },
  { id: 'contact-circle-head-shared', shells: ['web', 'mobile'], pattern: /circleViewHead\(/, why: 'without it the help bot, a contact, opens as a circle page ("‹ Circles", circle tabs, the circle "⋯") and its back goes to the circle list' },
  { id: 'lists-add-window-declared', shells: ['web', 'mobile'], pattern: /addWindowFor\(basisManifest, 'contacts'\)/, why: 'without it the Contacts "+ Add" is a window (or a bar) of the shell\'s own, and the two shells offer different ways in' },
  { id: 'nearby-first-open-intro', shells: ['web', 'mobile'], pattern: /nearbyFirstOpenIntro\(\{ seen \}\)/, why: 'without it a first user opens Nearby on one shell with no word of what it finds, what others see and what it needs' },
  // a message to the circle from the "+" ("stuur een bericht naar de kring: …"): the card's yes is the `passLine` op, and the
  // shell gives the agent the two sends it may use: a circle line's (the composer's own two steps) and a contact turn's.
  // The box has no "+", so nobody there can press the card: it gives none, and the op answers that it has no way to send.
  { id: 'circle-line-append', pattern: /appendCircleLine\(/, shells: ['web', 'mobile'], why: 'a typed line of the person is appended the way the "+" message is (one entry shape); a shell that builds it inline drifts from the send' },
  { id: 'circle-line-fan', pattern: /fanCircleLine\(/, shells: ['web', 'mobile'], why: 'a line shared with the circle fans as its signed statement through the one fan of a circle line; a shell that fans a second way drifts' },
  { id: 'plus-line-passed-on', pattern: /passLineBy\?\.\(\{/, shells: ['web', 'mobile'], why: 'the "+" card for a message runs an op whose sends the shell gives; a shell that gives none shows the card and sends nothing' },
  { id: 'plus-line-to-a-contact', pattern: /sendContactLine\(/, shells: ['web', 'mobile'], why: 'a line to a person or a bot goes by the address and the filter their thread uses; a shell that sends it another way can skip the filter' },
  { id: 'plus-message-one-send', pattern: /sendCircleLine\(/, shells: ['web', 'mobile'], why: 'a message from the "+" must go the way a typed line goes (appended as the person, its signed statement fanned); a shell without it shows the card and sends nothing, or sends a second way' },
  // A SEAL WAITS FOR THE KEY REFRESH THAT RUNS: a shell's circle strategy is told the refresh of its key store from the
  // lane that runs now (`keyRefreshInFlight`), and a seal waits for it (bounded) before it picks the version. The box seals
  // no circle content (a board write into a sealed circle is refused there) and keeps no circle key store.
  { id: 'circle-lists-over-agent', pattern: /circleListsOverAgent\(\(\) => /, shells: ['web', 'mobile'], why: 'a share made before the boot\'s reopen reached the target circle (or after it failed) wrote into a store with no sync running, and stayed on the device' },
  { id: 'seal-waits-for-key-refresh', pattern: /refreshInFlight: \(\) => keyRefreshInFlight\(\{ store: circleKeyEventStore/, shells: ['web', 'mobile'], why: 'a post made after a removal, while the rotation was in the lane but not yet in the key store, was sealed under the version the removed member holds' },
  // THE CIRCLE MEMBRANE: a circle the person silenced (the `chatOff` override) drops that circle's traffic on arrival.
  // The override is this DEVICE's choice, sealed in its own storage and written only from a screen; it never travels
  // to a sibling. The box has no screen and no such store, so a membrane there would read nothing and drop nothing:
  // enforcement in name only. The box is exempt. Its contact block bites already: both
  // contact-channel handlers run behind `blockedFirst(messageRequests.isBlocked)` in device-runner.mjs.
  { id: 'circle-membrane', pattern: /makeCircleMembraneOpts\(/, shells: ['web', 'mobile', 'box'], why: 'without it a silenced circle\'s messages still arrive: the toggle writes an override nothing on the receive path reads' },
  // …and the circle's `agents` policy rides along on the shells that hold one (the box holds none, and says so there)
  { id: 'circle-membrane-policy', pattern: /makeCircleMembraneOpts\(\{[^}]*policyStore/, shells: ['web', 'mobile'], why: 'a circle set to "no agents" still let a bot\'s messages through to a member: the agent gate had no policy to read' },
  // Read-then-act in a circle's chat: the engine looks at a read the model picked and acts on it. The box's runner
  // composes its own look; web and mobile compose the shared one over their gated call (found missing 2026-09-29).
  { id: 'circle-peek', pattern: /createPeek\(/, shells: ['web', 'mobile'], why: 'a circle bot acts on "haal de melk eraf" instead of showing the list' },
  // WHICH RELAY EACH CIRCLE RIDES, handed to the agent: it scopes a circle's sends AND, after a restart, reopens each
  // persona's own socket at its circles' points. Web and mobile passed it; the box did not, so a box holding a persona's
  // circle would be silent there after a restart (found 2026-11-13 with the phone's personas walk; Fable's review).
  { id: 'circle-points-for', pattern: /circlePointsFor: \(/, why: 'without it a persona\'s circle has no socket of its own after a restart: its lines wait and nothing addressed to it arrives' },
  // The restore-finish flow opens after a RESTORE, never after an add-a-device from an offer (2026-09-24): both
  // painting shells ask the one rule, and paint the one outcome. The box has no screen to paint it on.
  { id: 'circle-presence',       pattern: /registerCirclePresence/,              why: 'per-circle addresses on the relay and the announce — the three acts every device performs on connect' },
  { id: 'flow-working-line', pattern: /flowWorkingKey\(/, shells: ['web', 'mobile'], why: 'a retire with nobody online asks for up to two minutes: a screen that only says Working… reads as stuck, and the person closes it. The box paints no flow.' },
  { id: 'grants-catchup',        pattern: /grantsCatchUp|startQueueSiblings\(/,                       why: 'the grants lane: what my devices may do' },
  { id: 'known-peers-catchup',   pattern: /knownPeersSync|startQueueSiblings\(/,                      why: 'who the person knows, on every device: bindings and the contact book' },
  { id: 'pair-roster-admits',    pattern: /onAdmitted/,                          why: 'the founder promotes the joiner and announces — the redeem handler\'s hook' },
  { id: 'person-key-catchup',    pattern: /personKeySync|startQueueSiblings\(/,                       why: 'the person key and its chain, on every device' },
  { id: 'presence-one-round-at-a-time', pattern: /createPresenceRounds\(/,        why: 'asks for presence come in bursts (every load of the circle list): side by side they kept a phone busy for seconds after a join' },
  { id: 'primary-device-request', pattern: /primaryDevice\??\.requestFromSiblings|startQueueSiblings\(/, why: 'which device is the primary contact address — asked of the siblings at boot, so a claim made elsewhere reaches here' },
  { id: 'profile-facts-catchup', pattern: /profileFactsSync|startQueueSiblings\(/,                    why: "a profile's properties and disclosure, the same on every device holding that self" },
  { id: 'restore-finish-applies', pattern: /restoreFinishApplies\(/, shells: ['web', 'mobile'], why: 'an enrol from an offer is not a restore — "your circles are not here" would tell a person adding a device that their circles are gone' },
  // A CIRCLE BOT'S RESOLVED COMMAND GOES THROUGH ONE ROUTE (`createReadyDispatch`, src/v2/readyDispatch.js): the
  // follow-up, the form, the confirm and the refusal, with the door the command came by held by what waits for the
  // person. The box has no circle bot form of its own (its runner holds its pending form with the door).
  { id: 'circle-ready-dispatch', pattern: /createReadyDispatch\(\{/, shells: ['web', 'mobile'], why: 'a model\'s pick answered later (a form, a "which one?", a yes) still runs through the model\'s door, so the waist judges it against what its line was offered' },
  // A SCREEN'S DATA IS A HEAD: Vandaag's blocks kept current by the circles' changes and the event log (`screenHead.js`),
  // so a tab landing on a fresh head reads nothing. A shell that materialized per landing paid the whole read every time
  // (a phone: calendar.listEvents ×6 + tasks.listOpen ×3 per Vandaag landing). The box paints no screen.
  // A CHANGE HANDED TO THE MAIN DEVICE IS SAID AS SUCH. A device that is not the person's main device does not sign a
  // role change itself; "is now an admin" would be said before it is true. And what waits over a day, or was given up on,
  // is said on every shell — the box at startup, having no screen.
  // A RE-KEY MOVES THE PERSON'S CIRCLE ADDRESSES: the revoke ceremony switches to the next circle root and waits while
  // the host registers the new addresses on its relays — a shell that does not is unreachable at them.
  { id: 'circle-root-moved-reregisters', pattern: /onCircleRootMoved\?\.\(/, why: 'after a re-key the person is unreachable at the new circle addresses' },
  // CIRCLES AND CONTACTS ARE ONE KIND OF LIST: one row (face, name, one line, the unread count) decided once in
  // `listRows.js`, and one name filter in the same header. A shell that paints its own row lets the two lists drift
  // apart again (the phone chose a circle's line in the shell, differently from the web).
  { id: 'circle-row-shared', pattern: /circleRowView\(/, shells: ['web', 'mobile'], why: 'a circle row painted from the shell\'s own choice of line drifts from the other shell and from the contact row' },
  { id: 'contact-row-shared', pattern: /contactRowView\(/, shells: ['web', 'mobile'], why: 'a contact row painted from the shell\'s own choice of name and line drifts from the other shell and from the circle row' },
  { id: 'list-name-filter', pattern: /applyNameFilter\(|filterByName\(/, shells: ['web', 'mobile'], why: 'a person must find a circle and a contact by typing part of its name on every screen that lists them' },
  // THE ADMIN'S PER-ACT MATRIX WRITES ONLY WHAT THE ADMIN CHANGED: `capabilityTemplatePatch` sets the changed field over the
  // template's own entry; a shell that writes the resolved row makes the default freedom an explicit 'required'.
  { id: 'circle-settings-capability-writes-change', shells: ['web', 'mobile'], pattern: /capabilityTemplatePatch\(/, why: 'a toggle of an act\'s switch would end a member\'s held opt-out of that act, though the admin never set its freedom' },
  // A CIRCLE'S SETTINGS PAGE IS ORDERED ONCE: both pages paint the groups of `circleSettingsPage` (circleSettingsLayout.js) and
  // hold no section order of their own. No box page.
  { id: 'circle-settings-layout', shells: ['web', 'mobile'], pattern: /circleSettingsPage\(/, why: 'without it a shell orders the circle settings by hand, and a setting stands in view on one shell and behind Advanced on the other' },
  // …laid out by the shared `circleOwnParts`: the capability rows folded per app, closed, a privacy floor outside them
  { id: 'circle-settings-own-folds', shells: ['web', 'mobile'], pattern: /circleOwnParts\(/, why: 'without it one page lists every capability of every app in one long run' },
  // A CIRCLE'S SETTINGS CARRY THE PERSON'S OWN PART: both pages paint `circleOwnRows` ("Tasks → My things", which the claim
  // mirror and "On your list" read) and save a row at once with `circleOwnPatch`. No box page.
  { id: 'circle-settings-own-rows', shells: ['web', 'mobile'], pattern: /circleOwnRows\(/, why: 'without it the switch the claim mirror reads is on a screen no one can open (its menu row is hidden)' },
  // "TASKS → MY THINGS" IS THE ONE SHARED MIRROR: a task claimed with a circle's switch on is copied into the person's
  // own personal list by the agent (`useClaimMirror`, claimMirror.js), and the circle's "On your list" block reads it back
  // (`onYourList`); a shell that writes its own copy puts it in a store the other shell never reads (both wrote into the
  // tasks engine's old default circle). The box has no switch and paints no block.
  { id: 'circle-settings-search-shared', shells: ['web', 'mobile'], pattern: /circleSettingsSearch\(basisManifest, /, why: 'without it the search inside a circle\'s settings finds controls of the shell\'s own, not the declared ones' },
  { id: 'claim-mirror-own-list', shells: ['web', 'mobile'], pattern: /useClaimMirror(\?\.)?\(/, why: 'without it a claim with "Tasks → My things" on is copied nowhere, or into a store of the shell\'s own' },
  { id: 'on-your-list-read', shells: ['web', 'mobile'], pattern: /\.onYourList\(/, why: 'without it one shell\'s circle never shows what the person claimed there' },
  { id: 'relay-code-box-env', shells: ['box'], pattern: /ONDERLING_RELAY_CODE/, why: 'without it a box on a relay with a tester code is refused at every start' },
  { id: 'relay-refusal-said', shells: ['web', 'mobile'], pattern: /relayRefusalSince\(/, why: 'without it one shell says "nothing answered" where the relay said why it refused' },
  { id: 'settings-home-declared-bands', shells: ['web', 'mobile'], pattern: /settingsHomeBands\(basisManifest, act\)/, why: 'without it one shell\'s settings home lists rows or labels of its own, and a group or Advanced shows on one shell only' },
  { id: 'settings-search-shared', shells: ['web', 'mobile'], pattern: /\bsettingsSearch\(basisManifest, /, why: 'without it one shell\'s "Find a setting" searches rows of its own, and a setting is found on one shell only' },
  // Opbergen (Frits 2026-09-24): a circle out of sight is one fact on every painting shell — the launcher folds it and its
  // menu sets it through the agent's one act. The box paints no launcher; the carry itself is in the shared agent.
  { id: 'circle-sight', pattern: /setCircleSight/, shells: ['web', 'mobile'], why: 'a circle put away on one device is out of sight on every device — a shell without the fold would show it anyway' },
  // HOW COARSE A CIRCLE MAY SEE A FACT IS SAID IN WORDS: the fact's own page says it through the shared `coarsenessLine`
  // ("district, municipality, region or hidden"); a shell of its own brings back "ladder: …" and ∅. No box editor.
  { id: 'coarseness-in-words', shells: ['web', 'mobile'], pattern: /coarsenessLine\(p\.ladder, t/, why: 'without it a fact\'s page says how coarse a circle sees it with a ladder and ∅, words a person was not taught' },
  { id: 'persona-editor-cards', shells: ['web', 'mobile'], pattern: /PERSONA_EDITOR_CARDS\b/, why: 'without it one shell orders or groups the editor\'s cards its own way' },
  { id: 'your-name-shared-save', shells: ['web', 'mobile'], pattern: /saveYourName\(/, why: 'without it one shell writes the two names by hand, and the card\'s name and the name in circles drift apart' },
  // …and every composer says it while it lasts (Fable, 2026-11-06: the composer is where a message would vanish): the
  // host hands the circle and the contact composer the same predicate.
  { id: 'composer-knows-no-relay', pattern: /noRelay(=\{|:\s*)!_?relayKnown/, shells: ['web', 'mobile'], why: 'a message typed with no connection point waits, and the composer the person types in would not say so' },
  // A CONNECTION'S ACTS FOLLOW THE CIRCLES TICKED: the pairing form greys an act the circles ticked leave off, with its
  // reason (`connectionOpOff`), and grants only the acts left on (`connectionGrantableOps`), as the person's own device
  // refuses them at its door (`connectionCircleHold.js`). The box has no pairing form.
  { id: 'connection-acts-follow-circles', pattern: /connectionGrantableOps\(/, shells: ['web', 'mobile'], why: 'without it the form offers an act the door refuses, and a person ticks Family believing the program can do nothing in their other circles while the form says nothing of the hold' },
  { id: 'connection-self-choice', pattern: /connectionSelfChoice\(/, shells: ['web', 'mobile'], why: 'without it a device holding two selves cannot pair a screen at all (the grant is refused self-required) or pairs it as the wrong self' },
  // A CONNECTED PROGRAM'S CARD IS ANSWERED IN THE OWN "+": an act above the ceiling the person gave a program waits as a
  // card in the "+" thread (src/v2/connectionYes.js); both sheets paint its Yes / No by `heldCardOpen` and answer it
  // through `heldCardAnswer`. The box paints no "+".
  { id: 'connection-yes-card-answered', shells: ['web', 'mobile'], pattern: /heldCardAnswer\(held/, why: 'without it a tap on the card answers nothing, and the program waits until the request expires' },
  { id: 'connection-yes-card-painted', shells: ['web', 'mobile'], pattern: /heldCardOpen\(turn/, why: 'without it a program\'s held act waits as words in the thread, with no way to say yes or no' },
  { id: 'report-reaches-asked', shells: ['web', 'mobile'], pattern: /reports\.reaches\(/, why: 'a report only the member reported could read (the circle\'s only admin) is written and then not sent, and only the act strip says why; the box files no report' },
  // A FILE SENT FROM A CONTACT THREAD SHOWS IN IT. The thread's "+" runs send-file, which answers in the slash door's words
  // (the contact's key in them); the shared settle step keeps the sent file on our side of the thread and says only what
  // the bubble cannot. A walk on the test phone (2026-11-06) sent a file, saw the key in an alert and no bubble.
  { id: 'contact-attach-settles', pattern: /settleContactAttach\(/, shells: ['web', 'mobile'], why: 'a file sent from a contact thread is missing from the sender\'s own thread, and the op\'s slash words put the contact\'s key on screen' },
  { id: 'own-spine-outbox-said', pattern: /'ownSpineOutbox'/, why: 'a change that waited days for the main device, or was dropped, would be said nowhere' },
  { id: 'role-change-forwarded-words', pattern: /roleChangeNoticeWords\(/, shells: ['web', 'mobile'], why: 'a forwarded role change read as done before the main device signed it' },
  { id: 'vandaag-head', pattern: /createScreenHead\(/, shells: ['web', 'mobile'], why: 'Vandaag read again on every tab landing, though nothing had changed' },
  // Hiding a contact (L106) is on every device: the box must know who is hidden (it never carries a hidden row
  // back as shown) and must unhide when they write, or the laptop and the phone would disagree with it.
  { id: 'contact-channel-hidden',   pattern: /isHidden:/,                        why: 'a hidden contact who writes again comes back — the shell tells the channel who is hidden…' },
  { id: 'contact-channel-returned', pattern: /onReturned:/,                      why: '…and what to do when one of them lands a turn: unhide the row (and, where there is a screen, mark the thread)' },
  // A ROW is a view: only the shells that paint Contacten compose it. The box stores the thread and carries it; the
  // row appears on each painting device when the carried turn lands there. Scoped on purpose, and said here so
  // the scoping is reviewed, not assumed.
  { id: 'contact-channel-keys-by-identity', pattern: /identityOf:\s*\(addr\)/,  why: 'a thread is keyed by the person, whatever address the message came from (2026-09-19: the box keyed by the wire address)' },
  { id: 'contact-channel-notes-the-sender', pattern: /notePeer:/,               shells: ['web', 'mobile'], why: 'whoever writes to me becomes a row in Contacten — direct or carried (2026-09-18: a carried turn with no row)' },
  // The first message carries the sender's card (2026-09-21): a device that does not hand its card in leaves the
  // other side a nameless row; one that does not take a card in never names the people who write to it.
  { id: 'contact-channel-my-card',   pattern: /myCard:/,                          why: 'the first message to a contact carries my card — name, handle, where to write back, the person key' },
  // A first message from someone the person did not choose is a REQUEST (Frits 2026-11-12): the channel decides at its
  // door, before the card, the pair roster or the thread see the turn. A shell without it lets a stranger's first turn
  // write a contact row and a pair circle (measured), which the receipt and the person key's allowlist then trust.
  // The agent switches it off on a function profile, whose own door decides.
  // …and the other doors into a contact thread (a file, a threaded answer to a post) keep nothing from such a sender:
  // they ask the channel's `knownSender`. Mobile builds both doors in the SHARED inbound wiring (src/v2/inboundWiring.js,
  // which asks the channel itself), so it has them by construction; web composes the same table. The box has no file
  // door; its threaded answer asks the channel (and, on a function profile, the inbox's admission) since 2026-12-04.
  { id: 'contact-channel-offering-asks', pattern: /offeringAsks:.*agent\.offeringAsks/, why: 'a question about what the person offers never reaches their list on one shell, and their answer never leaves it' },
  { id: 'contact-channel-on-card',   pattern: /onCard:/,                          why: 'a card that arrives with a message (naming its sender) goes into the book; the book carry names them on every device' },
  { id: 'contact-channel-requests', pattern: /messageRequests:\s*agent\.messageRequests/, why: 'a stranger\'s first message is held as a request, never a contact, on every shell' },
  { id: 'contact-doors-ask-known', pattern: /isKnownSender:\s*\(contactId, fromAddr, to\)|buildInboundWiring\(/, shells: ['web', 'box'], why: 'a file or a threaded turn from someone the person did not choose is not kept, on every painting shell' },
  { id: 'pair-roster',           pattern: /createPairRoster\(/,                 why: 'the hidden two-member circle every written-to contact gets; DMs ride it (L105)' },
  { id: 'pair-roster-create-landed', pattern: /createLanded:\s*\(cid\)\s*=>\s*agent\.circleCreateLanded/, shells: ['web', 'mobile', 'box', 'harness'], why: 'a device that is not its person\'s point founds a pair circle through the point: without the wait its invite is refused admin-only and the contact who only asked never joins' },
  { id: 'pair-roster-lens',      pattern: /shareRelease:/,                      why: 'the founder says on a new pair circle what THIS contact\'s persona discloses — which persona a contact sees you as (the lens, persona step 3)' },
  { id: 'pair-roster-own-selves', pattern: /ownAddresses:\s*\(\)\s*=>\s*agent\.ownAddresses/, shells: ['web', 'mobile', 'box', 'harness'], why: 'another of this person\'s selves on a pair roster is me, not a third: without it a pair held as a persona is left when an invite comes for another self' },
  // Deleting a contact (L114) is one relationship act on every painting shell: hide + leave the pair circle, asked first.
  { id: 'contact-delete', pattern: /deleteContact\(/, shells: ['web', 'mobile'], why: 'deleting a contact hides the row AND leaves the pair circle — a shell that only hid would leave the route and its keys running' },
  // What a contact sees of you (L125): the add sheet before a scanned card or link is added, the control on the
  // thread header after. A person picks both; the box has nobody to ask.
  { id: 'contact-lens-asks', pattern: /ContactLens|contactLens\./, shells: ['web', 'mobile'], why: 'a contact added by a person is asked first what they see of you, and it can be changed on their thread' },
  // THE INVITE EXCHANGE on the person key: the send gate's person-key allowlist lets the joiner's request to the invite's
  // address, and the inviter's one answer to a request that proved its code, leave on the person key, from what the redeem
  // code registers with the agent. A shell that builds the redeem without it records 'none' for its joins (and, once the
  // gate enforces, holds them). Mobile's handler comes from the shared inbound wiring; its sender is agentBundle's.
  // A RECEIPT ONLY TO SOMEONE THE PERSON KEPT (Frits 2026-11-11): the contact channel answers a landed turn only when the
  // agent says the sender is a kept contact. A shell that leaves `isKept` out confirms nothing (deny by default), so the
  // seam keeps every shell's receipts alive and every shell's strangers unanswered.
  { id: 'contact-receipt-kept', pattern: /isKept:\s*\(id, to\)\s*=>\s*agent\.isKeptContact\?\.\(id, to\)/, why: 'a delivery receipt answers only a contact kept by the persona written to (`to`), on every shell: without it a contact of one persona gets a receipt from another' },
  { id: 'redeem-invite-exchange', pattern: /inviteExchange:\s*agent\.inviteExchange/, why: 'a join\'s two person-key sends are an allowed case on every shell, registered by the redeem itself' },
  // THE RELAY TRAVELS WITH THE CARD: a device with no relay of its own adopts the point a scanned contact card brings, saved so
  // a restart reconnects to it, and says whose it now uses. Before, it dialled the card's relay only at the first send, unsaid.
  // READ ON ONE DEVICE = READ ON ALL: a shell that paints news (circle tiles, Today, the contact badges) holds the one
  // read set and marks what is opened, so a message read on the phone is not news on the laptop. The box paints none.
  { id: 'contact-scan-adopts-point', pattern: /adoptInheritedPoint\(|contactPointAdopter\(/, shells: ['web', 'mobile'], why: 'a device with no relay scans a card and stays unreachable (until its first send, and again after every restart)' },
  { id: 'read-marks-across-devices', pattern: /createReadMarks\(/, shells: ['web', 'mobile'], why: 'without it a circle or conversation read on one device stays new on every other device of the person' },
  // THE CONTACT THREAD'S SEAL LINE IS NEVER SILENT BEFORE IT IS KNOWN: an empty header is the strong case (sealed to the
  // person), so each shell paints the neutral `contactSealChecking()` until `contactSeal.statusFor` lands. The box paints no thread.
  { id: 'contact-seal-checking-first', pattern: /contactSealChecking\(\)/, shells: ['web', 'mobile'], why: 'until the status read landed the header was empty, which says the messages are sealed to the person before anyone knew' },
  // THE CONTACT HEADER'S STATUS READ HAS A LIMIT (`followContactSeal`): the weaker line once the register's wait is over
  { id: 'contact-seal-read-waits-limited', pattern: /followContactSeal\(\{/, shells: ['web', 'mobile'], why: 'a status read that hung kept "Checking how this is locked…" in the header for good' },
  // The create wizard founds a circle AS a persona (Frits 2026-09-24): the shell hands it the one composition that
  // says a release. A shell that forgets it creates circles where the picker is shown and nothing rides. The box
  // has no create wizard — it joins and holds circles, it does not found them from a form.
  { id: 'create-founds-as-persona', pattern: /shareFounderRelease[:=]/,         shells: ['web', 'mobile'], why: 'the persona picked in the create wizard says what it discloses in the new circle' },
  // WHAT HAPPENED TO A MESSAGE, SAID ON ITS BUBBLE: the outbox reports a held message given up on (`onHoldDropped`), a
  // relay that gave up (`onUndelivered`) and a held message that went out after all (`onHeldSent`); one shared builder
  // turns each into the bubble's state. Without it a given-up message keeps looking fine, and a "waiting" bubble keeps
  // waiting after the message has gone. The box paints no bubbles: it has no delivery map to move.
  { id: 'delivery-outcomes-reach-the-bubble', pattern: /makeGiveUpConsumers\(/, shells: ['web', 'mobile'], why: 'a message given up on, or held and then sent, must change its bubble — else it looks fine, or waits for ever' },
  // A person's device runs its OWN planned rows (their week on Saturday) while the app is in front: one host tick, its
  // timer the foreground cadence. The box keeps its own clock (`host-tick`).
  { id: 'device-push-store', pattern: /pinboardPushPersistDb:/, shells: ['web', 'mobile', 'box'], why: 'push subscriptions survive a restart on the device\'s own sealed store, never in the pinboard store a pod can reach' },
  { id: 'intention-runner', pattern: /createIntentionRunner\(/, shells: ['box'], why: 'what is planned runs once, as its person, through the door' },
  { id: 'own-devices-store', pattern: /createOwnDevicesStore\(|lazyOwnStore\(/, shells: ['web', 'mobile', 'box'], why: 'a host\'s own planned work (and that of the people it is the device for) is durable, sealed, and no circle\'s' },
  { id: 'person-clock', pattern: /createPersonClock\(/, shells: ['web', 'mobile'], why: 'a person\'s own planned rows (their week overview) run on their phone and in their browser while the app is open' },
  // A TYPED TURN TO A CONTACT carries its delivery state as a circle message does (the two-phone walk, rows 9 and 11): the
  // shell follows the send on the shared map (`trackContactTurn`) and hands the channel the receipt sender for turns that
  // land (`setLandedHook`), so the other side's bubble can reach "their app has it". The box paints no bubbles.
  { id: 'dm-bubble-carries-delivery', pattern: /trackContactTurn\(/, shells: ['web', 'mobile'], why: 'a person\'s own DM bubble said nothing — sent? waiting? failed? — while the circle bubble beside it did; the state is on the shared map only when the shell writes it there' },
  // A freshly enrolled device forgets what its THROWAWAY self wrote. Every shell boots unenrolled first, writes
  // content under an identity of its own, and the ceremony then replaces that identity and its content key. The
  // box swept its own named paths from 2026-09-14; web and mobile did not, and nothing failed — which is exactly
  // why this is a seam and not a convention. All three read ONE list now (`src/v2/enrolForgets.js`); a shell
  // supplies only how its storage is reached.
  // THE RESTART STOP: after an op whose result asks for a restart (a phrase restore, an enrolment, a persona paused,
  // removed or received) the running process is the device's former self. The waist refuses its writes by itself; each
  // shell stops as it can (`restartRequired.js`): the phone paints a screen that cannot be dismissed, the web paints the
  // same with a reload, the box exits for its supervisor. The phone walk went on as the old person and lost what was
  // written after (2026-11-27).
  { id: 'enrol-forgets-the-throwaway-self', pattern: /runPendingForget\(/, why: 'a device that keeps a former self\'s content greets it in every circle and warns about rows it cannot open, for ever — read the ceremony\'s note as the FIRST awaited act of boot, before any store is touched' },
  { id: 'restart-required-stop', pattern: /onRestartRequired\??\.?\(/, why: 'a shell that goes on after a restart-required result runs as the device\'s former self: the person sees nothing say why every save is refused, and the box keeps answering as who it was' },
  // An enrolled device is named in the person's own device list by the model this shell reads (the phone's, the
  // browser's): the agent records it as the delegation label when the person typed none. The box names itself 'box'.
  // THE PATTERN NAMES THE SUPPLYING ARROW (`enrolDeviceName: () =>`), not the option name: mobile's bundle passes the
  // option through (`enrolDeviceName: opts.enrolDeviceName`), and a pass-through would satisfy a name-only pattern
  // while no shell supplied a value. The precedent for any seam a bundle forwards.
  { id: 'enrol-names-the-device', pattern: /enrolDeviceName:\s*\(\)\s*=>/, shells: ['web', 'mobile'], why: 'an enrolled device with no typed name reads "another device" on every one of the person\'s other devices' },
  // THE OFFER TO GIVE UP PRIVACY is taken back when its members are reached: each shell makes the offer, so each tells it
  // that an address was learned. The box makes no such offer (its person is not there to answer it).
  { id: 'fallback-offer-looks-again', shells: ['web', 'mobile'], pattern: /addressesLearned[:=]/, why: 'without it the offer to allow the main address stays in the conversation after everybody is reached' },
  // A person's node folds a circle's appointments onto that circle's ONE store (`PERSON_NODE_STORE_OPTS`, beside the box's
  // `HOUSEHOLD_BOT_STORE_OPTS`): without it a person's app reads only its own calendar and never the appointments its
  // circles hold — the household bot's included (B3, 2026-10-05).
  // The address-fallback offer remembers a decline across restarts. Both person shells composed the offer without
  // its memory, so every boot forgot the decline and offered again — one more bubble in the circle's conversation
  // per app start (found 2026-10-08 on a phone). The box makes no offer: a hosted bot has no person to ask.
  { id: 'fallback-offer-memory', pattern: /fallbackOfferStateIo\(/, shells: ['web', 'mobile'], why: 'a declined fallback offer stays declined for its cooldown, not until the next app start' },
  // THE FEEDBACK CONTACT IS CALLED "FEEDBACK": the roster marks the row the build's feedback card names, and nameShown
  // says the locale's word for it; a shell that reads the roster without its card shows the card's name (the maker's
  // device, "Onderling", like the help bot). The box paints no contact names.
  { id: 'feedback-contact-named', shells: ['web', 'mobile'], pattern: /feedbackCard: (?:SEEDED_CONTACT_CARD|FEEDBACK_CARD) \}/, why: 'without the card the roster cannot mark the feedback contact, and it is shown under its card name' },
  // Feedback about the app: the op opens the feedback contact's thread through the shell, prefilled; a shell without the
  // seam answers "not possible here" to /feedback, the "+" and the Instellingen door alike.
  { id: 'feedback-door', pattern: /openFeedback:/, shells: ['web', 'mobile'], why: 'feedback about the app opens the thread to Onderling, prefilled, on every person\'s shell' },
  // A pod-backed circle's read grant names the WebID the joiner's pod session signs in as; the redeem is where the joiner
  // says it. Every shell hands the redeem sender how to read it — the box hands `() => null`, it holds no pod session.
  // The feedback contact is OFFERED at the feedback door, never seeded at boot: a shell hands the shared builtin its
  // confirm, so adding the maker's contact is always the person's own tap (and a removed contact stays removed).
  { id: 'feedback-offer-asks-first', pattern: /confirmFeedbackOffer:/, shells: ['web', 'mobile'], why: 'a feedback door without the confirm cannot add the contact at all — and a shell that seeds instead adds it with no tap' },
  // THE FIRST FRAME (ledger L1051): before the agent is there a shell paints the default start (`firstFrameTab`, Vandaag),
  // so a person on the default never sees the app jump to it seconds later. The phone only: the web paints nothing
  // until its agent is there and opens straight on the start (circleApp's startTabFor); the box has no screen.
  { id: 'first-frame-tab', pattern: /firstFrameTab\(/, shells: ['mobile'], why: 'the app opens on the circles list and jumps to Vandaag seconds later, under the person\'s finger' },
  // Planned work: a host's own typed items (the own-devices store) and the job that runs the due ones as their person.
  // The box first (the Sunday overview of the people it serves); web and mobile join when the calendar's no-circle
  // appointments move into the store and they tick on foreground.
  // The stores write behind a short debounce; a shell that goes away inside it loses the last change. Each shell flushes
  // the waiting saves when it leaves: a page on pagehide/hidden, the app on going to the background, the box on stop.
  { id: 'flush-on-exit', pattern: /flushPendingSaves\(/, why: 'a change made a moment before a reload, a closed tab, a backgrounded app or a restart is still there afterwards' },
  // A HEAD HEARS OF A CIRCLE IT DOES NOT KNOW YET: Vandaag re-reads over the shell's circle list, so a change in a circle
  // that list does not hold (joined on another device, through an offer, made by an op) re-reads the list first
  // (`headCircleWatch.js`). Without it the new circle's items stayed off Vandaag until a reload. The box paints no Vandaag.
  { id: 'head-hears-new-circles', pattern: /watchCircleChanges\(/, shells: ['web', 'mobile'], why: 'a circle that arrives while Vandaag is shown keeps its items off the page until a reload' },
  // The help bot is a contact: its conversation's door is a Contacten row, and the launcher paints no help tile.
  { id: 'help-bot-door', pattern: /tileCircles\(/, shells: ['web', 'mobile'], why: 'the help conversation opens from Contacten on every person\'s shell, never from a second tile' },
  // A host has ONE clock: every timed thing it does is a job on it (lint-host-tick refuses an interval beside it). The box
  // has jobs today; web and mobile join when they have one (they tick on foreground, painting what is planned).
  { id: 'host-tick', pattern: /createHostTick\(/, shells: ['box'], why: 'the box\'s timed work (reminders, the nightly export, the model watch, the key sweep) runs on one clock in a fixed order' },
  // A hosted bot keeps its household's export file (the one format kept readable across versions) on its own disk,
  // one a night, so a snapshot carries it off and /import can read it back. A person's device keeps no such shelf.
  { id: 'household-export-shelf', pattern: /createExportShelf\(/, shells: ['box'], why: 'a hosted bot\'s household survives a wipe, a lost disk and a new version' },
  // THE INBOUND TABLE is built once (src/v2/inboundWiring.js): every check a direct message meets (the block list, who
  // may write, the refusal log) lives in its entries. A painting shell that copies the entries by hand misses the next
  // check added there (the web did until 2026-12-04, the box until 2026-12-25). The box adds only its own doors beside it.
  { id: 'inbound-wiring', pattern: /buildInboundWiring\(/, why: 'a check added to the inbound table (who may write a calendar event, a shared copy, a recipe) reaches one shell and not the others' },
  // THE INVITE'S NKN ADDRESS IS THE AGENT'S ANSWER: the invite sheet hands the agent's `inviteNkn` to the shared builder,
  // which asks it for the admin persona's address and, with no connection point, keeps that persona's NKN on until the
  // invite ends. A shell that computes the address itself, or hands nothing, invites a pure-NKN joiner nobody can reach.
  // A JOIN ROUTES TO THE ADMIN'S ADDRESSES THE INVITE CARRIES: the shell puts them in its peer graph before the redeem.
  // The phone lacked it until 2026-12-04: a phone joining a relay-less admin sent the redeem to a bare key NKN cannot route.
  // THE ROUTER READS THE SHELL'S PEER GRAPH THROUGH THE AGENT: every shell hands its graph (`peerGraph`, a getter) and
  // the agent attaches one view of it to the router. Without it a send leaves for the bare key on every transport, so an
  // admin reachable only over NKN is never reached (the phone and the box handed nothing until 2026-12-04).
  { id: 'invite-admin-addresses', pattern: /populateAdminAddressesFromInvite\(/, shells: ['web', 'mobile'], why: 'a join to an admin reachable only over NKN sends its redeem to an address nobody routes' },
  { id: 'invite-nkn', pattern: /inviteNkn:\s*[A-Za-z_?.]+\.inviteNkn\b/, shells: ['web', 'mobile'], why: 'an invite made with no connection point carries no reachable admin address, and the admin is never told NKN stays on' },
  { id: 'router-peer-graph', pattern: /peerGraph:\s*\(\)\s*=>/, shells: ['web', 'mobile', 'box'], why: 'a send to a peer reachable only over NKN leaves for its key, which NKN cannot route' },
  // THE INVITE'S RELAY AND "NOBODY CAN REACH YOU" FOLLOW THE POINTS (phone walk 2026-12-05): an invite names the relay the
  // circle rides, else the relay the device knows, a point added by hand included (`inviteRelayUrl`); removing the point
  // that is the saved relay setting empties the setting (`removingForgetsRelaySetting`), else the device still "knows" it.
  { id: 'invite-relay', pattern: /inviteRelayUrl\(/, shells: ['web', 'mobile'], why: 'an invite made after a point was added by hand says "no connection point" and keeps NKN on' },
  // AN ITEM WRITTEN WITH NO CONNECTION says it waits (a list row, a task, an entry, a post), and stops saying it when its
  // copy goes out: every painting shell follows the item fan entries into its one delivery map. The box paints no items.
  { id: 'item-delivery-line', pattern: /followItemDelivery\(/, shells: ['web', 'mobile'], why: 'an item written offline looked sent: a list item, task or post said nothing while it waited on the device' },
  // …AND THE TASKS TAB ASKS IT: a tab row is a stream row whose own id (`task-<id>`) is not the item's, so the tab asks the
  // line by `taskRowItem(row)`, the key the follower keeps. Without it a task added offline said nothing on either shell's
  // tasks tab while the same task waited on the device (the phone walk, 2026-12-24).
  // ONE ITEMS TAB: tasks and lists are kinds inside a circle's Items tab. Each shell marks the tab bar through the shared
  // itemsTabTarget (a kind's view sits in Items), opens a tab's view through openTabView (Items opens the kind that was
  // open, else the first) and paints the row of kinds from itemsKindsRow (none with one kind).
  { id: 'items-kinds-row', pattern: /itemsKindsRow\(/, shells: ['web', 'mobile'], why: 'a circle with tasks and lists on reaches only one of them' },
  { id: 'items-tab-holds-kinds', pattern: /itemsTabTarget\(/, shells: ['web', 'mobile'], why: 'a shell that marks the old tasks/lists tab ids shows no tab open while a kind is' },
  { id: 'items-tab-opens-a-kind', pattern: /openTabView\(/, shells: ['web', 'mobile'], why: 'a tap on Items opens nothing, or a different kind on each shell' },
  { id: 'tasks-tab-item-line', pattern: /taskRowItem\(/, shells: ['web', 'mobile'], why: 'a task added offline said nothing on the tasks tab while it waited on the device' },
  // A JOIN WITH NO CONNECTION POINT IS TOLD AT ONCE: the redeem asks `relayMayCome` whether a relay route can still come;
  // a shell that does not pass it waits the whole 40 s for a route a local network can never give.
  { id: 'join-says-no-point-at-once', pattern: /relayPending: relayMayCome\(agent\)/, why: 'without it a join from a device with no connection point waits out the whole wait before saying that one is needed' },
  // …by NAME (pointCarriesLine, called by each painter): the host hands the painter this device's names for its circles
  { id: 'kept-picture', pattern: /keptPictureView\(/, shells: ['web', 'mobile'], why: 'an early read made before the circles are known paints "nothing" over the kept picture and is kept as the next start\'s picture' },
  { id: 'points-carries-names', pattern: /nameOf[:=]\s*\{?\(cid\)\s*=>/, shells: ['web', 'mobile'], why: 'the points screen says which circles a point carries by their ids, a key a person cannot read' },
  // A NEW MEMBER IS NAMED AS THEIR FIRST LINE LANDS: a sender the roster cannot place yet (one this device admitted, a
  // first line ahead of the membership) makes the shell read the roster once more; the box paints no bubbles
  // A SEALED CIRCLE'S PRODUCER WAITS FOR THE KEY PAIR: a page or app that asks for a circle's producer before its agent
  // is up gets none (no stand-in key), and the shell builds it when the agent binds. The box builds no circle producer.
  // THE KEY'S AUDIENCE FOLLOWS THE MEMBERSHIP: after a producer's roster seed and after each membership event the
  // router handles, one audience round on the key owner's device takes out a holder the lane places out. The box builds
  // no circle producer.
  { id: 'key-audience-check', pattern: /runKeyAudienceCheck\(/, shells: ['web', 'mobile'], why: 'a member whose removal was lost would keep the circle key for good: nothing else compares the key file with the membership' },
  // THE KEY DOOR IS ASKED BEFORE THE AGENT (the browser lock): a locked door is opened with the person's secret first,
  // by the shared step, and that same door is handed to the agent. The web only: the phone's key sits in the OS
  // keystore behind the phone's own screen lock, and the box starts unattended, so neither has a lock to ask.
  { id: 'key-door-asked-at-start', pattern: /openKeyDoorAtBoot\(/, shells: ['web'], why: 'a web start that builds the agent without asking a locked door reads no identity, and must never make a new one over the locked person' },
  // THE POD READ-BACK ON OPENING AND ON COMING TO THE FRONT: a pod circle's messages wait on its pod; reading them back
  // only once per start left a device that missed that moment with nothing. The box holds circles by relay catch-up.
  { id: 'lane-asked-before-rotating', pattern: /askFirst: _\w+\?\.askKeyLaneFirst/, shells: ['web', 'mobile'], why: 'a device that missed a key version makes a second key of that version, and whoever lacks the one that is used reads nothing until their next pull' },
  { id: 'pod-read-back', pattern: /createPodReadBack\(/, shells: ['web', 'mobile'], why: 'a device whose one read-back at start found the pod out of reach read none of its pod circles\' messages until the next start' },
  { id: 'producer-asks-key-lane', pattern: /keyLaneOf\(/, shells: ['web', 'mobile'], why: 'an owner restored on a new phone without a pod made a second first key, and a removed member went on reading what the others wrote' },
  { id: 'producer-waits-for-key-pair', pattern: /createProducerKeyWait\(/, shells: ['web', 'mobile'], why: 'a producer built before the agent opened the circle key with a random key nobody wrapped to, and kept it for the page\'s life: the member could not read the shared pod' },
  // (the shared inbound wiring, src/v2/inboundWiring.js, builds the lane table: a shell composing it composes this seam)
  { id: 'lane-table',            pattern: /buildCircleLanes\(|buildInboundWiring\(/,               why: 'the one lane table (governance, membership, keys, tasks, chat, the own-devices handlers) — a shell wires its reactions, never a lane of its own' },
  // THE POD SESSION IS READY (L1263): a mirror that is pod-backed "when you are signed in" (the registry, the settings, the
  // history) attaches through `podSessionReady`, called when a shell's pod session is ready. The phone signs in in place
  // and restores its session after the agent boots; the web restores it before the boot and says the same moment after
  // it. The box composes no pod mirror (no provisionRegistryMedium / provisionSettingsMedium in device-runner).
  // LEAVING A CIRCLE LANDS ON THE CIRCLE LIST: where a leave lands is decided once (`whereLeaveLands`, src/v2/leaveLanding.js),
  // whether it started on the list's tile menu or inside the circle (the own row in the admin panel). The box has no page.
  { id: 'leave-lands-on-circles', pattern: /whereLeaveLands\(/, shells: ['web', 'mobile'], why: 'a leave from inside the circle left the phone on the page of a circle it was no longer in, and the web on its admin panel (walk 2026-12-31)' },
  // AN OPEN LIST VIEW FOLLOWS ITS CIRCLE (the two-phone walk): the Lists view re-reads on the agent's change feed through
  // the one follower, so a list a member made paints without leaving the tab. The box paints no lists.
  { id: 'lists-follow-their-circle', pattern: /followCircleChanges\(/, shells: ['web', 'mobile'], why: 'an open Lists tab said "Nothing yet" while a list from another member had landed, until the tab was left and opened again' },
  // A TASK ON A LIST TAKES SUBTASKS: an add under a task is its subtask, made by the tasks app's own addSubtask op. The box
  // mounts no lists table of its own: the agent's default table (realAgent.js) composes the same seam.
  { id: 'lists-subtask-through-tasks', pattern: /subtaskThroughTasks\(/, shells: ['web', 'mobile'], why: 'without it the "+ add" on a task in the Lists view is refused on that shell, the subtask never made' },
  { id: 'lists-viewer-decides-add-under-a-task', pattern: /createListsViewer\(/, shells: ['web', 'mobile'], why: 'without it a task row in the Lists view offers "+ add" to nobody (or to a person the subtask op then refuses)' },
  // …AND THE LISTS TAB ASKS IT: each entry row asks the line by `listNodeItem(node, circleId)` (the entry's store id in its
  // circle). Without it an entry added offline said nothing on the lists tab while it waited on the device.
  { id: 'lists-tab-item-line', pattern: /listNodeItem\(/, shells: ['web', 'mobile'], why: 'a list entry added offline said nothing on the lists tab while it waited on the device' },
  // THE LOOK AND THE PERSON'S COLOUR: both painting shells resolve the look (Cool · Neutral · Warm, one step warmer in
  // the evening) and the accent from the header avatar's self through the one shared decision; the box paints nothing
  { id: 'look-and-own-colour', shells: ['web', 'mobile'], pattern: /headerColourSeed\(/, why: 'without it a shell paints the standard look in the text colour, whatever the person chose, and its accent is nobody\'s' },
  // HOW THE APP LOOKS IS SET BY ANY DOOR (a control, a command, the "+"): the agent tells the shell, which paints it as
  // the register holds it. The box has no screen of its own, so it has no look and offers no op for one.
  { id: 'look-follows-any-door', shells: ['web', 'mobile'], pattern: /onAppearanceChanged/, why: 'without it a look set from the "+" or a command is stored but not seen until the app opens again' },
  // A CIRCLE MADE HERE IS RECORDED ON ITS RELAY: the agent tells the host after every create (`onCircleMade`), and the
  // host records the circle in its points list (`recordMadeCirclePoints`), as a join records its own from the invite.
  // The box keeps no points list: its `circlePointsFor` answers its one relay for every circle.
  { id: 'made-circle-point', pattern: /onCircleMade:/, shells: ['web', 'mobile'], why: 'a circle made on this device and recorded on no point leaves its founder\'s sends unscoped: a message for a member is then tried on every relay the founder is on' },
  // THE ME PANEL LISTS THE SHARED ROWS: what the persona button opens (the name as the window's title, the availability
  // with "Change", "Name and personas", which personas the app shows, "Your devices", "Share my card") is the shared
  // `mePanelView`; a shell that lists its own drifts in rows, order or words. The box paints no Me panel.
  { id: 'me-panel-shared-rows', shells: ['web', 'mobile'], pattern: /mePanelView\(\{ model/, why: 'without it one shell\'s Me panel lists rows or words of its own, or brings back the devices box' },
  // MIJ IS A HEAD TOO, and it hears the agent registry (a profile's facts are no circle's items): a shell that kept only
  // the circle and log subscriptions would show yesterday's name until the next act.
  { id: 'mij-head-hears-registry', pattern: /onRegistryChanged/, shells: ['web', 'mobile'], why: 'Mij would miss a profile fact changed by a sibling while it is shown' },
  // A card the contact door held waits on the room screen with Accept (Frits 2026-12-04): Accept is the room binding's
  // `acceptCardAtDoor`, which runs the message request's own accept. A shell that paints the row without it strands the card.
  { id: 'nearby-accept-at-door', pattern: /acceptCardAtDoor(\?\.)?\(/, shells: ['web', 'mobile'], why: 'a card held at the door can be accepted from the room screen on one shell and only from Contacten on the other' },
  // THE ANSWER FORM'S TAB: "Answer" on a question in Nearby's Conversation stream opens the composer, which the
  // Questions tab holds; the shell moves to the tab `nearbyTabHolding` names. The phone only: the web answers in a
  // prompt over the screen, and the box has no screen.
  { id: 'nearby-answer-tab', pattern: /nearbyTabHolding\(/, shells: ['mobile'], why: '"Answer" on a question in the Conversation stream opens its form on the other tab, out of sight' },
  // NEARBY'S GEAR MENU: what "Zichtbaar", "Even stil" and "Helemaal uit" write (the level only from none, to the floor;
  // the quiet and radio switches) is decided once (`src/v2/nearbyMenu.js`); a host deciding it itself writes a level
  // over the person's own choice on one shell and not the other.
  { id: 'nearby-here-choose', pattern: /nearbyHereChoose\(/, shells: ['web', 'mobile'], why: 'a menu choice that writes a different level, or the radio, on one shell than on the other' },
  // WHAT THE NEARBY ROOM IS TOLD ABOUT YOU — the face (name · handle · nobody) and "share how to reach me" (the room
  // self's contact card, signed over the room key; a card that arrives goes into the book): decided once
  // (`src/v2/nearbyIdentity.js`). Both person shells carried the same two functions by copy until 2026-10-16. The box has no room.
  { id: 'nearby-identity', pattern: /createNearbyIdentity\(/, shells: ['web', 'mobile'], why: 'the room learns the same face and the same card from every shell, and every shell keeps an arriving card in the book' },
  // and it goes when it has done its work: its close mark and the first-time wizard done repaint the page without it
  { id: 'nearby-intro-goes', shells: ['web', 'mobile'], pattern: /nearbyIntroAfter\([^)]*'close'\)/, why: 'without it the note stays on the page until the person leaves the tab and comes back' },
  // Nearby the first time: what each press of the three-step wizard writes is decided once (`src/v2/nearbyWizard.js`); a
  // host deciding it itself turns "Alleen kijken" into a level, or sends a card the person did not save, on one shell only.
  { id: 'nearby-screen-deps', pattern: /screenDeps\?*\.?\(\)/, shells: ['web', 'mobile'], why: 'the room screen takes leaving and arriving from the room binding; a shell that built it without them left a person who went quiet, chose Nobody or turned the radio off on the others\' lists, or never back on them' },
  { id: 'nearby-wizard-press', pattern: /nearbyWizardPress\(/, shells: ['web', 'mobile'], why: 'a first-time wizard that writes a level, a card or the chat differently on one shell than on the other' },
  { id: 'redeem-names-pod-webid', pattern: /podWebId:\s*\(?/, why: 'a joiner whose redeem names no pod WebID is admitted with a grant no session holds: the pod refuses every read' },
  // NEARBY'S CONVERSATION STREAM AND TAB COUNTS: what the Conversation tab holds in what order (chat lines, question and
  // circle cards by arrival) and how much is new on each tab are decided by shared functions; a painter that sorts or
  // counts by itself drifts from the other shell. Both are painted by Nearby's painter, so the web set includes it.
  { id: 'nearby-stream-by-arrival', pattern: /nearbyStream\(/, shells: ['web', 'mobile'], why: 'a Conversation tab ordered by a painter of its own shows one shell a question where the other shows it elsewhere, or not at all' },
  { id: 'nearby-tab-news', pattern: /nearbyTabNews\(/, shells: ['web', 'mobile'], why: 'a tab count computed in a painter says "3 new" on one shell and nothing on the other' },
  // A KEPT PICTURE STAYS UNTIL THE LIVE STATE IS CAUGHT UP (keptPicture.js): Today's kept day and the circles list's
  // kept picture are painted until the circles were read, and only a caught-up state is kept. The phone replaced its
  // kept day with an early empty read for ten seconds (2026-11-22) and wrote that read back as the next picture.
  // NKN RUNS ONLY WHILE THE PERSON HAS IT ON (decision 2026-12-03, "NKN per persona"): the agent reads the person's
  // sealed choices through the store the shell hands; a shell that hands none runs no NKN at all. The box opens no NKN.
  // A NEWER KEY VERSION DROPS WHAT WAS KEPT: a shell keeps a circle's seal strategy and what it composed from it (the
  // media gateway keeps the strategy's seal). The key store tells when a circle's version goes up; a shell that does
  // not listen goes on sealing media under the version a removed member still holds. The box composes no content
  // strategy (it seals no circle content of its own), so the seam has no meaning there.
  { id: 'newer-key-version-drops-kept-seal', pattern: /circleKeyEventStore\.onNewerVersion\(/, shells: ['web', 'mobile'], why: 'a strategy or a media composition kept from before a rotation seals under the key a removed member or a revoked device still holds' },
  // AN OPEN CIRCLE FOLLOWS ITS POLICY: its tabs, gates and "+" are drawn from the policy read on opening; a change that
  // arrives while it is open (an admin's save elsewhere, a vote decided) is announced by the policy store, and the open
  // circle reads it again. The phone walk saw a Tasks tab come only after leaving the circle (2026-11-27). A view seam.
  { id: 'open-circle-follows-policy', pattern: /onCirclePolicyChange\(/, shells: ['web', 'mobile'], why: 'a settings change that arrives while the circle is open leaves its tabs and gates as they were until the circle is left and opened again' },
  // WHAT IS OVER IS NOT TOLD AS NEWS: the conversation says "A decision opened" only for the ids this read gives it; a
  // shell that does not hand them over says the line for no decision at all. No conversation is painted on the box.
  { id: 'open-decisions', shells: ['web', 'mobile'], pattern: /createOpenDecisions\(/, why: 'without the ids still open a conversation never says that a decision opened' },
  // The person's own store rides between their own devices (signed by the device, sealed to the person); what a
  // sibling wrote while this device was off is asked for on connect — every shell that holds the person's store.
  { id: 'own-store-catch-up', pattern: /ownStoreSync\??\.requestFromSiblings\(|kick\(agent\.ownStoreSync|startQueueSiblings\(/, why: 'an appointment added on the phone while the laptop was off is on the laptop when it comes back' },
  // A JOIN WHOSE ANSWER WAS LOST IS ASKED AGAIN (joinReask.js): the pair roster's late-bound sender keeps the sender's re-ask
  { id: 'pair-join-reasks', pattern: /lateRedeemSender\(/, why: 'a pair circle joined while its admin was away stayed out for good: the wrapper dropped the redeem sender\'s re-ask' },
  // Mij's device and agent rows (and the device offer) open the settings group where devices live; the old My data
  // page is no longer that place, so a shell that kept opening it would show a page without them.
  { id: 'person-node-store', pattern: /\.\.\.PERSON_NODE_STORE_OPTS/, shells: ['web', 'mobile'], why: 'a person\'s app sees the appointments of the circles they are in' },
  { id: 'settings-group-for-action', pattern: /settingsGroupForAction\(/, shells: ['web', 'mobile'], why: 'a tap on a device or agent row on Mij opens Apparaten & sleutels, on every person\'s shell' },
  // THE PERSONA BUTTON'S "CONNECTED" FOLLOWS THE SOCKET: both buttons hear the shared `watchRelayConnected`; a shell that
  // reads the relay fact once per view says "not connected" after a cold start while the relay is up. No box button.
  { id: 'persona-button-connected-watch', shells: ['web', 'mobile'], pattern: /watchRelayConnected\(/, why: 'without it the button says "not connected" after a cold start until the next tab change' },
  { id: 'persona-panel-loading-not-failed', shells: ['web', 'mobile'], pattern: /personaPanelState\(model\)/, why: 'without it a first load still running reads as "Your personas aren\'t available."' },
  // A "+" ENTRY'S FIXED ARGS RIDE WITH IT: the noticeboard's ask · offer · lend are one op with the intent a preset fixes
  // (`surfaces.attach.presets`); a shell that dispatched the form's args alone would post every one as the default. The box
  // paints no "+".
  { id: 'plus-admin-by-role', pattern: /adminStateOf\(/, shells: ['web', 'mobile'], why: 'an admin-only act (role: admin) is offered by the role the roster gives the viewer; a shell that skipped it offered the announcement to every member, or to no admin' },
  { id: 'plus-entry-pinnable', pattern: /attachEntryPinnable\(/, shells: ['web', 'mobile'], why: 'a bookmark is an address, never args: a preset entry offered "Pin to +" would open as its op\'s plain form, and a bookmark lookup by op alone would open the first preset' },
  { id: 'plus-preset-args', pattern: /attachEntryArgs\(/, shells: ['web', 'mobile'], why: 'a "+" entry made from a preset must dispatch the args it fixes, or an offer is posted as an ask' },
  // HOW FAR THE "+" GOES PER PERSONA (`plusCeilingRow`, built into each persona by `buildMijViewModel`): the row on the
  // persona's card in Mij, whose tap writes what the row says (`row.write`: `agents.setPlusCeiling`)
  { id: 'plus-ceiling-row', pattern: /p\.plusCeiling/, shells: ['web', 'mobile'], why: 'a person sets per persona how far their own "+" goes, on both shells' },
  // THE "+" DOCKED IN THE TAB BAR: what a press on it or on one of its round buttons does is the shared `plusPress`
  // (src/v2/plusDial.js); the host keeps only whether it is open and runs the target handed back. A host that decides
  // for itself drifts from the other (a second tap that closes on one shell and opens the chat on the other). The box
  // has no tab bar.
  { id: 'plus-dial-press', pattern: /plusPress\(/, shells: ['web', 'mobile'], why: 'the "+" behaves differently per shell: the middle spot, the double tap into the chat, or the close' },
  // THE PERSON'S OWN RECORD (ownActions.js, ledger L203): what no op shows (a proposal declined, a line placed nowhere)
  // is noted by the "+" door through the agent's `noteOwnAct`; a shell that does not hand it records only what ran
  { id: 'plus-done-line', pattern: /plusDoneLine\(/, shells: ['web', 'mobile'], why: 'the "+" thread says what a line did in one wording, a list\'s read with done and not done' },
  { id: 'plus-own-record', pattern: /createPlusDoor\(\{[^}]*noteOwn:/, shells: ['web', 'mobile'], why: 'a proposal the person turns down, and a line the "+" places nowhere, are in their own record as on every shell' },
  // A FORM THE "+" OPENED IS SETTLED IN THE CONVERSATION (`settled` on the door): saved, or closed without saving (a
  // refused proposal: nothing stored, and the thread says so). Both sheets call it from Save and from closing.
  { id: 'plus-form-settled', pattern: /plusDoorNow\(\)\.settled\(/, shells: ['web', 'mobile'], why: 'a form the "+" opened from a line is said in the conversation once it is saved or closed unsaved' },
  // THE "+" READS THE TICKED SELF'S OWN LISTS FIRST (`plusLineOutcome`'s `own`, read AS that self), and answers what a
  // line did in one shared wording (`plusDoneLine`: an act's reply line, a list's read with done and not done). A shell
  // that leaves the own lists out sends "zet melk op mijn boodschappen" to a circle; one that words the answer itself
  // says something else in the thread.
  // THE "+" SAYS WHAT IT IS (the assistant plan's step B): the sheet asks the door's opening once per open; the door keeps
  // what it told on the device log (`plus-told`), so a shell that does not ask paints the intro never, and one that does
  // not hand `toldLog` paints it on every open
  { id: 'plus-help-route', pattern: /createPlusDoor\(\{[^}]*routeLine:/, shells: ['web', 'mobile'], why: '"help" in the "+" ends with the model route that answers, never "no model" while one is set' },
  { id: 'plus-opening', pattern: /\.opening\(\{/, shells: ['web', 'mobile'], why: 'the "+" says what it is the first time, and once what is new, on every shell' },
  { id: 'plus-told-log', pattern: /createPlusDoor\(\{[^}]*toldLog:/, shells: ['web', 'mobile'], why: 'what the "+" told a person is kept on their device, so it is said once' },
  // A CONTACT TURN IS SEALED to the contact's CURRENT person key and opened by ours (`agent.contactSeal`): the person key
  // rotates when a device is revoked, so a revoked device (which keeps only the old key, and the profile key every device
  // shares) cannot read what is sent after. The box composed its contact channel without it: its replies went out
  // sealed to nothing but the transport, which a revoked device still opens (L236 (b)/(c), found 2026-10-20).
  // THE "+" LINE talks to the person's own agent only: an own act, or a referral to the circle where it lives — opened,
  // never acted on (`plusLineOutcome`, with each circle's availability from `circleAvailabilityFor`). A shell reading the
  // line any other way is how the sheet would come to act in a circle.
  // (the shared "+" door, `createPlusDoor`, reads the line through `plusLineOutcome` itself: a shell composes the door)
  { id: 'plus-line-outcome', pattern: /createPlusDoor\(/, shells: ['web', 'mobile'], why: 'the "+" line makes an own act or refers to a circle, and never acts in one' },
  // A SHARE'S OWN COPY INTO ITS SOURCE CIRCLE asks that circle first (`agent.mayWriteInto`): the shells call the share
  // functions directly, so each hands the agent's gate in. The box shares nothing.
  { id: 'plus-own-lists', pattern: /createPlusDoor\(\{[^}]*ownListsOf:/, shells: ['web', 'mobile'], why: 'the "+" reads the ticked self\'s own lists first, read as that self' },
  { id: 'share-asks-source', pattern: /\.mayWriteInto\b/, shells: ['web', 'mobile'], why: 'a share whose copy the source circle refuses is refused on the sender in words, not shown there and refused on every other device' },
  // THE "+" HAS A "/" LIST: on a "/" word the sheet offers its door's own commands (`suggest` on the door: the same acts its
  // buttons and its model have), and a "/" line goes through the door's one handler. Both sheets ask the door (the phone
  // through `plusDoorToPaint`, its one door per render).
  { id: 'plus-slash-list', pattern: /plusDoor(?:Now|ToPaint)\(\)\.suggest\(/, shells: ['web', 'mobile'], why: 'typing "/" in the "+" offers the door\'s own commands, and picking one opens the same form' },
  // A SLOW MODEL IS SAID: a read hands the door the sheet's "even geduld" (`onSlow`), painted while the person waits.
  { id: 'plus-slow', pattern: /plusDoorNow\(\)\.read\([^)]*onSlow/, shells: ['web', 'mobile'], why: 'a model that is slow and retrying is said while the person waits, never a silent sheet' },
  // ONE RETIRE SCREEN FOR BOTH DOORS: Settings, Devices, Retire paints what the restore's finish screen paints for a retire
  // the restore's hold stopped (the circles by name, "I was the only one in these", the missing point), and Today's
  // set-up strip says the retire is unfinished from the agent's own mark until one goes through.
  { id: 'point-removal-forgets-setting', pattern: /removingForgetsRelaySetting\(/, shells: ['web', 'mobile'], why: 'a person who removed their only point is never told nobody can reach them, and the next start dials the removed point' },
  { id: 'retire-card', pattern: /retirePending: \(\) =>/, shells: ['web', 'mobile'], why: 'a retire the hold stopped leaves the old device counting as the person, and nothing on Today says so' },
  { id: 'retire-card-follows-hold', pattern: /onRestoreHoldChanged\?\.\(fn\)/, shells: ['web', 'mobile'], why: 'the retire card stays on Today after the retire went through (or does not come) until the tab is opened again' },
  { id: 'retire-held-choices', pattern: /ceremonyHeldChoices\(/, shells: ['web', 'mobile'], why: 'a person who retires from Settings after a restore gets no circle named and no alone choice, so solo circles never finish' },
  { id: 'retire-runs-again-after-alone', pattern: /replayFlow\(/, shells: ['web', 'mobile'], why: 'after "I was the only one in these" the person has to find and submit the retire again' },
  // A POINT IS TAKEN UP ONE WAY (`takeUpPoint`), by hand and when a restore's file or an enrol offer names one: on a
  // device with no relay it becomes the relay (set-relay: saved, dialled as the primary, the circle addresses
  // registered); beside a relay it is added and the addresses are registered again. The box has no set-relay of its own
  // (its relay is its start argument): it composes the offer's half, added beside.
  { id: 'point-taken-up', pattern: /takeUpPoint\(/, why: 'a device that started with no relay adds one, or restores from a file that names one, and every circle stays mute ("address-not-held") with the points screen empty' },
  // THE POINTS SCREEN SAYS WHICH CIRCLES A POINT CARRIES (restore walk 2026-12-05): each point's circles are those recorded
  // with it plus those riding it now (`withRiddenCircles`), so a circle made on a point added by hand is listed; the box
  // has no points screen.
  { id: 'points-ridden-circles', pattern: /withRiddenCircles\(/, shells: ['web', 'mobile'], why: 'a point a circle rides says "No circle uses this yet" when that circle was made on a point added by hand' },
  // WHAT WAS BUILT FROM A CIRCLE'S POLICY GOES WHEN ITS POD OR POSTURE CHANGES: a shell that keeps a producer, a seal
  // strategy or a media composition per circle subscribes to the policy store's change. The box builds none of them.
  { id: 'policy-change-drops-producer', pattern: /onPolicyPostureChange\(/, shells: ['web', 'mobile'], why: 'a producer built on half a policy (a pod still at its default) outlives the real one, and a shared-pod member never finds the circle\'s pod' },
  // a post the scoped write refused (the circle's key not on the device yet, right after a join) keeps the words in
  // the field; a shell that empties the field before the call loses what the person typed.
  { id: 'post-keeps-words', pattern: /sendKeepingWords\(/, shells: ['web', 'mobile'], why: 'a refused post must leave the person\'s words in the field; a shell that clears before the post lands loses them' },
  // PRESENCE ONLY WHERE THE PERSON STILL IS: every shell registers its per-circle addresses on the relay from a union
  // of lists (the substrate's, a cached one, a just-joined circle); a circle the fold says was left or removed is taken
  // out by one shared filter. Web and mobile kept a cached list that put a left circle back on the next socket.
  { id: 'presence-drops-left-circles', pattern: /presenceCircleIds\(/, why: 'a circle the person left or was removed from must never be re-registered on the relay — its address would take traffic again' },
  // A WRITE INTO A CIRCLE OPENS IT FIRST, AND A CIRCLE THE PERSON LEFT IS REFUSED (`openCircleForWrite`): the lists' ops
  // each shell mounts hand it as their `openForWrite`. The box serves the agent's own lists ops, which compose it there.
  { id: 'producer-built-at-restore-answer', pattern: /followRestoreAnswers\(/, shells: ['web', 'mobile'], why: 'a producer that waits for the circle\'s key history would not be built until the circle is opened again' },
  { id: 'roster-reread-for-unplaced-sender', pattern: /sendersToPlace\(/, shells: ['web', 'mobile'], why: 'without it a member who has just joined shows as "Onbekend lid" on their first line until the circle is reopened' },
  { id: 'round-at-landed-key', pattern: /keyLaneLanded\(/, shells: ['web', 'mobile'], why: 'a key that came late, which a removed member holds, stayed in use until the key owner\'s next start' },
  { id: 'second-persona-join-refusal', pattern: /profileIdOf(?:: |=\{)\(cid\)/, shells: ['web', 'mobile'], why: 'without the host\'s persona-of-circle reader the wizard cannot say before the submit that the person is already in the circle as another persona' },
  { id: 'write-open-refuses-left-circle', pattern: /openForWrite: \(circleId\) => openCircleForWrite\(/, shells: ['web', 'mobile'], why: 'a list added through a shell\'s own lists ops into a circle the person had left went into the store and onto the lane, where every member\'s roster refuses it: the person saw a row nobody else would' },
  // A QR CODE SAYS WHEN A CAMERA MAY MISS IT: every code is drawn through the shell's one painter (web `paintQr`, phone
  // `QrWithNote`), which asks the shared `qrFit` and adds the note above version 15, or shows it instead of a code too
  // big to draw. The box draws no codes. The fitness test qrDrawnThroughOnePainter refuses a code drawn around them.
  { id: 'qr-says-when-dense', shells: ['web', 'mobile'], pattern: /paintQr\(|<QrWithNote\b/, why: 'without it a dense code is shown with no word, and a code too big to draw leaves an empty square' },
  // Who answered a post is recorded where the answer lands: every shell hands the threaded-chat handler the agent's
  // noteAnswer. A shell without it shows the answer in the thread but never offers the poster "accept" for it.
  { id: 'records-who-answered', pattern: /noteAnswer:|buildInboundWiring\(/, why: 'an answer to a post lands in the thread but its sender is never recorded as a responder, so the poster cannot accept it' },
  // JOINING AS A PERSONA: the redeem names WHO joins — the circle's persona (`agent.circleSelf`), so it leaves as that
  // persona on its own socket and announces its person key. A shell that built the redeem without it would join every
  // circle as the default, whatever the person picked (2026-10-10).
  { id: 'redeem-as-circle-self', pattern: /circleSelfFor:\s*\(gid\)\s*=>\s*agent\.circleSelf/, why: 'a circle joined as a persona is joined AS it, from every shell' },
  // THE KEY PRODUCER KNOWS THE ADDRESSES THIS DEVICE LEFT: a retire that was cut off leaves the old address on the person's
  // row, still vouched for, and the audience round grants what the row shows. The box builds no key producer.
  // "YOUR NAME" IS ONE SHARED SAVE: both editors save the one name field through `saveYourName` (src/v2/yourName.js), the
  // card's name and the name in circles as typed. THE EDITOR'S FIVE CARDS ARE THE DECLARED ONES: both paint
  // `PERSONA_EDITOR_CARDS` (src/v2/personaEditorCards.js) in its order. The box paints no editor.
  // THE PERSONA PANEL TELLS LOADING FROM FAILED: both panels ask the shared `personaPanelState` (no model yet → the loading
  // word, a model not ok → "not available"). The box paints no persona panel.
  // THE LISTS' "+ ADD" WINDOWS ARE THE DECLARED ONES: Circles and Contacts each open the window `manifest.addWindows`
  // declares, read through the shared `addWindowFor`; a shell that lists its own rows drifts from the other. The box
  // paints no list.
  // A CIRCLE'S THREE MENUS ARE THE SHARED ROWS: the "⋯", the composer's "+" and the circle's long-press menu each paint
  // the rows src/v2/menuWindows.js says, in the shared window; a shell that lists its own drifts (web's long-press
  // menu had no Invite while the phone's had). The box paints no menu.
  // THE SETTINGS HOME PAINTS THE DECLARED BANDS: both homes paint what the shared `settingsHomeBands` gives (the manifest's
  // `settingsBands`, the developer band only with its switch on); a shell that lists its own rows drifts. No box page.
  // "FIND A SETTING" IS THE ONE SHARED SEARCH: the settings home's field and the one in a circle's settings paint what
  // src/v2/settingsSearch.js finds over the manifest's declaration; a shell that searches a list of its own finds a
  // setting on one shell only, or names it with a word its page does not show. No box page.
  // A RELAY'S TESTER CODE: the Connection field and the relay question keep a typed code for its address before the
  // setting dials it (`saveRelayWithCode`), a link's code is kept the same way (`keepRelayCode`), and a save's result says
  // a refusal (`relayRefusalSince`). The box takes its code from ONDERLING_RELAY_CODE through the same op. The box paints
  // no field and opens no link.
  { id: 'relay-code-from-link', shells: ['web', 'mobile'], pattern: /keepRelayCode\(/, why: 'without it an invite link\'s tester code is dropped on one shell, and the joiner is refused by the inviter\'s relay' },
  { id: 'relay-code-save-shared', shells: ['web', 'mobile'], pattern: /saveRelayWithCode\(\{/, why: 'without it a code typed on one shell is sent after the dial (or never), and that relay refuses the device' },
  // There is no default relay: a person's device that knows none ASKS at the first action that needs one (an invite).
  // The box is left out on purpose — it has no person to ask; its relay is its operator's argument.
  { id: 'relay-question', pattern: /await askRelayIfNone\(\)/, shells: ['web', 'mobile'], why: 'a device with no relay asks for one before it makes an invite that would carry none' },
  // REMOVE EVERYTHING FROM THIS DEVICE (Settings, `remove-everything-here`): the op marks on the shell's marker vault and
  // asks the restart; the start finishes it FIRST, before any store opens (`finishRemoveEverythingAtBoot`). The box hands
  // in no device: it has no person at a screen, and its data is its folder, removed by whoever runs it (the op says so).
  { id: 'remove-everything-answered-elsewhere', pattern: /removeAnsweredWords\(/, shells: ['web'], why: 'a tab whose "keep it" lost to another tab\'s clear, or whose "remove" found the mark kept, started as the other answer left the device without a word (web only: the one shell with several tabs over one device\'s storage)' },
  { id: 'remove-everything-at-start', pattern: /finishRemoveEverythingAtBoot\(/, shells: ['web', 'mobile'], why: 'a removal that is marked and never finished leaves everything on the device while the person was told it goes' },
  { id: 'remove-everything-device', pattern: /removeEverythingDevice: \{ markerVault: markerVaultOver\(/, shells: ['web', 'mobile'], why: 'without it the removal answers "not here" on a device a person uses, and the store has no way to take Basis off it' },
  { id: 'stored-value-refusal-said', pattern: /onStoredValueRefused\(/, shells: ['web', 'mobile'], why: 'a change the person made that was not saved (the stored value could not be opened) must be said, not silently dropped' },
  // A MEMBER REMOVED loses their access to what the circle shared out (`revokeAllForMember`, after the removal stands).
  // Web ran it; a member removed from the phone kept every share (a live privacy defect, fixed 2026-10-20).
  { id: 'removed-member-revoke', pattern: /revokeAllForMember\(|revokeOutboundForMember\(/, shells: ['web', 'mobile'], why: 'a member removed on any shell loses access to everything the circle shared out' },
  // The device log's retention windows come from the register (`retention.chatDays`), applied after boot on every
  // shell. The box composed none until 2026-10-08 and ran on the built-in defaults: the same numbers today, but a
  // window the register changed would have reached web and mobile and never the box — where the bot's turns age out.
  { id: 'retention-window', pattern: /setRetention(?:\?\.)?\(retentionFromDays\(/, why: 'the windowed log classes (plumbing, the bot\'s turns, the trail\'s detail) age out on the window the register holds, on every device' },
  // THE SCREEN DOOR in the app: a pasted or scanned screen offer reaches the grant only through the shared pairing (three
  // codes, one pick). The box has no pairing UI: its door is the household bot's (`botScreens`), which composes the same
  // screen door (`screenDoor.js`).
  { id: 'screen-pairing-door', pattern: /createAppScreenPairing\(/, shells: ['web', 'mobile'], why: 'without it a pasted screen offer could be granted without the person picking the code their screen shows' },
  // …and SECRETBOX (core `useSecretbox`, L619): libsodium over JSI on the phone, taken only on tweetnacl's exact bytes.
  // The phone only: node:crypto and WebCrypto offer no XSalsa20-Poly1305, so the box and the web keep tweetnacl.
  { id: 'secretbox', pattern: /install\w*Secretbox\(/, shells: ['mobile'], why: 'a phone that opens its sealed stores in pure JS spends about a second of its start on it' },
  // THE SETTINGS LANE IS HANDED ITS RAIL AT BOOT: the items rail judges every arrived statement by the settings changes
  // the lane kept, and asks the lane when they are not known yet; a lane never handed its rail answers nothing at a quiet
  // start, and the circle switches go unjudged on that device (the box lacked it until 2026-11-21).
  { id: 'settings-lane-knows-its-rail', pattern: /circlePolicyLane\??\.useRail\(/, why: 'without its rail at boot the settings lane cannot tell the content rails what a circle\'s switches were, and they are not judged on arrival' },
  // A SHARE INTO ANOTHER CIRCLE IS FOR THAT CIRCLE'S MEMBERS: each shell asks the shared `shareAudience` who it is granted
  // to (the recipients named, else the target's members now) and `shareAudienceKeys` their sealing keys. The phone
  // handed the viewer instead and granted the sharer, with no keys.
  { id: 'share-audience', pattern: /shareAudienceKeys\(\{/, shells: ['web', 'mobile'], why: 'without it a share into another circle reaches only the sharer on one shell and the circle\'s members on the other' },
  // …and a household bot is out of that default audience (Frits 2027-01-01: a bot gets a share only when the sharer
  // names it): each shell hands `shareAudience` the shared `circleAudienceWebids` read, not the whole member list
  { id: 'share-audience-no-bots', pattern: /membersOf:[^,]*_circleAudienceWebidsOf/, shells: ['web', 'mobile'], why: 'without it a share into a household circle reaches its bots unasked on one shell (and is refused when a bot has no sealing key)' },
  // THE SIGNATURE CHECK: each shell installs its faster Ed25519 equation behind the one strict rule (core
  // `useSignatureEquation`): node:crypto on the box, WebCrypto's batch on the web. A shell that does not checks every
  // signature in pure JS (~10 ms on a laptop, ~61 ms on a mid-range phone, against ~0.15 ms).
  { id: 'signature-equation', pattern: /install\w*SignatureEquation\(/, why: 'a shell that installs no fast equation checks every signature in pure JS: seconds of a start on a phone' },
  // …and SIGNING + key derivation (core `useSigningEquation`, L619): libsodium over JSI on the phone, node:crypto on the
  // box, taken only on tweetnacl's exact bytes. NOT the web: WebCrypto's Ed25519 is asynchronous and every signing path
  // is synchronous, so the web signs with tweetnacl (a laptop signs fast enough; the phone is where it cost seconds).
  { id: 'signing-equation', pattern: /install\w*Signing\(/, shells: ['mobile', 'box'], why: 'a phone that signs and derives keys in pure JS spends part of its start on it (its identities, circle addresses and every greeting it signs)' },
  // THE STAGED START (2027-01-01): the phone's agent (stage 2) starts at the gate's landing decision, while the line moves
  // on the native driver, and hands the JS thread back at its boot's phase edges. The web boots its agent first and
  // paints after it (no bare read, no stage before the agent), so only the phone composes these two.
  { id: 'start-agent-at-the-landing', shells: ['mobile'], pattern: /await afterStartLine\(\)/, why: 'App.js boots the agent on afterStartLine, the shared whenAgentMayBoot over the cover\'s gate; without it the agent either holds the logo (booted at once, its JS delays the landing) or waits for the move\'s frames' },
  { id: 'start-boot-yields', shells: ['mobile'], pattern: /yieldToUi,/, why: 'without it the agent\'s boot runs in stretches of ~0.5 s and the cover\'s taps-pass timer and a first tap wait for them' },
  // A FUNCTION profile's inbox is a door (the household bot on its own node): the shell that can run one reads the
  // profile's kind and composes the door; a shell that ran one without it would leave the bot deaf on its inbox.
  // Only the box runs a function profile today (web and mobile are a person's devices).
  // The agent speaks in the person's language only when the shell hands it its translator: without one, its own lines
  // (list and calendar defaults, task confirmations, a paused circle) come out as keys or English. The box passed it;
  // web and mobile did not (found 2026-09-29).
  // A card handed to the install at build goes into its contacts the way a scanned card does: the alpha's feedback
  // contact on web and mobile. The box had it for a household bot's companion until the bot's admin could hand the
  // companion over from their app (the identity link's `identity-link.companion`); a box is handed nothing at boot.
  // ONE SELF PER CIRCLE ON A DEVICE: two personas of one person cannot be told apart on the wire, so only the person's
  // own device can refuse a second persona of theirs joining a circle it is already in (the device's bind refuses too).
  // The join wizard's shared state decides (`secondPersonaRefusal`) before anything is sent; the shell hands it which
  // persona the device holds each circle as. Only the person's shells run the join wizard.
  // WHICH SELF A SCREEN IS PAIRED FOR: a persona issues its grants as itself, so on a device holding several selves the
  // pairing form asks (the active self preselected) — the shared decision is `connectionSelfChoice`. The box pairs no
  // screen through a form.
  // A BANNER FOR WHAT IS NOW ON SCREEN GOES AWAY: the shared banner driver raises a notice on any screen; when the person
  // then opens that thread or circle another way, the shell asks the driver to recheck, or the banner lies over the
  // opened screen's header (found walking the phone, 2026-11-14: a tap on the thread's ⋯ landed on it). The box paints no
  // banner, so the seam is web and mobile only.
  // THE CIRCLES LIST HEARS A LINE THAT LANDS while it is on screen (subscribeTileChanges, circleTilePreviews.js): a
  // shell paints its list from it. Neither shell did on 2026-11-20 (the upgrade walk; a two-app browser walk).
  // A START THAT COULD NOT READ THE CONTENT KEY (L1115) is said in words with "try again" (web, phone) or named in the
  // log before a restart (the box): one decision, `bootFailureNotice`. A shell that paints the raw reason instead tells
  // the person nothing they can act on, and one that carries on as if empty invites a restore that was not needed.
  { id: 'start-failure-words', pattern: /bootFailureNotice\(/, why: 'a start that could not read the content key must say so in words and offer to try again, never look like an empty account' },
  // The phone reads its first screen BEFORE the agent is up (the web reads it after the agent's boot, so it has no such
  // read): that read says so, and the gate lands on it at once instead of waiting START_LINE_READY_WAIT_MS (2027-01-01).
  { id: 'start-line-lands-on-a-bare-read', shells: ['mobile'], pattern: /startScreenBare\(/, why: 'without it every phone start waits the gate\'s whole wait after the bar, over a screen that will not change before the agent is up' },
  { id: 'wake-switch-shows-the-build', shells: ['mobile'], pattern: /wakeSwitchShown\(/, why: 'without it the phone shows the wake switch on where this build cannot push' },
  // THE START: the logo's line becomes the tab bar's edge (src/v2/startLine.js); each shell lands it when its bar is
  // first painted. The box paints nothing.
  { id: 'start-line-lands-on-the-bar', shells: ['web', 'mobile'], pattern: /landStartLine\(/, why: 'without it the start\'s logo waits out its whole wait over the first screen, and the line never becomes the bar\'s edge' },
  // …and only once the first screen has its content: the shared gate (createStartLanding) waits for the bar AND the first
  // circle read through the agent, kept or failed; each shell says that read is done.
  { id: 'start-line-waits-for-the-first-read', shells: ['web', 'mobile'], pattern: /startScreenReady\(/, why: 'without it one shell moves the line over an empty first screen while the other waits for its content: two starts, and the move runs through the heaviest frame' },
  // A SAVE REFUSED because the value it would replace could not be opened is SAID (L1115): the stores swallow the throw.
  // THE WAY OUT (L1115): the start-failure notice's second door, "start this device over from your phrase", and a boot
  // that finds a start-over cut short before anything reads (`readStartOverMark`) and asks the phrase again. The box has no phrase prompt: it
  // says it in its log and on the bot's admin line and stops restarting.
  { id: 'start-over-door', pattern: /readStartOverMark\(/, shells: ['web', 'mobile'], why: 'a device whose key can never be read must have a way out that does not loop: start over from the phrase, finished even after a crash, never a clear without the phrase' },
  // The own-device asks below (grants, known peers, person key, profile facts, own store, primary device) are composed
  // ONCE by the shared start queue's list (`startQueueSiblings`, startQueue.js), which names each of them; a shell that
  // hands that list to the queue composes all six.
  // THE START QUEUE: what a device pulls after it starts (every lane's catch-up, every own-device ask) runs as one
  // queue in shared code, the circle on screen first and one step at a time. Each shell had its own dozen timers, all
  // firing at once over every circle, in the window where the person first taps (the cold-start freeze on a phone).
  { id: 'start-queue', pattern: /runStartQueue\(/, why: 'a start must pull in one order, one step at a time, the circle on screen first — never a burst of timers over every circle' },
  // "STOP SHARING" TAKES THE GRANT BACK FROM THE MEMBERS IT WENT TO: a share keeps no list of them, so each shell hands
  // the stop its roster read through the shared `circleMemberWebids` (a sealed circle with a pod refused every stop without)
  { id: 'stop-share-audience', pattern: /membersOf:[^,]*_circleMemberWebidsOf/, shells: ['web', 'mobile'], why: 'without it "Stop sharing" on a sealed circle with a pod fails, and the share and its grant stay' },
  // Today's reach card: a device with no relay says so and what works already. The host hands the strip the relay
  // question's own predicate; a shell that does not shows no card, and its person sends into nothing unwarned.
  { id: 'today-knows-no-relay', pattern: /relayKnown:\s*\(\)\s*=>/, shells: ['web', 'mobile'], why: 'a device with no connection point sends into nothing and nothing on Today says so' },
  // DATA KEPT BUT NOT READABLE IS SAID: a store that could not read what it holds keeps it and refuses every save over it
  // (local-store's register, `notReadableStores`); every shell says so through the one shared notice — the web and the
  // phone on the launcher, the box in its log.
  { id: 'unreadable-store-said', pattern: /storeNoticeView\(/, why: 'a store this build could not read keeps its data and saves nothing over it; unsaid, what the person changes meanwhile is lost without a word' },
]);

/** A shell is a file SET: the files that together compose the substrate for that surface. */
export const SHELLS = Object.freeze([
  { name: 'web',    files: ['apps/basis/web/v2/circleApp.js', 'apps/basis/web/v2/circleMyData.js', 'apps/basis/web/v2/circleScreen.js', 'apps/basis/web/v2/circleNearby.js', 'apps/basis/web/v2/circleMij.js', 'apps/basis/web/v2/circleLauncher.js', 'apps/basis/web/v2/contactsRoster.js', 'apps/basis/web/v2/circleView.js', 'apps/basis/web/v2/attachControl.js', 'apps/basis/web/v2/circleSettingsHome.js', 'apps/basis/web/v2/vandaagPlus.js', 'apps/basis/web/v2/circleSettings.js'] },
  { name: 'mobile', files: ['apps/basis-mobile/App.js', 'apps/basis-mobile/src/core/agentBundle.js', 'apps/basis-mobile/src/screens/ChatScreen.js', 'apps/basis-mobile/src/core/phoneInboundWiring.js', 'apps/basis-mobile/src/core/phoneAppOps.js', 'apps/basis-mobile/src/core/phonePodReadBack.js', 'apps/basis-mobile/src/core/phonePodSession.js', 'apps/basis-mobile/src/core/circleMedia.js', 'apps/basis-mobile/src/core/circlePods.js', 'apps/basis-mobile/src/screens/v2/CircleLauncherScreen.js', 'apps/basis-mobile/src/screens/v2/CircleDetailScreen.js', 'apps/basis-mobile/src/screens/v2/CircleMyDataScreen.js', 'apps/basis-mobile/src/screens/v2/CircleProfileScreen.js', 'apps/basis-mobile/src/screens/v2/EnrollDeviceModal.js', 'apps/basis-mobile/src/screens/v2/ContactThreadScreen.js', 'apps/basis-mobile/src/screens/v2/CircleNoticeboard.js', 'apps/basis-mobile/src/screens/v2/CircleAdminPanelScreen.js', 'apps/basis-mobile/src/screens/v2/CircleMijScreen.js', 'apps/basis-mobile/src/screens/v2/ProfileBasics.js', 'apps/basis-mobile/src/screens/v2/ContactsScreen.js', 'apps/basis-mobile/src/screens/v2/CircleListsScreen.js', 'apps/basis-mobile/src/screens/v2/CircleScreenView.js', 'apps/basis-mobile/App.js', 'apps/basis-mobile/src/screens/v2/CeremonyFlowModal.js', 'apps/basis-mobile/src/screens/v2/themeContext.js', 'apps/basis-mobile/src/screens/v2/SettingsHomeScreen.js', 'apps/basis-mobile/src/screens/v2/VandaagPlusModal.js', 'apps/basis-mobile/src/screens/v2/CircleSettingsScreen.js', 'apps/basis-mobile/src/screens/v2/useMeBlocks.js'] },
  { name: 'box',    files: ['apps/basis/bin/device-runner.mjs', 'apps/basis/src/telegram/runner.js'] },   // the runner is the box's Telegram door
  // THE NODE HARNESS composes the substrate too, and a seam it lacks makes a test measure the harness instead of the
  // product (a sibling that never took up its circle read as a minute-long product delay). OPT-IN: it is held only to
  // the seams that name it, since most seams are paint it has none of.
  { name: 'harness', files: ['apps/basis/test/support/pairRealAgents.js'], optIn: true },
]);

/** Gaps a shell is known to have, each with what closes it. Remove the entry when the seam lands. */
export const BASELINE = Object.freeze([]);

/** Plain string order (code units), the same on every machine and locale. */
const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const SEAMS_OPEN = 'export const SEAMS = Object.freeze([';

/**
 * The SEAMS list as its source shows it: groups of a comment block and the one-line entries under it.
 * @param {string} src  the text of this file
 * @returns {{ head: string[], groups: Array<{ comments: string[], entries: Array<{ id: string, line: string }> }>, tail: string[], unread: string[] }}
 */
export function seamGroups(src) {
  const lines = String(src).split('\n');
  const open = lines.indexOf(SEAMS_OPEN);
  const close = open < 0 ? -1 : lines.indexOf(']);', open + 1);
  if (open < 0 || close < 0) return { head: lines, groups: [], tail: [], unread: [`no "${SEAMS_OPEN}" … "]);" found`] };
  const groups = []; const unread = []; let comments = [];
  for (const line of lines.slice(open + 1, close)) {
    if (/^  \/\//.test(line)) { comments.push(line); continue; }
    const id = /^  \{ id: '([^']+)'.*\},$/.exec(line)?.[1];
    if (!id) { unread.push(line); continue; }
    if (comments.length || !groups.length) groups.push({ comments, entries: [] });
    groups.at(-1).entries.push({ id, line }); comments = [];
  }
  if (comments.length) unread.push(...comments);
  return { head: lines.slice(0, open + 1), groups, tail: lines.slice(close), unread };
}

/**
 * Why the SEAMS list is not in the order its header asks (groups by first id, entries in a group by id), and BASELINE
 * not in (seam, shell) order. Empty = in order.
 */
export function seamOrderProblems(src, baseline = BASELINE) {
  const { groups, unread } = seamGroups(src);
  const out = unread.map((l) => `a line in SEAMS is neither a "  //" comment nor a one-line "  { id: '…', … }," entry: ${l.trim().slice(0, 90)}`);
  for (const g of groups) {
    for (let i = 1; i < g.entries.length; i++) {
      if (byId(g.entries[i - 1].id, g.entries[i].id) >= 0) out.push(`inside a group, '${g.entries[i].id}' comes after '${g.entries[i - 1].id}'`);
    }
  }
  for (let i = 1; i < groups.length; i++) {
    const a = groups[i - 1].entries[0].id; const b = groups[i].entries[0].id;
    if (byId(a, b) >= 0) out.push(`the group of '${b}' comes after the group of '${a}'`);
  }
  const key = (b) => `${b.seam}\u0000${b.shell}`;
  for (let i = 1; i < baseline.length; i++) {
    if (byId(key(baseline[i - 1]), key(baseline[i])) >= 0) out.push(`BASELINE: ${baseline[i].seam}/${baseline[i].shell} comes after ${baseline[i - 1].seam}/${baseline[i - 1].shell}`);
  }
  return out;
}

/** The same source with SEAMS put in order — a pure reorder: every line kept, each comment block with its entries. */
export function sortSeamsSource(src) {
  const { head, groups, tail, unread } = seamGroups(src);
  if (unread.length) throw new Error(`sortSeamsSource: ${unread.length} line(s) it cannot place; fix them by hand first`);
  const sorted = groups
    .map((g) => ({ comments: g.comments, entries: [...g.entries].sort((x, y) => byId(x.id, y.id)) }))
    .sort((x, y) => byId(x.entries[0].id, y.entries[0].id));
  return [...head, ...sorted.flatMap((g) => [...g.comments, ...g.entries.map((e) => e.line)]), ...tail].join('\n');
}

/** Source with comments removed — a comment that EXPLAINS a seam is not the seam. */
export const code = (src) => String(src).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/**
 * Which seams each shell lacks, and which baselined gaps are stale (the seam is there after all).
 * @param {(rel: string) => string} readFile  returns a file's text, or throws
 * @returns {{ gaps: Array<{shell: string, seam: string, why: string, files: string[]}>, known: typeof BASELINE, stale: typeof BASELINE }}
 */
export function findGaps(readFile, { seams = SEAMS, shells = SHELLS, baseline = BASELINE } = {}) {
  const gaps = []; const known = []; const stale = [];
  for (const shell of shells) {
    const text = shell.files.map((f) => { try { return code(readFile(f)); } catch { return ''; } }).join('\n');
    for (const seam of seams) {
      if (Array.isArray(seam.shells) && !seam.shells.includes(shell.name)) continue;
      if (shell.optIn && !(Array.isArray(seam.shells) && seam.shells.includes(shell.name))) continue;
      const present = seam.pattern.test(text);
      const listed = baseline.find((b) => b.shell === shell.name && b.seam === seam.id) ?? null;
      if (present && listed) stale.push(listed);
      if (!present && listed) known.push(listed);
      if (!present && !listed) gaps.push({ shell: shell.name, seam: seam.id, why: seam.why, files: shell.files });
    }
  }
  return { gaps, known, stale };
}
