/**
 * THE EPOCH THE MEMBERS HOLD: a self's own circle-root epoch read off its rows, and the seek a ceremony runs to find it on
 * a restored device. The search itself (which epoch is tried next, what counts as an answer) is `v2/restoreEpochSeek.js`;
 * this is its one composition over the device's personas: the moves of the root, and which circles are asked.
 */
import { deriveCircleRoot, deriveCircleAddress } from '@onderling/core';
import { installCircleSigningIdentities } from '../../v2/circleSigningIdentity.js';
import { circleIdsFrom } from '../../v2/enrolForgets.js';
import { createRestoreEpochSeek, circlesWithMembersByPersona, RESTORE_EPOCH_SEEK_AGAIN_MS } from '../../v2/restoreEpochSeek.js';
import { CIRCLE_ROOT_EPOCH_BOUND } from './restoreEpochFromFile.js';

/**
 * @param {object} a
 * @param {() => boolean} a.held                    the restore's hold still stands
 * @param {Map<string, object>} a.personas          persona id → its runtime (`circleRoot`, `switchCircleRoot`, `keepCircleRoot`)
 * @param {(circleId: string) => string} a.pidOf    the persona a circle is joined as
 * @param {(circleId: string) => string} a.selfRefOf  this device's self in the circle
 * @param {Function} a.callSkill                    the agent's waist
 * @param {{answeredHere: Function}} a.memberAnswers  does a member answer where this device stands (restoreEpochSeek.js)
 * @param {Function} a.circleAddressFor
 * @param {Function} a.circleIdentityFor
 * @param {Function} a.registerCircleSelf
 * @param {Set<Function>} a.circleRootMovedListeners  who hears the root move (a shell's re-registration)
 */
export function createMembersEpoch({ held, personas, pidOf, selfRefOf, callSkill, memberAnswers, circleAddressFor, circleIdentityFor, registerCircleSelf, circleRootMovedListeners }) {
  /** The highest circle-root epoch this self's rows show in these circles (live or retired), or -1. */
  const highestEpochOnRows = async (profileSeed, circles) => {
    let hi = -1;
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === selfRefOf(c)) ?? null; } catch { row = null; }
      const seen = new Set([row?.circleAddress, ...(row?.circleAddresses ?? []), ...(row?.retiredAddresses ?? []).map((r) => r?.address)].filter(Boolean));
      if (!seen.size) continue;
      for (let e = CIRCLE_ROOT_EPOCH_BOUND; e > hi; e -= 1) {
        if (seen.has(deriveCircleAddress(deriveCircleRoot(profileSeed, e), c))) { hi = e; break; }
      }
    }
    return hi;
  };
  /** The epochs this self's own rows show live in these circles, a row's primary first (the file's rosters carry that
   *  one; a device that came back announces its own address on the row, so the members' can stand behind it). */
  const liveEpochsOnRows = async (profileSeed, circles) => {
    const out = new Set();
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === selfRefOf(c)) ?? null; } catch { row = null; }
      for (const address of new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean))) {
        for (let e = 0; e <= CIRCLE_ROOT_EPOCH_BOUND; e += 1) {
          if (deriveCircleAddress(deriveCircleRoot(profileSeed, e), c) === address) { out.add(e); break; }
        }
      }
    }
    return [...out];
  };
  /** A RESTORED DEVICE FINDS THE EPOCH ITS MEMBERS HOLD (restoreEpochSeek.js). Only in a ceremony: the later epochs'
   *  roots derive from the phrase, which a restored device does not keep. Per persona, the held circles that have another
   *  member are asked from each later epoch in turn; the device speaks and listens there while it asks. */
  const epochSeeking = new Map();   // pid → the running seek, one at a time
  const epochSeekExhaustedAt = new Map();   // pid → when a seek last found no epoch (RESTORE_EPOCH_SEEK_AGAIN_MS)
  // `everyCircle`: the restore's retire, before its re-key (restoreEpochSeek.js, "THE RETIRE'S SEEK")
  const seekMembersEpoch = async (heldCircles, root, { everyCircle = false } = {}) => {
    if ((!everyCircle && held() !== true) || typeof root?.deriveAgentSeed !== 'function') return false;
    const byPersona = await circlesWithMembersByPersona({ circleIds: heldCircles, pidOf, selfRefOf, callSkill, everyCircle });
    let kept = false;
    for (const [pid, circles] of byPersona) {
      const rt = personas.get(pid);
      if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') continue;
      if (!epochSeeking.has(pid) && Date.now() - (epochSeekExhaustedAt.get(pid) ?? -Infinity) < RESTORE_EPOCH_SEEK_AGAIN_MS) continue;
      const profileSeed = root.deriveAgentSeed(pid);
      const mine = new Set(circles);
      // one member answering in ANY circle keeps the whole persona here: the epoch is persona-wide, one root for every circle
      if (everyCircle && !epochSeeking.has(pid) && (await memberAnswers.answeredHere(circles)).size) continue;   // a member answers here: stay
      // the move is persona-wide: every circle of the persona speaks from the new epoch, a lifted one too (alone, founded)
      let all = [];
      try { all = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})).filter((c) => pidOf(c) === pid); } catch { all = []; }
      const moved = [...new Set([...all, ...circles])];
      if (!epochSeeking.has(pid)) {
        const seek = createRestoreEpochSeek({
          moveTo: async (epoch) => {
            // a seek keeps no previous root: this device spoke from neither (the restore's hold), so nothing to hand over
            await rt.switchCircleRoot({ epoch, seed: deriveCircleRoot(profileSeed, epoch), back: epoch < rt.circleRoot.epoch, seek: true });
            try {
              installCircleSigningIdentities({
                circleIds: moved, circleAddressFor, circleIdentityFor,
                registerSelfIdentity: registerCircleSelf,
                onFailed: (cid) => console.warn(`[restore-epoch] no per-circle signing identity for ${cid} at epoch ${epoch}`),
              });
            } catch (err) { console.warn(`[restore-epoch] the per-circle identities were not installed: ${err?.message ?? err}`); }
            await Promise.all([...circleRootMovedListeners].map(async (fn) => { try { await fn({ epoch, circleIds: moved }); } catch { /* a shell's re-registration is best-effort */ } }));
          },
          // a fresh answer, not the hold's: a circle the hold counts answered must answer again at the epoch tried
          answeredAt: async () => (await memberAnswers.answeredHere([...mine])).size > 0,
        });
        const first = await liveEpochsOnRows(profileSeed, circles);
        // asked again after that read: another ceremony may have started this persona's seek meanwhile
        if (!epochSeeking.has(pid)) {
          epochSeeking.set(pid, seek.seek(rt.circleRoot.epoch, { first })
            .then(async (r) => { if (r.found !== null) await rt.keepCircleRoot(); return r; })
            .finally(() => epochSeeking.delete(pid)));
        }
      }
      const { found, tried } = await epochSeeking.get(pid);
      if (found !== null) { kept = true; epochSeekExhaustedAt.delete(pid); } else if (tried.length) epochSeekExhaustedAt.set(pid, Date.now());
    }
    return kept;
  };
  return {
    highestEpochOnRows,
    seekMembersEpoch,
    /** Whether a seek runs for this persona: its address is only being tried. */
    isSeeking: (pid) => epochSeeking.has(pid),
  };
}
