/**
 * A REMOVAL CARRIED BY A VOTE FORGED WITH A LOST DEVICE'S KEY DOES NOT STAND. Two admins decide removals together. Bram
 * proposes to remove Cato; the second yes is signed with the key of Anna's lost phone, which never reached Anna. Bram's
 * device enacts it. Then Anna removes the phone: her old address ends at a statement that does not name that yes, so the
 * vote does not count, and Cato is a member again on Bram's device as on Anna's, whatever each heard first.
 *
 * Real agents over a shared bus, the production bindings; the removal is judged by the membership gate's own read.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { signSpine } from '@onderling/core';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown } from './support/pairRealAgents.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { normalizeCirclePolicy } from '../src/v2/circlePolicy.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { EventLog } from '../src/eventLog.js';

const boot = async (label) => {
  const deviceLog = new EventLog({ initial: [], muted: [] });
  return Object.assign(await bootRealAgentNode(label, { agentOpts: { deviceLog }, verifyChatBinding: 'production', settingsLane: true }), { log: deviceLog });
};
const waits = (fn, why) => expect(until(async () => ((await fn()) ? true : null), { timeout: 20_000, step: 100 }), why).resolves.toBe(true);

describe('a removal that needs both admins, and a yes forged with a lost device\'s key', () => {
  let A; let B; let C; let G;
  afterAll(async () => { await teardown(A, B, C); });

  it('does not stand once the device is removed, on the device that enacted it and on the one that heard it later', async () => {
    [A, B, C] = await Promise.all(['anna', 'bram', 'cato'].map(boot));
    await connectNodesOverBus([A, B, C]);
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Stemmen', handle: 'bram' });
    await pairCircle(A, C, { groupId: G, handle: 'cato' });
    const own = ownAnnouncementFor({ agent: A.agent, circleId: G });
    for (const n of [A, B, C]) expect((await n.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: G, memberWebid: A.pubKey, ...own }))?.ok).toBe(true);
    const row = async (n, who) => (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === who.pubKey);
    const lane = (n) => n.govRail.storedStatements(G).map((s) => s.body);

    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const revoke = (deviceId) => A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId, circleIds: [G] });
    expect((await revoke('gone-0')).ok).toBe(true);
    const old = A.agent.circleAddressFor(G);
    for (const n of [B, C]) await waits(async () => (await row(n, A))?.circleAddresses?.includes(old), 'took the first move');

    // both admins decide removals; Bram is the second admin
    await A.settings.policies.update(G, normalizeCirclePolicy({ governance: { removeMember: 'admin-quorum', changePolicy: 'any-admin' } }));
    expect(await A.settings.lane.state(G), 'Anna states the settings').toBeTruthy();
    expect((await A.agent.callSkill('pinboard', 'setMemberRole', { groupId: G, memberWebid: B.pubKey, role: 'admin' }))?.ok).toBe(true);
    await waits(async () => (await row(B, B))?.role === 'admin' && (await B.settings.lane.headVersion(G)) === 1, 'Bram is an admin under Anna\'s settings');

    const gov = bindCircleGovernance({
      eventLog: B.log, callSkill: (...a) => B.agent.callSkill(...a), getPolicy: (cid) => B.settings.policies.get(cid), myRef: () => B.pubKey,
      genId: () => 'remove-cato', broadcast: makeGovernanceBroadcast((...a) => B.agent.callSkill(...a)),
      circleIdentityFor: B.agent.circleIdentityFor, spineGate: B.agent.spineGate ?? null, agent: B.agent, policyVersionOf: (cid) => B.settings.lane.headVersion(cid),
    });
    const p = await gov.propose({ circleId: G, action: 'removeMember', subject: C.pubKey, actor: { ref: B.pubKey } });
    expect(p?.proposalId, JSON.stringify(p)).toBeTruthy();
    expect(p.enacted ?? false, 'Bram alone carries it: this proves nothing').toBe(false);
    await waits(() => lane(A).some((b) => b.kind === 'propose'), 'Anna holds the proposal');

    // the lost phone holds the same circle key: its yes reaches Bram, never Anna
    const thief = await A.agent.circleIdentityFor(G);
    expect(thief.pubKey).toBe(old);
    const mine = lane(A).filter((b) => b.author === old);
    const tip = mine.find((b) => !mine.some((x) => x.parentHash === b.hash));
    const yes = signSpine(thief, { kind: 'vote', circleId: G, subject: p.proposalId, payload: { voter: A.pubKey, choice: 'yes', at: Date.now(), authorRef: A.pubKey }, parent: tip.hash, deps: [] });
    const hears = (n) => n._routerRef.fn({ from: old, payload: { subtype: 'circle-governance-broadcast', circleId: G, event: yes } });
    await hears(B);
    let t = null;
    await waits(async () => { t = await gov.tally({ circleId: G, proposalId: p.proposalId }); return t?.enacted === true || t?.closed === true; }, 'Bram\'s device never enacted it');
    await waits(async () => !(await row(B, C)), 'the forged yes never removed Cato at Bram: this proves nothing');

    expect((await revoke('gone-1')).rekey?.ok).toBe(true);
    for (const n of [A, B]) await waits(async () => (await row(n, A))?.retiredAddresses?.some((r) => r.address === old), 'holds the retirement');
    await hears(A);
    await waits(async () => !!(await row(B, C)), 'Cato is still removed on the device that enacted it');
    await waits(async () => !!(await row(A, C)), 'Cato is removed on the device that heard it later');
  }, 240_000);
});
