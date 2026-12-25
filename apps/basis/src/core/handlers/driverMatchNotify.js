/**
 * Drivers match→notify (#5) — the on-device seam the feed calls per incoming item.
 *
 * When an item (a question/task/post carrying a driverSignature, or just tags/text) arrives, we match
 * it LOCALLY against the user's own drivers and, on a resonant match, fire ONE notification carrying
 * the explainable reason. The private drivers never leave the device; the match runs here.
 *
 * REUSE, not new machinery:
 *   - matching = `matchProfileDrivers` (@onderling/agent-registry) — tag overlap + optional injected judge.
 *   - drivers  = injected `getDrivers()` (→ getProfileDrivers on the active persona).
 *   - notify   = injected `notify()` (→ the existing publishEvent `{app,type:'notification'}` / wake path).
 *   - the OUTREACH (anonymous DM + reveal escalation) is the USER's follow-up on the notification via the
 *     EXISTING chat channel (respondToItem / chat-p2p + Reveals) — never automatic, never here.
 *
 * The notification text is built from the match's own reason so the "no unexplainable matches" invariant
 * holds end-to-end: a shared-tags match says the tags; a judge match says the judge's sentence.
 */

import { translatorOr } from '../../locales/translatorOr.js';
import { matchProfileDrivers, defaultMatchMode } from '@onderling/agent-registry';
import { withoutDeclined } from '../../v2/matchDeclines.js';   // what the person said "not for me" to, on this device
import { postSide } from '../../v2/postSide.js';

export { postSide };

/**
 * Annotate noticeboard posts with driver RESONANCE for render (#5, item b). Each post that matches the
 * user's drivers gets `resonance: { reason, matches }`; the rest pass through unchanged. Reuses the same
 * on-device matcher; the private drivers never leave the device. The reach-out itself is the EXISTING
 * "respond" action on a resonant post (respondToItem → anonymous @handle DM) — not a new affordance.
 *
 * @param {object} a
 * @param {Array<object>} a.posts
 * @param {() => Promise<Record<string,object>>} a.getDrivers
 * @param {Function} [a.judge]
 * @param {boolean} [a.modelConsent=false]  the persona's word on a model judging its drivers (`modelConsentFor`);
 *                                          without a yes the judge is never called
 * @param {number} [a.minShared=1]
 * @param {Function} [a.t]  the shell's translator: the reason is worded in the person's language
 * @param {() => Promise<(key: string, kind: string) => string>} [a.getMatchModes]  the persona's "use for matching"
 *   choice per driver in this circle (`matchModesOf`); absent = the kind's default
 * @returns {Promise<Array<object>>}  posts, each optionally carrying `resonance`
 */
export async function annotateResonantPosts({ posts, getDrivers, getMatchModes, getDeclines, judge, modelConsent = false, minShared = 1, t } = {}) {
  const list = Array.isArray(posts) ? posts : [];
  let drivers = {};
  // a driver switched off for matching is not compared; a quiet one is, and shows here like any other
  try { drivers = (await steered(getDrivers, getMatchModes)).drivers; } catch { drivers = {}; }
  if (!drivers || Object.keys(drivers).length === 0) return list;
  const declines = await declinesOr(getDeclines);
  return Promise.all(list.map(async (p) => {
    let matches = [];
    try { matches = await matchProfileDrivers({ properties: drivers, item: p, side: postSide(p) ?? undefined, judge, modelConsent, minShared }); }
    catch { matches = []; }
    matches = withoutDeclined(matches, p?.id ?? null, declines);
    return matches.length ? { ...p, resonance: { reason: matchReasonText(matches[0], t), matches } } : p;
  }));
}

/** This device's "not for me" list, or null where there is none or it cannot be read (then nothing is filtered). */
async function declinesOr(getDeclines) {
  try { return typeof getDeclines === 'function' ? await getDeclines() : null; } catch { return null; }
}

/**
 * My drivers as the person steers them: the ones switched OFF for matching left out, and the mode of each of the
 * rest (`getMatchModes`, the persona's choice per circle; without it the kind's default, as outside any circle).
 * @returns {Promise<{drivers: Record<string, object>, modeOf: (key: string, kind: string) => string}>}
 */
async function steered(getDrivers, getMatchModes) {
  const all = (await getDrivers?.()) ?? {};
  let modeOf = null;
  try { modeOf = typeof getMatchModes === 'function' ? await getMatchModes() : null; } catch { modeOf = null; }
  if (typeof modeOf !== 'function') modeOf = (_key, kind) => defaultMatchMode(kind);
  const drivers = Object.fromEntries(Object.entries(all).filter(([key, d]) => modeOf(key, d?.kind) !== 'off'));
  return { drivers, modeOf };
}

