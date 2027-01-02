/**
 * AN ADDRESS RETIRED: the statement (`address-revoke`, bound by the root's reveal) and the ban of the key behind it. In two
 * halves, because the root is on the device only while the phrase is typed: signing needs it, saying does not. A re-key
 * signs before it moves and may say it at a later start (owedRetirements.js).
 */
import { signCeremonyReveal, ceremonyRevealFacts } from '@onderling/core';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { heldNow } from '../../v2/sealHold.js';
import { keyEventsFromRail } from '../../v2/keyRail.js';
import { reached } from './addressIntroductions.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How many of the old address's own statements, back from its end, are said again ahead of a kept retirement. */
export const END_AGAIN_MAX = param({ key: 'membership.retirementEndAgainMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 16 });

/**
 * @param {object} a
 * @param {() => Function|undefined} a.membershipEmit  the membership lane's emitter, once it stands
 * @param {(circleId: string) => string} a.profileIdOf     the persona a circle is kept as
 * @param {(circleId: string) => string} a.circleSelfRef   the member this device is there
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {{retired: Function}} a.speakAsHeard             which of this device's addresses each member admits
 * @param {(circleId: string) => void} a.rereadCircleRoster
 * @param {(circleId: string) => boolean} a.signsHere      this device is the one that signs there
 * @param {(circleId: string) => boolean} a.spineOpen      …and it has caught up
 * @param {Function} a.queueOwnSpineAct                    an act that waits until it has
 * @param {Function} a.forwardKeyAct                       an act handed to the device that signs
 * @param {(a: {groupId: string, publicKey: string, policy: string}) => Promise<any>|undefined} a.banHere  the ban, by this device
 * @param {() => object|null} a.keyRail
 * @param {{heldAbove: Function}} a.sealHold               no seal between a move and its rotation (sealHold.js)
 * @param {() => Promise<void>} a.loadSpineOutbox
 * @param {Map<string, object>} a.spineOutbox
 * @param {(circleId: string) => Array<{body: object}>} a.storedStatements  this device's membership lane
 * @param {(circleId: string, act: object) => Promise<object|null>} a.signOnLane  a statement signed by the present address, not written
 * @param {Function} a.callSkill                           the agent's waist
 * @param {{before: Function, after: Function}} [a.tellPresent]  the present address, said once more around the
 *   retirement of one this device no longer presents (addressIntroductions.js `aroundRetirement`)
 * @param {(circleId: string) => number|null} [a.keyVersionFor]  the person-key version this device's ceremony SAID in that
 *   circle (personKeyCeremony.js `versionSaidIn`), which a retirement signed now names; null: it names none
 */
export function createAddressRetirement({
  membershipEmit, profileIdOf, circleSelfRef, circleAddressFor, speakAsHeard, rereadCircleRoster,
  signsHere, spineOpen, queueOwnSpineAct, forwardKeyAct, banHere, keyRail, sealHold, loadSpineOutbox, spineOutbox, storedStatements, signOnLane, callSkill,
  tellPresent = { before: async () => false, after: async () => false },
  keyVersionFor = () => null,
}) {
  /** One address's retirement, signed by the root and not said: as the circle's own self (its persona's authority reveals,
   *  its persona's ref says it; the default's, by default). `upTo` is WHERE THE ADDRESS STOPPED (a re-key of the persona's
   *  own address): the hash of its last statement in its author chain, covered by the reveal. It then binds exactly that
   *  chain up to it, in any arrival order, and nothing after. */
  //  `keyVersion` is THE PERSON-KEY VERSION ITS CEREMONY ENDED AT, when this run's ceremony said one there: from its fold no
  //  word below it counts on the row (deriveRoster.js), so the rotation's effect comes with the retirement, whichever of
  //  the two a member folds first. Covered by the reveal.
  const signRetirement = ({ root, circleId, address, upTo = null, keyVersion = keyVersionFor(circleId) }) => {
    const kv = Number.isInteger(keyVersion) && keyVersion > 0 ? keyVersion : null;
    return {
      circleId, address, upTo, ...(kv ? { keyVersion: kv } : {}),
      reveal: signCeremonyReveal(root.deriveProfileAuthority(profileIdOf(circleId)), {
        circleId, kind: 'address-revoke', subject: address, authorRef: circleSelfRef(circleId),
        facts: ceremonyRevealFacts({ kind: 'address-revoke', payload: { ...(upTo ? { upTo } : {}), ...(kv ? { keyVersion: kv } : {}) } }),
      }),
    };
  };
  const payloadOf = ({ circleId, reveal, upTo = null, keyVersion = null }) => ({ by: circleSelfRef(circleId), reveal, ...(upTo ? { upTo } : {}), ...(keyVersion ? { keyVersion } : {}) });
  /** The whole statement of it, signed by the address this device presents NOW and not said: a start after the move sends
   *  this very one. Signed only then, it would be a first statement on the next address's chain, and another device of the
   *  person may have signed there since: a fork, and what that device did to others would count no more. `after`: the hash
   *  of the one it follows. Null when it could not be signed. */
  const signStatement = async (retirement, { after = null } = {}) => signOnLane(retirement.circleId, {
    kind: 'address-revoke', subject: retirement.address, payload: payloadOf(retirement), after,
  }).catch(() => null);
  /** …and said, with the ban of its key (`ban: false`: the statement only, while this device still presents the address).
   *  Needs no root. True when the statement went out. `asKept`: the statement signed at the introduction is said as
   *  it is, before the move or at a later start. After its move the re-key signs one more, anew: this device's first statement at the next address, by which a
   *  restored device sees that a lost one was there too (`ownAddressUsedElsewhere`). */
  const sayRetirement = async ({ circleId, address, reveal, upTo = null, keyVersion = null, statement = null }, { ban = true, asKept = false, withEnd = false } = {}) => {
    const emit = membershipEmit();
    if (typeof emit !== 'function') return false;
    // the present address once more, ahead of the retirement: a member that folds the retirement first knows no other
    await Promise.resolve(tellPresent.before(circleId, address)).catch(() => false);
    // …and, for one kept from a cut-off session (`withEnd`, a later start), what the old address signed up to its end
    if (withEnd) await sayEndAgain(circleId, address, upTo);
    const stmt = await emit({
      kind: 'address-revoke', circleId, subject: address,
      payload: payloadOf({ circleId, reveal, upTo, keyVersion }), actor: circleSelfRef(circleId), ...(asKept && statement ? { statement } : {}),
    }).catch(() => null);
    // its retirement has left (the fan is awaited): no member is spoken to from it again (speakAsHeard.js), nor is it heard
    if (stmt) {
      speakAsHeard.retired(circleId, address); rereadCircleRoster(circleId);
      // …and once as the present address, which a member that did fold it first asks back (not awaited)
      Promise.resolve(tellPresent.after(circleId, address)).catch(() => false);
    }
    if (!ban) return !!stmt;
    try {
      // the ban is a key-lane statement on the shared circle key: only the point writes it (handed the ADDRESS — public,
      // on the person's own row — never a key)
      if (signsHere(circleId) && !spineOpen(circleId)) await queueOwnSpineAct('key', { op: 'ban', circleId, address });
      else if (signsHere(circleId)) await banHere({ groupId: circleId, publicKey: sealingPublicKeyFromNetworkKey(address), policy: 'ban' });
      else await forwardKeyAct({ op: 'ban', circleId, address });
    } catch { /* sealing degrades gracefully — the statement above is the transport island-ing */ }
    return !!stmt;
  };
  /** One that stands on the lane here already, sent to the members once more: THE SAME STATEMENT, nothing signed. A start that
   *  signed it anew would put a first statement on the next address's chain, and another device of the person may have
   *  signed there since: that forks the address, and what the other device did to others would count no more. True when a
   *  member was reached. */
  const resend = async (circleId, statement) => reached(await callSkill('pinboard', 'broadcastCircleMembership', { groupId: circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now() }));
  // THE OLD ADDRESS'S OWN STATEMENTS UP TO ITS END, said once more AHEAD of a kept retirement: a member that folds the
  // retirement without them holds a cut it cannot walk (docs/decisions.md 2027-01-02). A cut-off session can leave more
  // than the end unsaid, so the chain back from it, as far as this device holds it (bounded), THE END FIRST and then its
  // parents going back: at a member already in the gap an arrival has no position, so only the end binds, then the one
  // the chain shows below it, and so on; oldest first, each would be refused until the one above it came.
  const sayEndAgain = async (circleId, address, upTo) => {
    if (typeof upTo !== 'string' || !upTo) return;
    const byHash = new Map(storedStatements(circleId).map((s) => [s?.body?.hash, s]));
    const chain = [];
    for (let at = upTo; at && chain.length < END_AGAIN_MAX; ) {
      const s = byHash.get(at);
      if (!s || s.body.author !== address) break;
      chain.push(s);
      at = s.body.parentHash ?? null;
    }
    for (const s of chain) await resend(circleId, s).catch(() => false);
  };
  const resendRetirement = async ({ circleId, address }) => {
    const statement = storedStatements(circleId).find((s) => s?.body?.kind === 'address-revoke' && s.body.subject === address);
    if (statement) await sayEndAgain(circleId, address, statement.body.payload?.upTo);
    return !!statement && resend(circleId, statement);
  };
  const retireAddresses = async ({ root, addressFor, circleIds, includeOwn = false, upToFor = null }) => {
    const revokedIn = [];
    for (const circleId of circleIds) {
      if (typeof membershipEmit() !== 'function') break;
      const address = addressFor(circleId);
      // Never retire the address this device presents — except at the one moment it is leaving it
      // (the self-enrol migration, which has already introduced the address it moves to).
      if (!address || (!includeOwn && address === circleAddressFor(circleId))) continue;
      const upTo = typeof upToFor === 'function' ? (upToFor(circleId) ?? null) : null;
      if (await sayRetirement(signRetirement({ root, circleId, address, upTo }))) revokedIn.push({ circleId, address });
    }
    return revokedIn;
  };
  /** May a kept retirement go there now: caught up, and the rotation past the address left is stored, or waits in the
   *  outbox for whoever signs it. */
  const mayRetire = async (circleId) => {
    if (!spineOpen(circleId)) return false;
    if (!keyRail() || !heldNow({ above: sealHold.heldAbove(circleId), events: await keyEventsFromRail(keyRail(), circleId) })) return true;
    await loadSpineOutbox();
    return [...spineOutbox.values()].some((e) => e.lane === 'key' && e.act?.op === 'rotate' && e.act?.circleId === circleId);
  };
  return { signRetirement, signStatement, sayRetirement, resendRetirement, retireAddresses, mayRetire };
}
