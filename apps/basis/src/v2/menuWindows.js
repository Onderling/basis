/**
 * A circle's menus, each the shared window with rows in it (src/v2/uiParts.js `menuRowParts`): the circle's
 * "⋯", the composer's "+", the circle's long-press menu in the list (a right-click on web) and a chat line's long-press
 * menu (`messageMenuRows`). Which rows each holds,
 * in what order and how each row reads is said here once; both shells paint these rows and wire what a row does
 * (web: web/v2/circleView.js, circleLauncher.js, attachControl.js; the phone: screens/v2/CircleLauncherScreen.js).
 *
 * Before, each shell listed the long-press rows itself, and they had drifted: the phone had Invite, web had not.
 */
import { attachEntryKey, attachEntryPinnable } from './attachEntries.js';
import { BOT_ACTOR } from './circleStream.js';

/**
 * The "⋯" rows: the projected circle actions (`circleActions` / `circleActionsMobile`, which already gate them and
 * grey an admin-only one with its reason while the roster is unknown). Every one opens a place. The header's back is
 * a link of its own, never a row.
 * @param {Array<{ id: string, labelKey: string, disabled?: boolean, reasonKey?: string }>} actions
 * @returns {Array<{ id: string, labelKey: string, reasonKey: string|null, opens: true, disabled: boolean }>}
 */
export function moreMenuRows(actions) {
  return (Array.isArray(actions) ? actions : [])
    .filter((a) => a && a.id !== 'back')
    .map((a) => ({ id: a.id, labelKey: a.labelKey, reasonKey: a.reasonKey ?? null, opens: true, disabled: a.disabled === true }));
}

/**
 * The long-press menu of a circle in the list: Invite, Pin to top, Mute, Put away, Settings, Leave. A toggle names the
 * way back once done (Unpin, Unmute, Take out). "Put away" says under it what it means; a circle this device does not
 * hold has no "Put away" (that is this device's own opt-out, on My data). Leave destroys: the danger colour.
 * @param {{ id: string }} circle
 * @param {{ pinned?: boolean, muted?: boolean, putAway?: boolean, notHere?: boolean }} [state]
 * @returns {Array<{ id: string, labelKey: string, subKey: string|null, opens: boolean, danger: boolean }>}
 */
export function tileMenuRows(circle, { pinned = false, muted = false, putAway = false, notHere = false } = {}) {
  if (!circle) return [];
  const row = (id, labelKey, { subKey = null, opens = false, danger = false } = {}) => ({ id, labelKey, subKey, opens, danger });
  return [
    row('invite', 'circle.invite.menu', { opens: true }),
    row('pin', pinned ? 'circle.tile.menu.unpin' : 'circle.tile.menu.pin'),
    row('mute', muted ? 'circle.tile.menu.unmute' : 'circle.tile.menu.mute'),
    ...(notHere ? [] : [putAway ? row('put-away', 'circle.tile.menu.take_out') : row('put-away', 'circle.tile.menu.put_away', { subKey: 'circle.tile.menu.put_away_sub' })]),
    row('settings', 'circle.tile.menu.settings', { opens: true }),
    row('leave', 'circle.tile.menu.leave', { danger: true }),
  ];
}

/**
 * The composer's "+" rows: one per entry (`attachEntriesFor`'s answer), an act done in place, with "Pin to +" behind
 * an entry that can be kept in the person's own "+" as a bookmark (an address only: an entry that fixes its args
 * cannot). `canPin`: the host wired the pin. `pinsFile`: a bookmark to the file entry can open the file picker; web's
 * browser opens a picker only from a tap on that page itself, so web says false.
 * @param {Array<object>} entries
 * @param {{ canPin?: boolean, pinsFile?: boolean }} [opts]
 * @returns {Array<{ id: string, entry: object, labelKey: string, opens: false, pin: boolean }>}
 */
export function attachMenuRows(entries, { canPin = false, pinsFile = true } = {}) {
  return (Array.isArray(entries) ? entries : []).filter(Boolean).map((e) => ({
    id: attachEntryKey(e),
    entry: e,
    labelKey: e.label ?? e.opId,
    opens: false,
    pin: canPin === true && attachEntryPinnable(e) && (pinsFile || e.via !== 'media'),
  }));
}

/**
 * The long-press menu of a line in a circle's chat (a right-click on web): what a person can do with someone else's
 * line. Today one row, "Report message": it files a `message` report to the circle's admins (the governance reports,
 * the same write path as before). It moved here from under every bubble (Frits 2026-12-27: the bubble holds only what
 * was said). Never on my own line, never on the app's, never on a notice the app renders, and only when the host can
 * file a report. No rows = no menu.
 * @param {object} row  a chat row (`chatRows` output)
 * @param {{ mine?: boolean, canReport?: boolean }} [opts]
 * @returns {Array<{ id: string, labelKey: string, subKey: string|null, opens: boolean, danger: boolean }>}
 */
export function messageMenuRows(row, { mine = false, canReport = false } = {}) {
  if (!row || row.id == null || row.id === '') return [];
  if (mine || row.senderSelf === true) return [];
  if (row.actor === BOT_ACTOR || row.event?.actor === BOT_ACTOR) return [];
  const kind = row.event?.payload?.kind ?? row.type ?? row.event?.type ?? null;
  if (kind !== 'chat-message') return [];
  const rows = [];
  if (canReport === true) rows.push({ id: 'report', labelKey: 'circle.governance.report_message', subKey: null, opens: false, danger: false });
  return rows;
}
