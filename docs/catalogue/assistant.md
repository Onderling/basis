# The person's own assistant (the "+")

The "+" sits in the middle of the tab bar (its place is declared in the manifest, `plus`) and opens into round buttons:
Chat, Scan and My QR. Chat, on the "+"'s own spot by default, is a conversation with the person's OWN assistant: one kept thread per self, read by fixed
phrases first and by the person's own model when one is set. It works on the person's own things only (own notes,
own appointments, own lists); a circle's act reaches it through the which-circle card. Started 2026-11-17 with the
assistant-thread build.

## What a person can do

- Open the "+" in the tab bar into its round buttons and fold them back with a touch outside, the back gesture (phone)
  or Escape (web). A double tap lands in the chat. Scan is the `scanQr` op and My QR the share-my-contact view, the same
  doors as before (share my card is also in the persona panel). Choose per device which button sits on the "+"'s own spot, or none (then a second tap closes it): the
  `plus.middle` setting under Appearance (`src/v2/plusDial.js`).
- Choose per persona how far the "+" goes (`setPlusCeiling`, kept on the persona as `_plus.ceiling`, inherited from
  the general persona): nothing (no model for it; the "+" and its chat stay), only looking things up, also their own things, or also their
  circles' things after their yes on a card (the default). The "+" offers nothing heavier than that (`opWeight`,
  `withinWeight`), and can never change it: the op weighs as the person's control and has no chat surface.
- Ask in their own words ("wat kan je voor me doen?", "waar ligt de sleutel?") and get an answer in words from their
  own model, which is told it is their own place and reads their own notes, appointments and lists, as the self that
  is ticked.
- Say a thing to keep with a phrase, no model needed: "onthoud dat …" opens the note form filled with their words;
  "afspraak vrijdag om half drie tandarts" or "ik moet morgen om 10 naar de kapper" opens the appointment form with
  the day and time read; "zet melk op Vakantie" adds to an own list at once; "wat heb ik (morgen) gepland?" and
  "mijn agenda" say the appointments. Nothing the model proposes happens without a yes: a form's Save, or Bevestigen
  on the card that names the act.
- Say something that belongs in a circle: a line two places can take gets a card naming the act and the places, and
  nothing runs before the pick; an own act the model proposes gets a card naming it, run only on Bevestigen.
- Change how the app looks: "/uiterlijk warm donker", or in their own words through their model. `setAppearance`
  (`apps/basis/src/v2/appearance.js`) is the one op the controls in Settings and the introduction's look card call too. It is the
  exception to the yes above: a preference the person sees change runs at once, and the answer's button puts it back.
  There is no free colour (looks are picked whole); a line asking for one is answered with what there is. Settings that
  decide who reaches what are not offered here. The box has no look, so its chat has no such command.
- Send a message to a circle, a person or a bot: "/stuur Anna: ik ben later", "tell the circle I am late", or in their
  own words through their model. `passLine` (`apps/basis/src/v2/passLine.js`) is the one op behind all three; it is
  a card with the words and a button per place, and a button sends (without a card only for a place ticked for it, below). It goes out by the sends the two composers use: a
  circle line's, or the contact's thread with the filter that contact asked for. Whom a name means is looked up on the
  device; the model is not given the contacts. The box has no "+" and gives the op no send.
  On a card for one place, for words the person typed, "next time without asking" puts that place on the persona's list
  (`_send.unasked`, `to`); from then on such a line goes at once and the answer says so. A line a model worded is always asked.
  The first line back stands under it as a quote from that thread or circle, with a button there (`passedReply.js`); it is
  read when the sheet is shown, never kept in the "+" conversation and never given to the model.
- Be answered in the language of the line they wrote, whatever language the turns before were in.
- Type "/" for the same acts the buttons and the model have; picking one opens the same form.
- Hear why the model did not answer: their own model refused (their key or credit, with where the setting is), was too
  slow, or could not be reached; the fixed phrases and buttons still work.
- Follow up on the previous turn ("zet dat morgen om 10 in mijn agenda"); refuse a proposal by closing its form, and
  the thread says it was not saved.
- See at the top which model answers and whether it is confidential; with no model set, learn what works without
  one and where to set one.
- Be asked before something that looks like a bank account, a citizen number, a phone number or an e-mail address goes
  to a model a company runs, in the line or in an own thing looked up for it: send without it (the model sees a
  placeholder), as written, or not now. "Do not ask again" keeps that answer per kind on the persona
  (`setSentUnasked`, `_send.unasked`), listed and taken off on the persona's card. A model on the person's own machine
  is never asked about.
- In a circle's own chat (`@assistant`), have other people's words stay on the device when a company runs the model: the
  circle's items, what others said, a list read back. The answer says so and offers to send them for that one question.
  A model on the person's own machine gets them as before.
- Find the conversation again after closing the app; "Forget this conversation" empties it (stored things stay), and drops the thread's row with its memory mode and language, so a restore shows no trace of it.
- Tick another self: its own conversation, and nothing of the other self reaches the model.

