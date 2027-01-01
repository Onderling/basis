# Web ≡ mobile — what may differ, what may not

The invariant (CLAUDE.md #2) says web and mobile are equals: one shared source, neither platform
primitive. This convention makes the invariant *practical* by naming the differences that are
legitimate. Anything different that is not covered here — or not listed in the exceptions table
below — is drift, i.e. a bug.

## May differ (platform idiom — no listing needed)

| axis | web idiom | mobile idiom |
|---|---|---|
| **Input & overlays** | dialogs, side panels, hover states | bottom sheets, FAB, long-press |
| **Platform services** | file picker, clipboard | camera/QR, share sheet, push notifications |
| **Navigation chrome** | tab bar / URL routing | stack navigation, back gesture |
| **Density & layout** | multi-column where wide | single-column, larger touch targets |
| **Fonts** | CSS token stacks | system families (undefined fontFamily = system default) |

The test for "idiom": the same op, the same name, the same consent flow — reached through a
different gesture.

## May NOT differ

- **Op coverage.** Every op a user can reach on one platform is reachable on the other, unless
  listed below with a reason and a date.
- **Vocabulary.** One concept, one name, both platforms — sourced from the shared locales
  (`apps/basis/src/locales/`), never platform-local strings for shared concepts.
- **Consent flows.** The same disclosure/consent steps in the same order. A platform may render
  a step differently; it may not skip, merge, or reorder steps.
- **Design tokens.** Colors, radii, spacing come from the shared `THEME` (src/v2/theme.js) on
  both platforms. Platform-local colour values are the drift this repo has been burned by.

## Current listed exceptions

| what | platform | why | since | exit path |
|---|---|---|---|---|
| A removal of everything that **another tab** keeps from finishing at the start (`circle.remove_everything.blocked`) | web only; the phone says the plain retry line | only a browser has other tabs holding its databases open; a phone's clear has nothing that can hold it | 2026-12-28 | none needed: the phone has no tabs |
| The **browser lock** (a code wraps the key door; the lock screen, the settings switch, "lock now"; words `circle.lock.*`) | web only; the phone paints one fact line in the same settings section, the box has none | the phone's key sits in the OS keystore behind the phone's own screen lock (the fact line says so, and to set one); the box starts unattended with nobody to ask | 2026-11-26 | a passkey or the phone's own biometric prompt, if ever wanted (the full key-door design) |
| The **"still starting" answer** to a settings door tapped before the agent is up (`circle.launcher.still_starting`) | mobile only | the phone draws its first screen before its agent has booted (the staged start), so a door can be tapped in that second; the web paints its screens only after its agent's boot, so nothing there can be tapped early | 2027-01-01 | goes when the web paints before its agent (a staged web start) |
| The **file picker's button** (`circle.wizard.restore.file_pick`) | mobile only | web uses the browser's own file input, which paints its own button; the phone opens the system document picker from a button of ours | 2026-12-14 | none needed: an idiom, the step and its words are the same on both |
| QR **scanning** | mobile only | no camera API parity on desktop web; web shows the QR + paste-a-code path | 2026-05 | WebRTC camera capture, when worth it |
| Push **wake** (the wake-nudges toggle) | mobile only | the attention gate is BUILT (silent kinds never wake — the shared entry-kind table; recipient off-by-default via the `wake-nudges` device toggle), but only mobile has a killed-app state an OS push can wake — an open web tab already receives live. The control is declared once in the manifest; web states `canWakePush:false` and the toggle greys with its honest why | 2026-08 | a web-push service worker, if a closed-tab web wake is ever worth its metadata |
| The **address-fallback** setting ("rather routed over my one key than undeliverable") | web + mobile; the box has none | the setting is per user AND per device (`deliverySettings.js`), and a box has no screen to turn it on, so the box's sends never fall back to the person key: its fallback is always off | 2026-11 | a setting the box reads from its owner's phone, if a box ever needs the fallback |
| Where an accepted **device offer** lands you | web opens the add-a-device flow; mobile says where to finish it | Both shells recognise an offer for another of your own devices in both its carriers (the scanned code and the clickable link) and both STORE it — the offer is public data and carries no authority, so storing it is the whole of what accepting can do. The difference is the last step: web reads the link out of its own address bar on the screen that also hosts the flow, so it opens it; on mobile the link arrives at the chat shell while the ceremony lives on the Mij screen, so it names where to go rather than reaching across screens | 2026-09 | a cross-screen open signal (the shape `contactReplyInbox` already uses), if the extra tap proves to be one too many |
| The **frame refusal** and the page's **script policy** (`isFramed`, `startsWhenFramed`, `src/web/ownWindow.js`; its words `circle.framed_refused`) | web only | a browser page shares its origin's keys with every script on that origin and can be put in another page's frame; a phone app and the box have no page that another page can frame or load a script into. On the web itself a screen address is the one framed start (`startsWhenFramed`): Telegram shows the screen's Web App in a frame | 2026-11-18 (ledger L1041) | none needed |
| The **In de buurt** tab (`nearby`, `MESH_TABS`; its words `circle.nearbyScreen.*`, `circle.nearby.*`) | mobile only | the tab is the local mesh, and a browser has none: no mDNS, and Web Bluetooth can neither scan nor advertise. Both shells decide through the one `isAlphaTab` (a shell says whether it has a mesh) | 2026-10-18 (Frits: "only on mobile for now") | a local node the browser can reach |
| A circle's ⋯ **Share** screen (`share`, `platforms: ['mobile']`) | mobile only — and hidden on both by the alpha today | there is no web share screen yet; the gap was declared in the manifest when the ⋯ menu was projected (2026-07-08) rather than hand-coded per shell. The admin's outbound shares and Stop sharing are on both shells' admin panels (L351) | 2026-07 | a web share screen, when the alpha widens |
| How a bot's **identity link** reaches the app | both take it pasted under Instellingen → Apparaten ("Een bot koppelen", levelled 2026-11-20); web also reads it from its own address bar | the same idiom split as the device offer: on web the link opens the app with it in the address, so the sheet reads it there; on mobile the link lands outside the app's screens, so only the paste reaches it. What the link does (the identity-link view, the same checks) does not differ | 2026-10 | a cross-screen open signal on the phone, if the paste proves one step too many |
| The **start-over phrase page**'s words (`circle.start_over.lede`, `circle.start_over.resumed`, `circle.start_over.phrase_label`, `circle.start_over.submit`, `circle.start_over.working`, `circle.start_over.error_storage`, `circle.start_over.not_confirmed`, `circle.start_over.web_stays`, `circle.start_over.error_blocked`, `circle.start_over.error_cannot_list`) | web only | idiom: the phone asks the phrase on its own phrase screen (`MnemonicEntryScreen`, its words in the phone's `mnemonic.entry.*`, with the codes `other-phrase` and `not-confirmed`); web has no such screen, so its start-over page carries them; and only web shares its storage with other pages (the public site, a toolbox screen page), so only web says what stays and that another tab blocked the clear. The door, the check, the confirm's words and the order are one (`startOver.js`, `circle.start_over.button`/`confirm_*`) | 2026-11 (L1115) | one shared phrase screen, if web gets one |
| The **first-run welcome** (`circle.firstRun.*`) | mobile only | shown once on a clean phone install, before any identity exists (Start · I have a recovery phrase). Web starts at the app and offers the phrase where it is used (the restore and add-device ceremonies), so it has no welcome screen of its own | 2026-07 | a web first-run screen, if web ever gets an install moment of its own |
| The **embed-time** wizard (`circle.wizard.embed.*`) | mobile only | a time block is made by the same `createTimeEmbed` handler on both shells; mobile opens a wizard for it, web takes it as one slash line with flags (and a natural-language date) | 2026-05 | a web wizard, if the slash line proves too terse |
| The phone **settings wizard**'s pod and relay sections (`circle.wizard.settings.pod_section`, `circle.wizard.settings.pod_hint`, `circle.wizard.settings.pod_no_issuer`, `circle.wizard.settings.pod_disconnecting`, `circle.wizard.settings.saved`, `circle.wizard.settings.relay_section`, `circle.wizard.settings.relay_url`, `circle.wizard.settings.relay_hint`) | mobile only | the same settings live on web and phone under Instellingen (the pod in Mijn gegevens, the relay and its connection points in Verbinding); the phone's older settings wizard still carries its own copy of the two sections | 2026-05 | retire the phone wizard's sections (the settings groups on the phone have them now) |
| The copy-log screen's button and confirmation (`circle.logReport.copy`, `circle.logReport.copied` web; `circle.logReport.share` phone) | one each | web copies to the clipboard and says it worked; the phone hands the very same text to its share sheet (which has Copy), so its button says Share | 2026-10-23 | a phone clipboard module, if the share sheet proves clumsy |
| The invite's "link copied" line (`circle.invite.link_copied`) | web only | the web sends the invite link through the browser's share sheet where it has one and otherwise copies it — and says so; the phone always uses its share sheet, which needs no confirmation line | 2026-10-23 | a phone clipboard fallback, if a share sheet is ever missing |
| Legacy ChatScreen (invisible peer-wiring host) | mobile only | v1 residue; keeps inbound routing alive until the port lands | 2026-05 | retire with the chat-surface completion |
| Light/dark **toggle** — live recolour of onboarding screens | mobile only (v1 residue) | the systeem/licht/donker toggle + reactive theme context ship on both (shared `themePref` contract, one storage key); **every v2 screen now recolours live** — each reads the theme via `useTheme()` at render and builds styles with `makeStyles(theme)`, so a systeem/licht/donker flip repaints immediately. The only module-load holdouts are the three pre-v2 onboarding screens (`FirstRunWelcomeScreen`, `MnemonicCreateScreen`, `MnemonicEntryScreen`), which run before the in-app toggle is reachable, so live-recolour there is moot | 2026-07 | convert the onboarding screens to `useTheme()` / `makeStyles(theme)` if/when they gain an in-flow toggle |

Add a row when you consciously ship a one-platform feature; remove it when parity lands. A row may name the locale keys or key prefixes (`circle.x.*`) of its surface in backticks: `lint-locale-key-parity` reads them as declared, so a one-sided key that is a decision is not mistaken for a gap. The
surface-coverage snapshot (`npm run coverage` in `apps/basis`) is the mechanical side of this
check — an op present in one platform's projector output and absent from the other's must have a
row here.
