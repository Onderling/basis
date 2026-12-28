// Personal-drivers matcher (#4) — the ON-DEVICE engine. Your private drivers never leave the device;
// each device scores an incoming item's driver signature against its OWN drivers locally and surfaces
// the matches. No network, no new crypto (invariant #7); the deterministic layer needs no model at all.
//
// EXPLAINABILITY IS A HARD INVARIANT (Frits, 2026-07-15): a match may only be surfaced if it can state
// its reason in plain language. So there are exactly two match sources, both explainable:
//   1. tag overlap        → reason { kind:'tags', tags:[shared…] }   (deterministic, offline, no model)
//   2. an injected LLM     → reason { kind:'llm', text:'…' }          (semantic, only WHEN a judge is wired)
// A raw similarity score is NEVER a match reason on its own (that was the TF-IDF trap: unexplainable
// mismatches). TF-IDF, if ever added, may only PRE-FILTER candidates INTO the judge — never surface.
//
// Pure deterministic core + an optional async judge-aware wrapper. web ≡ mobile.

import { consentedJudge } from './modelConsent.js';
import { normalizeTags, driversFromProperties, isDriverValue, normalizeDriverKind } from './drivers.js';
import { labelsOf, labelWordsOf } from './offeringWords.js';

/**
 * A "driver signature" is what an item carries for matching: `{ text, tags[] }` (#5 puts it on
 * questions/tasks). Its `tags` are its LABELS (`labelsOf`): the accepted ones plus the word table's labels found in
 * the text, in the same tag space as a driver's so overlap is stable. A plain word of the text is never a label.
 * @param {{text?:string, tags?:string[]}} sig
 */
export function deriveSignature({ text = '', tags = [], side } = {}) {
  const words = String(text ?? '').trim();
  return { text: words, tags: normalizeTags(labelsOf({ text: words, tags: normalizeTags(tags) })), ...(MATCH_SIDES.includes(side) ? { side } : {}) };
}

/**
 * The side a post is on: it `seeks` something (an ask), it `offers` something (an offer, something to lend), or it is
 * on a `topic` and does neither. A signature that states no side (a profile's matchable surface) is on none.
 */
export const MATCH_SIDES = Object.freeze(['seeks', 'offers', 'topic']);

/** The side a driver of mine is on, by its kind: what I offer, what I look for, or what I care about. */
export function driverSide(kind) {
  const k = normalizeDriverKind(kind);
  if (k === 'offering') return 'offers';
  if (k === 'desire' || k === 'goal') return 'seeks';
  return 'topic';
}

/**
 * WHICH THINGS MEET. Opposite sides meet (an ask meets my offering; an offer meets what I look for); a post on a topic
 * meets what I care about, whatever its side; two seekers never meet, nor two offerers. A signature with no side stated
 * meets every kind: the profile path, which compares two people's drivers. An item states its side or meets nothing
 * (`matchProfileDrivers`).
 * @param {string|undefined} side  the signature's side (`MATCH_SIDES`), or none
 * @param {string} kind            the driver's kind
 */
export function mayMeet(side, kind) {
  if (!MATCH_SIDES.includes(side)) return true;
  const mine = driverSide(kind);
  if (mine === 'topic') return true;
  return (side === 'seeks' && mine === 'offers') || (side === 'offers' && mine === 'seeks');
}

/**
 * Derive a driver signature FROM an item. An item that carries an explicit `driverSignature`
 * (#5 — questions/tasks author it) uses that; otherwise fall back to the item's own `{text, tags}`
 * (so a plain tagged post still matches). Returns a normalised `{text, tags}`.
 *
 * @param {{driverSignature?:object, text?:string, title?:string, tags?:string[]}} item
 * @param {{side?: string}} [o]  the side the post is on (`MATCH_SIDES`), as its caller reads it from the post's intent
 */
export function itemSignature(item, { side } = {}) {
  // Broadcast payloads carry these at the top level; a STORED item nests them under `source`. Accept both.
  const src = (item?.source && typeof item.source === 'object') ? item.source : {};
  const sig = item?.driverSignature ?? src.driverSignature;
  if (sig && typeof sig === 'object' && !Array.isArray(sig)) return deriveSignature({ side, ...sig });
  // Fall back to the author's EXISTING tags — `tags`, or a post's `skillTags` / `requiredSkills`
  // (which already ride the broadcast) — so a normally-tagged post is matchable with no new field.
  const tags = [
    ...(Array.isArray(item?.tags) ? item.tags : []),
    ...(Array.isArray(item?.skillTags) ? item.skillTags : []),
    ...(Array.isArray(item?.requiredSkills) ? item.requiredSkills : []),
    ...(Array.isArray(src.skillTags) ? src.skillTags : []),
    ...(Array.isArray(src.requiredSkills) ? src.requiredSkills : []),
  ];
  // the taxonomy category is one more tag, the same on the driver side (`categoryTag`): a post that only names its
  // category still meets an offering of that category — one matcher, no second rule
  const cat = typeof item?.categoryId === 'string' && item.categoryId ? item.categoryId : (typeof src.categoryId === 'string' ? src.categoryId : null);
  return deriveSignature({ text: item?.text ?? item?.title ?? '', tags: cat ? [...tags, categoryTag(cat)] : tags, side });
}

