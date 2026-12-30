/**
 * basis — real Agent integration test.  v0.1.5 / OQ-1.C.
 *
 * Exercises the actual @onderling/core Agent class (NOT the mock) via
 * the InternalTransport bus.  Proves:
 *   - AgentIdentity.generate works
 *   - VaultMemory works
 *   - Agent.register + Agent.invoke roundtrip works
 *   - basis's callSkill interface still surfaces the right
 *     payload shape to the dispatch pipeline
 *
 * Part G (2026-06-17) — the household surface is now backed by the REAL
 * `apps/household` agent (skillRegistry.js skills over an ItemStore), not the
 * chore-vocab inline mock.  These tests assert the REAL household vocab:
 *   - seed items: Milk (shopping), Post a parcel (errand), Vacuum living
 *     room (task) — demo data, asked for with `seedDemoData: true`
 *   - markComplete({match}) (keyword/id), not markComplete({choreId})
 *   - the household reply in the translator's words ("✓ Marked complete: <text>" in English)
 *
 * This test runs in the node env (default vitest); the same code also runs
 * in the browser bundle (verified by `vite build` + the dev-server smoke).
 */
import { describe, it, expect, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';

import { createRealHouseholdAgent } from '../src/web/realAgent.js';
// Every shell hands the agent its translator; the replies below are read in English.
import { tEn } from './support/bundleTranslator.js';
import { nknAlwaysOn } from './support/nknChoices.js';
import { makeNknChoiceStore } from '../src/v2/nknSwitch.js';
import { PeerGraph, AgentIdentity } from '@onderling/core';
import { populateAdminAddressesFromInvite } from '../src/core/wizards/joinGroupState.js';

// a circle the shell has open: an op that names none means it (there is no bucket for a call that names no circle)
const OPEN = { getActiveCircleId: () => 'c-home' };

describe('createRealHouseholdAgent — Agent boot + skill dispatch', () => {
  it("listOpen returns the 3 seed household items via real Agent.invoke roundtrip", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true });
    const r = await a.callSkill('household', 'listOpenItems', {});
    expect(r.items.length).toBe(3);
    expect(r.items.map((c) => c.label).sort()).toEqual([
      'Milk', 'Post a parcel', 'Vacuum living room',
    ]);
    // Structured list items carry the renderer fields (id/label/type/state).
    expect(r.items.every((it) => it.id && it.label && it.type && it.state === 'open')).toBe(true);
  });

  it("listOpen({type}) filters to one list-type", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true });
    const r = await a.callSkill('household', 'listOpenItems', { type: 'shopping' });
    expect(r.items.map((it) => it.label)).toEqual(['Milk']);
  });

  it("markComplete({match}) flips state + listOpen reflects it", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true, t: tEn });
    const done = await a.callSkill('household', 'markComplete', { match: 'Milk' });
    expect(done).toMatchObject({
      ok: true, message: '✓ Marked complete: Milk', text: 'Milk',
    });
    expect(typeof done.itemId).toBe('string');
    expect(done._sync).toBeTruthy();
    const list = await a.callSkill('household', 'listOpenItems', {});
    expect(list.items.length).toBe(2);
    expect(list.items.find((c) => c.label === 'Milk')).toBeUndefined();
  });

  it("markComplete with no match returns ok:false with the skill's message", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, t: tEn });
    const r = await a.callSkill('household', 'markComplete', { match: 'nope-zzz' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Couldn't find an open item/);
  });

  it("markComplete with >1 candidate surfaces the disambiguation list (acts on NONE)", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true, t: tEn });
    // 'a' appears in "Post a parcel" + "Vacuum living room" → ambiguous.
    const r = await a.callSkill('household', 'markComplete', { match: 'a' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/More than one match/);
    // …and NOTHING was completed — both candidates are still open.
    const list = await a.callSkill('household', 'listOpenItems', {});
    expect(list.items.find((c) => c.label === 'Post a parcel')).toBeTruthy();
    expect(list.items.find((c) => c.label === 'Vacuum living room')).toBeTruthy();
  });

  it("markComplete with exactly ONE candidate resolves + acts", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true, t: tEn });
    // 'Milk' is unique → completes it (single-match resolve, not a disambiguation prompt).
    const r = await a.callSkill('household', 'markComplete', { match: 'Milk' });
    expect(r).toMatchObject({ ok: true, message: '✓ Marked complete: Milk', text: 'Milk' });
    const list = await a.callSkill('household', 'listOpenItems', {});
    expect(list.items.find((c) => c.label === 'Milk')).toBeUndefined();
  });

  // A task is the tasks app's (one owner per op): it is claimed by its id. (Household's claim-by-words, which asked
  // which one when two matched, went with household's task noun; claiming by words is its own row.)
  it("two tasks with the same word: claiming one by its id claims that one only", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, t: tEn });   // tasks go to the open circle: there is no default one
    const paint = await a.callSkill('tasks', 'addTask', { text: 'paint the fence' });
    await a.callSkill('tasks', 'addTask', { text: 'mend the fence' });
    const items = (await a.callSkill('tasks', 'listOpen', { text: 'fence' })).items;
    const target = items.find((t) => (t.label ?? t.text) === 'paint the fence') ?? paint;
    const r = await a.callSkill('tasks', 'claimTask', { id: target.id ?? target.itemId });
    expect(r.ok).not.toBe(false);
    const after = (await a.callSkill('tasks', 'listOpen', { text: 'fence' })).items;
    const mend = after.find((t) => (t.label ?? t.text) === 'mend the fence');
    expect(mend.claimedBy ?? mend.assignee ?? null).toBeFalsy();
  });

  it("addItem + a task (the tasks app's addTask) + its claim round-trip through the real skills", async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, t: tEn });
    const add = await a.callSkill('household', 'addItem', { circleId: 'c-home', type: 'shopping', text: 'Bread' });
    expect(add).toMatchObject({ ok: true, text: 'Bread' });
    expect(add.message).toMatch(/Bread/);

    await a.callSkill('tasks', 'addTask', { text: 'Fix the leaky tap' });
    const task = (await a.callSkill('tasks', 'listOpen', { text: 'leaky' })).items[0];
    expect(task.label ?? task.text).toBe('Fix the leaky tap');
    const claim = await a.callSkill('tasks', 'claimTask', { id: task.id });
    expect(claim.ok).not.toBe(false);
    expect(claim.message).toMatch(/claimed/i);
  });

  it("exposes a transport-NEUTRAL isPeerReachable() (false when no transport connected)", async () => {
    const a = await createRealHouseholdAgent();
    // Regression for the NKN-only gate bug: the fan-out reachability check must
    // reflect ANY peer transport (NKN or relay), not just `peer.status`. With no
    // transport connected it's false; the point is it's a single neutral check.
    expect(typeof a.isPeerReachable).toBe('function');
    expect(a.isPeerReachable()).toBe(false);
  });

  it("meta exposes host + chat agent addresses + transport name", async () => {
    const a = await createRealHouseholdAgent();
    expect(typeof a.meta.hostAddress).toBe('string');
    expect(a.meta.hostAddress.length).toBeGreaterThan(0);
    expect(a.meta.chatAddress).not.toBe(a.meta.hostAddress);   // distinct identities
    expect(a.meta.transport).toBe('internal');
  });

  it('reset() restores the seed household state', async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true });
    // Part G — state()/reset() are now async (ItemStore-backed).
    await a.callSkill('household', 'markComplete', { match: 'Milk' });
    let open = await a.state();
    expect(open.find((c) => c.text === 'Milk')).toBeUndefined();
    await a.reset();
    open = await a.state();
    expect(open.find((c) => c.text === 'Milk')).toBeTruthy();
  });

  it("rejects unknown appOrigin", async () => {
    const a = await createRealHouseholdAgent();
    // Post-slice-2b: 'pinboard' is now a wired branch (real
    // NeighbourhoodAgent).  Use a genuinely unrecognised origin to
    // verify the throw still fires for unknown apps.
    await expect(a.callSkill('not-a-real-app', 'listOpen', {})).rejects.toThrow(
      /unknown appOrigin/,
    );
  });

  it("routes the 'calendar' app-origin to the host's calendar_* skills (shared, not shell-only)", async () => {
    // Regression for the gate-parity gap: calendar used to throw "unknown
    // appOrigin" in the shared agent — routing lived only in the web/main.js
    // shell, so the v2 circle launcher + mobile (both use the bare agent)
    // failed every calendar gate verb.  The lift puts calendar→household/
    // calendar_* routing HERE, so ALL surfaces reach calendar.
    const a = await createRealHouseholdAgent();
    // Use a RELATIVE future date — listEvents filters to [now, now+90d), so a
    // hardcoded absolute `when` becomes a time-bomb the moment real time passes
    // it (mirrors journeys-mobile.test.js:332 "regardless of the test clock").
    const add = await a.callSkill('calendar', 'addEvent', {
      title: 'Lunch', when: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    expect(add).toBeTruthy();
    expect(add.ok).not.toBe(false);                  // did NOT throw / fail-route

    const list = await a.callSkill('calendar', 'listEvents', {});
    const items = list?.items ?? [];
    expect(items.some((e) => (e.label ?? e.title ?? '').includes('Lunch'))).toBe(true);
  });

  it('task-less base: getMyTasks on an unknown circle → empty list, not an error', async () => {
    // A circle with no tasks circle yet: bundleResolver can't resolve the circle,
    // so the real list skill answers {error:'circleId required'}.  For a READ-only
    // list op that's not a failure (there's nothing to list) — the adapter
    // normalises it to {items: []} so the circle screen renders "no tasks"
    // instead of an error bubble.
    const a = await createRealHouseholdAgent();
    const r = await a.callSkill('tasks', 'getMyTasks', { circleId: 'ghost-circle-xyz' });
    expect(r).toBeTruthy();
    expect(r.error).toBeUndefined();
    expect(Array.isArray(r.items)).toBe(true);
    expect(r.items).toHaveLength(0);
  });
});

