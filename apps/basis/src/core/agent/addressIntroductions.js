/**
 * THE INTRODUCTION OF A NEXT ADDRESS: a persona's circle root moves, and the members of each of its circles have to learn
 * the address it gives before they refuse the one it leaves. Said before the move by the address that still binds, and
 * tried once more after it where that failed. What moves the root is `circleRootHandOver.js`; what retires the old address
 * is the ceremony's.
 */
import { ownCircleAddressAnnouncement, deriveCircleAddress, signCircleLinkFromSeed, deriveCircleRoot, CIRCLE_ADDRESS_ANNOUNCE_KIND } from '@onderling/core';
import { liveAddressesOf } from '../../v2/catchUpTargets.js';

/** Written to a connection for at least one member, or nobody to tell. A message HELD for later counts as sent in the
 *  fan's own count, not here: it may never leave this device. */
export const reached = (fan) => !fan?.error && (fan?.attempted === 0 || (fan?.outcomes ?? []).some((o) => o?.outcome === 'written'));

/**
 * THE KEY OF THE ADDRESS THE PREVIOUS ROOT GIVES A CIRCLE, in place here: listened at and spoken from (its key registered),
 * after a restart too. A member who was away through the re-key knows only that one. Its key opens what is sealed to it
 * and signs the envelope of a hand-over from it (speakAsHeard.js); every statement is still signed by the current
 * per-circle identity. The shell's circle install runs `listenAtFormer`; an introduction from a left address asks
 * `holdLeft` first, since it can run before that install.
 * @param {object} a
 * @param {(circleId: string) => string|null} a.formerCircleAddressFor  the previous root's address there, when not the current
 * @param {(circleId: string) => Promise<object|null>} a.previousIdentityFor  that address's identity
 * @param {(address: string, identity: object, meta: {circleId: string}) => boolean} a.registerCircleSelf
 * @param {{moved: Function}} a.speakAsHeard
 * @param {(address: string) => boolean} a.holdsOwnAddress  this device holds the key of that own address now
 */
export function createLeftAddressKeys({ formerCircleAddressFor, previousIdentityFor, registerCircleSelf, speakAsHeard, holdsOwnAddress }) {
  const listenAtFormer = async (circleId) => {
    const former = formerCircleAddressFor(circleId);
    if (!former) return false;
    const identity = await previousIdentityFor(circleId);
    if (!identity || !registerCircleSelf(former, identity, { circleId })) return false;
    speakAsHeard.moved(circleId, former);
    return true;
  };
  /** Whether this device can speak from an address it left there, putting the previous root's key in place first. */
  const holdLeft = async (circleId, address) => holdsOwnAddress(address)
    || (formerCircleAddressFor(circleId) === address && await listenAtFormer(circleId).catch(() => false) && holdsOwnAddress(address));
  return { listenAtFormer, holdLeft };
}

/**
 * @param {object} a
 * @param {Map<string, object>} a.personas   each persona's running identity
 * @param {(circleId: string) => string} a.pidOf            the persona a circle is kept as
 * @param {(circleId: string) => string} a.circleSelfRef    the member this device is there
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {Function} a.callSkill             the agent's waist
 * @param {{installIn: Function, tell: Function}} a.rootMove  what follows a move (circleRootMove.js)
 * @param {{moved: Function, heard: Function}} a.speakAsHeard  which of this device's addresses each member admits
 * @param {(circleId: string) => object|null} a.currentAddressAnnouncement  the address presented now, with its proofs
 * @param {Function} a.memberProofFor        the person key's word for an address in a circle, or null
 * @param {Function} a.personKeyStatementFor the statement that made a version of the person key current, or null
 * @param {(circleId: string) => boolean} a.signsHere  this device is the one that signs there
 * @param {(circleId: string) => boolean} a.spineOpen  …and has caught up, so it may
 * @param {() => (Function|undefined)} a.membershipEmit  the membership lane's emit (built later than this, or not at all)
 * @param {(act: object) => Promise<string|null>} [a.sayByThePoint]  said by the device that signs, when it is another: the statement's hash (introducedByThePoint.js)
 * @param {() => {listenAt: Function, room: Function}} a.otherEpochs  speak as another epoch's address for a moment (otherEpochs.js)
 * @param {(circleId: string, address: string) => Promise<boolean>} a.holdLeft  puts the key of an address this device left in
 *   place where it can (the previous root's), and says whether it holds it now: only then can it speak from there
 * @param {(to: string, payload: object, opts: object) => Promise<any>} [a.send]  the agent's send to one member address
 *   (its send gate), for the one announcement that names the address it must speak as
 * @param {(address: string) => boolean} [a.holds]  whether this device holds the key of an address of ours
 */
