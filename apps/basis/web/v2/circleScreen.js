/**
 * basis v2 — screen renderer (Plan α.1c.1 · audit gap #1).
 *
 * Consumes materialized blocks from `circleRecipeBlocks.js` and produces
 * the DOM for screen-mode (v2 §4 pill, §2 RECEPT · SCREEN-WEERGAVE
 * INRICHTEN).
 *
 * Pure DOM render (web).  Mobile parity ships as α.1e using the same
 * materialized-block input.
 *
 * Per-block-type render:
 *   quickActions → "Veel-gebruikt" pill row (D1 §5A) — top-N actions
 *   announcement → serif headline card (pinned admin message)
 *   text         → plain-text paragraph card
 *   photo        → image with optional caption
 *   noticeboard  → list of recent posts (sender · text)
 *   agenda       → list of upcoming events (label · state)
 *   rules        → rendered governance doc (per-field section)
 *
 * Each block also surfaces its status:
 *   ok      → normal render
 *   empty   → muted placeholder ("nothing here yet")
 *   error   → red border + error message (per-block, page keeps rendering)
 */

import { blockEmptyParts, blockOpensWhole, blockHidden } from '../../src/v2/blockTitle.js';
import { emptyLine } from './uiParts.js';
import { paintItemLine } from './itemDeliveryLine.js';
import { agendaRowItem } from '../../src/v2/itemDelivery.js';
import { paintFace } from './faceView.js';
import { labelShown } from '../../src/v2/personLabel.js';
import { agendaGroups, taskGroups } from '../../src/v2/dayShape.js';
import { featureActionLabelKey } from '../../src/v2/circleTabs.js';
import { pickRowText } from '../../src/v2/rowText.js';
import { embedChipsOf, embedTypeLabelKey, shortRef, screenForEmbedType, newsKindIcons } from '../../src/v2/embedChips.js';
import { translatorOr } from '../../src/locales/translatorOr.js';
import { agentRowWords } from '../../src/v2/mijWords.js';
import { awaitingTitle } from '../../src/v2/awaiting.js';
import { dateLocaleOf } from '../../src/v2/whenWords.js';
import { whereTag } from '../../src/v2/rowWhere.js';
import { nounHeading } from '../../src/v2/nounNames.js';
import { typedRowOp } from '../../src/v2/rowPrimary.js';
import { onboardingStripLine } from '../../src/v2/onboardingStrip.js';

/**
 * Render an array of materialized blocks into a container.
 *
 * @param {HTMLElement} container
 * @param {object}    args
 * @param {object[]}  args.blocks       materializeRecipe(...) output
 * @param {Function}  args.t            localizer
 * @param {boolean}   [args.refreshing] δ.1 — when true and `blocks` is a
 *        non-empty array, append a subtle pip element to signal a
 *        background materialize is in flight (cache-first render).
 *        Ignored on the loading / empty branches.
 * @param {(actionKey: string) => void} [args.onAction] invoked when a
 *        quickActions pill is tapped (host routes the feature to a tab /
 *        action).  Omitted → pills render disabled.
 * @param {(blockId: string) => void} [args.onMore] when given, each shown block gets a "meer" that calls it (the
 *        person's pages: a capped block opened whole)
 * @returns {HTMLElement}
 */
export function renderCircleScreen(container, { blocks = [], t, refreshing = false, onAction, onEmbedOpen, highlightRef, onMore, deliveryOf = null } = {}) {
  const tr = translatorOr(t, 'circleScreen.js');
  container.innerHTML = '';
  container.classList.add('circle-screen');

  // null/undefined = still materializing.  Distinguish from `[]` so the
  // wait shows "Loading…" instead of the "admin hasn't set up" empty
  // state (visually identical, made the wait feel broken).
  if (blocks === null || blocks === undefined) {
    const loading = document.createElement('div');
    loading.className = 'circle-screen__loading';
    loading.textContent = tr('circle.screen.loading');
    container.appendChild(loading);
    return container;
  }
  if (!Array.isArray(blocks) || blocks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'circle-screen__empty';
    empty.textContent = tr('circle.screen.empty');
    container.appendChild(empty);
    return container;
  }

  for (const block of blocks) {
    const section = renderBlock(block, { tr, onAction, onEmbedOpen, highlightRef, deliveryOf });
    // a capped block on the person's pages: "meer" opens it whole (`onMore(blockId)`, given by the host)
    if (typeof onMore === 'function' && blockOpensWhole(block)) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'circle-screen__more';
      more.dataset.blockId = block.blockId ?? '';
      more.textContent = tr('circle.screen.more');
      more.addEventListener('click', () => onMore(block.blockId));
      section.appendChild(more);
    }
    container.appendChild(section);
  }
  // δ.1 — subtle refresh pip when rendering cached blocks while a fresh
  // materialize is in flight.  Static glyph (⟳) is enough; no animation
  // needed.  Tooltip = "Refreshing…" so hover gives the full word.
  if (refreshing === true) {
    const pip = document.createElement('span');
    pip.className = 'circle-screen__refreshing';
    pip.textContent = '⟳';
    pip.title = tr('circle.screen.refreshing');
    pip.setAttribute('aria-label', tr('circle.screen.refreshing'));
    container.appendChild(pip);
  }
  return container;
}