describe('createRealHouseholdAgent — pipeline integration', () => {
  it("works as a drop-in for mockAgent in the basis pipeline", async () => {
    const {
      parseInput, mergeManifests, resolveDispatch, runDispatch,
      renderReply, Thread,
    } = await import('../src/index.js');

    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true, t: tEn });
    const catalogue = mergeManifests([{ manifest: a.manifest }]);
    const thread  = new Thread();

    // /list shopping  → the real household list op (type-only body).
    thread.addUserMessage('/list shopping');
    const r1 = resolveDispatch(parseInput('/list shopping', catalogue), catalogue);
    const reply1 = await runDispatch(r1, a.callSkill);
    const rendered1 = renderReply(reply1, {
      appOrigin: r1.appOrigin,
      manifestsByOrigin: { household: a.manifest },
    });
    thread.addShellMessage(rendered1, { opId: r1.opId });
    expect(rendered1.kind).toBe('list');
    expect(rendered1.items.map((i) => i.label)).toEqual(['Milk']);

    // /done Milk  → markComplete({match:'Milk'}) via the real skill.
    thread.addUserMessage('/done Milk');
    const r2 = resolveDispatch(parseInput('/done Milk', catalogue), catalogue);
    const reply2 = await runDispatch(r2, a.callSkill);
    const rendered2 = renderReply(reply2);
    thread.addShellMessage(rendered2);
    expect(rendered2.kind).toBe('text');
    expect(rendered2.text).toBe('✓ Marked complete: Milk');
  });
});

