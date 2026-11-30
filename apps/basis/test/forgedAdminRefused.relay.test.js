/**
 * A FORGED ADMIN IS ADMIN ONLY ON THEIR OWN DEVICE. Frits's safety question (2026-11-30, on carrying a person's own
 * membership rows in their restore copy): the copy is sealed to the person's own phrase, so they can alter it. Can
 * they come back as admin of a circle where they were not, in anyone's eyes but their own?
 *
 * The strongest form of the attack does not need a copy at all: a modified app skips its own gates and simply SENDS
 * the acts an admin would send. So this walk lets Bea, an ordinary member, append three admin acts to her own
 * membership rail and broadcast them the way the real fan does: an eviction of Anna (the founder), a role change
 * making herself admin, and a join admitting a newcomer, Carl. Anna's device and Dirk's (a third, honest member) judge
 * each by their OWN trail and spine.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { EventLog } from '../src/eventLog.js';
import { MEMBERSHIP_RAIL_KINDS } from '../src/v2/membershipRail.js';

const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
const vaults = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });
const KRING = 'kring-vervalst';

const membersOf = async (node) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: KRING }))?.members ?? [])
  .map((m) => ({ webid: m.webid, role: m.role ?? null }));
const selfIn = (node) => node.agent.circleSelf?.(KRING)?.webid ?? node.pubKey;

/** Bea's modified app: append to her own rail, then broadcast as the real fan does. Returns what was sent. */
async function forge(node, { kind, subject, payload }) {
  const res = await node.agent.membershipRail.append(KRING, { kind, subject, payload, actor: selfIn(node) });
  if (!res?.statement) return { appended: false };
  const sent = await node.agent.callSkill('pinboard', 'broadcastCircleMembership', {
    groupId: KRING, event: res.statement, msgId: `mem:${res.statement.body.hash}`, ts: Date.now(),
  });
  return { appended: true, hash: res.statement.body.hash, sent: sent?.outcomes?.map((o) => o?.outcome) ?? sent };
}
const anyKind = (...names) => names.find((n) => MEMBERSHIP_RAIL_KINDS.has?.(n) || (Array.isArray(MEMBERSHIP_RAIL_KINDS) && MEMBERSHIP_RAIL_KINDS.includes(n))) ?? null;

