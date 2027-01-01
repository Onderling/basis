/**
 * A REVOKE THAT IS CUT OFF, WITH A SECOND DEVICE THAT STAYS. The phone revokes the laptop and its app closes right after its
 * address moved: nothing is rotated yet, and the phrase is gone. The person's box took the next root BEFORE the old address was
 * retired (it stands at that address), and both went out before the move. The next start does the rest, and the laptop is
 * out. Bea is an admin too: her device rotates as well when it hears the retirement.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, memberSealingPubKey, until, teardown } from './support/pairRealAgents.js';
import { openSealed, newPod } from './support/restoredOwner.js';
import { enrolFull } from './support/enrolFull.js';
import { onAnnouncementBuilt } from './support/watchAnnouncement.js';
import { traceAddressMove } from './support/addressTrace.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { strategyFromKeyLog } from '../src/v2/keyEventStore.js';
import { KEY_STATEMENT_BROADCAST, KEY_CATCHUP_SUBTYPES } from '../src/v2/keyRail.js';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';

const log = () => new EventLog({ initial: [], muted: [] });
const strategy = (node, G) => strategyFromKeyLog({ events: node.keyEventStore.list(G), groupId: G, posture: 'p2', privateKey: node.agent.circleSealingKeyPairFor(G).privateKey });
const opens = (node, G, text) => { try { return strategy(node, G).open(text); } catch { return null; } };
const seals = (node, G) => { try { return strategy(node, G).seal('daarna'); } catch { return null; } };

/**
 * The phone (the one that signs), a box and a laptop of the same person, and Bea and Cas; Bea is an admin whose device
 * grants too. The phone revokes the laptop and is closed right after its address moved.
 * @param {{ introduced?: boolean, retired?: boolean }} a  introduced false: the introduction of the next address threw before
 *   the move. retired false: the introduction went out, the retirement of the old address was never written or said (as in
 *   the second circle, when the app closes between two). onIntroduced: called once, right as the introduction is written
 *   laptopSigns: the laptop is the device that signs for the person, so the phone takes that over at the removal and has to
 *   catch up first; the answers it catches up from reach it this many ms late.
 *   boxSigns: the box, which stays, is the device that signs for the person
 *   waitMs: how long the phone waits for that. closes false: the app stays open and the removal runs to its end
 */
