/**
 * WHICH CONTACT: one string that names whose contact a person is and who they are. A person two personas know is two
 * contacts, each with its own row and its own thread, so the person alone does not name one.
 *
 * The general persona's contact is named by the person (their webid), any other persona's by both. The id is this device's
 * own: it keys rows, threads and contact acts, and goes to nobody else (`contactParts` gives the person back).
 */
import { movedFromMark } from '@onderling-app/pinboard/lib/movedFromMark';

const MARK = 'as:';

/** @param {string} webid  @param {string|null} [persona]  none, or 'default': the general persona's */
export function contactIdOf(webid, persona = null) {
  return persona && persona !== 'default' && webid ? `${MARK}${persona}:${webid}` : webid;
}

/** @returns {{webid: string, persona: string|null}}  the person, and whose contact (null: the general persona's) */
export function contactParts(id) {
  if (typeof id !== 'string' || !id.startsWith(MARK)) return { webid: id, persona: null };
  const at = id.indexOf(':', MARK.length);
  return at < 0 ? { webid: id, persona: null } : { webid: id.slice(at + 1), persona: id.slice(MARK.length, at) };
}

/** The book row an id names, out of `rows`; null when none does. The person alone (no persona in the id) is the general
 *  persona's contact; when the general persona has none, the only one there is; of several, none. */
export function contactRowNamed(rows, id) {
  const { webid, persona } = contactParts(id);
  const theirs = (Array.isArray(rows) ? rows : []).filter((c) => c?.webid && c.webid === webid);
  const of = (self) => theirs.find((c) => contactIdOf(webid, c.persona) === contactIdOf(webid, self)) ?? null;
  if (persona) return of(persona);
  return of(null) ?? (theirs.length === 1 ? theirs[0] : null);
}

/** An act's args with `webid` as a contact id: the person in `webid`, whose contact in `persona`. Anything else as given. */
export function withContactNamed(args) {
  const { webid, persona } = contactParts(args?.webid);
  return persona ? { ...args, webid, persona: args.persona ?? persona } : args;
}

/**
 * The contact id an id OR AN ADDRESS of a person names in the book: as given when it names the persona, else the general
 * persona's contact, else the only one there is; of several other personas', as given (nobody's).
 */
export function contactIdAmong(rows, id) {
  if (typeof id !== 'string' || !id || contactParts(id).persona) return id;
  const named = (Array.isArray(rows) ? rows : []).filter((c) => [c?.webid, c?.pubKey, c?.peerAddr, c?.personKey?.pubKey].includes(id));
  const row = named.find((c) => contactIdOf('x', c.persona) === 'x') ?? (named.length === 1 ? named[0] : null);
  return row ? (contactIdOf(row.webid, row.persona) === row.webid ? id : contactIdOf(row.webid, row.persona)) : id;
}

/**
 * THE CONTACTS RE-FILED under another persona: the thread they had until then goes along. The row says whose it was as a
 * mark (`movedFromMark`), so only a device holding that persona too finds the thread to move.
 * @param {Array<object>} rows  the book's rows  @param {string[]} personas  the personas this device holds
 * @returns {Array<{from: string, to: string, at: number}>}
 */
export function contactMovesOf(rows, personas = []) {
  const moves = [];
  for (const c of Array.isArray(rows) ? rows : []) {
    if (!c?.webid || !c.movedFrom || !Number.isFinite(c.personaAt)) continue;
    const was = ['default', ...personas].find((p) => movedFromMark(p, c.webid, c.personaAt) === c.movedFrom);
    const from = was ? contactIdOf(c.webid, was) : null;
    const to = contactIdOf(c.webid, c.persona);
    if (from && from !== to) moves.push({ from, to, at: c.personaAt });
  }
  return moves;
}
