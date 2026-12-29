/**
 * basis v2 — one read-through cache for the roster reads at the `pinboard` waist.
 *
 * Found on the phone (2026-08-30, story 8 → N8/N9): at boot every lane walks every circle's roster on its
 * own — the governance, membership, key and grants catch-ups each call `listMyCircles` then a roster read
 * per circle, the frontier replays do the same, the pairing check again, and the membership verifier reads
 * the roster per statement it binds. ~45 roster reads a minute at rest, each a signed envelope round trip
 * to the pinboard agent over the internal bus plus the per-member work in the handler. That saturated the JS
 * thread for the first two minutes after launch — native mDNS promises resolved 20–80 s late — and it is
 * battery all day.
 *
 * The callers are right to ask; they are wrong to each ask the wire. A roster changes on a membership
 * statement, not between two lanes' catch-ups a millisecond apart. So: the three reads share one answer per
 * (op, circle) for a short window, concurrent callers share the in-flight promise, and any write through
 * the same waist — or a membership statement landing — invalidates. The callers keep their code.
 *
 * Deliberately NOT a longer verifier memo: a stale roster is a security question for the verifier
 * (binding a statement to membership), so the window is short and every membership change clears it.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/**
 * How long one roster answer serves every caller. Measured on the phone: the boot kicks (one per lane, 2–3.5 s
 * apart on paper) land 10–20 s apart because each read costs the saturated JS thread ~0.5 s, so a 5 s
 * window never overlapped two lanes. 30 s covers the whole boot sequence; a membership change inside the
 * window clears it (writes through the waist, landed statements, the store's own change event).
 */
export const ROSTER_READ_TTL_MS = param({
  key: 'rosterRead.ttlMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000,
});

/** The pinboard ops this cache answers. Everything else through the waist is treated as a potential write. */
export const ROSTER_READ_OPS = Object.freeze(['listGroupMembers', 'listGroupRoster', 'listMyCircles']);

/** Pinboard ops that only read something else — they do not touch the roster, so they must not invalidate. */
const NON_ROSTER_READS = new Set([
  'listFeed', 'listPosts', 'searchPosts', 'whoAmI', 'getCurrentGroup', 'listSkills', 'getProfile',
  'listGroupChatHistory', 'listMyHandle', 'getGroupInvite', 'listGrants', 'getPolicy', 'briefSummary',
  'getGroupRules', 'getCurrentMembershipCode', 'getMyProfile', 'listMyHandles',
  'myCircleExit',   // asked before every write into a circle (circleWriteOpen.js): a fold read, it writes nothing
]);

/**
 * Pinboard writes that can change the roster of THE CIRCLE THEY NAME and of no other: a member's address, a redemption
 * and the rules go into that circle's own rows, the broadcasts only send. Each comes once per member at a join, and
 * each used to empty the whole window, so every other circle's roster was folded again for one that had not changed.
 * An op goes on this list only when its handler was read; every other write empties the window as before.
 */
const WRITES_OF_ONE_CIRCLE = new Set([
  'recordCircleAddressAnnouncement', 'recordRemoteRedemption', 'recordGroupRulesUpdate',
  'broadcastCircleMembership', 'broadcastCircleAddresses', 'broadcastCircleGovernance', 'broadcastCircleItems',
  'broadcastCircleChatStatement', 'broadcastCircleKeyStatement',
]);

export function isRosterRead(opId) { return ROSTER_READ_OPS.includes(opId); }

/** UNDER TEST ONLY (test/support/rosterReentryCheck.setup.js): told the key of every read any window refuses, so a test
 *  whose callers swallow the refusal still fails. No shell sets it (pinned in rosterReadCache.test.js). */
let reentryCheck = null;
export function setRosterReentryCheck(fn) { const before = reentryCheck; reentryCheck = typeof fn === 'function' ? fn : null; return before; }
export function rosterReentryCheckSet() { return reentryCheck !== null; }

/**
 * @param {object} [deps]
 * @param {number} [deps.ttlMs]
 * @param {() => number} [deps.now]
 * @param {{getStore: () => any, run: (store: any, fn: Function) => any}|null} [deps.context]  where the host can say which
 *   run a call is inside (an AsyncLocalStorage on node: the box, every test boot): a read asked from inside its OWN run
 *   is refused at once instead of being handed the read that is asking (which waits on itself and never answers).
 *   Absent on the phone and the web (no async context there); concurrency alone cannot tell a re-entry from a sibling.
 * @param {(key: string) => void} [deps.onReentry]  told the key of each refused read (the agent logs it)
 * @returns {{ read, kept, afterWrite, invalidate, invalidateAll, size, reentries }}
 */
