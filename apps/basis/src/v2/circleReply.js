// basis v2 — shared one-line circle-bubble text from a runDispatch reply (web + mobile).

import { translatorOr } from '../locales/translatorOr.js';
import { replyLine, replyFact } from './replyLine.js';

/** An op that answers a refusal with a code of its own (it did not throw): the codes with a sentence of their own. */
const OP_REFUSAL_KEYS = Object.freeze({
  'self-required': 'circle.errors.self_required',
  'no-such-persona': 'circle.errors.no_such_persona',
  'no-circle-address': 'circle.errors.no_circle_address',
  // folio's pod ops: no pod attached, the cross-pod copy not built, no such file on the pod, a path out of the folder
  'folio-no-pod': 'circle.errors.folio_no_pod',
  'folio-not-built': 'circle.errors.folio_not_built',
  'folio-not-on-pod': 'circle.errors.folio_not_on_pod',
  'folio-bad-path': 'circle.errors.folio_bad_path',
});
//
// The circle stream renders plain chat bubbles (no rich cards), so a dispatched command surfaces as a
// one-line confirmation; the real effect (task added/completed, …) propagates through the substrate to
// all members. Unifies web's `circleReplyText` and mobile's `circleReplyText`, which had drifted (web
// showed `✓ <label>` for EVERYTHING — add and complete were indistinguishable; mobile showed the raw
// payload text or "Done."). Now the op's VERB selects an Added:/Completed: phrasing; an op of the household families
// (`replyLine.js`, read from the reply's `opId`) reads the line the household bot says for it.
//
// `circle.bot.*` locale keys (added, completed, ok, failed, listed, done) must exist in both bundles.

/**
 * What a reply line says before its words: the key and values of the household line it is (`replyFact`), or null. The
 * shells keep it on the bubble (`said`), so a place that words it otherwise (the circle's tile) need not read the text.
 * @returns {{key: string, vars: object, when?: object, who?: Array, nobody?: boolean}|null}
 */
export function circleReplySaid(reply) {
  if (!reply?.opId || reply.error) return null;
  const p0 = reply.payload;
  const p = (p0 && typeof p0 === 'object' && p0.via === 'generic' && p0.result && typeof p0.result === 'object') ? p0.result : p0;
  let f = null;
  try { f = replyFact(p, { opId: reply.opId }); } catch { f = null; }
  return saidOfFact(f);
}

/**
 * A reply fact (`replyFact`) as a line keeps it (`said`): the key, its values, and who and when as the fact holds them
 * (plain data, so a bubble can keep it and a door can hand it on with its line), or null.
 */
export function saidOfFact(f) {
  if (!f || typeof f.key !== 'string') return null;
  return {
    key: f.key, vars: { ...(f.vars ?? {}) },
    ...(f.when ? { when: { ...f.when } } : {}),
    ...(f.who !== undefined ? { who: f.who } : {}),
    ...(f.nobody ? { nobody: true } : {}),
  };
}

/**
 * @param {{error?:{message?:string}, payload?:any}} reply  a runDispatch result
 * @param {{verb?:string, t?:function}} [opts]  the dispatched op's verb (distinguishes add/complete) + the localiser
 * @returns {string}
 */
export function circleReplyText(reply, { verb, t } = {}) {
  const tr = translatorOr(t, 'circleReply.js');
  if (reply && reply.error) {
    // `runDispatch` lifts an `{ok:false, error:'<code>'}` payload to reply.error with the code as its message: a known
    // code reads its own sentence there too
    const said = (reply.error && reply.error.message) || String(reply.error || '');
    return OP_REFUSAL_KEYS[said] ? tr(OP_REFUSAL_KEYS[said]) : tr('circle.bot.failed', { msg: said });
  }
  const p0 = reply ? reply.payload : null;
  // §1b — a GENERIC capability reply wraps the effect under `{via:'generic', result}` (dispatchCapability's
  // envelope). Unwrap it so the SAME label/items rendering applies (add → "Added: …", list → enumerated).
  const p = (p0 && typeof p0 === 'object' && p0.via === 'generic' && p0.result && typeof p0.result === 'object')
    ? p0.result
    : p0;
  // A result that says it FAILED (`ok: false` / `granted: false` with a code) is worded as a failure — never as "done":
  // a known code in its own sentence, any other with the failed line and the code.
  if (p && typeof p === 'object' && (p.ok === false || p.granted === false) && typeof p.error === 'string' && p.error) {
    return OP_REFUSAL_KEYS[p.error] ? tr(OP_REFUSAL_KEYS[p.error]) : tr('circle.bot.failed', { msg: p.error });
  }
  // An op of the families the household bot words (`replyLine`): the same line here as on the bot — web, mobile and
  // the box read one table. Any other op keeps the bubble below.
  const line = reply?.opId ? replyLine(p, { opId: reply.opId, t: tr }) : null;
  if (line) return line;
  // The human label of the affected item, across the shapes the apps return (`body` = the generic note field).
  const label = (p && typeof p === 'object')
    ? (p.task?.text ?? p.title ?? p.text ?? p.item?.label ?? p.item?.body ?? p.body ?? p.name ?? null)
    : (typeof p === 'string' && p.trim() ? p : null);
  if (label) {
    if (verb === 'complete') return tr('circle.bot.completed', { label });
    if (verb === 'add' || verb === 'create') return tr('circle.bot.added', { label });
    return tr('circle.bot.ok', { label });        // "✓ {{label}}" — other verbs
  }
  if (p && Array.isArray(p.items)) {
    if (p.items.length === 0) return tr('circle.bot.listEmpty');
    // Enumerate the items (a "what's on the shopping list?" answer should SHOW them, not just count).
    const labels = p.items.map((it) => (it && (it.label ?? it.text ?? it.title ?? it.body ?? it.name ?? it.id)) || '').filter(Boolean);
    if (!labels.length) return tr('circle.bot.listed', { n: p.items.length });
    const shown = labels.slice(0, 12).map((l) => `• ${l}`).join('\n');
    return labels.length > 12 ? `${shown}\n…(+${labels.length - 12} more)` : shown;
  }
  return tr('circle.bot.done');
}
