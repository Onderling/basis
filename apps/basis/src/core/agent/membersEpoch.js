/**
 * THE EPOCH THE MEMBERS HOLD: a self's own circle-root epoch read off its rows, and the seek a ceremony runs to find it on
 * a restored device. The search itself (which epoch is tried next, what counts as an answer) is `v2/restoreEpochSeek.js`;
 * this is its one composition over the device's personas: the moves of the root, and which circles are asked.
 */
import { deriveCircleRoot } from '@onderling/core';
import { circleIdsFrom } from '../../v2/enrolForgets.js';
import { createRestoreEpochSeek, circlesWithMembersByPersona } from '../../v2/restoreEpochSeek.js';
import { createEpochReader } from './restoreEpochFromFile.js';

/**
 * What ONE press has searched, by persona: in vain (`inVain`), or found (`found`). A retire's search asks every circle, so
 * one press searches once; the next press does again. `behind`: the members that answered at a LOWER epoch than the one
 * found, each with where: the re-key introduces its next address to them from there (addressIntroductions.js). `silent`:
 * the members who answered nowhere, for the retire to name once; `silentIn`: the same, per circle, for a held retire.
 * @returns {{inVain: Set<string>, found: Set<string>, behind: Map<string, Array<{circleId: string, epoch: number, from: string}>>,
 *   silent: Map<string, string|null>, silentIn: Map<string, Map<string, string|null>>}}  `silent`: member id → name
 */
export const pressSearches = () => ({ inVain: new Set(), found: new Set(), behind: new Map(), silent: new Map(), silentIn: new Map() });

/**
 * @param {object} a
 * @param {() => boolean} a.held                    the restore's hold still stands
 * @param {Map<string, object>} a.personas          persona id → its runtime (`circleRoot`, `switchCircleRoot`, `keepCircleRoot`)
 * @param {(circleId: string) => string} a.pidOf    the persona a circle is joined as
 * @param {(circleId: string) => string} a.selfRefOf  this device's self in the circle
 * @param {Function} a.callSkill                    the agent's waist
 * @param {{answeredAt: Function, newSearch: Function}} a.memberAnswers  the highest epoch a member answers at (restoreEpochSeek.js)
 * @param {{listenAt: Function, room: Function}} a.otherEpochs       listen and ask at the other epochs' addresses (otherEpochs.js)
 * @param {(circleId: string) => Promise<void>} a.askHistory  ask a circle's history from where this device stands, in the
 *   lanes nobody answered yet that a retire does not ask itself (the answers are not waited for)
 * @param {(circleId: string) => Promise<boolean>} a.ownAddressRetired  the address presented there is retired, by this device's own lane
 * @param {{installIn: Function, tell: Function}} a.rootMove  what follows a move of the root (circleRootMove.js)
 */
