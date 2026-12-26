/**
 * A CONNECTION DOES NO HEAVY ACT. Until there is a yes per act, an act above the ceiling (`connectionCeiling.js`), or one
 * that says no weight, cannot be ticked for a connection and is refused at the person's own device, also for a grant made
 * before: a screen paired earlier still holds a good token for it. A real agent and a real grant on the lane.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { opWeight } from '@onderling/app-manifest';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { connectionManifests } from '../src/v2/connectionManifests.js';
import { connectionOpChoices } from '../src/v2/connections.js';
import { actAsConnection, trustForGrant } from './support/actAsConnection.js';

const manifests = connectionManifests();
const weightOf = (id) => {
  const m = manifests.find((x) => id.startsWith(`${x.appId ?? x.app}.`));
  return opWeight(m, m.operations.find((o) => id === `${m.appId ?? m.app}.${o.id}`));
};

describe('a connection and a heavy act', () => {
  it('a grant that already holds one: the act is refused and nothing changes; a light act of the same grant works', async () => {
    const A = await createRealHouseholdAgent({ seedHousehold: false, settingsDataSource: memoryDataSource(), a2aManifests: manifests });
    const view = await AgentIdentity.generate(new VaultMemory());
    await trustForGrant(A, view.pubKey);
    await A.surfaceGrantsReady?.();
    const ops = ['params.set-param', 'params.get-param', 'params.setAppearance', 'tasks.issueInvite'];
    const granted = await A.callSkill('household', 'grantSurface', { viewPubKey: view.pubKey, ops });
    expect(granted?.ok, JSON.stringify(granted)).toBe(true);
    const act = (opId, args) => actAsConnection(A, { callerPubKey: view.pubKey, opId, args, token: granted.tokens[ops.indexOf(opId)] });
    const theme = async () => (await act('params.get-param', { key: 'display.theme' })).result;

    const before = await theme();
    expect(await act('params.set-param', { key: 'display.theme', value: 'dark' })).toEqual({ ok: false, code: 'POLICY_NEVER' });
    expect(await theme(), 'the setting changed').toEqual(before);
    expect(await act('tasks.issueInvite', { role: 'admin' })).toEqual({ ok: false, code: 'POLICY_NEVER' });
    expect((await act('params.setAppearance', { mode: 'dark' })).ok, 'a light act is refused too: this proves nothing').toBe(true);
    expect(await theme()).not.toEqual(before);
  }, 60_000);

  it('the form offers none, and still offers the light ones', () => {
    const offered = connectionOpChoices({ manifests }).map((r) => r.id);
    expect(offered.filter((id) => !(weightOf(id) <= 3))).toEqual([]);
    expect(offered).toEqual(expect.arrayContaining(['params.setAppearance', 'params.get-param']));
  });

  it('an act that says no weight is not offered', () => {
    const odd = { app: 'odd', domainVerbs: { push: 'write' }, operations: [{ id: 'pushIt', verb: 'push' }, { id: 'readIt', verb: 'list', reads: { scope: 'person' } }] };
    expect(connectionOpChoices({ manifests: [odd] }).map((r) => r.id)).toEqual(['odd.readIt']);
  });
});
