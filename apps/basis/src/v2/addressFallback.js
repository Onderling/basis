/**
 * basis v2 — the address-fallback setting, and the offer that makes it findable.
 *
 * **The setting** (Frits, 2026-07-28): per user, not per circle — per circle was judged too technical —
 * and **OFF by default**. Off means we route to a member's per-circle address or not at all; on means we
 * may fall back to their one global key, which is what lets a relay see that your circles belong to the
 * same person.
 *
 * ── Why this file is mostly about the OFFER ──────────────────────────────────────────────────────────────
 * A setting whose default is "more private" is easy. The hard part is that **its failure mode is silence.**
 * Off does not produce an error, a bounce, or a red icon — it produces messages that nobody answers, which
 * is indistinguishable from being ignored. Nobody goes looking in settings for that.
 *
 * So the setting is only a real choice if something notices and offers it. We already have the detector:
 * `resolveMemberAddress` reports every time it refuses to fall back. This turns that stream into an offer,
 * and Frits' call is that **the chat makes it** — which is right, because it arrives at the moment the
 * person is actually confused about why nobody replied, rather than as a banner nobody reads.
 *
 * Four rules the offer has to follow, and they are the reason this is logic rather than a `if (count > 0)`:
 *
 *   1. **Not on the first failure.** One undelivered message is normal — the person is offline, the app is
 *      closed. Offering immediately trains people to dismiss it.
 *   2. **Not repeatedly.** An offer declined is an answer; asking again is nagging, and nagging a privacy
 *      setting until someone says yes is a dark pattern regardless of intent.
 *   3. **Never the fix without its cost.** The offer names what turning it on gives away, in the same
 *      breath. An offer that only says "this will fix it" is not a choice either.
 *   4. **Only about members who STAY without an address.** At a join the first sends go out before the members'
 *      addresses have come in (34 ms before, on a phone joining a circle of 20), and one that was missed is asked for.
 *      So a report is looked at again after that, and an offer already made goes away when its members have an address.
 */

import { storageName } from './storageRegister.js';   // every storage name from the one register
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