export function createRosterReadCache({ ttlMs = ROSTER_READ_TTL_MS, now = () => Date.now(), context = null, onReentry = null } = {}) {
  const entries = new Map();   // key → { at, promise, circleId, token, settled } — token: this run's mark in the context
  let reentries = 0;

  const keyFor = (opId, args) => {
    if (!isRosterRead(opId)) return null;
    const circleId = args?.groupId ?? '';
    // the spineless read comes in two (the ceremony rule's plain trail, and the trail with the ceremony retirements)
    return `${opId}|${circleId}|${args?.spineless === true ? (args?.withRetirements === false ? 't' : 's') : ''}`;
  };

  function invalidate(circleId) {
    for (const [k, e] of entries) {
      if (e.circleId === circleId || e.circleId === '' /* listMyCircles */) entries.delete(k);
    }
  }
  function invalidateAll() { entries.clear(); }

  return {
    /**
     * Answer a roster read from the window, or run it once for everyone asking in the window.
     * A rejected read is forgotten immediately — a failure must not be served for five seconds.
     */
    read(opId, args, run) {
      const key = keyFor(opId, args);
      if (!key) return run();
      // THE RUNS THIS CALL IS INSIDE (a token per run): asking a key while that key's read IN FLIGHT is one of them is a
      // check reached from within the roster read that asks the roster again; handed that read, it would wait on itself.
      // A task the run started and did not await (a timer, a kick) inherits the tokens too: once the run has settled it
      // is answered like anyone else, since nothing waits on itself any more.
      const inside = context ? context.getStore() : null;
      const flying = entries.get(key);
      if (flying && !flying.settled && inside instanceof Set && inside.has(flying.token)) {
        reentries += 1;
        try { onReentry?.(key); } catch { /* the refusal stands */ }
        try { reentryCheck?.(key); } catch { /* the refusal stands */ }
        return Promise.reject(new Error(`roster read ${key} asked from inside its own run: a check reached from the roster read must not read the roster`));
      }
      if (flying && now() - flying.at < ttlMs) return flying.promise;
      const token = {};
      const promise = context
        ? Promise.resolve().then(() => context.run(new Set([...(inside instanceof Set ? inside : []), token]), run))
        : Promise.resolve().then(run);
      const entry = { at: now(), promise, circleId: args?.groupId ?? '', token, settled: false };
      entries.set(key, entry);
      promise.then(() => { entry.settled = true; }, () => { entry.settled = true; });
      promise.catch(() => { if (entries.get(key)?.promise === promise) entries.delete(key); });
      return promise;
    },
    /**
     * ONE CIRCLE'S PART OF THE CIRCLE LIST, kept for who asked (a persona has its own): the list folds every circle it
     * names, and a change in one says nothing about the others. It stands in the same window under its own circle, so
     * whatever drops that circle's roster drops this with it; WHICH circles are on the list is read each time, never
     * kept. An answer of null (nothing to say yet) or a failure is not kept. The list that used it is no younger than
     * the oldest part in it, so no answer outlives the window by standing in another.
     * @param {string} circleId
     * @param {string} self   who asks
     * @param {() => Promise<any>} run
     */
    async kept(circleId, self, run) {
      const key = `part|${circleId}|${self ?? ''}`;
      let e = entries.get(key);
      if (!e || now() - e.at >= ttlMs) {
        e = { at: now(), promise: Promise.resolve().then(run), circleId, token: {}, settled: false };
        entries.set(key, e);
      }
      const drop = () => { if (entries.get(key) === e) entries.delete(key); };
      let part;
      try { part = await e.promise; } catch (err) { drop(); throw err; }
      if (part == null) drop();
      const list = entries.get(keyFor('listMyCircles', {}));
      if (list && e.at < list.at) list.at = e.at;
      return part;
    },
    /** A pinboard op that may have changed a roster went through the waist: forget its circle, or everything. */
    afterWrite(opId, circleId = null) {
      if (isRosterRead(opId) || NON_ROSTER_READS.has(opId)) return;
      if (WRITES_OF_ONE_CIRCLE.has(opId) && typeof circleId === 'string' && circleId) invalidate(circleId);
      else invalidateAll();
    },
    invalidate,
    invalidateAll,
    get size() { return entries.size; },
    /** How many reads were refused for being asked from inside their own run (none, where the host has no context). */
    get reentries() { return reentries; },
  };
}
