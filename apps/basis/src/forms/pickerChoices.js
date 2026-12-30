/**
 * What a picker offers: the reply of the read a field names (`pickerSource: {listOp, appOrigin}`) as `{id, label}[]` —
 * one mapping both shells' forms use. A circle list (`listMyCircles` → `{circles, names}`) offers the circles by the
 * name a person gave them, without the pair circles (a contact's two-person circle is not a circle one picks); any
 * other list (`items`, `entries`, or a bare array) by its id (or webid) and its words.
 */
import { isPairCircleId } from '../v2/pairCircleId.js';

const idOf = (c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id ?? null));

/**
 * @param {unknown} reply
 * @param {Function} [t]  the host's translator: a circle no name reached is offered as 'Kring zonder naam', never its key
 * @returns {Array<{id: string, label: string}>}
 */
export function pickerChoices(reply, t) {
  if (Array.isArray(reply?.circles)) {
    const names = reply.names && typeof reply.names === 'object' ? reply.names : {};
    return reply.circles.map(idOf).filter((id) => typeof id === 'string' && id && !isPairCircleId(id))
      .map((id) => ({ id, label: String(names[id] || (typeof t === 'function' && t('circle.launcher.unnamed')) || id) }));
  }
  const rows = Array.isArray(reply) ? reply : (Array.isArray(reply?.items) ? reply.items : (Array.isArray(reply?.entries) ? reply.entries : []));
  return rows.filter((r) => r && (r.id ?? r.webid) != null)
    .map((r) => ({ id: String(r.id ?? r.webid), label: String(r.label ?? r.text ?? r.title ?? r.name ?? r.id ?? r.webid) }));
}

/**
 * Whether a pick SENDS the form: when it is the form's last open question, i.e. every other required field already has
 * a value. A lone picker (scan forms, /claim) sends at once; on "+ → List item" (which list, and what goes on it) a pick
 * made after the words sends, a pick made before them selects and waits for the words. Sent while a required field is
 * still empty, the entry would go without its words. One answer for both forms (web `domForm`, phone `OpPageModal`).
 * @param {{fields?: Array<{name: string, required?: boolean, readOnly?: boolean, value?: unknown}>}} spec  a `buildFormSpec` spec
 * @param {Record<string, unknown>} [values]  what the form holds now
 * @param {string} [picked]  the field the pick fills
 * @returns {boolean}
 */
export function pickSubmits(spec, values = {}, picked = null) {
  const open = (Array.isArray(spec?.fields) ? spec.fields : [])
    .filter((f) => f?.name !== picked && f?.required && !(f.readOnly && f.value !== undefined));
  return open.every((f) => { const v = values?.[f.name]; return v !== undefined && v !== null && String(v).trim() !== ''; });
}

/**
 * A field's choices, fetched through the shell's waist.
 * @param {(app: string, op: string, args: object) => Promise<unknown>} call
 * @param {string} appOrigin   the field's own app, for a source that names none
 * @param {Function} [t]        the host's translator (a nameless circle's word)
 * @returns {(decl: {listOp: string, appOrigin?: string, filter?: object}) => Promise<Array<{id: string, label: string}>>}
 */
export function makePickerFetcher(call, appOrigin, t) {
  return async (decl) => {
    if (!decl?.listOp || typeof call !== 'function') return [];
    const r = await call(decl.appOrigin ?? appOrigin, decl.listOp, decl.filter && typeof decl.filter === 'object' ? { ...decl.filter } : {});
    return pickerChoices(r, t);
  };
}

/** One choice is no question: its id; none or several → null (the form asks). */
export function onlyChoice(choices) {
  return Array.isArray(choices) && choices.length === 1 ? choices[0].id : null;
}

/**
 * A ceremony step's picks: the choices each picked param offers, read through the shell's fetcher — and NEVER filled.
 * A ceremony step is consent (the phrase, the claim, the submit tap); "one choice is no question" is for an op a scan
 * reached (`opFormOrRun`), never for a ceremony.
 * @param {{params: Array<{name: string, pickerSource?: object}>}|null} form   `renderFlow`'s form
 * @param {(decl: object) => Promise<Array<{id: string, label: string}>>} fetchChoices
 * @returns {Promise<Record<string, Array<{id: string, label: string}>>>}
 */
export async function ceremonyChoices(form, fetchChoices) {
  const out = {};
  for (const p of form?.params ?? []) {
    if (!p?.pickerSource || typeof fetchChoices !== 'function') continue;
    out[p.name] = await Promise.resolve(fetchChoices(p.pickerSource)).catch(() => []);
  }
  return out;
}