/** The tag a taxonomy category is on both sides of a match (item and driver). */
const CATEGORY_TAG = 'category-';
export function categoryTag(categoryId) {
  return `${CATEGORY_TAG}${categoryId}`;
}

/** A driver's labels, each with the word its owner wrote for it (`labelWordsOf`). */
function driverLabelWords(driver) {
  return labelWordsOf({ text: typeof driver?.text === 'string' ? driver.text : '', tags: normalizeTags(driver?.tags) });
}

/** A driver's tags as the matcher reads them: its labels (`labelsOf`), plus its category's tag when it has one. */
function driverTags(driver) {
  const own = [...driverLabelWords(driver).keys()];
  return typeof driver?.categoryId === 'string' && driver.categoryId ? [...own, categoryTag(driver.categoryId)] : own;
}

/**
 * Convenience bridge: match an item against the DRIVER properties held on a profile's property map
 * (pulls the drivers out with `driversFromProperties`, derives the item signature, then matches).
 * Deterministic when no `judge`; semantic when one is wired. This is the seam the app calls per
 * incoming feed item — the private drivers stay in the profile, on-device.
 *
 * @param {object} a
 * @param {Record<string, any>} a.properties   the profile's full property map
 * @param {object} a.item                       the incoming item (carries a driverSignature or text/tags)
 * @param {string} [a.side]                      the side the item is on (`MATCH_SIDES`): an ask, an offer, a topic
 * @param {Function} [a.judge]                   optional injected LLM judge
 * @param {(x:{key:string|null, kind:string}) => void} [a.onUnusable]  hears each judge answer that was dropped (`judgeVerdict`)
 * @param {number} [a.minShared=1]
 * @returns {Promise<Array<object>>}
 */
export async function matchProfileDrivers({ properties, item, side, judge, modelConsent = false, onUnusable, minShared = 1 } = {}) {
  const signature = itemSignature(item, { side });
  // an item that says neither what it seeks nor what it offers (nor that it is a topic) meets nobody: two seekers must
  // not meet through a post that left its kind out
  if (!MATCH_SIDES.includes(signature.side)) return [];
  return matchDriversSemantic({
    drivers: driversFromProperties(properties),
    signature,
    judge,
    modelConsent,
    onUnusable,
    minShared,
  });
}

/**
 * Build a driver-matching SIGNATURE from a candidate's MATCHABLE value-set — the `{ key → value }`
 * map produced by `releasedForMatching` (disclosure.js). This is the counterpart to `itemSignature`:
 * where that turns an incoming feed ITEM into a signature, this turns another person's matchable
 * surface into one, so MY drivers can be scored against it (profile↔profile matching).
 *
 * A driver value contributes its tags (+ text); a plain string value (a coarse-enum like a place)
 * contributes as a single tag. Everything flattens into the SAME normalised tag space the item
 * matcher already uses, so no new matching logic is needed — just a new signature source.
 *
 * NOTE: the input is a MATCHABLE set, never a disclosed one — the caller feeds it the output of
 * `releasedForMatching`, NOT `releasedValues`. The values are used only to compute a match on the
 * matcher's device; they are not surfaced anywhere (the de-identification model).
 *
 * @param {Record<string, any>} matchableValues   releasedForMatching(...) output
 * @returns {{text:string, tags:string[]}}
 */
export function matchableSignature(matchableValues) {
  const tags = [];
  const texts = [];
  for (const v of Object.values(matchableValues ?? {})) {
    if (isDriverValue(v)) {
      if (v.text) texts.push(v.text);
      for (const t of v.tags) tags.push(t);
    } else if (typeof v === 'string' && v.trim()) {
      tags.push(v);                       // a coarse-enum value (e.g. 'bird-watching') matches as a tag
    }
    // structured coded values ({code,system,…}) carry no tag space → not matched on here
  }
  return deriveSignature({ text: texts.join(' '), tags });
}

