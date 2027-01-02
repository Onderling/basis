/**
 * SPEAK TO A MEMBER FROM THE ADDRESS THEY ADMIT.
 *
 * A re-key moves this device to a new circle address: it introduces the new address from the old one, switches, and
 * signs what follows with the new key. A member admits an envelope by its sender address (the door), and admits the new
 * address only once the introduction has been recorded on its side. On a loaded device that takes longer than the
 * ceremony: the statements after the switch reached the member from an address it did not admit yet and were dropped;
 * an introduction sent that way (a second re-key's, from the first new address) was never sent again; and the catch-up
 * the member then asked for was answered from the newest address, which it could not know (the re-key ceremony lost on
 * a loaded runner).
 *
 * The door stays as strict as it is. What changes is who the envelope comes FROM, and only after a re-key (an address
 * this device MOVED OFF by a switch; two addresses live at once, as in the move to one address per persona, are not that):
 *  - a member is spoken to from the NEWEST of this device's addresses that the member has itself addressed us at, while
 *    this device holds that address's key. An address this device retired is skipped for a member last heard BEFORE the
 *    retirement (it may have folded it and would refuse); a member that writes to it after the retirement has not.
 *    Skipping walks forward to the next newer address, never past the current one;
 *  - while a member is spoken to from an older address, the CURRENT address is introduced to it again from that older
 *    one, at most once per member per interval, until the member writes to the current one.
 * The statements inside are judged by their own signatures; the envelope's address only admits them. A catch-up answer
 * follows by itself: the request arrived at the address the asker holds.
 *
 * In memory only: after a restart the member is spoken to from the current address, as before.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How often, at most, the current address is introduced again to one member still writing to an older one. */