// ── T5.2d — secure-mesh seams: rendezvous + runtime transport injection ──────
// The unified secure-mesh factory's surface is forwarded through realAgent so a
// shell can opt into direct WebRTC rendezvous and inject a runtime-built
// transport (basis-mobile's mDNS). Rendezvous ENABLEMENT registering on
// the router is proven at the secure-agent layer (createSecureAgent.test); here
// we prove the realAgent WIRING: the passthroughs exist and connectPeerTransport
// plumbs `rendezvous` without breaking the peer connect.
describe('createRealHouseholdAgent — T5.2d secure-mesh seams', () => {
  function makeFakeNkn({ address = 'app.fake.test' } = {}) {
    const instance = {
      addr: address, sends: [],
      handlers: { connect: [], message: [], error: [] },
      on(event, cb) { (this.handlers[event] ??= []).push(cb); },
      async send(to, payload) { this.sends.push({ to, payload }); },
      close() {},
    };
    return {
      Client: function () {
        queueMicrotask(() => { for (const cb of instance.handlers.connect) cb(); });
        return instance;
      },
      _instance: instance,
    };
  }

  it('forwards the secure-mesh seams onto the returned surface', async () => {
    const a = await createRealHouseholdAgent();
    for (const m of [
      'addSecureTransport', 'removeSecureTransport',
      'enableSecureRendezvous', 'upgradeToRendezvous', 'isRendezvousActive',
    ]) {
      expect(typeof a[m]).toBe('function');
    }
  });

  it('connectPeerTransport({rendezvous:true}) connects the peer and enables rendezvous (best-effort)', async () => {
    const a = await createRealHouseholdAgent({ nknChoices: nknAlwaysOn() });
    await a.connectPeerTransport({ nknLib: makeFakeNkn({ address: 'app.fake.rdv' }), rendezvous: true });
    // peer transport is up …
    expect(a.peer?.address).toBeTruthy();
    // … and the rendezvous probe is wired through (no open DataChannel yet → false, but callable).
    expect(a.isRendezvousActive('some.peer')).toBe(false);
  });

  it('connectPeerTransport without rendezvous still connects (no regression)', async () => {
    const a = await createRealHouseholdAgent({ nknChoices: nknAlwaysOn() });
    await a.connectPeerTransport({ nknLib: makeFakeNkn({ address: 'app.fake.plain' }) });
    expect(a.peer?.address).toBeTruthy();
  });

  // NKN runs only while the person has it on (decision 2026-12-03, "NKN per persona"): no choice, no client
  it('connectPeerTransport opens no NKN client while the person has not switched NKN on', async () => {
    const lib = makeFakeNkn({ address: 'app.fake.off' });
    let made = 0;
    const counted = { Client: function (o) { made += 1; return lib.Client.call(this, o); } };
    const a = await createRealHouseholdAgent({ nknChoices: { read: async () => ({}) } });
    await a.connectPeerTransport({ nknLib: counted });
    expect(made).toBe(0);
    expect(a.peer?.address ?? null).toBeNull();
  });

  // the agent's stop (the shells' dispose → sa.shutdown) stops the NKN followers: a later look opens nothing
  it('after the agent stops, a later look opens no NKN client', async () => {
    const lib = makeFakeNkn({ address: 'app.fake.stop' });
    let made = 0;
    const counted = { Client: function (o) { made += 1; return lib.Client.call(this, o); } };
    const a = await createRealHouseholdAgent({ nknChoices: nknAlwaysOn() });
    await a.connectPeerTransport({ nknLib: counted });
    expect(made).toBe(1);
    await a.sa.shutdown();
    await a.connectPeerTransport({ nknLib: counted });
    expect(made).toBe(1);
  });

  // an invite made with no connection point carries the persona's NKN address and keeps NKN on for that persona until
  // the invite ends (decision 2026-12-03); the shared invite code asks the agent, no shell computes the address
  it("an invite with no connection point switches its persona's NKN on and carries the address", async () => {
    const lib = makeFakeNkn({ address: 'app.fake.invite' });
    let made = 0;
    const counted = { Client: function (o) { made += 1; return lib.Client.call(this, o); } };
    const m = new Map();
    const choices = makeNknChoiceStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); } });
    const a = await createRealHouseholdAgent({ nknChoices: choices });
    await a.connectPeerTransport({ nknLib: counted });
    expect(made).toBe(0);
    const until = Date.now() + 3600_000;
    // with a connection point and NKN off: no address, nothing switched on
    expect(await a.inviteNkn({ circleId: 'circle-x', inviteId: 'code-0', until, noConnectionPoint: false })).toEqual({ nknAddr: null, keptOn: false });
    expect(made).toBe(0);
    const r = await a.inviteNkn({ circleId: 'circle-x', inviteId: 'code-1', until, noConnectionPoint: true });
    expect(r.keptOn).toBe(true);
    expect(typeof r.nknAddr).toBe('string');
    await vi.waitFor(() => expect(made).toBe(1)); // the client starts after the answer, in its own time
    expect((await choices.read()).default.invites).toEqual({ 'code-1': { period: 'invite', until, circleId: 'circle-x' } });
    // its end (a revoke, a spent use) is the follower's prune at the next look: the next test
  });

  // nothing a person does waits on NKN: the invite's answer comes while the NKN client is still starting (real NKN
  // takes minutes); the choice is stored and the reader says on, the client comes up in its own time
  it('an invite with no connection point answers while the NKN start has not finished', async () => {
    let made = 0;
    const neverConnects = { Client: function () { made += 1; return { addr: 'app.fake.slow', on() {}, async send() {}, close() {} }; } };
    const m = new Map();
    const choices = makeNknChoiceStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); } });
    const a = await createRealHouseholdAgent({ nknChoices: choices });
    await a.connectPeerTransport({ nknLib: neverConnects });
    const until = Date.now() + 3600_000;
    const answered = a.inviteNkn({ circleId: 'circle-s', inviteId: 'code-s', until, noConnectionPoint: true });
    const r = await Promise.race([answered, new Promise((res) => setTimeout(() => res('waited'), 1000))]);
    expect(r).not.toBe('waited');
    expect(r.keptOn).toBe(true);
    expect(typeof r.nknAddr).toBe('string');
    await vi.waitFor(() => expect(made).toBe(1)); // the start is under way, still unfinished
  });

  // an invite that ends sooner (revoked by a rotation, or its uses spent) ends its NKN choice: the agent asks the code's
  // state through the waist at each look of its NKN follower and after a rotate or a redeem
  it("a revoked invite's NKN choice is gone at the next look", async () => {
    const lib = makeFakeNkn({ address: 'app.fake.revoked' });
    const m = new Map();
    const choices = makeNknChoiceStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); } });
    const a = await createRealHouseholdAgent({ nknChoices: choices });
    await a.connectPeerTransport({ nknLib: lib });
    const created = await a.callSkill('pinboard', 'createGroupV2', { name: 'R', rules: {} });
    expect(created?.error ?? null).toBeNull();
    const circleR = created?.groupId;   // the create mints the id (core foundingId.js)
    const code = (await a.callSkill('pinboard', 'getCurrentMembershipCode', { groupId: circleR }))?.code;
    expect(typeof code).toBe('string');
    const r = await a.inviteNkn({ circleId: circleR, inviteId: code, until: Date.now() + 3600_000, noConnectionPoint: true });
    expect(r.keptOn).toBe(true);
    expect(Object.keys((await choices.read()).default?.invites ?? {})).toEqual([code]);
    // the admin rotates: the old code is superseded, so the invite it was in has ended
    await a.callSkill('pinboard', 'rotateMyGroupCode', { groupId: circleR });
    let left = null;
    for (let i = 0; i < 50; i += 1) {
      left = await choices.read();
      if (!left?.default?.invites) break;
      await new Promise((res) => setTimeout(res, 20));
    }
    expect(left?.default?.invites ?? null, 'the ended invite still keeps NKN on').toBeNull();
    expect(a.peer?.address ?? null).toBeNull();
  });

  // THE ROUTER'S ONE VIEW OF PEER ADDRESSES: the shell hands its peer graph late (a getter: the graph is sealed with the
  // agent's own content key, so it is built after the agent) and the agent attaches it to the router. Composed as the
  // phone composes it (it attached nothing before): a join put the invite's admin addresses in the graph, and a send to
  // that admin over NKN leaves for the admin's NKN address, not for its key.
  it("a send to an invite's admin leaves for its NKN address (the shell's graph, handed late)", async () => {
    const lib = makeFakeNkn({ address: 'app.fake.joiner' });
    let graph = null;
    const a = await createRealHouseholdAgent({ nknChoices: nknAlwaysOn(), peerGraph: () => graph, allowAddressFallback: true });
    graph = new PeerGraph();
    await a.connectPeerTransport({ nknLib: lib });
    const adminKey = (await AgentIdentity.generate(new VaultMemory())).pubKey;
    await populateAdminAddressesFromInvite({ peerGraph: graph, invite: { adminPeerAddr: adminKey, adminNknAddr: 'onderling.admin-nkn-address' } });
    // a direct send to the admin, its route chosen by the router (address fallback on: no circle or contact names it yet)
    a.sendPeerMessage(adminKey, { type: 'p2p-chat', subtype: 'calendar-cancel', eventId: 'e1', sentAt: Date.now() }).catch(() => {});   // its delivery answer is not waited for
    for (let k = 0; k < 100 && !lib._instance.sends.length; k += 1) await new Promise((res) => setTimeout(res, 20));
    const tos = lib._instance.sends.map((x) => x.to);
    expect(tos.length, 'nothing left over NKN').toBeGreaterThan(0);
    expect(tos.every((to) => String(to).includes('onderling.admin-nkn-address')), `left for: ${tos.join(' ')}`).toBe(true);
  });

  it('connectPeerTransport requires nknLib OR relayUrl (nothing to connect → throws)', async () => {
    const a = await createRealHouseholdAgent();
    await expect(a.connectPeerTransport({})).rejects.toThrow(/nknLib and\/or relayUrl/);
  });

  it('connectPeerTransport relay-only (no nknLib) pins transportMode to relay — local-first LAN path', async () => {
    const a = await createRealHouseholdAgent();
    // No nknLib: the NKN peer transport must NOT be required. A bad relay URL fails best-effort
    // (no throw), and since relay was the only transport the mode is pinned to 'relay'.
    await a.connectPeerTransport({ relayUrl: 'ws://127.0.0.1:0' });
    expect(a.transportMode).toBe('relay');
  });
});

