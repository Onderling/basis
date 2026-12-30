/**
 * A PERSONA'S CIRCLE ROOT MOVES, and the person's other full devices take the next one. The move holds every circle of the
 * persona for sealing first (`v2/sealHold.js`). The hand-over goes over the own-devices lane, and a device takes the root
 * only when the phrase's own reveal vouches for it. What waited for the root on the taking device is run by the host.
 */
import { signCeremonyReveal, verifyCeremonyReveal, deriveCircleAddress, b64encode, b64decode } from '@onderling/core';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { circleIdsFrom } from '../../v2/enrolForgets.js';
import { keyEventsFromRail } from '../../v2/keyRail.js';
import { highestVersionHeldBy } from '../../v2/sealHold.js';

/** The own-devices message that carries the next circle root. */
export const CIRCLE_ROOT_SUBTYPE = 'own-circle-root';

/**
 * @param {object} a
 * @param {Map<string, object>} a.personas        each persona's running identity, its circle root in it
 * @param {(circleId: string) => string} a.pidOf  the persona a circle is joined as
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {(circleId: string) => string} a.circleSelfRef  who this self is in the circle
 * @param {(circleId: string) => string|null} a.ceremonyCommitmentFor  the commitment this self's phrase answers to
 * @param {(circleId: string) => string|null} a.ownCeremonyNonceFor
 * @param {Function} a.callSkill
 * @param {() => (object|null)} a.keyRail         this device's key lane (built later than this)
 * @param {object} a.sealHold                     which circles are held, above which version, and the addresses left there
 * @param {(pid: string) => Promise<object[]>} a.deviceSiblingRowsOf  the persona's other devices
 * @param {() => void} a.forgetDeviceRows         the next ask reads the device map fresh
 * @param {Function} a.sendToSibling              a message to one of the person's own devices
 * @param {{installIn: Function, tell: Function}} a.rootMove  what follows a move of the root (circleRootMove.js)
 * @param {{current: Promise<void>}} a.circleRootTake  the take in flight; the key lane's ingest waits for it
 * @param {(pid: string, stood: number) => Promise<void>} a.movedOtherwise  what this device kept for a move of its own is past (owedRetirements.js)
 * @param {(pid: string) => Promise<void>} a.runWaiting  what waited on this device for the next root
 */
