/**
 * THE RETIRE, ITS SECOND ACT: MOVE AND HAND OVER. Started where the first act (retireFindEpoch.js) left this device: at
 * the epoch the members hold, the history answered, the retired devices listed. In order:
 *   1. keep what the retired devices could open with a key the phrase derives (`keepOpened`);
 *   2. rotate each circle's group key past them, before their addresses are revoked (`rotatePast`);
 *   3. tombstone their records, and every persona's other devices (`tombstoneOthersOf`);
 *   4. per persona, the point claimed and the PERSON KEY rotated, BEFORE the retirements: a retirement names the version
 *      its ceremony ended at (addressRetirement.js `keyVersion`);
 *   5. revoke their addresses in every circle, by the root's reveal;
 *   6. re-key every persona this device holds the root of: the circle root moved.
 * The three handed-in functions are this device's lanes and records; this module holds the order.
 */
import { deriveCircleAddress } from '@onderling/core';
import { DEFAULT_PROFILE } from './ownerRootRestore.js';   // the general persona's id

/**
 * @param {object} a
 * @param {Map<string, object>} a.personas            the personas this device runs
 * @param {string} a.primaryId                        the persona this device speaks as first
 * @param {(circleId: string) => string} a.pidOf      the persona a circle is joined as
 * @param {(pid: string) => ?{claim: Function}} a.pointOf  the persona's point record
 * @param {Function} a.callSkill                      the waist
 * @param {Function} a.retireAddresses                the root-revealed address-revoke, per circle
 * @param {Function} a.tombstoneDevices               the general persona's devices, tombstoned
 * @param {Function} a.rotatePersonKey                the person key, rotated (personKeyCeremony.js)
 * @param {Function} a.rekeyPersona                   the persona's re-key (personaRekey.js)
 * @param {object} a.restoreAnswers                   has the history answered (restoreAnswers.js)
 * @param {(retired: object[], circles: string[], profileSeed: Uint8Array) => Promise<number>} a.keepOpened  history keys kept
 * @param {(retired: object[], circles: string[]) => Promise<object[]>} a.rotatePast  the circles rotated past them
 * @param {(pid: string, root: object) => Promise<void>} a.tombstoneOthersOf  a persona's other devices, tombstoned
 */
export function createRetireHandOver({ personas, primaryId, pidOf, pointOf, callSkill, retireAddresses, tombstoneDevices, rotatePersonKey, rekeyPersona, restoreAnswers,
  keepOpened, rotatePast, tombstoneOthersOf }) {
  return async ({ root, profileSeed, retired, firstId, circles, sought }) => {
    // 1. absorb: what the retired devices could open with a DERIVABLE key, this device now holds
    const historyKeys = await keepOpened(retired, circles, profileSeed);
    // 2. rotate where this device is an admin — BEFORE the retirement: a statement's binding is re-read
    //    against the roster, so the chain the old address established must be folded while that address
    //    still binds. The next version goes to the survivors, this device included, never to a retired key.
    const rotated = await rotatePast(retired, circles);
    let held = circles;
    try {
      const mine = ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id)));
      held = [...new Set([...circles, ...mine].filter((c) => typeof c === 'string' && c))];
    } catch { /* the general persona's circles at least */ }
    // 3-4. THE PERSON KEY ROTATES, per persona, BEFORE the retirements: every retired device holds it, and a retirement names
    //     the version its ceremony ended at (addressRetirement.js `keyVersion`), so from its fold no word of the old key
    //     counts, also where the rotation folds later. This device signs for each self from here (every other one is
    //     retired), so nothing is handed to a lost one to say. The records are tombstoned FIRST, the general persona's and
    //     every other persona's, so the next key and root reach only live devices (none: they are all retired here).
    const known = await tombstoneDevices({ root, deviceIds: retired.map((r) => r.deviceId).filter(Boolean) });
    const keyVersions = {};    // every persona here → the person key it rotated to
    const keysUndone = [];
    for (const [pid] of personas) {
      if (pid !== DEFAULT_PROFILE) await tombstoneOthersOf(pid, root);
      try { await pointOf(pid)?.claim?.(); } catch { /* what it signs next waits */ }
      try { keyVersions[pid] = await rotatePersonKey({ root, pid, circleIds: held.filter((c) => pidOf(c) === pid) }); }
      catch (err) { keysUndone.push(pid); console.warn(`[replace-device] the person key of ${pid} did not rotate: ${err?.message ?? err}`); }
    }
    // 5. retire: the root-revealed address-revoke, per circle, per retired root
    const retiredAddresses = [];
    for (const { seed } of retired) {
      retiredAddresses.push(...await retireAddresses({ root, circleIds: circles, addressFor: (cid) => deriveCircleAddress(seed, cid) }));
    }
    // 6. RE-KEY — every other device is gone (the point among them: this device claims it), full ones included, and those held the persona's circle root: the persona
    //    moves to the next epoch (the tombstones above are written first, so the hand-over reaches no retired device)
    //    EVERY persona this device holds the root of: a replace retires every other device, so a lost device of a second
    //    persona would otherwise keep acting as it in all its circles. Each persona re-keys in its own circles and claims
    //    its own point; its next root goes only to its own live devices (none: they are all retired here).
    const rekeys = {};
    for (const [pid, rt] of personas) {
      const own = held.filter((c) => pidOf(c) === pid);
      if (!rt?.circleRoot) continue;
      rekeys[pid] = await rekeyPersona({ root, pid, circleIds: own, behind: sought.behind.get(pid) })
        .catch((err) => ({ ok: false, reason: err?.message ?? 'rekey-failed' }));
    }
    const rekey = rekeys[primaryId] ?? null;
    const personaRekeys = Object.fromEntries(Object.entries(rekeys).filter(([pid]) => pid !== primaryId));
    await restoreAnswers.markRetirePending(false).then(() => restoreAnswers.retireAgainIfUsed(held));   // …a history that came in meanwhile counts too
    const { default: personKeyVersion = null, ...personaKeyVersions } = keyVersions;
    return {
      ok: true, ...(keysUndone.length ? { outcome: 'partial', undone: keysUndone.map((pid) => `person-key:${pid}`) } : { outcome: 'ok' }),
      ...(personKeyVersion ? { personKeyVersion } : {}),
      ...(Object.keys(personaKeyVersions).length ? { personaKeyVersions } : {}),
      retiredDevices: retired.map((r) => r.deviceId).filter(Boolean),
      firstDeviceRetired: retired.some((r) => r.deviceId === firstId),
      retiredIn: retiredAddresses, circles: retiredAddresses.length, historyKeys, rotated, known, ...(sought.silent.size ? { silentMembers: [...sought.silent.values()] } : {}),
      ...(rekey ? { rekey } : {}),
      ...(Object.keys(personaRekeys).length ? { personaRekeys } : {}),
    };
  };
}
