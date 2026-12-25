/**
 * A HELD CIRCLE WHOSE ROTATION DID NOT COME, tried again. After an address moved, the seal hold (`v2/sealHold.js`) refuses
 * every seal in a circle until a newer key version is stored. This asks the circle's key lane for one that was missed,
 * and runs the owed rotation again. What it runs is handed in: the introduction that goes before it is a step of the
 * ceremony, and the rotate act is routed by the point's code.
 */
import { MEMBERSHIP_LANE } from '../../v2/membershipManifest.js';
import { KEY_LANE } from '../../v2/keyManifest.js';
import { keyEventsFromRail } from '../../v2/keyRail.js';
import { highestKeyVersion } from '../../v2/sealHold.js';

/**
 * @param {object} a
 * @param {object} a.sealHold                     which circles are held, above which version, and the addresses left there
 * @param {() => (object|null)} a.keyRail         this device's key lane (built later than this)
 * @param {{current: Function|null}} a.spineCatchUpRef  asks a circle's lanes, from own devices first
 * @param {(pid: string) => Promise<object[]>} a.deviceSiblingRowsOf  the persona's other devices
 * @param {(circleId: string) => string} a.pidOf  the persona a circle is joined as
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {(circleId: string) => boolean} a.signsHere  whether this device signs for the circle
 * @param {() => Promise<void>} a.loadSpineOutbox
 * @param {Map<string, object>} a.spineOutbox     the acts waiting for the point
 * @param {{current: Function|null}} a.resendSpineOutboxRef
 * @param {(circleId: string, left: string[]) => Promise<boolean>} a.introduceLeftAgain
 * @param {(circleId: string, exclude: string[]) => Promise<object|null>} a.rotatePastLeft
 * @param {{pending: Function, finishMoves: Function}} a.unfinished  a move a re-key left unfinished (unfinishedMove.js)
 * @param {{owes: Function, introduced: Function, handRoots: Function, retireOwed: Function}} a.owed  what a cut-off re-key still owes (owedRetirements.js)
 */
