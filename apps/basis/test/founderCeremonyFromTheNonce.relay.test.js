/**
 * A FOUNDER'S PHRASE STILL SPEAKS IN A CIRCLE WHOSE ID IS MADE FROM ITS CREATION (core foundingId.js). The id is made
 * from the founder's commitment, so that commitment is made from the creation's nonce, not from the id. The founder's
 * pair carries the nonce; every place that checks a founder's ceremony must check it with that nonce: the founder's own
 * device (it holds no row of its own commitment) and a member's (it checks the founder's row). Without it, the founder
 * of every new circle could no longer retire a lost device there.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { foundingGivesId, ceremonyCommitment } from '@onderling/core';
import { deviceDelegationOf, setDeviceDelegation } from '@onderling/agent-registry';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, pairCircle, until, teardown } from './support/pairRealAgents.js';
import { startJourneyRelay } from './support/testRelay.js';
import { EventLog } from '../src/eventLog.js';

const vaults = () => ({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() });
const deviceLog = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
const rowsOf = async (node, circleId) => (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];

describe('a founder\'s ceremony in a circle whose id is made from its creation', () => {
  let relay; let A; let B; let A2; let C; let phrase; let founderRow;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('A', { agentOpts: { ...vaults(), ...deviceLog() } });
    B = await bootRealAgentNode('B', { agentOpts: deviceLog() });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const minted = A.agent.mintCircleId({});
    expect(minted?.ok, JSON.stringify(minted)).toBe(true);
    C = minted.circleId;
    await createCircle(A, { groupId: C, name: 'Gemaakt' });
    await pairCircle(A, B, { groupId: C, handle: 'bea' });
    // a second device of the person, enrolled from the phrase: the one the founder will retire
    const v = vaults();
    const pre = await bootRealAgentNode('A2-pre', { agentOpts: v });
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'A2' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('A2', { agentOpts: v });
    const rec = A2.agent.persona('default').enrolledDevice.record;
    const reg = A.agent.agentsRegistry();
    const entry = await reg.lookup('default');
    await reg.register({ ...entry, properties: setDeviceDelegation(entry.properties ?? {}, rec.deviceId, rec) });
    founderRow = (await rowsOf(B, C)).find((m) => m?.webid === A.pubKey) ?? null;
  }, 240_000);
  afterAll(async () => { await teardown(A, B, A2); await relay?.close?.(); });

  it('the creation says facts that give the id, and the founder\'s row carries the nonce its commitment is made from', async () => {
    expect(founderRow, 'the founder is on the member\'s roster').toBeTruthy();
    expect(typeof founderRow.ceremonyNonce, JSON.stringify(founderRow)).toBe('string');
    const authority = A.agent.persona('default').authorityPubKeyB64;
    expect(founderRow.ceremonyCommitment).toBe(ceremonyCommitment(authority, { nonce: founderRow.ceremonyNonce }));
    expect(foundingGivesId(C, { founder: A.pubKey, commitment: founderRow.ceremonyCommitment, personKey: founderRow.personKey, nonce: founderRow.ceremonyNonce }),
      'the founding facts do not give the circle\'s id').toBe(true);
  });

  it('the founder retires a device: its own device and the member both take the ceremony', async () => {
    const deviceId = A2.agent.persona('default').enrolledDevice.deviceId;
    const r = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId, circleIds: [C] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect((r?.revokedIn ?? []).map((x) => x?.circleId), 'the retire was not signed in the circle').toContain(C);
    expect(deviceDelegationOf(await A.agent.agentsRegistry().lookup('default'), deviceId)?.revoked).toBe(true);
    const retiredOn = async (node) => ((await rowsOf(node, C)).find((m) => m?.webid === A.pubKey)?.retiredAddresses ?? []).length > 0;
    expect(await until(async () => ((await retiredOn(A)) ? true : null), { timeout: 15_000, step: 200 }), 'the founder\'s own device did not take its ceremony').toBe(true);
    expect(await until(async () => ((await retiredOn(B)) ? true : null), { timeout: 20_000, step: 300 }), 'the member did not take the founder\'s ceremony').toBe(true);
  }, 60_000);
});
