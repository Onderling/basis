/**
 * A CIRCLE RESTORED FROM A FILE IS NEVER TAKEN AS COMPLETE.
 *
 * A recovery file holds the circle's members as they were when it was written. A member who joined after it is a
 * stranger to the restored device: their envelopes are refused, and so is their catch-up request, so nothing ever
 * crosses between them (measured over a relay: a founder who restored alone and the member who joined after her file,
 * cut off before the retire and after it). The restored device cannot learn of them from anyone else either: it may
 * know nobody else in the circle.
 *
 * So, only while a circle is marked restored-from-file (until a statement of another member of it has landed here):
 *   • a stranger refused in it is asked back ONCE, per address, for the membership lane, and at most `ASK_BACK_MAX`
 *     addresses in a circle in any `ASK_BACK_WINDOW_MS`: a window, not a fixed number, so someone with many addresses
 *     can hold the real member up but never shut them out;
 *   • that ask names an id of its own, and the one envelope let through from that address is the membership answer
 *     naming it, for that circle. Everything else from a stranger is refused as before;
 *   • what the answer carries proves itself: the lane folds only what chains from the circle's creation.
 *
 * The mark is set by the recovery file's import and kept in the device's own vault, beside the restore's other keys: the
 * app may be closed long before the member comes back. An answer that lands nothing clears nothing (a stranger can answer
 * empty), and a landed statement only proves who signed it: its author has to be a member on the folded roster too. What
 * was asked is this start's alone.
 *
 * @param {object} a
 * @param {() => (string|null)} a.askerId   this start's ask id (ownAsk.js)
 * @param {string} a.batchSubtype           the membership lane's answer subtype
 * @param {{get: Function, set: Function}} [a.vault]  where the mark is kept; none: this run only
 * @param {() => number} [a.now]
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { searchAskId, askerOf } from './ownAsk.js';

/** The most addresses asked back in one circle within the window. */
export const ASK_BACK_MAX = param({ key: 'restore.askBackMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 20 });
/** The window that ceiling counts in. */
export const ASK_BACK_WINDOW_MS = param({ key: 'restore.askBackWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60_000 });
const MARKED_KEY = 'restored-from-file-circles';

export function createRestoredCircleAskBack({ askerId, batchSubtype, vault = null, now = Date.now } = {}) {
  const marked = new Set();
  const asked = new Map();   // circleId → Map(address → the ask's id)
  const askedIn = (circleId) => { let m = asked.get(circleId); if (!m) asked.set(circleId, (m = new Map())); return m; };
  const askedAt = new Map();   // circleId → when its last addresses were asked (within the window)
  const authors = new Map();   // circleId → the others whose statements landed while it is marked
  let saving = Promise.resolve();   // one write at a time, each of the marks as they are then
  const save = () => { saving = saving.then(() => vault?.set?.(MARKED_KEY, JSON.stringify([...marked]))).catch(() => { /* kept for this run */ }); return saving; };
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
    mark(circleIds) { for (const c of circleIds ?? []) if (typeof c === 'string' && c) marked.add(c); return save(); },
    /** The marks an earlier run kept: read at boot, before anything is received. */
    async load() {
      try { const kept = JSON.parse((await vault?.get?.(MARKED_KEY)) ?? '[]'); for (const c of Array.isArray(kept) ? kept : []) if (typeof c === 'string' && c) marked.add(c); } catch { /* none readable: as a circle that was never restored */ }
    },
    isMarked: (circleId) => marked.has(circleId),
    /**
     * A membership statement landed in this circle. One by another member of it, on the roster as it folds now, and the
     * circle is no longer the file's alone: nothing is asked back or awaited there. Every author so far is looked at, since
     * a member's own statement may land before the one that makes them a member.
     * @param {string} circleId
     * @param {object} statement
     * @param {{ selfRef: string|null, membersOf: (circleId: string) => Promise<Array<{webid: string}>> }} a
     */
    async landed(circleId, statement, { selfRef, membersOf }) {
      const author = statement?.body?.payload?.authorRef;
      if (!marked.has(circleId) || !selfRef) return;
      const seen = authors.get(circleId) ?? authors.set(circleId, new Set()).get(circleId);
      if (typeof author === 'string' && author && author !== selfRef) seen.add(author);
      if (!seen.size) return;
      let members = [];
      try { members = (await membersOf(circleId)) ?? []; } catch { return; }   // not readable now: the mark stays
      if (!members.some((m) => seen.has(m?.webid))) return;
      marked.delete(circleId); asked.delete(circleId); askedAt.delete(circleId); authors.delete(circleId);
      await save();
    },
    /**
     * A stranger was refused in this circle. Returns the id to ask them back with, or null: not marked, or this
     * address was asked already, or the circle asked as many as it may for now (that address is asked when it next writes).
     */
    strangerRefused(circleId, from) {
      if (!marked.has(circleId) || typeof from !== 'string' || !from) return null;
      const m = askedIn(circleId);
      if (m.has(from)) return null;
      const start = (() => { try { return askerId?.() ?? null; } catch { return null; } })();
      if (typeof start !== 'string' || !start) return null;
      const recent = (askedAt.get(circleId) ?? []).filter((t) => now() - t < Number(ASK_BACK_WINDOW_MS));
      askedAt.set(circleId, recent);
      if (recent.length >= Number(ASK_BACK_MAX)) return null;
      recent.push(now());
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
