/**
 * THE PRESENT ADDRESS, SAID ONCE MORE AROUND A RETIREMENT (addressIntroductions.js `aroundRetirement`, called by
 * addressRetirement.js `sayRetirement` and by the agent when it folds a retirement another device of the person said).
 *
 * A member can fold the retirement of the address a device left before it took the address the device moved to: it then
 * refuses the old one and knows no other. So the present announcement goes out right before the retirement, as the address
 * each member still admits, and once after it, as the present address itself: that one a member who does not know it
 * refuses as a stranger's and asks back (restoredCircleAskBack.js), which brings the address with its proofs.
 */
import { describe, it, expect } from 'vitest';
import { createAddressIntroductions } from '../src/core/agent/addressIntroductions.js';
import { createAddressRetirement } from '../src/core/agent/addressRetirement.js';
import { createSpeakAsHeard } from '../src/v2/speakAsHeard.js';

const C = 'circle-1'; const OLD = 'old-address'; const NOW = 'now-address'; const BEA = 'bea-address'; const CAS = 'cas-address';

function setup({ present = NOW, announcement = true, away = { is: false } } = {}) {
  const log = [];   // what left this device, in order
  const speakAsHeard = createSpeakAsHeard();
  // both members answered the old address before the move, so they are still spoken to from it
  speakAsHeard.heard(C, BEA, OLD); speakAsHeard.heard(C, CAS, OLD); speakAsHeard.moved(C, OLD);
  const rows = [{ webid: 'me', circleAddress: present, retiredAddresses: [] }, { webid: 'bea', circleAddress: BEA }, { webid: 'cas', circleAddress: CAS }];
  const callSkill = async (_app, op, args) => {
    if (op === 'listGroupMembers') return { members: rows };
    if (op === 'broadcastCircleAddresses') {
      const outcomes = rows.filter((r) => r.webid !== 'me').map((r) => {
        log.push({ says: 'address', address: args.announcements[0].circleAddress, to: r.circleAddress, as: speakAsHeard.speakAs(args.groupId, r.circleAddress, present, () => true) });
        return { webid: r.webid, addr: r.circleAddress, outcome: away.is ? 'peer-unreachable' : 'written' };
      });
      return { sent: outcomes.length, attempted: outcomes.length, errors: [], outcomes };
    }
    throw new Error(`unexpected ${op}`);
  };
  // the agent's own send, with its rule for who speaks (realAgent.js sendCircleScoped): a send that names the one address
  // it may speak as leaves as that one; every other send as the address this member last wrote to
  const send = async (to, payload, o = {}) => {
    log.push({ says: 'address', address: payload.announcements[0].circleAddress, to, as: o.requireSendAs === true ? o.sendAs : speakAsHeard.speakAs(o.circleId, to, present, () => true) });
    return away.is ? { held: false, delivered: false, reason: 'peer-unreachable' } : { held: false, delivered: true };
  };
  const intros = createAddressIntroductions({
    personas: new Map(), pidOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => present, callSkill,
    rootMove: { installIn: async () => {}, tell: async () => {} }, speakAsHeard,
    currentAddressAnnouncement: () => (announcement ? { memberWebid: 'me', circleAddress: present, circleAddressProof: 'proof' } : null),
    memberProofFor: () => null, personKeyStatementFor: () => null, signsHere: () => true, spineOpen: () => true,
    membershipEmit: () => undefined, otherEpochs: () => ({ listenAt: async () => {}, room: () => 1 }), holdLeft: async () => true,
    send,
  });
  const retirement = createAddressRetirement({
    membershipEmit: () => async (act) => { log.push({ says: 'retirement', of: act.subject }); return { body: { kind: act.kind, subject: act.subject, hash: 'h1' } }; },
    profileIdOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => present, speakAsHeard, rereadCircleRoster: () => {},
    signsHere: () => false, spineOpen: () => true, queueOwnSpineAct: async () => {}, forwardKeyAct: async () => {}, banHere: async () => {},
    keyRail: () => null, sealHold: { heldAbove: () => null }, loadSpineOutbox: async () => {}, spineOutbox: new Map(),
    storedStatements: () => [], signOnLane: async () => null, callSkill,
    tellPresent: intros.aroundRetirement,
  });
  return { intros, retirement, log, speakAsHeard };
}
const settled = () => new Promise((res) => { setTimeout(res, 0); });