/* ─────────────────────────────────────────────────────────────────────── */

// α.5c — list-shaped block types that honour the optional
// `config.compact` flag (tighter rows + smaller text on the screen).
const COMPACTABLE_TYPES = new Set(['announcement', 'noticeboard', 'calendar', 'tasks']);

// An embed `ref` may be a full URN (urn:dec:item:T2) while a rendered row
// carries only the local id (T2).  Match the raw ref OR its local-id tail so a
// chip tap can find its row regardless of which form each side holds.
function matchesHighlight(rowId, highlightRef) {
  if (!rowId || !highlightRef) return false;
  return rowId === highlightRef || String(highlightRef).endsWith(String(rowId));
}

// Scroll a freshly-highlighted row into view.  Guarded: happy-dom / older
// browsers may not implement scrollIntoView, and the test DOM has no layout.
function scrollRowIntoView(el) {
  if (el && typeof el.scrollIntoView === 'function') {
    try { el.scrollIntoView({ block: 'center' }); } catch { /* layout-less DOM */ }
  }
}

// A block that carries its own title (`titleKey` — the Mij overview's "Mijn dingen" / "Mijn agenda") is called by it;
// any other block by its type, as before.
function blockName(block, tr) {
  return block.titleKey ? tr(block.titleKey) : block.type;
}

function renderBlock(block, { tr, onAction, onEmbedOpen, highlightRef, deliveryOf = null }) {
  const section = document.createElement('section');
  section.className = `circle-screen__block circle-screen__block--${block.type}`;
  if (COMPACTABLE_TYPES.has(block.type) && block.config?.compact === true) {
    section.classList.add('circle-screen__block--compact');
  }
  section.dataset.blockId = block.blockId ?? '';
  section.dataset.blockType = block.type;
  section.dataset.status = block.status;

  if (block.status === 'error') {
    section.classList.add('circle-screen__block--error');
    section.textContent = tr('circle.screen.block_error', { type: blockName(block, tr) })
      + (block.error ? ` — ${block.error}` : '');
    return section;
  }
  // a block that paints nothing at all (blockHidden, shared): the onboarding strip with nothing left; the circles with
  // news when the person sees no circle (the onboarding line says that, once)
  if (blockHidden(block)) { section.hidden = true; return section; }
  if (block.status === 'empty') {
    section.classList.add('circle-screen__block--empty');
    // the block's label, as a filled block has it, and one grey line in its own words — never its type (blockTitle.js,
    // both shells): a filled section and an empty one look alike
    const { label, line } = blockEmptyParts(block, tr);
    const title = document.createElement('h3');
    title.className = 'circle-screen__block-title';
    title.textContent = label;
    section.append(title, emptyLine(line));
    return section;
  }

  switch (block.type) {
    case 'quickActions': renderQuickActions(section, block, tr, onAction); break;
    case 'announcement': renderAnnouncement(section, block, tr); break;
    case 'text':         renderText(section, block, tr);         break;
    case 'photo':        renderPhoto(section, block, tr);        break;
    case 'noticeboard':  renderNoticeboard(section, block, tr, deliveryOf);  break;
    case 'calendar':       renderAgenda(section, block, tr, highlightRef, onAction, deliveryOf);       break;
    case 'tasks':        renderTasks(section, block, tr, onEmbedOpen, highlightRef, onAction, deliveryOf); break;
    case 'lists':        renderLists(section, block, tr, onAction, deliveryOf); break;
    // ONE block for any item type across circles: chores and appointments in their own painters, any other type a list
    case 'items':
      if (block.content?.noun === 'task') renderTasks(section, block, tr, onEmbedOpen, highlightRef, onAction, deliveryOf);
      else if (block.content?.noun === 'calendar-event') renderAgenda(section, block, tr, highlightRef, onAction, deliveryOf);
      else renderItems(section, block, tr, onAction, deliveryOf);
      break;
    case 'rules':        renderRules(section, block, tr);        break;
    case 'forYou':       renderForYou(section, block, tr, onAction);       break;
    case 'circlesUnread': renderCirclesUnread(section, block, tr, onAction); break;
    case 'awaiting':      renderAwaiting(section, block, tr, onAction); break;
    case 'onboarding':   renderOnboarding(section, block, tr, onAction); break;
    case 'identityLine': renderIdentityLine(section, block, tr, onAction); break;
    case 'agents':       renderAgents(section, block, tr, onAction);       break;
    default:
      section.textContent = tr('circle.screen.block_unknown', { type: block.type });
  }
  return section;
}