/**
 * A match's reason as a locale key and its values. The WORDS are the locale's (`matchReasonText`): a shared label, the
 * category alone (weaker than a label, and said as such), a judging model's own sentence, or that a model gave none.
 * @returns {{key: string, vars: object}}
 */
export function matchReasonParts(match) {
  const reason = match?.reason;
  if (reason?.kind === 'tags') return { key: 'circle.match.reason_labels', vars: { labels: reason.tags.join(', ') } };
  if (reason?.kind === 'category') return { key: 'circle.match.reason_category', vars: {} };
  if (reason?.kind === 'llm' && reason.text) return { key: 'circle.match.reason_model', vars: { text: reason.text } };
  return { key: 'circle.match.reason_model_unsaid', vars: {} };
}

/** The reason of a single match in the person's language: under a post, on a nearby ask, in the notification. */
export function matchReasonText(match, t) {
  const { key, vars } = matchReasonParts(match);
  return translatorOr(t, 'driverMatchNotify.js')(key, vars);
}

/**
 * Evaluate ONE incoming item against the user's drivers. Returns the explainable matches (possibly []).
 * Never throws — a matching failure yields no matches (the feed must not break on a bad item).
 *
 * @param {object} a
 * @param {object} a.item                         the incoming item (driverSignature | text/tags)
 * @param {string} [a.side]                       the item's side when its caller knows it (a nearby ask `seeks`);
 *                                                else read from the item (`postSide`)
 * @param {() => Promise<Record<string,object>>} a.getDrivers   loads the active persona's drivers
 * @param {Function} [a.judge]                    optional injected LLM judge
 * @param {boolean} [a.modelConsent=false]        the persona's yes; the judge runs only under it
 * @param {number} [a.minShared=1]
 * @returns {Promise<Array<object>>}
 */
export async function evaluateItemForDrivers({ item, side, getDrivers, getMatchModes, judge, modelConsent = false, minShared = 1 } = {}) {
  if (!item || typeof getDrivers !== 'function') return [];
  let drivers = {};
  try { drivers = (await steered(getDrivers, getMatchModes)).drivers; } catch { return []; }
  if (!drivers || Object.keys(drivers).length === 0) return [];
  try { return await matchProfileDrivers({ properties: drivers, item, side: side ?? postSide(item) ?? undefined, judge, modelConsent, minShared }); }
  catch { return []; }
}

/**
 * Match an incoming item and, if it resonates, fire ONE notification. The notification payload carries
 * the item ref + the top match's explainable reason (so the UI can offer "reach out" via the existing
 * anonymous-talk channel, and show WHY). Returns `{ notified, matches }`.
 *
 * `notify(payload)` receives `{ itemId, itemTitle, matches, topReason, message }` — the caller maps it
 * onto the existing publishEvent `{app:'pinboard', type:'notification', payload:{message}}` shape.
 *
 * @param {object} a
 * @param {object} a.item
 * @param {() => Promise<Record<string,object>>} a.getDrivers
 * @param {(payload:object) => void} a.notify
 * @param {Function} [a.judge]
 * @param {number} [a.minShared=1]
 * @returns {Promise<{notified:boolean, matches:Array<object>}>}
 */
export async function notifyIfResonant({ item, getDrivers, getMatchModes, getDeclines, notify, judge, modelConsent = false, minShared = 1, t } = {}) {
  // the modes are read once and used for both: which drivers are compared, and which of the matches may notify
  let modeOf = (_key, kind) => defaultMatchMode(kind);
  try { const m = typeof getMatchModes === 'function' ? await getMatchModes() : null; if (typeof m === 'function') modeOf = m; } catch { /* the defaults hold */ }
  const found = await evaluateItemForDrivers({ item, getDrivers, getMatchModes: async () => modeOf, judge, modelConsent, minShared });
  // a post or a label the person said "not for me" to is not matched again
  const matches = withoutDeclined(found, item?.id ?? item?.source?.requestId ?? null, await declinesOr(getDeclines));
  // a match on the category alone is shown under the post, it never notifies; nor does a driver set to quiet
  const strong = matches.filter((m) => !m.weak && modeOf(m.key, m.kind) === 'notify');
  if (!strong.length || typeof notify !== 'function') return { notified: false, matches };
  const top = strong[0];
  const itemTitle = item?.title ?? item?.text ?? '';
  const reason = matchReasonText(top, t);
  const title = String(itemTitle ?? '').slice(0, 48);
  try {
    notify({
      itemId: item?.id ?? item?.source?.requestId ?? null,
      itemTitle,
      matches,
      topReason: reason,
      // one plain line: what arrived and why this phone thinks it fits; reaching out is the person's own step
      message: translatorOr(t, 'driverMatchNotify.js')(title ? 'circle.match.notify' : 'circle.match.notify_untitled', { title, reason }),
    });
  } catch { /* a notify failure must not break feed ingestion */ }
  return { notified: true, matches };
}
