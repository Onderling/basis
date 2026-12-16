/**
 * AN ADDRESS CHANGE REACHES EVERY MEMBER: one case per way the person's device changes its address, per way the member
 * was away, in a circle of two and of three. Every case ends with the same two checks: a line from the person reaches
 * the member, and a line from the member reaches the person. A change in this area runs this one file.
 *
 * AWAY is a phone that is off: everything sent to it is dropped (`goDark`), because a real absence outlasts the relay's
 * hold. BACK is what a shell does on coming back: it pulls the circle's lanes once. In a circle of three the third
 * member, Cas, is there throughout.
 * A RESTORE goes as the wizard does it: the phrase step is handed the recovery file, which is what brings the phone
 * back at the address the members hold.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { broadcastCircleFanOut } from '@onderling/kring-host';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startJourneyRelay } from './support/testRelay.js';
import { onAnnouncementBuilt } from './support/watchAnnouncement.js';
import {
  bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, sendCircleChat, until, teardown,
} from './support/pairRealAgents.js';
import { goDark } from '../../e2e-journeys/journeys/_app.mjs';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { createHistoryPodMedium } from '../src/v2/historyMirror.js';
import { solidShapedPod, POD_ROOT } from './support/solidShapedPod.js';
import { pullCircleLanes } from '../src/v2/circleLanes.js';
import { EventLog } from '../src/eventLog.js';
import { createAppDeliveryMap } from '../src/v2/deliveryState.js';
import { rehydrateDeliveryState } from '../src/v2/deliverySettings.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const skill = (node) => (...a) => node.agent.callSkill(...a);
/** What a shell keeps on its disk across a restart: the vaults, the registry, the stores, the device log. */
const newDisk = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'address-table-'));
  return {
    ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
    pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') }, householdPersistDb: { path: path.join(dir, 'household-state.json') },
  };
};

