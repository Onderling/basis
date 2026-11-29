/**
 * basis v2 — the one row of the Circles and Contacts lists, and the one name filter over both.
 *
 * Circles and Contacts are the same kind of list (Frits 2026-11-20): a face or an initial, a name, one quiet line
 * under it, the count of what is new. The row's CONTENT is decided here, once, so the web and the phone paint the
 * same thing; each shell only draws it (web: `web/v2/listRow.js`, phone: `ListRow.js`). What only one list has —
 * a circle's proposals badge and pin, a contact's look-alike tell and former name — rides along on the row for the
 * shell to draw beside the shared parts.
 *
 * The filter is by the NAME shown only (Frits 2026-11-20: by name for now; search inside a circle is not this).
 */
import { faceOf } from './memberFace.js';
import { contactRowMeta } from './contactsSource.js';
import { nameShown } from './personLabel.js';

/**
 * A circle as a list row.
 * @param {object} c          a circle from the launcher's list (`{id, name, memberCount?, removed?, leaving?}`)
 * @param {object} [opts]
 * @param {object} [opts.preview]  this circle's tile preview (`buildTilePreviews`: `{subtitle, unread}`)
 * @param {Function} t
 * @returns {{key: string, name: string, initial: string, line: string, unread: number}}
 */
export function circleRowView(c, { preview = null } = {}, t) {
  const name = String(c?.name ?? '');
  // ONE line under the name, in this order: the removal, the leave on its way, what was said last, the count
  let line = '';
  if (c?.removed) line = t('circle.membership.removed_note');
  else if (c?.leaving) line = t(c.leaving.held ? 'circle.membership.leaving_note_held' : 'circle.membership.leaving_note');
  else if (typeof preview?.subtitle === 'string' && preview.subtitle) line = preview.subtitle;
  else if (c?.memberCount != null) line = t('circle.members', { count: c.memberCount });
  return {
    key: String(c?.id ?? ''),
    name,
    initial: faceOf({ name }).initial,
    line,
    unread: c?.removed ? 0 : Math.max(0, Number(preview?.unread) || 0),
  };
}

/**
 * A contact as a list row: named by what they say (never the key), the line is `contactRowMeta`.
 * @param {object} c          a Contacten row (`listContacts` / `loadContactRoster`)
 * @param {object} [opts]
 * @param {object} [opts.unread]  per contact `{unread}` (`buildContactUnread`)
 * @param {Function} t
 */
export function contactRowView(c, { unread = null } = {}, t) {
  const name = nameShown(c, t);
  return {
    key: String(c?.contactId ?? ''),
    name,
    initial: faceOf({ ...c, name }).initial,
    line: contactRowMeta(c, t),
    unread: Math.max(0, Number(unread?.[c?.contactId]?.unread) || 0),
  };
}

// Case- and accent-blind: "emi" finds "Émile", "OOST" finds "Buurtkring Oost".
const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Does this name contain the typed part? An empty query matches every name. */
export function nameMatches(name, query) {
  const q = fold(query);
  if (!q) return true;
  return fold(name).includes(q);
}

/** The rows whose name (read through `nameOf`) contains the typed part, in their own order. */
export function filterByName(rows, query, nameOf) {
  if (!fold(query)) return rows;
  return (rows ?? []).filter((r) => nameMatches(nameOf(r), query));
}