// D1 (§5A) — "Veel-gebruikt" pill row.  Each action is a feature key;
// the label comes from the shared feature→label map, and a tap calls
// `onAction(key)` so the host can switch to that feature's tab / surface.
function renderQuickActions(section, block, tr, onAction) {
  const row = document.createElement('div');
  row.className = 'circle-screen__quick-actions';
  for (const action of block.content?.actions ?? []) {
    const key = action?.key;
    if (!key) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'circle-screen__quick-action';
    btn.dataset.actionKey = key;
    btn.textContent = tr(featureActionLabelKey(key));
    if (typeof onAction === 'function') {
      btn.addEventListener('click', () => onAction(key));
    } else {
      btn.disabled = true;
    }
    row.appendChild(btn);
  }
  section.appendChild(row);
}

function renderAnnouncement(section, block, _tr) {
  const body = document.createElement('p');
  body.className = 'circle-screen__announcement-text';
  body.textContent = block.content?.text ?? '';
  section.appendChild(body);
}

function renderText(section, block, _tr) {
  const body = document.createElement('p');
  body.className = 'circle-screen__text-body';
  body.textContent = block.content?.text ?? '';
  section.appendChild(body);
}

function renderPhoto(section, block, _tr) {
  const img = document.createElement('img');
  img.className = 'circle-screen__photo';
  img.src = block.content?.src ?? '';
  img.alt = block.content?.caption ?? '';
  section.appendChild(img);
  const caption = (block.content?.caption ?? '').trim();
  if (caption) {
    const cap = document.createElement('div');
    cap.className = 'circle-screen__photo-caption';
    cap.textContent = caption;
    section.appendChild(cap);
  }
}

// The circles with news: each a row with its name and how many unread; a tap opens the circle (the screen's
// `onAction({ kind: 'open-circle', circleId })`, the same act the launcher's tile does).
/** Mij's "wat wacht op jou": one chip per waiting thing, each OPENING where it lives (`awaiting.js`; nothing acts here). */
function renderAwaiting(section, block, tr, onAction) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = awaitingTitle(block.content?.items, { t: tr });   // the kinds in it now, not an appeal
  section.appendChild(title);
  for (const it of block.content?.items ?? []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cc-btn cc-btn--quiet circle-screen__awaiting';
    b.dataset.kind = it.kind;
    if (it.circleId) b.dataset.circleId = it.circleId;
    b.textContent = tr(it.labelKey, { count: it.count, name: it.name ?? '' });
    if (typeof onAction === 'function') b.addEventListener('click', () => onAction({ ...it.open }));
    section.appendChild(b);
  }
}

