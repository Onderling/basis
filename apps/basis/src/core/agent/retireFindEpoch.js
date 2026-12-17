/**
 * THE RETIRE, ITS FIRST ACT: FIND THE EPOCH. A device restored with the phrase retires every other device of the person
 * (`replaceDevice`). Before it signs anything it proves the phrase, lists the devices it retires, waits for the history
 * (restoreAnswers.js), and stands at the epoch the members hold, or at the one its own rows prove (membersEpoch.js).
 * Where neither is known it signs nothing and says so. What follows, the move and the hand-over, is retireHandOver.js.
 *
 * It answers one of three:
 *   · `{ answer }`  the retire stops here; the answer is what the screen gets (a refusal, or the history still held);
 *   · `{ failed }`  an error on the way, said by the caller as the retire's error;
 *   · `{ found }`   `{ root, profileSeed, retired, firstId, circles, sought }`: where the second act starts.
 */
import { deriveDeviceSeed, wireDeviceId, firstDeviceIdFor } from '@onderling/core';
import { deviceDelegationsOf } from '@onderling/agent-registry';
import { pressSearches } from './membersEpoch.js';
import { DEFAULT_PROFILE } from './ownerRootRestore.js';   // the general persona's id

/**
 * @param {object} a
 * @param {(mnemonic: string) => {ok: boolean, outcome?: string, root?: object}} a.verifyOwnerPhrase  the phrase, proven
 * @param {Map<string, object>} a.personas                  the personas this device runs
 * @param {(pid: string) => Promise<object|undefined>} a.registryOf  a persona's registry entry, read within a bound
 * @param {() => ?string} a.myDeviceId                      this device's id under the general persona
 * @param {() => Promise<object>} a.selfCircleMemberships   the circles on the registry, by id
 * @param {Function} a.tombstoneDevices                     the general persona's devices, tombstoned
 * @param {object} a.restoreAnswers                         has the history answered (restoreAnswers.js)
 * @param {object} a.membersEpoch                           the epoch the members hold (membersEpoch.js)
 */
export function createRetireFindEpoch({ verifyOwnerPhrase, personas, registryOf, myDeviceId, selfCircleMemberships, tombstoneDevices, restoreAnswers, membersEpoch }) {
  return async (data) => {
    const check = verifyOwnerPhrase(data?.mnemonic);
    // every refusal says so in the log (codes and counts only: no phrase, no address): the screen's line alone left a
    // failed retire with nothing to read (seen 2026-12-03 on a restored phone)
    if (!check.ok) { console.info(`[replace-device] refused: ${check.outcome}`); return { answer: { ok: false, outcome: check.outcome, error: check.outcome } }; }
    // every step is the GENERAL persona's (its devices, retired in its circles): a device without it does none
    if (!personas.has(DEFAULT_PROFILE)) { console.info('[replace-device] refused: no-general-persona'); return { answer: { ok: false, outcome: 'no-general-persona', error: 'no-general-persona' } }; }
    const { root } = check;
    const profileSeed = root.deriveAgentSeed(DEFAULT_PROFILE);
    const mine = myDeviceId();
    try {
      // The retired derivation roots: every other device on the registry, and the profile seed itself when
      // this device does not derive from it (the unenrolled first device's addresses).
      const retired = [];
      try {
        const cur = await registryOf(DEFAULT_PROFILE);
        for (const [deviceId, rec] of Object.entries(deviceDelegationsOf(cur))) {
          if (deviceId === mine || rec?.revoked === true) continue;
          retired.push({ deviceId, seed: deriveDeviceSeed(profileSeed, deviceId) });
        }
      } catch { /* no registry → only the profile address can be retired */ }
      // The FIRST device (its id derives from the root — identity/deviceDelegation.js): retired by derivation even
      // when this device never saw its registry record, exactly as its profile-derived address used to be.
      // its WIRE id: the first device shows (and derives its seed from) the persona-keyed id of its root-derived one
      const firstId = wireDeviceId(profileSeed, firstDeviceIdFor(root));
      if (mine !== firstId && !retired.some((r) => r.deviceId === firstId)) {
        retired.push({ deviceId: firstId, seed: deriveDeviceSeed(profileSeed, firstId) });
      }

      const circleIds = Object.keys(await selfCircleMemberships().catch(() => ({})))
        .concat(Array.isArray(data?.circleIds) ? data.circleIds : []);
      const circles = [...new Set(circleIds)];
      // THE RESTORE'S HOLD: a retire chains every revoke (and every rotation) from the retired and the own addresses'
      // heads, which this device holds only once its history answered. Not half done: while held, nothing is signed
      // and the ceremony says why; it is run again once the history is here (restoreHold.js).
      // What does not chain goes at once: the registry tombstones, signed by the profile authority, are no circle
      // statement, cannot fork, and a merge never undoes them, so the person's own devices and helpers refuse the old
      // devices from now (the own-devices grants, an enrol offer). The circles still count them until the revokes land.
      const sought = pressSearches();   // one press seeks the members' epoch once
      const tombstoneOthers = () => tombstoneDevices({ root, deviceIds: retired.map((r) => r.deviceId).filter(Boolean) });
      // held: the tombstones go first, then the wait; still held, it signs nothing and stays pending on Today (restoreAnswers.js)
      const refused = await restoreAnswers.historyRefusal(circles, { root, sought, retire: true, before: tombstoneOthers });
      if (refused) return { answer: refused };
      // THE EPOCH THE MEMBERS HOLD, in every circle with a member, held or not: a restored device comes back at its
      // persona's first epoch (it holds no root to move with until a ceremony like this one), and a hold can be answered
      // while it still speaks from an epoch the members retired. Everything after speaks from where this leaves it.
      try { await membersEpoch.seekMembersEpoch(circles, root, { everyCircle: true, sought }); }
      catch (err) { console.warn(`[replace-device] the members' epoch was not sought: ${err?.message ?? err}`); }
      // …and where nobody answered, the one this device's own rows prove; retired there too, it signs nothing (membersEpoch.js)
      const unproven = await membersEpoch.standWhereRowsProve(circles, root, sought);
      if (unproven.length) return { answer: await restoreAnswers.heldAnswer(unproven, { retire: true, tombstoned: await tombstoneOthers(), sought }) };
      return { found: { root, profileSeed, retired, firstId, circles, sought } };
    } catch (failed) { return { failed }; }
  };
}
