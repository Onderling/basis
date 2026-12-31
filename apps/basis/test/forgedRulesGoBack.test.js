/**
 * RULES AND SETTINGS FORGED WITH A LOST DEVICE'S KEY GO BACK. Anna's lost phone is used to change the circle's rules and
 * its settings. The change reaches Bram, whose app applies it, and never Anna's own device. Then she removes the phone:
 * her address moves and the old one ends at a statement that does not name the forged ones. Bram's app goes back to what
 * Anna set, and so does Cato: he hears the forged ones from Anna's old address only afterwards, but he may have had them
 * before from Bram's catch-up (a loaded machine is slow enough for that), and then he goes back as Bram does.
 *
 * Real agents over a shared bus, the production bindings; the shells' reaction to a membership change is their own.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { signSpine } from '@onderling/core';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown } from './support/pairRealAgents.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { EventLog } from '../src/eventLog.js';

const boot = (label) => bootRealAgentNode(label, {
  agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) }, verifyChatBinding: 'production', settingsLane: true,
});
const waits = (fn, why) => expect(until(async () => ((await fn()) ? true : null), { timeout: 20_000, step: 100 }), why).resolves.toBe(true);

describe('rules and settings forged with a lost device\'s key', () => {
  let A; let B; let C; let G;
  afterAll(async () => { await teardown(A, B, C); });

  it('go back where they were applied, once the device is removed', async () => {
    [A, B, C] = await Promise.all(['anna', 'bram', 'cato'].map(boot));
    await connectNodesOverBus([A, B, C]);
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Regels', handle: 'bram' });
    await pairCircle(A, C, { groupId: G, handle: 'cato' });
    const own = ownAnnouncementFor({ agent: A.agent, circleId: G });
    for (const n of [A, B, C]) expect((await n.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: G, memberWebid: A.pubKey, ...own }))?.ok).toBe(true);
    const row = async (n) => (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === A.pubKey);
    const purpose = async (n) => String((await n.agent.callSkill('pinboard', 'getGroupRules', { groupId: G }))?.doc?.purpose ?? '');

    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {})).mnemonic;
    const revoke = (deviceId) => A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId, circleIds: [G] });
    expect((await revoke('gone-0')).ok).toBe(true);
    const old = A.agent.circleAddressFor(G);
    for (const n of [B, C]) await waits(async () => (await row(n))?.circleAddresses?.includes(old), 'took the first move');

    const doc = (await A.agent.callSkill('pinboard', 'getGroupRules', { groupId: G })).doc;
    expect(await A.agent.callSkill('pinboard', 'editGroupRules', { groupId: G, rules: { ...doc, purpose: 'what Anna set' } })).not.toHaveProperty('error');
    expect(await A.settings.lane.state(G), 'Anna states the settings').toBeTruthy();
    for (const n of [B, C]) await waits(async () => (await purpose(n)) === 'what Anna set' && (await n.settings.lane.headVersion(G)) === 1, 'has what Anna set');

    // the lost phone holds the same circle key
    const thief = await A.agent.circleIdentityFor(G);
    expect(thief.pubKey).toBe(old);
    const mine = A.govRail.storedStatements(G).map((s) => s.body).filter((b) => b.author === old);
    const tip = mine.find((b) => !mine.some((x) => x.parentHash === b.hash));
    const settings = mine.find((b) => b.kind === 'policy-update');
    const version = Number(mine.find((b) => b.kind === 'rules-update').payload.version) + 1;
    const say = (kind, subject, payload, parent) => signSpine(thief, { kind, circleId: G, subject, payload: { ...payload, authorRef: A.pubKey }, parent, deps: [] });
    const rules = say('rules-update', `rules-v${version}`, { rules: { ...doc, purpose: 'forged' }, version }, tip.hash);
    const { authorRef, laneHeads, ...was } = settings.payload;
    const policy = say('policy-update', 'policy-v2', { ...was, version: 2 }, rules.body.hash);
    const hears = async (n) => { for (const event of [rules, policy]) await n._routerRef.fn({ from: old, payload: { subtype: 'circle-governance-broadcast', circleId: G, event } }); };
    await hears(B);
    await waits(async () => (await purpose(B)) === 'forged' && (await B.settings.lane.headVersion(G)) === 2, 'Bram\'s app applied the forged ones: without that this proves nothing');

    expect((await revoke('gone-1')).rekey?.ok).toBe(true);
    for (const n of [B, C]) await waits(async () => (await row(n))?.retiredAddresses?.some((r) => r.address === old), 'holds the retirement');
    await hears(C);
    await waits(async () => (await purpose(B)) === 'what Anna set', 'Bram still has the forged rules');
    await waits(async () => (await B.settings.lane.headVersion(G)) === 1, 'Bram still has the forged settings');
    await waits(async () => (await purpose(C)) === 'what Anna set' && (await C.settings.lane.headVersion(G)) === 1, 'Cato ends at what Anna set');

    // …and what Anna sets next, from her new address, reaches both
    expect(await A.agent.callSkill('pinboard', 'editGroupRules', { groupId: G, rules: { ...doc, purpose: 'the next one' } })).not.toHaveProperty('error');
    for (const n of [B, C]) await waits(async () => (await purpose(n)) === 'the next one', 'did not take her next change');
  }, 240_000);
});