// "Nieuw voor jou": what came in for the person, each row a tap to its source and a ✕ to set it aside (both mark it
// read on all their devices), "Alles gelezen" at the foot. Rows come whole from the shared projection; this only paints.
function renderForYou(section, block, tr, onAction) {
  section.classList.add('circle-screen__for-you');
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr('circle.forYou.title');
  section.appendChild(title);
  const items = block.content?.items ?? [];
  const list = document.createElement('ul');
  list.className = 'circle-screen__for-you-list';
  for (const row of items) {
    const li = document.createElement('li');
    li.className = 'circle-screen__for-you-row';
    li.dataset.kind = row.kind;
    li.dataset.id = row.id;
    const icon = document.createElement('span');
    icon.className = 'circle-screen__for-you-icon';
    icon.textContent = row.icon ?? '';
    const text = document.createElement('span');
    text.className = 'circle-screen__for-you-text';
    text.textContent = row.text;
    li.append(icon, text);
    // the persona the row is for, when the device holds more than one: its face (the initial, as on every person row)
    if (row.self) {
      const who = row.self.name ?? tr('circle.switcher.you');
      const face = document.createElement('span');
      face.className = 'circle-screen__for-you-face';
      face.dataset.self = row.self.id;
      face.title = who;
      face.setAttribute('aria-label', who);
      paintFace(face, { name: who });
      li.appendChild(face);
    }
    if (row.late) {
      const late = document.createElement('span');
      late.className = 'circle-screen__for-you-late';
      late.textContent = tr('circle.forYou.late');
      li.appendChild(late);
    }
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'circle-screen__for-you-dismiss';
    dismiss.textContent = '✕';
    dismiss.setAttribute('aria-label', tr('circle.forYou.dismiss'));
    dismiss.addEventListener('click', (e) => { e.stopPropagation(); onAction?.({ kind: 'for-you-read', rows: [row] }); });
    li.appendChild(dismiss);
    if (typeof onAction === 'function') {
      li.tabIndex = 0;
      li.addEventListener('click', () => onAction({ kind: 'for-you-open', row }));
    }
    list.appendChild(li);
  }
  section.appendChild(list);
  if (items.length > 0 && typeof onAction === 'function') {
    const all = document.createElement('button');
    all.type = 'button';
    // a text button (the ghost family), not a loose coloured line
    all.className = 'cc-btn cc-btn--ghost circle-screen__for-you-all';
    all.textContent = tr('circle.forYou.all_read');
    all.addEventListener('click', () => onAction({ kind: 'for-you-read', rows: items }));
    section.appendChild(all);
  }
}

function renderCirclesUnread(section, block, tr, onAction) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr('circle.recipe.block.circlesUnread');
  section.appendChild(title);
  const list = document.createElement('ul');
  list.className = 'circle-screen__circles-unread';
  for (const row of block.content?.items ?? []) {
    const li = document.createElement('li');
    li.className = 'circle-screen__circles-unread-row';
    li.dataset.circleId = row.circleId ?? '';
    const name = document.createElement('span');
    name.textContent = row.name ?? row.circleId;
    // what is new there, by kind (the item-kind vocabulary's icons)
    const kinds = document.createElement('span');
    kinds.className = 'circle-screen__circles-unread-kinds';
    kinds.textContent = newsKindIcons(row.kinds);
    const n = document.createElement('span');
    n.className = 'circle-screen__circles-unread-count';
    n.textContent = tr('circle.screen.unread_count', { count: row.unread });
    li.append(name, kinds, n);
    if (typeof onAction === 'function') {
      li.tabIndex = 0;
      li.addEventListener('click', () => onAction({ kind: 'open-circle', circleId: row.circleId }));
    }
    list.appendChild(li);
  }
  section.appendChild(list);
}

// Me's identity line: the name as the page's title, the door to the person's own editor beside it
// (`onAction({ kind: 'edit-me' })`).
function renderIdentityLine(section, block, tr, onAction) {
  const head = document.createElement('div');
  head.className = 'circle-screen__identity-head';
  const name = document.createElement('h2');
  name.className = 'cc-profile__title';
  // no handle yet: say so, rather than the tab's own word ("Mij") as if it were a name
  name.textContent = block.content?.name || tr('circle.profile.no_name_yet');
  head.appendChild(name);
  if (typeof onAction === 'function') {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'cc-btn cc-btn--quiet circle-screen__identity-edit';
    edit.textContent = tr('circle.profile.edit');
    edit.addEventListener('click', () => onAction({ kind: 'edit-me' }));
    head.appendChild(edit);
  }
  section.appendChild(head);
}

// Me's agents and devices: one sentence a row, read-only; a tap opens My data (`onAction({ kind: 'open-my-data' })`),
// where what may be done with each lives.
function renderAgents(section, block, tr, onAction) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr('circle.recipe.block.agents');
  section.appendChild(title);
  const list = document.createElement('ul');
  list.className = 'circle-screen__agents';
  for (const row of block.content?.items ?? []) {
    const li = document.createElement('li');
    li.className = 'circle-screen__agents-row';
    li.dataset.kind = row.kind ?? '';
    li.textContent = agentRowWords(row, tr);
    if (typeof onAction === 'function') {
      li.tabIndex = 0;
      li.addEventListener('click', () => onAction({ kind: 'open-my-data' }));
    }
    list.appendChild(li);
  }
  section.appendChild(list);
}

