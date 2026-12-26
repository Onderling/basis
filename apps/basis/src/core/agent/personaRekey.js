/**
 * THE FULL-DEVICE RE-KEY. Every full device of a persona holds its circle root and presents its address, so a revoked
 * full device could still sign and open as the person: retiring the device's own derived addresses does not touch it.
 * The ceremony, root in hand, moves the persona to the next epoch. In every circle it introduces the new address while the
 * old one still binds; hands the person's other devices the next root; retires the old address; and only then switches
 * this device and rotates the group key past what it left. So the members know both facts before this device moves, and
 * a device that never starts again leaves no address a lost phone can speak from. The price: from the first
 * introduction this device has to finish the move (unfinishedMove.js), or the person needs the phrase again.
 * Spine acts like any other: on a point that has not caught up they wait; on a device that is not the
 * point they go to it. If the revoked device IS the point, the point moves here first.
 */
import { deriveCircleRoot, deriveCircleAddress } from '@onderling/core';
import { circleIdsFrom } from '../../v2/enrolForgets.js';

/**
 * @param {object} a
 * @param {Map<string, object>} a.personas   each persona's running identity
 * @param {(circleId: string) => string} a.pidOf  the persona a circle is kept as
 * @param {(circleId: string) => string} a.circleSelfRef  the member this device is there
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {Function} a.callSkill             the agent's waist
 * @param {(circleId: string) => boolean} a.signsHere  this device is the one that signs there
 * @param {(pid: string, lostDeviceId: string|null) => Promise<void>} a.takePointFrom  the one that signs moves here when it is the lost one
 * @param {(circleIds: string[]) => Promise<string[]>} [a.caughtUp]  waits, bounded, until this device may sign in them; the ones where it may not yet (caughtUpBeforeRekey.js)
 * @param {{highestEpochOnRows: Function, liveOwnAddresses: Function}} a.membersEpoch  what the rows here prove (membersEpoch.js)
 * @param {{installIn: Function, tell: Function}} a.rootMove  what follows a move (circleRootMove.js)
 * @param {{moved: Function}} a.speakAsHeard  which of this device's addresses each member admits
 * @param {{introduceNext: Function, introduceLeftAgain: Function, introduceWhereTheyAnswered: Function, addressesBehind: Function}} a.introductions  (addressIntroductions.js)
 * @param {Function} a.moveCircleRootHeld    the switch to the next root, with the circles held (circleRootHandOver.js)
 * @param {Function} a.handOverCircleRoot    …and its hand-over to the person's other full devices
 * @param {Function} a.rotatePastLeft        the group key rotated past the addresses left, by whoever signs there
 * @param {(circleIds: string[]) => Promise<void>} a.keepWhatItOpens  what the address being left can open, kept
 * @param {(a: {root: object, circleIds: string[], before: Record<string, string>}) => Promise<Array<object>>} a.retireLeft
 *   the addresses left, retired by the root's reveal, each up to its last statement
 * @param {object} a.owed                    what is owed when the app closes in the re-key (owedRetirements.js)
 * @param {(a: {root: object, circleId: string, address: string}) => object} a.signRetirement  one retirement, signed, not said
 * @param {(circleIds: string[]) => () => void} [a.holdActs]  the person's other acts there wait until it is called (actsWaitForMove.js)
 * @param {(retirement: object, o: {after: string|null}) => Promise<object|null>} a.signStatement  …its whole lane statement, by the present address
 * @param {(kept: object, o?: {ban?: boolean}) => Promise<boolean>} a.sayRetirement  …and said, with the ban of its key unless `ban` is false
 * @param {Function} a.makeCircleRootProofs   the hand-over's proofs, not sent
 * @param {(pid: string) => Promise<string[]|null>} a.liveDevicesOf  the persona's other live devices
 */
