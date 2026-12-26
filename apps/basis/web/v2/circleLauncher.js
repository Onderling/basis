/**
 * basis v2 — circle launcher (web DOM renderer).
 *
 * Pure render over a circle list; the host injects data + handlers +
 * `t`. Mirrors the `renderSidebar(container, ctx)` pattern. No data
 * fetching, no agent — that lives in the host boot (`circleApp.js`), so
 * this stays unit-testable under happy-dom.
 */

import { circleTint } from '../../src/v2/theme.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { splitBySight, SIGHT } from '../../src/v2/circleSight.js';
import { bootFailureNotice, storedValueRefusedNotice } from '../../src/v2/bootFailure.js';
import { circleRowView } from '../../src/v2/listRows.js';
import { paintListRow, paintListHeader, applyNameFilter, carryFilter } from './listRow.js';
import { openAddWindow, addRows } from './addWindow.js';

// β.3 — fixed display order for circle-kind section headers; anything not in
// this list is bucketed under 'other' (last).  Mirrors the values produced by
// the create wizard + circleModel.normalizeCircle (`raw.kind ?? raw.tone`).
const KIND_ORDER = ['household', 'neighbourhood', 'friends'];

export function renderCircleLauncher(container, {
  circles = [],
  // per-circle preview map ({subtitle, ts, unread}); host computes
  // via `buildTilePreviews` over the EventLog.  Null/absent → tiles show
  // the member-count fallback (current behaviour).
  previews = null,
  // followup — per-circle pending proposal counts keyed by id.
  // Host computes via `pendingApprovers` for circles with admin-approval
  // axes.  Tiles show a yellow voorstellen badge when > 0.
  proposals = null,
  // β.5 — per-circle "pin to top" map ({circleId: true}).  Pinned tiles
  // float to the top of their kind section without escaping the β.3
  // grouping invariant.  Host loads via circlePinStore at boot.
  pinnedMap = {},
  t,
  onOpenCircle,
  // the list's "+ Add" window, as the manifest declares it (`addWindowFor(manifest, 'circles')`: "Make a circle", "I have
  // an invitation"), and what a tap on one of its rows does (`onAddRow(row)`, the host runs the row's target)
  addWindow = null,
  onAddRow = null,
  // β.5 — per-tile context-menu callbacks.  When absent, right-click is
  // a no-op (so headless usage / tests that don't pass handlers still
  // behave).  Every handler is `(circleId) => void`.
  onPin,
  onMute,
  onSettings,
  onLeave,
  // β.5 — per-circle mute flag map ({circleId: true}) so the menu can
  // toggle the label between Mute / Unmute.  Host derives this from the
  // memberOverride store (chatOff flag); absent = treat as unmuted.
  mutedMap = {},
  // OPBERGEN (Frits 2026-09-24): the person's put-away marks ({circleId: {putAway, at}}) and this device's kring
  // opt-out; both fold a circle out of the list (`circleSight.js`). `onPutAway(circleId, putAway)` toggles the mark.
  sights = {},
  kringOn = null,
  onPutAway,
  loading = false,
  // A failed agent boot, said HERE — the surface a person is looking at. Without it a dead boot and an
  // empty account paint the same "No circles yet.", and people conclude their data is gone.
  bootFailure = null,
  // A save the person made that was refused because the value it would replace could not be opened (L1115), and the
  // "try again" a start failure may offer (`bootFailureNotice`): a fresh start of the app.
  storedRefusal = false,
  onDismissStoredRefusal = null,
  // Data on this device that a store could not read (kept, never saved over): `storeNoticeView`'s words, or null.
  storeNotice = null,
  onRetryBoot = null,
  onStartOver = null,
  // The circles an admin removed this person from (`loadRemovedCircles`): tiles of their own, marked, read-only, until
  // the person closes them from inside the circle. No context menu — pin, mute and leave mean nothing there.
  removedCircles = [],
} = {}) {
  const tr = translatorOr(t, 'circleLauncher.js');
  const carried = carryFilter(container, 'circles');
  container.innerHTML = '';
  container.classList.add('circle-launcher');

  // THE HEADER, the same as Contacts' (one row, one header): the title, the name filter, and ONE "+ Add" that opens the
  // window with "Make a circle" and "I have an invitation" (Frits's point b, 2026-12-23: the two stacked buttons sat
  // awkwardly), in the same place whatever the number of circles. Not while loading.
  const anyRow = circles.length + removedCircles.length > 0;
  const noneText = (query) => tr('circle.launcher.filter_none', { query });
  const canAdd = Boolean(addWindow) && typeof onAddRow === 'function';
  container.appendChild(paintListHeader({ list: 'circles',
    title: tr('circle.title'),
    titleClass: 'circle-launcher__title',
    filterHint: !loading && anyRow ? tr('circle.launcher.filter_hint') : null,
    query: carried.query,
    onQuery: (q) => applyNameFilter(container, q, { noneText }),
    button: loading || !canAdd ? null : { label: tr(addWindow.buttonKey), className: 'circle-launcher__add', onPress: () => openAddWindow(addWindow, { t: tr, onRow: onAddRow }) },
  }));

  // β.1 — top-row Stream/Availability/Hop/Nearby/My-things buttons removed;
  // those surfaces are now reachable via the Screens + Mij tabs.

  if (loading) {
    const l = document.createElement('div');
    l.className = 'circle-launcher__loading';
    l.textContent = tr('circle.loading');
    container.appendChild(l);
    return container;
  }

  const bootNotice = bootFailureNotice(bootFailure);
  if (bootNotice) {
    const failed = document.createElement('div');
    failed.className = 'circle-launcher__boot-failed';
    failed.setAttribute('role', 'alert');
    failed.textContent = tr(bootNotice.key, bootNotice.params);
    container.appendChild(failed);
    if (bootNotice.retry && typeof onRetryBoot === 'function') {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'cc-btn cc-btn--primary circle-launcher__boot-retry';
      retry.textContent = tr('circle.boot_retry');
      retry.addEventListener('click', () => onRetryBoot());
      container.appendChild(retry);
    }
    // the way out when trying again does not help (L1115): second, after "Try again"
    if (bootNotice.startOver && typeof onStartOver === 'function') {
      const over = document.createElement('button');
      over.type = 'button';
      over.className = 'cc-btn cc-btn--quiet circle-launcher__start-over';
      over.textContent = tr('circle.start_over.button');
      over.addEventListener('click', () => onStartOver());
      container.appendChild(over);
    }
  }
  if (storedRefusal) {
    const refused = document.createElement('div');
    refused.className = 'circle-launcher__boot-failed';
    refused.setAttribute('role', 'alert');
    const n = storedValueRefusedNotice();
    refused.textContent = tr(n.key, n.params);
    container.appendChild(refused);
    // said once: the person dismisses it, and it does not come back this session
    if (typeof onDismissStoredRefusal === 'function') {
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'cc-btn cc-btn--quiet circle-launcher__refusal-ok';
      ok.textContent = tr('circle.stored_value_unreadable_ok');
      ok.addEventListener('click', () => onDismissStoredRefusal());
      container.appendChild(ok);
    }
  }
  if (storeNotice) {
    const notice = document.createElement('div');
    notice.className = 'circle-launcher__boot-failed circle-launcher__store-notice';
    notice.setAttribute('role', 'alert');
    notice.textContent = `${storeNotice.text} ${storeNotice.cost}`;
    container.appendChild(notice);
  }
  if (!circles.length && !bootFailure) {
    const empty = document.createElement('div');
    empty.className = 'circle-launcher__empty';
    empty.textContent = tr('circle.empty');
    container.appendChild(empty);
    // with no circle yet, the window's two choices stand in the empty list itself: a newcomer needs no extra tap
    if (canAdd) {
      const rows = document.createElement('div');
      rows.className = 'circle-launcher__add-rows';
      for (const row of addRows(addWindow, { t: tr, onRow: onAddRow })) rows.appendChild(row);
      container.appendChild(rows);
    }
  }

  // OPBERGEN — what is out of sight folds away below the list (shown · put away · not on this device, one fact).
  const { shown: inSight, folded } = splitBySight(circles, { sights, kringOn: typeof kringOn === 'function' ? kringOn : () => true });

  // β.2 — sort by recent activity (preview.ts desc); stable name tiebreak.
  const sorted = [...inSight].sort((a, b) => {
    const ta = previews?.[a.id]?.ts ?? 0;
    const tb = previews?.[b.id]?.ts ?? 0;
    if (tb !== ta) return tb - ta;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  // β.5 — partition pinned + unpinned (within the already-sorted list, so
  // β.2 ordering applies among pins, then again among unpins).  The
  // partitioning happens BEFORE β.3 grouping so a pin can't escape its
  // kind section — pins float to the top of their own section only.
  const pinned = sorted.filter((c) => pinnedMap?.[c.id]);
  const unpinned = sorted.filter((c) => !pinnedMap?.[c.id]);
  const ordered = [...pinned, ...unpinned];

  // β.3 — group by circle kind in KIND_ORDER, then 'other'.  When all circles
  // share a single kind the headers are skipped (degenerate-case parity with
  // the pre-β.3 flat list look).
  const groups = new Map();
  for (const c of ordered) {
    const k = KIND_ORDER.includes(c.kind) ? c.kind : 'other';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const orderedKinds = [...KIND_ORDER, 'other'].filter((k) => groups.has(k));
  const showHeaders = orderedKinds.length > 1;

  const tileHandlers = { onOpenCircle, onPin, onMute, onSettings, onLeave, onPutAway };

  if (showHeaders) {
    for (const kind of orderedKinds) {
      const section = document.createElement('section');
      section.className = 'circle-launcher__section';
      section.dataset.kind = kind;
      section.dataset.rowGroup = kind;
      const title = document.createElement('h3');
      title.className = 'circle-launcher__section-title';
      title.textContent = tr(`circle.kind.${kind}`);
      section.appendChild(title);
      const list = document.createElement('div');
      list.className = 'circle-launcher__list';
      for (const c of groups.get(kind)) {
        list.appendChild(renderTile(c, {
          previews, proposals, pinnedMap, mutedMap, sights, tr, handlers: tileHandlers,
        }));
      }
      section.appendChild(list);
      container.appendChild(section);
    }
  } else {
    const list = document.createElement('div');
    list.className = 'circle-launcher__list';
    for (const c of ordered) {
      list.appendChild(renderTile(c, {
        previews, proposals, pinnedMap, mutedMap, sights, tr, handlers: tileHandlers,
      }));
    }
    container.appendChild(list);
  }

  if (removedCircles.length > 0) {
    const list = document.createElement('div');
    list.className = 'circle-launcher__list circle-launcher__list--removed';
    list.dataset.rowGroup = 'removed';
    for (const c of removedCircles) {
      // the shared row says the removal on its line (`circleRowView`)
      const tile = renderTile({ ...c, removed: true, memberCount: null }, { previews: null, proposals: null, pinnedMap: {}, mutedMap: {}, sights: {}, tr, handlers: { onOpenCircle } });
      tile.classList.add('is-removed');
      tile.dataset.removed = 'true';
      const mark = document.createElement('span');
      mark.className = 'circle-tile__removed';
      mark.textContent = tr('circle.membership.removed_mark');
      tile.appendChild(mark);
      list.appendChild(tile);
    }
    container.appendChild(list);
  }

  // The fold: put away (the person's mark) and not on this device (the kring opt-out), each tile saying which.
  if (folded.length > 0) {
    const fold = document.createElement('details');
    fold.className = 'circle-launcher__fold';
    fold.dataset.rowGroup = 'folded';
    const sum = document.createElement('summary');
    sum.className = 'circle-launcher__fold-title';
    sum.textContent = tr('circle.launcher.fold', { count: folded.length });
    fold.appendChild(sum);
    const list = document.createElement('div');
    list.className = 'circle-launcher__list circle-launcher__list--folded';
    for (const c of folded) {
      const tile = renderTile(c, { previews, proposals, pinnedMap, mutedMap, sights, tr, handlers: tileHandlers });
      tile.dataset.sight = c.sight;
      const note = document.createElement('span');
      note.className = 'circle-tile__sight';
      note.textContent = tr(c.sight === SIGHT.notHere ? 'circle.launcher.not_here' : 'circle.launcher.put_away');
      tile.appendChild(note);
      list.appendChild(tile);
    }
    fold.appendChild(list);
    container.appendChild(fold);
  }

  applyNameFilter(container, carried.query, { noneText });
  carried.restore();
  return container;
}

/** Render one circle tile.  Extracted in β.3 so grouped + flat paths share it. */
function renderTile(c, { previews, proposals, pinnedMap, mutedMap, sights = {}, tr, handlers }) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'circle-tile';
  tile.dataset.circleId = c.id;
  if (c.kind) tile.dataset.kind = c.kind;
  const isPinned = Boolean(pinnedMap?.[c.id]);
  if (isPinned) tile.classList.add('is-pinned');

  // THE SHARED ROW (Circles and Contacts are one kind of list): the initial on the circle's tint, the name, one line
  // (the removal, the leave on its way, what was said last, the member count: `circleRowView`), the unread count
  const row = circleRowView(c, { preview: previews ? previews[c.id] : null }, tr);
  paintListRow(tile, row, {
    hooks: { face: 'circle-tile__avatar', body: 'circle-tile__body', name: 'circle-tile__name', line: 'circle-tile__meta', unread: 'circle-tile__unread' },
    paintFace: (slot) => { slot.style.background = circleTint(c.id); slot.textContent = row.initial; },
    unreadLabel: tr('circle.tile_unread', { count: row.unread }),
  });
  // left on this device, the leave handed to the main device to sign: the tile says so until the signed leave lands
  if (c.leaving) {
    tile.classList.add('is-leaving');
    tile.dataset.leaving = c.leaving.held ? 'held' : 'forwarded';
  }

  // pending-voorstellen badge (yellow) when this circle
  // has admin-approval proposals waiting on me.
  const pending = proposals && Number(proposals[c.id]) > 0 ? Number(proposals[c.id]) : 0;
  if (pending > 0) {
    const vb = document.createElement('span');
    vb.className = 'circle-tile__proposals';
    vb.setAttribute('aria-label', tr('circle.tile_proposals', { count: pending }));
    vb.textContent = String(pending);
    // its tap leads to where the proposal is answered: the circle's settings
    if (typeof handlers?.onSettings === 'function') {
      vb.setAttribute('role', 'button');
      vb.tabIndex = 0;
      vb.addEventListener('click', (e) => { e.stopPropagation(); handlers.onSettings(c.id); });
    }
    tile.appendChild(vb);
  }

  // β.5 — pin indicator (small glyph in the top-right corner of pinned tiles).
  if (isPinned) {
    const pinIndicator = document.createElement('span');
    pinIndicator.className = 'circle-tile__pin-indicator';
    pinIndicator.setAttribute('aria-hidden', 'true');
    pinIndicator.textContent = '\u{1F4CC}'; // 📌
    tile.appendChild(pinIndicator);
  }

  tile.addEventListener('click', () => {
    if (typeof handlers?.onOpenCircle === 'function') handlers.onOpenCircle(c.id, c);
  });

  // β.5 — right-click opens the per-tile context menu (pin / mute /
  // settings / leave).  Suppressed when no menu handlers are wired so
  // legacy callers (and tests not exercising this path) keep the
  // native browser menu.
  const hasMenuHandlers = ['onPin', 'onMute', 'onSettings', 'onLeave', 'onPutAway']
    .some((k) => typeof handlers?.[k] === 'function');
  if (hasMenuHandlers) {
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openTileMenu(tile, c, { pinnedMap, mutedMap, sights, tr, handlers });
    });
  }

  return tile;
}