/** The line under an item written here that has not left this device: the shell's `deliveryOf(item)`, one builder. */
function itemLine(li, deliveryOf, item, tr) { paintItemLine(li, item, deliveryOf, tr); }

function renderNoticeboard(section, block, tr, deliveryOf = null) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr('circle.recipe.block.noticeboard');
  section.appendChild(title);

  const list = document.createElement('ul');
  list.className = 'circle-screen__noticeboard-list';
  for (const row of block.content?.items ?? []) {
    const li = document.createElement('li');
    li.className = 'circle-screen__noticeboard-row';
    li.dataset.rowId = row.id ?? '';
    // Stamped by `materializeNoticeboard` through the reveal ladder (batch 4) — paint only.
    const sender = row?.senderSelf
      ? null
      : labelShown({ primary: row?.senderLabel, primaryKey: row?.senderLabelKey, primaryNumber: row?.senderLabelNumber }, tr);
    if (sender) {
      const s = document.createElement('span');
      s.className = 'circle-screen__noticeboard-sender';
      s.textContent = sender;
      li.appendChild(s);
    }
    const text = document.createElement('span');
    text.className = 'circle-screen__noticeboard-text';
    text.textContent = pickRowText(row);
    li.appendChild(text);
    itemLine(li, deliveryOf, row, tr);
    list.appendChild(li);
  }
  section.appendChild(list);
}

function renderAgenda(section, block, tr, highlightRef, onAction, deliveryOf = null) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr(block.titleKey ?? 'circle.recipe.block.calendar');
  section.appendChild(title);
  const rowOf = (ev) => {
    const li = document.createElement('li');
    li.className = 'circle-screen__agenda-row';
    li.dataset.eventId = ev.id ?? '';
    // merged across circles: which circle it is in (a circle's own agenda has none to say)
    if (whereTag(ev, tr)) {
      const tag = document.createElement('span');
      tag.className = 'circle-screen__tasks-circle';
      tag.textContent = whereTag(ev, tr);
      li.appendChild(tag);
    }
    // the moment in words inside its group ("om 14:00"), then the words — or the merged label as it was stamped
    if (ev.moment) {
      const m = document.createElement('span');
      m.className = 'circle-screen__agenda-moment';
      m.textContent = ev.moment;
      li.appendChild(m);
    }
    const lbl = document.createElement('span');
    lbl.className = 'circle-screen__agenda-label';
    lbl.textContent = (ev.moment ? ev.title : null) || ev.label || '';
    li.appendChild(lbl);
    // an appointment added here that has not left this device says so, asked by its own id and circle
    itemLine(li, deliveryOf, agendaRowItem(ev), tr);
    // S6.B — a chip-tap that referenced this event flashes its row + scrolls to it.
    if (matchesHighlight(ev.id, highlightRef)) {
      li.classList.add('circle-screen__agenda-row--highlight');
      scrollRowIntoView(li);
    }
    openableOwn(li, ev, 'calendar-event', onAction);
    primaryButton(li, ev, 'calendar-event', tr, onAction);
    return li;
  };
  // THE DAY'S SHAPE: now · soon · later today · tomorrow · after — the first group open, the rest folded
  for (const g of agendaGroups(block.content?.items ?? [], { t: tr, locale: dateLocaleOf(tr) })) {
    const det = document.createElement('details');
    det.className = 'circle-screen__group';
    det.dataset.group = g.key;
    if (g.open) det.open = true;
    const sum = document.createElement('summary');
    sum.textContent = `${tr(g.labelKey)} (${g.items.length})`;
    det.appendChild(sum);
    const list = document.createElement('ul');
    list.className = 'circle-screen__agenda-list';
    for (const ev of g.items) list.appendChild(rowOf(ev));
    det.appendChild(list);
    section.appendChild(det);
  }
}

