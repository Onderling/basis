/**
 * WHICH OF YOU A CONTACT KNOWS — the persona a contact is filed under.
 *
 * Until 2026-10-12 a persona was only a LENS over one identity (same key, same address, same pair id — only the
 * release differed). It is a separate self now:
 *
 * ON THE WIRE (2026-10-12): a contact filed under a persona this device runs talks to THAT persona — its turns are
 * authored by and sent as the persona, carry the persona's own card, are sealed from the persona's person key, and the
 * pair circle is the persona's with them (founded AS it, bound to it on this device). Nothing of the
 * default rides along. So the surface says it as it is: *"dit contact kent een andere jij"*. Switching an existing
 * contact to another persona later gives them a NEW contact on their side (the persona's card arrives with the next
 * turn); what they already knew of the old one, they keep — the hint says that too.
 *
 * The persona lives on the CONTACT ROW because the founding needs it before the pair circle exists; once the
 * circle exists, the release on its roster is the derived truth. One input, one projection — not two facts.
 * When L123 lands, the truth moves to the profile's `circleMemberships` and this field becomes a pointer to
 * it, which is why it is named for what it will still mean then: the profile this contact was made through.
 */
/** The profile every contact made before personas had a surface was made through. */
export const DEFAULT_PERSONA = 'default';

/**
 * The persona a contact row records — or `null` when it records none.
 *
 * Deliberately NOT defaulting. A missing value means "this row predates the field", which is a different
 * thing from "this contact sees the default persona", and only the backfill below may turn one into the
 * other — after checking. A read path that quietly supplies `default` is how the persona picker stayed
 * broken for weeks: `mijLoader` synthesised the row that was missing, so the hole was filled before anyone
 * could see it.
 */
export function personaOfContact(row) {
  const p = row?.persona;
  return (typeof p === 'string' && p.trim()) ? p.trim() : null;
}

/**
 * Write `default` onto the contact rows that predate this field — ONCE, EXPLICITLY, and only where it can be
 * PROVEN.
 *
 * The proof is the pair circle's own persona binding on this device: a pair circle is founded or joined AS the
 * persona the contact knows (`bindCirclePersona`), so the circle the row names says which self it is. Where it is the
 * default, `default` is a fact about the row and writing it records something true. Where it is another persona, the
 * premise is false for that row: it is reported and left alone, because writing `default` would record something untrue.
 *
 * A row with no pair circle yet (card-only, never written to), or naming one this device does not hold, is skipped:
 * there is no fact here to check against, and it gets its persona from the add flow when it is first used.
 *
 * The rows are the contact BOOK's rows as stored (`listContacts` → `contacts`), keyed by `webid` — the key the
 * persona is written under. Not the Contacten projection (`contactId`, no `persona`): that view cannot tell a
 * row that predates the field from one that has it.
 *
 * @param {object} a
 * @param {Array<object>} a.rows            contact book rows (`{ webid, pairCircleId?, persona? }`)
 * @param {(circleId: string) => string|null} a.personaOfCircle  the persona a circle this device holds is bound to
 *                                          ('default' when unbound), null for a circle it does not hold
 * @param {(webid: string, persona: string) => Promise<*>} a.setPersona
 * @returns {Promise<{written: number, skipped: number, mismatched: number, mismatches: string[]}>}
 */
export async function backfillContactPersonas({ rows = [], personaOfCircle, setPersona } = {}) {
  const out = { written: 0, skipped: 0, mismatched: 0, mismatches: [] };
  if (!Array.isArray(rows) || typeof personaOfCircle !== 'function' || typeof setPersona !== 'function') {
    return out;
  }
  for (const row of rows) {
    const webid = typeof row?.webid === 'string' && row.webid ? row.webid : null;
    if (!webid) { out.skipped += 1; continue; }
    if (personaOfContact(row)) { out.skipped += 1; continue; }          // already recorded — nothing to do
    const pairId = typeof row?.pairCircleId === 'string' ? row.pairCircleId : '';
    if (!pairId) { out.skipped += 1; continue; }                        // no pair circle yet: no fact to check
    let bound = null;
    try { bound = personaOfCircle(pairId) ?? null; } catch { bound = null; }
    if (bound === null) { out.skipped += 1; continue; }                 // not held here: no fact to check
    if (bound !== DEFAULT_PERSONA) {
      // Not the default identity's pair circle. Do not guess what it is.
      out.mismatched += 1;
      out.mismatches.push(webid);
      continue;
    }
    try { await setPersona(webid, DEFAULT_PERSONA); out.written += 1; }
    catch { out.mismatched += 1; out.mismatches.push(webid); }
  }
  return out;
}