/**
 * PROFILE↔PROFILE matchable-aware match: score MY private drivers against a CANDIDATE's MATCHABLE
 * surface. My side never leaves my device (the drivers stay in `properties`); the candidate's side is
 * ONLY the matchable set they consented to expose for matching (`releasedForMatching` output) — never
 * their disclosed/roster values. Reuses the exact same explainable matcher (`matchDriversSemantic`):
 * tag overlap, optional injected judge, every surfaced match carries its plain-language reason.
 *
 * This is the on-device matcher's matchable path. The existing item path (`matchProfileDrivers`) is
 * unchanged — this ADDS the profile↔profile path by feeding the matcher a matchable-derived signature
 * instead of an item-derived one.
 *
 * @param {object} a
 * @param {Record<string, any>} a.properties         MY full property map (drivers pulled out locally)
 * @param {Record<string, any>} a.candidateMatchable a candidate's releasedForMatching(...) value-set
 * @param {Function} [a.judge]                        optional injected LLM judge
 * @param {number} [a.minShared=1]
 * @returns {Promise<Array<object>>}
 */
export function matchProfilesMatchable({ properties, candidateMatchable, judge, modelConsent = false, minShared = 1 } = {}) {
  return matchDriversSemantic({
    drivers: driversFromProperties(properties),
    signature: matchableSignature(candidateMatchable),
    judge,
    modelConsent,
    minShared,
  });
}

// TODO (P4c follow-ons, NOT in this pass — kept as seam notes):
//  • basis match-PROPOSAL trigger — call this from apps/basis (the driverMatchNotify seam) on
//    property-change and circle-join, not only per-incoming-feed-item, and surface "N people here
//    also care about Y — connect?" (NOTE-skills-vs-capabilities.md volley 3; the wiring is app-side).
//  • TEE two-sided-blind — matchProfilesMatchable is still ONE-SIDED: the candidate's matchable set
//    reaches this (the matcher's) device, safe today only via de-identification / anon circles. The
//    neither-side-exposed upgrade is TEE matching (drivers-#6), deferred.

/** A match on a label before one on the category alone; among equals the higher score first. */
const byStrength = (x, y) => (x.weak ? 1 : 0) - (y.weak ? 1 : 0) || y.score - x.score;

/** The tags two tag-lists share (normalised inputs assumed), first-seen order of `a`. */
export function sharedTags(a = [], b = []) {
  const set = new Set(b);
  return a.filter((t) => set.has(t));
}