/** The circle's lists: each list's name, then its open entries, each a card with its one act (tick it off). */
function renderLists(section, block, tr, onAction, deliveryOf = null) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr(block.titleKey ?? 'circle.recipe.block.lists');
  section.appendChild(title);
  for (const l of block.content?.lists ?? []) {
    const head = document.createElement('h4');
    head.className = 'circle-screen__list-title';
    head.dataset.listId = l.id ?? '';
    head.textContent = l.title ?? '';
    section.appendChild(head);
    const ul = document.createElement('ul');
    ul.className = 'circle-screen__list-entries';
    if (!(l.entries ?? []).length) {
      const li = document.createElement('li');
      li.className = 'circle-screen__list-empty';
      li.textContent = tr('circle.screen.list_empty');
      ul.appendChild(li);
    }
    for (const e of l.entries ?? []) {
      const li = document.createElement('li');
      li.className = 'circle-screen__list-entry';
      li.dataset.entryId = e.id ?? '';
      const text = document.createElement('span');
      text.className = 'circle-screen__list-text';
      text.textContent = e.label ?? '';
      li.appendChild(text);
      itemLine(li, deliveryOf, e, tr);
      primaryButton(li, e, 'list-item', tr, onAction);
      ul.appendChild(li);
    }
    section.appendChild(ul);
    if (l.add) addField(section, l, tr, onAction);
  }
}

/** A list's add field: a typed line goes on that list through the act the block carries (`typedRowOp`). */
function addField(section, l, tr, onAction) {
  if (typeof onAction !== 'function') return;
  const form = document.createElement('form');
  form.className = 'circle-screen__list-add';
  form.dataset.listId = l.id ?? '';
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = tr(l.add.placeholderKey ?? 'circle.lists.add_prompt');
  input.setAttribute('aria-label', input.placeholder);
  const b = document.createElement('button');
  b.type = 'submit';
  b.className = 'cc-btn cc-btn--quiet';
  b.textContent = tr(l.add.labelKey ?? 'circle.container.add');
  form.append(input, b);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const go = typedRowOp(l.add, input.value);
    if (!go) return;
    onAction(go);
    input.value = '';
  });
  section.appendChild(form);
}

/** Rows of any item type across circles: the presenter's label, and which circle it is in. */
// A row is a CARD with ONE button: the action its noun declares (`item.primary`, the shared `primaryActionFor`) —
// done (an op through the waist), open the "+" sheet on it, or open its circle. The second action stays where it is.
function primaryButton(li, item, noun, tr, onAction) {
  li.classList.add('circle-screen__card');
  const p = item?.primary;
  if (!p || typeof onAction !== 'function') return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'circle-screen__row-act';
  b.dataset.act = p.kind;
  b.textContent = tr(p.labelKey);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (p.kind === 'op') onAction({ kind: 'row-op', op: { app: p.app, opId: p.opId, args: p.args } });
    else if (p.kind === 'edit-own') onAction({ kind: 'edit-own', noun, item });
    else if (p.kind === 'open-circle') onAction({ kind: 'open-circle', circleId: p.circleId });
  });
  li.appendChild(b);
}

// An OWN row (no circle) opens the "+" sheet on itself — change it or take it away (`onAction({ kind: 'edit-own' })`);
// a circle's row stays the circle's.
function openableOwn(li, item, noun, onAction) {
  if (!item?.own || typeof onAction !== 'function') return;
  li.classList.add('circle-screen__row--own');
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  const open = () => onAction({ kind: 'edit-own', noun, item });
  li.addEventListener('click', open);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
}

// THE ONBOARDING STRIP, folded (onboardingStrip.js): one closed line that counts the set-up cards left; a tap opens
// the cards, each with its own act through the host. A card outside the fold stands above it. Open or closed is this page's paint state, kept across repaints.
let onbOpen = false;
function renderOnboarding(section, block, tr, onAction) {
  const cards = block.content?.cards ?? [];
  paintOnboardingCards(section, block.content?.standing ?? [], tr, onAction);   // outside the fold: visible at once, not counted
  let holder = section;
  if (cards.length) {
    const strip = document.createElement('button');
    strip.type = 'button';
    strip.className = 'circle-screen__onb-strip';
    strip.setAttribute('aria-expanded', String(onbOpen));
    strip.textContent = onboardingStripLine(cards.length, tr);
    section.appendChild(strip);
    holder = document.createElement('div');
    holder.className = 'circle-screen__onb-cards';
    holder.hidden = !onbOpen;
    strip.addEventListener('click', () => {
      onbOpen = !onbOpen;
      holder.hidden = !onbOpen;
      strip.setAttribute('aria-expanded', String(onbOpen));
    });
    section.appendChild(holder);
  }
  // in no circle: one line that points to Circles (both doors are there)
  if (block.content?.noCircle) {
    const p = document.createElement('p');
    p.className = 'circle-screen__onb-nocircle';
    p.textContent = tr('circle.vandaag.onboarding_no_circle');
    section.appendChild(p);
  }
  paintOnboardingCards(holder, cards, tr, onAction);
}