export function createCircleRootHandOver({
  personas, pidOf, circleAddressFor, circleSelfRef, ceremonyCommitmentFor, ownCeremonyNonceFor, callSkill,
  keyRail, sealHold, deviceSiblingRowsOf, forgetDeviceRows, sendToSibling, rootMove, circleRootTake, movedOtherwise, runWaiting,
}) {
  // THE HAND-OVER of the next circle root to the person's SURVIVING full devices: sent only to the device addresses live
  // on the device map at that moment (the revoked device's tombstone is written before the re-key starts, so it is not
  // among them), over the own-devices lane, held for a device that is away. Each carries, per circle, the root's own
  // reveal for the new address there — a survivor takes the root only when one verifies against its own self's commitment.
  /** The root's own reveals for the next address in each circle: null when no circle can vouch for it. */
  const makeCircleRootProofs = ({ root, profileId, epoch, seed, circleIds }) => {
    const proofs = [];
    for (const c of circleIds) {
      try {
        proofs.push({ circleId: c, reveal: signCeremonyReveal(root.deriveProfileAuthority(profileId), {
          circleId: c, kind: CIRCLE_ROOT_SUBTYPE, subject: deriveCircleAddress(seed, c), authorRef: circleSelfRef(c), facts: String(epoch),
        }) });
      } catch { /* that circle cannot vouch; another may */ }
    }
    return proofs.length ? proofs : null;
  };
  /** The persona's other devices live on the device map now; null when it could not be read. */
  const liveDevicesOf = async (profileId) => {
    forgetDeviceRows();
    try { return (await deviceSiblingRowsOf(profileId)).map((d) => d.address).filter(Boolean); } catch { return null; }
  };
  /** Sent to the devices live NOW; `only` narrows it to those that were live when kept proofs were made. */
  const sendCircleRoot = async ({ profileId, epoch, seed, proofs, only = null }) => {
    const listed = await liveDevicesOf(profileId);
    const live = (listed ?? []).filter((d) => !only || only.includes(d));
    let handed = 0;
    for (const to of live) {
      try {
        await sendToSibling(to, { subtype: CIRCLE_ROOT_SUBTYPE, profileId, epoch, seed: b64encode(seed), proofs }, { guarantee: 'hold-forward' }, profileId);
        handed += 1;
      } catch { /* held or lost: that device keeps the old root and is refused at it until a phrase ceremony */ }
    }
    return { handed, to: live.length, ...(listed ? {} : { unread: true }) };
  };
  const handOverCircleRoot = async (a) => {
    const proofs = makeCircleRootProofs(a);
    return proofs ? sendCircleRoot({ ...a, proofs }) : { handed: 0 };
  };
  /** A persona's circle root moves: each of its circles is held for sealing at the key version this device's key lane
   *  shows now, the one the address it leaves holds, and the hold is taken back when the move did not happen
   *  (sealHold.js). A circle with no key chain here has nothing to hold. */
  const moveCircleRootHeld = async (pid, known, move) => {
    // EVERY circle of the persona moves with its root (the switch drops every per-circle address), not only the ones
    // the caller names: a circle whose introduction threw, or one a hand-over carried no proof for, moves all the same
    let all = [];
    try { all = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})).filter((c) => pidOf(c) === pid); }
    catch (err) { console.warn(`[keys] the circles of ${pid} could not be listed for the seal hold: ${err?.message ?? err}`); }
    const entries = [];
    for (const c of new Set([...all, ...(Array.isArray(known) ? known : [])])) {
      if (!keyRail()) break;   // no key lane on this device: it holds no chain to seal under
      // the hold's number is the version the address being LEFT holds, not the highest stored: a surviving device can
      // store the rotation (wrapped to the new address only) before it switches, and held at that it would never seal
      try {
        const leaving = circleAddressFor(c);
        const events = await keyEventsFromRail(keyRail(), c);
        const version = highestVersionHeldBy(events, leaving ? sealingPublicKeyFromNetworkKey(leaving) : null);
        // a chain is stored and no version of it names the address being left: no hold can be set, and that is said
        if (!version && events.length) console.warn(`[keys] ${String(c).slice(0, 12)}: no stored key version names the address this device leaves; the circle is NOT held for sealing`);
        entries.push({ circleId: c, version, left: leaving ?? null });
      }
      catch (err) { console.warn(`[keys] ${String(c).slice(0, 12)}: the seal hold at the address move was not set: ${err?.message ?? err}`); }
    }
    return sealHold.heldMove(entries, move);
  };
  /** A SURVIVOR takes the next circle root: from a live device of this self, an epoch above its own, and only when the
   *  root's reveal for the new address verifies against this self's ceremony commitment (derived here from the persona's
   *  authority — only the phrase can sign a reveal that verifies). */
  const takeCircleRoot = async (fromAddr, payload, switched) => {
    if (payload?.subtype !== CIRCLE_ROOT_SUBTYPE) return;
    const pid = typeof payload.profileId === 'string' ? payload.profileId : null;
    const rt = pid ? personas.get(pid) : null;
    if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') return;
    if (!Number.isInteger(payload.epoch) || payload.epoch <= rt.circleRoot.epoch) return;
    if (!(await deviceSiblingRowsOf(pid)).some((d) => d.address === fromAddr)) return;
    let seed = null;
    try { seed = b64decode(payload.seed); } catch { seed = null; }
    if (!(seed instanceof Uint8Array) || seed.length !== 32) return;
    let vouched = false;
    const moved = [];
    for (const pr of Array.isArray(payload.proofs) ? payload.proofs : []) {
      if (typeof pr?.circleId !== 'string' || pidOf(pr.circleId) !== pid) continue;
      const me = circleSelfRef(pr.circleId);
      // the commitment this device derives for its own self (the persona's authority, which it holds) — not a roster row,
      // which may not carry one for this device's own self
      const commitment = ceremonyCommitmentFor(pr.circleId);
      if (commitment && verifyCeremonyReveal(pr.reveal, {
        circleId: pr.circleId, kind: CIRCLE_ROOT_SUBTYPE, subject: deriveCircleAddress(seed, pr.circleId), authorRef: me,
        commitment, facts: String(payload.epoch), nonce: ownCeremonyNonceFor(pr.circleId),
      })) { vouched = true; moved.push(pr.circleId); }
    }
    if (!vouched) { console.warn(`[circle-root] a next root from ${String(fromAddr).slice(0, 8)}… was not vouched for by any circle here — kept the current one`); return; }
    // held before the move: this device seals nothing in the persona's circles until the rotation reaches it
    const stood = rt.circleRoot.epoch;
    if (!(await moveCircleRootHeld(pid, moved, () => rt.switchCircleRoot({ epoch: payload.epoch, seed })))) return;
    await movedOtherwise(pid, stood).catch(() => {});
    await rootMove.installIn(moved, { tag: 'circle-root', when: 'after the hand-over' });   // never throws: `switched` must run
    switched();   // this device presents the new address: what waited for the take (the key lane's ingest) goes on
    await rootMove.tell({ epoch: payload.epoch, circleIds: moved });
    console.info(`[circle-root] took the next circle root (epoch ${payload.epoch}) for ${moved.length} circle(s)`);
    await runWaiting(pid);
  };
  /** The hand-over of a next circle root, taken: while it is in flight the key lane's ingest waits (`circleRootTake`),
   *  from the moment the message is here until this device has switched, or gave the take up. */
  const circleRootHandler = async (fromAddr, payload) => {
    if (payload?.subtype !== CIRCLE_ROOT_SUBTYPE) return;
    let open = () => {};
    const gate = new Promise((res) => { open = res; });
    const earlier = circleRootTake.current;
    circleRootTake.current = Promise.all([earlier, gate]).then(() => {});
    try { await takeCircleRoot(fromAddr, payload, open); } finally { open(); }
  };
  return { moveCircleRootHeld, handOverCircleRoot, makeCircleRootProofs, liveDevicesOf, sendCircleRoot, circleRootHandler };
}
