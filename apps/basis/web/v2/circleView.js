/**
 * basis v2 — circle content view (web DOM renderer, v2 1 5).
 *
 * The screen you land on after tapping a circle tile.  Chat-style mixed
 * message stream + inline composer.  No separate chat shell exists; chat
 * IS the circle view.
 *
 * Renders per v2 §1 board "EXAMPLE 1 · CIRCLE":
 *
 *   [← back]  Circle name  [⋯ more]
 *             N MEMBERS · functies meta
 *   ─ dated divider ─
 *   ┌─ bubble (sender)
 *   │  text
 *   │  [Ik help] [Negeer]   (per-row action chips)
 *   └─
 *   ┌─ NOTICEBOARD card
 *   │  "3 nieuwe asks vandaag."
 *   └─
 *   ┌─ AANKONDIGING card
 *   │  "Circle drinks zaterdag 17u"
 *   └─
 *   …
 *   [+] [Schrijf naar de circle…       ] [↑]
 *
 * Pure render: the host wires:
 *   - `rows`          buildCircleStream output (already scoped to this circle)
 *   - `onSend(text)`  composer submit handler
 *   - `onAction(action, row)`  per-row action chip taps
 *   - `onBack`        back-to-launcher
 *   - `more`          overflow-menu callbacks (settings / mine / files / …)
 *   - `composerPlaceholder`  circle-specific placeholder text (optional)
 *
 * Per-circle bottom tabs (CONVERSATION / NOTICEBOARD / MEMBERS etc.) live in
 * ; this slice focuses on the CONVERSATION render.
 */

import { actionsForStreamRow } from '../../src/v2/streamActions.js';
import { taskStatusShown } from '../../src/v2/taskRows.js';
import { paintItemLine } from './itemDeliveryLine.js';
import { chatComposerVisible, itemsTabTarget, itemsKindsRow } from '../../src/v2/circleTabs.js';
import { alphaViewModes } from '../../src/v2/alphaSurface.js';
import { deliveryPresentation } from '../../src/v2/deliverySettings.js';
import { revealedMemberLabel } from '../../src/v2/circleViewAs.js';
import { labelShown } from '../../src/v2/personLabel.js';
import { renderMandateLegibility } from './mandatePicker.js';
// media — the sealed media-card chip renders via the existing shared
// domAdapter branch (renderToDom → renderMediaCard), NOT a re-implementation.
import { renderToDom, openMediaLightbox, mediaThumbnail } from '../../src/web/domAdapter.js';
import { chatLineFoot, chatLineFace, chatLineFile } from '../../src/v2/chatLine.js';
import { messageMenuRows } from '../../src/v2/menuWindows.js';
import { renderCircleScreen } from './circleScreen.js';
import { renderCircleNoticeboard } from './circleNoticeboard.js';
import { closeRemovedButton } from './closeRemovedButton.js';
import { buildAttachControl } from './attachControl.js';
import { PICKABLE_MIMES } from '../../src/v2/attachmentEncoder.js';
import { createComposerCommands } from '../../src/v2/composerCommands.js';
import { pickRowText } from '../../src/v2/rowText.js';
import { embedButtonText } from '../../src/v2/replyEmbeds.js';
import { embedChipsOf, embedTypeLabelKey, shortRef, screenForEmbedType, itemKindChip } from '../../src/v2/embedChips.js';
// Long bot bubbles (e.g. a big verify-summary) chunk to a preview + "Show more" — shared with mobile so the
// truncation is identical across surfaces.
import { chunkBubble } from '../../src/v2/chunkBubble.js';
// D / Surface 2 — the ⋯ overflow roster is PROJECTED from manifest.actions via
// the shared selector (platform + feature gated), NOT a hardcoded MORE_ITEMS list.
import { circleActions } from '../../src/v2/actionProjection.js';
import { moreMenuRows } from '../../src/v2/menuWindows.js';
import { openMenu, paintHeader, paintTabs } from './uiParts.js';
import { circleViewHead } from '../../src/v2/circleHead.js';
import { basisManifest } from '../../src/index.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { paintFace } from './faceView.js';