function paintOnboardingCards(section, cards, tr, onAction) {
  const act = (a) => { if (typeof onAction === 'function') onAction(a); };
  const btn = (labelKey, a, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    // the family: the strip's act is the screen's primary; a quiet one when it is the second choice
    const variant = cls.includes('--quiet') ? 'cc-btn--quiet' : cls.includes('--ghost') ? 'cc-btn--ghost' : 'cc-btn--primary';
    b.className = `cc-btn ${variant} circle-screen__onb-btn${cls}`;
    b.textContent = tr(labelKey);
    b.addEventListener('click', () => act(a));
    return b;
  };
  for (const c of cards) {
    const card = document.createElement('div');
    card.className = 'circle-screen__onb-card';
    card.dataset.card = c.id;
    const h = document.createElement('h4');
    h.textContent = tr(`circle.vandaag.onboarding_${c.id}_title`);
    card.appendChild(h);
    if (c.id === 'handle') {
      const p = document.createElement('p');
      p.textContent = tr('circle.vandaag.onboarding_handle_hint');
      card.appendChild(p);
      const form = document.createElement('form');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'circle-screen__onb-handle';
      input.placeholder = tr('circle.vandaag.onboarding_handle_ph');
      if (c.name) input.value = c.name;   // the name already on the profile (the one the avatar's letters come from)
      input.setAttribute('aria-label', tr('circle.vandaag.onboarding_handle_title'));
      form.appendChild(input);
      const save = document.createElement('button');
      save.type = 'submit';
      save.className = 'cc-btn cc-btn--primary circle-screen__onb-btn';
      save.textContent = tr('circle.vandaag.onboarding_handle_save');
      form.appendChild(save);
      form.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) act({ kind: 'set-handle', value: input.value }); });
      card.appendChild(form);
    } else if (c.id === 'intro') {
      for (const k of ['onboarding_intro_1', 'onboarding_intro_2', 'onboarding_intro_3']) {
        const p = document.createElement('p');
        p.textContent = tr(`circle.vandaag.${k}`);
        card.appendChild(p);
      }
      card.appendChild(btn('circle.vandaag.onboarding_intro_more', { kind: 'intro-more' }));
      // "Lees meer" is the card's one button; "Begrepen" a text link beside it
      card.appendChild(btn('circle.vandaag.onboarding_intro_dismiss', { kind: 'intro-seen' }, ' circle-screen__onb-btn--ghost'));
    } else if (c.id === 'key') {
      // never the words themselves: the card says the key is not saved, and its "Toon" opens them
      const p = document.createElement('p');
      p.textContent = tr('circle.vandaag.onboarding_key_hint');
      card.appendChild(p);
      card.appendChild(btn('circle.vandaag.onboarding_key_show', { kind: 'key-show' }));
      card.appendChild(btn('circle.vandaag.onboarding_key_later', { kind: 'key-later' }, ' circle-screen__onb-btn--quiet'));
    } else if (c.id === 'retire') {
      // a retire the restore's hold stopped: the old device still counts in some circles; the button opens the retire
      const p = document.createElement('p');
      p.textContent = tr('circle.vandaag.onboarding_retire_hint');
      card.appendChild(p);
      card.appendChild(btn('circle.vandaag.onboarding_retire_finish', { kind: 'open-retire' }));
    } else if (c.id === 'reach') {
      // no connection point: what waits, what works already, and the way to add one
      const p = document.createElement('p');
      p.textContent = tr(c.nobody ? 'circle.vandaag.onboarding_reach_nobody' : 'circle.vandaag.onboarding_reach_hint');
      card.appendChild(p);
      card.appendChild(btn('circle.vandaag.onboarding_reach_add', { kind: 'open-points' }));
    }
    section.appendChild(card);
  }
}

function renderItems(section, block, tr, onAction, deliveryOf = null) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = block.titleKey ? tr(block.titleKey) : nounHeading(tr, block.content?.noun ?? '');
  section.appendChild(title);
  const list = document.createElement('ul');
  list.className = 'circle-screen__items-list';
  for (const it of block.content?.items ?? []) {
    const li = document.createElement('li');
    li.className = 'circle-screen__items-row';
    li.dataset.itemId = it.id ?? '';
    if (whereTag(it, tr)) {
      const tag = document.createElement('span');
      tag.className = 'circle-screen__tasks-circle';
      tag.textContent = whereTag(it, tr);
      li.appendChild(tag);
    }
    const text = document.createElement('span');
    text.textContent = it.label ?? '';
    li.appendChild(text);
    itemLine(li, deliveryOf, it, tr);
    openableOwn(li, it, block.content?.noun ?? null, onAction);
    primaryButton(li, it, block.content?.noun ?? null, tr, onAction);
    list.appendChild(li);
  }
  section.appendChild(list);
}

