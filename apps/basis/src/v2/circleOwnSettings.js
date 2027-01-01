/**
 * A CIRCLE'S SETTINGS, THE PERSON'S OWN PART: the switches that are this person's choice for this one circle (the member
 * override, circlePolicy.js `normalizeMemberOverride`), shown as rows on the circle's settings page of both shells and
 * saved at once, apart from the circle's own settings (which an admin saves, or a vote decides).
 *
 * Why here: these switches lived only on the member-override screen, whose ⋯ row is hidden (alphaSurface.js), so what
 * reads them (the claim mirror and its "On your list", the inbound agent gate, the conversation's notices) could not be
 * reached by anyone. A row is declared once: its words, how it reads the override, and the patch it writes.
 */

import { NOTICE_KINDS, wantsNotice } from './noticeSettings.js';
import { buildCapabilityMatrix } from '@onderling/app-manifest';
import { capabilityLabel } from './capabilityLabel.js';
import { circleCapabilityApps } from './capabilityScope.js';

/** The switches of their own, in their order on the page. */
export const CIRCLE_OWN_ROWS = Object.freeze([
  Object.freeze({
    key: 'tasksToPersonal',
    labelKey: 'circle.override.tasksToPersonal',
    hintKey: 'circle.settings.own_tasks_hint',
    read: (o) => o?.flowThrough?.tasksToPersonal === true,
    patch: (on) => ({ flowThrough: { tasksToPersonal: on === true } }),
  }),
  // read by the secure agent's inbound gate (isInboundAgentBlockedLocal): off drops an agent of this circle
  Object.freeze({
    key: 'agentsMayContactMe',
    labelKey: 'circle.override.agentsMayContactMe',
    hintKey: 'circle.settings.own_agents_hint',
    read: (o) => o?.agentsMayContactMe !== false,
    patch: (on) => ({ agentsMayContactMe: on === true }),
  }),
]);

/** "Lines I want to see": one row per notice kind, in ONE fold of their own ("Lines I want to see · 5 of 5"); `on` is the effective answer (noticeSettings.js). */
export const CIRCLE_OWN_NOTICES_KEY = 'circle.override.notices';
const NOTICE_ROW = 'notice:';

/**
 * "What I take part in": one row per capability that a member may decline (the admin left it optional, or it is a
 * privacy floor) of the apps the circle's gate binds (capabilityScope.js), and one for every opt-out the person holds. On = I take part; off writes the key into `capabilityOptOuts`, which the same
 * gate then refuses. The recipe consent card sets these when a recipe is applied; here they are changed afterwards.
 */
export const CIRCLE_OWN_CAPABILITIES_KEY = 'circle.override.capabilities';
const CAP_ROW = 'cap:';

function optOutableCaps(override, { policy = null, sources = [] } = {}) {
  if (!Array.isArray(sources) || !sources.length) return [];
  // the apps the circle's gate binds (capabilityScope.js, as the join consent), and besides them any app whose
  // capability the person declined: an opt-out they hold always has its row to undo it
  const scope = new Set(circleCapabilityApps(sources, policy));
  return buildCapabilityMatrix(sources, {
    enabledApps: null,
    template:    policy?.capabilities || {},
    optOuts:     override?.capabilityOptOuts || [],
  }).filter((r) => r.enabled && (r.optedOut || (r.optOutable && scope.has(r.app))));
}

/** The section's heading over the rows. */
export const CIRCLE_OWN_HEADING_KEY = 'circle.override.title';

/**
 * The rows as a shell paints them, from this person's override for the circle, the circle's policy (whose notice
 * defaults a line kind falls back to, and whose apps and freedoms say which capabilities may be declined) and the
 * merged manifest `sources`. A row with a `groupKey` stands under that heading; its words are `circleOwnRowLabel`.
 * @returns {Array<{key: string, labelKey: string|null, hintKey: string|null, groupKey: string|null, on: boolean, capability?: object}>}
 */
