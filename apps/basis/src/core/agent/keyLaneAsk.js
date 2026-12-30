/**
 * ASK A CIRCLE'S KEY LANE AROUND AN OWN ROTATION. A key version another device made can have missed this one. If this
 * device then rotates by itself it makes a second key of the same version: both are true, everybody seals with one of
 * them, and whoever lacks that one reads nothing until their next pull. So the lane is asked first, and the caller judges
 * again with what came; and once more after a rotation this device wrote, for one that was made at the same moment.
 *
 * The ask is the one a point's catch-up makes (`setSpineCatchUp`, key lane only): own devices first, then the members.
 * Before a rotation it asks to be answered also by a member who holds nothing newer, and THE WAIT ENDS ON THE ANSWERS:
 * when a statement lands, or when every device and member asked has answered. A fixed wait ended before a slow answer
 * (on a busy machine the other admin's rotation came 1.3 s after 2.5 s, and a second key of that version was
 * made). Offline nobody answers, so the wait still has an end.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { keyEventsFromRail } from '../../v2/keyRail.js';
import { highestKeyVersion } from '../../v2/sealHold.js';
import { KEY_LANE } from '../../v2/keyManifest.js';

/** How long a rotation waits at most for the answers of the key lane. Offline nobody answers, and the rotation then goes
 *  ahead; when everybody asked answered sooner, it goes on then. */
export const KEY_ASK_WAIT_MS = param({ key: 'keys.askBeforeRotateWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10_000 });
/** A circle asked this recently is not asked again before a rotation: an answer starts a round, and a round that cannot
 *  get its rotation written would ask for ever. */
export const KEY_ASK_AGAIN_MS = param({ key: 'keys.askBeforeRotateAgainMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 60_000 });

/**
 * @param {object} a
 * @param {() => (object|null)} a.keyRail  this device's key lane
 * @param {{current: Function|null}} a.spineCatchUpRef  asks a circle's lanes, from own devices first
 * @param {(circleId: string) => Promise<object[]>} a.ownDevicesIn  the person's other devices in that circle
 */
export function createKeyLaneAsk({ keyRail, spineCatchUpRef, ownDevicesIn, waitMs = KEY_ASK_WAIT_MS, againMs = KEY_ASK_AGAIN_MS, stepMs = 50, now = Date.now }) {
  const askedAt = new Map();      // circleId → when a rotation last asked
  const askedAfter = new Map();   // circleId → the highest own version that was asked after
  const canAsk = () => !!keyRail() && typeof spineCatchUpRef.current === 'function';
  const waiting = new Map();      // circleId → the ask before a rotation: { asker, own, members, heard }
  let asks = 0;

  /** Asks, own devices first. `st`: an ask before a rotation, which counts its answers. @returns {Promise<boolean>} whether anything could be asked */
  const ask = async (circleId, st = null) => {
    if (!canAsk()) return false;
    let own = [];
    try { own = (await ownDevicesIn(circleId)).map((d) => d.address).filter(Boolean); } catch { own = []; }
    if (st) st.own = own;
    await spineCatchUpRef.current(circleId, { own, only: 'key', ...(st ? { asker: st.asker, wantsAnswer: true, onTargets: (m) => { st.members = m; } } : {}) });
    return true;
  };

  /** Every device and member asked has answered, at one of the addresses it was asked at. Not before the members are known. */
  const allAnswered = (st) => Array.isArray(st.own) && Array.isArray(st.members)
    && [...st.own.map((a) => [a]), ...st.members].every((addrs) => addrs.some((a) => st.heard.has(a)));

  /**
   * Before a rotation: asks, and waits until a statement lands, everybody asked has answered, or the wait ends.
   * @returns {Promise<boolean>} true: asked, so what the caller read is old and it judges again; false: go on
   */
  const askFirst = async (circleId) => {
    if (!canAsk() || now() - (askedAt.get(circleId) ?? -Infinity) < Number(againMs)) return false;
    askedAt.set(circleId, now());
    const held = () => keyRail().storedStatements(circleId).length;
    const before = held(); const end = now() + Number(waitMs);
    asks += 1;
    const st = { asker: `rotate-${asks}-${Math.random().toString(36).slice(2, 10)}`, own: null, members: null, heard: new Set() };
    waiting.set(circleId, st);
    ask(circleId, st).catch(() => {});   // a slow send does not lengthen the wait
    try {
      while (now() < end && held() === before && !allAnswered(st)) await new Promise((r) => { setTimeout(r, stepMs); });
    } finally { if (waiting.get(circleId) === st) waiting.delete(circleId); }
    return true;
  };

  /** A key-lane answer came in (the lanes' `onBatchFrom`, as the restore's hold hears them): counted when it answers the ask before a rotation. */
  const answered = (circleId, lane, from = null, _to = null, asker = null) => {
    const st = waiting.get(circleId);
    if (st && lane === KEY_LANE && typeof from === 'string' && asker === st.asker) st.heard.add(from);
  };

  /** After a statement this device wrote: a new version asks once, a re-wrap of the same one does not. Never waited for. */
  const askAfterOwn = async (circleId) => {
    if (!canAsk()) return;
    const top = highestKeyVersion(await keyEventsFromRail(keyRail(), circleId));
    if (top < 2 || top <= (askedAfter.get(circleId) ?? 0)) return;
    askedAfter.set(circleId, top);
    ask(circleId).catch(() => {});
  };

  return { ask, askFirst, askAfterOwn, answered };
}
