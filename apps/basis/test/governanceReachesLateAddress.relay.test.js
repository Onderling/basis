/**
 * A VOTE AND A REPORT SENT WHILE A MEMBER'S CIRCLE ADDRESS WAS NOT KNOWN YET, over the relay.
 *
 * A fan reaches the members whose address the sender holds at that moment. Bram holds neither cato's nor dora's when he
 * votes and reports; their addresses land afterwards. Cato's and dora's governance catch-up is cut off here, so what
 * reaches them is what bram tells again (lateRecipientWaits.js):
 *   - cato holds bram's vote, the same signed statement under the same id, and the removal it decides holds on his device;
 *   - a report goes to dora, an admin, and never to cato, who is neither an admin nor the one who filed it.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { normalizeCirclePolicy } from '../src/v2/circlePolicy.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { EventLog } from '../src/eventLog.js';

const soon = (fn, timeout = 15_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 }).catch(() => false);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

describe('governance to a member whose address lands late', () => {
  let relay; let founder; let bram; let cato; let dora; let C;
  const logs = new Map(); let policy = null;
  let held = [];            // the address announcements of cato and dora, kept from bram while this is a list
  const direct = new Map(); // node → governance and report statements that came by a fan: { kind, hash, msgId }

  const govOf = (node) => bindCircleGovernance({
    eventLog: logs.get(node), callSkill: (...a) => node.agent.callSkill(...a),
    getPolicy: async () => policy ?? {}, myRef: () => node.pubKey,
    genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`, broadcast: makeGovernanceBroadcast((...a) => node.agent.callSkill(...a)),
    circleIdentityFor: node.agent.circleIdentityFor, spineGate: node.agent.spineGate ?? null, agent: node.agent,
    policyVersionOf: async () => 1,
  });
  const rowAt = async (node, who) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? []).find((m) => m?.webid === who.pubKey) ?? null;
  const onLog = (node, kind) => logs.get(node).query({}).filter((e) => e?.circleId === C && e?.payload?.body?.kind === kind);
  const came = (node, kind) => direct.get(node).filter((s) => s.kind === kind);

  beforeAll(async () => {
    relay = await startJourneyRelay();
    [founder, bram, cato, dora] = await Promise.all(['founder', 'bram', 'cato', 'dora'].map(async (name) => {
      const log = new EventLog({ initial: [], muted: [] });
      const n = await bootRealAgentNode(name, { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log } });
      logs.set(n, log); direct.set(n, []); return n;
    }));
    await connectNodesOverRelay([founder, bram, cato, dora], { relayUrl: relay.url });
    for (const n of [cato, dora]) {
      const inner = n._routerRef.fn;
      n._routerRef.fn = (env) => {
        const p = env?.payload ?? {};
        if (n.noCatchUp && p.subtype === 'circle-governance-catchup-batch') return undefined;
        if (p.subtype === 'circle-governance-broadcast' || p.subtype === 'circle-report-broadcast') direct.get(n).push({ kind: p.event?.body?.kind, hash: p.event?.body?.hash, sig: p.event?.sig ?? null, msgId: p.msgId, voter: p.event?.body?.payload?.voter ?? null });
        return inner?.(env);
      };
    }
    const inner = bram._routerRef.fn;
    bram._routerRef.fn = (env) => {
      const late = [cato, dora].map((n) => n.agent.circleAddressFor(C)).filter(Boolean);
      const text = JSON.stringify(env?.payload ?? {});
      if (held && env?.payload?.subtype === 'circle-address-announce' && late.some((a) => text.includes(a))) { held.push(env); return undefined; }
      return inner?.(env);
    };

    ({ groupId: C } = await createCircle(founder, { name: 'Laat', handle: 'founder' }));
    for (const [n, handle] of [[bram, 'bram'], [cato, 'cato'], [dora, 'dora']]) expect((await joinExistingCircle(founder, n, { groupId: C, handle })).joined?.ok, `${handle} joins`).toBe(true);
    await bindCircleAddresses([founder, bram, cato, dora], C);
    for (const n of [founder, bram, cato, dora]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: C });
    for (const n of [bram, cato, dora]) expect(await soon(async () => (await rowAt(founder, n))?.circleAddress), 'the founder holds every address').toBe(true);
    await founder.agent.callSkill('pinboard', 'setMemberRole', { groupId: C, memberWebid: dora.pubKey, role: 'admin' });
    policy = normalizeCirclePolicy({ governance: { removeMember: 'member-vote', changePolicy: 'any-admin' } });
    expect((await founder.agent.emitPolicyUpdate({ groupId: C, policy, version: 1 }))?.body?.hash).toBeTruthy();
    for (const n of [bram, cato, dora]) expect(await soon(() => onLog(n, 'policy-update').length > 0), 'the settings reached everyone').toBe(true);
    expect(await soon(async () => (await rowAt(bram, dora))?.role === 'admin'), 'bram knows dora is an admin').toBe(true);
    cato.noCatchUp = true; dora.noCatchUp = true;
  }, 180_000);
  afterAll(async () => { try { await teardown(founder, bram, cato, dora); } catch { /* */ } await relay?.close?.(); });

  it('a vote reaches cato once his address is known, and the removal it decides holds there; a report reaches the admin alone', async () => {
    for (const n of [cato, dora]) expect((await rowAt(bram, n))?.circleAddress ?? null, 'bram does not hold the address yet: else this proves nothing').toBe(null);
    const gF = govOf(founder); const gB = govOf(bram);
    const p = await gF.propose({ circleId: C, action: 'removeMember', subject: cato.pubKey, actor: { ref: founder.pubKey } });
    expect(await soon(async () => ((await gB.view(C))?.open ?? []).some((x) => x.proposalId === p.proposalId)), 'the proposal reached bram').toBe(true);
    await gB.vote({ circleId: C, proposalId: p.proposalId, voter: bram.pubKey, choice: 'yes' });
    expect((await gB.reports.file({ circleId: C, targetType: 'member', targetRef: cato.pubKey, reason: 'naar' })).ok).toBe(true);
    expect(await soon(() => onLog(founder, 'report-file').length === 1), 'the founder, an admin, holds the report').toBe(true);
    expect(await soon(() => onLog(founder, 'vote').some((e) => e.payload.body.payload.voter === bram.pubKey)), 'the founder holds bram\'s vote').toBe(true);
    await wait(2_000);
    expect(came(cato, 'vote').filter((v) => v.voter === bram.pubKey), 'bram\'s vote did not go to cato').toEqual([]);
    expect(came(dora, 'report-file'), 'nor the report to dora').toEqual([]);

    const late = held; held = null;
    expect(late.length, 'addresses were held back').toBeGreaterThan(0);
    for (const env of late) bram._routerRef.fn(env);

    expect(await soon(() => onLog(cato, 'vote').some((e) => e.payload.body.payload.voter === bram.pubKey)), 'cato holds bram\'s vote').toBe(true);
    const mine = onLog(bram, 'vote').find((e) => e.payload.body.payload.voter === bram.pubKey).payload;
    expect(came(cato, 'vote').filter((v) => v.voter === bram.pubKey)).toEqual([{ kind: 'vote', hash: mine.body.hash, sig: mine.sig ?? null, msgId: `gov:${mine.body.hash}`, voter: bram.pubKey }]);

    // three of the four decide it: without bram's vote the removal would decide nothing on cato's device
    const gD = govOf(dora);
    expect(await soon(async () => ((await gD.view(C))?.open ?? []).some((x) => x.proposalId === p.proposalId)), 'the proposal reached dora').toBe(true);
    expect((await gF.tally({ circleId: C, proposalId: p.proposalId }))?.enacted ?? false, 'two votes are not enough').toBe(false);
    await gD.vote({ circleId: C, proposalId: p.proposalId, voter: dora.pubKey, choice: 'yes' });
    expect(await soon(async () => { const t = await gF.tally({ circleId: C, proposalId: p.proposalId }); return t?.enacted === true || t?.closed === true; }), 'enacted').toBe(true);
    expect(await soon(async () => { const l = await cato.agent.callSkill('pinboard', 'listMyCircles', {}); return !l.circles.includes(C) && l.removed.some((r) => r.id === C); }), 'the removal holds on cato\'s device').toBe(true);

    expect(await soon(() => onLog(dora, 'report-file').length === 1), 'dora, an admin, holds the report').toBe(true);
    await wait(2_000);
    expect([came(cato, 'report-file'), onLog(cato, 'report-file')], 'the reported member never hears of it').toEqual([[], []]);
  }, 120_000);
});
