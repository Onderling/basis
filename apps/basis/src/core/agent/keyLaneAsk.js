/**
 * ASK A CIRCLE'S KEY LANE AROUND AN OWN ROTATION. A key version another device made can have missed this one. If this
 * device then rotates by itself it makes a second key of the same version: both are true, everybody seals with one of
 * them, and whoever lacks that one reads nothing until their next pull. So the lane is asked first, and the caller judges
 * again with what came; and once more after a rotation this device wrote, for one that was made at the same moment.
 *
 * The ask is the one a point's catch-up makes (`setSpineCatchUp`, key lane only): own devices first, then the members.
 * Nothing new goes over the wire. A member who has nothing newer may stay silent, so the wait has an end.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { keyEventsFromRail } from '../../v2/keyRail.js';
import { highestKeyVersion } from '../../v2/sealHold.js';

/** How long a rotation waits for news from the key lane. Offline nobody answers, and the rotation then goes ahead. */
export const KEY_ASK_WAIT_MS = param({ key: 'keys.askBeforeRotateWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2_500 });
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

  /** Asks, own devices first. @returns {Promise<boolean>} whether anything could be asked */
  const ask = async (circleId) => {
    if (!canAsk()) return false;
    let own = [];
    try { own = (await ownDevicesIn(circleId)).map((d) => d.address).filter(Boolean); } catch { own = []; }
    await spineCatchUpRef.current(circleId, { own, only: 'key' });
    return true;
  };

  /**
   * Before a rotation: asks, and waits until a statement lands or the wait ends.
   * @returns {Promise<boolean>} true: asked, so what the caller read is old and it judges again; false: go on
   */
  const askFirst = async (circleId) => {
    if (!canAsk() || now() - (askedAt.get(circleId) ?? -Infinity) < Number(againMs)) return false;
    askedAt.set(circleId, now());
    const held = () => keyRail().storedStatements(circleId).length;
    const before = held(); const end = now() + Number(waitMs);
    ask(circleId).catch(() => {});   // a slow send does not lengthen the wait
    while (now() < end && held() === before) await new Promise((r) => { setTimeout(r, stepMs); });
    return true;
  };

  /** After a statement this device wrote: a new version asks once, a re-wrap of the same one does not. Never waited for. */
  const askAfterOwn = async (circleId) => {
    if (!canAsk()) return;
    const top = highestKeyVersion(await keyEventsFromRail(keyRail(), circleId));
    if (top < 2 || top <= (askedAfter.get(circleId) ?? 0)) return;
    askedAfter.set(circleId, top);
    ask(circleId).catch(() => {});
  };

  return { ask, askFirst, askAfterOwn };
}
