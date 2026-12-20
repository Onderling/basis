/**
 * THE KEPT CIRCLE LIST SAYS WHAT A LIST BUILT FROM NOTHING SAYS, after each kind of change, over the relay.
 *
 * The circle list folds every circle it names. It keeps each circle's part until that circle changes, and a write that
 * names one circle drops that circle's rosters only (rosterReadCache.js). What can go wrong is one thing: a change that
 * drops nothing, so a person goes on seeing, and a device goes on trusting, who was there before. So on cato's device,
 * with everything read and kept beforehand: after a join, a name, a role, settings, a vote that comes after the removal
 * it decides, a removal, a leave and a join as another persona, the kept answers show the change by themselves, and then
 * equal the answers after the whole window is emptied.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { removeCircleMember } from '../src/v2/circleMembershipHygiene.js';
import { normalizeCirclePolicy } from '../src/v2/circlePolicy.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { EventLog } from '../src/eventLog.js';

const soon = (fn, timeout = 12_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 }).catch(() => false);

describe('the kept circle list, against one built from nothing', () => {
  let relay; let founder; let bram; let cato; let dora; let C; let quiet;
  const logs = new Map(); const policies = new Map(); const circles = [];
  let hold = null;   // governance messages to cato, kept back while this is a list

  const govOf = (node) => bindCircleGovernance({
    eventLog: logs.get(node), callSkill: (...a) => node.agent.callSkill(...a),
    getPolicy: async (cid) => policies.get(cid)?.policy ?? {}, myRef: () => node.pubKey,
    genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`, broadcast: makeGovernanceBroadcast((...a) => node.agent.callSkill(...a)),
    circleIdentityFor: node.agent.circleIdentityFor, spineGate: node.agent.spineGate ?? null, agent: node.agent,
    policyVersionOf: async (cid) => policies.get(cid)?.version ?? null,
  });
  const state = async (circleId, governance, version) => {
    const policy = normalizeCirclePolicy({ governance });
    policies.set(circleId, { policy, version });
    expect((await founder.agent.emitPolicyUpdate({ groupId: circleId, policy, version }))?.body?.hash).toBeTruthy();
  };
  async function circleOf(name, members) {
    const { groupId } = await createCircle(founder, { name, handle: 'founder' });
    for (const [n, handle] of members) expect((await joinExistingCircle(founder, n, { groupId, handle })).joined?.ok, `${handle} joins ${name}`).toBe(true);
    const all = [founder, ...members.map(([n]) => n)];
    await bound(all, groupId);
    // each device holds every other member's address there: a vote sent to a member without one does not go to them
    const addressed = async (n) => { const rows = (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []; return all.every((m) => m === n || rows.some((r) => r?.webid === m.pubKey && r.circleAddress)); };
    for (const n of all) expect(await soon(() => addressed(n), 20_000), `every address in ${name} is known`).toBe(true);
    circles.push(groupId);
    return groupId;
  }
  const bound = async (nodes, groupId) => { await bindCircleAddresses(nodes, groupId); for (const n of nodes) await bindCircleAddressKeysFor({ agent: n.agent, circleId: groupId }); };

  /** Everything cato's device answers about circles: the list, and who is in each. */
  const seen = async () => {
    const { _sync, ...list } = await cato.agent.callSkill('pinboard', 'listMyCircles', {});
    const rosters = {};
    for (const g of circles) rosters[g] = (await cato.agent.callSkill('pinboard', 'listGroupMembers', { groupId: g }))?.members ?? null;
    return { list: { ...list, circles: [...list.circles].sort(), left: [...(list.left ?? [])].sort() }, rosters };
  };
  const member = (s, g, n) => (s.rosters[g] ?? []).find((m) => m?.webid === n.pubKey) ?? null;

  /** Read all (so it is kept), make the change, see it come WITHOUT emptying anything, then compare with a fresh build. */
  async function change(act, shows) {
    expect(shows(await seen()), 'the change is not there beforehand').toBe(false);
    await act();
    expect(await soon(async () => shows(await seen())), 'the kept answers show the change').toBe(true);
    const kept = await seen();
    cato.agent.rosterReads.invalidateAll();
    expect(kept).toEqual(await seen());
  }

  beforeAll(async () => {
    relay = await startJourneyRelay();
    [founder, bram, cato, dora] = await Promise.all(['founder', 'bram', 'cato', 'dora'].map(async (name) => {
      const log = new EventLog({ initial: [], muted: [] });
      const n = await bootRealAgentNode(name, { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log } });
      logs.set(n, log); return n;
    }));
    await connectNodesOverRelay([founder, bram, cato, dora], { relayUrl: relay.url });
    const inner = cato._routerRef.fn;
    cato._routerRef.fn = (env) => {
      if (hold && /governance/.test(String(env?.payload?.subtype ?? ''))) { hold.push(env); return undefined; }
      return inner?.(env);
    };
    quiet = await circleOf('Stil', [[bram, 'bram'], [cato, 'cato']]);
    C = await circleOf('Buurt', [[bram, 'bram'], [cato, 'cato']]);
  }, 180_000);
  afterAll(async () => { try { await teardown(founder, bram, cato, dora); } catch { /* */ } await relay?.close?.(); });

  it('a join by another member', async () => {
    await change(async () => { await joinExistingCircle(founder, dora, { groupId: C, handle: 'dora' }); await bound([founder, bram, cato, dora], C); }, (s) => !!member(s, C, dora));
  }, 60_000);

  it('a name', async () => {
    await change(() => bram.agent.callSkill('pinboard', 'setMyHandle', { handle: 'bram-nieuw' }), (s) => member(s, C, bram)?.handle === 'bram-nieuw');
  }, 60_000);

  it('a role', async () => {
    await change(() => founder.agent.callSkill('pinboard', 'setMemberRole', { groupId: C, memberWebid: dora.pubKey, role: 'admin' }), (s) => member(s, C, dora)?.role === 'admin');
  }, 60_000);

  it('a join of my own', async () => {
    let mine = null;
    await change(async () => { mine = (await createCircle(founder, { name: 'Derde', handle: 'founder' })).groupId; await joinExistingCircle(founder, cato, { groupId: mine, handle: 'cato' }); await bound([founder, cato], mine); circles.push(mine); },
      (s) => mine !== null && s.list.circles.includes(mine) && !!member(s, mine, cato));
  }, 60_000);

  it('a removal by an admin', async () => {
    await change(() => removeCircleMember({ agent: founder.agent, callSkill: (...a) => founder.agent.callSkill(...a), circleId: C, memberWebid: dora.pubKey }), (s) => !member(s, C, dora));
  }, 60_000);

  it('settings that ask a vote, and a vote that comes AFTER the removal it decides: the vote alone takes the circle off the list', async () => {
    const V = await circleOf('Stemt', [[bram, 'bram'], [cato, 'cato']]);
    await state(V, { removeMember: 'member-vote', changePolicy: 'any-admin' }, 1);
    const onLog = (n, g, kind) => logs.get(n).query({}).some((e) => e?.circleId === g && e?.payload?.body?.kind === kind);
    expect(await soon(() => onLog(cato, V, 'policy-update')), 'the settings reached cato').toBe(true);
    const holds = async () => (await cato.agent.membershipBodies(V)).some((b) => b.kind === 'evict' && b.subject === cato.pubKey);

    hold = [];
    const gF = govOf(founder); const gB = govOf(bram);
    const p = await gF.propose({ circleId: V, action: 'removeMember', subject: cato.pubKey, actor: { ref: founder.pubKey } });
    expect(await soon(async () => ((await gB.view(V))?.open ?? []).some((x) => x.proposalId === p.proposalId)), 'the proposal reached bram').toBe(true);
    await gB.vote({ circleId: V, proposalId: p.proposalId, voter: bram.pubKey, choice: 'yes' });
    const votesHeld = () => hold.filter((e) => e.payload?.event?.body?.kind === 'vote').length;
    expect(await soon(() => votesHeld() === 2), `both votes are on their way to cato, held back (${votesHeld()})`).toBe(true);
    expect(await soon(async () => { const t = await gF.tally({ circleId: V, proposalId: p.proposalId }); return t?.enacted === true || t?.closed === true; }), 'enacted').toBe(true);
    expect(await soon(holds), 'the removal landed on cato\'s device').toBe(true);
    expect((await seen()).list.circles, 'without the votes the removal decides nothing here').toContain(V);

    await change(() => { const late = hold; hold = null; for (const env of late) cato._routerRef.fn(env); }, (s) => !s.list.circles.includes(V) && s.list.removed.some((r) => r.id === V));
  }, 120_000);

  it('a leave of my own', async () => {
    const L = await circleOf('Weg', [[cato, 'cato']]);
    await change(() => cato.agent.callSkill('pinboard', 'leaveGroup', { groupId: L, confirm: true }), (s) => !s.list.circles.includes(L));
  }, 60_000);

  it('a join as another persona', async () => {
    const { groupId: P } = await createCircle(founder, { name: 'Werk', handle: 'founder' });
    await change(async () => {
      const personaId = (await cato.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
      expect((await cato.agent.callSkill('household', 'bindCirclePersona', { circleId: P, personaId, relayUrl: relay.url })).ok).toBe(true);
      const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => founder.agent.callSkill(a, o, x), circleId: P, adminPeerAddr: founder.pubKey });
      const joined = await joinCircleFromInvite({
        inviteUri: invite.uri, callSkill: (a, o, x) => cato.agent.callSkill(a, o, x), sendPeerRedeem: cato.sendPeerRedeem, handle: 'cato-werk', rulesAccepted: true, persona: personaId,
        circleAddressFor: (cid) => cato.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => cato.agent.signCircleLink?.(s, d, a) ?? null,
      });
      expect(joined?.error ?? null).toBe(null);
      await bound([founder, cato], P); circles.push(P);
    }, (s) => s.list.circles.includes(P));
  }, 60_000);

  it('a change in one circle folds that circle again for the list, and none of the others', async () => {
    const folded = []; const real = cato.agent.rosterReads.kept;
    cato.agent.rosterReads.kept = (g, self, run) => real(g, self, () => { folded.push(g); return run(); });
    try {
      await new Promise((r) => { setTimeout(r, 1500); }); await seen(); folded.length = 0;
      await change(() => founder.agent.callSkill('pinboard', 'setMemberRole', { groupId: C, memberWebid: bram.pubKey, role: 'admin' }), (s) => { const is = member(s, C, bram)?.role === 'admin'; if (is && !folded.done) folded.done = [...folded]; return is; });
    } finally { cato.agent.rosterReads.kept = real; }
    expect(folded.done).toContain(C);
    expect(folded.done.filter((g) => g !== C), 'the others are kept').toEqual([]);
    expect(quiet).toBeTruthy();
  }, 60_000);
});