/**
 * β.5 — open the per-tile context menu next to `tile`.  Dismisses any
 * previously-open menu first (only one menu open at a time, anywhere in
 * the launcher).  Outside-click and Escape close the menu.
 */
function openTileMenu(tile, circle, { pinnedMap, mutedMap, sights = {}, tr, handlers }) {
  // Remove any existing menu first (single-instance).
  for (const old of document.querySelectorAll('.circle-launcher__tile-menu')) {
    old.remove();
  }

  const menu = document.createElement('div');
  menu.className = 'circle-launcher__tile-menu';
  menu.setAttribute('role', 'menu');
  menu.dataset.circleId = circle.id;
  // Position next to the tile (absolute, container = body for simplicity).
  // CSS handles the visual styling; we just stamp coords so the menu
  // sits beside the tile rather than at (0,0).
  const rect = tile.getBoundingClientRect();
  const scrollX = (typeof window !== 'undefined' && window.scrollX) || 0;
  const scrollY = (typeof window !== 'undefined' && window.scrollY) || 0;
  menu.style.left = `${rect.right + scrollX - 4}px`;
  menu.style.top  = `${rect.top + scrollY + 4}px`;

  const close = () => {
    menu.remove();
    document.removeEventListener('click', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
  };
  function onOutside(e) {
    if (!menu.contains(e.target)) close();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }

  const isPinned = Boolean(pinnedMap?.[circle.id]);
  const isMuted  = Boolean(mutedMap?.[circle.id]);

  const items = [
    {
      action: 'pin',
      label: tr(isPinned ? 'circle.tile.menu.unpin' : 'circle.tile.menu.pin'),
      handler: handlers.onPin,
    },
    {
      action: 'mute',
      label: tr(isMuted ? 'circle.tile.menu.unmute' : 'circle.tile.menu.mute'),
      handler: handlers.onMute,
    },
    {
      action: 'settings',
      label: tr('circle.tile.menu.settings'),
      handler: handlers.onSettings,
    },
    // OPBERGEN: out of sight on every device (and it wakes nobody) — or back into the list. Not for a circle this
    // device does not hold (that one is the kring opt-out, on My data).
    ...((circle.sight === SIGHT.notHere || typeof handlers.onPutAway !== 'function') ? [] : [{
      action: 'put-away',
      label: tr(sights?.[circle.id]?.putAway === true ? 'circle.tile.menu.take_out' : 'circle.tile.menu.put_away'),
      handler: (id) => handlers.onPutAway(id, sights?.[id]?.putAway !== true),
    }]),
    {
      action: 'leave',
      label: tr('circle.tile.menu.leave'),
      handler: handlers.onLeave,
    },
  ];

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'circle-launcher__tile-menu-item';
    btn.dataset.action = item.action;
    btn.setAttribute('role', 'menuitem');
    btn.textContent = item.label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      if (typeof item.handler === 'function') item.handler(circle.id, circle);
    });
    menu.appendChild(btn);
  }

  document.body.appendChild(menu);
  // Defer outside/Escape listeners by a tick so the contextmenu event
  // that opened the menu doesn't immediately close it.
  setTimeout(() => {
    document.addEventListener('click', onOutside, true);
    document.addEventListener('keydown', onKey, true);
  }, 0);
}

/**
 * Is the circles list what the root shows right now? A repaint of the list (a line, a mark, a name that landed) goes
 * only there. "No circle open and the circles tab" is not enough: a screen opened FROM the circles tab (share my
 * contact, a settings page) paints into the same root while the tab stays "circles", and repainting the list there
 * throws that screen away under the person. Every other screen replaces the list's title, so the title is the sign.
 */
export function launcherIsShowing(root, { activeCircle = null, activeTab = null } = {}) {
  if (activeCircle != null || activeTab !== 'circles') return false;
  return Boolean(root?.querySelector?.('.circle-launcher__title'));
}
