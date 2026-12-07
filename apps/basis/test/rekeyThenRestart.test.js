/**
 * A RE-KEY, THEN A RESTART, BEFORE THE OTHER MEMBER TOOK THE MOVE. A re-key moves this device to a new circle address:
 * it introduces the new one from the old, switches, and retires the old. A member that was away through it still knows
 * only the old address. While the device runs, it keeps listening there and hands the member over (speakAsHeard.js);
 * what it held for the away member dies with a restart. Before the vault kept the previous root, the restarted device
 * held no key for the old address: it neither listened there nor could speak from it, and in a two-person circle no
 * third member carries the new address over (docs/decisions.md 2026-12-07). The member must still reach it.
 *
 * Over the shared bus: B is taken off it for the re-key, A restarts from the same disk, then B comes back.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { InternalTransport } from '@onderling/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  bootRealAgentNode, connectNodesOverBus, pairCircle, bindCircleAddresses, until, teardown, goOffline, goOnline, sendCircleChat,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { rosterBindingVerifier, makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { EventLog } from '../src/eventLog.js';
import { CHAT_LANE } from '../src/v2/chatManifest.js';

const GROUP = 'circle-rekey-then-restart';
const rowFor = async (node, webid) => {
  const res = await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP });
  return (res?.members ?? []).find((m) => m.webid === webid) ?? null;
};
const linesIn = (node) => node.chatEventLog.query({})
  .filter((e) => e?.type === CHAT_LANE && e.payload?.circleId === GROUP)
  .map((e) => e.payload?.text ?? e.payload?.payload?.text ?? null).filter(Boolean);
const live = (row) => [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);

describe('a re-key, then a restart, before the other member took the move', () => {
  const nodes = [];
  afterAll(async () => { await teardown(...nodes); });

  it('the member who was away writes to the restarted device, it arrives, and the member ends at its new address', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rekey-restart-'));
    // what a shell keeps on its disk across a restart: the vaults, the registry, the stores, the device log
    const disk = {
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(),
      pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') },
      householdPersistDb: { path: path.join(dir, 'household-state.json') },
      deviceLog: new EventLog({ initial: [], muted: [] }),
    };
    const bRef = {};
    const productionBinding = rosterBindingVerifier((app, op, args) => bRef.node.agent.callSkill(app, op, args));
    const [A, B] = await Promise.all([
      bootRealAgentNode('A', { agentOpts: disk }),
      bootRealAgentNode('B', { agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) }, verifyChatBinding: productionBinding }),
    ]);
    nodes.push(A, B);
    bRef.node = B;
    const bus = await connectNodesOverBus([A, B]);
    await pairCircle(A, B, { groupId: GROUP, name: 'Met z\'n tweeën', handle: 'bea' });
    const onMembership = makeMembershipPeerHandler({ rail: B.agent.membershipRail });
    const prior = B._routerRef.fn;
    B._routerRef.fn = (env) => (env?.payload?.subtype === MEMBERSHIP_BROADCAST ? onMembership(env.from, env.payload) : prior?.(env));
    const own = ownAnnouncementFor({ agent: A.agent, circleId: GROUP });
    for (const node of [A, B]) {
      expect((await node.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: GROUP, memberWebid: A.pubKey, ...own }))?.ok).toBe(true);
    }
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    // the first ceremony on a root-custody device cuts it over; B takes that move while present
    const cut = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-0' });
    expect(cut.ok, JSON.stringify(cut)).toBe(true);
    const settled = A.agent.circleAddressFor(GROUP);
    expect(await until(async () => (live(await rowFor(B, A.pubKey)).includes(settled) ? true : null), { timeout: 15000, step: 100 }),
      'B never took the first move').toBe(true);

    // B away; A re-keys once
    await goOffline(B);
    const one = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-1', circleIds: [GROUP] });
    expect(one.rekey?.ok, JSON.stringify(one.rekey)).toBe(true);
    const newest = A.agent.circleAddressFor(GROUP);
    expect(newest).not.toBe(settled);

    // A restarts from the same disk, on the same bus: what it held for B is gone
    const file = path.join(dir, 'pinboard-state.json');
    await until(async () => (fs.existsSync(file) && !fs.existsSync(`${file}.tmp`)) || null, { timeout: 10_000, step: 100 });
    await new Promise((r) => setTimeout(r, 500));
    await teardown(A);
    nodes.splice(nodes.indexOf(A), 1);
    const A2 = await bootRealAgentNode('A2', { agentOpts: disk });
    nodes.push(A2);
    expect(A2.pubKey).toBe(A.pubKey);
    expect(A2.agent.circleAddressFor(GROUP), 'the restart did not come back at the new address').toBe(newest);
    const tx = new InternalTransport(bus, A2.pubKey);
    await A2.agent.sa.addSecureTransport('relay', tx);
    A2._busTransport = tx;
    await bindCircleAddresses([A2], GROUP);
    await bindCircleAddressKeysFor({ agent: A2.agent, circleId: GROUP });

    // B comes back, knowing only the address A moved off
    expect(live(await rowFor(B, A.pubKey))).not.toContain(newest);
    await goOnline(B, { announceTo: A2 });
    // B writes in the circle, to the only address of A it knows: the restarted device must hear it there
    const sent = await sendCircleChat(B, { groupId: GROUP, msgId: 'back-1', text: 'ik ben er weer' });
    expect(sent?.error ?? null, JSON.stringify(sent)).toBeNull();
    expect(await until(async () => (linesIn(A2).includes('ik ben er weer') ? true : null), { timeout: 20000, step: 200 }),
      'the line B wrote to the address A moved off never reached the restarted A').toBe(true);
    // …and the restarted device hands B over: B ends at the new address
    const ok = await until(async () => (live(await rowFor(B, A.pubKey)).includes(newest) ? true : null), { timeout: 30000, step: 200 });
    const row = await rowFor(B, A.pubKey);
    const name = (a) => ({ [settled]: 'settled', [newest]: 'newest' }[a] ?? String(a).slice(0, 8));
    expect(ok, `B holds for A: ${JSON.stringify(live(row).map(name))}`).toBe(true);
  }, 180_000);
});