## Where

- The door, shared by both sheets: `apps/basis/src/assistant/plusDoor.js` (`createPlusDoor`: the plain reading, the
  own gate, the one handler `answer` for a model's pick and a "/" line, the thread, `settled`, `suggest`), the own
  place's catalogue (`ownPlaceCatalogue`, `OWN_PLACE_LINES`), and what the model may read
  (`apps/basis/src/assistant/ownItems.js`).
- The question before sending: `apps/basis/src/assistant/sendCheck.js` around the model call, with the patterns of
  `apps/basis/src/v2/presendFloor.js`; its words and the persona's row: `apps/basis/src/v2/sentUnaskedRow.js`.
- Telegram has no such question, so the box takes only a confidential, attested route (`buildAssistantLlm` in
  `apps/basis/src/telegram/assistantLlm.js`, held by `test/v2/assistantLlm.test.js`); on any other it answers without a model.
- Other people's words in a circle's chat: the engine's `route` and `embedRoute` (`circleRoutesOf` in `userLlmRuntime.js`),
  what the bubble says and offers in `apps/basis/src/assistant/circleWords.js`.
- The engine the household bot also runs: `apps/basis/src/v2/assistantEngine.js` and `circleDispatch.js` (the peek,
  the claimed-result check); the tool narrowing per line: `toolFamilies.js`.
- The plain reading and the card's words: `apps/basis/src/v2/vandaagPlus.js` (`plusRead`, `plusLineOutcome`,
  `plusDoneLine`, `plusCardWords`); the day and time reader: `apps/basis/src/forms/parseDate.js`.
- The phrases: each app's `gate.<lang>.json` (a verb may be placed `in` the own place:
  `packages/app-manifest/src/gateVerbs.js`) and the basis gate files' word lists (`_refers`, `_lead`, `_ownFamily`,
  `_rare`).
- The model route: `apps/basis/src/v2/userLlmRuntime.js`, `circleLlmProviders.js` (the reasoning switch per model
  family, the per-person prompt-cache salt from `hmacBase64Url` in `packages/core`).
- The sheets: `apps/basis/web/v2/vandaagPlus.js` with `circleApp.js` (web), `apps/basis-mobile/src/screens/v2/`
  `VandaagPlusModal.js` with `CircleLauncherScreen.js` (phone). Their seams: the `plus-*` entries in
  `scripts/shell-seams.mjs`.

<!-- catalogue-ops
assistant: assistant-memory assistant-forget assistant-language
agents: setPlusCeiling getPlusCeiling setSentUnasked getSentUnasked
params: setAppearance
messages: passLine
-->

## Proof

- `apps/basis/test/v2/circleChatRoute.test.js` and `test-browser/circle-chat-route.spec.js` (a circle's chat on a company's
  route, on this machine, and "send once").
- `apps/basis/test/v2/plusDoor.test.js` (the door: the journeys with a stand-in model, the own gate, the budget of a
  request, whose words a turn is), `vandaagPlus.test.js`, `readDayAndTime.test.js`, `circleDispatchNoClaim.test.js`,
  `ownRouteCacheSalt.test.js`, `ownRouteReasoning.test.js`, `listEventsDay.test.js`.
- Browser, with a stand-in model behind the real model interface: `apps/basis/test-browser/plus-story.spec.js`
  (journeys 1 to 4 and 8) and `plus-story-rest.spec.js` (5, 6, 7, 9, 10, 11); `plus-kept-thread`, `vandaag-plus`,
  `plus-circle-act`, `plus-suggestions`.
- The question before sending: `plusAsksBeforeSensitive.test.js`, `sentUnaskedOnTheAgent.test.js`, and in the browser
  `plus-asks-before-sensitive.spec.js`. Not walked on a phone yet.
- Phone: `apps/basis-mobile/e2e/plusStory.test.js`, with a scripted model on the laptop (`e2e/support/standInModel.js`).

## Decided, not built

- The box (the always-on household device) does not compose the own "+": a declared exception until after the alpha
  (the `plus-*` seams name web and the phone only). Its Telegram door runs the same engine over the household's
  things.
- A circle's rows are not read by the own model; a circle act reaches the "+" through the which-circle card only.
- No model route from the deployment for testers in the alpha; a route set by a scanned code comes after it.

## Open rows

- A one-shot reminder due just before midnight must never be lost (runs late and says when it was due): agreed,
  after this build.
- A phone walk of the whole story on a real device, with the scripted model: written, waits for the device.

## Decisions that bind this area

- `docs/decisions.md` 2026-11-17: in the own "+", setting your own route is the agreement (once, not per question);
  it amends 2026-07-18's per-question consent, which stays for the help bot.
- `docs/decisions.md` 2026-11-16: a person's own lists are the self's that made them; read and written as that self.
- `docs/decisions.md` 2026-07-18: the assistant never claims a confidentiality it does not have (the route line).