export function createHeldRotations({ sealHold, keyRail, spineCatchUpRef, deviceSiblingRowsOf, pidOf, circleAddressFor, signsHere, loadSpineOutbox, spineOutbox, resendSpineOutboxRef, introduceLeftAgain, rotatePastLeft, owed, unfinished }) {
  /** A circle held for sealing, with nothing newer stored yet, asks its key lane from own devices, then members. */
  const askHeldKeyLane = async (circleId) => {
    const above = sealHold.heldAbove(circleId);
    if (above === null || !keyRail() || typeof spineCatchUpRef.current !== 'function') return false;
    if (highestKeyVersion(await keyEventsFromRail(keyRail(), circleId)) > above) return false;
    let own = [];
    try { own = (await deviceSiblingRowsOf(pidOf(circleId))).map((d) => d.address).filter(Boolean); } catch { own = []; }
    await spineCatchUpRef.current(circleId, { own, only: 'key' });
    return true;
  };
  // A HELD CIRCLE WHOSE ROTATION DID NOT COME (sealHold.js): the hold refuses every seal until a newer key version is
  // stored, and the rotation that brings it can be missing: the circle's introduction threw at the re-key (it is not in
  // the rotate loop, yet its address moved with the root), or the rotation itself failed. So the same rotate act is
  // tried again, when a seal was refused by the hold and at this agent's start. One try per circle at a time; a rotate
  // act that already waits in the outbox is not doubled.
  const heldRotationTries = new Map();   // circleId → the try in flight
  // A HELD CIRCLE'S KEY LANE IS ASKED AGAIN: a key statement the new address signed can reach a surviving device before
  // it switched root (its roster does not carry the new address yet) and is refused, and a refused statement is not
  // kept. So the circle's lanes are asked once more, from this person's own devices first (the one that re-keyed holds
  // them) and then the members, by the ask a point's catch-up makes: after a root switch, and before a device that
  // does not sign here asks the point for another rotation.
  const heldPulled = new Set();   // circles whose lanes were pulled for a hold since this agent started
  const pullHeldCircle = async (circleId) => {
    const asked = await askHeldKeyLane(circleId).catch(() => false);
    if (asked) heldPulled.add(circleId);
    return asked;
  };
  const retryHeldRotation = (circleId) => {
    if (typeof circleId !== 'string' || !circleId) return Promise.resolve({ tried: false, reason: 'no-circle' });
    if (heldRotationTries.has(circleId)) return heldRotationTries.get(circleId);
    const run = (async () => {
      const above = sealHold.heldAbove(circleId);
      if (above === null || !keyRail()) return { tried: false, reason: 'not-held' };
      if (highestKeyVersion(await keyEventsFromRail(keyRail(), circleId)) > above) return { tried: false, reason: 'rotated' };
      const here = circleAddressFor(circleId);
      const exclude = sealHold.leftIn(circleId).filter((a) => a !== here);
      if (!exclude.length) return { tried: false, reason: 'no-left-address' };
      // a device that does not sign here first asks for what it may have missed; the point is asked to rotate only
      // when a pull was already made and the circle is still held
      if (!signsHere(circleId) && !heldPulled.has(circleId) && await pullHeldCircle(circleId)) return { tried: false, reason: 'pulled' };
      await loadSpineOutbox();
      if ([...spineOutbox.values()].some((e) => e.lane === 'key' && e.act?.op === 'rotate' && e.act?.circleId === circleId && !e.ackedHash)) {
        Promise.resolve(resendSpineOutboxRef.current?.()).catch(() => {});   // it waits already: nudged, not doubled
        return { tried: false, reason: 'waits-in-the-outbox' };
      }
      if (await introduceLeftAgain(circleId, exclude)) await owed.introduced(circleId);
      return { tried: true, done: await rotatePastLeft(circleId, exclude) };
    })().catch((err) => {
      console.warn(`[keys] ${String(circleId).slice(0, 12)}: the rotation past the left address was tried again and failed: ${err?.message ?? err}`);
      return { tried: true, error: err?.message ?? String(err) };
    }).finally(() => { heldRotationTries.delete(circleId); });
    heldRotationTries.set(circleId, run);
    return run;
  };
  /** Every circle with a hold record: its rotation is tried again where none is stored yet (this agent's start). */
  const retryHeldRotations = async () => {
    const out = [];
    for (const c of sealHold.circles()) out.push({ circleId: c, ...(await retryHeldRotation(c)) });
    return out;
  };
  /**
   * At this agent's start, every circle held from before it; and on a restored device again when a circle's history
   * answered: until then the key may not change, so the try at the start was refused, and a person who only reads makes
   * no other. The lost phone they retired would read along for as long.
   */
  const finishOwed = async () => { await unfinished.finishMoves(); await owed.handRoots(); await retryHeldRotations(); await owed.retireOwed(); };
  /** Connected, or a member answered: a start that reached nobody could tell nobody, so what a cut-off re-key owes is tried
   *  now. Nothing while there is nothing owed; one run at a time, and what came during a run asks for one more. */
  let finishing = null; let again = false;
  const finishOwedNow = () => {
    if (!owed.owes() && !unfinished.pending()) return;
    if (finishing) { again = true; return; }
    finishing = finishOwed().catch(() => {}).finally(() => { finishing = null; if (again) { again = false; finishOwedNow(); } });
  };
  const startHeldRotations = ({ restoreHold }) => {
    // a re-key that was cut off, finished in the ceremony's order: the move, the root to the other devices, the rotation, the retirement
    finishOwed().catch(() => {});
    restoreHold.onAnswer(async ({ circleId = null } = {}) => {
      for (const c of circleId ? [circleId] : sealHold.circles()) {
        try { if (sealHold.heldAbove(c) !== null && !(await restoreHold.heldOf([c], [MEMBERSHIP_LANE, KEY_LANE])).length) await retryHeldRotation(c); }
        catch (err) { console.warn(`[keys] ${String(c).slice(0, 12)}: the rotation still owed was not tried at the history's answer: ${err?.message ?? err}`); }
      }
      await owed.handRoots(); await owed.retireOwed();
    });
  };
  return { pullHeldCircle, retryHeldRotation, retryHeldRotations, startHeldRotations, finishOwedNow };
}
