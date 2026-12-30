/**
 * "NOT FOR ME" — what a person said no to under a match, kept on THIS device and read by the matcher. Two answers:
 * this post only (the post is not matched again), or stop matching on this label (no driver matches on it any more,
 * in any circle, until the person takes it back). After a few "this post only" on one label the phone offers to make
 * that driver quiet (the three-way "use for matching", `matchSteering.js`). Nothing here is sent anywhere.
 *
 * A label is kept as the word table's label (`bicycle` for fiets, bike), so the stop holds whatever word names it.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { normaliseTag } from '@onderling/agent-registry/src/offeringWords.js';
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { sealedKeyValue } from './localStoreSeal.js';

/** How many "this post only" on one label before the phone offers to make that driver quiet. */
export const QUIET_OFFER_AFTER = param({ key: 'matchDeclines.quietOfferAfter', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });
/** How many declined posts are remembered; the oldest go first (a post that old is off the board). */
export const DECLINED_POSTS_KEPT = param({ key: 'matchDeclines.postsKept', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 500 });

export const emptyDeclines = () => ({ posts: [], labels: [], counts: {} });

/** The table's label for a word, or the word itself (lower case) where the table does not know it. */
export function declineLabelOf(word) {
  const w = String(word ?? '').trim().toLowerCase();
  if (!w) return null;
  return normaliseTag(w)?.tag ?? w;
}

/** Whatever was stored, as a well-formed list (a broken value reads as empty). */
function shaped(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return emptyDeclines();
  const strings = (a) => (Array.isArray(a) ? a.filter((s) => typeof s === 'string' && s) : []);
  const counts = {};
  if (v.counts && typeof v.counts === 'object') for (const [k, n] of Object.entries(v.counts)) if (Number.isInteger(n) && n > 0) counts[k] = n;
  return { posts: strings(v.posts), labels: strings(v.labels), counts };
}

/**
 * The matches that are left after what the person said no to.
 * @param {Array<object>} matches  as `matchProfileDrivers` returns them
 * @param {string|null} itemId
 * @param {object|null} declines   the stored list (`createMatchDeclines().read()`); absent = nothing declined
 */
export function withoutDeclined(matches, itemId, declines) {
  const list = Array.isArray(matches) ? matches : [];
  const state = shaped(declines);
  if (!state.posts.length && !state.labels.length) return list;
  if (itemId != null && state.posts.includes(String(itemId))) return [];
  if (!state.labels.length) return list;
  const stopped = new Set(state.labels);
  const out = [];
  for (const m of list) {
    if (m?.reason?.kind !== 'tags') { out.push(m); continue; }   // a category or a model match names no label to stop
    const words = (m.sharedTags ?? []).filter((w) => !stopped.has(declineLabelOf(w)));
    if (!words.length) continue;
    out.push(words.length === m.sharedTags.length ? m : { ...m, sharedTags: words, reason: { ...m.reason, tags: words } });
  }
  return out;
}

/**
 * This device's list. `{load, save}` is the shell's storage; a store that cannot be read or written never throws.
 * @returns {{
 *   read: () => Promise<{posts: string[], labels: string[], counts: Record<string, number>}>,
 *   declinePost: (postId: string, o?: {words?: string[], driverKey?: string|null}) => Promise<{offerQuiet: {driverKey: string, label: string, word: string}|null}>,
 *   stopLabel: (word: string) => Promise<void>,
 *   resumeLabel: (label: string) => Promise<void>,
 * }}
 */
