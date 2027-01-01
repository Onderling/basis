/**
 * HOW MANY POSTS THE PERSON'S OWN MODEL JUDGES A DAY. Matching works with or without a model; a model makes it more
 * accurate, and every post it judges costs the person a call to it (credits, on a paid model). In a busy circle that
 * adds up, so the person sets a daily cap: past it, the matching goes on without the model (shared labels only) until
 * the next day, and they are told that once.
 *
 * - The cap is one setting of the person (`match.judge.postsPerDay`, the parameter register, on every device of
 *   theirs). Each persona has its own count against it: what one persona's model judged does not use up another's.
 * - The count is kept on this device, sealed (it names the personas), per local calendar day. Another device of the
 *   person counts its own posts: a person with two devices can reach twice the cap (the model is set per device).
 * - A post counts once a day, however many of the persona's drivers it is compared with, and a verdict the device
 *   already holds asks nothing and counts nothing. Each verdict is kept in the count too, under a short hash of the
 *   question (post, driver, route), so a counted post is answered from it after a restart, a page reload or when the
 *   judge's memory let it go: the cap bounds the calls, not only the posts in memory. What is kept of a post is that
 *   hash and the model's verdict (yes or no, and its one-sentence reason, which may say what the post is about), never
 *   the post's own words; all of it goes at the day's end, and it is sealed like the count.
 * - 0 = the model judges nothing; the matching still runs on shared labels.
 */
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { sealedKeyValue } from './localStoreSeal.js';

/** The person's cap's key in the parameter register (declared in `paramsService.js`). */
export const MATCH_JUDGE_PER_DAY_KEY = 'match.judge.postsPerDay';

/**
 * The default: 30 judged posts a day per persona. A circle of friends or neighbours sees a handful of posts a day, so
 * the cap does not bite there; a busy circle with hundreds stops at 30. One judged post is about 300 to 500 tokens per
 * driver it is compared with, so 30 a day stays within cents on a paid model.
 */
export const MATCH_JUDGE_PER_DAY = 30;

/** The cap a stored or typed value stands for: a whole number from 0 up; anything else is the default. */
export function matchCapOf(value) {
  if (value === undefined || value === null || String(value).trim() === '') return MATCH_JUDGE_PER_DAY;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : MATCH_JUDGE_PER_DAY;
}

/**
 * A typed cap as the value to set, or `{error}` (a locale key). Both shells' field reads it through here.
 * @param {string|number} input
 * @returns {{value: number}|{error: string}}
 */
export function matchCapInput(input) {
  const s = String(input ?? '').trim();
  const n = Number(s);
  if (!s || !Number.isFinite(n) || n < 0 || Math.floor(n) !== n) return { error: 'circle.params.bad_number' };
  return { value: n };
}

/** The person's cap, read through the waist (`get-param`); unreadable = the default. */
export async function matchCapFrom(callSkill) {
  try {
    const r = await callSkill?.('params', 'get-param', { key: MATCH_JUDGE_PER_DAY_KEY });
    return r?.value === undefined || r?.value === null ? MATCH_JUDGE_PER_DAY : matchCapOf(r.value);
  } catch { return MATCH_JUDGE_PER_DAY; }
}

