/**
 * A RETIRED DEVICE STAYS RETIRED WHEN AN OLD REGISTRY COPY BRINGS IT BACK (the restore served a genuine but old pod
 * copy, registryRollbackOnRestore.test.js; Frits 2026-12-04: the revoke rule before the alpha). The registry copy is the
 * person's own bookkeeping, and a host can serve an older one; the circle's membership lane is not: the person's own
 * signed `address-revoke` sits on it, folded into their row as `retiredAddresses`. A device that holds the phrase derives
 * each delegated device's circle address, and a device whose address the person retired on a circle is retired here too:
 * the registry gets its tombstone back (signed by the person's authority, which a merge never undoes) and it is no
 * longer one of the person's own devices, so it gets none of their rows.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { deviceDelegationOf, setDeviceDelegation } from '@onderling/agent-registry';
import { bootRealAgentNode, createCircle, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

const vaults = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });
const recOf = async (agent, deviceId) => deviceDelegationOf(await agent.agentsRegistry().lookup('default'), deviceId);
/** The old copy's record put back as a restore's merge leaves it: live, the tombstone gone. */
async function putBack(agent, rec) {
  const reg = agent.agentsRegistry();
  const entry = await reg.lookup('default');
  await reg.register({ ...entry, properties: setDeviceDelegation(entry.properties ?? {}, rec.deviceId, rec) });
}

describe('a retired device stays retired when an old registry copy brings it back', () => {
  let node; let A; let phrase; let bId; let live; let bNode;
  let C;

  beforeAll(async () => {
    // a device log composes the membership rail, as every shell does: without it the ceremony signs in no circle
    node = await bootRealAgentNode('A', { agentOpts: { ...vaults(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    A = node.agent;
    phrase = (await A.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    await createCircle(node, { setId: (id) => { C = id; }, name: 'Oud' });
    const v = vaults();
    const pre = await bootRealAgentNode('B-pre', { agentOpts: v });
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'B' })).ok).toBe(true);
    await teardown(pre);
    bNode = await bootRealAgentNode('B', { agentOpts: v });
    bId = bNode.agent.persona('default').enrolledDevice.deviceId;
    live = bNode.agent.persona('default').enrolledDevice.record;
    await putBack(A, live);
    expect(await A.ownDeviceAddressesOf('default'), 'B is one of the person\'s devices').toContain(live.pubKey);
    const revoked = await A.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: bId, circleIds: [C] });
    expect(revoked?.ok, JSON.stringify(revoked)).toBe(true);
    expect(revoked?.revokedIn?.length, 'the retire was signed in the circle').toBeGreaterThan(0);
    expect((await recOf(A, bId))?.revoked, 'the ceremony tombstoned B').toBe(true);
  }, 180_000);
  afterAll(async () => { await teardown(node, bNode); });

  it('the circle keeps the retire: the person\'s own row lists a retired address', async () => {
    const rows = (await A.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? [];
    expect(rows.some((m) => (m?.retiredAddresses ?? []).length > 0), JSON.stringify(rows)).toBe(true);
  });

  it('the old copy\'s live record of B is put back: B is still not one of the person\'s devices, and its tombstone returns', async () => {
    await putBack(A, live);
    expect((await recOf(A, bId))?.revoked ?? false, 'the old copy revived B in the registry').toBe(false);
    await new Promise((r) => { setTimeout(r, 2100); });   // past the device rows' short memo
    expect(await A.ownDeviceAddressesOf('default'), 'the retired device is one of the person\'s own again').not.toContain(live.pubKey);
    expect((await recOf(A, bId))?.revoked, 'the tombstone is back in the registry').toBe(true);
  }, 60_000);
});
