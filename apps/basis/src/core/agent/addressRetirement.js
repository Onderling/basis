/**
 * AN ADDRESS RETIRED: the statement (`address-revoke`, bound by the root's reveal) and the ban of the key behind it. In two
 * halves, because the root is on the device only while the phrase is typed: signing needs it, saying does not. A re-key
 * signs before it moves and may say it at a later start (owedRetirements.js).
 */
import { signCeremonyReveal, ceremonyRevealFacts } from '@onderling/core';
import { sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { heldNow } from '../../v2/sealHold.js';
import { keyEventsFromRail } from '../../v2/keyRail.js';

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
 */
export function createAddressRetirement({
  membershipEmit, profileIdOf, circleSelfRef, circleAddressFor, speakAsHeard, rereadCircleRoster,
  signsHere, spineOpen, queueOwnSpineAct, forwardKeyAct, banHere, keyRail, sealHold, loadSpineOutbox, spineOutbox,
}) {
  /** One address's retirement, signed by the root and not said: as the circle's own self (its persona's authority reveals,
   *  its persona's ref says it; the default's, by default). `upTo` is WHERE THE ADDRESS STOPPED (a re-key of the persona's
   *  own address): the hash of its last statement in its author chain, covered by the reveal. It then binds exactly that
   *  chain up to it, in any arrival order, and nothing after. */
  const signRetirement = ({ root, circleId, address, upTo = null }) => ({
    circleId, address, upTo,
    reveal: signCeremonyReveal(root.deriveProfileAuthority(profileIdOf(circleId)), {
      circleId, kind: 'address-revoke', subject: address, authorRef: circleSelfRef(circleId),
      facts: ceremonyRevealFacts({ kind: 'address-revoke', payload: upTo ? { upTo } : {} }),
    }),
  });
  /** …and said, with the ban of its key (`ban: false`: the statement only, while this device still presents the address).
   *  Needs no root. True when the statement went out. */
  const sayRetirement = async ({ circleId, address, reveal, upTo = null }, { ban = true } = {}) => {
    const emit = membershipEmit();
    if (typeof emit !== 'function') return false;
    const me = circleSelfRef(circleId);
    const stmt = await emit({
      kind: 'address-revoke', circleId, subject: address,
      payload: { by: me, reveal, ...(upTo ? { upTo } : {}) }, actor: me,
    }).catch(() => null);
    // its retirement has left (the fan is awaited): no member is spoken to from it again (speakAsHeard.js), nor is it heard
    if (stmt) { speakAsHeard.retired(circleId, address); rereadCircleRoster(circleId); }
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
  return { signRetirement, sayRetirement, retireAddresses, mayRetire };
}
