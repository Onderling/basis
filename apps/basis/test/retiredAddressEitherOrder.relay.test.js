/**
 * A MEMBER WHO FOLDS A RETIREMENT BEFORE WHAT THE OLD ADDRESS STILL CARRIED ENDS WHERE THE OTHER ORDER ENDS.
 *
 * A re-key says the next address, rotates the circle's key and retires the address it leaves. A re-key cut off right
 * after its move does that at the next start, and says all of it to a member as the OLD address, the one that member
 * admits: the rotation too, which the next address signed. A member that folds the retirement before those envelopes
 * refuses them at its door, and nothing of a refused envelope is kept. In a circle of two only the person's own device
 * holds what the member then lacks, and that device has said all it had to say.
 *
 * Two cases, each in both orders, in a circle of two over a relay (the agents' own receive path, which a bus skips).
 * The relay keeps what A sends B after the restart and hands it on later, through B's own door:
 *   X  B already holds the next address; only the rotation is missing;
 *   Y  B holds no live address for A.
 * Each asserts the END STATE: B's row of A shows the next address, and B holds the rotation's key.
 *
 * What brings it, where the retirement came first:
 *   X  B's door refuses the old address as one its member retired, and that refusal pulls the circle's lanes from A's
 *      live address (catchUpAfterRefusal.js `refusedRetired`); the rotation comes back from the next address, which B
 *      holds. Before that pull this case ended without the rotation: no key is gained after such a refusal, so
 *      nothing asked again.
 *   Y  A also speaks as its next address after the start. B refuses that one as a stranger's and asks it back
 *      (restoredCircleAskBack.js); the answer brings the address, the roster gains a key, and the pull after a refusal
 *      brings the rotation. A says its present address once more around the retirement so that this does not wait for
 *      A to have something else to say (addressIntroductions.js `aroundRetirement`).
 *
 * And each with A REQUEST OF B'S THAT CROSSED THE RETIREMENT: B writes to the address it holds for A after A said the
 * retirement and before B folds it. In Y that is the old address, so A takes B for a member that has not folded the
 * retirement and speaks to it as the old address again, its answer to B's ask-back included: B admits that answer only
 * from the address it asked, and never learned the next one. An ask-back is answered as the address it arrived at
 * (governanceCatchUp.js), and A introduces its present address again as that address too.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { openSealed, newPod } from './support/restoredOwner.js';
import { onAnnouncementBuilt } from './support/watchAnnouncement.js';
import { ownAnnouncementFor, CIRCLE_ADDRESS_ANNOUNCE_KIND } from '../src/v2/circleAddressAnnounce.js';
import { MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { senderIsMemberOf } from '../src/v2/circleMediaFan.js';
import { serveMembersOnly } from '../src/v2/circleLanes.js';

const log = () => new EventLog({ initial: [], muted: [] });
const live = (row) => [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);

/**
 * A and B in a circle of two. A's re-key is cut off right after its address moved, before B heard of the next address.
 * A starts again; what it then sends B waits at the relay until the case hands it on.
 * @param {{ third?: boolean }} [o]  third: Cas joins too, and A makes Cas an admin from the address it then leaves (an act
 *   of that address that B's roster stands on)
 */