describe('the present address, said once more around the retirement of an address this device left', () => {
  it('goes out before the retirement as the address each member still admits, and once after it as the present address', async () => {
    const { retirement, log } = setup();
    expect(await retirement.sayRetirement({ circleId: C, address: OLD, reveal: 'reveal' }, { ban: false })).toBe(true);
    await settled();
    expect(log).toEqual([
      { says: 'address', address: NOW, to: BEA, as: OLD },
      { says: 'address', address: NOW, to: CAS, as: OLD },
      { says: 'retirement', of: OLD },
      { says: 'address', address: NOW, to: BEA, as: NOW },
      { says: 'address', address: NOW, to: CAS, as: NOW },
    ]);
  });

  it('a retirement said a second time (the kept one, then the one signed anew) says the address no more', async () => {
    const { retirement, log } = setup();
    await retirement.sayRetirement({ circleId: C, address: OLD, reveal: 'reveal' }, { ban: false });
    await settled();
    const first = log.length;
    await retirement.sayRetirement({ circleId: C, address: OLD, reveal: 'reveal' }, { ban: false });
    await settled();
    expect(log.slice(first)).toEqual([{ says: 'retirement', of: OLD }]);
  });

  it('after a retirement another device of the person said: once as the present address, and not again for the same one', async () => {
    const { intros, log, speakAsHeard } = setup();
    speakAsHeard.retired(C, OLD);   // as the agent does when it folds it
    expect(await intros.aroundRetirement.after(C, OLD)).toBe(true);
    expect(await intros.aroundRetirement.after(C, OLD), 'the same retirement landing again').toBe(false);
    expect(log).toEqual([{ says: 'address', address: NOW, to: BEA, as: NOW }, { says: 'address', address: NOW, to: CAS, as: NOW }]);
  });

  it('many past retirements taken in at once (a start, a catch-up) say the present address once, not once for each', async () => {
    const { intros, log } = setup();
    const said = await Promise.all(['old-1', 'old-2', 'old-3', 'old-4', 'old-5'].map((retired) => intros.aroundRetirement.after(C, retired)));
    expect(said.filter(Boolean), 'one of the five said it').toHaveLength(1);
    expect(await intros.aroundRetirement.after(C, 'old-6'), 'and a sixth, later, does not').toBe(false);
    expect(await intros.aroundRetirement.before(C, 'old-7'), 'nor one before a next retirement: the members have it as the present address').toBe(false);
    expect(log).toEqual([{ says: 'address', address: NOW, to: BEA, as: NOW }, { says: 'address', address: NOW, to: CAS, as: NOW }]);
  });

  it('a saying that reached nobody is not counted as said: the next retirement says it again', async () => {
    const away = { is: true };
    const { intros, log } = setup({ away });
    expect(await intros.aroundRetirement.before(C, OLD), 'the fan reached nobody').toBe(false);
    expect(await intros.aroundRetirement.after(C, OLD), 'no send left').toBe(false);
    const tried = log.length;
    away.is = false;
    expect(await intros.aroundRetirement.after(C, 'old-2')).toBe(true);
    expect(log.slice(tried)).toEqual([{ says: 'address', address: NOW, to: BEA, as: NOW }, { says: 'address', address: NOW, to: CAS, as: NOW }]);
    expect(await intros.aroundRetirement.after(C, 'old-3'), 'now it is said').toBe(false);
  });

  it('a member that writes to the old address after its retirement was said is still told as the present address', async () => {
    // speakAsHeard takes such a member as one that has not folded the retirement and speaks to it as the old address
    // again. One that HAS folded it refuses that address, and the announcement said as it would be lost with it.
    const { intros, log, speakAsHeard } = setup();
    speakAsHeard.retired(C, OLD);
    speakAsHeard.heard(C, BEA, OLD);   // her envelope to the old address lands after the retirement was said
    expect(speakAsHeard.speakAs(C, BEA, NOW, () => true), 'the scene: she is spoken to as the old address again').toBe(OLD);
    expect(await intros.aroundRetirement.after(C, OLD)).toBe(true);
    expect(log).toEqual([{ says: 'address', address: NOW, to: BEA, as: NOW }, { says: 'address', address: NOW, to: CAS, as: NOW }]);
  });

  it('to one member spoken to from a retired address, the present address is said again as the present address; to any other member not', async () => {
    const { intros, log, speakAsHeard } = setup();
    expect(await intros.againAsPresent(C, BEA), 'spoken to from the old address, which is not retired').toBe(false);
    speakAsHeard.retired(C, OLD);
    expect(await intros.againAsPresent(C, BEA), 'not heard since the retirement: she is spoken to as the present address already').toBe(false);
    speakAsHeard.heard(C, BEA, OLD);   // a request of hers that crossed the retirement
    expect(await intros.againAsPresent(C, BEA)).toBe(true);
    expect(await intros.againAsPresent(C, CAS)).toBe(false);
    expect(log).toEqual([{ says: 'address', address: NOW, to: BEA, as: NOW }]);
  });

  it('says nothing while this device still presents the retired address, nor when it has no announcement; the retirement goes on', async () => {
    const still = setup({ present: OLD });
    expect(await still.intros.aroundRetirement.before(C, OLD)).toBe(false);
    expect(await still.intros.aroundRetirement.after(C, OLD)).toBe(false);
    const none = setup({ announcement: false });
    expect(await none.retirement.sayRetirement({ circleId: C, address: OLD, reveal: 'reveal' }, { ban: false })).toBe(true);
    await settled();
    expect(none.log).toEqual([{ says: 'retirement', of: OLD }]);
  });

  it('a send that fails does not stop the retirement', async () => {
    const { log } = setup();
    const failing = createAddressRetirement({
      membershipEmit: () => async (act) => { log.push({ says: 'retirement', of: act.subject }); return { body: { hash: 'h1' } }; },
      profileIdOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => NOW, speakAsHeard: createSpeakAsHeard(), rereadCircleRoster: () => {},
      signsHere: () => false, spineOpen: () => true, queueOwnSpineAct: async () => {}, forwardKeyAct: async () => {}, banHere: async () => {},
      keyRail: () => null, sealHold: { heldAbove: () => null }, loadSpineOutbox: async () => {}, spineOutbox: new Map(),
      storedStatements: () => [], signOnLane: async () => null, callSkill: async () => ({}),
      tellPresent: { before: async () => { throw new Error('no member reachable'); }, after: async () => { throw new Error('no member reachable'); } },
    });
    expect(await failing.sayRetirement({ circleId: C, address: OLD, reveal: 'reveal' }, { ban: false })).toBe(true);
    await settled();
    expect(log).toEqual([{ says: 'retirement', of: OLD }]);
  });
});