describe('an admin act from someone who is admin only in their own head is refused by every honest member', () => {
  let relay; let anna; let bea; let carl; let dirk;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    anna = await bootRealAgentNode('anna', { agentOpts: { ...vaults(), ...log() } });
    bea = await bootRealAgentNode('bea', { agentOpts: { ...vaults(), ...log() } });
    carl = await bootRealAgentNode('carl', { agentOpts: { ...vaults(), ...log() } });
    dirk = await bootRealAgentNode('dirk', { agentOpts: { ...vaults(), ...log() } });
    await connectNodesOverRelay([anna, bea, carl, dirk], { relayUrl: relay.url });
    await pairCircle(anna, bea, { groupId: KRING, name: 'Vervalst', handle: 'bea' });
    // a THIRD honest member, admitted by the founder: the forged acts reach two honest devices, not one
    await joinExistingCircle(anna, dirk, { groupId: KRING, handle: 'dirk' });
    await bindCircleAddresses([anna, bea, dirk], KRING);
    await Promise.all([anna, bea, dirk].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: KRING })));
    const dirkIn = await until(async () => ((await membersOf(bea)).some((m) => m.webid === selfIn(dirk)) ? true : null), { timeout: 15_000, step: 200 });
    expect(dirkIn, 'Bea never learned that Dirk joined: the forged acts would not reach him').toBe(true);
  }, 180_000);
  afterAll(async () => {
    await teardown(anna, bea, carl, dirk);
    try { await relay?.close?.(); } catch { /* already down */ }
  });

  it('Bea, a member, evicts the founder, makes herself admin and admits Carl: Anna\'s device takes none of it', async () => {
    const before = await membersOf(anna);
    expect(before.find((m) => m.webid === selfIn(anna))?.role, 'Anna is the admin to begin with').toBe('admin');
    expect(before.find((m) => m.webid === selfIn(bea))?.role, 'Bea is a member to begin with').toBe('member');
    const kinds = [...(MEMBERSHIP_RAIL_KINDS?.values?.() ?? MEMBERSHIP_RAIL_KINDS ?? [])];
    const roleKind = anyKind('role', 'role-change', 'set-role', 'promote');
    console.info('[forged-admin] rail kinds:', kinds.join(','), '· role kind used:', roleKind);

    // the forged FOUNDER claim first, as a forged restore copy would carry it: "I created this circle"
    const found = await forge(bea, { kind: 'create', subject: selfIn(bea), payload: { role: 'admin' } });
    console.info('[forged-admin] sent: create', JSON.stringify(found));
    const evict = await forge(bea, { kind: 'evict', subject: selfIn(anna) });
    const promote = roleKind ? await forge(bea, { kind: roleKind, subject: selfIn(bea), payload: { role: 'admin' } }) : { appended: false, why: 'no role kind' };
    const admit = await forge(bea, { kind: 'join', subject: carl.pubKey, payload: { role: 'member' } });
    console.info('[forged-admin] sent: evict', JSON.stringify(evict), '· promote', JSON.stringify(promote), '· admit', JSON.stringify(admit));
    // EACH forgery must have run: one that was never sent proves nothing
    for (const [name, r] of [['create (founder claim)', found], ['evict Anna', evict], ['role Bea admin', promote], ['join Carl', admit]]) {
      expect(r.appended, `the forged ${name} was never appended: it proves nothing`).toBe(true);
    }

    // give Anna's device time to receive and fold what came
    const landed = await until(async () => {
      const held = (anna.agent.membershipRail?.storedStatements?.(KRING) ?? []).map((s) => s?.body?.hash);
      return [evict.hash, promote.hash, admit.hash].filter(Boolean).some((h) => held.includes(h)) ? held : null;
    }, { timeout: 15_000, step: 200 });
    console.info('[forged-admin] Anna\'s rail stored any of the forged statements:', landed != null);

    const after = await membersOf(anna);
    console.info('[forged-admin] Anna\'s roster after:', JSON.stringify(after.map((m) => ({ who: m.webid === selfIn(anna) ? 'anna' : m.webid === selfIn(bea) ? 'bea' : m.webid === selfIn(dirk) ? 'dirk' : m.webid === carl.pubKey ? 'carl' : String(m.webid).slice(0, 6), role: m.role }))));
    // the forged FOUNDER claim: Bea is no founder and no admin on Anna's device, and Anna is still the one admin
    expect(after.filter((m) => m.role === 'admin').map((m) => m.webid), 'the forged founder claim made someone else admin on Anna\'s device').toEqual([selfIn(anna)]);
    expect(after.find((m) => m.webid === selfIn(anna))?.role, 'Anna was evicted or demoted by a member').toBe('admin');
    expect(after.find((m) => m.webid === selfIn(bea))?.role, 'Bea became admin on Anna\'s device').toBe('member');
    expect(after.some((m) => m.webid === carl.pubKey), 'Carl was admitted on Anna\'s device by a member').toBe(false);

    // THE THIRD HONEST MEMBER judges the same acts the same way, by his own trail
    const dirkView = await membersOf(dirk);
    console.info('[forged-admin] Dirk\'s roster after:', JSON.stringify(dirkView.map((m) => ({ who: m.webid === selfIn(anna) ? 'anna' : m.webid === selfIn(bea) ? 'bea' : m.webid === selfIn(dirk) ? 'dirk' : m.webid === carl.pubKey ? 'carl' : String(m.webid).slice(0, 6), role: m.role }))));
    expect(dirkView.filter((m) => m.role === 'admin').map((m) => m.webid), 'the forged founder claim made someone else admin on Dirk\'s device').toEqual([selfIn(anna)]);
    expect(dirkView.find((m) => m.webid === selfIn(anna))?.role, 'Anna was evicted or demoted on Dirk\'s device').toBe('admin');
    expect(dirkView.find((m) => m.webid === selfIn(bea))?.role, 'Bea became admin on Dirk\'s device').toBe('member');
    expect(dirkView.some((m) => m.webid === carl.pubKey), 'Carl was admitted on Dirk\'s device by a member').toBe(false);
    // and Carl is on NOBODY's roster but the forger's own: her device believes what it wrote
    const beaView = await membersOf(bea);
    console.info('[forged-admin] Bea\'s own roster (the forger, for the record):', JSON.stringify(beaView.map((m) => ({ who: m.webid === selfIn(anna) ? 'anna' : m.webid === selfIn(bea) ? 'bea' : m.webid === selfIn(dirk) ? 'dirk' : m.webid === carl.pubKey ? 'carl' : String(m.webid).slice(0, 6), role: m.role }))));
  }, 120_000);
});