/** A short hash of a string (a post, a question): what the count keeps instead of the words. */
export function shortHashOf(text) {
  const s = String(text ?? '');
  let h = 5381;
  for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** A post as the count knows it: a short hash of what the judge reads of it (its words, labels and side). */
export function postKeyOf(signature) {
  return shortHashOf(JSON.stringify([String(signature?.text ?? ''), Array.isArray(signature?.tags) ? signature.tags : [], String(signature?.side ?? '')]));
}

/** How long a kept reason may be (a model's one sentence; a longer reply is cut, never stored whole). */
const REASON_KEPT_MAX = 400;

/** A verdict as the count keeps it: `{match, reason?}`; a reply that is not one is kept as '' (read as no verdict). */
function keptVerdictOf(verdict) {
  if (!verdict || typeof verdict !== 'object' || typeof verdict.match !== 'boolean') return '';
  return { match: verdict.match, ...(typeof verdict.reason === 'string' ? { reason: verdict.reason.slice(0, REASON_KEPT_MAX) } : {}) };
}

const dayOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * The count over an io (`{load, save}`), one per device. The count in memory is the truth while the app runs (a board
 * judges its posts at once); each change is written behind it, so a restart the same day goes on from it.
 * @param {{load: () => Promise<object|null>, save: (v: object) => Promise<void>}} io
 * @param {{now?: () => number}} [o]
 */
export function createMatchJudgeBudget(io, { now = () => Date.now() } = {}) {
  let state = null;
  let loading = null;
  let writing = Promise.resolve();
  const load = async () => {
    if (state) return state;
    if (!loading) loading = (async () => { try { return await io?.load?.(); } catch { return null; } })();
    const kept = await loading;
    if (!state) state = kept && typeof kept === 'object' && typeof kept.day === 'string' ? { day: kept.day, personas: kept.personas ?? {} } : { day: '', personas: {} };
    return state;
  };
  const today = async () => {
    const s = await load();
    const day = dayOf(now());
    if (s.day !== day) { s.day = day; s.personas = {}; }
    return s;
  };
  const save = () => { const snap = JSON.parse(JSON.stringify(state)); writing = writing.then(() => io?.save?.(snap)).catch(() => {}); return writing; };
  const rowOf = (s, persona) => {
    const row = (s.personas[persona] ??= { posts: [], verdicts: {}, refused: false, told: false });
    if (!row.verdicts || typeof row.verdicts !== 'object') row.verdicts = {};
    return row;
  };
  return {
    /** Whether the model may judge this post for this persona now; a yes counts it (once a day per post). */
    async take(persona, postKey, cap) {
      const s = await today();
      const row = rowOf(s, String(persona));
      if (row.posts.includes(postKey)) return true;
      if (row.posts.length >= matchCapOf(cap)) {
        if (!row.refused) { row.refused = true; save(); }
        return false;
      }
      row.posts.push(postKey);
      save();
      return true;
    },
    /** The verdict kept today for this question (`questionKey`, a short hash) for this persona, or undefined. */
    async verdictOf(persona, questionKey) {
      const v = (await today()).personas[String(persona)]?.verdicts?.[questionKey];
      return v === undefined ? undefined : v;
    },
    /** Keep the model's verdict on this question for the rest of the day, so it is never asked again today. */
    async keep(persona, questionKey, verdict) {
      const s = await today();
      rowOf(s, String(persona)).verdicts[questionKey] = keptVerdictOf(verdict);
      save();
    },
    /** True once a day per persona, the first time it is asked after the cap refused a post: the person is told then. */
    async tellOnce(persona) {
      const s = await today();
      const row = rowOf(s, String(persona));
      if (!row.refused || row.told) return false;
      row.told = true;
      save();
      return true;
    },
    /** How many posts this persona's model judged today on this device. */
    async judgedToday(persona) { return (await today()).personas[String(persona)]?.posts.length ?? 0; },
    /** Written (a test). */
    settled: () => writing,
  };
}

const STORAGE_KEY = storageName('matchJudgeCount');

/** The count's io, SEALED at rest (it names the personas), over localStorage (web) or AsyncStorage (phone). */
export function sealedMatchJudgeBudgetIo(storage) {
  const kv = sealedKeyValue(storage, { name: 'the model\'s daily match count', kind: 'data', strict: true, resealAtStart: [STORAGE_KEY] });
  return {
    load: async () => { try { return await kv.getJson(STORAGE_KEY); } catch { return null; } },
    save: async (v) => { try { await kv.setItem(STORAGE_KEY, JSON.stringify(v)); } catch { /* no content key yet: counted for this session only */ } },
  };
}

const budgets = new WeakMap();

/** The one count per shell storage (both the arriving post and the board use it). */
export function matchJudgeBudgetIn(storage) {
  if (!storage || (typeof storage !== 'object' && typeof storage !== 'function')) return createMatchJudgeBudget(null);
  if (!budgets.has(storage)) budgets.set(storage, createMatchJudgeBudget(sealedMatchJudgeBudgetIo(storage)));
  return budgets.get(storage);
}
