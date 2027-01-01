/**
 * basis v2 — per-circle bottom tabs derived from Functies axis
 * (v2 1 board mockups).
 *
 * The circle view's bottom tab bar isn't a fixed Circles/Stroom/Mij set
 * (that's the LAUNCHER bar).  Inside a circle it derives from the
 * circle's `policy.features`:
 *
 *   chat            → CONVERSATION   (always present + first)
 *   noticeboard     → NOTICEBOARD
 *   tasks, lists    → ITEMS, one kind each (notes and calendar join as kinds once their views are built)
 *   memberDirectory → MEMBERS     (always rendered last when on)
 *
 * `houseRules` doesn't get a tab — it lives in the circle header's
 * overflow `⋯` menu as the house rules (per).
 *
 * Boards in `Onderling interface · v2 — circle als bouwsteen · print.pdf`:
 *   - Example 1 · NEIGHBOURHOOD     → CONVERSATION / NOTICEBOARD / MEMBERS
 *   - Example 2 · HOUSEHOLD → CONVERSATION / TASKS / LISTS
 *   - Example 3 · PRIVATE   → CONVERSATION / NOTES / TASKS
 *
 * Pure: hosts pass a policy + `t`, get back `[{id, labelKey, label, kinds?}]`
 * in render order (only `items` carries `kinds`).  CONVERSATION is always the first tab so users always
 * have a chat surface even when the admin turned the chat feature
 * off via an explicit policy edit (the chat axis is documented as a
 * core right in v2 §1, not an opt-in feature).
 */

import { isFeatureEnabled, CIRCLE_FEATURES } from './circlePolicy.js';
import { isAlphaAction } from './alphaSurface.js';

/**
 * Canonical tab ids, in render order. The things a circle keeps (tasks, lists, …) are not tabs of their own: they are
 * the KINDS inside one "Items" tab (ITEM_KINDS below), each kind keeping its own view. `items` has no feature of its
 * own: it shows when at least one of its kinds is on.
 */
const TAB_DEFS = [
  { id: 'conversation', feature: 'chat',            labelKey: 'circle.tabs.conversation' },
  { id: 'noticeboard',  feature: 'noticeboard',     labelKey: 'circle.tabs.noticeboard'  },
  { id: 'items',        feature: null,              labelKey: 'circle.tabs.items'        },
  { id: 'members',      feature: 'memberDirectory', labelKey: 'circle.tabs.members'      },
];

/**
 * The kinds inside the Items tab, in row order; a kind's id is also the id of its view. `built: false` = no shell
 * paints a view for it yet, so it is NOT a kind: a feature that is on without a surface is a feature, not a kind (both
 * shells used to show "… komt in een vervolg-slice" there). Flip it when the view lands on both shells.
 */
const ITEM_KINDS = [
  { id: 'tasks',    feature: 'tasks',    labelKey: 'circle.tabs.tasks'    },
  { id: 'lists',    feature: 'lists',    labelKey: 'circle.tabs.lists'    },
  { id: 'notes',    feature: 'notes',    labelKey: 'circle.tabs.notes',    built: false },
  { id: 'calendar', feature: 'calendar', labelKey: 'circle.tabs.calendar', built: false },
];
const ITEM_KIND_IDS = new Set(ITEM_KINDS.map((k) => k.id));

/** Features whose surface is not built on either shell (their kind says `built: false`). */
const SURFACELESS = new Set(ITEM_KINDS.filter((d) => d.built === false).map((d) => d.feature));

/**
 * Features with no tab whose surface is a circle-menu action: House rules lives in the ⋯ menu as "rules". While that
 * action is hidden for the alpha (`HIDDEN_CIRCLE_ACTIONS`), the feature has nowhere to show, so its switch hides too;
 * putting the action back brings both.
 */
export const FEATURE_SURFACE_ACTION = Object.freeze({ houseRules: 'rules' });

/** Does this feature have somewhere to show what it holds? A feature that does not is not offered — not as a tab, not
 *  as a settings toggle, not as an entry in the composer's "+". */
export function featureHasSurface(feature) {
  if (SURFACELESS.has(feature)) return false;
  const action = FEATURE_SURFACE_ACTION[feature];
  return action ? isAlphaAction(action) : true;
}

/** The features a circle's settings offer as toggles: every circle feature that has a surface. */
export function offeredFeatures() { return CIRCLE_FEATURES.filter(featureHasSurface); }

/**
 * Build the ordered tab list for a circle.
 *
 * @param {object|null} policy
 * @param {function}    [t]   host translator; when omitted the entries
 *                            carry only `labelKey` (host can resolve later).
 * @returns {Array<{id:string, feature:string, labelKey:string, label?:string}>}
 */