export function createPersonaRekey({
  personas, pidOf, circleSelfRef, circleAddressFor, callSkill, signsHere, takePointFrom, caughtUp = async () => [], membersEpoch, rootMove, speakAsHeard,
  introductions, moveCircleRootHeld, handOverCircleRoot, rotatePastLeft, keepWhatItOpens, retireLeft,
  owed, signRetirement, signStatement, holdActs = () => () => {}, sayRetirement, makeCircleRootProofs, liveDevicesOf,
}) {
  const { introduceNext, introduceLeftAgain, introduceWhereTheyAnswered, addressesBehind } = introductions;
  // `behind`: the members who answered this press's search at a lower epoch than the one this device went to
  return async function rekeyPersona({ root, pid, circleIds, revokedDeviceId = null, behind: answeredLower = [] }) {
    const rt = personas.get(pid);
    if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') return { ok: false, reason: 'no-circle-root' };
    // A REVOKED POINT signs nothing of the re-key: the point moves here first (and catches up before it signs, as any).
    // Otherwise the point stays where it is — it holds the circle's key producer — and is handed the next root below.
    await takePointFrom(pid, revokedDeviceId);
    const profileSeed = root.deriveAgentSeed(pid);
    // EVERY CIRCLE THE ROOT MOVES, not only the ones the caller names: the switch below takes them all along
    let mineHere = [];
    try { mineHere = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})); }
    catch (err) { console.warn(`[ceremony] the circles of ${pid} could not be listed for the re-key: ${err?.message ?? err}`); }
    const circles = [...new Set([...circleIds, ...mineHere])].filter((c) => typeof c === 'string' && c && pidOf(c) === pid);
    // where it just took over the signing it catches up first, or the old address could not be retired before the move
    const behindStill = await caughtUp(circles);
    if (behindStill.length) console.warn(`[ceremony] not caught up in ${behindStill.length} circle(s) in time: the old address is retired there once it is`);
    // ABOVE EVERY EPOCH EVER USED, not only above this device's own: a restored or long-away device may hold an older one,
    // and moving to an epoch a lost device already holds would re-key to a root it has. The phrase is in hand, so each
    // circle's row (live and retired addresses) is matched against the epochs up to the bound.
    const epoch = Math.max(rt.circleRoot.epoch, await membersEpoch.highestEpochOnRows(profileSeed, circles)) + 1;
    const seed = deriveCircleRoot(profileSeed, epoch);
    const before = Object.fromEntries(circles.map((c) => [c, circleAddressFor(c)]));
    // who is behind hears it from the address they answered at, before anything is sent to them from one they refuse
    const behind = answeredLower.filter((b) => circles.includes(b.circleId));
    const lower = addressesBehind(profileSeed, behind);
    // EVERY OTHER ADDRESS THE PHRASE DERIVES THAT STILL STANDS ON THE OWN ROW is left too: one above the present was introduced
    // by a re-key that never moved, and the device that keeps its root may be the lost one. Only the phrase's own: a device
    // of this person that holds no circle root has addresses of its own there, and stays.
    for (const [c, addresses] of await membersEpoch.liveOwnAddresses(profileSeed, circles)) {
      const more = addresses.filter((a) => a !== before[c] && a !== deriveCircleAddress(seed, c) && !(lower.get(c) ?? []).includes(a));
      if (more.length) lower.set(c, [...(lower.get(c) ?? []), ...more]);
    }
    const retiredOnRow = async (c) => {
      try { return new Set((((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => m?.webid === circleSelfRef(c))?.retiredAddresses ?? []).map((x) => x?.address)); }
      catch { return new Set(); /* unread: it is retired again */ }
    };
    // 1. KEPT BEFORE ANYBODY HEARS OF THE NEXT ADDRESS: the app can close at any moment from here on, and the next start has no
    //    phrase. What only the root can sign (the retirements, the hand-over's proofs), and the next root itself in the
    //    device's sealed slot, so that a start can finish the move (unfinishedMove.js). A vault that cannot be written does
    //    not stop a re-key, a lost phone is worse; but then nothing is retired before the move.
    const leaving = [];
    for (const c of circles) {
      const gone = lower.get(c)?.length ? await retiredOnRow(c) : new Set();
      for (const address of new Set([before[c], ...(lower.get(c) ?? []).filter((a) => !gone.has(a))])) if (address) leaving.push({ circleId: c, address });
    }
    const introduced = [];
    const told = new Set();   // …where a member was reached, or it is on the lane: a kept retirement asks this
    // …but not where this device has not caught up: the person key that proves the next address waits there too, so a member
    // refuses the address however often it is said. Said again from the address left once it has (owedRetirements.js)
    const signLeaving = (more = {}) => leaving.map((l) => ({ ...signRetirement({ root, ...l }), introduced: told.has(l.circleId) && !behindStill.includes(l.circleId), ...more }));
    let kept = [];
    let handOverKept = null;
    const keep = async (next) => {
      try { await owed.keep(pid, { epoch, root: handOverKept, left: next }); kept = next; return true; }
      catch (err) { console.warn(`[ceremony] what the re-key owes could not be kept; closed before its end, the old address is not retired: ${err?.message ?? err}`); return false; }
    };
    const early = () => kept.filter((k) => k.early);
    const goesEarly = (c) => kept.some((k) => k.early && k.circleId === c);
    let keptNext = false;
    let didMove = false;
    let letActsGo = () => {};
    let handOver = null;
    const handOverNow = () => handOverCircleRoot({ root, profileId: pid, epoch, seed, circleIds: circles }).catch(() => ({ handed: 0 }));
    try {
      try {
        const to = await liveDevicesOf(pid);
        const proofs = to?.length ? makeCircleRootProofs({ root, profileId: pid, epoch, seed, circleIds: circles }) : null;
        if (proofs) handOverKept = { proofs, to };   // never the seed: that has one place, the slot
        // `ahead`: signed before its introduction, so its cut would refuse that introduction (owedRetirements.js)
        if (await keep(signLeaving({ ahead: true }))) keptNext = (await rt.keepNextRoot({ epoch, seed })) === true;
      } catch (err) { console.warn(`[ceremony] what the re-key owes could not be signed or kept ahead: ${err?.message ?? err}`); }
      if (behind.length) {
        try { await introduceWhereTheyAnswered({ profileSeed, seed, behind }); }
        catch (err) { console.warn(`[ceremony] the members who are behind were not told the next address: ${err?.message ?? err}`); }
      }
      // 2. INTRODUCE the next address while the old one still binds, in every circle. Where that is a statement on the lane,
      //    the old address stops AT it: its retirement is signed again with that cut, and takes the kept one's place in one
      //    write. Never two cuts for one address: what the first leaves out would be refused.
      //    From here the person's own acts there wait for the move: past its introduction the old address says nothing more.
      letActsGo = holdActs(circles);
      for (const c of circles) {
        try {
          const said = await introduceNext(c, seed);
          if (!said) continue;
          introduced.push(c);
          if (said.told) told.add(c);
          if (!said.hash || !keptNext || !before[c]) continue;
          const cut = signRetirement({ root, circleId: c, address: before[c], upTo: said.hash });
          // …the whole statement, by the address being left, while this device still has its key: now or at a later
          // start, it is this one that is said. One after the other: two off one parent would be a fork.
          const next = []; let after = said.hash;
          for (const { ahead, ...k } of kept) {
            if (k.circleId !== c) { next.push({ ...k, ...(ahead ? { ahead } : {}) }); continue; }
            const mine = { ...k, ...(k.address === before[c] ? cut : {}), introduced: true, early: true };
            // where another device signs, the retirement is handed to it: nothing of this device's own on that chain
            const statement = signsHere(c) ? await signStatement(mine, { after }) : null;
            next.push({ ...mine, ...(statement ? { statement } : {}) });
            after = statement?.body?.hash ?? after;
          }
          await keep(next);
        } catch (err) { console.warn(`[ceremony] the next address was not introduced in ${c}: ${err?.message ?? err}`); }
      }
      // …the others stop where they stand now
      if (!kept.length || kept.some((k) => !k.early)) {
        try { await keep([...early(), ...signLeaving().filter((k) => !goesEarly(k.circleId))]); }
        catch (err) { console.warn(`[ceremony] what the re-key owes could not be signed ahead: ${err?.message ?? err}`); }
      }
      // what the old address could open is kept (the history sidecar), so the person still reads the past
      await keepWhatItOpens(circles);
      // 3. HAND the next root to the person's other full devices (the revoked one's tombstone is already written): they stand
      //    at the address that is retired next, so before the FIRST retirement, whichever circle that is in
      if (keptNext) handOver = await handOverNow();
      // 4. RETIRE the old address, said by itself right behind its introduction (the root's reveal is the authority,
      //    whichever key signs): from here on nothing the members need hangs on this device coming back. The statement
      //    only: a ban is a rotation, and the next address holds no key yet. FROM THE FIRST OF THESE THE NEXT ROOT ALONE IS
      //    THE PERSON, in every circle: whoever opens the slot speaks and reads as them.
      for (const k of early()) {
        try { await sayRetirement(k, { ban: false, asKept: true }); }
        catch (err) { console.warn(`[ceremony] the old address was not retired before the move in ${k.circleId}: ${err?.message ?? err}`); }
      }
      // 5. SWITCH: this device moves to the next root before it signs anything more: what it signs from here on is signed by
      //    the NEW address, which no member will ever retire. Signed by the old one, a member whose membership lane folds the
      //    retirement before its key lane verifies the rotation refuses it (found by the re-key walk). Held before the move:
      //    nothing is sealed in the persona's circles until the rotation past the old address is stored.
      didMove = (await moveCircleRootHeld(pid, circles, () => rt.switchCircleRoot({ epoch, seed }))) === true;
    } finally {
      letActsGo();
      // with the next root kept a later try finishes the move, and needs all of it; without it there was no such move
      if (!didMove) { if (keptNext) owed.interrupted(pid); else await owed.notMoved(pid, epoch).catch(() => {}); }
    }
    // the old address may have signed something while this was kept: its cut is where it stopped, not where it stood then.
    // Not where the retirement went out already.
    if (didMove && kept.some((k) => !k.early)) {
      const cuts = new Map(kept.map((k) => [`${k.circleId}|${k.address}`, k.upTo]));
      try {
        const now = signLeaving().filter((k) => !goesEarly(k.circleId));
        if (now.some((k) => cuts.get(`${k.circleId}|${k.address}`) !== k.upTo)) await keep([...early(), ...now]);
      } catch { /* the cut kept before the move stands */ }
    }
    // a member that has not admitted the new address yet is spoken to from the one this device just left (speakAsHeard.js)
    for (const c of circles) { if (before[c]) speakAsHeard.moved(c, before[c]); }
    // The per-circle signing identities are installed again; the shells register the new addresses on the relays.
    await rootMove.installIn(circles, { tag: 'ceremony', when: 'after the re-key' });
    await rootMove.tell({ epoch, circleIds: circles });
    // THE SECOND TRY of an introduction that threw, from the address just left: the last moment for it, because the
    // retirement below takes that address from every member (a later try has none they admit)
    for (const c of circles) {
      if (introduced.includes(c) || !before[c]) continue;
      // nothing to say (its own row carries the new address by now: announced meanwhile) counts as introduced too
      try { if (await introduceLeftAgain(c, [before[c]])) await owed.introduced(c); introduced.push(c); }
      catch (err) { console.warn(`[ceremony] the next address was not introduced in ${c} at the second try either: ${err?.message ?? err}`); }
    }
    // 6. ROTATE past the old address, signed by the new one: the next version goes to the members and the address this
    //    device presents now (the new one), never to the old. On the key lane, as the point rotates for any act: a
    //    circle this point has not caught up in waits; on a device that is not the point, the point holds the next
    //    root first (handed over by now), takes the new address as its own, and is asked to rotate.
    const rotated = [];
    if (!handOver && circles.some((c) => !signsHere(c))) handOver = await handOverNow();
    for (const c of introduced) {
      try {
        const done = await rotatePastLeft(c, [before[c], ...(lower.get(c) ?? [])]);
        if (done) rotated.push(done);
      } catch (err) { console.warn(`[ceremony] the key did not rotate past the old address in ${c}: ${err?.message ?? err}`); }
    }
    if (!handOver) handOver = await handOverNow();
    // 7. RETIRE, by the new address and with the ban. Where it went out already, the very same reveal again: a member that
    //    refused the first envelope still gets it. Elsewhere for the first time, in EVERY circle, also one whose introduction
    //    failed twice: the revoked device holds that address too, and an address it can speak from is worse than a member
    //    that has to learn this person's new one
    const retired = [];
    for (const k of early()) if (await sayRetirement(k)) retired.push({ circleId: k.circleId, address: k.address });
    //    Not where this device has not caught up: it is kept, and goes after the next address was said again there
    const later = circles.filter((c) => !goesEarly(c) && !(behindStill.includes(c) && kept.some((k) => k.circleId === c)));
    if (later.length) retired.push(...await retireLeft({ root, circleIds: later, before }));
    //    …and the other addresses a member still admits: a lost phone can speak from those too. Not one that is retired
    //    here already: its first retirement says where it stopped; whoever missed that statement gets it from the lane.
    for (const c of later) {
      if (!lower.get(c)?.length) continue;
      const gone = await retiredOnRow(c);
      for (const a of lower.get(c)) if (a !== before[c] && !gone.has(a)) retired.push(...await retireLeft({ root, circleIds: [c], before: { [c]: a } }));
    }
    if (didMove) await owed.ran(pid, { retired, rootHanded: !handOver?.unread && handOver?.handed === handOver?.to }).catch(() => {});
    // ANNOUNCED, not taken: what went out; whether a member took it is the next line crossing, not a field (sent is not admitted)
    return { ok: true, epoch, announced: introduced.length, rotated, retired: retired.length, handOver, ...(behindStill.length ? { behindIn: behindStill } : {}) };
  };
}
