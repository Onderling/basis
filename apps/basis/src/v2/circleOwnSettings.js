/**
 * A CIRCLE'S SETTINGS, THE PERSON'S OWN PART: the switches that are this person's choice for this one circle (the member
 * override, circlePolicy.js `normalizeMemberOverride`), shown as rows on the circle's settings page of both shells and
 * saved at once, apart from the circle's own settings (which an admin saves, or a vote decides).
 *
 * Why here: "Tasks → My things" lived only on the member-override screen, whose ⋯ row is hidden (alphaSurface.js), so
 * the claim mirror (claimMirror.js) and the circle's "On your list" block it fills could not be reached by anyone.
 * A row is declared once: its words, how it reads the override, and the patch it writes.
 */

/** The rows, in their order on the page. */
export const CIRCLE_OWN_ROWS = Object.freeze([
  Object.freeze({
    key: 'tasksToPersonal',
    labelKey: 'circle.override.tasksToPersonal',
    hintKey: 'circle.settings.own_tasks_hint',
    read: (o) => o?.flowThrough?.tasksToPersonal === true,
    patch: (on) => ({ flowThrough: { tasksToPersonal: on === true } }),
  }),
]);

/** The section's heading over the rows. */
export const CIRCLE_OWN_HEADING_KEY = 'circle.override.title';

/**
 * The rows as a shell paints them, from this person's override for the circle.
 * @returns {Array<{key: string, labelKey: string, hintKey: string, on: boolean}>}
 */
export function circleOwnRows(override) {
  return CIRCLE_OWN_ROWS.map((r) => ({ key: r.key, labelKey: r.labelKey, hintKey: r.hintKey, on: r.read(override) }));
}

/** The override patch a row's switch writes (`memberOverrideStore.update(circleId, patch)`). Only a declared row. */
export function circleOwnPatch(key, on) {
  const row = CIRCLE_OWN_ROWS.find((r) => r.key === key);
  if (!row) throw new Error(`circleOwnPatch: no own row "${key}"`);
  return row.patch(on);
}