async function cutOff({ introduced = true, retired = introduced, onIntroduced = null, laptopSigns = null, boxSigns = false, waitMs = null, closes = true } = {}) {
  const relay = await startJourneyRelay(); const nodes = [];
  const close = async () => { await teardown(...nodes).catch(() => {}); await relay.close?.(); };
  try {
    const disk = fs.mkdtempSync(path.join(os.tmpdir(), 'rekey-cut-'));
    const stays = {
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      pinboardPersistDb: { path: path.join(disk, 'pinboard-state.json') }, householdPersistDb: { path: path.join(disk, 'household-state.json') },
    };
    let unsaid = 0; const write = stays.deviceLog.appendSilentEntry.bind(stays.deviceLog); let refusing = false;
    stays.deviceLog.appendSilentEntry = (e) => {
      if (refusing && (e?.payload ?? e)?.body?.kind === 'address-revoke') { unsaid += 1; throw new Error('closed before the retirement was written'); }
      const out = write(e); const b = (e?.payload ?? e)?.body;
      if (watching && b?.kind === 'address' && b.author === old) { watching = false; acted = onIntroduced({ phone, G, bea, cas }); }
      return out;
    };
    let watching = false; let acted = null;
    let throwing = false; let thrown = 0; let phone = null; let G = null; let old = null;
    phone = await bootRealAgentNode('phone', { agentOpts: { ...stays, ...(waitMs ? { rekeyCatchUpWaitMs: waitMs } : {}), allowAddressFallback: () => {
      if (throwing && phone?.agent.circleAddressFor(G) === old) { thrown += 1; throw new Error('the introduction did not go out'); }
      return false;
    } } }); nodes.push(phone);
    const [bea, cas] = await Promise.all(['bea', 'cas'].map((n) => bootRealAgentNode(n, { agentOpts: { deviceLog: log() } }))); nodes.push(bea, cas);
    await connectNodesOverRelay([phone, bea, cas], { relayUrl: relay.url });
    ({ groupId: G } = await createCircle(phone, { name: 'Huis' }));
    await joinExistingCircle(phone, bea, { groupId: G, handle: 'bea' });
    await joinExistingCircle(phone, cas, { groupId: G, handle: 'cas' });
    await bindCircleAddresses([phone, bea, cas], G);
    const vault = new VaultMemory();
    await openSealed(phone, G, { vault, pod: newPod() });
    expect(await until(() => (bea.keyEventStore.list(G).length ? true : null), { timeout: 15_000, step: 50 })).toBe(true);
    expect((await phone.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: bea.pubKey, role: 'admin' }))?.error ?? null).toBeNull();
    const rowAt = async (node, who = phone) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === who.pubKey);
    const retiredAt = async (node) => !!(await rowAt(node))?.retiredAddresses?.some((r) => r.address === old);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const box = await enrolFull({ A: phone, label: 'box', relay, circle: G, phrase }); nodes.push(box);
    const laptop = await enrolFull({ A: phone, label: 'laptop', relay, circle: G, phrase }); nodes.push(laptop);
    old = phone.agent.circleAddressFor(G);
    expect([box, laptop].map((n) => n.agent.circleAddressFor(G)), 'three devices at one address').toEqual([old, old]);
    await openSealed(bea, G, { vault: new VaultMemory(), pod: newPod() });

    const signer = (n) => n.agent.spinePoint.current?.()?.deviceId ?? null;
    if (boxSigns) {
      await box.agent.spinePoint.claim();
      expect(await until(() => (signer(box) && signer(phone) === signer(box) ? true : null), { timeout: 15_000, step: 50 }), 'the phone knows the box signs').toBe(true);
    }
    if (laptopSigns !== null) {
      await laptop.agent.spinePoint.claim();
      expect(await until(() => (signer(laptop) && signer(phone) === signer(laptop) ? true : null), { timeout: 15_000, step: 50 }), 'the phone knows the laptop signs').toBe(true);
      const deliver = phone._routerRef.fn; const late = Date.now() + laptopSigns;
      phone._routerRef.fn = (env) => {
        if (env?.payload?.subtype !== MEMBERSHIP_CATCHUP_SUBTYPES.batch || Date.now() >= late) return deliver(env);
        setTimeout(() => deliver(env), late - Date.now()); return undefined;
      };
    }

    // CUT OFF: the first listener told of the move never answers
    const unhook = introduced ? () => {} : onAnnouncementBuilt(phone, G, () => { throwing = true; });
    refusing = introduced && !retired; watching = typeof onIntroduced === 'function';
    let cut; const moved = new Promise((res) => { cut = res; });
    phone.agent.onCircleRootMoved(() => { cut(true); return closes ? new Promise(() => {}) : undefined; });
    const removal = phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: [G] }).catch(() => {});
    expect(await Promise.race([moved, new Promise((res) => { setTimeout(() => res(false), 60_000); })]), 'the address moved').toBe(true);
    if (!closes) return { bea, box, phone, old, result: await removal, rowAt, retiredAt, close };
    await acted;   // what the person did meanwhile went out before the app closed
    unhook(); throwing = false;
    if (refusing) expect(unsaid, 'the retirement was never tried').toBeGreaterThan(0);
    refusing = false;
    const now = phone.agent.circleAddressFor(G);
    expect(now).not.toBe(old);
    if (!introduced) expect(thrown, 'the introduction never threw').toBeGreaterThan(0);
    if (introduced) expect(await until(async () => ((await rowAt(bea)).circleAddresses.includes(now) ? true : null), { timeout: 15_000, step: 100 }), 'Bea knows the next address').toBe(true);
    else expect((await rowAt(bea)).circleAddresses, 'Bea does not know the next address').not.toContain(now);
    // both went out before the move, the root first; where nobody heard of the next address, the old one is not retired
    if (introduced) {
      if (retired) expect(await until(async () => ((await retiredAt(bea)) ? true : null), { timeout: 30_000, step: 100 }), 'the old address is retired at Bea').toBe(true);
      else expect(await retiredAt(bea), 'retired, while it was never said').toBe(false);
      expect(await until(() => (box.agent.circleAddressFor(G) === now ? true : null), { timeout: 30_000, step: 100 }), 'the box took the next root').toBe(true);
    } else expect(await retiredAt(bea), 'retired while nobody was told the next address').toBe(false);
    await teardown(phone);

    /** The app started again on the same storage, not connected yet. */
    const start = async () => {
      const again = await bootRealAgentNode('phone-again', { agentOpts: stays }); nodes.push(again);
      expect(again.agent.circleAddressFor(G), 'the phone stands where it moved to').toBe(now);
      return again;
    };
    const connect = async (again) => {
      await again.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => again._routerRef.fn?.(env), awaitRelayReady: true });
      await bindCircleAddresses([again], G);
      await openSealed(again, G, { vault, pod: newPod() });
      again.pullLanes?.(G);
    };
    /** Everything the cut-off revoke still owed is done, and the person is whole: at every device that stays. */
    const finished = async (again) => {
      const got = {
        boxMoved: await until(() => (box.agent.circleAddressFor(G) === now ? true : null), { timeout: 30_000, step: 200 }) === true,
        retiredAtBea: await until(async () => ((await retiredAt(bea)) ? true : null), { timeout: 30_000, step: 200 }) === true,
        retiredAtBox: await until(async () => ((await retiredAt(box)) ? true : null), { timeout: 30_000, step: 200 }) === true,
      };
      expect(got).toEqual({ boxMoved: true, retiredAtBea: true, retiredAtBox: true });
      expect((await rowAt(bea)).circleAddresses, 'the person still has an address').toContain(now);
      // whoever seals last, everyone who stays reads it and the laptop does not
      const read = await until(() => {
        const stay = [again, box, bea]; const texts = stay.map((n) => seals(n, G));
        return texts.every((t) => t && stay.every((n) => opens(n, G, t) === 'daarna') && opens(laptop, G, t) === null) ? true : null;
      }, { timeout: 30_000, step: 300 });
      const seen = () => Object.entries({ phone: again, box, bea, laptop }).map(([name, n]) => {
        const list = n.keyEventStore.list(G); const mine = memberSealingPubKey(n, G);
        return `${name}: ${list.map((e) => `v${e.version}${e.recipients?.includes(mine) ? '+' : '-'}`).join(' ')}, seals ${!!seals(n, G)}`;
      }).join(' | ');
      // …and no version made after the address was left names the laptop's: not for a moment, by nobody (a member's device
      // that knew neither the hand-over nor the retirement yet let it in again)
      const lost = memberSealingPubKey(laptop, G);
      const named = Object.fromEntries(Object.entries({ phone: again, box, bea, laptop })
        .map(([name, n]) => [name, n.keyEventStore.list(G).filter((e) => e.version > 1 && e.recipients?.includes(lost)).map((e) => e.version)]));
      expect(named, `key versions after the first that name the lost laptop, per device that holds them: ${JSON.stringify(named)}`).toEqual({ phone: [], box: [], bea: [], laptop: [] });
      expect(read, `the phone, the box and Bea read each other, the laptop none of it (key versions, + = names it): ${seen()}`).toBe(true);
    };
    return { relay, nodes, G, bea, cas, box, laptop, old, now, person: phone.pubKey, rowAt, retiredAt, signer: boxSigns ? signer(box) : null, start, connect, finished, close };
  } catch (err) { await close(); throw err; }
}

