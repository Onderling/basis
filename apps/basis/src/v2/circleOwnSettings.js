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

/** "Lines I want to see": one row per notice kind, under its own heading; `on` is the effective answer (noticeSettings.js). */
export const CIRCLE_OWN_NOTICES_KEY = 'circle.override.notices';
const NOTICE_ROW = 'notice:';

/**
 * "What I take part in": one row per capability of the circle's enabled apps that a member may decline (the admin left
 * it optional, or it is a privacy floor). On = I take part; off writes the key into `capabilityOptOuts`, which the same
 * gate then refuses. The recipe consent card sets these when a recipe is applied; here they are changed afterwards.
 */
export const CIRCLE_OWN_CAPABILITIES_KEY = 'circle.override.capabilities';
const CAP_ROW = 'cap:';

function optOutableCaps(override, { policy = null, sources = [] } = {}) {
  if (!Array.isArray(sources) || !sources.length) return [];
  return buildCapabilityMatrix(sources, {
    enabledApps: Array.isArray(policy?.apps) && policy.apps.length ? policy.apps : null,
    template:    policy?.capabilities || {},
    optOuts:     override?.capabilityOptOuts || [],
  }).filter((r) => r.enabled && r.optOutable);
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
      key: `${NOTICE_ROW}${kind}`, labelKey: `circle.notices.${kind}`, hintKey: null, groupKey: CIRCLE_OWN_NOTICES_KEY,
      on: wantsNotice(kind, { policy, override: override ?? {} }),
    })),
    ...optOutableCaps(override, { policy, sources }).map((r) => ({
      key: `${CAP_ROW}${r.key}`, labelKey: null, hintKey: null, groupKey: CIRCLE_OWN_CAPABILITIES_KEY, on: !r.optedOut,
      capability: { atom: r.atom, noun: r.noun, privacyFloor: !!r.privacyFloor },
    })),
  ];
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
