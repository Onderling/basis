/**
 * THE VOTE LANDS AFTER THE REMOVAL IT ALLOWS. Where a removal needs a vote, the roster counts it only once the proposal
 * and its votes are here too. They ride another lane, so they can come later: the removal is stored, the member is still
 * in, and then the vote makes the removal count. That moment changes who may speak as a membership statement does, so a
 * NEW governance statement runs what follows a membership change, live and in a catch-up. A repeated one does not.
 *
 * @vitest-environment node
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { makeMembershipPeerHandler, MEMBERSHIP_BROADCAST, MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';
import { normalizeCirclePolicy } from '../src/v2/circlePolicy.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { EventLog } from '../src/eventLog.js';

const members = async (node, c) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? [];
const has = async (node, c, webid) => (await members(node, c)).some((m) => m?.webid === webid);
const roleOn = async (node, c, webid) => (await members(node, c)).find((m) => m?.webid === webid)?.role ?? null;
const soon = (fn) => until(async () => ((await fn()) ? true : null), { timeout: 20_000, step: 200 }).catch(() => false);
const quiet = (ms = 2500) => new Promise((r) => { setTimeout(r, ms); });

describe('the vote lands after the removal it allows', () => {
  let relay; let nodes = []; let founder; let bram; let cato; let dora;
  const logs = new Map(); const policies = new Map();
  const govOf = (node) => bindCircleGovernance({
    eventLog: logs.get(node), callSkill: (...a) => node.agent.callSkill(...a),
    getPolicy: async (c) => policies.get(c)?.policy ?? {}, policyVersionOf: async (c) => policies.get(c)?.version ?? null,
    myRef: () => node.pubKey, genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`,
    broadcast: makeGovernanceBroadcast((...a) => node.agent.callSkill(...a)),
    circleIdentityFor: node.agent.circleIdentityFor, spineGate: node.agent.spineGate ?? null, agent: node.agent,
  });

  beforeAll(async () => {
    relay = await startJourneyRelay();
    for (const name of ['founder', 'bram', 'cato', 'dora']) {
      const deviceLog = new EventLog({ initial: [], muted: [] });
      const node = await bootRealAgentNode(name, { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog } });
      logs.set(node, deviceLog); nodes.push(node);
    }
    [founder, bram, cato, dora] = nodes;
    await connectNodesOverRelay(nodes, { relayUrl: relay.url });
    for (const n of [founder, bram]) {
      const handler = makeMembershipPeerHandler({ rail: n.agent.membershipRail }); const inner = n._routerRef.fn;
      n._routerRef.fn = (env) => (env?.payload?.subtype === MEMBERSHIP_BROADCAST ? void handler(env.from, env.payload) : inner?.(env));
    }
  }, 180_000);
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  /** A circle where Cato is voted out while Dora hears nothing; then Dora gets the membership lane, and only that. */
  async function removedButTheVoteIsNotHere(name) {
    const { groupId: c } = await createCircle(founder, { name });
    for (const [who, handle] of [[bram, 'bram'], [cato, 'cato'], [dora, 'dora']]) {
      expect((await joinExistingCircle(founder, who, { groupId: c, handle })).joined?.ok).toBe(true);
    }
    await bindCircleAddresses(nodes, c);
    await Promise.all(nodes.map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: c })));
    const policy = normalizeCirclePolicy({ governance: { removeMember: 'admin-quorum', changePolicy: 'any-admin' } });
    policies.set(c, { policy, version: 1 });
    expect((await founder.agent.emitPolicyUpdate({ groupId: c, policy, version: 1 }))?.body?.hash).toBeTruthy();
    expect((await founder.agent.callSkill('pinboard', 'setMemberRole', { groupId: c, memberWebid: bram.pubKey, role: 'admin' }))?.ok).toBe(true);
    for (const n of [bram, dora]) expect(await soon(async () => (await roleOn(n, c, bram.pubKey)) === 'admin'), 'bram is an admin').toBe(true);
    expect(await soon(() => dora.govRail.storedStatements(c).length > 0), 'dora holds the settings').toBe(true);

    const speaks = () => dora.agent.mayServeCircle(cato.agent.circleAddressFor(c), c);
    expect(await soon(speaks), 'dora knows cato as a member').toBe(true);
    const live = dora._routerRef.fn; dora._routerRef.fn = () => {};
    const gF = govOf(founder); const gB = govOf(bram);
    const p = await gF.propose({ circleId: c, action: 'removeMember', subject: cato.pubKey, actor: { ref: founder.pubKey } });
    expect(await soon(async () => ((await gB.view(c))?.open ?? []).some((x) => x.proposalId === p.proposalId)), 'the proposal reached bram').toBe(true);
    expect((await gB.vote({ circleId: c, proposalId: p.proposalId, voter: bram.pubKey, choice: 'yes' }))?.ok).toBe(true);
    expect(await soon(async () => { await gF.tally({ circleId: c, proposalId: p.proposalId }); return !(await has(founder, c, cato.pubKey)); }), 'the founder removed cato').toBe(true);
    await quiet();
    dora._routerRef.fn = live;

    const from = founder.agent.circleAddressFor(c);
    await dora.membershipCatchUp.onBatch(from, { subtype: MEMBERSHIP_CATCHUP_SUBTYPES.batch, circleId: c, statements: founder.agent.membershipRail.storedStatements(c) });
    await quiet();
    expect(await speaks(), 'the removal is here, its vote is not: still a member').toBe(true);
    const cleared = vi.spyOn(dora.agent.rosterReads, 'invalidate');
    return { c, from, speaks, votes: founder.govRail.storedStatements(c), reread: () => cleared.mock.calls.filter(([id]) => id === c).length, forget: () => cleared.mockClear() };
  }

  const roads = {
    'in a catch-up': (w) => dora.govCatchUp.onBatch(w.from, { subtype: dora.govCatchUp.subtypes.batch, circleId: w.c, statements: w.votes }),
    live: async (w) => { for (const event of w.votes) await dora._routerRef.fn({ from: w.from, payload: { subtype: 'circle-governance-broadcast', circleId: w.c, event } }); },
  };
  for (const [road, land] of Object.entries(roads)) {
    it(`${road}: the removed member may not speak any more; the same again reads nothing`, async () => {
      const w = await removedButTheVoteIsNotHere(road);
      await land(w);
      expect(await soon(async () => !(await w.speaks())), 'the vote is here: cato is out').toBe(true);
      expect(await has(dora, w.c, cato.pubKey)).toBe(false);
      await quiet(); w.forget();
      await land(w); await quiet(500);
      expect(w.reread(), 'a repeat').toBe(0);
    }, 180_000);
  }
});
