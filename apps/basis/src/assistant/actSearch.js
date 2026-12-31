/**
 * THE ACT SEARCH: which of the ops a person may use here does a free line most likely mean? On the device, no model,
 * no network. It ranks a catalogue's ops over their own words: the person description (`what`, Dutch and English), the
 * model hint (English, and the Dutch one where there is one), the "/" command word, the names of the noun it acts on,
 * its parameters' phrases and enum values; the gate files' family cue words add a bonus (the narrowing of
 * `toolFamilies.js`, kept as a bonus instead of a cut, so a line in two families keeps both).
 *
 * Grown from the help matcher (`rankHelpCards`, `help/helpAnswer.js`): the same words (stoplists, accents off) and the
 * same exact-or-stem hit, widened with a weight that favours rare words (BM25-like over the about 400 short texts),
 * per-field weights, and two stems Dutch needs (a shared stem, "afspraak" ~ "afspraken"; a compound's tail,
 * "boodschappenlijst" ~ "lijst").
 *
 * It never widens what may be offered: a caller hands it the candidate set (the door's), it ranks inside that set and
 * returns ids from it. Pure: both shells and the box call the same function.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { opDescription } from '../v2/opDescriptions.js';
import { chatHintFor } from '../v2/chatHints.js';
import { familiesNamed, familyCueWords } from '../v2/toolFamilies.js';
import { allManifests } from '../v2/manifestSources.js';
import { HELP_STOP_WORDS, searchWords, wordHit } from '../v2/help/helpAnswer.js';

/** How many ops the model is offered when the search is sure: the person's setting (Mij → settings). */
export const ACT_SEARCH_TOP_K_KEY = 'assistant.searchTopK';
/** Its default, set from the recall test (`test/v2/actSearchRecall.test.js`): see the numbers there. */
export const ACT_SEARCH_TOP_K = param({ key: ACT_SEARCH_TOP_K_KEY, scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: 8 });
/** The lowest and highest the setting takes: fewer than 3 leaves the model no choice, more than 20 costs a full list. */
const TOP_K_MIN = 3;
const TOP_K_MAX = 20;

/**
 * The person's top k as the search uses it: a whole number from 3 to 20; anything else is the default.
 * @param {unknown} value  the register's live value
 * @returns {number}
 */
export function actSearchTopK(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return ACT_SEARCH_TOP_K;
  return Math.min(TOP_K_MAX, Math.max(TOP_K_MIN, Math.round(n)));
}

/** Below this score a line matches nothing (0 to 1: the share of the line's rare words the op's words hold). */
export const ACT_SEARCH_FLOOR = param({ key: 'assistant.searchFloor', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 0.1 });
/** At or above this score, with the gap below, the search is sure. */
export const ACT_SEARCH_SURE = param({ key: 'assistant.searchSure', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 0.5 });
/** The lead the best op needs over the second for the search to be sure. */
export const ACT_SEARCH_GAP = param({ key: 'assistant.searchGap', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 0.1 });
/** What a family the line names adds to its ops' score. */
export const ACT_SEARCH_FAMILY_BONUS = param({ key: 'assistant.searchFamilyBonus', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 0.1 });

/** How much a hit in each of an op's texts counts (the description is the person's own words: the most). */
const FIELD_WEIGHT = Object.freeze({ what: 1, hint: 0.8, slash: 0.7, noun: 0.6, cue: 0.5, params: 0.4, enums: 0.4 });