// Parameter register (#36) — address-fallback offer thresholds (scope:device, kind:internal). These are
// anti-nag SAFETY bounds a user must not be able to poke; caller-overridable via args. Defaults unchanged.
/** Distinct peers who must be unreachable before we say anything. One is noise; two is a pattern. */
export const OFFER_AFTER_PEERS = param({ key: 'addressFallback.offerAfterPeers', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 });
/** How long a missing address gets to come by itself (the join's lanes, the ask for a missing one) before it counts. */
export const OFFER_SETTLE_MS = param({ key: 'addressFallback.offerSettleMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 * 60_000 });
/** And a declined offer stays declined for this long. */
export const OFFER_COOLDOWN_MS = param({ key: 'addressFallback.offerCooldownMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 7 * 24 * 60 * 60_000 });

/*
 * (Batch 4) The per-user SETTING itself lives in `deliverySettings.js` (`allowFallback` — one store,
 * both shells' toggles, and the live read the agent now holds). A duplicate store half lived here for
 * a while — the same setting under a second key (`cc.allowAddressFallback`) that no product path ever
 * read. Two stores of one fact is how two views of it come to disagree; the duplicate retired, the
 * OFFER below stayed — it is this file's actual job.
 */

/**
 * Watch the undeliverable reports and decide when to offer.
 *
 * Fed by `resolveMemberAddress`'s `onFallback` — specifically the `blocked: true` reports, which are the
 * ones the setting caused. Ordinary fallbacks (the setting is on, we used the global key) are NOT a reason
 * to offer anything; they are the setting working.
 *
 * @param {object} deps
 * @param {(offer: object) => void} deps.onOffer   fires ONCE per cooldown, with everything needed to render
 * @param {() => number} [deps.now]
 * @param {(members: Array<{circleId, webid}>) => Promise<Array<{circleId, webid}>|null>} [deps.stillWithout]  which of these
 *   still have no address here (`membersStillWithoutAddress`); null when that cannot be read. Without it no offer is made
 *   about members, only about a circle without a route.
 * @param {() => void} [deps.onReached]   the members the offer was about have an address: take it back
 * @param {(fn: () => void, ms: number) => any} [deps.later]   the timer
 * @param {object} [deps.state]                    `{ declinedAt, about }` restored from storage
 * @param {(state: object) => any} [deps.save]
 * @param {{load: () => any, save: (state: object) => any}} [deps.io]  the offer's memory across restarts — what
 *   the shells compose (`fallbackOfferStateIo` over their sealed storage). Read once, on the first report (after
 *   boot, so a sealed value can be opened); the offer waits for it, so a boot cannot re-offer what was declined.
 * @param {number} [deps.afterPeers]
 * @param {number} [deps.cooldownMs]
 * @param {number} [deps.settleMs]
 * @returns {{report, recheck, shouldOffer, decline, accept, reset, blockedPeers}}
 */
export function createFallbackOffer({
  onOffer = null, onReached = null, stillWithout = null, now = () => Date.now(), state = null, save = null, io = null,
  afterPeers = OFFER_AFTER_PEERS, cooldownMs = OFFER_COOLDOWN_MS, settleMs = OFFER_SETTLE_MS,
  later = (fn, ms) => { const h = setTimeout(fn, ms); h?.unref?.(); return h; },
} = {}) {
  /** Distinct peers we could not reach because the setting is off. Peers, not messages: ten to one person
   *  is one person being unreachable, and counting messages would fire on a single retry loop. */
  const blocked = new Map();   // circle + person → { circleId, webid }
  const people = () => new Set([...blocked.values()].map((m) => m.webid ?? m.circleId)).size;
  /** The block was the circle having NO route it may use (`via: 'blocked-by-transport'`). That is a standing
   *  fact about this device's terms, not about the person — every message to everyone in that circle holds
   *  the same way until the user decides — so one such report is evidence enough. Counting people here would
   *  leave a two-person circle, the common one, holding silently forever. */
  let standing = false;
  let declinedAt = typeof state?.declinedAt === 'number' ? state.declinedAt : 0;
  let offered = false;
  /** The members the last offer was about, kept across a restart as the bubble is. Empty for a standing block: that one
   *  is not about members, so no address takes it back. */
  let about = Array.isArray(state?.about) ? state.about : [];
  let waiting = false;

  const persist = () => {
    for (const write of [save, io?.save]) {
      if (typeof write !== 'function') continue;
      try { Promise.resolve(write({ declinedAt, about })).catch(() => {}); } catch { /* best-effort */ }
    }
  };
  // The stored decline, read once — LAZILY, on the first report. Both shells build the offer early in boot, before
  // the content key exists, and a sealed storage hands back an unopened value until then; a report only comes from
  // a send, after boot. Until it has been read, an offer is not decided: a boot's first blocked report would
  // otherwise re-offer what the person declined yesterday (it did, once per app start, 2026-10-08).
  let restored = null;
  let restoring = false;
  const restore = () => {
    if (restored || typeof io?.load !== 'function') return restored;
    restoring = true;
    restored = Promise.resolve().then(() => io.load()).then((s) => {
      if (typeof s?.declinedAt === 'number' && s.declinedAt > declinedAt) declinedAt = s.declinedAt;
      if (Array.isArray(s?.about) && !about.length) about = s.about;
    }).catch(() => { /* unreadable ⇒ nothing remembered; the offer still works */ })
      .then(() => { restoring = false; });
    return restored;
  };

  function maybeOffer(api) {
    restore();
    if (restoring) { restored.then(() => maybeOffer(api)); return; }
    if (offered || !api.shouldOffer()) return;
    offered = true;
    about = standing ? [] : [...blocked.values()];
    try {
      onOffer?.({
        peers: people(),
        // The renderer pairs these two. The cost is not optional — see rule 3.
        messageKey: 'circle.nearbyScreen.delivery_fallback_hint',
        costKey: 'circle.nearbyScreen.delivery_fallback_cost',
        actionKey: 'circle.nearbyScreen.delivery_fallback_enable',
      });
    } catch { /* an offer that throws must not break the send path that produced it */ }
  }

  /** Look again, once, when what was on its way has had its time. A roster that cannot be read is looked at later. */
  function lookAgain(api) {
    if (waiting) return;
    waiting = true;
    later(async () => {
      waiting = false;
      const read = await api.recheck();
      if (read === null) { if (blocked.size) lookAgain(api); return; }
      if (blocked.size) maybeOffer(api);
    }, settleMs);
  }

  return {
    /** Feed one report from `resolveMemberAddress`. Ignores anything the setting did not cause. */
    report(info) {
      if (!info?.blocked) return;
      const who = info.webid ?? info.circleId ?? null;
      if (!who) return;
      blocked.set(`${info.circleId ?? ''}\n${info.webid ?? ''}`, { circleId: info.circleId ?? null, webid: info.webid ?? null });
      if (info.via === 'blocked-by-transport') { standing = true; maybeOffer(this); return; }
      restore();
      if (typeof stillWithout === 'function') lookAgain(this);
    },

    /**
     * Who of them has an address by now: no evidence any more, and an offer whose members all have one is taken back.
     * Asked after the wait above, and by the shells whenever a member's address was learned.
     * @returns {Promise<true|null>}  null: it could not be read, nothing changed
     */
    async recheck() {
      if (typeof stillWithout !== 'function') return null;
      await restore();
      const asked = [...blocked.entries()]; const was = about;
      if (!standing && (asked.length || was.length)) {
        let left = null;
        try { left = await stillWithout([...asked.map(([, m]) => m), ...was]); } catch { left = null; }
        if (!Array.isArray(left)) return null;
        const still = (m) => left.some((x) => x.circleId === m.circleId && x.webid === m.webid);
        for (const [k, m] of asked) if (!still(m)) blocked.delete(k);
        if (was.length && about === was && !was.some(still)) {
          about = []; offered = false; persist();
          try { onReached?.(); } catch { /* the conversation keeps its line */ }
        }
      }
      return true;
    },

    /** Enough evidence, and not recently declined. */
    shouldOffer() {
      if (people() < afterPeers && !standing) return false;   // rule 1 — unless the block is standing
      return now() - declinedAt >= cooldownMs;              // rule 2
    },

    /** They said no. That is an answer — record it so we stop asking. */
    decline() { declinedAt = now(); offered = false; persist(); },

    /** They said yes. Clear the evidence; if it recurs, that is new information. */
    accept() { blocked.clear(); about = []; standing = false; declinedAt = 0; offered = false; persist(); },

    /** Distinct peers currently unreachable because of the setting. */
    blockedPeers: people,

    /** Forget everything (a sign-out, a profile switch). */
    reset() { blocked.clear(); about = []; standing = false; offered = false; },
  };
}

/** The button that accepts the offer, and what tells its bubble from the others in a conversation. */
export const FALLBACK_OFFER_ACTION = 'delivery:allow-fallback';

/** Take the offer's bubble out of this device's conversations (it was said to this person only, so nobody else has it). */
export function takeBackFallbackOffer(eventLog) {
  return eventLog?.takeBack?.((e) => (e?.payload?.buttons ?? []).some((b) => b?.id === FALLBACK_OFFER_ACTION)) ?? 0;
}

/**
 * The offer's memory on one device: `{ declinedAt, about }` under one key, over whatever key-value storage the shell
 * has (localStorage on web, AsyncStorage on mobile — each wrapped in `sealedKeyValue`). Sync or async storage
 * alike; a storage that refuses (a sealed one before the content key exists) loses the memory, never throws.
 */
export function fallbackOfferStateIo(storage, key = storageName('fallbackOffer')) {
  return {
    load: async () => {
      try { const raw = await storage?.getItem?.(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
    },
    save: async (v) => {
      try { await storage?.setItem?.(key, JSON.stringify(v ?? {})); } catch { /* best-effort */ }
    },
  };
}
