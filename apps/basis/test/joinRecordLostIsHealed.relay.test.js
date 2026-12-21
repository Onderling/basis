/**
 * THE APP CLOSES JUST AFTER A JOIN, before the circle is on this device's restore list. The join does not wait for that
 * record (joinClosesWhenReachable.test.js), so the next start must put it there: under the general persona for its
 * circle, and under the persona a circle was joined as, or that circle would read as the general persona's.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { EventLog } from '../src/eventLog.js';
import { circleMembershipsOf } from '@onderling/agent-registry';

describe('a join whose restore record was lost', () => {
  let relay; let admin; let bea; let second; let dir; let opts;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'join-heal-'));
    relay = await startJourneyRelay();
    opts = {
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }),
      pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') }, householdPersistDb: { path: path.join(dir, 'household-items.json') },
    };
    admin = await bootRealAgentNode('anna');
    bea = await bootRealAgentNode('bea', { agentOpts: opts });
    await connectNodesOverRelay([admin, bea], { relayUrl: relay.url });
  }, 120_000);
  afterAll(async () => { vi.restoreAllMocks(); await second?.shutdown?.(); await teardown(admin); await relay?.close?.(); await rm(dir, { recursive: true, force: true }).catch(() => {}); });

  it('is on the list after the next start, each circle under the persona it was joined as', async () => {
    const lost = [];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const join = async (name, persona = null) => {
      const { groupId } = await createCircle(admin, { name, handle: 'anna' });
      await bindCircleAddresses([admin], groupId);
      if (persona) expect((await bea.agent.callSkill('household', 'bindCirclePersona', { circleId: groupId, personaId: persona, relayUrl: relay.url })).ok).toBe(true);
      const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => admin.agent.callSkill(a, o, x), circleId: groupId, adminPeerAddr: admin.pubKey });
      const r = await joinCircleFromInvite({
        inviteUri: invite.uri, sendPeerRedeem: bea.sendPeerRedeem, handle: 'bea', rulesAccepted: true, ...(persona ? { persona } : {}),
        // the app closes before this write lands
        callSkill: async (a, o, x) => { if (o === 'setProfileCircleMembership') { lost.push(x.id); throw new Error('the app was closed'); } return bea.agent.callSkill(a, o, x); },
        circleAddressFor: (cid) => bea.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => bea.agent.signCircleLink?.(s, d, a) ?? null,
      });
      expect(r?.error ?? null).toBe(null);
      return groupId;
    };
    const work = (await bea.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
    const plain = await join('Buurt');
    const asWork = await join('Kantoor', work);
    expect(lost).toEqual(['default', work]);
    await new Promise((r) => { setTimeout(r, 1500); });   // what did land reaches the disk
    await bea.agent.shutdown?.();

    second = await createRealHouseholdAgent({ ...opts, seedHousehold: false, seedDemoData: false });
    // a mark on a circle is taken only where its record stands, so a taken one says the circle is on the list
    const onTheList = async (circleId) => (await second.setCircleSight(circleId, true))?.ok === true;
    const soon = (circleId) => until(async () => ((await onTheList(circleId)) ? true : null), { timeout: 15_000, step: 250 }).catch(() => false);
    expect(await soon(plain), 'the general persona\'s circle').toBe(true);
    expect(await soon(asWork), 'the circle joined as Werk').toBe(true);
    const selfIn = (circleId) => second.circleSelf(circleId).webid;
    expect([selfIn(plain), selfIn(asWork)]).toEqual([second.identity.chat.pubKey, second.persona(work).chatId.pubKey]);
    // …and each healed record keeps the name used at the join, as the join would have written it
    const handleOn = async (pid, circleId) => circleMembershipsOf((await second.agentsRegistry().lookup(pid)) ?? {})?.[circleId]?.handle ?? null;
    expect([await handleOn('default', plain), await handleOn(work, asWork)], 'the healed records keep the join\'s name').toEqual(['bea', 'bea']);
  }, 90_000);
});