export function createMembersEpoch({ held, personas, pidOf, selfRefOf, callSkill, memberAnswers, otherEpochs, askHistory, ownAddressRetired, rootMove }) {
  /** The highest circle-root epoch this self's rows show in these circles (live or retired), or -1. */
  const highestEpochOnRows = async (profileSeed, circles, reader = createEpochReader(profileSeed)) => {
    let hi = -1;
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === selfRefOf(c)) ?? null; } catch { row = null; }
      const seen = new Set([row?.circleAddress, ...(row?.circleAddresses ?? []), ...(row?.retiredAddresses ?? []).map((r) => r?.address)].filter(Boolean));
      for (const address of seen) hi = Math.max(hi, reader.epochOf(c, address) ?? -1);
    }
    return hi;
  };
  /** The addresses live on this self's own row that the phrase derives at some epoch: `Map<circleId, string[]>`. Not those of
   *  a device of the person that holds no circle root: they derive from that device's own seed. */
  const liveOwnAddresses = async (profileSeed, circles, reader = createEpochReader(profileSeed)) => {
    const out = new Map();
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === selfRefOf(c)) ?? null; } catch { row = null; }
      const live = [...new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean))].filter((a) => reader.epochOf(c, a) !== null);
      if (live.length) out.set(c, live);
    }
    return out;
  };
  /** The epochs this self's own rows show live in these circles, a row's primary first (the file's rosters carry that
   *  one; a device that came back announces its own address on the row, so the members' can stand behind it). */
  const liveEpochsOnRows = async (circles, reader) => {
    const out = new Set();
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === selfRefOf(c)) ?? null; } catch { row = null; }
      for (const address of new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean))) {
        const e = reader.epochOf(c, address);
        if (e !== null) out.add(e);
      }
    }
    return [...out];
  };
  /** A RESTORED DEVICE FINDS THE EPOCH ITS MEMBERS HOLD (restoreEpochSeek.js). Only in a ceremony: the later epochs'
   *  roots derive from the phrase, which a restored device does not keep. Per persona, the held circles that have another
   *  member are asked from the other epochs' addresses side by side; the device moves once, to the highest one answered at. */
  const epochSeeking = new Map();   // pid → the running seek, one at a time
  // every circle this self is in (the root is persona-wide), the ones named here too
  const circlesOfPersona = async (pid, named) => {
    let all = [];
    try { all = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})).filter((c) => pidOf(c) === pid); } catch { all = []; }
    return [...new Set([...all, ...named])];
  };
  // stand at another epoch, in memory only: no previous root is kept (this device spoke from neither), nothing is handed over
  const standAt = async (rt, profileSeed, epoch, circleIds) => {
    await rt.switchCircleRoot({ epoch, seed: deriveCircleRoot(profileSeed, epoch), back: epoch < rt.circleRoot.epoch, seek: true });
    await rootMove.installIn(circleIds, { tag: 'restore-epoch', when: `at epoch ${epoch}` });
    await rootMove.tell({ epoch, circleIds });
  };
  /** The other members of these circles who answered at none of their addresses in a circle they were asked in, once each:
   *  id → name (null where a row has none). Per circle: one who caught up in a shared circle may be behind in a circle alone
   *  with this person. One with no address yet could not be asked, and one more press would not reach them either: not named. */
  const silentAmong = async (circles, answers, inCircle = null) => {
    const from = new Set(answers.map((a) => `${a.circleId} ${a.from}`));
    const silent = new Map();
    for (const c of circles) {
      let rows = [];
      try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []; } catch { rows = []; }
      for (const m of rows) {
        const id = m.webid ?? m.addr ?? m.ref;
        const at = [m.circleAddress, ...(m.circleAddresses ?? [])].filter(Boolean);
        if (!id || id === selfRefOf(c) || !at.length || at.some((a) => from.has(`${c} ${a}`))) continue;
        silent.set(id, silent.get(id) ?? m.displayName ?? m.handle ?? null);
        // …and in which circle: a held retire names them per circle (restoreHold.js `heldRetireAnswer`)
        if (inCircle) { if (!inCircle.has(c)) inCircle.set(c, new Map()); inCircle.get(c).set(id, silent.get(id)); }
      }
    }
    return silent;
  };
  // `everyCircle`: the restore's retire, before its re-key (restoreEpochSeek.js, "THE RETIRE'S SEEK")
  // `sought`: what this ceremony's searches found already (`pressSearches`)
  const seekMembersEpoch = async (heldCircles, root, { everyCircle = false, sought = null } = {}) => {
    if ((!everyCircle && held() !== true) || typeof root?.deriveAgentSeed !== 'function') return false;
    const byPersona = await circlesWithMembersByPersona({ circleIds: heldCircles, pidOf, selfRefOf, callSkill, everyCircle });
    let kept = false;
    for (const [pid, circles] of byPersona) {
      const rt = personas.get(pid);
      if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') continue;
      if (sought?.inVain.has(pid)) continue;
      if (sought?.found.has(pid)) { kept = true; continue; }
      const profileSeed = root.deriveAgentSeed(pid);
      const mine = new Set(circles);
      // the move is persona-wide: every circle of the persona speaks from the new epoch, a lifted one too (alone, founded)
      const moved = await circlesOfPersona(pid, circles);
      if (!epochSeeking.has(pid)) {
        const answers = [];
        const asker = memberAnswers.newSearch();   // one search, also over its rounds: a late answer to the first counts
        const seek = createRestoreEpochSeek({
          moveTo: (epoch) => standAt(rt, profileSeed, epoch, moved),
          // a fresh answer, not the hold's: a circle the hold counts answered must answer again, at an address asked from
          answeredAmong: async (epochs) => {
            let left = epochs.flatMap((epoch) => [...mine].map((circleId) => ({ circleId, epoch })));
            let highest = null; let everyone = true;
            while (left.length) {   // as many at once as the relay has places for; most often that is all of them
              const round = left.splice(0, otherEpochs.room([...mine]));
              const places = await otherEpochs.listenAt({ profileSeed, at: round });
              let found = null;
              try { found = await memberAnswers.answeredAt(round.map((p) => p.circleId), { epochOf: places.epochOf, ask: places.ask, asker }); } finally { await places.close(); }
              if (!found?.everyone) everyone = false;
              if (found) { highest = Math.max(highest ?? found.epoch, found.epoch); answers.push(...found.at); }
              if (found?.everyone && new Set(round.map((p) => p.circleId)).size === mine.size) break;   // nobody is left who may be further on
              if (highest === null) continue;
              // somebody answered: below them only a circle with a member still silent is asked on. That member may be
              // behind, and nothing is revoked there until they are found, also when the relay split the search
              const silentIn = new Map();
              await silentAmong([...mine], answers, silentIn);
              left = left.filter((p) => p.epoch > highest || silentIn.has(p.circleId));
            }
            return { epoch: highest, everyone: highest !== null && everyone };
          },
        });
        const reader = createEpochReader(profileSeed);
        const first = await liveEpochsOnRows(circles, reader);
        const above = await highestEpochOnRows(profileSeed, circles, reader);
        // asked again after those reads: another ceremony may have started this persona's seek meanwhile
        if (!epochSeeking.has(pid)) {
          const stood = rt.circleRoot.epoch;
          epochSeeking.set(pid, seek.seek(stood, { first, above, here: everyCircle })
            .then(async (r) => {
              if (r.found === null) return { ...r, answers };
              if (r.found !== stood) await rt.keepCircleRoot();
              // A retire asks for the whole history from the address a member admits: a lane nobody answered stays held
              // after it (a person's own chat lines too). Not while it searches: from a refused address each question
              // waits for a greeting that never comes, and the next address is then introduced behind those.
              if (everyCircle) for (const c of circles) Promise.resolve(askHistory(c)).catch(() => {});
              return { ...r, answers };
            })
            .finally(() => epochSeeking.delete(pid)));
        }
      }
      const { found, answers } = await epochSeeking.get(pid);
      if (sought) for (const [id, name] of await silentAmong(circles, answers, sought.silentIn)) sought.silent.set(id, name);
      if (found !== null) { kept = true; sought?.found.add(pid); sought?.behind.set(pid, answers.filter((a) => a.epoch < found)); } else sought?.inVain.add(pid);
    }
    return kept;
  };
  /**
   * NO MEMBER ANSWERED (`sought`), and the ceremony goes on (the pod lifted the hold): it speaks from the highest epoch this
   * self's own rows prove, live or retired, never from a lower one than where it stands. Not from the live ones alone: a
   * restored device announces the address it came back at, and its own row then shows that one live. A row is only a hint:
   * the phrase derives the address, so no row makes an epoch. Read here and not in the seek: the pod's rows can land after it.
   * @param {string[]} circleIds
   * @param {object} root
   * @param {{inVain: Set<string>}} sought
   * @returns {Promise<string[]>} the circles with another member where even that address is retired: nothing may be re-keyed
   */
  const standWhereRowsProve = async (circleIds, root, sought) => {
    const unproven = [];
    if (!sought.inVain.size) return unproven;
    const byPersona = await circlesWithMembersByPersona({ circleIds, pidOf, selfRefOf, callSkill, everyCircle: true });
    for (const [pid, circles] of byPersona) {
      const rt = personas.get(pid);
      if (!sought.inVain.has(pid) || !rt?.circleRoot) continue;
      const profileSeed = root.deriveAgentSeed(pid);
      const all = await circlesOfPersona(pid, circles);
      const proven = await highestEpochOnRows(profileSeed, all);
      if (proven > rt.circleRoot.epoch) {
        console.info(`[restore-epoch] no member answered: this device's own rows prove epoch ${proven} (it stood at ${rt.circleRoot.epoch})`);
        await standAt(rt, profileSeed, proven, all);
      }
      for (const c of circles) if (await ownAddressRetired(c)) unproven.push(c);
    }
    return unproven;
  };
  return {
    highestEpochOnRows,
    liveOwnAddresses,
    seekMembersEpoch,
    standWhereRowsProve,
    /** Whether a seek runs for this persona: its address may be about to move. */
    isSeeking: (pid) => epochSeeking.has(pid),
  };
}