/** Jaccard overlap ∈ [0,1] over two tag sets — used ONLY to RANK explainable matches, never to gate. */
export function jaccard(a = [], b = []) {
  if (!a.length && !b.length) return 0;
  const A = new Set(a); const B = new Set(b);
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * THE ONE COMPARISON: does this signature fit this driver, and why. Every caller that asks "do these two meet" asks
 * here. Null when the two may not meet by their sides (`mayMeet`) or share nothing. A shared LABEL is the reason
 * (`{kind:'tags'}`); the category alone is a weaker match (`weak`, `{kind:'category'}`): it is worded differently and
 * never notifies. `score` (Jaccard) only ranks.
 *
 * @param {{text?:string, tags?:string[], side?:string}} signature
 * @param {{kind:string, text:string, tags:string[], categoryId?:string}} driver
 * @param {{minShared?:number}} [opts]
 * @returns {{kind:string, score:number, sharedTags:string[], reason:object, weak?:true}|null}
 */
export function fits(signature, driver, { minShared = 1 } = {}) {
  const kind = driver?.kind ?? 'driver';
  if (!mayMeet(signature?.side, kind)) return null;
  const tags = normalizeTags(driverTags(driver));
  // a signature handed in raw (not through `deriveSignature`) is read by the same rule: labels, never plain words
  const theirs = normalizeTags(labelsOf({ text: typeof signature?.text === 'string' ? signature.text : '', tags: normalizeTags(signature?.tags) }));
  const shared = sharedTags(tags, theirs);
  // the reason names the label in the driver's own word (`fiets`), not the table's (`bicycle`)
  const words = driverLabelWords(driver);
  const labels = shared.filter((t) => !t.startsWith(CATEGORY_TAG)).map((t) => words.get(t) ?? t);
  if (labels.length >= minShared) return { kind, score: jaccard(tags, theirs), sharedTags: labels, reason: { kind: 'tags', tags: labels } };
  const category = shared.find((t) => t.startsWith(CATEGORY_TAG));
  if (category) return { kind, score: 0, sharedTags: [], weak: true, reason: { kind: 'category', categoryId: category.slice(CATEGORY_TAG.length) } };
  return null;
}

/**
 * DETERMINISTIC on-device match: score every private driver against the item signature, keep the
 * explainable (tag-overlapping) ones, ranked by score desc. `drivers` is a `{ key → driverValue }`
 * map (as stored on the profile) OR an array of driver values.
 *
 * @param {object} a
 * @param {Record<string,object>|Array<object>} a.drivers
 * @param {{text?:string, tags?:string[]}} a.signature
 * @param {number} [a.minShared=1]
 * @returns {Array<{key:string|null, kind:string, score:number, sharedTags:string[], reason:object}>}
 */
export function matchDrivers({ drivers, signature, minShared = 1 } = {}) {
  const sig = deriveSignature(signature);
  const entries = Array.isArray(drivers)
    ? drivers.map((v, i) => [String(i), v])
    : Object.entries(drivers ?? {});
  const out = [];
  for (const [key, driver] of entries) {
    const m = fits(sig, driver, { minShared });
    if (m) out.push({ key: Array.isArray(drivers) ? null : key, ...m });
  }
  out.sort(byStrength);
  return out;
}

/**
 * SEMANTIC on-device match: the deterministic matches PLUS, when an LLM `judge` is wired, the drivers
 * that DON'T share tags but the judge rules resonant (catching the synonyms tag-overlap misses). The
 * judge runs locally/privatemode/companion — the drivers still never leave a trusted environment.
 * Every judge match carries the judge's own reason, so the explainability invariant holds.
 *
 * The judge runs only under the persona's yes (`modelConsent: true`, from `modelConsentFor`): a judge handed in
 * without it is ignored, so no caller reaches a model on someone's drivers they did not agree to.
 *
 * `judge({ driver, signature })` resolves `{ match:boolean, reason?:string }`. A judge that throws (or
 * a missing judge) simply yields no semantic additions — the deterministic layer always stands. A judge MATCH needs a
 * reason: a loose one is enough (a synonym, a related word), none is not. An answer that says match without one, or
 * that is not an answer at all, is dropped and heard by `onUnusable`, so the app can tell the person (`judgeVerdict`).
 *
 * @param {object} a
 * @param {Record<string,object>|Array<object>} a.drivers
 * @param {{text?:string, tags?:string[]}} a.signature
 * @param {(x:{driver:object, signature:object})=>Promise<{match:boolean, reason?:string}>} [a.judge]
 * @param {(x:{key:string|null, kind:string}) => void} [a.onUnusable]  hears each dropped judge answer
 * @param {number} [a.minShared=1]
 * @returns {Promise<Array<{key:string|null, kind:string, score:number, sharedTags:string[], reason:object}>>}
 */
export async function matchDriversSemantic({ drivers, signature, judge: offered, modelConsent = false, onUnusable, minShared = 1 } = {}) {
  const judge = consentedJudge(offered, modelConsent);
  const sig = deriveSignature(signature);
  const isArray = Array.isArray(drivers);
  // One pass over a uniform [key, driver] list (arrays keyed by index → null in output, like matchDrivers).
  const entries = isArray
    ? drivers.map((v, i) => [i, v])
    : Object.entries(drivers ?? {});

  const tagMatches = [];
  const judgeCandidates = [];
  for (const [key, driver] of entries) {
    const outKey = isArray ? null : key;
    const m = fits(sig, driver, { minShared });
    if (m) tagMatches.push({ key: outKey, ...m });
    // nothing shared: only a judge can explain a match, and only for a pair that may meet at all
    else if (mayMeet(sig.side, driver?.kind ?? 'driver')) judgeCandidates.push([outKey, driver]);
  }
  tagMatches.sort(byStrength);
  if (typeof judge !== 'function') return tagMatches;

  const semantic = [];
  for (const [outKey, driver] of judgeCandidates) {
    let verdict;
    try { verdict = await judge({ driver, signature: sig }); }
    catch { continue; }   // a judge failure (no answer at all) never removes the deterministic layer
    const read = judgeVerdict(verdict);
    if (read.unusable) {
      try { onUnusable?.({ key: outKey, kind: driver?.kind ?? 'driver' }); } catch { /* a listener never breaks a match */ }
      continue;
    }
    if (read.match) {
      semantic.push({
        key: outKey, kind: driver?.kind ?? 'driver',
        score: 0,                              // no tag overlap → ranked below every tag match
        sharedTags: [],
        reason: { kind: 'llm', text: read.reason },   // the judge's OWN sentence, never a made-up one
      });
    }
  }
  // Tag matches first (explainable by shared tags), then judge matches (explainable by the judge's reason).
  return [...tagMatches, ...semantic];
}

/**
 * READ A JUDGE'S ANSWER. `{match: false}` is a plain no. `{match: true}` counts only with a reason in words: a loose one
 * is fine (a synonym, a related word), an empty one or one with no letter in it is not a reason. Anything that is not
 * such an answer (no object, `match` not a yes or a no) is garbled. Both of those are `unusable`: dropped, and told.
 * @param {*} verdict
 * @returns {{match: boolean, reason?: string, unusable?: true}}
 */
export function judgeVerdict(verdict) {
  if (!verdict || typeof verdict !== 'object' || typeof verdict.match !== 'boolean') return { match: false, unusable: true };
  if (!verdict.match) return { match: false };
  const reason = typeof verdict.reason === 'string' ? verdict.reason.trim() : '';
  if (!/\p{L}/u.test(reason)) return { match: false, unusable: true };
  return { match: true, reason };
}