export function createMatchDeclines({ load, save } = {}) {
  const read = async () => { try { return shaped(load ? await load() : null); } catch { return emptyDeclines(); } };
  const write = async (next) => { if (save) { try { await save(next); } catch { /* best-effort persist */ } } };
  return {
    read,
    async declinePost(postId, { words = [], driverKey = null } = {}) {
      const cur = await read();
      const id = String(postId ?? '');
      if (!id || cur.posts.includes(id)) return { offerQuiet: null };
      const counts = { ...cur.counts };
      let offerQuiet = null;
      for (const word of words) {
        const label = declineLabelOf(word);
        if (!label) continue;
        counts[label] = (counts[label] ?? 0) + 1;
        // offered once, at the count; a person who said no to the offer is not asked at every post after it
        if (counts[label] === QUIET_OFFER_AFTER && driverKey && !offerQuiet) offerQuiet = { driverKey, label, word };
      }
      await write({ ...cur, posts: [...cur.posts, id].slice(-DECLINED_POSTS_KEPT), counts });
      return { offerQuiet };
    },
    async stopLabel(word) {
      const label = declineLabelOf(word);
      const cur = await read();
      if (!label || cur.labels.includes(label)) return;
      await write({ ...cur, labels: [...cur.labels, label] });
    },
    async resumeLabel(label) {
      const cur = await read();
      if (!cur.labels.includes(label)) return;
      const counts = { ...cur.counts }; delete counts[label];   // a fresh start for the label: the offer may come again
      await write({ ...cur, labels: cur.labels.filter((l) => l !== label), counts });
    },
  };
}

const STORAGE_KEY = storageName('matchDeclines');

/**
 * The list's io, SEALED at rest (it says which posts and which subjects a person turned down), over localStorage (web)
 * or AsyncStorage (phone). Read inside an opened circle, after the agent's boot; before the key a read is "nothing
 * kept" and a write is refused.
 */
export function sealedMatchDeclinesIo(storage) {
  const kv = sealedKeyValue(storage, { name: 'the declined matches', kind: 'data', strict: true, resealAtStart: [STORAGE_KEY] });
  return {
    load: async () => { try { return await kv.getJson(STORAGE_KEY); } catch { return null; } },
    save: async (v) => { try { await kv.setItem(STORAGE_KEY, JSON.stringify(v)); } catch { /* private window / no content key yet */ } },
  };
}

/** The web's io (localStorage). */
export function localStorageMatchDeclinesIo(storage = globalThis.localStorage) { return sealedMatchDeclinesIo(storage); }

/** The phone's io (AsyncStorage). */
export function asyncStorageMatchDeclinesIo(AsyncStorage) { return sealedMatchDeclinesIo(AsyncStorage); }

/**
 * What "not for me" can be said to under a matched post: the post itself, and each label the match rests on (in the
 * person's own word). Null when the post carries no match.
 * @param {object} post  a board post as `annotateResonantPosts` returns it
 * @returns {{postId: string, driverKey: string|null, kind: string|null, words: string[]}|null}
 */
export function notForMeChoices(post) {
  const matches = post?.resonance?.matches;
  if (!post?.id || !Array.isArray(matches) || !matches.length) return null;
  const words = [...new Set(matches.flatMap((m) => (m?.reason?.kind === 'tags' ? (m.sharedTags ?? []) : [])))];
  return { postId: String(post.id), driverKey: matches[0].key ?? null, kind: matches[0].kind ?? null, words };
}

/**
 * The person's answer under a matched post, kept on this device. `word` absent = this post only; a word = stop
 * matching on that label. After a few "this post only" on one label it answers with an offer to make that driver
 * quiet in this circle, unless it is quiet or off there already (`modeOf`, from `matchModesOf`).
 * @returns {Promise<{offerQuiet: {driverKey: string, label: string, word: string}|null}>}
 */
export async function sayNotForMe({ declines, post, word = null, modeOf = null } = {}) {
  const choice = notForMeChoices(post);
  if (!choice || !declines) return { offerQuiet: null };
  if (word) { await declines.stopLabel(word); return { offerQuiet: null }; }
  const { offerQuiet } = await declines.declinePost(choice.postId, { words: choice.words, driverKey: choice.driverKey });
  if (!offerQuiet) return { offerQuiet: null };
  let mode = 'notify';
  try { if (typeof modeOf === 'function') mode = modeOf(offerQuiet.driverKey, choice.kind); } catch { /* the offer is harmless */ }
  return { offerQuiet: mode === 'notify' ? offerQuiet : null };
}
