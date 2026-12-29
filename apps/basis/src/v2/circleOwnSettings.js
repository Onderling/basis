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

/**
 * The switches of their own, in their order on the page. Each is a row only while something in production reads it:
 * `tasksToPersonal` is read by the claim mirror, which both shells compose (`agent.useClaimMirror({ getOverride })`).
 * The override's `agentsMayContactMe` is not a row: the secure agent's inbound agent block reads it only when its
 * circle enforcement is given the circle's policy, members and envelope circle, and the shells' membrane does not
 * give those yet.
 */
export const CIRCLE_OWN_ROWS = Object.freeze([
  Object.freeze({
    key: 'tasksToPersonal',
    labelKey: 'circle.override.tasksToPersonal',
    hintKey: 'circle.settings.own_tasks_hint',
    read: (o) => o?.flowThrough?.tasksToPersonal === true,
    patch: (on) => ({ flowThrough: { tasksToPersonal: on === true } }),
  }),
]);

/** "Lines I want to see": one row per notice kind, under its own heading; `on` is the effective answer (noticeSettings.js). */
export const CIRCLE_OWN_NOTICES_KEY = 'circle.override.notices';
const NOTICE_ROW = 'notice:';

/** The section's heading over the rows. */
export const CIRCLE_OWN_HEADING_KEY = 'circle.override.title';

/**
 * The rows as a shell paints them, from this person's override for the circle (and the circle's policy, whose notice
 * defaults a line kind falls back to). A row with a `groupKey` stands under that heading.
 * @returns {Array<{key: string, labelKey: string, hintKey: string|null, groupKey: string|null, on: boolean}>}
 */
export function circleOwnRows(override, { policy = null } = {}) {
  return [
    ...CIRCLE_OWN_ROWS.map((r) => ({ key: r.key, labelKey: r.labelKey, hintKey: r.hintKey, groupKey: null, on: r.read(override) })),
    ...NOTICE_KINDS.map((kind) => ({
      key: `${NOTICE_ROW}${kind}`, labelKey: `circle.notices.${kind}`, hintKey: null, groupKey: CIRCLE_OWN_NOTICES_KEY,
      on: wantsNotice(kind, { policy, override: override ?? {} }),
    })),
  ];
}

/** The override patch a row's switch writes (`memberOverrideStore.update(circleId, patch)`). Only a declared row. */
export function circleOwnPatch(key, on) {
  if (typeof key === 'string' && key.startsWith(NOTICE_ROW)) {
    const kind = key.slice(NOTICE_ROW.length);
    if (!NOTICE_KINDS.includes(kind)) throw new Error(`circleOwnPatch: no own row "${key}"`);
    return { notices: { [kind]: on === true } };
  }
  const row = CIRCLE_OWN_ROWS.find((r) => r.key === key);
  if (!row) throw new Error(`circleOwnPatch: no own row "${key}"`);
  return row.patch(on);
}