export function buildCircleTabs(policy, t) {
  const tr = typeof t === 'function' ? t : null;
  const label = (def) => (tr ? { label: tr(def.labelKey) } : {});
  const out = [];
  for (const def of TAB_DEFS) {
    if (def.id === 'items') {
      const kinds = ITEM_KINDS.filter((k) => k.built !== false && isFeatureEnabled(policy, k.feature))
        .map((k) => ({ id: k.id, feature: k.feature, labelKey: k.labelKey, ...label(k) }));
      if (kinds.length) out.push({ id: def.id, feature: null, labelKey: def.labelKey, ...label(def), kinds });
      continue;
    }
    // CONVERSATION always renders (chat is the circle's core surface even
    // when the chat feature flag was explicitly turned off).
    const on = def.id === 'conversation' ? true : isFeatureEnabled(policy, def.feature);
    if (!on) continue;
    out.push({ id: def.id, feature: def.feature, labelKey: def.labelKey, ...label(def) });
  }
  return out;
}

/** Always-safe default tab id (CONVERSATION). */
export const DEFAULT_CIRCLE_TAB = 'conversation';

// D1 (§5A) — feature key → locale key for the quickActions pill labels.
// Covers all 8 CIRCLE_FEATURES; the 7 tab features reuse their tab label,
// and the two non-tab features (houseRules, memberDirectory) borrow their
// Settings labels.  `featureActionLabelKey(feature)` falls back to the
// raw key so an unknown feature still renders something.
const FEATURE_LABEL_KEYS = Object.freeze({
  chat:            'circle.tabs.conversation',
  noticeboard:     'circle.tabs.noticeboard',
  tasks:           'circle.tabs.tasks',
  lists:           'circle.tabs.lists',
  notes:           'circle.tabs.notes',
  calendar:        'circle.tabs.calendar',
  memberDirectory: 'circle.tabs.members',
  houseRules:      'circle.settings.feat.houseRules',
});

/** D1 — locale key for a feature's quickActions pill label (raw key if unknown). */
export function featureActionLabelKey(feature) {
  return FEATURE_LABEL_KEYS[feature] ?? feature;
}

// D1 — feature key → circle tab id, for hosts wiring a pill tap to a tab
// switch.  Features without a tab (houseRules) map to `null` so the host
// can route them elsewhere (e.g. open the rules panel).
const VIEW_DEFS = [...TAB_DEFS.filter((d) => d.feature), ...ITEM_KINDS];
const FEATURE_TAB_IDS = Object.freeze(
  Object.fromEntries(VIEW_DEFS.map((d) => [d.feature, d.id])),
);

/** D1 — the view id for a feature (a tab, or a kind inside Items), or `null` when the feature has no view. */
export function featureTabId(feature) {
  return FEATURE_TAB_IDS[feature] ?? null;
}

const TAB_ID_TO_FEATURE = Object.freeze(
  Object.fromEntries(VIEW_DEFS.map((d) => [d.id, d.feature])),
);

/** D1 — feature key for a view id (a tab, or a kind inside Items), or `null` when unknown or featureless. */
export function featureForTabId(tabId) {
  return TAB_ID_TO_FEATURE[tabId] ?? null;
}

/**
 * Whether the CHAT composer belongs under a circle tab. It is the conversation's input; the noticeboard
 * owns its own post composer, tasks have their add button, and under Leden it only confused people
 * (Frits, 2026-09-08: "the chat option should be removed from the members pane"). Shared, so web and
 * mobile hide it on the same tabs. `null`/unknown resolves to the conversation (the default tab).
 */
export function chatComposerVisible(tabId) {
  return !tabId || tabId === DEFAULT_CIRCLE_TAB;
}

/**
 * Where a view sits in the tab bar: a kind's view (`tasks`, `lists`, …) is inside Items with that kind chosen; any
 * other view is its own tab. Every navigation that names an old tasks/lists tab (the often-used row, a reopened
 * circle) goes through this, on both shells: no second route.
 * @returns {{tab: string, kind: string|null}}
 */
export function itemsTabTarget(viewId) {
  if (ITEM_KIND_IDS.has(viewId)) return { tab: 'items', kind: viewId };
  return { tab: viewId || DEFAULT_CIRCLE_TAB, kind: null };
}

/** The circle's item kinds as a row to choose from: empty with one kind (that kind's view is the tab's view). */
export function itemsKindsRow(tabs) {
  const items = (Array.isArray(tabs) ? tabs : []).find((x) => x?.id === 'items');
  const kinds = Array.isArray(items?.kinds) ? items.kinds : [];
  return kinds.length >= 2 ? kinds : [];
}

/**
 * The view a tap on a tab opens. Items opens the kind that was open when it still is one of this circle's, else the
 * circle's first kind; any other tab opens itself.
 */
export function openTabView(tabs, tabId, currentView = null) {
  if (tabId !== 'items') return tabId;
  const items = (Array.isArray(tabs) ? tabs : []).find((x) => x?.id === 'items');
  const kinds = Array.isArray(items?.kinds) ? items.kinds : [];
  if (kinds.some((k) => k.id === currentView)) return currentView;
  return kinds[0]?.id ?? DEFAULT_CIRCLE_TAB;
}

/** Is this view open-able in this circle: its tab is there and, for a kind, the kind is on. */
export function tabViewOn(tabs, viewId) {
  const { tab, kind } = itemsTabTarget(viewId);
  const def = (Array.isArray(tabs) ? tabs : []).find((x) => x?.id === tab);
  if (!def) return false;
  if (tab === 'items') return !!kind && (def.kinds ?? []).some((k) => k.id === kind);
  return true;
}