export const REINTRODUCE_EVERY_MS = param({ key: 'circle.reintroduceAddressEveryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 5_000 });

/**
 * @param {object} [a]
 * @param {number} [a.reintroduceEveryMs]
 * @param {() => number} [a.now]
 * @returns {{
 *   heard: (circleId: string, memberKey: string, ownAddress: string) => void,
 *   askedBack: (circleId: string, memberKey: string, ownAddress: string) => void,   the member asked this address back: no sign
 *   spoke: (memberKey: string, ownAddress: string) => void,   a member's own envelope (no ask-back) was read at this address
 *   read: (env: object, isAskBack: (payload: object) => boolean) => void,   the receive's one call: askedBack or spoke
 *   speakAs: (circleId: string, memberKey: string, current: string|null, holds: (address: string) => boolean) => string|null,
 *   moved: (circleId: string, address: string) => void,     this device switched off this address (a re-key)
 *   retired: (circleId: string, address: string) => void,   this device retired its own address (its address-revoke left)
 *   isRetired: (circleId: string, address: string) => boolean,   this device retired that own address there
 *   spokenFromRetired: (circleId: string, memberKey: string, current: string|null, holds: (address: string) => boolean) => boolean,
 *     the member is spoken to from an address this device retired (it wrote there after the retirement was said)
 *   reintroduceDue: (circleId: string, memberKey: string, current: string) => boolean,   true at most once per interval
 *   movedOff: (circleId: string) => string[],                 the own addresses this device switched off there, older first
 *   forget: (circleId: string) => void,
 * }}
 */
export function createSpeakAsHeard({ reintroduceEveryMs = REINTRODUCE_EVERY_MS, now = () => Date.now() } = {}) {
  let seq = 0;                // one clock for "heard" and "retired": which came first
  const order = new Map();    // circleId → this device's own addresses there, in the order first seen (older first)
  const heardAt = new Map();  // circleId → Map(memberKey → { address, at }) the newest own address that member wrote to
  const gone = new Map();     // circleId → Map(own address → when this device retired it)
  const introduced = new Map(); // circleId → Map(memberKey → { current, at }) the last re-introduction
  const movedOff = new Map();   // circleId → Set of own addresses this device switched off by a re-key
  const askedAt = new Map();    // circleId → Map(memberKey → the own address that member asked back, not heard there yet)

  const rankOf = (circleId, address) => {
    let list = order.get(circleId);
    if (!list) { list = []; order.set(circleId, list); }
    let i = list.indexOf(address);
    if (i < 0) { list.push(address); i = list.length - 1; }
    return i;
  };
  const sub = (map, circleId) => {
    let m = map.get(circleId);
    if (!m) { m = new Map(); map.set(circleId, m); }
    return m;
  };
  const isStr = (v) => typeof v === 'string' && v.length > 0;

  return {
    heard(circleId, memberKey, ownAddress) {
      if (![circleId, memberKey, ownAddress].every(isStr)) return;
      // the door counts what it admits before the payload is read; at an address the member ASKED BACK it counts nothing
      // until an envelope of its own is read there (`spoke`): a repeat of the ask passes the door again
      if (askedAt.get(circleId)?.get(memberKey) === ownAddress) return;
      const rank = rankOf(circleId, ownAddress);
      const members = sub(heardAt, circleId);
      const was = members.get(memberKey);
      // never back: a late envelope to an older address does not undo that the member reached a newer one
      if (was && rankOf(circleId, was.address) > rank) return;
      seq += 1;
      // `before`: where the member was heard before it first reached THIS address (what `askedBack` goes back to)
      const before = was?.address === ownAddress ? was.before : (was ? { address: was.address, at: was.at } : null);
      members.set(memberKey, { address: ownAddress, at: seq, before });
    },
    // A MEMBER'S ASK-BACK (restoredCircleAskBack.js) came to this address: it asks because it does NOT admit the address
    // yet, so what the door counted for it is undone (the member goes back to where it was heard before it reached this
    // address; nowhere: it is spoken to from the current one, as a member never heard), and nothing more counts there
    // until the member's own envelope to it is read (`spoke`)
    askedBack(circleId, memberKey, ownAddress) {
      if (![circleId, memberKey, ownAddress].every(isStr)) return;
      sub(askedAt, circleId).set(memberKey, ownAddress);
      const members = heardAt.get(circleId);
      const now = members?.get(memberKey);
      if (!now || now.address !== ownAddress) return;
      if (now.before) members.set(memberKey, { ...now.before, before: null }); else members.delete(memberKey);
    },
    // THE RECEIVE, for every envelope read (its payload open): an ask-back to an address of mine is `askedBack`, any
    // other envelope there is `spoke`. `isAskBack` tells the one from the other (restoredCircleAskBack.js)
    read(env, isAskBack) {
      if (!isStr(env?.to)) return;
      const member = env.signer ?? env.from;
      let asks = false;
      try { asks = isAskBack?.(env.payload) === true; } catch { asks = false; }
      if (!asks) { this.spoke(member, env.to); return; }
      if (isStr(env.payload?.circleId)) this.askedBack(env.payload.circleId, member, env.to);
    },
    // an envelope from a member to an address of mine was read and is NOT an ask-back: where it asked back, it now
    // writes as one that admits the address, and is heard there
    spoke(memberKey, ownAddress) {
      if (!isStr(memberKey) || !isStr(ownAddress)) return;
      for (const [circleId, m] of askedAt) {
        if (m.get(memberKey) !== ownAddress) continue;
        m.delete(memberKey); if (!m.size) askedAt.delete(circleId);
        this.heard(circleId, memberKey, ownAddress);
      }
    },
    speakAs(circleId, memberKey, current, holds) {
      if (isStr(current)) rankOf(circleId, current);
      // AN OWN ADDRESS IS NO MEMBER (decisions 2027-01-02): a sibling that re-keyed first writes from the self's new address
      // to this one's old; spoken to from the old, it refused this device's envelopes as a retired address's
      if (memberKey === current || (order.get(circleId) ?? []).includes(memberKey)) return current ?? null;
      const heard = heardAt.get(circleId)?.get(memberKey) ?? null;
      if (!heard || heard.address === current) return current ?? null;
      const retiredAt = (a) => gone.get(circleId)?.get(a) ?? null;
      const usable = (a) => {
        if (!movedOff.get(circleId)?.has(a)) return false;   // never a re-key's predecessor: not a fallback
        const r = retiredAt(a);
        // the address the member last wrote to is skipped only when retired AFTER that; a newer one it never wrote to,
        // once retired at all
        if (r !== null && (a !== heard.address || r > heard.at)) return false;
        try { return typeof holds === 'function' && holds(a) === true; } catch { return false; }
      };
      const list = order.get(circleId) ?? [];
      for (let i = list.indexOf(heard.address); i >= 0 && i < list.length; i += 1) {
        if (list[i] === current) break;
        if (usable(list[i])) return list[i];
      }
      return current ?? null;
    },
    moved(circleId, address) {
      if (!isStr(circleId) || !isStr(address)) return;
      let set = movedOff.get(circleId);
      if (!set) { set = new Set(); movedOff.set(circleId, set); }
      // an address moved off is OLDER than every address not moved off, also when it is first seen after one of them:
      // after a restart an envelope to the current address can land before the previous root's address is marked here,
      // and ranked after it the old address would read as newer, keeping a handed-over member on it ("never back")
      let list = order.get(circleId);
      if (!list) { list = []; order.set(circleId, list); }
      if (!list.includes(address)) {
        const firstLive = list.findIndex((a) => !set.has(a));
        if (firstLive < 0) list.push(address); else list.splice(firstLive, 0, address);
      }
      set.add(address);
    },
    retired(circleId, address) {
      if (!isStr(circleId) || !isStr(address)) return;
      seq += 1;
      sub(gone, circleId).set(address, seq);
    },
    // The member is spoken to from an address this device RETIRED: it wrote there after the retirement was said. That is
    // read above as "it has not folded the retirement", and a request of its own that crossed the retirement on the way
    // looks the same. If it has folded it, it refuses that address: the caller then also says what must arrive as the
    // current one.
    /** Did this device retire this address of its own there (`retired`)? */
    isRetired(circleId, address) { return isStr(address) && gone.get(circleId)?.has(address) === true; },
    spokenFromRetired(circleId, memberKey, current, holds) {
      const as = this.speakAs(circleId, memberKey, current, holds);
      return isStr(as) && as !== current && gone.get(circleId)?.has(as) === true;
    },
    reintroduceDue(circleId, memberKey, current) {
      if (![circleId, memberKey, current].every(isStr)) return false;
      const heard = heardAt.get(circleId)?.get(memberKey) ?? null;
      if (!heard || heard.address === current || !movedOff.get(circleId)?.has(heard.address)) return false;
      const last = introduced.get(circleId)?.get(memberKey) ?? null;
      const t = now();
      if (last && last.current === current && t - last.at < reintroduceEveryMs) return false;
      sub(introduced, circleId).set(memberKey, { current, at: t });
      return true;
    },
    // what this device also LISTENS at: a member that has not taken the move writes to the old address (the sender
    // check records the circle's roster there too, for the ones whose key this device still holds)
    movedOff(circleId) {
      const set = movedOff.get(circleId);
      return set ? (order.get(circleId) ?? []).filter((a) => set.has(a)) : [];
    },
    forget(circleId) { order.delete(circleId); heardAt.delete(circleId); askedAt.delete(circleId); gone.delete(circleId); introduced.delete(circleId); movedOff.delete(circleId); },
  };
}