function renderTasks(section, block, tr, onEmbedOpen, highlightRef, onAction, deliveryOf = null) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr(block.titleKey ?? 'circle.recipe.block.tasks');
  section.appendChild(title);

  const list = document.createElement('ul');
  list.className = 'circle-screen__tasks-list';
  // open chores first; the done ones folded under "gedaan (n)"
  const { open: openTasks, done: doneTasks } = taskGroups(block.content?.items ?? []);
  const doneList = document.createElement('ul');
  doneList.className = 'circle-screen__tasks-list';
  for (const task of [...openTasks, ...doneTasks]) {
    const li = document.createElement('li');
    li.className = 'circle-screen__tasks-row';
    li.dataset.taskId = task.id ?? '';
    li.dataset.state = task.state ?? '';
    // S6.B — a chip-tap that referenced this task flashes its row + scrolls to it.
    if (matchesHighlight(task.id, highlightRef)) {
      li.classList.add('circle-screen__tasks-row--highlight');
      scrollRowIntoView(li);
    }
    if (whereTag(task, tr)) {
      const tag = document.createElement('span');
      tag.className = 'circle-screen__tasks-circle';
      tag.textContent = whereTag(task, tr);
      li.appendChild(tag);
    }
    const text = document.createElement('span');
    text.className = 'circle-screen__tasks-text';
    text.textContent = task.text ?? '';
    li.appendChild(text);
    // embeds[] — "See also" chips for the task's cross-object references.
    const embeds = embedChipsOf(task);
    if (embeds.length) {
      const wrap = document.createElement('span');
      wrap.className = 'circle-screen__embeds';
      for (const e of embeds) {
        const screen = screenForEmbedType(e.type);
        const tappable = !!(screen && !e.locked && typeof onEmbedOpen === 'function');
        const chip = document.createElement(tappable ? 'button' : 'span');
        if (tappable) chip.type = 'button';
        chip.className = `circle-screen__embed circle-screen__embed--${e.type}${tappable ? ' circle-screen__embed--tappable' : ''}`;
        chip.dataset.ref = e.ref;
        const typeKey = embedTypeLabelKey(e.type);
        const typeLabel = tr(typeKey);
        const typeText = (typeLabel && typeLabel !== typeKey) ? typeLabel : e.type;
        chip.textContent = `${e.icon} ${typeText}: ${e.label ?? shortRef(e.ref)}`;
        if (tappable) chip.addEventListener('click', () => onEmbedOpen({ type: e.type, ref: e.ref, screen }));
        wrap.appendChild(chip);
      }
      li.appendChild(wrap);
    }
    primaryButton(li, task, 'task', tr, onAction);
    itemLine(li, deliveryOf, task, tr);
    (task.done ? doneList : list).appendChild(li);
  }
  section.appendChild(list);
  if (doneTasks.length) {
    const det = document.createElement('details');
    det.className = 'circle-screen__group circle-screen__group--done';
    const sum = document.createElement('summary');
    sum.textContent = tr('circle.vandaag.tasks_done', { count: doneTasks.length });
    det.appendChild(sum);
    det.appendChild(doneList);
    section.appendChild(det);
  }
}

function renderRules(section, block, tr) {
  const title = document.createElement('h3');
  title.className = 'circle-screen__block-title';
  title.textContent = tr('circle.recipe.block.rules');
  section.appendChild(title);

  const doc = block.content?.doc ?? {};
  for (const field of ['purpose', 'admins', 'agreements', 'conflict', 'admission', 'leaving', 'responsibility']) {
    const value = (doc[field] ?? '').trim();
    if (!value) continue;
    const dl = document.createElement('div');
    dl.className = `circle-screen__rules-field circle-screen__rules-field--${field}`;
    const dt = document.createElement('div');
    dt.className = 'circle-screen__rules-label';
    dt.textContent = tr(`circle.rules.field.${field}`);
    const dd = document.createElement('div');
    dd.className = 'circle-screen__rules-value';
    dd.textContent = value;
    dl.appendChild(dt); dl.appendChild(dd);
    section.appendChild(dl);
  }
}

/* ─────────────────────────────────────────────────────────────────────── */