async function cutOffInACircleOfTwo({ third = false } = {}) {
  const relay = await startJourneyRelay(); const nodes = [];
  const close = async () => { await teardown(...nodes).catch(() => {}); await relay.close?.(); };
  try {
    const disk = fs.mkdtempSync(path.join(os.tmpdir(), 'retired-order-'));
    const stays = {
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      pinboardPersistDb: { path: path.join(disk, 'pinboard-state.json') }, householdPersistDb: { path: path.join(disk, 'household-state.json') },
    };
    let throwing = false; let thrown = 0; let A = null; let G = null; let old = null;
    A = await bootRealAgentNode('A', { agentOpts: { ...stays, allowAddressFallback: () => {
      if (throwing && A?.agent.circleAddressFor(G) === old) { thrown += 1; throw new Error('the introduction did not go out'); }
      return false;
    } } }); nodes.push(A);
    const B = await bootRealAgentNode('B', { agentOpts: { deviceLog: log() } }); nodes.push(B);
    const C = third ? await bootRealAgentNode('C', { agentOpts: { deviceLog: log() } }) : null; if (C) nodes.push(C);
    await connectNodesOverRelay(C ? [A, B, C] : [A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Twee', handle: 'bea' });
    if (C) { await joinExistingCircle(A, C, { groupId: G, handle: 'cas' }); await bindCircleAddresses([A, B, C], G); }
    const vault = new VaultMemory();
    await openSealed(A, G, { vault, pod: newPod() });
    expect(await until(() => (B.keyEventStore.list(G).length ? true : null), { timeout: 15_000, step: 50 }), 'B holds the circle\'s first key').toBe(true);
    const rowOfA = async (node = B) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G }))?.members ?? []).find((m) => m.webid === A.pubKey) ?? null;
    const retiredAt = async (node) => ((await rowOfA(node))?.retiredAddresses ?? []).some((r) => (r?.address ?? r) === old);
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    // the first ceremony on a root-custody device cuts it over; B takes that while present
    const first = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-0', circleIds: [G] });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    old = A.agent.circleAddressFor(G);
    expect(await until(async () => (live(await rowOfA()).includes(old) ? true : null), { timeout: 20_000, step: 100 }), 'B knows the address A stands at').toBe(true);
    const roleAtB = async (who) => ((await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G }))?.members ?? []).find((m) => m.webid === who.pubKey)?.role ?? null;
    if (C) {
      // A makes Cas an admin FROM the address it is about to leave: B's roster stands on that act of the old address
      expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: C.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
      expect(await until(async () => ((await roleAtB(C)) === 'admin' ? true : null), { timeout: 20_000, step: 100 }), 'B holds Cas as an admin').toBe(true);
    }

    // CUT OFF: the introduction of the next address throws, the address moves, and the app closes
    const unhook = onAnnouncementBuilt(A, G, () => { throwing = true; });
    let cut; const moved = new Promise((res) => { cut = res; });
    A.agent.onCircleRootMoved(() => { cut(true); return new Promise(() => {}); });
    A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-1', circleIds: [G] }).catch(() => {});
    expect(await Promise.race([moved, new Promise((res) => { setTimeout(() => res(false), 60_000); })]), 'the address moved').toBe(true);
    unhook(); throwing = false;
    const now = A.agent.circleAddressFor(G);
    expect(now).not.toBe(old);
    expect(thrown, 'the introduction never threw').toBeGreaterThan(0);
    expect(live(await rowOfA()), 'B does not know the next address').not.toContain(now);
    expect(await retiredAt(B), 'retired while B was never told the next address').toBe(false);
    await teardown(A);

    // the next start, on the same storage; what A's two addresses send B from here waits at the relay
    const toB = relay.meddle();
    toB.set('hold', { sentBy: [old, now], sentTo: [B.agent.circleAddressFor(G), B.pubKey] });
    const again = await bootRealAgentNode('A-again', { agentOpts: stays }); nodes.push(again);
    expect(again.agent.circleAddressFor(G), 'A stands where it moved to').toBe(now);
    await again.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => again._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([again], G);
    await openSealed(again, G, { vault, pod: newPod() });
    again.pullLanes?.(G);
    // A does what the cut-off re-key still owed (the introduction again, the rotation, the retirement), unanswered
    const rotated = () => again.keyEventStore.list(G).filter((e) => e.version > 1).map((e) => e.keyId);
    expect(await until(async () => (rotated().length && (await retiredAt(again)) ? true : null), { timeout: 90_000, step: 250 }), 'A rotated and retired the address it left').toBe(true);
    // …and has said it: nothing more joins what the relay keeps for B
    let kept = -1;
    await until(() => { const n = toB.counts().held; const still = n === kept; kept = n; return still ? true : null; }, { timeout: 20_000, step: 2_000 });
    const retirement = (again.agent.membershipRail.storedStatements(G) ?? []).find((st) => st?.body?.kind === 'address-revoke' && st.body.subject === old);
    expect(retirement, 'A holds the retirement it said').toBeTruthy();

    /** B takes A's present announcement, as one that reached it while the old address was still admitted. */
    const announceNext = async () => {
      const ann = ownAnnouncementFor({ agent: again.agent, circleId: G, primary: true });
      await B._routerRef.fn({ from: old, payload: { subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId: G, announcements: [ann], msgId: `early:${now}` } });
      expect(await until(async () => (live(await rowOfA()).includes(now) ? true : null), { timeout: 15_000, step: 100 }), 'B took the next address').toBe(true);
    };
    /** B folds the retirement, as one that reached it ahead of everything else, and its door reads the roster again. */
    const retireFirst = async () => {
      await B._routerRef.fn({ from: old, payload: { subtype: MEMBERSHIP_BROADCAST, circleId: G, event: retirement } });
      expect(await until(async () => ((await retiredAt(B)) ? true : null), { timeout: 15_000, step: 100 }), 'B folded the retirement').toBe(true);
      expect(await until(async () => ((await B.agent.mayServeCircle(old, G)) ? null : true), { timeout: 15_000, step: 50 }), 'B\'s door no longer admits the old address').toBe(true);
    };
    /** A REQUEST OF B'S OWN CROSSES THE RETIREMENT: B asks the address it holds for A after A said the retirement and
     *  before B folds it. A hears B at that address after its retirement left, so A takes B for a member that has not
     *  folded it (speakAsHeard.js) and would go on speaking to B as the old address. */
    const askAcross = async () => {
      const before = toB.counts().held;
      // what A hands the relay for B as its PRESENT address from here on (read off the frame, as a relay can)
      let asPresent = 0;
      const untap = relay.tapFrames((raw) => {
        let e = null;
        try { e = JSON.parse(String(raw))?.envelope ?? null; } catch { return; }
        if (e?._from === now && [B.agent.circleAddressFor(G), B.pubKey].includes(e?._to)) asPresent += 1;
      });
      try {
        await B.pullLanes(G);
        expect(await until(() => (toB.counts().held > before ? true : null), { timeout: 20_000, step: 200 }), 'A answered B\'s request (the answer waits at the relay)').toBe(true);
        // B's request came to an address A retired, so A introduces its present address again, AS THAT ADDRESS too: a
        // member that has folded the retirement refuses whatever the old one says (realAgent.js `introduceCurrentAgain`)
        expect(await until(() => (asPresent > 0 ? true : null), { timeout: 20_000, step: 200 }), 'A said something to B as its present address after B wrote to the retired one').toBe(true);
      } finally { untap(); }
    };
    /** The relay hands B what it kept, in the order it came. */
    const handOn = () => { const n = toB.release(); toB.set('pass'); return n; };
    /** Where B ends: A's next address on its row, and the rotation's key. */
    const ends = async () => {
      const reached = async () => {
        const hers = new Set(B.keyEventStore.list(G).map((e) => e.keyId));
        return live(await rowOfA()).includes(now) && rotated().every((k) => hers.has(k)) ? true : null;
      };
      const ok = await until(reached, { timeout: 45_000, step: 250 });
      const row = await rowOfA();
      const state = `B's row of A ${JSON.stringify(live(row).map((a) => (a === now ? 'next' : a === old ? 'old' : 'another')))}, retired ${(row?.retiredAddresses ?? []).length}, `
        + `B's key versions ${JSON.stringify(B.keyEventStore.list(G).map((e) => e.version))}, A's ${JSON.stringify(again.keyEventStore.list(G).map((e) => e.version))}`;
      expect(ok, `B ends with the next address and the rotation (${state})`).toBe(true);
    };
    /** What B hands the relay for A from here on, read off the frames as a relay can: which of A's addresses each went to. */
    const sendsOfBToA = () => {
      const to = [];
      const mine = new Set([B.agent.circleAddressFor(G), B.pubKey]);
      const untap = relay.tapFrames((raw) => {
        let m = null;
        try { m = JSON.parse(String(raw)); } catch { return; }
        if (m?.type !== 'send' || !mine.has(m.envelope?._from)) return;
        const dest = m.to ?? m.envelope?._to ?? null;
        if (dest === now) to.push('next'); else if (dest === old) to.push('old');
      });
      return { to, stop: untap };
    };
    /** What B's doors make of the canonical key on its row of A (the one every device of A holds, a lost one too). */
    const canonicalOfA = async () => {
      const key = (await rowOfA())?.pubKey ?? null;
      return {
        key,
        served: key ? await B.agent.mayServeCircle(key, G) : null,
        // the member check of the doors that take a circle broadcast at the person key (recipes, circle files)
        member: key ? await senderIsMemberOf(B.agent)(G, key) : null,
        // …and of the address A retired, which a lost device of A signs with too
        oldMember: await senderIsMemberOf(B.agent)(G, old),
      };
    };
    /** A starts cold once more on the same storage, after it said the retirement: nothing of the last run in memory. */
    const coldStart = async () => {
      await teardown(again);
      const cold = await bootRealAgentNode('A-cold', { agentOpts: stays }); nodes.push(cold);
      return { cold, old, now, G };
    };
    /** Does B hold the statement the retirement names as the old address's end (`upTo`)? */
    const endHeld = () => (B.agent.membershipRail.storedStatements(G) ?? []).some((st) => st?.body?.hash === retirement.body.payload?.upTo);
    const rolesAtB = async () => ({ A: await roleAtB(again), B: await roleAtB(B), ...(C ? { C: await roleAtB(C) } : {}) });
    const keyVersionsAtB = () => [...new Map(B.keyEventStore.list(G).map((e) => [e.keyId, { version: e.version, keyId: String(e.keyId).slice(0, 8) }])).values()];
    return { announceNext, retireFirst, askAcross, handOn, ends, sendsOfBToA, canonicalOfA, coldStart, rowOfA, endHeld, rolesAtB, keyVersionsAtB, close };
  } catch (err) { await close(); throw err; }
}

