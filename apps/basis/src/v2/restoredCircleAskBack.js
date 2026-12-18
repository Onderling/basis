/**
 * A CIRCLE RESTORED FROM A FILE IS NEVER TAKEN AS COMPLETE.
 *
 * A recovery file holds the circle's members as they were when it was written. A member who joined after it is a
 * stranger to the restored device: their envelopes are refused, and so is their catch-up request, so nothing ever
 * crosses between them (measured over a relay: a founder who restored alone and the member who joined after her file,
 * cut off before the retire and after it). The restored device cannot learn of them from anyone else either: it may
 * know nobody else in the circle.
 *
 * So, only while a circle is marked restored-from-file (until the first member lane folds there):
 *   • a stranger refused in it is asked back ONCE, per address, for the membership lane;
 *   • that ask names an id of its own, and the one envelope let through from that address is the membership answer
 *     naming it, for that circle. Everything else from a stranger is refused as before;
 *   • what the answer carries proves itself: the lane folds only what chains from the circle's creation.
 *
 * Kept in memory: the mark is set by the recovery file's import and cleared by the first member lane that folds.
 *
 * @param {object} a
 * @param {() => (string|null)} a.askerId   this start's ask id (ownAsk.js)
 * @param {string} a.batchSubtype           the membership lane's answer subtype
 */
import { searchAskId, askerOf } from './ownAsk.js';

export function createRestoredCircleAskBack({ askerId, batchSubtype } = {}) {
  const marked = new Set();
  const asked = new Map();   // circleId → Map(address → the ask's id)
  const askedIn = (circleId) => { let m = asked.get(circleId); if (!m) asked.set(circleId, (m = new Map())); return m; };
  let seq = 0;
  let send = null;   // the membership ask with an id of its own, handed by the shared lane table (circleLanes.js)
  return {
    setSend(fn) { send = typeof fn === 'function' ? fn : null; },
    /** A stranger was refused in this circle: asked back once, when the circle is marked and a send is set. */
    askBack(circleId, from) {
      const asker = this.strangerRefused(circleId, from);
      if (!asker || typeof send !== 'function') return;
      Promise.resolve().then(() => send(circleId, from, asker)).catch(() => { /* asked once: another address is asked on its own */ });
    },
    /**
     * THE RECEIVE, for an envelope the sender check let in: null when it is none of this (it goes on as any other).
     * Anything but the answer from an asked address is refused. The answer's statements fold first (the lane takes only
     * what chains from the creation); then the answering member's OWN announcement, and only that, goes to the announce
     * door with all its usual checks. Nothing else in the envelope is taken.
     */
    receive(env, { ownAddressOf, isMember, deliver, onDropped = null }) {
      const verdict = this.received(env, ownAddressOf, isMember);
      if (verdict === null) return null;
      if (verdict === 'drop') { try { onDropped?.(); } catch { /* a count only */ } return { refused: true }; }
      const { announcement, ...answer } = env.payload ?? {};
      const own = this.ownAnnouncementOf(env, announcement);
      return Promise.resolve(deliver({ ...env, payload: answer })).then((v) => (!own ? v : Promise.resolve(deliver({
        ...env, payload: { subtype: 'circle-address-announce', circleId: answer.circleId, msgId: `ask-back-${answer.asker}`, ts: Date.now(), announcements: [own] },
      })).then(() => v)));
    },
    /** The circles a recovery file was just imported for. */
    mark(circleIds) { for (const c of circleIds ?? []) if (typeof c === 'string' && c) marked.add(c); },
    isMarked: (circleId) => marked.has(circleId),
    /** A member lane folded in this circle: it is no longer the file's alone, and nothing is asked back or awaited. */
    memberLaneFolded(circleId) { marked.delete(circleId); asked.delete(circleId); },
    /**
     * A stranger was refused in this circle. Returns the id to ask them back with, or null: not marked, or this
     * address was asked already.
     */
    strangerRefused(circleId, from) {
      if (!marked.has(circleId) || typeof from !== 'string' || !from) return null;
      const m = askedIn(circleId);
      if (m.has(from)) return null;
      const start = (() => { try { return askerId?.() ?? null; } catch { return null; } })();
      if (typeof start !== 'string' || !start) return null;
      seq += 1;
      const id = searchAskId(start, `ask-back-${seq}`);
      m.set(from, id);
      return id;
    },
    /** Is an answer awaited from this address in this circle (the sender check lets its envelope in, to be judged)? */
    awaits: (circleId, from) => marked.has(circleId) && asked.get(circleId)?.has(from) === true,
    /** The one thing that passes from such an address: the membership answer to that ask, for that circle. */
    admits(circleId, from, payload) {
      const id = marked.has(circleId) ? asked.get(circleId)?.get(from) : null;
      return !!id && payload?.subtype === batchSubtype && payload?.circleId === circleId && askerOf(payload) === id;
    },
    /**
     * What the receive does with an envelope the sender check let in: from an address asked back in a marked circle,
     * sent to that circle's address of mine, and not (yet) a member there, it is 'admit' when it is that ask's answer and
     * 'drop' otherwise. null: none of that, the envelope goes on as any other.
     *
     * @param {{from: string, to: string, payload: object}} env
     * @param {(circleId: string) => (string|null)} ownAddressOf   my address in a circle
     * @param {(circleId: string, from: string) => boolean} isMember
     */
    /**
     * The one announcement an admitted answer may carry: the answering member's own, for the address it came from and
     * the circle it answers. Anything else: null (the announce door checks the rest, as for any announcement).
     */
    ownAnnouncementOf(env, announcement) {
      const circleId = env?.payload?.circleId;
      if (!announcement || typeof announcement !== 'object' || Array.isArray(announcement)) return null;
      if (announcement.circleId !== circleId || announcement.circleAddress !== env?.from) return null;
      return announcement;
    },
    received(env, ownAddressOf, isMember) {
      const from = env?.from;
      for (const [circleId, m] of asked) {
        if (!marked.has(circleId) || !m.has(from)) continue;
        let mine = null;
        try { mine = ownAddressOf(circleId); } catch { mine = null; }
        if (!mine || env?.to !== mine) continue;
        if (isMember(circleId, from)) return null;
        return this.admits(circleId, from, env?.payload) ? 'admit' : 'drop';
      }
      return null;
    },
  };
}