// ── OBJ-2 (S1a/S1c) — household no-pod cross-device item sync wiring ──────────
// The keystone adapter + household substrate stack + mirror are unit-tested in
// their own suites; here we prove the realAgent INTEGRATION: the roster hooks
// are exposed and an inbound tagged household-item envelope routes through the
// adapter → notify-envelope → mirror → the household store.
describe('createRealHouseholdAgent — OBJ-2 household no-pod sync (S1a/S1c)', () => {
  it('exposes the sync roster hooks + seam', async () => {
    const a = await createRealHouseholdAgent();
    expect(typeof a.addCirclePeer).toBe('function');
    expect(typeof a.removeHouseholdPeer).toBe('function');
    expect(typeof a.householdSync?.handleInbound).toBe('function');
    // no default circle: the seam names none, and holds no mirror of a bucket that belongs to no circle
    expect(a.householdSync.circleId).toBeUndefined();
    expect(a.householdSync.mirrorFor('household')).toBe(null);
  });

  it('addCirclePeer / removeHouseholdPeer feed the mirror roster + return it', async () => {
    const a = await createRealHouseholdAgent();
    const after = await a.addCirclePeer('c1', 'peerB');
    expect(after).toContain('peerB');
    expect(a.listHouseholdPeers('c1')).toContain('peerB');
    await a.removeHouseholdPeer('c1', 'peerB');
    expect(a.listHouseholdPeers('c1')).not.toContain('peerB');
    // a peer for no circle is refused: there is no bucket to pair it into
    await expect(a.addCirclePeer('peerC')).rejects.toThrow(/circle-required/);
  });

  it('exposes householdSelfAddr — this device\'s shareable household address', async () => {
    const a = await createRealHouseholdAgent();
    expect(typeof a.householdSelfAddr).toBe('string');
    expect(a.householdSelfAddr.length).toBeGreaterThan(0);
    expect(a.householdSync.selfAddr).toBe(a.householdSelfAddr);
  });

  it('manually-paired peers PERSIST across a reload (same vault → re-fed on boot)', async () => {
    const chatVault = new VaultMemory();
    // The owner-root vault persists across the "reload" too — a device that keeps its chat vault but
    // loses its identity root is not a reboot, it is a different person picking up the storage, and
    // the vault-at-rest layer deliberately starts such a vault clean (the fingerprint-bound sentinel).
    const ownerRootVault = new VaultMemory();
    const a = await createRealHouseholdAgent({ chatVault, ownerRootVault });
    await a.addCirclePeer('c1', 'peerPersisted');
    expect(a.listHouseholdPeers('c1')).toContain('peerPersisted');
    // "reload": a fresh agent on the SAME vaults re-feeds the saved pairing when the circle's mirror opens.
    const a2 = await createRealHouseholdAgent({ chatVault, ownerRootVault });
    expect(await a2.listCirclePeers('c1')).toContain('peerPersisted');
    // remove persists too.
    await a2.removeHouseholdPeer('c1', 'peerPersisted');
    const a3 = await createRealHouseholdAgent({ chatVault, ownerRootVault });
    expect(await a3.listCirclePeers('c1')).not.toContain('peerPersisted');
  });

  it('an inbound household-item envelope mirrors into the household store', async () => {
    const a = await createRealHouseholdAgent();
    await a.ensureCircleSync('c1');   // the circle is open (a circle is wired when it is opened, never by default)
    const consumed = a.householdSync.handleInbound('peerB', {
      __ntfyEnv: {
        kind:      'household-item',
        ref:       'pseudo-pod://peerB/household/circles/c1/items/REMOTE1',
        etag:      'e1',
        _v:        1,
        fromActor: 'peerB',
        payload:   { id: 'REMOTE1', type: 'task', text: 'Synced eggs', addedBy: 'webid:bob' },
      },
    });
    expect(consumed).toBe(true);
    await new Promise((r) => setTimeout(r, 15));
    const open = await a.callSkill('household', 'listOpenItems', { circleId: 'c1' });
    expect(open.items.some((i) => i.label === 'Synced eggs')).toBe(true);
  });

  it('handleInbound leaves non-envelope peer messages for the shell router', async () => {
    const a = await createRealHouseholdAgent();
    expect(a.householdSync.handleInbound('peerB', { someDM: 'hi' })).toBe(false);
  });

  it('the unsigned mirror carry stays DELETED — a write never reaches mirror.publishItem', async () => {
    // This test used to pin the opposite (publish-on-write over the unsigned mirror). That carry is
    // deleted: production fan is the SIGNED items lane, proven end-to-end by appTaskFanTwoDevice +
    // appCircleFanOfflineDelivery (real joins, real wire, store-head assertions). What must not
    // regress HERE is the closure itself: even with a hand-paired transport peer, a write on a
    // no-lane composition calls no mirror publish — there is no unsigned fallback left to take.
    const a = await createRealHouseholdAgent();
    await a.addCirclePeer('c1', 'peerB');
    const spy = vi.spyOn(a.householdSync.mirrorFor('c1'), 'publishItem');
    await a.callSkill('household', 'addItem', { circleId: 'c1', type: 'shopping', text: 'Buy milk' });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('createRealHouseholdAgent — L3 uniform wired path (default; legacy registry retired)', () => {
  it('household ops route to the dissolved CircleItemStore cores by default', async () => {
    const a = await createRealHouseholdAgent(OPEN);
    await a.callSkill('household', 'addItem', { type: 'shopping', text: 'milk' });
    const open = await a.callSkill('household', 'listOpenItems', { type: 'shopping' });
    expect(open.items.map((i) => i.label)).toContain('milk');          // adapted render shape {items:[{label}]}
  });

  it('listOpen without a type returns every OPEN item across list-types (the legacy no-type call)', async () => {
    const a = await createRealHouseholdAgent({ ...OPEN, seedDemoData: true });
    const open = await a.callSkill('household', 'listOpenItems', {});
    // seed: Milk (shopping) + Post a parcel (errand) + Vacuum living room (task) — all three.
    expect(open.items.map((i) => i.label).sort()).toEqual(['Milk', 'Post a parcel', 'Vacuum living room']);
  });


});