describe('a retirement folded before what the old address still carried: the same end in either order', () => {
  it('X, as sent: B holds the next address; the rotation comes as the old address, then the retirement', async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      await s.announceNext();
      expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
      await s.ends();
      // THE RETIREMENT NAMED THE PERSON-KEY VERSION ITS CEREMONY ENDED AT, over the wire and under the root's reveal: B's row of
      // A shows it, and it is the version A's key stands at (no word below it counts there any more)
      const row = await s.rowOfA();
      expect([row?.personKeyFloor, row?.personKey?.version].every(Number.isInteger), JSON.stringify({ floor: row?.personKeyFloor, key: row?.personKey })).toBe(true);
      expect(row.personKeyFloor).toBe(row.personKey.version);
    } finally { await s.close(); }
  }, 300_000);

  it('X, the retirement first: B holds the next address and folds the retirement before the rotation comes as the old address', async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      await s.announceNext();
      await s.retireFirst();
      expect((await s.canonicalOfA()).oldMember, 'in X: the retired address is no member at the recipe and file doors').toBe(false);
      // the pull B's refusal of the old address starts goes to A's live address, the next one, and never to the old
      const sent = s.sendsOfBToA();
      try {
        expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
        await s.ends();
      } finally { sent.stop(); }
      expect(sent.to, 'B asked A at its next address after refusing the old one').toContain('next');
      expect(sent.to, 'B sent nothing to the address A retired').not.toContain('old');
    } finally { await s.close(); }
  }, 300_000);

  it('Y, as sent: B holds no other address; the announcement and the rotation come as the old address, then the retirement', async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
      await s.ends();
    } finally { await s.close(); }
  }, 300_000);

  it('Y, the retirement first: B folds the retirement while it holds no other address for A, then the rest comes as the old address', async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      await s.retireFirst();
      expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
      await s.ends();
    } finally { await s.close(); }
  }, 300_000);

  // THE RETIREMENT'S END IS NOT HELD (the cut-off session's introduction never reached B): what the old address signed and
  // B already had keeps counting by its position while the chain back to the end has a gap (docs/decisions.md 2027-01-02):
  // Cas, made an admin by the old address, stays an admin at B, and A stays one. Once the end comes, the chain decides.
  it('Y, the retirement first, its end not held: what the old address gave B\'s roster stays while the gap lasts, and after it', async () => {
    const s = await cutOffInACircleOfTwo({ third: true });
    try {
      const before = await s.rolesAtB();
      expect(before, 'the scene').toEqual({ A: 'admin', B: 'member', C: 'admin' });
      await s.retireFirst();
      expect(s.endHeld(), 'the scene: B does not hold the statement the retirement names as its end').toBe(false);
      expect(await s.rolesAtB(), 'during the gap').toEqual(before);
      expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
      await s.ends();
      expect(await until(() => (s.endHeld() ? true : null), { timeout: 30_000, step: 250 }), 'the end came: the gap closed').toBe(true);
      expect(await s.rolesAtB(), 'after the gap closed: the chain shows the act before the end').toEqual(before);
      // no key version of B's own in the meantime: one key per version (docs/decisions.md 2027-01-02, "first seen")
      const versions = s.keyVersionsAtB();
      expect(new Set(versions.map((k) => k.version)).size, JSON.stringify(versions)).toBe(versions.length);
    } finally { await s.close(); }
  }, 300_000);

  // THE ROW'S CANONICAL KEY IN Y: B's row of A names the retired address and no live one. That key is on every device of
  // A, a lost one too: B serves it no lane and takes nothing from it as a member's, at the circle door nor at the doors
  // that take a circle broadcast at the person key. A's present device still comes back, as its next address.
  it('Y, the retirement first: the canonical key of A\'s row is served nothing and is no member until the next address folds', async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      await s.retireFirst();
      const y = await s.canonicalOfA();
      expect(typeof y.key, 'the scene: B\'s row of A carries a canonical key').toBe('string');
      expect({ served: y.served, member: y.member, oldMember: y.oldMember }, 'in Y').toEqual({ served: false, member: false, oldMember: false });
      expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
      await s.ends();
    } finally { await s.close(); }
  }, 300_000);

  // AFTER A COLD START A still knows which of its addresses it retired (its own copy of the membership lane), so an
  // ask-back that comes to the retired one is answered as the present address (circleLanes `answerAsFor`), never as it
  it('a cold start after the retirement: A still answers an ask-back at the retired address as its present one', async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      const { cold, old, now, G } = await s.coldStart();
      expect(cold.agent.circleAddressFor(G), 'the scene: A stands at the next address').toBe(now);
      expect([cold.agent.ownAddressRetired(G, old), cold.agent.ownAddressRetired(G, now)], 'retired: the old one, not the present one').toEqual([true, false]);
      expect(serveMembersOnly(cold.agent).answerAsFor(G, old), 'an ask-back at the old address is answered as').toBe(now);
    } finally { await s.close(); }
  }, 300_000);

  // B WROTE TO THE OLD ADDRESS AFTER ITS RETIREMENT WAS SAID (a request that crossed it on the way), then folds the
  // retirement first. A now speaks to B as the old address, which B refuses. What still has to reach B as the NEXT
  // address: the announcement after the retirement, and A's answer when B asks that address back.
  for (const kind of ['X', 'Y']) it(`${kind}, the retirement first, after a request of B's that crossed it`, async () => {
    const s = await cutOffInACircleOfTwo();
    try {
      if (kind === 'X') await s.announceNext();
      await s.askAcross();
      await s.retireFirst();
      expect(s.handOn(), 'nothing waited at the relay').toBeGreaterThan(0);
      await s.ends();
    } finally { await s.close(); }
  }, 300_000);
});