describe('an address change reaches every member', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes); nodes = []; try { await relay?.close?.(); } catch { /* */ } relay = null; });

  /** A device as a shell composes it: the roster decides whose line binds, and no send falls back to the person key. */
  const boot = async (label, agentOpts = {}) => {
    const ref = {};
    const node = await bootRealAgentNode(label, {
      agentOpts: { allowAddressFallback: false, deviceLog: log(), ...agentOpts },
      verifyChatBinding: rosterBindingVerifier((...a) => ref.node.agent.callSkill(...a)),
    });
    ref.node = node; nodes.push(node);
    return node;
  };
  const stop = async (node) => { nodes = nodes.filter((n) => n !== node); await teardown(node); };
  const bound = async (circle, ...who) => { await bindCircleAddresses(who, circle); for (const n of who) await bindCircleAddressKeysFor({ agent: n.agent, circleId: circle }); };
  const liveOn = async (node, circle, webid) => {
    const row = ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circle }))?.members ?? []).find((m) => m.webid === webid);
    return [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);
  };
  const pull = (node, circle) => pullCircleLanes({ membership: node.membershipCatchUp, gov: node.govCatchUp, key: node.keyCatchUp, task: node.itemsCatchUp, chat: node.chatCatchUp }, circle, { callSkill: skill(node) });

  /** Anna's phone and Bea in one circle, with Cas beside them in a circle of three. */
  const setup = async (size, { phoneOpts = {} } = {}) => {
    relay = await startJourneyRelay();
    const disk = newDisk();
    const phone = await boot('phone', { ...disk, ...phoneOpts });
    const bea = await boot('bea');
    const cas = size === 3 ? await boot('cas') : null;
    const all = [phone, bea, cas].filter(Boolean);
    await connectNodesOverRelay(all, { relayUrl: relay.url });
    const { groupId: circle } = await pairCircle(phone, bea, { name: 'Thuis', handle: 'bea' });
    if (cas) expect((await joinExistingCircle(phone, cas, { groupId: circle, handle: 'cas' })).joined?.ok, 'Cas did not join').toBe(true);
    await bound(circle, ...all);
    const knows = async (a, b) => (await liveOn(a, circle, b.pubKey)).length > 0;
    expect(await until(async () => { for (const a of all) for (const b of all) if (!(await knows(a, b))) return null; return true; }, { timeout: 30_000, step: 250 }), 'the members never knew each other').toBe(true);
    await bound(circle, ...all);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    return { circle, disk, phone, bea, cas, phrase };
  };
  /** Anna revokes a lost device: the root moves, and with it her address. */
  const rekey = async (node, { circle, phrase }, lost) => {
    const before = node.agent.circleAddressFor(circle);
    const r = await node.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: lost, circleIds: [circle] });
    expect(r?.rekey?.ok, JSON.stringify(r)).toBe(true);
    expect(node.agent.circleAddressFor(circle), 'the address did not move').not.toBe(before);
    return r;
  };
  /** Bea was really away: she holds no address the person moved to, so what follows is what brings it to her. */
  const missedTheMove = async ({ circle, bea }, person) => {
    await new Promise((r) => { setTimeout(r, 1500); });   // what was still on its way has come, or was dropped
    expect(await liveOn(bea, circle, person.pubKey), 'Bea took the move while she was away').not.toContain(person.agent.circleAddressFor(circle));
  };
  /**
   * Anna's phone is gone and a new one is restored from her phrase and her recovery file, up to where a shell leaves it:
   * the file read, the enrol offer taken, its history asked. Bea hears nothing meanwhile. `olderFile`: the file was
   * written before her last re-key, so it brings the new phone back at an address the members have retired. `pod`: both
   * phones keep their history there (a Map), and the new one reads it back.
   */
  const restored = async (size, { olderFile = false, pod = null } = {}) => {
    const onPod = pod ? { provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: solidShapedPod(pod), podRoot: POD_ROOT, strategy }) } : {};
    const s = await setup(size, { phoneOpts: onPod });
    const exportFile = async () => { const x = await s.phone.agent.callSkill('household', 'exportRecoveryFile', {}); expect(x.ok, JSON.stringify(x)).toBe(true); return x.file; };
    const early = olderFile ? await exportFile() : null;
    const first = s.phone.agent.circleAddressFor(s.circle);
    await rekey(s.phone, s, 'lost-1');
    const held = s.phone.agent.circleAddressFor(s.circle);
    for (const m of [s.bea, s.cas].filter(Boolean)) {
      expect(await until(async () => { const l = await liveOn(m, s.circle, s.phone.pubKey); return l.includes(held) && !l.includes(first) ? true : null; }, { timeout: 30_000, step: 250 }), 'a member never took the re-key').toBe(true);
    }
    const file = early ?? await exportFile();
    if (pod) {
      await s.phone.agent.callSkill('household', 'flushHistoryMirror', {});
      expect([...pod.keys()].some((k) => k.endsWith('basis/history/head.json')), 'the history never reached the pod').toBe(true);
    }
    await stop(s.phone);
    const back = goDark(s.bea);
    const disk = { ...newDisk(), restoreAnswerWaitMs: 3000, ...onPod };
    const pre = await boot('restored-pre', { ownerRootVault: disk.ownerRootVault, chatVault: disk.chatVault });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: s.phrase, file })).toMatchObject({ ok: true, reloadRequired: true });
    await stop(pre);
    const start = async (label) => {
      const node = await boot(label, disk);
      await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
      await bound(s.circle, node);
      return node;
    };
    const fresh = await start('restored');
    const imported = await fresh.agent.callSkill('household', 'importRecoveryFile', { file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bound(s.circle, fresh);
    await consumeEnrollOffer({
      agent: fresh.agent, callSkill: skill(fresh), sendPeerMessage: (to, p, o) => fresh.agent.sendPeerMessage(to, p, o), storage,
      contentPulls: (circleId, address) => fresh.chatCatchUp.requestFrom(address, circleId),
    });
    return { ...s, back, fresh, start, freshLog: disk.deviceLog };
  };
  const retire = (node, s) => node.agent.callSkill('household', 'replaceDevice', { mnemonic: s.phrase, circleIds: [s.circle] });
  /** Anna taps retire until it goes through; the last answer is in the message. */
  const retireGoesThrough = async (node, s) => {
    let r = null;
    const done = await until(async () => { r = await retire(node, s); return r?.ok ? true : null; }, { timeout: 60_000, step: 1000 });
    expect(done, `the retire never went through: ${JSON.stringify(r)}`).toBe(true);
  };
  /** The two checks of every case. What each side holds is in the message, so a red names its side. */
  const bothWays = async ({ circle, bea, cas }, person) => {
    const textsIn = (n) => (n.chatRail.storedStatements(circle) ?? []).map((st) => st?.body?.payload?.text).filter(Boolean);
    const now = person.agent.circleAddressFor(circle);
    const got = {};
    const line = async (from, to, text) => {
      await sendCircleChat(from, { groupId: circle, msgId: `table-${text}`, text });
      return (await until(() => (textsIn(to).includes(text) ? true : null), { timeout: 30_000, step: 250 })) === true;
    };
    for (const [name, member] of Object.entries({ bea, cas })) {
      if (!member) continue;
      got[`person to ${name}`] = await line(person, member, `van Anna aan ${name}`);
      got[`${name} to person`] = await line(member, person, `van ${name} aan Anna`);
      got[`${name} holds the new address`] = (await until(async () => ((await liveOn(member, circle, person.pubKey)).includes(now) ? true : null), { timeout: 15_000, step: 250 })) === true;
    }
    expect(got).toEqual(Object.fromEntries(Object.keys(got).map((k) => [k, true])));
  };

  const T = 300_000;
  for (const size of [2, 3]) {
    describe(`in a circle of ${size}`, () => {
      it('re-keys and signs for the circle; the member is online', async () => {
        const s = await setup(size);
        await rekey(s.phone, s, 'lost-1');
        await bothWays(s, s.phone);
      }, T);

      it('re-keys and signs for the circle; the member was away', async () => {
        const s = await setup(size);
        const back = goDark(s.bea);
        await rekey(s.phone, s, 'lost-1');
        await missedTheMove(s, s.phone);
        back(); await pull(s.bea, s.circle);
        await bothWays(s, s.phone);
      }, T);

      it('re-keys and signs for the circle; the member was away through two re-keys', async () => {
        const s = await setup(size);
        const back = goDark(s.bea);
        await rekey(s.phone, s, 'lost-1');
        await rekey(s.phone, s, 'lost-2');
        await missedTheMove(s, s.phone);
        back(); await pull(s.bea, s.circle);
        await bothWays(s, s.phone);
      }, T);

      it('re-keys on a device that does not sign for the circle; the member was away', async () => {
        const s = await setup(size);
        const built = await s.phone.agent.callSkill('household', 'buildEnrollOffer', {});
        expect(built.ok, JSON.stringify(built)).toBe(true);
        const storage = memStorage();
        expect((await stashEnrollOffer(storage, built.uri)).ok).toBe(true);
        const laptopDisk = newDisk();
        const pre = await boot('laptop-pre', { ownerRootVault: laptopDisk.ownerRootVault, chatVault: laptopDisk.chatVault, enrollOfferStorage: storage });
        expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: s.phrase, label: 'laptop' })).ok).toBe(true);
        await stop(pre);
        const laptop = await boot('laptop', laptopDisk);
        await connectNodesOverRelay([laptop], { relayUrl: relay.url });
        await bindCircleAddresses([laptop], s.circle);
        const consumed = await consumeEnrollOffer({ agent: laptop.agent, callSkill: skill(laptop), sendPeerMessage: (to, p, o) => laptop.agent.sendPeerMessage(to, p, o), storage });
        expect(consumed.circles?.find((c) => c.circleId === s.circle)?.ok, JSON.stringify(consumed)).toBe(true);
        await bound(s.circle, laptop);
        // the phone signs for the circle: it claims, and the laptop holds the claim (with none, every device signs)
        await s.phone.agent.claimPrimaryDevice();
        await laptop.agent.spinePoint?.requestFromSiblings?.();
        expect(await until(() => (laptop.agent.spinePointClaim()?.deviceId && laptop.agent.spinePointClaim().deviceId === s.phone.agent.spinePointClaim()?.deviceId ? true : null), { timeout: 15_000, step: 200 }), 'the laptop never learned that the phone signs').toBe(true);
        const back = goDark(s.bea);
        await rekey(laptop, s, 'lost-1');
        await missedTheMove(s, laptop);
        back(); await pull(s.bea, s.circle);
        await bothWays(s, laptop);
      }, T);

      it('re-keys, then restarts; the member was away', async () => {
        const s = await setup(size);
        const back = goDark(s.bea);
        await rekey(s.phone, s, 'lost-1');
        const newest = s.phone.agent.circleAddressFor(s.circle);
        await stop(s.phone);
        const again = await boot('phone-again', s.disk);
        await connectNodesOverRelay([again], { relayUrl: relay.url });
        await bound(s.circle, again);
        expect(again.agent.circleAddressFor(s.circle), 'the restart did not come back at the new address').toBe(newest);
        await missedTheMove(s, again);
        back(); await pull(s.bea, s.circle);
        await bothWays(s, again);
      }, T);

      it('re-keys and the new address could not be introduced, at either try; the member is online', async () => {
        let failing = false; let thrown = 0;
        const s = await setup(size, { phoneOpts: { allowAddressFallback: () => { if (failing) { thrown += 1; throw new Error('the introduction did not go out'); } return false; } } });
        const old = s.phone.agent.circleAddressFor(s.circle);
        // from the moment the next address is announced until the ceremony says the second try failed too
        let over = false; const warn = console.warn;
        console.warn = (...a) => { if (String(a[0]).includes('at the second try either')) { over = true; failing = false; } warn(...a); };
        const unhook = onAnnouncementBuilt(s.phone, s.circle, () => { if (!over) failing = true; });
        let r;
        try { r = await rekey(s.phone, s, 'lost-1'); } finally { unhook(); failing = false; console.warn = warn; }
        expect(thrown, 'the introduction never threw').toBeGreaterThan(0);
        expect(r.rekey.announced, 'the address was introduced after all').toBe(0);
        expect(s.phone.agent.circleAddressFor(s.circle)).not.toBe(old);
        await bothWays(s, s.phone);
      }, T);

      it('is restored from a current recovery file; the member was away', async () => {
        const s = await restored(size);
        s.back(); await pull(s.bea, s.circle); await pull(s.fresh, s.circle);
        await bothWays(s, s.fresh);
      }, T);

      // the pod's copy holds the person's own retirement of that address: the phone knows, so the line names the retire alone
      it('is restored from a file older than the last re-key, with its history on a pod: the line names the retire', async () => {
        const s = await restored(size, { olderFile: true, pod: new Map() });
        s.back();
        expect(await until(() => (s.fresh.agent.restoreHoldStatus?.()?.answer === 'read' ? true : null), { timeout: 20_000, step: 250 }), 'the pod was never read').toBe(true);
        expect(await s.fresh.agent.cannotSpeakIn(s.circle, { historyAway: true })).toBe('retire-first');
        expect(await s.fresh.agent.cannotSpeakIn(s.circle)).toBe('retire-first');
      }, T);

      // Until the retire runs, this phone speaks from an address the members have retired: what the person writes there
      // would be shown as sent and reach nobody, also after the retire. So it is kept, says so, and goes out after it.
      it('is restored from a file older than the last re-key, and writes before it retires its other devices', async () => {
        const s = await restored(size, { olderFile: true });
        s.back(); await pull(s.bea, s.circle); await pull(s.fresh, s.circle);
        const members = [s.bea, s.cas].filter(Boolean);
        // nobody tells it: members answer a live address only, so what it holds back on is the history that does not come
        // the person writes, as both shells send a line
        const map = createAppDeliveryMap();
        const { stop: unfollow } = rehydrateDeliveryState({ eventLog: s.freshLog, deliveryMap: map, localActor: 'me' });
        const ts = Date.now(); const text = 'voor het opruimen';
        s.freshLog.append({ id: 'before-retire', type: 'chat-message', ts, actor: 'me', payload: { circleId: s.circle, text } });
        await broadcastCircleFanOut({ rawCallSkill: skill(s.fresh), circleId: s.circle, msgId: 'before-retire', text, ts, deliveryStateMap: map, signStatement: (c, m) => s.fresh.chatRail.signEntry(c, m) });
        expect([map.get('before-retire'), map.reasonOf('before-retire')], 'the line says what it waits for').toEqual(['pending', 'history-or-retire']);
        expect((await s.fresh.agent.callSkill('tasks', 'addTask', { circleId: s.circle, text: 'taak voor het opruimen' }))?.ok).toBe(true);
        // the other lanes a person acts in: a task is kept here and follows; a proposal is refused in words, not lost
        const gov = bindCircleGovernance({
          eventLog: s.freshLog, callSkill: skill(s.fresh), getPolicy: async () => ({ governance: { changeRule: 'member-vote' } }), myRef: () => s.fresh.pubKey,
          genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`, broadcast: makeGovernanceBroadcast(skill(s.fresh)),
          circleIdentityFor: s.fresh.agent.circleIdentityFor, agent: s.fresh.agent,
        });
        const propose = () => gov.propose({ circleId: s.circle, action: 'changeRule', subject: { name: 'Huisregels' }, actor: { ref: s.fresh.pubKey } });
        expect(await propose()).toMatchObject({ ok: false, outcome: 'history-loading' });
        await retireGoesThrough(s.fresh, s);
        const has = async (n) => (n.chatRail.storedStatements(s.circle) ?? []).some((x) => x.body.subject === 'before-retire');
        const hasTask = async (n) => JSON.stringify(await n.agent.callSkill('tasks', 'listOpen', { circleId: s.circle }).catch(() => null)).includes('taak voor het opruimen');
        for (const m of members) {
          expect(await until(async () => ((await has(m)) ? true : null), { timeout: 30_000, step: 250 }), 'the line did not reach a member after the retire').toBe(true);
          expect(await until(async () => ((await hasTask(m)) ? true : null), { timeout: 30_000, step: 250 }), 'the task did not reach a member after the retire').toBe(true);
        }
        expect(map.get('before-retire')).toBe('maybe-received');
        unfollow();
        await bothWays(s, s.fresh);
        let made = null;
        await until(async () => { await pull(s.fresh, s.circle); made = await propose(); return made?.proposalId ? true : null; }, { timeout: 60_000, step: 500 });
        expect(made?.proposalId, `the proposal after the retire: ${JSON.stringify(made)}`).toBeTruthy();
        for (const m of members) {
          expect(await until(async () => (JSON.stringify((await m.govRail.readVerifiedBodies(s.circle)).bodies ?? []).includes(made.proposalId) ? true : null), { timeout: 30_000, step: 250 }), 'the proposal did not reach a member').toBe(true);
        }
      }, T);

      it('is restored, then retires its other devices; the member was away', async () => {
        const s = await restored(size);
        await retire(s.fresh, s);   // with nobody to answer it is refused and said, and tapped again below
        s.back(); await pull(s.bea, s.circle);
        await retireGoesThrough(s.fresh, s);
        await bothWays(s, s.fresh);
      }, T);

      it('is restored and the search for the members\' address is cut off; the member was away', async () => {
        const s = await restored(size, { olderFile: true });
        const started = s.fresh.agent.circleAddressFor(s.circle);
        // the app is closed while it tries a later address: the listener told of the move never answers
        let cut; const reached = new Promise((res) => { cut = res; });
        s.fresh.agent.onCircleRootMoved(() => { cut(true); return new Promise(() => {}); });
        retire(s.fresh, s).catch(() => {});
        expect(await Promise.race([reached, new Promise((res) => { setTimeout(() => res(false), 60_000); })]), 'the retire never tried a later address').toBe(true);
        await stop(s.fresh);
        const again = await s.start('restored-again');
        expect(again.agent.circleAddressFor(s.circle), 'it came back at an address it was only trying').toBe(started);
        s.back(); await pull(s.bea, s.circle);
        await retireGoesThrough(again, s);
        await bothWays(s, again);
      }, T);
    });
  }
});