export function renderCircleView(container, {
  circle = {},
  itemDeliveryOf = null,   // (item) => the line under an item written here that has not left this device (followItemDelivery)
  taskItemOf = null,   // (row) => the item a tasks tab row stands for, as the line is asked (the shared taskRowItem)
  noRelay = false,   // this device knows no relay: the composer says the message waits
  rows = [],
  onBack,
  onSend,
  onAction,
  onEmbedButton = null,   // S6.A — tap an inline manifest button on a bot reply
  onEmbedOpen = null,     // tap a "See also" embed chip → open the item's screen
  onReportMessage = null, // §8 — report a message to the circle's admins (a row of the line's long-press menu, messageMenuRows)
  more = null,
  composerPlaceholder = null,
  composerPrefill = null,   // convergence — the ✏ edit opens the composer with the point's current text
  // The label shown in the CONVERSATION chat-card's assistant-header strip (green presence
  // dot + this name). GATE: the host computes it via the shared `oneToOneBotLabel` and
  // passes a non-empty string ONLY for a genuine 1:1-with-a-bot chat; on a group circle
  // (or a 1:1-with-a-human) it passes null → NO strip. The localized default
  // (`circle.view.bot_header`) rides in as the helper's fallback for a named-less bot,
  // never as an always-on default here. Null → the chat card renders without a head.
  botLabel = null,
  // per-circle bottom tabs (board Example 1-3).
  // `tabs`     `[{id, label}]` produced by `buildCircleTabs(policy, t)`
  // `activeTab` current tab id (defaults to first / 'conversation')
  // `onTab(id)` host switches its content render when a tab is tapped
  tabs = null,
  activeTab = null,
  onTab,
  // Chat ↔ Screen header pill (v2 §4 board "De mode switch").
  // `viewMode`   one of 'chat' | 'screen' (default 'chat')
  // `onViewMode(mode)`  host flips between the chat-style stream and
  //   the admin-recept'd screen-weergave.
  viewMode = 'chat',
  onViewMode,
  // α.1c — materialized screen blocks (circleRecipeBlocks.materializeRecipe).
  // null = host hasn't loaded yet (show empty-state placeholder);
  // [] = book is empty; [...] = render each block via circleScreen.
  screenBlocks = null,
  // D1 (§5A) — quickActions pill tap → host routes the feature key to a
  // circle tab / action.  Forwarded to renderCircleScreen's onAction.
  onScreenAction = null,
  // δ.2 — optimistic-send delivery state hook.
  //   `deliveryStateFor(msgId)` returns 'pending' | 'sent' | 'failed' | null
  //   `localActor`              actor stamp for locally-sent messages — only
  //                             these get a delivery icon
  //   `onRetryDelivery(msgId)`  tap-to-retry callback for 'failed' icons
  // All three are optional; when missing the bubbles render exactly as before.
  deliveryStateFor = null,
  // `deliveryReasonFor(msgId)` — why a failed send failed, when known (the delivery map's `reasonOf`); words only
  deliveryReasonFor = null,
  // `deliveryWaitingFor(msgId)` — `{ sent, of }` while a circle line still waits for members without an address (the
  // delivery map's `waitingOf`): the chip says how many it was sent to, in place of the rung's words
  deliveryWaitingFor = null,
  // `deliveryRelayGaveUpFor(msgId)` — the relay's give-up reason, or null (the map's `relayGaveUpOf`): a retry hint
  // beside the rung, never a rung of its own
  deliveryRelayGaveUpFor = null,
  localActor = null,
  onRetryDelivery = null,
  // Mandate ("entrust" / toevertrouwen) — the viewer's identity signals decide
  // whether the OWNER-only entrust action shows on a task-like row (the handler
  // gate is the real security boundary; this is owner-only VISIBILITY). Absent →
  // no entrust action (backwards-compatible).
  viewerWebid = null,
  viewerIsAdmin = null,   // true · false · null while the roster has not answered
  // Composer affordances (web↔mobile parity, ported from the classic shell). Both optional — without
  // them the composer renders exactly as before.
  //   `catalogue`  the merged dispatch catalogue → drives the slash-command auto-suggest dropdown.
  //   `history`  a `createInputHistory()` instance (host-owned so it survives re-renders) → ArrowUp/Down.
  catalogue = null,
  history = null,
  // Permission gate (classic shell's `allowCommands` analog): when the circle's `chat` feature is off,
  // the composer is read-only — `canPost=false` renders a disabled note instead of the input. The host
  // computes it from `isFeatureEnabled(policy, 'chat')`.
  canPost = true,
  // …and what is said in its place (`composerGate`'s note key; default: chat is off). `onCloseRemoved` is set only for a
  // circle an admin removed this person from: the note then offers the close, and the noticeboard is read-only too.
  composerNoteKey = null,
  onCloseRemoved = null,
  // Multi-field inline form (web↔mobile parity with mobile's `MultiFieldFormBubble`). When a circle
  // dispatch trips `needsForm` with 2+ missing params, the host sets `pendingForm` to the
  // `PendingFormFollowUp` (shared `src/v2/followUp.js` `beginFormFollowUp`) and the composer renders an
  // inline labelled form above it. `onFormSubmit(values)` runs the completed dispatch. Single-missing-field
  // needsForm still elicits conversationally (one bubble + the next message); this is the 2+ case only.
  pendingForm = null,
  onFormSubmit = null,
  // S1 #1 — noticeboard (noticeboard tab). When the active tab is `noticeboard`, the body
  // renders the circle noticeboard (post composer + open posts) instead of the
  // tab-coming placeholder, and the chat composer is suppressed (the noticeboard has
  // its own). `null` = host hasn't loaded it → falls back to the placeholder.
  //   `{ posts, intent, busy, onPost, onAction, onIntent }`
  noticeboard = null,
  // Taken (tasks) tab — the circle's tasks projected to stream rows via the shared
  // `buildTaskRows` (host-loaded from the composed tasks agent's `listOpen`). When the
  // active tab is `taken`, the body lists these rows with their lifecycle chips (claim /
  // done / snooze via `actionsForStreamRow`) + the owner-only "Toevertrouwen" (entrust)
  // chip — the same seam the chat stream uses. `null` = host hasn't loaded yet → the tab
  // renders its empty state (a friendly line, not the tab-coming placeholder).
  //   `onAddTask()` — the tab's compose affordance (host adds a task, then refreshes).
  tasks = null,
  // the Lists tab's painter (`render(el)`): the host's lists body for this circle
  listsTab = null,
  onAddTask = null,
  // G16 — the real MEMBERS (members) tab. When the active tab is `members`, the body
  // lists the circle's trail-roster (the canonical Member via `normalizeCircleMembers`),
  // one tappable row per member. `members` is the host-loaded roster
  // (`[{ id, handle, realName, reveals }]`); `null` = not loaded yet → loading state,
  // `[]` = empty. `selfWebid` marks the viewer's own row ("jij"). `onMemberTap(member)`
  // opens the §2 card — a member row → their persona card, your own row → self-view;
  // the host routes by comparing `member.id` to `selfWebid`.
  members = null,
  // the members this device has no address for past the re-tell window (a Set of ids), said on their row
  unreachable = null,
  selfWebid = null,
  revealPolicy = 'pairwise',   // the circle's realName reveal rule; gates the member labels
  onMemberTap = null,
  // Opens a member's sealed picture for THIS circle (the host binds the circle's media opener). Absent → every
  // row keeps its initial.
  resolvePicture = null,
  // The one fold (`opAvailability`) for this circle — the ⋯ roster's op entries ask it. Absent → their own gate.
  availability = null,
  // Stale-rules banner: when the viewer's OWN row accepted an older rules version than the
  // circle's current one, the members tab opens with a re-accept affordance. The host wires
  // this to the acceptGroupRules op; absent → the banner still informs, without a button.
  onAcceptRules = null,
  // "On your list": `() => Promise<entries>` — what the person claimed in this circle, from their own personal list
  // (the agent's `onYourList`, shared with the phone); painted above the tabs once it answers, nothing when empty
  onYourList = null,
  // media — the sealed media path (live wiring). Both optional; without them the
  // composer + bubbles render exactly as before.
  //   `onAttachMedia(file)`  host runs the picked image through createMediaEmbed (sealed
  //     upload). Only wired when the circle HAS a content seal strategy — a p0/p1 circle
  //     never shows the affordance (sealed-only; no unsealed upload fallback).
  //   `media`  `{opener, openFull?}` — the circle's content OPENER, passed to the media-card
  //     chip so the sealed inline thumbnail renders; absent → the chip's mime/dims placeholder.
  //     Optional `openFull` (the gateway's gated full-size read) adds the chip's "[View]"
  //     full-image affordance; absent → thumbnail only, no View button.
  onAttachMedia = null,
  media = null,
  // (J4) — the ATTACHMENT projector's menu for the chat composer's "+". Same
  // contract as the noticeboard composer: `attachMenu` is
  // `renderAttachments(basisManifest).attachMenu` (host-computed); the FILE entry
  // (`attachFileOpId`) routes through the media pipeline (`onAttachMedia`), every
  // other entry dispatches via `onAttachCommand(entry)` (host → callSkill).
  attachMenu = [],
  attachFileOpId = 'embed-file',
  onAttachCommand = null,
  // "Pin to +" on an attach entry (a bookmark in the person's "+" sheet)
  onPinEntry = null,
  // D / Surface 2 — the circle policy the ⋯ overflow menu's feature gate reads.
  // The roster + its `requires` gates are projected from manifest.actions; this
  // is the ONLY feature-gate input (the host no longer pre-filters `more`).
  policy = null,
  t,
} = {}) {
  const tr = translatorOr(t, 'circleView.js');
  // WHAT THE PERSON WAS TYPING SURVIVES A RENDER of the same circle (a message landing, its settings arriving): the
  // render below starts from an empty container, and a half-written message went with it. Kept: the text, and the
  // focus and caret when the composer had them (the "+" and "⋯" menus are windows on their own layer, untouched by it).
  // Never carried into ANOTHER circle; an edit's prefill wins.
  const kept = (() => {
    const was = container.querySelector?.('.circle-view__composer-input');
    if (!was || container.dataset.circleId !== String(circle?.id ?? '')) return null;
    return { value: was.value, focused: document.activeElement === was, start: was.selectionStart, end: was.selectionEnd };
  })();
  container.innerHTML = '';
  container.classList.add('circle-view');
  container.dataset.circleId = String(circle?.id ?? '');

  // The head: the shared header part — the back link above ("‹ Circles": circleHead.js says where it goes and what it
  // says), the circle's name with the "⋯" beside it. The tabs follow right under it. A circle that is a contact's
  // conversation (the help bot's) wears the contact's head instead: "‹ Contacts", its name, no tabs, no "⋯", no count.
  const head = circleViewHead(circle, tr, Array.isArray(tabs) ? tabs : []);
  const viewTabs = Array.isArray(tabs) ? head.tabs : tabs;
  const moreActions = head.menu ? collectMoreActions(more, tr, policy, availability, viewerIsAdmin) : [];
  const header = paintHeader({
    back: { label: head.back.place, onBack: () => { if (typeof onBack === 'function') onBack(); } },
    title: head.title,
    // the menu is the shared window, titled with the circle's name, a row per action (moreMenuRows): on its own layer,
    // so a change landing between the tap and the choice repaints the view under it and leaves the window open
    button: moreActions.length > 0 ? {
      label: '⋯', variant: 'ghost', a11yLabel: tr('circle.view.more'),
      onPress: () => openMenu({
        title: circle?.name || String(circle?.id ?? ''),
        className: 'circle-view__more-menu',
        t: tr,
        rows: moreActions.map((a) => ({
          label: a.label, opens: a.opens, disabled: a.disabled === true, reason: a.reason ?? null,
          className: 'circle-view__more-item', dataset: { action: a.id }, onPress: a.run,
        })),
      }),
    } : null,
  }, { hooks: { head: 'circle-view__header', back: 'circle-view__back', title: 'circle-view__title', button: 'circle-view__more' } });

  // Chat ↔ Screen pill (v2 §4 board "De mode switch").
  // Only renders when the host wires `onViewMode`; otherwise the
  // header stays clean (some hosts may want to suppress it).
  // The alpha offers one mode (alphaSurface.js), so the pill is not painted at all; the day the scherm
  // view is real, widening the list there brings the pill back on both shells.
  if (typeof onViewMode === 'function' && alphaViewModes().length > 1) {
    const toggle = document.createElement('div');
    toggle.className = 'circle-view__view-toggle';
    toggle.setAttribute('role', 'group');
    toggle.setAttribute('aria-label', tr('circle.view.view_toggle_label'));
    for (const mode of alphaViewModes()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'circle-view__view-toggle-btn';
      btn.dataset.viewMode = mode;
      if (mode === viewMode) btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', mode === viewMode ? 'true' : 'false');
      btn.textContent = tr(`circle.view.view_${mode}`);
      btn.addEventListener('click', () => {
        if (mode !== viewMode) onViewMode(mode);
      });
      toggle.appendChild(btn);
    }
    header.querySelector('.cc-header__row').insertBefore(toggle, header.querySelector('.cc-header__button'));
  }

  container.appendChild(header);

  if (head.memberLine && circle.memberCount != null) {
    const meta = document.createElement('div');
    meta.className = 'circle-view__meta';
    meta.textContent = tr('circle.members', { count: circle.memberCount });
    container.appendChild(meta);
  }
  if (typeof onYourList === 'function') container.appendChild(paintOnYourList(onYourList, tr));


  // body switches by active tab. CONVERSATION = the chat-style
  // bubble stream + day-dividers; all other tabs are placeholders for
  // now (per-tab content lands in -followups). Composer stays
  // pinned at the bottom regardless — per v2 §1 all 3 example boards
  // show the composer present whatever the body is.
  // `??` would treat the `Array.isArray && tabs[0]?.id` short-circuit's
  // false as non-nullish; fall back through plain `||` instead so the
  // no-tabs case ends up on 'conversation' (the CONVERSATION render path).
  const firstTabId = Array.isArray(viewTabs) && viewTabs.length > 0 ? viewTabs[0].id : null;
  // a contact's conversation has only the conversation, whatever tab was open last
  const effectiveTab = head.asContact ? 'conversation' : (activeTab || firstTabId || 'conversation');
  // the circle's tab row, directly under its name and sticky there, on both shells (the shared tabs part: ordinary
  // letters, scrolling sideways when five do not fit). Only with ≥ 2 tabs (a single-tab circle has nothing to switch),
  // never in screen mode (one page).
  if (Array.isArray(viewTabs) && viewTabs.length >= 2 && viewMode !== 'screen') {
    container.appendChild(paintTabs({
      tabs: viewTabs.map((tab) => ({ id: tab.id, label: tab.label ?? tr(tab.labelKey), ...(Array.isArray(tab.kinds) ? { kinds: tab.kinds.map((k) => k.id) } : {}) })),
      active: itemsTabTarget(effectiveTab).tab,   // a kind's view (tasks, lists) sits inside Items
      label: tr('circle.view.tabs_label'),
      onTab: (id) => { if (typeof onTab === 'function') onTab(id); },   // the open tab too: a tap re-reads it
      hooks: { row: 'circle-view__tabs', tab: 'circle-view__tab' },
    }));
  }
  // inside Items, the row of its kinds (only with two or more: one kind's view is the tab's view)
  const kindsRow = !head.asContact && viewMode !== 'screen' && itemsTabTarget(effectiveTab).tab === 'items' ? itemsKindsRow(viewTabs) : [];
  if (kindsRow.length) {
    container.appendChild(paintTabs({
      tabs: kindsRow.map((k) => ({ id: k.id, label: k.label ?? tr(k.labelKey) })),
      active: effectiveTab,
      label: tr('circle.view.kinds_label'),
      onTab: (id) => { if (typeof onTab === 'function') onTab(id); },
      hooks: { row: 'circle-view__kinds', tab: 'circle-view__kind' },
    }));
  }
  // S1 #1 — in the noticeboard tab the body owns its own composer, so the chat
  // composer + inline form below are suppressed.
  const inPrikbord = effectiveTab === 'noticeboard' && !!noticeboard;
  // the chat composer is the CONVERSATION's; under Leden (and tasks, lists, …) it only confused people
  const noComposer = inPrikbord || !chatComposerVisible(effectiveTab);

  const body = document.createElement('div');
  body.className = 'circle-view__list';
  body.dataset.activeTab = effectiveTab;
  body.dataset.viewMode  = viewMode;
  if (viewMode === 'screen') {
    // α.1c — render the materialized recipe blocks.  `screenBlocks`
    // is an array from circleRecipeBlocks.materializeRecipe; null
    // means "host hasn't loaded yet" — show the empty-state for
    // a clean first paint.  circleScreen handles per-block status
    // (ok / empty / error) internally.
    renderCircleScreen(body, { blocks: screenBlocks ?? [], t: tr, onAction: onScreenAction, onEmbedOpen, deliveryOf: itemDeliveryOf });
  } else if (effectiveTab === 'noticeboard' && noticeboard) {
    // S1 #1 — the circle noticeboard (its own composer + post list).
    renderCircleNoticeboard(body, {
      // everything the host gives, never a list of names: an option left off such a list is built and reaches nobody
      ...noticeboard,
      // except the "+" menu's commands: on the board their answers would land in the conversation. Only the image entry
      attachMenu: [],
      deliveryOf: itemDeliveryOf,
      t:        tr,
      onEmbedOpen,
      // a circle an admin removed this person from: the board reads, it does not post
      readOnlyNote: typeof onCloseRemoved === 'function' ? tr(composerNoteKey ?? 'circle.membership.removed_note') : null,
      onCloseRemoved,
    });
  } else if (effectiveTab === 'tasks') {
    // Taken (tasks) tab — list the circle's tasks with their lifecycle chips + the
    // owner-only entrust chip (via the shared actionsForStreamRow). This is what makes
    // the Mandate/entrust picker reachable in the GUI.
    renderTakenTab(body, {
      tasks: Array.isArray(tasks) ? tasks : [],
      tr, onAction, onAddTask, viewerWebid, viewerIsAdmin, availability,
      members: Array.isArray(members) ? members : [], revealPolicy,
      deliveryOf: itemDeliveryOf, taskItemOf,
    });
  } else if (effectiveTab === 'lists') {
    listsTab?.render?.(body);
  } else if (effectiveTab === 'members') {
    // G16 — the real member roster (trail-derived), one tappable row per member.
    renderLedenTab(body, { members, unreachable, selfWebid, revealPolicy, tr, onMemberTap, onAcceptRules, resolvePicture,
      // an admin invites from where the members are — the ⋯ menu's own `invite` act, not a second one
      onInvite: viewerIsAdmin && typeof more?.invite === 'function' ? () => more.invite() : null });
  } else if (effectiveTab !== 'conversation') {
    // a tab whose surface has not loaded yet paints nothing — never the conversation's bubbles under its name
  } else if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'circle-view__empty';
    empty.textContent = tr('circle.view.empty');
    body.appendChild(empty);
  } else {
    // Render chronologically (oldest at top), grouped by day.  rows from
    // buildCircleStream are newest-first; reverse a copy so the timeline
    // reads top → bottom like a chat.
    const chronological = [...rows].reverse();
    let lastDayKey = null;
    for (const row of chronological) {
      const dayKey = dayKeyOf(row.ts);
      if (dayKey !== lastDayKey) {
        body.appendChild(renderDayDivider(row.ts, tr));
        lastDayKey = dayKey;
      }
      body.appendChild(renderBubble(row, {
        tr, onAction,
        deliveryStateFor, deliveryReasonFor, deliveryWaitingFor, deliveryRelayGaveUpFor, localActor, onRetryDelivery,
        onEmbedButton, onEmbedOpen,
        media,
        viewerWebid, viewerIsAdmin, availability,
        onReportMessage,
      }));
    }
  }

  // Bulletin restyle — the CONVERSATION chat stream renders as ONE bot card: a header
  // strip (a green presence dot + the circle assistant's name) sitting over the message
  // log, in a single 2px-ink-bordered card (mirrors onderling.org's `.chatbox`). The
  // noticeboard / screen tabs keep the plain body — they aren't the assistant conversation.
  const isChatStream = viewMode !== 'screen' && effectiveTab === 'conversation';
  if (isChatStream) {
    const card = document.createElement('div');
    card.className = 'circle-view__chat-card';
    // Gate — the assistant-header strip (green dot + bot name) shows ONLY in a
    // genuine 1:1-with-a-bot chat. The host computes `botLabel` via the shared
    // `oneToOneBotLabel` gate; a non-empty string means "this IS a 1:1 bot chat"
    // (the localized fallback now rides through the helper, not an always-on `||`
    // here). Null/empty → group or 1:1-human → NO strip. The chat CARD itself still
    // renders for the conversation stream — only the HEAD is gated.
    if (botLabel) {
      const head = document.createElement('div');
      head.className = 'circle-view__bot-head';
      const dot = document.createElement('span');
      dot.className = 'circle-view__bot-dot';
      dot.setAttribute('aria-hidden', 'true');
      head.appendChild(dot);
      const name = document.createElement('span');
      name.className = 'circle-view__bot-name';
      name.textContent = botLabel;
      head.appendChild(name);
      card.appendChild(head);
    }
    card.appendChild(body);
    container.appendChild(card);
  } else {
    container.appendChild(body);
  }

  // Multi-field inline form (mobile parity). Rendered between the stream and the composer when the host
  // has a `pendingForm` (a 2+-missing-field needsForm). Pure render: the host owns the pending state and
  // the submit handler. Suppressed in screen-mode (not a chat surface). See `renderPendingForm`.
  if (pendingForm && viewMode !== 'screen' && !noComposer && typeof onFormSubmit === 'function') {
    container.appendChild(renderPendingForm(pendingForm, { tr, onFormSubmit }));
  }

  // Composer — text input + send button.  Suppressed in screen-mode
  // because the recept'd page isn't a chat surface; user flips back
  // to Chat to write something.  Also suppressed in the noticeboard tab (it
  // renders its own post composer).
  if (noComposer) {
    // no chat composer — the noticeboard body owns posting; the other tabs are not a chat surface
  } else if (typeof onSend === 'function' && viewMode !== 'screen' && !canPost) {
    // Permission gate — chat is disabled for this circle; show a read-only note in place of the composer.
    const note = document.createElement('div');
    note.className = 'circle-view__composer-disabled';
    note.setAttribute('role', 'note');
    note.textContent = tr(composerNoteKey ?? 'circle.view.chat_disabled');
    if (typeof onCloseRemoved === 'function') note.appendChild(closeRemovedButton(tr, onCloseRemoved));
    container.appendChild(note);
  } else if (typeof onSend === 'function' && viewMode !== 'screen') {
    const form = document.createElement('form');
    form.className = 'circle-view__composer';
    form.setAttribute('autocomplete', 'off');

    // Slash-command auto-suggest dropdown (rendered first, positioned ABOVE the input via CSS). Hidden
    // until the user types a "/command" word; populated from the injected catalogue. Mirrors the classic
    // shell (#cmd-suggest); behaviour ported into the shared `suggestCommands`.
    const suggestEl = document.createElement('ul');
    suggestEl.className = 'circle-view__suggest';
    suggestEl.setAttribute('role', 'listbox');
    suggestEl.hidden = true;
    form.appendChild(suggestEl);

    // (J4) — the projector-driven "+" attach affordance (replaces the hand-coded
    // 📎). The FILE entry still routes through the sealed media pipeline
    // (`onAttachMedia`) — a p0/p1 circle wires no `onAttachMedia`, so the file entry
    // drops and only dispatchable entries (if any) remain. The menu is projected
    // from the manifest via renderAttachments (shared with the noticeboard composer).
    const attachControl = buildAttachControl({
      attachMenu, attachFileOpId,
      onAttach: onAttachMedia, onAttachCommand, onPinEntry,
      // the circle's "+ → File" offers every type the one list stores (PDF, songs, voice notes, text), not pictures only
      fileAccept: [...PICKABLE_MIMES].join(','),
      cls: (s) => `circle-view__${s}`,
      tr, menuLabelKey: 'circle.view.attach', title: tr('circle.view.attach_title', { name: circle?.name || String(circle?.id ?? '') }),
    });
    if (attachControl) form.appendChild(attachControl);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'circle-view__composer-input';
    input.setAttribute('autocapitalize', 'none');   // a phone's browser: what was typed stays as typed (a command, a list item)
    input.placeholder = composerPlaceholder ?? tr('circle.view.composer_placeholder');
    input.setAttribute('aria-label', tr('circle.view.composer_placeholder'));
    if (composerPrefill) { input.value = composerPrefill; setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 0); }
    else if (kept?.value) {
      input.value = kept.value;
      if (kept.focused) setTimeout(() => { try { input.focus(); input.setSelectionRange(kept.start ?? input.value.length, kept.end ?? input.value.length); } catch { /* focus is a courtesy */ } }, 0);
    }
    form.appendChild(input);

    const send = document.createElement('button');
    send.type = 'submit';
    send.className = 'circle-view__composer-send';
    send.setAttribute('aria-label', tr('circle.view.send'));
    send.textContent = '↑';
    form.appendChild(send);

    // ── suggest state (local to this render; `history` is host-owned + persists across re-renders) ──
    let entries = [];
    let activeIdx = -1;

    const paintSuggest = (matches) => {
      suggestEl.innerHTML = '';
      entries = matches;
      if (!matches.length) { suggestEl.hidden = true; activeIdx = -1; return; }
      if (activeIdx < 0 || activeIdx >= matches.length) activeIdx = 0;
      matches.forEach((m, i) => {
        const li = document.createElement('li');
        li.className = `circle-view__suggest-item${i === activeIdx ? ' is-active' : ''}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false');
        const cmd = document.createElement('span');
        cmd.className = 'circle-view__suggest-cmd';
        cmd.textContent = m.command;
        li.appendChild(cmd);
        if (m.hint) {
          const hint = document.createElement('span');
          hint.className = 'circle-view__suggest-hint';
          hint.textContent = m.hint;
          li.appendChild(hint);
        }
        // mousedown (not click) so it fires before the input's blur closes the list.
        li.addEventListener('mousedown', (ev) => { ev.preventDefault(); acceptSuggest(i); });
        suggestEl.appendChild(li);
      });
      suggestEl.hidden = false;
    };
    // What can I do HERE: the circle's own commands, then this device's own — the shared seam both
    // shells and both kinds of thread ask, so a person sees the same list wherever they type. It used to
    // read the catalogue directly, which is scoped to the circle's apps, so `/whoami` and `/logs` were
    // typeable-in-principle and undiscoverable in practice.
    // …and asks the one fold, as the typed door does: a command the circle withholds is not offered.
    const composerCommands = createComposerCommands({ kind: 'circle', catalogue, availability });
    const refreshSuggest = () => paintSuggest(composerCommands.suggest(input.value));
    const acceptSuggest = (i) => {
      const m = entries[i];
      if (!m) return;
      input.value = `${m.command} `;          // full command + trailing space → keep typing args
      paintSuggest([]);
      input.focus();
    };

    if (catalogue) {
      input.addEventListener('input', () => { if (history) history.reset(); refreshSuggest(); });
      input.addEventListener('focus', refreshSuggest);
      // Defer so a click/mousedown on a suggestion item fires before the list closes.
      input.addEventListener('blur', () => setTimeout(() => paintSuggest([]), 120));
    }

    input.addEventListener('keydown', (e) => {
      const open = catalogue && !suggestEl.hidden && entries.length > 0;
      if (open) {
        // Dropdown navigation takes the arrow/Tab/Enter/Escape keys (classic parity).
        if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % entries.length; paintSuggest(entries); return; }
        if (e.key === 'ArrowUp')   { e.preventDefault(); activeIdx = (activeIdx - 1 + entries.length) % entries.length; paintSuggest(entries); return; }
        if (e.key === 'Tab' || (e.key === 'Enter' && activeIdx >= 0)) { e.preventDefault(); acceptSuggest(activeIdx); return; }
        if (e.key === 'Escape')    { e.preventDefault(); paintSuggest([]); return; }
      }
      // Bash-style history navigation — only when the dropdown is closed.
      if (history && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (e.key === 'ArrowUp') {
          const v = history.prev(input.value);
          if (v != null) { e.preventDefault(); input.value = v; setTimeout(() => input.setSelectionRange(input.value.length, input.value.length), 0); }
        } else {
          const v = history.next();
          if (v != null) { e.preventDefault(); input.value = v; }
        }
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      if (history) history.push(text);
      // cleared BEFORE the send: a send that renders at once must not find the sent text and keep it (above)
      input.value = '';
      onSend(text);
      paintSuggest([]);
      // Keep focus so a quick burst of messages feels native.
      input.focus();
    });
    // No connection point: the composer says the message waits (the host's relay-question predicate; contact thread parity)
    if (noRelay) {
      const wait = document.createElement('p');
      wait.className = 'cc-composer__no-point';
      wait.dataset.role = 'no-point';
      wait.textContent = tr('circle.composer.no_point');
      container.appendChild(wait);
    }
    container.appendChild(form);
  }


  // The newest bubble must be the one you can SEE.
  //
  // Bubbles render oldest-first into `.circle-view__list`, which is its own `overflow-y: auto` box, and
  // this renderer rebuilds that box from scratch on every repaint — so it came back scrolled to the TOP
  // and the message just sent sat below the fold. It reads exactly like a message that was dropped, which
  // is the same complaint the mobile Conversation produced from the same cause (web ≡ mobile).
  //
  // Belt and braces: assigned now for a container already in the document, and again on the next frame
  // for the first paint, when heights are not final yet. Guarded — a layout-less DOM (jsdom, the tests
  // here) has no `scrollHeight` worth reading and must not throw.
  if (isChatStream) {
    const toBottom = () => { try { body.scrollTop = body.scrollHeight; } catch { /* layout-less DOM */ } };
    toBottom();
    globalThis.requestAnimationFrame?.(toBottom);
  }

  return container;
}

/* ──────────────────────────────────────────────────────────────────
 * Internals
 * ────────────────────────────────────────────────────────────────── */

/**
 * Taken (tasks) tab body — a compose affordance, then one card per task with its
 * text + true status + the `actionsForStreamRow` chips (claim / done / snooze + the
 * owner-only "Toevertrouwen" entrust chip). Empty state when there are no tasks.
 *
 * The chips come from the SAME selector the chat stream uses (invariant #1/#3); the
 * host wires their taps (`onAction`) to the tasks agent + the mandate picker.
 */
function renderTakenTab(body, { tasks = [], tr, onAction, onAddTask, viewerWebid = null, viewerIsAdmin = false, availability = null, members = [], revealPolicy = 'pairwise', deliveryOf = null, taskItemOf = null } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'circle-view__taken';

  // Compose affordance — add a task straight from the tab. `/addtask` in the composer
  // lands here too (both flow through the tasks agent); this is the explicit button.
  if (typeof onAddTask === 'function') {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'cc-btn cc-btn--quiet circle-view__taken-add';
    add.textContent = tr('circle.view.tasks_add');
    add.addEventListener('click', () => onAddTask());
    wrap.appendChild(add);
  }

  if (!tasks.length) {
    const empty = document.createElement('div');
    empty.className = 'circle-view__taken-empty';
    empty.textContent = tr('circle.view.tasks_empty');
    wrap.appendChild(empty);
    body.appendChild(wrap);
    return;
  }

  for (const row of tasks) {
    const card = document.createElement('div');
    card.className = 'circle-view__task';
    card.dataset.taskId = row.taskId ?? '';

    const textEl = document.createElement('div');
    textEl.className = 'circle-view__task-text';
    textEl.textContent = row.text || tr('circle.view.tasks_untitled');
    card.appendChild(textEl);

    const status = row.status ?? 'open';
    const statusEl = document.createElement('span');
    statusEl.className = `circle-view__task-status circle-view__task-status--${status}`;
    // a claimed task says who holds it, named through the reveal ladder (shared: taskStatusShown, mobile paints the same)
    statusEl.textContent = taskStatusShown(row, { members, viewerId: viewerWebid, policy: revealPolicy, t: tr });
    card.appendChild(statusEl);

    // Lifecycle + owner-only mandate chips — the SAME selector the chat stream uses.
    const actions = actionsForStreamRow(row, { viewerWebid, isAdmin: viewerIsAdmin, availability });
    if (actions.length) {
      const actRow = document.createElement('div');
      actRow.className = 'circle-view__task-actions';
      for (const a of actions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'circle-view__bubble-action';
        if (a.action === 'mandate') btn.classList.add('circle-view__bubble-action--mandate');
        btn.dataset.action = a.action;
        if (a.disabled) btn.disabled = true;
        btn.textContent = tr(a.label);
        btn.addEventListener('click', () => { if (typeof onAction === 'function') onAction(a, row); });
        actRow.appendChild(btn);
      }
      card.appendChild(actRow);
    }
    // a task added here that has not left this device says so, asked by the task's own id (the host's `taskItemOf`: the
    // shared `taskRowItem`; the row's id is not the item's)
    if (typeof taskItemOf === 'function') paintItemLine(card, taskItemOf(row), deliveryOf, tr);
    wrap.appendChild(card);
  }
  body.appendChild(wrap);
}

/**
 * G16 — MEMBERS (members) tab body: one tappable row per member of the circle's
 * trail-roster (`normalizeCircleMembers` → canonical Member). A row shows the
 * member's handle + real name (whatever the roster carries), the role badge for
 * anyone who is not a plain member and HOW they came by it (made the circle ·
 * appointed by an admin · took it over because the circle had none left); the
 * viewer's own row is badged "jij". Tapping a row calls `onMemberTap(member)` — the host opens the
 * §2 card (persona for a member, self-view for your own row). Pure render: the
 * roster + the visibility logic live in shared code, this only draws + wires taps.
 *
 * `members === null` → loading; `[]` → empty; otherwise the rows.
 */
function renderLedenTab(body, { members = null, unreachable = null, selfWebid = null, revealPolicy = 'pairwise', tr, onMemberTap, onAcceptRules = null, resolvePicture = null, onInvite = null } = {}) {
  if (typeof onInvite === 'function') {
    const inv = document.createElement('button');
    inv.type = 'button';
    inv.className = 'cc-btn cc-btn--primary circle-view__members-invite';
    inv.textContent = tr('circle.invite.menu');
    inv.addEventListener('click', () => onInvite());
    body.appendChild(inv);
  }
  const wrap = document.createElement('div');
  wrap.className = 'circle-view__members';

  if (members == null) {
    const loading = document.createElement('div');
    loading.className = 'circle-view__members-loading';
    loading.textContent = tr('circle.members_tab.loading');
    wrap.appendChild(loading);
    body.appendChild(wrap);
    return;
  }
  if (!members.length) {
    const empty = document.createElement('div');
    empty.className = 'circle-view__members-empty';
    empty.textContent = tr('circle.members_tab.empty');
    wrap.appendChild(empty);
    body.appendChild(wrap);
    return;
  }

  // Stale-rules banner — YOUR acceptance is older than the circle's current rules version.
  // Informative + voluntary (stale is valid; the fold never locks anyone out): one line, one button.
  const selfRow = selfWebid != null ? members.find((m) => m.id === selfWebid) : null;
  if (selfRow?.rules?.stale) {
    const banner = document.createElement('div');
    banner.className = 'circle-view__rules-banner';
    const msg = document.createElement('span');
    msg.textContent = tr('circle.members_tab.rules_banner', {
      accepted: selfRow.rules.accepted, current: selfRow.rules.current,
    });
    banner.appendChild(msg);
    if (typeof onAcceptRules === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'circle-view__rules-banner-accept';
      btn.textContent = tr('circle.members_tab.rules_banner_accept');
      btn.addEventListener('click', () => onAcceptRules());
      banner.appendChild(btn);
    }
    wrap.appendChild(banner);
  }

  for (const m of members) {
    const self = selfWebid != null && m.id === selfWebid;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `circle-view__member${self ? ' circle-view__member--self' : ''}`;
    row.dataset.memberId = m.id ?? '';
    if (self) row.dataset.self = 'true';

    // Reveal-gated (shared with mobile): the roster row carries `realName` ungated, so the label must be
    // computed, never read straight off the row — an unrevealed member shows their handle, not their name.
    const label = revealedMemberLabel(m, { viewerId: selfWebid, policy: revealPolicy });
    // THE FACE — the same slot Contacten and the thread header use. The picture is on the row only when this
    // member released it to this circle; the label is what the initial is taken from, so an unrevealed member's
    // letter is their handle's, never their real name's.
    const face = document.createElement('span');
    face.className = 'cc-contacts__icon circle-view__member-face';
    paintFace(face, { ...m, name: label.primary }, { resolvePicture });
    row.appendChild(face);
    const primary = document.createElement('span');
    primary.className = 'circle-view__member-primary';
    primary.textContent = labelShown(label, tr);
    row.appendChild(primary);

    // The real name as a secondary line — only when this viewer may actually see it.
    if (label.secondary) {
      const secondary = document.createElement('span');
      secondary.className = 'circle-view__member-secondary';
      secondary.textContent = label.secondary;
      row.appendChild(secondary);
    }

    // A BOT on the roster (a member that says it is a function): said on its row, so nobody takes it for a person.
    if (m.bot) {
      const botEl = document.createElement('span');
      botEl.className = 'circle-view__member-bot';
      botEl.dataset.memberBot = 'true';
      botEl.textContent = tr('circle.members_tab.bot');
      row.appendChild(botEl);
    }
    // NOT REACHABLE YET: this device has no address for them and a change in the circle has waited for them past the
    // re-tell window — said in plain words; it heals by itself when they or another member are online
    if (unreachable?.has?.(m.id)) {
      const far = document.createElement('span');
      far.className = 'circle-view__member-secondary circle-view__member-unreachable';
      far.dataset.notReachable = 'true';
      far.textContent = tr('circle.membership.not_reachable', { name: label.primary });
      row.appendChild(far);
    }

    // WHO RUNS THE CIRCLE, and how they came to. The role badge is the same rule the admin panel
    // uses (anything but a plain member), and next to it the provenance clause: they made the
    // circle, an admin appointed them, or — the one nobody chose — the circle was left without an
    // admin and the projection handed it over. Both ride the normalised member (`m.role`,
    // `m.admin`); shared code computes, this only paints. An admin whose provenance the projection
    // cannot state shows the badge alone, never a borrowed reason. web ≡ mobile.
    if (m.role && m.role !== 'member') {
      const roleEl = document.createElement('span');
      roleEl.className = 'circle-view__member-role';
      roleEl.textContent = tr(`circle.admin.role.${m.role}`);
      row.appendChild(roleEl);
      if (m.admin) {
        const via = document.createElement('span');
        via.className = `circle-view__member-via circle-view__member-via--${m.admin.via}`;
        via.dataset.adminVia = m.admin.via;
        via.textContent = tr(m.admin.labelKey);
        row.appendChild(via);
      }
    }

    // Rules acceptance — which rules version this member's signed join/re-accept carries, against
    // the circle's current one. Computed in shared code (`memberRulesStatus` rides the normalised
    // member as `m.rules`); stale is visible-but-valid, never a lockout. Pure paint here.
    if (m.rules) {
      const rules = document.createElement('span');
      rules.className = `circle-view__member-rules${m.rules.stale ? ' circle-view__member-rules--stale' : ''}`;
      rules.textContent = m.rules.stale
        ? tr('circle.members_tab.rules_stale', { accepted: m.rules.accepted, current: m.rules.current })
        : tr('circle.members_tab.rules_ok', { version: m.rules.accepted });
      row.appendChild(rules);
    }

    if (self) {
      const badge = document.createElement('span');
      badge.className = 'circle-view__member-you';
      badge.textContent = tr('circle.members_tab.you');
      row.appendChild(badge);
    }

    row.addEventListener('click', () => { if (typeof onMemberTap === 'function') onMemberTap(m); });
    wrap.appendChild(row);
  }
  body.appendChild(wrap);
}

/**
 * The delivery chip for one message — ONE builder, used by the initial render and by the targeted
 * repaint below, so a state can never look different depending on which drew it.
 *
 * @returns {HTMLElement|null} null when the state renders nothing (`show: false`, or no state yet).
 *
 * Exported since the contact thread's own bubbles carry the same state (the two-phone walk's rows 9 and 11): one
 * builder, one set of classes, so a DM and a circle message can never word or shape the same fact differently.
 */
export function buildDeliveryChip(state, { tr, onRetryDelivery = null, rowId = null, reason = null, waiting = null, relayGaveUp = null } = {}) {
  const p = deliveryPresentation(state, { reason, waiting, relayGaveUp });
  if (!p) return null;
  const label = tr(p.labelKey, p.labelVars);
  // the relay's give-up: its words BESIDE the rung's, shown, and the chip a retry (the shared presentation decides)
  const hint = p.hintKey ? tr(p.hintKey) : null;
  const said = hint ? `${label} · ${hint}` : label;
  // THE MARK, and the words only where the presentation keeps them in view (a failure, a wait on the person); else the
  // short words beside it ("2 of 5") or none. The words are always the label and the pointer's title, and a tap puts
  // them in the line; once they show, a tap that can help is the retry.
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `cc-btn cc-btn--ghost circle-view__bubble-delivery circle-view__bubble-delivery--${p.state}`;   // a text button of the family
  el.dataset.deliveryState = p.state;
  el.setAttribute('aria-label', said);
  el.title = said;
  const shortWords = p.shortKey ? tr(p.shortKey, p.shortVars) : null;
  const paint = (open) => {
    el.dataset.words = open ? 'shown' : 'mark';
    el.textContent = open ? `${p.glyph} ${label}` : (shortWords ? `${p.glyph} ${shortWords}` : p.glyph);
    if (open && hint) {
      el.dataset.deliveryHint = 'relay-gave-up';
      const words = document.createElement('span');
      words.className = 'circle-view__bubble-delivery-hint';
      words.textContent = ` ${hint}`;
      el.appendChild(words);
    }
  };
  paint(p.wordsInView);
  el.addEventListener('click', () => {
    if (el.dataset.words !== 'shown') { paint(true); return; }
    if (p.retryable && typeof onRetryDelivery === 'function') onRetryDelivery(rowId);
  });
  return el;
}

/**
 * Repaint ONE message's delivery chip in place.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────────────────────────
 * The delivery ladder computes honest states — `failed` when the relay or the local hold queue gives
 * up, `stored` when the recipient's app confirms — and web painted almost none of them. The map's
 * subscriber rebuilt the whole circle view, which rebuilds the COMPOSER, so an input mid-sentence
 * lost what was typed into it. That was survivable only by narrowing the subscription to one state,
 * and the cost was the important one: a message the system had given up on kept its optimistic chip
 * indefinitely. Someone watched four messages get dropped by the relay while their screen said
 * nothing was wrong.
 *
 * Replacing one chip touches neither the composer nor the scroll position, so the narrowing is no
 * longer needed and every state can paint the moment it changes.
 *
 * A row that is not on screen (another circle open, not yet rendered) is a silent no-op — the next
 * full render reads the same map and gets the same answer.
 *
 * @param {ParentNode} root       the circle view container
 * @param {string} rowId          the message id
 * @param {string|null} state     the new delivery state
 * @returns {boolean} whether a chip was found or placed
 */
export function paintDeliveryChip(root, rowId, state, {
  tr, onRetryDelivery = null, reason = null, waiting = null, relayGaveUp = null,
  // the contact thread's bubbles carry the same chip under their own class names (`cc-cthread__*`)
  bubbleClass = 'circle-view__bubble', metaClass = 'circle-view__bubble-meta',
} = {}) {
  if (!root || !rowId || typeof tr !== 'function') return false;
  const bubble = root.querySelector(`.${bubbleClass}[data-row-id="${CSS.escape(String(rowId))}"]`);
  if (!bubble) return false;
  const existing = bubble.querySelector('.circle-view__bubble-delivery');
  const next = buildDeliveryChip(state, { tr, onRetryDelivery, rowId, reason, waiting, relayGaveUp });
  if (!next) { existing?.remove(); return true; }   // a state that shows nothing must CLEAR the old chip
  next.classList.add('circle-view__foot-part');
  if (existing) existing.replaceWith(next);
  else {
    // No chip yet (the message was sent in a state that shows nothing). It belongs in the grey line under the bubble,
    // last, after the time and who can read it, which is where the initial render puts it (chatLineFoot's order).
    const meta = bubble.querySelector(`.${metaClass}`) ?? bubble;
    meta.appendChild(next);
  }
  return true;
}

/** The card's media with its View bound to the message's author: a file this device does not hold is asked of them. */
function withPoster(media, posterRef) {
  if (typeof media?.openFull !== 'function') return media ?? {};
  return { ...media, openFull: (line) => media.openFull(line, { posterRef }) };
}

function renderBubble(row, {
  tr, onAction,
  // δ.2 — delivery-icon plumbing; all three are optional.
  deliveryStateFor = null, deliveryReasonFor = null, deliveryWaitingFor = null, deliveryRelayGaveUpFor = null,
  localActor = null, onRetryDelivery = null,
  // S6.A — manifest-driven inline buttons carried on the bot event (payload.buttons).
  onEmbedButton = null,
  // tap a "See also" embed chip → open the referenced item's screen.
  onEmbedOpen = null,
  // media — `{opener, openFull?}` for the sealed media-card chip (inline thumbnail +
  // the optional gated full-image "[View]" affordance).
  media = null,
  // Mandate — viewer identity signals for the owner-only "entrust" action.
  viewerWebid = null, viewerIsAdmin = false,
  // The circle's one fold — a chip whose op the circle withholds is left out or greyed.
  availability = null,
  // §8 — report this message to the circle's admins (shown on others' human messages).
  onReportMessage = null,
} = {}) {
  // THE LINE (`.circle-view__bubble`, found by its row id): the small face beside someone else's line, then a column
  // with the frame around what was said (`body`) and the one grey line under it (`meta`, chatLineFoot). The look is
  // CHAT_LINE_LOOK (src/v2/uiParts.js) through the `--chat-*` properties; what goes where is src/v2/chatLine.js.
  const el = document.createElement('div');
  el.className = 'circle-view__bubble';
  el.dataset.rowId = row.id ?? '';
  const col = document.createElement('div');
  col.className = 'circle-view__bubble-col';
  const body = document.createElement('div');
  body.className = 'circle-view__bubble-body';
  col.appendChild(body);

  // Bulletin restyle — the LLM-forward consent/handoff card. A bot bubble carrying
  // `payload.consent` styles as the reference card (dashed rust border, peach fill);
  // its `payload.buttons` carry `variant: 'primary' | 'secondary'` for the "ja,
  // doorsturen" / "nee, ik kies zelf" pair (rendered + wired by the embedButtons path
  // below). SEAM: nothing emits a consent bubble in the circle yet — this restyle lights
  // up when the LLM-forward consent flow stamps one. No backend consent logic is invented.
  if (row.event?.payload?.consent) el.classList.add('circle-view__bubble--consent');

  // Bulletin restyle — my own chat messages align right (me-bg block, no sender
  // header).  Same condition the delivery icon uses: a locally-authored
  // chat-message.  Without `localActor` plumbing everything renders as "others'".
  const isMine = localActor != null
    && row?.actor === localActor
    && (row?.type === 'chat-message' || row?.event?.type === 'chat-message');
  if (isMine) el.classList.add('circle-view__bubble--mine');

  // Sender label (top, small mono) — others'/bot bubbles only; my own name is noise.
  // Stamped by `chatRows` through the reveal ladder (batch 4) — the renderer only paints. An
  // unstamped row (roster still loading) shows no label; a stamped-unknown row shows the neutral
  // key. Never a payload-claimed name — that was the leak the old `pickSender` chain carried.
  const senderText = row?.senderSelf
    ? null
    : (row?.senderLabel ?? (row?.senderLabelKey ? tr(row.senderLabelKey) : null));
  if (senderText && !isMine) {
    const sender = document.createElement('div');
    sender.className = 'circle-view__bubble-sender';
    sender.textContent = senderText;
    body.appendChild(sender);
  }

  // the small avatar beside what someone else said: their initial on their own colour (chatLineFace; none on mine,
  // none for the app). The colour is the person's (looks.js), set here because it is theirs, not the theme's.
  const face = chatLineFace(row, { mine: isMine, label: senderText });
  if (face) {
    const f = document.createElement('span');
    f.className = 'circle-view__face';
    f.setAttribute('aria-hidden', 'true');   // the name is in the bubble; a screen reader should not hear it twice
    f.textContent = face.initial;
    if (face.colour) { f.style.background = face.colour.avatar; f.dataset.colour = face.colour.id; }
    el.appendChild(f);
  }
  el.appendChild(col);

  // The item's small kind chip (the shared item-kind vocabulary, the same icon and word as an embed chip of that
  // type). Plain chat carries none.
  const kindChip = itemKindChip(row.event?.payload?.kind);
  if (kindChip) {
    const tag = document.createElement('span');
    tag.className = 'circle-view__bubble-kind';
    tag.dataset.kind = kindChip.type;
    tag.textContent = `${kindChip.icon} ${tr(kindChip.labelKey)}`;
    body.appendChild(tag);
  }

  // A row with no text of its own falls back to a label for its TYPE — and if no such label is declared,
  // to NOTHING. `tr` returns the key when it cannot resolve one, so this used to print
  // `circle.streamAction.<type>` at the person: a raw key in a chat bubble, which invariant 8 forbids and
  // which only got likelier as more item types reached the circle store. An unlabelled row says nothing
  // rather than saying its own key.
  const typeKey = `circle.streamAction.${row.type ?? 'unknown'}`;
  const typeLabel = tr(typeKey);
  const fullText = pickRowText(row) ?? (typeLabel === typeKey ? '' : typeLabel) ?? '';
  // a file said in words (chatLineFile): its name, then what it is ("Text file"), in place of the line's own text and
  // of a box inside the bubble. A picture keeps showing itself (its card, below).
  const cardEmbed = row.event?.payload?.card;
  const file = chatLineFile(cardEmbed, fullText);
  // every file is said in words, a picture too (its thumbnail above them): its name once, never its mime, its size in
  // pixels or a kind icon (Frits 2026-12-27). What the line says beside the file (`file.text`) stays under it.
  const fileInWords = !!file;
  if (fileInWords) body.appendChild(paintFileInWords(file, cardEmbed, { tr, media: withPoster(media, row.event?.actor ?? null) }));
  const text = document.createElement('div');
  text.className = 'circle-view__bubble-text';
  // Chunk long BOT bubbles (verify-summary et al.) to a preview + a "Show more" toggle; short bubbles and
  // non-bot lines render whole. Same chunkBubble the mobile shell uses → identical truncation.
  const isBot = row.event?.actor === 'bot';
  const { head, rest } = isBot ? chunkBubble(fullText) : { head: fullText, rest: '' };
  if (fileInWords) {
    // the file's words stand for the line; words said beside it stay
    if (file.text) { text.textContent = file.text; body.appendChild(text); }
  }
  else if (rest === '') { text.textContent = fullText; body.appendChild(text); }
  else {
    let open = false;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'cc-btn cc-btn--quiet circle-view__bubble-more';
    const paint = () => {
      text.textContent = open ? fullText : `${head}…`;
      toggle.textContent = tr(open ? 'circle.bubble.show_less' : 'circle.bubble.show_more');
    };
    toggle.addEventListener('click', () => { open = !open; paint(); });
    paint();
    body.appendChild(text);
    body.appendChild(toggle);
  }

  // A message carrying an embed CARD (`payload.card`) renders it through the shared domAdapter
  // branch, which already knows every variant: a photo (`media-card`), an appointment (`time-card`),
  // a shared item (`item-card`), a file (`file-card`). This used to test `kind === 'media-card'`
  // explicitly, so the other three rendered as nothing — the adapter could paint them all along.
  // `media.opener` opens a photo's sealed inline thumbnail; no opener (or a wrong key) → the chip's
  // placeholder. Best-effort: a chip failure never eats the bubble.
  if (!fileInWords && cardEmbed && typeof cardEmbed.kind === 'string' && cardEmbed.kind.endsWith('-card')) {
    try {
      body.appendChild(renderToDom(
        { kind: 'embed-card', embed: cardEmbed, messageId: row.id, lifecycleState: 'live' },
        // the card's View asks the message's author for a file this device does not hold
        { doc: document, media: withPoster(media, row.event?.actor ?? null), t: tr },
      ));
    } catch { /* placeholder-less failure — the text line stands */ }
  }

  // Per-answer transparency badge (the site's `.msg .src` pattern) — how a BOT answer
  // came about (which layer, whether the language model was used). Rendered ONLY when the
  // message carries `payload.provenance`, and only on bot rows: a string renders verbatim
  // (a pipeline-stamped, already-localized note), an object `{ llmUsed }` localizes here.
  // SEAM: nothing stamps provenance onto circle bot replies yet, so today the badge stays
  // dormant — it lights up once the answer pipeline carries its layer/LLM provenance. It is
  // never fabricated.
  const provenance = row.event?.payload?.provenance;
  if (provenance != null && row.event?.actor === 'bot') {
    const prov = document.createElement('div');
    prov.className = 'circle-view__bubble-provenance';
    if (typeof provenance === 'string') {
      prov.textContent = provenance;
    } else {
      prov.textContent = tr(provenance.llmUsed ? 'circle.view.provenance_llm' : 'circle.view.provenance_direct');
    }
    body.appendChild(prov);
  }

  // Per-row action chips (Ik help / Negeer / Ik doe ze …).  Substrate
  // already picks the right set per row kind.  The owner-only "entrust"
  // (mandate) action rides the same seam, gated by the viewer signals.
  const rowIsOwn = localActor != null && row?.actor === localActor;
  const actions = actionsForStreamRow(row, { viewerWebid, isAdmin: viewerIsAdmin, isOwn: rowIsOwn, availability });
  if (actions.length) {
    const actRow = document.createElement('div');
    actRow.className = 'circle-view__bubble-actions';
    for (const a of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'circle-view__bubble-action';
      if (a.action === 'mandate') btn.classList.add('circle-view__bubble-action--mandate');
      btn.dataset.action = a.action;
      if (a.disabled) btn.disabled = true;
      btn.textContent = tr(a.label);
      btn.addEventListener('click', () => {
        if (typeof onAction === 'function') onAction(a, row);
      });
      actRow.appendChild(btn);
    }
    body.appendChild(actRow);
  }

  // Mandate legibility — when a task row carries issued mandates
  // (`source.taskGrants`, best-effort on the event payload), show who holds what,
  // noting they lift when the task closes. Compact; the authoritative source is
  // the task item's `source.taskGrants` (surfaced when the row payload carries it).
  const taskGrants = row.event?.payload?.taskGrants
    ?? row.event?.payload?.source?.taskGrants
    ?? null;
  if (Array.isArray(taskGrants) && taskGrants.length) {
    body.appendChild(renderMandateLegibility(taskGrants, { t: tr }));
  }

  // embeds[] — cross-object "See also" chips the message carries (a bot reply
  // referencing the task/event it acted on). Title rides the embed → no resolve.
  const msgEmbeds = embedChipsOf(row.event?.payload);
  if (msgEmbeds.length) {
    const wrap = document.createElement('div');
    wrap.className = 'circle-view__embeds';
    const heading = document.createElement('span');
    heading.className = 'circle-view__embeds-label';
    heading.textContent = tr('circle.embed.see_also');
    wrap.appendChild(heading);
    for (const e of msgEmbeds) {
      const screen = screenForEmbedType(e.type);
      const tappable = !!(screen && !e.locked && typeof onEmbedOpen === 'function');
      const chip = document.createElement(tappable ? 'button' : 'span');
      if (tappable) chip.type = 'button';
      chip.className = `circle-view__embed circle-view__embed--${e.type}${tappable ? ' circle-view__embed--tappable' : ''}`;
      chip.dataset.ref = e.ref;
      const typeKey = embedTypeLabelKey(e.type);
      const typeLabel = tr(typeKey);
      const typeText = (typeLabel && typeLabel !== typeKey) ? typeLabel : e.type;
      chip.textContent = `${e.icon} ${typeText}: ${e.label ?? shortRef(e.ref)}`;
      if (tappable) chip.addEventListener('click', () => onEmbedOpen({ type: e.type, ref: e.ref, screen }));
      wrap.appendChild(chip);
    }
    body.appendChild(wrap);
  }

  // S6.A — manifest-driven inline buttons (the resurrected "inline menu"): an op
  // per item the bot's reply carried (Claim / Mark complete / RSVP …), gated by
  // appliesTo upstream. Tap dispatches the op against the item.
  const embedButtons = Array.isArray(row.event?.payload?.buttons) ? row.event.payload.buttons : [];
  if (embedButtons.length && typeof onEmbedButton === 'function') {
    const bRow = document.createElement('div');
    bRow.className = 'circle-view__bubble-actions circle-view__embed-buttons';
    for (const b of embedButtons) {
      if (!b?.opId && !b?.screen && !b?.action) continue;   // `action` = a non-circle bot's callback (general in-chat menus)
      const btn = document.createElement('button');
      btn.type = 'button';
      // S6.B — a screen button opens a panel; an inline button dispatches an op.
      const isScreen = !!b.screen;
      // Bulletin restyle — a consent-card button carries `variant` so the "ja, doorsturen"
      // (primary, filled ink) / "nee, ik kies zelf" (secondary, ink-outline) pair reads right.
      const variantCls = b.variant === 'primary' ? ' circle-view__consent-btn--primary'
        : b.variant === 'secondary' ? ' circle-view__consent-btn--secondary' : '';
      btn.className = `circle-view__bubble-action circle-view__embed-button${isScreen ? ' circle-view__screen-button' : ''}${variantCls}`;
      if (b.opId) btn.dataset.opId = b.opId;
      if (b.itemId != null) btn.dataset.itemId = String(b.itemId);
      if (b.screen) btn.dataset.screen = b.screen;
      // A `labelKey` is resolved; a literal `label` is printed as given. An op that declares neither
      // shows its id, which is honest and ugly enough to get noticed — the state 31 pinboard buttons were
      // in while `labelKey` was validated and read by nothing.
      // A button whose op the circle greys (`embedButtonsForReply` → the one fold) is shown but cannot be pressed.
      if (b.disabled) btn.disabled = true;
      btn.textContent = embedButtonText(b, tr);
      btn.addEventListener('click', () => onEmbedButton(b));   // pass the whole button so a non-circle source survives
      bRow.appendChild(btn);
    }
    if (bRow.childNodes.length) body.appendChild(bRow);
  }

  // δ.2 — delivery-state icon for locally-sent chat messages.  Only
  // surfaces when (a) the host supplied a lookup and (b) the bubble is a
  // locally-authored chat-message (`isMine`; other row kinds — circle-post
  // mirrors etc. — never have delivery state).  The happy path
  // ('sent' / null) renders nothing so it doesn't clutter the timeline.
  // Bulletin restyle: the icon now sits in the bottom meta line (below),
  // keeping its existing classes/roles.
  // Delivery state, driven by the SHARED presentation table (`deliverySettings.js`) rather than an
  // if/else per state. The chain this replaced knew three states and would have rendered the far-end ones
  // — `reached-device`, `stored` — as silence, in the one place they are worth showing.
  // THE ONE GREY LINE under the bubble (chatLineFoot): who can read it · how far my own line got · when. Always there,
  // never pills; the separators are the look's (`--chat-foot-join`, between the parts). The delivery part is the ONE
  // chip builder (`buildDeliveryChip`), so the in-place repaint below draws the same thing.
  const foot = chatLineFoot(row, {
    mine: isMine,
    delivery: typeof deliveryStateFor === 'function' && isMine ? {
      state: deliveryStateFor(row.id),
      reason: typeof deliveryReasonFor === 'function' ? deliveryReasonFor(row.id) : null,
      waiting: typeof deliveryWaitingFor === 'function' ? deliveryWaitingFor(row.id) : null,
      relayGaveUp: typeof deliveryRelayGaveUpFor === 'function' ? deliveryRelayGaveUpFor(row.id) : null,
    } : null,
  });
  // the line's menu: the rows the shared menu module says (`messageMenuRows`: "Report message" on someone else's line,
  // to the circle's admins). Reporting is a safety path, so it is reached four ways: a right-click (a long press in
  // Chrome on Android fires the same event; iOS Safari does not), the "⋯" button on the line (always shown where there
  // is no hover), and the keyboard: the line takes focus, the ContextMenu key or Shift+F10 opens it. No rows = no menu,
  // no button, no focus stop; the browser's own menu stays.
  const menuRows = messageMenuRows(row, { mine: rowIsOwn || isMine, canReport: typeof onReportMessage === 'function' });
  if (menuRows.length) {
    const acts = { report: () => onReportMessage(row.id, row) };
    const openLineMenu = () => openMenu({
      title: senderText ?? '',
      className: 'circle-view__message-menu', t: tr,
      rows: menuRows.filter((r) => typeof acts[r.id] === 'function').map((r) => ({
        label: tr(r.labelKey), sub: r.subKey ? tr(r.subKey) : null, opens: r.opens, danger: r.danger,
        className: 'circle-view__message-menu-item', dataset: { action: r.id }, onPress: acts[r.id],
      })),
    });
    el.tabIndex = 0;
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); openLineMenu(); });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;   // a button inside the line keeps its own keys
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); openLineMenu(); }
    });
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'cc-btn cc-btn--ghost circle-view__line-more';   // a text button of the family (BUTTON_LOOK)
    more.textContent = '⋯';
    more.setAttribute('aria-label', tr('circle.message_menu.open'));
    more.addEventListener('click', openLineMenu);
    el.appendChild(more);
  }

  if (foot.parts.length) {
    const meta = document.createElement('div');
    meta.className = `circle-view__bubble-meta circle-view__bubble-meta--${foot.align}`;
    for (const part of foot.parts) {
      let node = null;
      if (part.part === 'audience') {
        node = document.createElement('span');
        node.className = `circle-view__scope circle-view__scope--${part.scope}`;
        node.textContent = tr(part.key);
      } else if (part.part === 'delivery') {
        node = buildDeliveryChip(deliveryStateFor(row.id), {
          tr, onRetryDelivery, rowId: row.id,
          reason: typeof deliveryReasonFor === 'function' ? deliveryReasonFor(row.id) : null,
          waiting: typeof deliveryWaitingFor === 'function' ? deliveryWaitingFor(row.id) : null,
          relayGaveUp: typeof deliveryRelayGaveUpFor === 'function' ? deliveryRelayGaveUpFor(row.id) : null,
        });
      } else if (part.part === 'time') {
        node = document.createElement('span');
        node.className = 'circle-view__bubble-time';
        node.textContent = part.text;
      }
      if (node) { node.classList.add('circle-view__foot-part'); meta.appendChild(node); }
    }
    col.appendChild(meta);
  }

  return el;
}

/**
 * A file in a bubble, said in words (chatLineFile): a picture's thumbnail first (the sealed inline one, opened with the
 * circle's key by the shared card renderer's `mediaThumbnail`), then its name — a text button that opens it when this
 * device can (the circle's gated read, `media.openFull`) — and under it what it is ("Text file", "Picture").
 */
function paintFileInWords(file, card, { tr, media }) {
  const box = document.createElement('div');
  box.className = 'circle-view__file';
  const line = card?.snapshot?.source && typeof card.snapshot.source === 'object' ? card.snapshot.source : null;
  const canOpen = !!(line && typeof media?.openFull === 'function');
  const open = () => openMediaLightbox(document, { openFull: media.openFull, line, mime: line.enc?.mime ?? card.snapshot?.mime, alt: file.name, t: tr });
  if (file.picture) {
    const thumb = mediaThumbnail(document, card, { opener: media?.opener, alt: file.name });
    if (thumb) {
      if (canOpen) { thumb.classList.add('cc-media-thumb--clickable'); thumb.addEventListener('click', open); }
      box.appendChild(thumb);
    }
  }
  const name = document.createElement(canOpen ? 'button' : 'span');
  name.className = 'circle-view__file-name';
  if (canOpen) name.classList.add('cc-btn', 'cc-btn--ghost');   // a text button: the ghost kind (uiParts.js BUTTON_LOOK)
  name.textContent = file.name || tr(file.kindKey);
  if (canOpen) {
    name.type = 'button';
    name.addEventListener('click', open);
  }
  box.appendChild(name);
  if (file.name) {
    const kind = document.createElement('span');
    kind.className = 'circle-view__file-kind';
    kind.textContent = tr(file.kindKey);
    box.appendChild(kind);
  }
  return box;
}

/**
 * Inline multi-field form bubble (web analog of mobile's `MultiFieldFormBubble`). Renders a titled card
 * with one labelled input per missing field + a submit button that stays disabled until every field has a
 * value. On submit it calls `onFormSubmit(values)` — the host completes the dispatch via
 * `completeMultiFieldFollowUp`. Pure DOM; no module state.
 *
 * @param {import('@onderling/kring-host/followUp').PendingFormFollowUp} pending
 * @param {{ tr: function, onFormSubmit: (values: Object<string,string>) => void }} ctx
 */
function renderPendingForm(pending, { tr, onFormSubmit }) {
  const fields = Array.isArray(pending?.fields) ? pending.fields : [];
  const values = Object.create(null);

  const form = document.createElement('form');
  form.className = 'circle-view__form';
  form.setAttribute('autocomplete', 'off');

  if (pending?.title) {
    const title = document.createElement('div');
    title.className = 'circle-view__form-title';
    title.textContent = pending.title;
    form.appendChild(title);
  }

  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'circle-view__form-submit';
  submit.textContent = tr('chat.form_submit');

  // All fields are required (they're the op's missing required params) → submit enabled only once every
  // field is non-empty. Mirrors mobile's MultiFieldFormBubble gating.
  const refreshSubmit = () => {
    const allFilled = fields.every((f) => String(values[f.name] ?? '').trim() !== '');
    submit.disabled = !allFilled;
  };

  for (const f of fields) {
    const wrap = document.createElement('label');
    wrap.className = 'circle-view__form-field';

    const label = document.createElement('span');
    label.className = 'circle-view__form-label';
    label.textContent = f.label || f.name;
    wrap.appendChild(label);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'circle-view__form-input';
    input.name = f.name;
    input.dataset.field = f.name;
    if (f.placeholder) input.placeholder = f.placeholder;
    input.addEventListener('input', () => { values[f.name] = input.value; refreshSubmit(); });
    wrap.appendChild(input);

    form.appendChild(wrap);
  }

  form.appendChild(submit);
  refreshSubmit();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    onFormSubmit({ ...values });
  });

  return form;
}

function renderDayDivider(ts, tr) {
  const el = document.createElement('div');
  el.className = 'circle-view__day';
  el.textContent = formatDayLabel(ts, tr);
  return el;
}

function dayKeyOf(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return 'unknown';
  const d = new Date(ts);
  // YYYY-MM-DD — local-time day key (avoid UTC drift across timezones).
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function formatDayLabel(ts, tr) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();
  if (sameDay)     return tr('circle.view.day_today');
  if (isYesterday) return tr('circle.view.day_yesterday');
  return d.toLocaleDateString();
}

// D / Surface 2 — the ⋯ overflow roster is PROJECTED from `manifest.actions`
// via the shared `circleActions` selector, NOT a hardcoded list (the old
// `MORE_ITEMS` literal is gone — invariants #1/#3/#4).  The roster carries the
// order + locale keys + `requires`/`platforms` gates ONCE, in the manifest.
//
// An item shows iff (a) its `requires` gate passes for `policy` AND its
// `platforms` includes web (both handled by `circleActions({policy, platform:'web'})`)
// AND (b) the host wired a `more[id]` callback for it.  Keyed by the projected
// action id, so the host's `more` object keys match the manifest ids directly
// (the mobile shell projects the SAME roster → web ≡ mobile by construction).
function collectMoreActions(more, tr, policy, availability = null, viewerIsAdmin = false) {
  if (!more || typeof more !== 'object') return [];
  const out = [];
  for (const row of moreMenuRows(circleActions(basisManifest, { policy, platform: 'web', availability, isAdmin: viewerIsAdmin }))) {
    const fn = more[row.id];
    if (typeof fn === 'function') {
      out.push({
        id: row.id, label: tr(row.labelKey), run: fn, opens: row.opens,
        ...(row.disabled ? { disabled: true } : {}),
        // why it cannot be used yet (an admin-only entry while the roster is unknown) — said under it, not a dead click
        ...(row.reasonKey ? { reason: tr(row.reasonKey) } : {}),
      });
    }
  }
  return out;
}

/** The "On your list" block: hidden until the read answers with at least one entry (the phone's block, alike). */
function paintOnYourList(load, tr) {
  const block = document.createElement('section');
  block.className = 'circle-view__on-your-list';
  block.dataset.testid = 'circle-detail-on-your-list';
  block.hidden = true;
  Promise.resolve().then(load).then((entries) => {
    const list = Array.isArray(entries) ? entries : [];
    if (!list.length) return;
    const title = document.createElement('h3');
    title.className = 'circle-view__on-your-list-title';
    title.textContent = tr('circle.on_your_list');
    block.appendChild(title);
    for (const e of list) {
      const row = document.createElement('div');
      row.className = 'circle-view__on-your-list-row';
      row.textContent = e?.text || e?.title || e?.label || String(e?.id ?? '');
      block.appendChild(row);
    }
    block.hidden = false;
  }, () => { /* no read, no block */ });
  return block;
}

