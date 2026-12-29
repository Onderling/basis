# Detox E2E tests (#254 — D-1)

Runs on a real Android emulator (or attached device) and asserts
on the rendered UI of basis-mobile.  Parallel to vitest:
vitest is for substrate logic, Detox is for the device runtime.

## Prerequisites

- Android emulator AVD `Medium_Phone_API_36` (or change `.detoxrc.js`).
- `~/Android/Sdk/emulator/emulator` on `PATH` so Detox can boot the AVD.
- The Metro bundler does **not** need to be running — the test
  build embeds the JS bundle.

## Running

```sh
# One-time per app/source change:
pnpm exec detox build --configuration android.emu.debug
# or: npm run detox:build

# Per-run:
pnpm exec detox test --configuration android.emu.debug
# or: npm run detox:test
```

Target an attached phone instead, named by its adb serial:

```sh
DETOX_ADB_NAME=<serial> npm run detox:test:attached
```

Walks that call adb themselves (`input text`, `reverse`: the "+" walks) name the phone by `ANDROID_SERIAL`, else by
Detox's `DETOX_ADB_NAME` (`adbSerial` in support/ui.js): with two devices attached an adb call without a serial is
refused.

Walks that delete the app (`emulatorOnly` in `support/ui.js`) run on an emulator, or on an agreed TEST phone the run
names: `E2E_WIPE_OK=<serial> npx detox test -c android.attached.release --device-name <serial> …`. Two locks
(`support/wipeOk.js`): the serial must be on its agreed list (today the test Samsung and the Fairphone's test install) AND be named; a personal
phone is refused whatever a run says.

## What's covered

| Test | Pins |
|---|---|
| `launcherBoot.test.js` | a fresh install boots to the help circle · a restart lands on the launcher (no welcome, no recovery words) · `/contacts` in a circle's composer opens the contacts panel |
| `walkFixes20261008.test.js` | the phone walk of 2026-10-08 (circle opens, no empty flash, a person's thread actions on screen) |
| `circleDefault.test.js` · `_hello.test.js` | the launcher is the default screen |
| `firstMemberJoins.test.js` | after a restart, a new circle's first member joins from the invite opened again from the circle's menu (Bram: a relay peer) |
| `joinNoAnswer.test.js` | a join whose redeem gets no answer says "No admin is online right now" beside the Join button, and never as a code |
| `circleScreens.test.js` | Availability under Me, its Save returns to Me |

## State of the suite (Detox survey 2026-10-09; L251 2026-10-20 — release APK, headless emulator)

Retired with L251 (they drove the classic chat shell, which a person can no longer reach): `stateMorph`, `threadDrawer`,
`multiThreadIsolation`, `allWizards`, `disputeWizard`, `logsPanel` — why, per spec, in `plans/DECISIONS-FOR-REVIEW.md`.

| Spec | State | Why |
|---|---|---|
| `walkFixes20261008` | ✅ 3/3, flaky 2026-10-20 | its person test failed 2 of 5 runs (the add sheet slides, see the gotchas file), and then "a circle opens" fails after it — L370 |
| `_hello` | ✅ | launch now with synchronization off, like the rest (a synchronized launch hung 180 s) |
| `circleDefault` | ✅ 1 | the launcher is the default (the "← chat" test retired with the affordance) |
| `circleScreens` | ✅ 2/2 | rewritten: Availability lives under Me, its Save returns to Me |
| `launcherBoot` | ✅ 3/3 (L251, 2026-10-20) | replaces `coldBoot`, `restartSurvival`, `slashRoundtrip` on the launcher and the circle composer |
| `plusOffersWhatIsOn` | ✅ 4/4 (Samsung, 2026-12-21) | the circle's "+" offers ask, offer and lend (no bookmark for them) and nothing of tasks when the circle has tasks off; the announcement only where the phone is admin (not in Bram's circle, there in one it made); the test peer's `--features lists,-tasks` switches a feature off |

Run: `npx detox test --configuration android.emu.release --reuse -- --no-watchman` (Watchman on this box fails
"non-recoverable" now and then; Jest's own crawler is fine). Build with `:app:` tasks only (see the gotchas doc).

## A second person: `support/relayPeer.mjs`

A story about two people needs the other one to be real. `support/relayPeer.mjs` is that other person: a real agent
node (the relay tests' `bootRealAgentNode`, the composition the shells use) on a test relay, with a circle of its own,
optionally an offering released to it, and an invite that carries the relay as the emulator sees it (`10.0.2.2`). A
walk spawns it, waits for its `{"step":"ready","invite":…,"circleId":…}` line, opens the invite on the phone as a link
(`device.openURL`) and joins through the real wizard. It keeps running until the walk ends its stdin. First user:
`askMatches.test.js`. The shared moves (launch, poll, tap through modal focus, first boot, emulator-only) are in
`support/ui.js`.

The peer takes commands on stdin (`peer.send({ do: … })`: `contact-say`, `circle-say`, `gov-accept`, `roster`, `dump`, …)
**only when started with `--talk`**. Without it a command is read by nobody and the walk times out waiting for an answer
that cannot come (2026-11-14, the governance walk: two runs lost to it).

## What's NOT covered (D-2+, tracked in #224 Phase B)

- Cross-device JM scenarios (paired emulators)
- Native-only journeys: JM-3 push, JM-4 BLE, JM-5 camera, JM-6 voice
- "Mesh transport ready" runtime assertion (needs nknLib in test env)
- #253 step 4 special-case buttons ([Help with], [Start DM], [Download])

## Typing into the "+" sheet

Detox's `typeText` and `replaceText` put the words in the "+" line's native field **without the sheet's
`onChangeText` ever firing**, so the read gets an empty line and answers "I could not read that." (measured 2026-11-14
with a probe: no change event at all; typed for real through the input method, every key fired and the line ran).
`plusCircleAct.test.js` types through the device's input method (`adb shell input text`) after waiting for the keyboard,
and checks the field holds the words before it taps Read. Other fields (the wizard's name, the composer) take Detox
typing; check a new one with `toHaveText` before blaming what reads it.

## TestID convention

The shell sprinkles stable `testID="..."` props on:

- `chat-screen` — root container
- `chat-header-status` — "Agents ready — N apps ▶"
- `chat-debug-toggle` — tap target to expand/collapse the boot debug
- `chat-debug-list` — container around the per-app rows when open
- `chat-app-row-<appOrigin>` — one per app
- `chat-input` — bottom TextInput
- `chat-send` — bottom Send button
- `bubble-user-<msgId>` — user message bubbles
- `bubble-bot-list-<msgId>` — bot list bubbles (text/error variants
  don't have testIDs yet — add when a test needs them)
- `list-row-<itemId>` — per-row container in a list bubble
- `list-row-btn-<opId>-<itemId>` — per-button inside a row

When adding new screens / surfaces, follow the same `<role>-<context>`
pattern so the Detox selectors stay greppable.

## See also

- `../docs/manifest-pipeline.md` — pipeline that lands on screen
- `Project Files/basis/post-2026-05-24-priority.md` —
  Bundle D test-pyramid + coverage matrix

## Use this before hand-driving anything

`npm run detox:build` once per source change, then `npm run detox:test` — or `detox:test:attached` for a
physical phone. The suites are `coldBoot`, `allWizards`, `circleScreens`, `restartSurvival`, driven by
`testID`s against a real emulator or attached device.

**Hand-driving with `adb input tap` + `screencap` is a last resort, not the default.** Pixel coordinates and
`input text` have their own traps (→ `docs/agent-notes-known-gotchas.md`; `adb shell input keyevent 111` is
ESCAPE, which silently cancels a wizard mid-flow). A whole afternoon went into those on 2026-07-30 while
this suite sat unused.

**If a journey is not expressible here, that is a gap in the harness worth closing** — extend the suite
rather than reaching for `adb`, so the next person inherits a harness instead of a transcript.

## The device's own console is an instrument — read it before concluding anything

The shells log richly (`[cc/boot]`, `[circle-sync]`, `[secure-agent]`, `[a2a] … declared ops exposed to
peers`, `[link] received/parked/drained`), and nothing forwards it — but a walk can read it directly:

```sh
PID=$(adb -s <serial> shell pidof org.onderling.basis | tr -d '\r')
adb -s <serial> logcat -d --pid=$PID | grep -E "boot failed|bundle ready|\[link\]|\[circle-sync\]|\[secure-agent\]"
```

`bundle ready (App)` ⇒ the app booted and what you see is data. `boot failed (App)` ⇒ stop: the launcher
now says so on screen too, and nothing after it is about the product. A deep link that never logs
`[link] received` never reached JS — do not tap blind (dev-client launches need an explicit
`am start -n org.onderling.basis/.MainActivity` first).