/** The trace printed when a case about the move fails (support/addressTrace.js): Bea's and Cas's receives, by name.
 *  Two devices stand at each of the person's addresses: 'old' is the laptop's too (it never moves), 'next' the box's. */
const traced = (c) => {
  const names = { [c.old]: 'old', [c.now]: 'next', [c.bea.agent.circleAddressFor(c.G)]: 'Bea', [c.cas.agent.circleAddressFor(c.G)]: 'Cas' };
  const trace = traceAddressMove({ names, person: c.person, circleId: c.G, relay: c.relay });
  trace.watch('Bea', c.bea); trace.watch('Cas', c.cas);
  return trace;
};

describe('a revoke cut off right after the move, with a second device that stays', () => {
  it('the next start rotates; the box goes on, the laptop reads nothing new', async () => {
    const c = await cutOff();
    try {
      const again = await c.start(); await c.connect(again);
      await c.finished(again);
    } finally { await c.close(); }
  }, 300_000);

  it('the laptop signed for the person: the phone catches up before it says anything, and the old address is retired before the app closes', async () => {
    const c = await cutOff({ laptopSigns: 3000 });
    try {
      const again = await c.start(); await c.connect(again);
      await c.finished(again);
    } finally { await c.close(); }
  }, 300_000);

  it('the box signs for the person: it says the next address and retires the old one before the app closes, and still signs after it', async () => {
    const c = await cutOff({ boxSigns: true });
    try {
      expect(c.signer, 'the box signed when the app closed').toBe(c.box.agent.spinePoint.current()?.deviceId);
      const again = await c.start(); await c.connect(again);
      await c.finished(again);
    } finally { await c.close(); }
  }, 300_000);

  it('nobody answers in time: the removal goes on, says where it is not finished, and the old address is retired in the same session once the answer is there', async () => {
    const c = await cutOff({ laptopSigns: 12_000, waitMs: 1000, closes: false });
    try {
      const { bea, box, phone, result } = c;
      expect(result?.ok, JSON.stringify(result)).toBe(true);
      expect(result.rekey?.behindIn, JSON.stringify(result.rekey)).toHaveLength(1);
      expect(await c.retiredAt(bea), 'not retired yet: the phone has not caught up').toBe(false);
      for (const [name, n] of Object.entries({ bea, box, phone })) {
        expect(await until(async () => ((await c.retiredAt(n)) ? true : null), { timeout: 40_000, step: 200 }), `the old address is retired at ${name}, with no restart`).toBe(true);
      }
      expect((await c.rowAt(bea)).circleAddresses, 'Bea knows the next address').toContain(phone.agent.circleAddressFor(result.rekey.behindIn[0]));
    } finally { await c.close(); }
  }, 300_000);

  it('the introduction had not gone out and the app starts without a connection: the retirement waits, or the person would have no address left; once connected it is all finished', async () => {
    const c = await cutOff({ introduced: false });
    try {
      const again = await c.start();
      await new Promise((res) => { setTimeout(res, 4000); });
      expect(await c.retiredAt(again), 'retired while nobody was told the next address').toBe(false);
      await c.connect(again);
      await c.finished(again);
    } finally { await c.close(); }
  }, 300_000);

  for (const ownRowFirst of [false, true]) it(`Bea hears the rotation before she knows the address that signed it: once the address is announced she gets it, without a restart${ownRowFirst ? ' (the phone\'s own row already showed the next address)' : ''}`, async () => {
    const c = await cutOff({ introduced: false });
    // traced under the case's hold: the announcements it releases are seen, the ones it holds back not yet
    const trace = traced(c);
    try {
      const { bea, G, now } = c;
      // the announcements of an address wait at Bea's door; everything else goes in
      const deliver = bea._routerRef.fn; const waiting = []; let holding = true; let early = 0;
      bea._routerRef.fn = (env) => {
        const p = env?.payload;
        if (holding && p?.subtype === 'circle-address-announce') { waiting.push(env); return undefined; }
        if (holding && p?.subtype === KEY_STATEMENT_BROADCAST && p.event?.body?.author === now) early += 1;
        return deliver(env);
      };
      // …and what the next address itself sends her does not arrive: an envelope refused for its key would ask for all of it
      const relay = c.relay.meddle();
      relay.set('drop', { sentBy: now, sentTo: bea.agent.circleAddressFor(G) });
      // what her device asks the circle again for something it refused, as the shells hand it the pull
      bea.agent.setCatchUpAfterRefusal((circleId) => bea.pullLanes(circleId));
      const again = await c.start();
      // her own phone's row shows the next address already: its boot announce records it on a send nobody refused
      // locally, while every member refuses that address (circleAddressAnnounce.js). That row is no word that they know it
      if (ownRowFirst) {
        const ann = ownAnnouncementFor({ agent: again.agent, circleId: G, primary: true });
        expect((await again.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', {
          groupId: G, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof, primary: true,
          ...(ann.memberProof ? { memberProof: ann.memberProof } : {}),
        }))?.ok, 'the own row was not written').toBe(true);
      }
      await c.connect(again);
      // The old address is retired at Bea while she knows no other for the phone. WHICH CAME FIRST, the rotation said as
      // the old address or that address's retirement, is not asserted: it depends on the sender's order and the link, and
      // she ends the same either way (retiredAddressEitherOrder.relay.test.js holds both orders, one by one). The rotation
      // that came first was refused for its unknown signer; the one that came after was refused at her door with the
      // address that carried it, and that refusal pulls the lanes (catchUpAfterRefusal.js).
      expect(await until(async () => ((await c.retiredAt(bea)) ? true : null), { timeout: 30_000, step: 100 }), 'the old address is retired at Bea').toBe(true);
      expect((await c.rowAt(bea)).circleAddresses ?? [], 'Bea does not know the next address yet').not.toContain(now);
      // (After its retirement left, the phone says its present address once as that address: addressIntroductions.js
      // `aroundRetirement`. So the relay's count of what it dropped from the next address is no longer zero here; that the
      // introduction BEFORE the retirement leaves as the old address is held by addressIntroductionsFromLeft.test.js.)
      holding = false; relay.set('pass');
      for (const env of waiting) await deliver(env);
      // THE OUTCOME: she knows the next address, and holds every key the phone rotated to. Not the pull that brings it:
      // which one does depends on where the waits of the pulls after a refusal fall, before or after the release
      expect(await until(async () => (((await c.rowAt(bea)).circleAddresses ?? []).includes(now) ? true : null), { timeout: 15_000, step: 50 }), 'Bea knows the next address once it was announced').toBe(true);
      const rotated = () => again.keyEventStore.list(G).filter((e) => e.version > 1).map((e) => e.keyId);
      const reached = () => { const hers = new Set(bea.keyEventStore.list(G).map((e) => e.keyId)); const r = rotated(); return r.length && r.every((k) => hers.has(k)) ? true : null; };
      expect(await until(reached, { timeout: 15_000, step: 50 }), `the rotation reached her once the address was announced (her door let ${early} of its statements in before the release)`).toBe(true);
      await c.finished(again);
    } finally { trace.stop(); await c.close(); }
  }, 300_000);

  it('Bea misses the rotation when it is sent: she asks before she changes the key herself, so there is no second key of that version', async () => {
    const c = await cutOff({ introduced: false }); let trace = null;
    try {
      const { bea, now } = c;
      // …and the answers to her ask come slowly, as on a slow link or a busy device: 3.5 s, a second past what a fixed wait
      // of 2.5 s gave them (CI and a loaded machine: the rotation came 1.3 s after it, and she made a second one)
      const late = 3_500;
      const deliver = bea._routerRef.fn; let missed = 0;
      bea._routerRef.fn = (env) => {
        const p = env?.payload;
        if (p?.subtype === KEY_STATEMENT_BROADCAST && p.event?.body?.author === now) { missed += 1; return undefined; }
        if (p?.subtype === KEY_CATCHUP_SUBTYPES.batch) { setTimeout(() => deliver(env), late); return undefined; }
        return deliver(env);
      };
      trace = traced(c);   // over the case's own door: what it keeps from her is seen too
      const again = await c.start(); await c.connect(again);
      expect(await until(() => (missed > 0 ? true : null), { timeout: 30_000, step: 50 }), 'the rotation was sent to Bea and missed').toBe(true);
      // two keys of one version are both true, and each device seals with the one of the lowest id: whoever lacks one of
      // them reads the others or not by the toss of a coin
      const ids = (n) => [...new Set(n.keyEventStore.list(c.G).filter((e) => e.version > 1).map((e) => `v${e.version}:${e.keyId}`))].sort();
      const same = await until(() => ([c.box, bea].every((n) => ids(n).join() === ids(again).join()) ? true : null), { timeout: 40_000, step: 250 });
      expect(same, `everyone who stays holds the same keys: phone ${ids(again).length}, box ${ids(c.box).length}, Bea ${ids(bea).length}`).toBe(true);
      const versions = ids(bea).map((x) => x.split(':')[0]);
      expect(new Set(versions).size, `one key per version: ${versions.join(' ')}`).toBe(versions.length);
      await c.finished(again);
    } finally { trace?.stop(); await c.close(); }
  }, 300_000);

  it('what the box signs while the phone is gone counts, and still does when the phone is back: it stands at the next address', async () => {
    const c = await cutOff();
    try {
      const { box, bea, cas, G } = c;
      const casIsAdmin = async () => (await c.rowAt(bea, cas))?.role === 'admin';
      await box.agent.spinePoint.claim();
      const done = await box.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: cas.pubKey, role: 'admin' });
      expect(done?.error ?? null, JSON.stringify(done)).toBeNull();
      expect(await until(async () => ((await casIsAdmin()) ? true : null), { timeout: 30_000, step: 200 }), 'the box\'s act stands at Bea before the phone is back').toBe(true);
      const again = await c.start(); await c.connect(again);
      await c.finished(again);
      expect(await casIsAdmin(), 'undone by the phone\'s second retirement').toBe(true);
    } finally { await c.close(); }
  }, 300_000);

  it('the retirement was never said before the app closed: what the box signed at the next address meanwhile still counts once the phone says it', async () => {
    const c = await cutOff({ retired: false });
    try {
      const { box, bea, cas, G } = c;
      const casIsAdmin = async () => (await c.rowAt(bea, cas))?.role === 'admin';
      await box.agent.spinePoint.claim();
      const done = await box.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: cas.pubKey, role: 'admin' });
      expect(done?.error ?? null, JSON.stringify(done)).toBeNull();
      expect(await until(async () => ((await casIsAdmin()) ? true : null), { timeout: 30_000, step: 200 }), 'the box\'s act stands at Bea before the phone is back').toBe(true);
      expect(await c.retiredAt(bea), 'the phone still has to say the retirement').toBe(false);
      const again = await c.start(); await c.connect(again);
      await c.finished(again);
      expect(await casIsAdmin(), 'undone by the phone\'s first retirement').toBe(true);
    } finally { await c.close(); }
  }, 300_000);

  it('what the phone itself signs between the introduction and the retirement is not lost: it waits for the move, and counts', async () => {
    let act = null;
    const c = await cutOff({ onIntroduced: ({ phone, G, cas }) => { act = phone.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: cas.pubKey, role: 'admin' }); return act; } });
    try {
      expect(act, 'the act was never tried in that moment').not.toBeNull();
      const { bea, cas, G, old } = c;
      const again = await c.start(); await c.connect(again);
      await c.finished(again);
      expect(await until(async () => ((await c.rowAt(bea, cas))?.role === 'admin' ? true : null), { timeout: 20_000, step: 200 }), 'the role given in that moment never counted').toBe(true);
      const lane = bea.agent.membershipRail.storedStatements(G).map((x) => x.body).filter((b) => b.author === old);
      const intro = lane.find((b) => b.kind === 'address' && b.payload?.address === c.now);
      expect(lane.filter((b) => b.parentHash === intro.hash).map((b) => b.kind), 'one statement of the old address follows the introduction').toEqual(['address-revoke']);
    } finally { await c.close(); }
  }, 300_000);
});