/** Both languages' stoplists: a person writes either, whatever the app's language. */
const STOP = Object.freeze([...new Set([...HELP_STOP_WORDS.nl, ...HELP_STOP_WORDS.en])]);
const wordsOf = (s) => searchWords(String(s ?? '').replace(/\//g, ' '), STOP);

/** The size of the shared start two words need to count as one stem ("afspraak" ~ "afspraken"). */
const SHARED_STEM_MIN = 5;
/** A compound's tail counts from this length ("boodschappenlijst" ~ "lijst"). */
const TAIL_MIN = 4;

/** A Dutch past participle without its "ge" ("geblokkeerd" and "blokkeert" share a stem then). */
const unPrefixed = (w) => (w.length > 6 && w.startsWith('ge') ? w.slice(2) : w);

/** Two words that share a long enough start ("afspraak", "afspraken"). */
function sharedStem(a, b) {
  const short = a.length < b.length ? a : b;
  const long = short === a ? b : a;
  let n = 0;
  while (n < short.length && short[n] === long[n]) n += 1;
  return n >= SHARED_STEM_MIN && n >= 0.75 * short.length;
}

/**
 * The help matcher's hit, plus a shared stem and a compound's tail: exact 2, a stem 1, nothing 0.
 * @param {string} word @param {readonly string[]} list @returns {0|1|2}
 */
export function actWordHit(word, list) {
  const base = wordHit(word, list);
  if (base) return base;
  for (const t of list) {
    const short = t.length < word.length ? t : word;
    const long = short === t ? word : t;
    if (short.length >= TAIL_MIN && long.length > short.length && long.endsWith(short)) return 1;
    if (sharedStem(word, t) || sharedStem(unPrefixed(word), unPrefixed(t))) return 1;
  }
  return 0;
}

const nounNames = (manifest, noun) => {
  const names = manifest?.nouns?.[noun]?.names;
  if (!names) return [];
  return Object.values(names).flatMap((n) => (n && typeof n === 'object' ? [n.one, n.other] : [n]));
};

/**
 * The search's index over a catalogue: per op, its words per field. Build it once per catalogue.
 * @param {{opsById?: Map<string, {op?: object, appOrigin?: string}>}} catalogue  as `mergeManifests` makes it
 * @param {{manifests?: object[], langs?: string[]}} [o]  the manifests (for the nouns' names); the languages read
 * @returns {{docs: Array<{key: string, app: string, opId: string, fields: Record<string, string[]>}>}}
 */
export function actIndex(catalogue, { manifests = allManifests(), langs = ['nl', 'en'] } = {}) {
  const byApp = new Map((manifests ?? []).map((m) => [m?.app, m]));
  const cues = familyCueWords();
  const docs = [];
  const seen = new Set();
  for (const entry of catalogue?.opsById?.values?.() ?? []) {
    const op = entry?.op ?? entry;
    const app = entry?.appOrigin ?? '';
    if (!op?.id) continue;
    const key = `${app}.${op.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const manifest = byApp.get(app);
    const what = [], params = [], hint = [];
    for (const lang of langs) {
      const d = opDescription(app, op.id, lang);
      if (d) { what.push(d.what); params.push(...Object.values(d.params ?? {})); }
      hint.push(chatHintFor(app, op.id, lang) ?? '');
    }
    hint.push(op.surfaces?.chat?.hint ?? '');
    const noun = op.__generic?.noun ?? op.appliesTo?.type;
    const enums = (op.params ?? []).flatMap((p) => (Array.isArray(p?.schema?.enum) ? p.schema.enum : Array.isArray(p?.enum) ? p.enum : []));
    docs.push({ key, app, opId: op.id, fields: {
      what: wordsOf(what.join(' ')),
      hint: wordsOf(hint.join(' ')),
      slash: wordsOf(String(op.surfaces?.slash?.command ?? '').replace(/[-:_]/g, ' ')),
      noun: wordsOf(nounNames(manifest, noun).join(' ')),
      cue: wordsOf((cues[app] ?? []).join(' ')),
      params: wordsOf(params.join(' ')),
      enums: wordsOf(enums.map(String).join(' ')),
    } });
  }
  return { docs };
}

/** How well an op's words hold one word of the line: 0 to 1, the best field's weight times its hit. */
function fieldHit(doc, word) {
  let best = 0;
  for (const [field, list] of Object.entries(doc.fields)) {
    const h = (FIELD_WEIGHT[field] ?? 0) * actWordHit(word, list) / 2;
    if (h > best) best = h;
  }
  return best;
}

/**
 * The ops a line most likely means, best first.
 * @param {ReturnType<typeof actIndex>} index
 * @param {string} line
 * @param {{candidates?: Iterable<string>|null, limit?: number}} [o]  the keys (`<app>.<opId>`) the door may offer here
 *   (null: the whole index); how many to return (the person's top k; held to 3 to 20)
 * @returns {Array<{key: string, app: string, opId: string, score: number}>}  only ops with a score above 0
 */
export function actSearch(index, line, { candidates = null, limit = ACT_SEARCH_TOP_K } = {}) {
  const allow = candidates ? new Set(candidates) : null;
  const docs = (index?.docs ?? []).filter((d) => !allow || allow.has(d.key));
  const words = [...new Set(wordsOf(line))];
  if (!words.length || !docs.length) return [];
  const n = docs.length;
  const hits = words.map((w) => docs.map((d) => fieldHit(d, w)));
  const idf = hits.map((row) => {
    const df = row.filter((h) => h > 0).length;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  });
  const total = idf.reduce((a, b) => a + b, 0) || 1;
  const named = familiesNamed(line);
  const scored = docs.map((d, i) => {
    let s = 0;
    for (let w = 0; w < words.length; w++) s += idf[w] * hits[w][i];
    s /= total;
    if (s > 0 && named.has(d.app)) s += ACT_SEARCH_FAMILY_BONUS;
    return { key: d.key, app: d.app, opId: d.opId, score: Math.round(s * 1000) / 1000, i };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, actSearchTopK(limit))
    .map(({ i, ...r }) => r);   // eslint-disable-line no-unused-vars
}

/**
 * What the ranking says, for the door's situations: `sure` (the model gets the top k), `unsure` (the top few and a
 * second look), `none` (nothing above the floor).
 * @param {Array<{score: number}>} results  as `actSearch` returns them
 * @param {{floor?: number, sure?: number, gap?: number}} [o]
 * @returns {'sure'|'unsure'|'none'}
 */
export function actSearchVerdict(results, { floor = ACT_SEARCH_FLOOR, sure = ACT_SEARCH_SURE, gap = ACT_SEARCH_GAP } = {}) {
  const top = results?.[0]?.score ?? 0;
  if (top < floor) return 'none';
  const second = results?.[1]?.score ?? 0;
  return top >= sure && top - second >= gap ? 'sure' : 'unsure';
}