export function circleOwnRows(override, { policy = null, sources = [] } = {}) {
  return [
    ...CIRCLE_OWN_ROWS.map((r) => ({ key: r.key, labelKey: r.labelKey, hintKey: r.hintKey, groupKey: null, on: r.read(override) })),
    ...NOTICE_KINDS.map((kind) => ({
      key: `${NOTICE_ROW}${kind}`, labelKey: `circle.notices.${kind}`, hintKey: null, groupKey: null,
      fold: 'notices', foldKey: CIRCLE_OWN_NOTICES_KEY,
      on: wantsNotice(kind, { policy, override: override ?? {} }),
    })),
    // a privacy floor first, outside any fold; the rest folded per app (circleOwnParts)
    ...[...optOutableCaps(override, { policy, sources })].sort((a, b) => Number(!!b.privacyFloor) - Number(!!a.privacyFloor)).map((r) => ({
      key: `${CAP_ROW}${r.key}`, labelKey: null, hintKey: null, groupKey: CIRCLE_OWN_CAPABILITIES_KEY, on: !r.optedOut,
      fold: r.privacyFloor ? null : r.app,
      capability: { app: r.app, atom: r.atom, noun: r.noun, privacyFloor: !!r.privacyFloor },
    })),
  ];
}

/**
 * The rows as the page lays them out: a heading where a group starts, a row, or a FOLD of the rows of one app (closed
 * until opened, its line saying how many of them the person takes part in). Both shells paint this list in order.
 * @returns {Array<{kind:'head', key:string}|{kind:'row', row:object}|{kind:'fold', app:string, foldKey?:string, on:number, total:number, rows:object[]}>}
 */
export function circleOwnParts(rows) {
  const out = [];
  let group = null;
  const folds = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row.groupKey && row.groupKey !== group) out.push({ kind: 'head', key: row.groupKey });
    group = row.groupKey;
    if (!row.fold) { out.push({ kind: 'row', row }); continue; }
    let f = folds.get(row.fold);
    if (!f) { f = { kind: 'fold', app: row.fold, ...(row.foldKey ? { foldKey: row.foldKey } : {}), on: 0, total: 0, rows: [] }; folds.set(row.fold, f); out.push(f); }
    f.rows.push(row); f.total += 1; if (row.on) f.on += 1;
  }
  return out;
}

/** A fold's line: its name (the app's, or its own: "Lines I want to see") and how many of its rows are on ("Lists · 3 of 3"). */
export function circleOwnFoldLabel(fold, t) {
  return t('circle.override.fold', { app: t(fold.foldKey ?? `circle.settings.app.${fold.app}`), on: fold.on, total: fold.total });
}

/** A row's words: its locale entry, or for a capability "verb · noun" and, for a privacy floor, that it is one. */
export function circleOwnRowLabel(row, t) {
  if (!row?.capability) return t(row?.labelKey);
  const floor = row.capability.privacyFloor ? ` (${t('circle.settings.privacyFloor')})` : '';
  return `${capabilityLabel(t, row.capability)}${floor}`;
}

/**
 * The override patch a row's switch writes (`memberOverrideStore.update(circleId, patch)`). Only a declared row. A
 * capability row needs the override it changes: the opt-outs are written as one whole list.
 */
export function circleOwnPatch(key, on, override = null) {
  if (typeof key === 'string' && key.startsWith(CAP_ROW)) {
    const cap = key.slice(CAP_ROW.length);
    if (!cap) throw new Error(`circleOwnPatch: no own row "${key}"`);
    const out = new Set(Array.isArray(override?.capabilityOptOuts) ? override.capabilityOptOuts : []);
    if (on === true) out.delete(cap); else out.add(cap);
    return { capabilityOptOuts: [...out] };
  }
  if (typeof key === 'string' && key.startsWith(NOTICE_ROW)) {
    const kind = key.slice(NOTICE_ROW.length);
    if (!NOTICE_KINDS.includes(kind)) throw new Error(`circleOwnPatch: no own row "${key}"`);
    return { notices: { [kind]: on === true } };
  }
  const row = CIRCLE_OWN_ROWS.find((r) => r.key === key);
  if (!row) throw new Error(`circleOwnPatch: no own row "${key}"`);
  return row.patch(on);
}
