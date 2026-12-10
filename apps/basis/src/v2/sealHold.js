/**
 * THE SEAL HOLD AFTER AN ADDRESS MOVE. When a device re-keys (a full device of the person was revoked), it moves to
 * the next circle root and presents a new address in every circle. The group key it held until then is one the revoked
 * device holds too, and the rotation past the old address lands LATER: the current version is first wrapped to the new
 * address, then the old address is banned (the next version); on a device that just took the point the rotation also
 * waits for its catch-up. What the device seals in between, the revoked device reads.
 *
 * So from the move on the device seals NOTHING in that circle until a key version NEWER than the one the old address
 * held is in its key store. There is no way back to the old key and no time-out: a write in the hold is answered as a
 * write with no key yet is (`sealed-circle-key-not-ready`), through the same door.
 *
 * The agent records the hold at the move (`hold`), the shells' one strategy wrapper asks at every seal (`heldNow` over
 * `heldAbove`). The record is kept as a floor after the newer version arrived: it costs one number per circle, and a
 * key store that lost its events (a restart before the lane was read) is then held again instead of sealing low.
 *
 * NOT covered, on purpose: the OTHER members seal under the old version until the rotation reaches them; that is the
 * rotation's own reach, not this device's choice.
 */

export const SEAL_HOLD_KEY = 'seal-hold';

/** The highest key version in a list of key events (0 when none carries one). */
export function highestKeyVersion(events) {
  let top = 0;
  for (const e of Array.isArray(events) ? events : []) { const v = Number(e?.version); if (Number.isInteger(v) && v > top) top = v; }
  return top;
}

/**
 * The highest key version a sealing key HOLDS: the highest one with an event that names it among its recipients (0 when
 * none does). This is the hold's number, the version the address being left held: a rotation stored before the move is
 * wrapped to the new address only, so it does not raise the hold, and being newer it ends it at once.
 * @param {object[]} events  the circle's key events (a version can be issued more than once, to more recipients)
 * @param {string|null} recipientKey  the sealing public key of the address
 */
export function highestVersionHeldBy(events, recipientKey) {
  if (typeof recipientKey !== 'string' || !recipientKey) return 0;
  return highestKeyVersion((Array.isArray(events) ? events : []).filter((e) => Array.isArray(e?.recipients) && e.recipients.includes(recipientKey)));
}

/**
 * Whether a circle is held NOW: a hold stands (`above` is a version) and the key store shows nothing newer.
 * @param {{ above: number|null|undefined, events: object[] }} a  `events` = this device's key store for the circle
 * @returns {boolean}
 */
export function heldNow({ above, events } = {}) {
  if (!Number.isInteger(above)) return false;
  return !(highestKeyVersion(events) > above);
}

/**
 * The per-device record of the holds: circle → the key version the address this device LEFT held.
 * @param {{ vault?: { get: Function, set: Function }|null, key?: string }} [a]  where it is kept (the device's sealed vault)
 */
export function createSealHold({ vault = null, key = SEAL_HOLD_KEY } = {}) {
  const above = new Map();
  const left = new Map();   // circle → the addresses this device left there, newest last: what a rotation tried again goes past
  const save = async () => {
    const kept = {};
    for (const [c, v] of above) kept[c] = { v, left: left.get(c) ?? [] };
    try { await vault?.set?.(key, JSON.stringify(kept)); } catch { /* kept in memory until the next move */ }
  };
  return {
    /** Read the kept record (once, at the agent's start: a restart inside the hold stays held). */
    async load() {
      try {
        const raw = await vault?.get?.(key);
        for (const [c, e] of Object.entries(raw ? JSON.parse(raw) : {})) {
          if (!Number.isInteger(e?.v) || e.v <= (above.get(c) ?? 0)) continue;
          above.set(c, e.v);
          left.set(c, (Array.isArray(e.left) ? e.left : []).filter((a) => typeof a === 'string' && a));
        }
      } catch { /* none kept */ }
    },
    /** The address moved in `circleId` while the device held up to `version`: held until something newer is stored. */
    async hold(circleId, version) {
      if (typeof circleId !== 'string' || !circleId || !Number.isInteger(version) || version < 1) return false;
      if ((above.get(circleId) ?? 0) >= version) return false;
      above.set(circleId, version);
      await save();
      return true;
    },
    /**
     * HOLD AROUND A MOVE: every circle the move touches is held BEFORE it runs, and a move that did not happen (it
     * answered false, or threw) takes its holds back, each to what stood before. A hold with no move would never end:
     * no newer version is coming for an address that was never left.
     * @param {Array<{ circleId: string, version: number, left?: string|null }>} entries  each circle with the key
     *   version held there now and the address the device presents there before the move (the one it leaves)
     * @param {() => Promise<boolean>} move                          the address move; truthy = it happened
     * @returns {Promise<boolean>} what the move answered
     */
    async heldMove(entries, move) {
      const taken = [];
      for (const e of Array.isArray(entries) ? entries : []) {
        const was = above.get(e?.circleId) ?? null;
        const wasLeft = left.get(e?.circleId) ?? null;
        if (!(await this.hold(e?.circleId, e?.version))) continue;
        taken.push({ circleId: e.circleId, version: e.version, was, wasLeft });
        if (typeof e.left === 'string' && e.left) left.set(e.circleId, [...(wasLeft ?? []).filter((a) => a !== e.left), e.left]);
      }
      if (taken.length) await save();
      let moved = false;
      try { moved = (await move()) === true; return moved; }
      finally {
        if (!moved && taken.length) {
          for (const t of taken) {
            if (above.get(t.circleId) !== t.version) continue;   // raised again meanwhile by a move that did happen
            if (t.was === null) above.delete(t.circleId); else above.set(t.circleId, t.was);
            if (t.wasLeft === null) left.delete(t.circleId); else left.set(t.circleId, t.wasLeft);
          }
          await save();
        }
      }
    },
    /** The version the left address held in `circleId`, or null when this device never moved there. Sync: asked at a seal. */
    heldAbove(circleId) { return above.get(circleId) ?? null; },
    /** The addresses this device left in `circleId` (newest last): what the rotation that ends the hold goes past. */
    leftIn(circleId) { return [...(left.get(circleId) ?? [])]; },
    /** Every circle with a hold record (also one whose newer version has long arrived: the caller asks the key lane). */
    circles() { return [...above.keys()]; },
  };
}
