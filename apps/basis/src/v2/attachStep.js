/**
 * THE ONE ATTACH STEP, for every door that sends a file: a circle's chat ("+ → File"), its board, and a contact thread
 * (a contact is a pair circle). Frits 2027-01-02: a contact and a circle take the same types and the same size path.
 *
 * This module holds what the doors share, so none of them decides it alone:
 *   - THE RULE: what a chooser offers (`pickable`), what is stored and sent (`stored`, after the sender's conversion of
 *     a GIF or HEIC to a JPEG still), the size a picture is encoded down to on every shell (`pictureMaxBytes`: the
 *     circle's fan cap, as every member gets a copy), and the most a file may be (`askedMaxBytes`: a file over the fan's
 *     cap goes to whoever asks for it). Each is the one existing value, re-exported, never a copy.
 *   - THE OUTCOME: every door's answer read as one of four kinds (`attachOutcome`), so both shells say it the same way.
 *
 * Kept open on purpose: the type list grows here (video is for after the alpha), and a new kind of picker (a camera
 * photo) is one more way to fill a door's `openFilePicker`, not a new step.
 */
import { PICKABLE_MIMES, ALLOWED_MIMES, ATTACH_TYPE_NAMES } from '@onderling-app/pinboard/lib/attachments';
import { FAN_FILE_MAX_BYTES, ASKED_FILE_MAX_BYTES } from './circleMediaFan.js';

export const ATTACH_RULE = Object.freeze({
  pickable: PICKABLE_MIMES,
  stored: ALLOWED_MIMES,
  typeNames: ATTACH_TYPE_NAMES,
  pictureMaxBytes: FAN_FILE_MAX_BYTES,
  askedMaxBytes: ASKED_FILE_MAX_BYTES,
});

/** What a door's chooser is asked for: the one list (web sets it as the input's accept, the phone filters its picker). */
export const ATTACH_PICK = Object.freeze({ accept: [...PICKABLE_MIMES] });

/** The four ways an attach ends, on every door. */
export const ATTACH_OUTCOMES = Object.freeze(['sent', 'held', 'refused', 'cancelled']);

/**
 * Any door's answer → `{kind, say}`: `say` is the sentence to show for a refusal, null otherwise (a sent or held file
 * is said by its bubble; a cancel says nothing). Reads the circle step's `{ok, embed}` / `{ok:false, cancelled}` and the
 * contact op's `{message, file, held}` / `{ok:false, code, error}` alike.
 * @param {object|null|undefined} r
 * @returns {{kind: 'sent'|'held'|'refused'|'cancelled', say: string|null}}
 */
export function attachOutcome(r) {
  if (!r || r.cancelled === true || r.code === 'cancelled') return { kind: 'cancelled', say: null };
  if (r.ok === false || (typeof r.error === 'string' && r.error)) return { kind: 'refused', say: typeof r.error === 'string' && r.error ? r.error : null };
  if (r.held === true) return { kind: 'held', say: null };
  return { kind: 'sent', say: null };
}