export function createAddressIntroductions({
  personas, pidOf, circleSelfRef, circleAddressFor, callSkill, rootMove, speakAsHeard, currentAddressAnnouncement,
  memberProofFor, personKeyStatementFor, signsHere, spineOpen, membershipEmit, sayByThePoint = async () => null, otherEpochs, holdLeft,
  send = null, holds = () => true,
}) {
  /** The proven announcement of the address the next circle root gives in a circle, or null. */
  const nextAnnouncement = (c, seed) => ownCircleAddressAnnouncement({
    circleId: c, memberWebid: circleSelfRef(c),
    // the persona's ONE address moves: the new one is where members deliver from now on
    primary: true,
    circleAddressFor: (cid) => deriveCircleAddress(seed, cid),
    signCircleAddress: (cid, address, member) => signCircleLinkFromSeed(seed, cid, cid, address, member ?? circleSelfRef(cid)),
    memberProofFor: (c2, address) => memberProofFor(c2, address),
    personKeyStatementFor: (c2, version) => personKeyStatementFor(c2, version),
  });
  /**
   * TO WHO IS BEHIND, FROM WHERE THEY ANSWERED. A member who missed a re-key admits only the address from before it, and
   * refuses the one this device speaks from. Alone in a circle with this person, nobody else tells them. So the same
   * signed announcement goes to the very address that answered this press's search, as the address it answered at: the
   * member has shown that it admits that one. Never held for later. A member who holds a newer epoch is not moved by it:
   * their door refuses the older address, and the announcement names only the next one.
   * @param {object} a
   * @param {Uint8Array} a.profileSeed
   * @param {Uint8Array} a.seed   the next circle root
   * @param {Array<{circleId: string, epoch: number, from: string}>} a.behind  who answered at a lower epoch, and where
   * @returns {Promise<void>}
   */
  const introduceWhereTheyAnswered = async ({ profileSeed, seed, behind }) => {
    const left = [...new Map(behind.map((b) => [`${b.circleId} ${b.epoch}`, { circleId: b.circleId, epoch: b.epoch }])).values()];
    while (left.length) {
      const round = left.splice(0, otherEpochs().room([...new Set(left.map((p) => p.circleId))]));
      const places = await otherEpochs().listenAt({ profileSeed, at: round });
      try {
        await Promise.all(behind.filter((b) => round.some((p) => p.circleId === b.circleId && p.epoch === b.epoch)).map(async (b) => {
          try {
            const ann = nextAnnouncement(b.circleId, seed);
            if (!ann) throw new Error('the next address could not be proven');
            await places.say({ circleId: b.circleId, epoch: b.epoch, to: b.from, payload: {
              subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId: b.circleId, announcements: [ann], msgId: `behind:${ann.circleAddress}:${b.from}`,
            } });
          } catch (err) { console.warn(`[ceremony] a member who is behind was not told the next address in ${b.circleId}: ${err?.message ?? err}`); }
        }));
      } finally { await places.close(); }
    }
  };
  /** The addresses those lower epochs give, by circle: `Map<circleId, string[]>`. */
  const addressesBehind = (profileSeed, behind) => {
    const at = new Map();
    for (const { circleId, epoch } of behind) {
      const address = deriveCircleAddress(deriveCircleRoot(profileSeed, epoch), circleId);
      if (!(at.get(circleId) ?? []).includes(address)) at.set(circleId, [...(at.get(circleId) ?? []), address]);
    }
    return at;
  };
  /**
   * THE NEXT ADDRESS, said while the one being left still binds: live to the members, and on the lane where this device
   * signs. Throws when it could not be announced.
   * @param {string} c  the circle
   * @param {Uint8Array} seed  the next circle root
   * @returns {Promise<{told: boolean, hash: string|null}|false>} `told`: a member was reached, or it is on the lane (else it
   *   waits here); `hash`: the lane statement, where the address being left stops; false when the next address could not
   *   be proven, and nothing was said
   */
  const introduceNext = async (c, seed) => {
    const ann = nextAnnouncement(c, seed);
    if (!ann) return false;
    const live = reached(await callSkill('pinboard', 'broadcastCircleAddresses', { groupId: c, announcements: [ann] }));
    await callSkill('pinboard', 'recordCircleAddressAnnouncement', {
      groupId: c, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof,
      ...(ann.primary ? { primary: true } : {}),
      ...(typeof ann.memberProof === 'string' ? { memberProof: ann.memberProof } : {}),
    });
    // …and ON THE LANE, said by the address being left while it still binds (membership.address): the live
    // announce above is the fast path; a member that missed it (away, or its door not ready for the sender yet)
    // learns the next address from the membership catch-up, before or after this address's retirement folds.
    // The ceremony's retirement names where the old address stopped (`upTo`, bound by the reveal): at this statement. So it
    // is signed here where this device signs and has caught up, and by the device that signs otherwise, which answers with
    // its hash. Queued, or handed over with no answer, it would land after that cut: then the live announce is all there is.
    const act = {
      kind: 'address', circleId: c, subject: ann.memberWebid,
      payload: { address: ann.circleAddress, proof: ann.circleAddressProof, primary: true, ...(typeof ann.memberProof === 'string' ? { memberProof: ann.memberProof } : {}) }, actor: ann.memberWebid,
    };
    const byPoint = signsHere(c) ? null : await sayByThePoint(act).catch(() => null);
    const said = byPoint ? { body: { hash: byPoint } } : signsHere(c) && spineOpen(c) ? await membershipEmit()(act).catch((err) => { console.warn(`[ceremony] the next address was not said on the lane in ${c}: ${err?.message ?? err}`); return null; }) : null;
    if (!said) console.warn(`[ceremony] the next address in ${c} rides the live announce only`);
    return { told: live || !!said, hash: said?.body?.hash ?? null };
  };

  /**
   * THE INTRODUCTION TRIED AGAIN, before the rotation is: a circle whose introduction threw at the re-key moved with the
   * root all the same, so its members do not know the address the rotation would be signed from. Said from a left address
   * this device's own row does not show retired (a left address that was retired was introduced past, by whichever device
   * re-keyed). A bare row counts: a founder's own names no address at first. Live announce only: a lane statement is
   * signed by the new address, which no member admits yet. It throws when nothing went out, so the caller does not rotate
   * either.
   * WHETHER THE OWN ROW SHOWS THE PRESENT ADDRESS SAYS NOTHING HERE: that row is this device's own note, written by its boot
   * announce on a send nobody refused locally (circleAddressAnnounce.js: "our own row is NOT evidence that anyone else heard
   * us"), and that announce went out FROM the present address, which no member admits yet. Taken as "they know", the
   * rotation went out signed by an address every member refused, and a member heard it only by a later pull, or not at all
   * (the cut-off re-key walk: "the rotation reached Bea first", Bea and Cas refusing the next address for 30 s). Said again
   * when they already know, it changes nothing at a member.
   * NOT DONE HERE: the left address is not retired (owedRetirements.js does, once this says a member was reached).
   * @returns {Promise<boolean>} true when a member was reached; false when there was nothing to say, or it waits here.
   *   THROWS when it cannot be said (the present address could not be proven, the key of the address left is not here
   *   yet, or the announce failed): the caller neither rotates nor retires, and tries again later
   */
  const introduceLeftAgain = async (circleId, leftHere) => {
    const here = circleAddressFor(circleId);
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
    const live = (m) => [m?.circleAddress, ...(m?.circleAddresses ?? [])].filter(Boolean);
    const mine = rows.find((m) => m?.webid === circleSelfRef(circleId));
    const retired = new Set((mine?.retiredAddresses ?? []).map((x) => x?.address));
    const from = leftHere.filter((a) => !retired.has(a)).at(-1);
    if (!mine || !from || from === here) return false;
    return sayFromLeft(circleId, from, { rows, mine, live });
  };
  /** Said again from a left address the members still admit, whatever the own row shows: it is this device's own note, and
   *  is written when the introduction only waits here too. */
  const tellFromLeft = async (circleId, from) => {
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
    const mine = rows.find((m) => m?.webid === circleSelfRef(circleId));
    if (!mine) return false;
    return sayFromLeft(circleId, from, { rows, mine, live: (m) => [m?.circleAddress, ...(m?.circleAddresses ?? [])].filter(Boolean) });
  };
  const sayFromLeft = async (circleId, from, { rows, mine, live }) => {
    const ann = currentAddressAnnouncement(circleId);
    if (!ann) throw new Error('the address presented here could not be proven');
    await rootMove.installIn([circleId], { tag: 'ceremony', when: 'at the second introduction' });
    // FROM the left address, or not at all. After a restart its key is put in place by the shell's circle install, which
    // runs after the connect and behind the roster reads, while this runs at the connect and at the first lane answer.
    // Without that key every member was spoken to from the present address, which none admits: each refused it at its
    // door, while the send counted as written, and the left address could be retired as if they knew; then they refuse
    // both. It throws, as a failed announce does: then nothing is rotated from an address no member admits, nor retired,
    // and the next try (the connect, a lane answer) says it once the key is here.
    if (!(await holdLeft(circleId, from))) throw new Error('the key of the address left is not here yet');
    // every member admits the left address and no other, whether or not it wrote to this device since the start
    speakAsHeard.moved(circleId, from);
    for (const m of rows) { if (m !== mine) for (const a of live(m)) speakAsHeard.heard(circleId, a, from); }
    const said = await callSkill('pinboard', 'broadcastCircleAddresses', { groupId: circleId, announcements: [ann] });
    if (said?.error) throw new Error(`the next address was not announced: ${said.error}`);
    await callSkill('pinboard', 'recordCircleAddressAnnouncement', {
      groupId: circleId, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof,
      primary: true, ...(typeof ann.memberProof === 'string' ? { memberProof: ann.memberProof } : {}),
    });
    const epoch = personas.get(pidOf(circleId))?.circleRoot?.epoch;
    await rootMove.tell({ epoch, circleIds: [circleId] });
    return reached(said);
  };

  /**
   * THE PRESENT ADDRESS, SAID ONCE MORE AROUND THE RETIREMENT OF ONE THIS DEVICE NO LONGER PRESENTS. A member that folds
   * the retirement before it took the present address refuses the old one and knows no other, and this device may have
   * nothing more to say to it until its next start. Live announce only, to every member:
   *  - `before`: right before the retirement is said, through the circle's fan, so each member gets it from the address
   *    it is spoken to from (speakAsHeard.js): to a member still spoken to from the old address it travels as that
   *    address, ahead of the retirement (the hold keeps that order per peer and per address of ours);
   *  - `after`: when the retirement has left or another device of the person said it, AS THE PRESENT ADDRESS and no
   *    other (`requireSendAs`). Not as the address speakAsHeard picks: a member whose envelope to the old address
   *    lands after the retirement was said counts there as one that has not folded it and is spoken to as the old
   *    address again, while one that has folded it refuses that address, and the announcement with it. A member that
   *    admits the present address: no change. One that does not refuses a stranger and asks it back
   *    (restoredCircleAskBack.js), which brings the address with its proofs. A send that names its address is not held
   *    for a member that is away: that member gets the one before the retirement, held ahead of it.
   * EACH ONCE PER CIRCLE AND PRESENT ADDRESS in one run, not once per retired address: a device that takes in many past
   * retirements (a start, a catch-up) says its address once, not once for each. The mark is set only when a send
   * reached someone; one that reached nobody is tried again at the next retirement. Never the retirement's condition:
   * it fails in silence, and the retirement goes on.
   */
  const told = { before: new Set(), after: new Set() };   // `${circleId}|${present}`: said and reached someone, in this run
  const telling = new Set();                              // …and being said now
  const oncePerPresent = async (when, circleId, retired, say) => {
    const present = circleAddressFor(circleId);
    if (!present || present === retired) return false;   // it still stands there
    const id = `${circleId}|${present}`;
    // none before a retirement once one was said after another: the members have it as the present address already
    if (told[when].has(id) || told.after.has(id) || telling.has(`${when}|${id}`)) return false;
    telling.add(`${when}|${id}`);
    try {
      const reachedSomeone = (await say(circleId, present)) === true;
      if (reachedSomeone) told[when].add(id);
      return reachedSomeone;
    } catch { return false; } finally { telling.delete(`${when}|${id}`); }
  };
  /** Through the circle's fan: each member from the address it is spoken to from. True when it was written to one, or
   *  is held for one (the hold hands it on ahead of the retirement, which is what this one is for). */
  const tellByFan = async (circleId) => {
    const ann = currentAddressAnnouncement(circleId);
    if (!ann) return false;
    const fan = await callSkill('pinboard', 'broadcastCircleAddresses', { groupId: circleId, announcements: [ann] });
    return !fan?.error && (fan?.outcomes ?? []).some((o) => o?.outcome === 'written' || String(o?.outcome ?? '').startsWith('held'));
  };
  /**
   * To every live address of every other member, each AS THE PRESENT ADDRESS. True when one left. Not pinboard's
   * `broadcastCircleAddresses`: that fan sends through the agent's circle send, which picks the sender address per
   * member (speakAsHeard.js) and has no way to be told the one address a send must leave as. So this goes to the send
   * gate itself, over the same rows and the same live addresses a catch-up asks (`liveAddressesOf`).
   */
  const tellAsPresent = async (circleId, present) => {
    const ann = typeof send === 'function' ? currentAddressAnnouncement(circleId) : null;
    if (!ann) return false;
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
    const to = new Set(rows.filter((m) => m?.webid !== circleSelfRef(circleId)).flatMap(liveAddressesOf));
    const sent = await Promise.all([...to].map((address) => Promise.resolve(send(address, {
      subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, announcements: [ann], msgId: `present:${present}:${address}:${Date.now()}`, ts: Date.now(),
    }, { circleId, sendAs: present, requireSendAs: true, guarantee: 'now' })).then((r) => r?.delivered !== false && r?.held !== true, () => false)));
    return sent.some(Boolean);
  };
  const aroundRetirement = {
    before: (circleId, retired) => oncePerPresent('before', circleId, retired, tellByFan),
    after: (circleId, retired) => oncePerPresent('after', circleId, retired, tellAsPresent),
  };
  /**
   * THE PRESENT ADDRESS AGAIN TO ONE MEMBER, AS THE PRESENT ADDRESS, when that member is spoken to from an address this
   * device RETIRED (speakAsHeard.js `spokenFromRetired`): it wrote there after the retirement was said, which a request
   * of its own that crossed the retirement does as well. The agent's re-introduction goes out as that older address; a
   * member that has folded the retirement refuses whatever it says. The present one it refuses as a stranger's and
   * asks back (restoredCircleAskBack.js), and that brings it. Called where the agent introduces its current address
   * again (realAgent.js `introduceCurrentAgain`), so as often as that: at most once per interval per member. Not held
   * for a member that is away: its next envelope to the old address says it again.
   */
  const againAsPresent = async (circleId, to) => {
    const present = circleAddressFor(circleId);
    const ann = present && typeof send === 'function' && speakAsHeard.spokenFromRetired(circleId, to, present, holds) ? currentAddressAnnouncement(circleId) : null;
    if (!ann) return false;
    const r = await send(to, {
      subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, announcements: [ann], msgId: `present:${present}:${to}:${Date.now()}`, ts: Date.now(),
    }, { circleId, sendAs: present, requireSendAs: true, guarantee: 'now' });
    return r?.delivered !== false && r?.held !== true;
  };

  return { introduceNext, introduceLeftAgain, tellFromLeft, introduceWhereTheyAnswered, addressesBehind, aroundRetirement, againAsPresent };
}
