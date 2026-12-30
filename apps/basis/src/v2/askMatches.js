/**
 * MATCHES UNDER MY OWN ASK — who in this circle offers what I asked for. Both shells paint these under the asker's
 * own open ask on the noticeboard; nobody else sees them, and nothing is written to the circle.
 *
 * The source is the roster only: a row's `offerings` are what that member RELEASED to this circle
 * (`normalizeCircleMembers`), so an offering kept private is matched by nobody. The match itself is the one
 * comparison on labels (`fits`, the same one the offerer's phone uses), computed on this device — no model in the path.
 *
 * Ask sends that member a question about it (`offeringAskForm.js`), and opens the contact thread where it was sent; Skip hides that match on THIS device (`createAskMatchSkips`).
 */
import { contactIdOf } from './contactId.js';
import { storageName } from './storageRegister.js';   // every storage name from the one register
import { findOfferingMatches } from './offeringFit.js';   // the roster walk with the one comparison handed in
import { noticeboardIntentOf } from '@onderling/item-types';
import { memberLabelFor } from './circleStream.js';
import { contactIdFor } from '../core/handlers/threadedChat.js';
import { sealedKeyValue } from './localStoreSeal.js';

/** The key a Skip is kept under: one match under one ask. */
export const askMatchSkipKey = (postId, webid) => `${postId}|${webid}`;

/**
 * @param {object} item  a pinboard item as `listOpen` returns it
 * @param {{viewerId?: string|null, members?: object[], policy?: string, skipped?: Iterable<string>}} [o]
 *   `members` = `normalizeCircleMembers` rows; `skipped` = this device's Skip keys
 * @returns {Array<{webid: string, address: string, label: string, offering: string, matchedTokens: string[]}>}
 *   only members with an address in this circle: a match nobody can ask is not shown
 */
export function askMatchChoices(item, { viewerId = null, members = [], policy = 'pairwise', skipped = [] } = {}) {
  if (!item || !viewerId || item.addedBy !== viewerId || item.completedAt) return [];
  if (noticeboardIntentOf(item) !== 'ask') return [];
  // who answered already carries an Accept; who I skipped stays hidden here
  const answered = new Set(Array.isArray(item.source?.responders) ? item.source.responders : []);
  const hidden = new Set(skipped ?? []);
  const others = (Array.isArray(members) ? members : [])
    .filter((m) => m?.id && m.id !== viewerId && m.circleAddress && !answered.has(m.id) && !hidden.has(askMatchSkipKey(item.id, m.id)));
  const addressOf = new Map(others.map((m) => [m.id, m.circleAddress]));
  const away = new Set(others.filter((m) => m.away).map((m) => m.id));
  return findOfferingMatches({ query: item.text ?? item.label ?? '', members: others })
    .filter((m) => typeof m.id === 'string' && addressOf.has(m.id))
    .map((m) => ({
      webid: m.id,
      address: addressOf.get(m.id),
      label: memberLabelFor(m.id, { members, viewerId, policy }) ?? m.label,
      offering: m.skill,
      matchedTokens: m.matchedTokens,
      ...(away.has(m.id) ? { away: true } : {}),
    }));
}

/**
 * The contact thread Ask opens: keyed by the PERSON behind the match's circle address (`identityOf`), so it is the
 * thread you already have with them when there is one — the same keying a reply to a post uses.
 */
export function askMatchThreadId(choice, { identityOf = null, persona = null } = {}) {   // `persona`: who I am in that circle
  return choice?.address ? contactIdOf(contactIdFor(identityOf, choice.address), persona) : null;
}

/**
 * This device's Skips — `{load, save}` is the shell's storage (localStorage / AsyncStorage); nothing leaves the device.
 * @returns {{ list: () => Promise<string[]>, add: (postId: string, webid: string) => Promise<string[]> }}
 */
export function createAskMatchSkips({ load, save } = {}) {
  const read = async () => {
    try { const v = load ? await load() : null; return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : []; } catch { return []; }
  };
  return {
    list: read,
    async add(postId, webid) {
      const key = askMatchSkipKey(postId, webid);
      const cur = await read();
      if (cur.includes(key)) return cur;
      const next = [...cur, key];
      if (save) { try { await save(next); } catch { /* best-effort persist */ } }
      return next;
    },
  };
}

const STORAGE_KEY = storageName('askMatchSkips');

/**
 * The Skips' io, SEALED at rest (ledger L1083: which ask posts the person skipped for whom), over localStorage (web) or
 * AsyncStorage (phone). Its first readers are the noticeboard's match rows (both shells, inside an opened circle, after
 * the agent's boot); before the key a read is "nothing kept" and a write is refused.
 */
export function sealedAskMatchSkipsIo(storage) {
  const kv = sealedKeyValue(storage, { name: 'the ask-match skips', kind: 'data', strict: true, resealAtStart: [STORAGE_KEY] });
  return {
    load: async () => { try { return await kv.getJson(STORAGE_KEY); } catch { return null; } },   // not JSON = kept + refused + said
    save: async (v) => { try { await kv.setItem(STORAGE_KEY, JSON.stringify(v)); } catch { /* private window / no content key yet */ } },
  };
}

/** The web's io (localStorage). */
export function localStorageAskMatchSkipsIo(storage = globalThis.localStorage) { return sealedAskMatchSkipsIo(storage); }

/** The phone's io (AsyncStorage). */
export function asyncStorageAskMatchSkipsIo(AsyncStorage) { return sealedAskMatchSkipsIo(AsyncStorage); }
