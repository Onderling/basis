/**
 * THE FULL-DEVICE RE-KEY. Every full device of a persona holds its circle root and presents its address, so a revoked
 * full device could still sign and open as the person: retiring the device's own derived addresses does not touch it.
 * The ceremony — root in hand — moves the persona to the next epoch: it introduces the new address in every circle
 * while the old one still binds, switches this device to the new root, rotates the group key past the old address,
 * and retires it. Spine acts like any other: on a point that has not caught up they wait; on a device that is not the
 * point they go to it. If the revoked device IS the point, the point moves here first.
 */
import { deriveCircleRoot } from '@onderling/core';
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
 * @param {{highestEpochOnRows: Function}} a.membersEpoch  the epochs the rows here prove (membersEpoch.js)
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
 * @param {Function} a.makeCircleRootProofs   the hand-over's proofs, not sent
 * @param {(pid: string) => Promise<string[]|null>} a.liveDevicesOf  the persona's other live devices
 */
export function createPersonaRekey({
  personas, pidOf, circleSelfRef, circleAddressFor, callSkill, signsHere, takePointFrom, membersEpoch, rootMove, speakAsHeard,
  introductions, moveCircleRootHeld, handOverCircleRoot, rotatePastLeft, keepWhatItOpens, retireLeft,
  owed, signRetirement, makeCircleRootProofs, liveDevicesOf,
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
    // ABOVE EVERY EPOCH EVER USED, not only above this device's own: a restored or long-away device may hold an older one,
    // and moving to an epoch a lost device already holds would re-key to a root it has. The phrase is in hand, so each
    // circle's row (live and retired addresses) is matched against the epochs up to the bound.
    const epoch = Math.max(rt.circleRoot.epoch, await membersEpoch.highestEpochOnRows(profileSeed, circles)) + 1;
    const seed = deriveCircleRoot(profileSeed, epoch);
    const before = Object.fromEntries(circles.map((c) => [c, circleAddressFor(c)]));
    // who is behind hears it from the address they answered at, before anything is sent to them from one they refuse
    const behind = answeredLower.filter((b) => circles.includes(b.circleId));
    const lower = addressesBehind(profileSeed, behind);
    if (behind.length) {
      try { await introduceWhereTheyAnswered({ profileSeed, seed, behind }); }
      catch (err) { console.warn(`[ceremony] the members who are behind were not told the next address: ${err?.message ?? err}`); }
    }
    // 1. INTRODUCE the next address while the old one still binds — the same announcement a new device's needs
    const introduced = [];
    const told = new Set();   // …where a member was reached, or it is on the lane: a kept retirement asks this
    for (const c of circles) {
      try {
        const said = await introduceNext(c, seed);
        if (said) introduced.push(c);
        if (said === 'told') told.add(c);
      } catch (err) { console.warn(`[ceremony] the next address was not introduced in ${c}: ${err?.message ?? err}`); }
    }
    // 2. SWITCH — this device moves to the next root before it signs anything more: what it signs from here on (the
    //    rotation past the old address, the retirement) is signed by the NEW address, which no member will ever retire.
    //    Signed by the old one, a member whose membership lane folds the retirement before its key lane verifies the
    //    rotation refuses the rotation as coming from a retired address (found by the re-key walk). The per-circle
    //    signing identities are re-installed here; the shells register the new addresses on the relays.
    //    What the old address could open is kept first (the history sidecar), so the person still reads the past.
    await keepWhatItOpens(circles);
    // held before the move: nothing is sealed in the persona's circles until the rotation past the old address is stored
    // WHAT ONLY THE ROOT CAN SIGN, SIGNED AND KEPT BEFORE THE MOVE: the app can close at any moment after it, and the next
    // start has no phrase. A vault that cannot be written does not stop a re-key: a lost phone is worse.
    const leaving = circles.flatMap((c) => [...new Set([before[c], ...(lower.get(c) ?? [])])].filter(Boolean).map((address) => ({ circleId: c, address })));
    const signLeaving = () => leaving.map((l) => ({ ...signRetirement({ root, ...l }), introduced: told.has(l.circleId) }));
    let kept = [];
    let handOverKept = null;
    const keep = async () => {
      try { await owed.keep(pid, { epoch, root: handOverKept, left: kept }); }
      catch (err) { console.warn(`[ceremony] what the re-key owes could not be kept; closed before its end, the old address is not retired: ${err?.message ?? err}`); }
    };
    try {
      kept = signLeaving();
      const to = await liveDevicesOf(pid);
      const proofs = to?.length ? makeCircleRootProofs({ root, profileId: pid, epoch, seed, circleIds: circles }) : null;
      if (proofs) handOverKept = { proofs, to };   // never the seed: the next address is on the members' rows already
    } catch (err) { console.warn(`[ceremony] what the re-key owes could not be signed ahead: ${err?.message ?? err}`); }
    await keep();
    let didMove = false;
    try { didMove = (await moveCircleRootHeld(pid, circles, () => rt.switchCircleRoot({ epoch, seed }))) === true; }
    finally { if (!didMove) await owed.notMoved(pid, epoch).catch(() => {}); }
    // the old address may have signed something while this was kept: its cut is where it stopped, not where it stood then
    if (didMove) {
      const cuts = new Map(kept.map((k) => [`${k.circleId}|${k.address}`, k.upTo]));
      try {
        const now = signLeaving();
        if (now.some((k) => cuts.get(`${k.circleId}|${k.address}`) !== k.upTo)) { kept = now; await keep(); }
      } catch { /* the cut kept before the move stands */ }
    }
    // a member that has not admitted the new address yet is spoken to from the one this device just left (speakAsHeard.js)
    for (const c of circles) { if (before[c]) speakAsHeard.moved(c, before[c]); }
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
    // 3. ROTATE past the old address, signed by the new one: the next version goes to the members and the address this
    //    device presents now (the new one), never to the old. On the key lane, as the point rotates for any act — a
    //    circle this point has not caught up in waits; on a device that is not the point, the point holds the next
    //    root first (handed over now), takes the new address as its own, and is asked to rotate.
    const rotated = [];
    let handOver = null;
    if (circles.some((c) => !signsHere(c))) handOver = await handOverCircleRoot({ root, profileId: pid, epoch, seed, circleIds: circles }).catch(() => ({ handed: 0 }));
    for (const c of introduced) {
      try {
        const done = await rotatePastLeft(c, [before[c], ...(lower.get(c) ?? [])]);
        if (done) rotated.push(done);
      } catch (err) { console.warn(`[ceremony] the key did not rotate past the old address in ${c}: ${err?.message ?? err}`); }
    }
    // 4. HAND the next root, with a proof for every circle it moved, to the surviving full devices (the revoked one's tombstone is already written).
    //    Before the retirement: a device of the person that stays stands at the old address until it holds the next root
    if (!handOver) handOver = await handOverCircleRoot({ root, profileId: pid, epoch, seed, circleIds: circles }).catch(() => ({ handed: 0 }));
    // 5. RETIRE the old address (root-revealed — the reveal is the authority, whichever key signs), in
    //    EVERY circle, also one whose introduction failed twice: the revoked device holds that address too, and an
    //    address it can speak from is worse than a member that has to learn this person's new one
    const retired = await retireLeft({ root, circleIds: circles, before });
    //    …and the lower addresses a member still admits: a lost phone can speak from those too, and that member heard of no
    //    retirement. Not one that is retired here already: its first retirement says where it stopped, and a second one
    //    could only let more of it stand; whoever missed that statement gets it from the lane.
    for (const [c, addresses] of lower) {
      let gone = new Set();
      try { gone = new Set((((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => m?.webid === circleSelfRef(c))?.retiredAddresses ?? []).map((x) => x?.address)); }
      catch { /* unread: it is retired again */ }
      for (const a of addresses) if (a !== before[c] && !gone.has(a)) retired.push(...await retireLeft({ root, circleIds: [c], before: { [c]: a } }));
    }
    if (didMove) await owed.ran(pid, { retired, rootHanded: !handOver?.unread && handOver?.handed === handOver?.to }).catch(() => {});
    // ANNOUNCED, not taken: what went out; whether a member took it is the next line crossing, not a field (sent is not admitted)
    return { ok: true, epoch, announced: introduced.length, rotated, retired: retired.length, handOver };
  };
}
