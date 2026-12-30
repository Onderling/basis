/**
 * A CEILING PER CONNECTION, IN THE SIGNED GRANT. The person says, when they connect a program, up to which weight its acts
 * run without asking (reading only, their own things, circle content; at most `connections.maxWeight`). An act ticked
 * above that ceiling, up to circle control (weight 5), asks the person first; until the yes exists it is refused at the
 * door with `needs-yes`. Keys (weight 6) and an act that says no weight are never offered and never run. The ceiling is
 * part of the grant on the grants lane, so every own device judges it the same; a grant without one is read as the
 * highest a person may pick.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { householdManifest } from '../../household/manifest.js';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { paramsManifest } from '../src/v2/paramsManifest.js';
import { connectionOpChoices, compileConnectionGrant } from '../src/v2/connections.js';
import { ceilingOf, CONNECTION_YES_LIMIT } from '../src/v2/connectionCeiling.js';

async function owner() {
  const A = await createRealHouseholdAgent({ seedHousehold: false, settingsDataSource: memoryDataSource(), a2aManifests: [householdManifest, paramsManifest] });
  const caller = await AgentIdentity.generate(new VaultMemory());
  return { A, caller };
}

async function grant(A, caller, ops, ceiling) {
  await A.surfaceGrantsReady?.();
  const args = compileConnectionGrant({ viewPubKey: caller.pubKey, ops, sections: ['family'], ceiling });
  const r = await A.callSkill('household', 'grantSurface', args);
  if (!r?.ok) throw new Error(`grantSurface: ${JSON.stringify(r)}`);
  return r.tokens;
}

const call = (A, token, op, args) => A.sa.agent.skills.get(op).handler({
  parts: [DataPart(args)], envelope: { payload: { type: 'task', skillId: op, _token: token } },
});

describe('a ceiling per connection', () => {
  it('an act above the ceiling the person gave is refused at the door: it asks first', async () => {
    const { A, caller } = await owner();
    const [token] = await grant(A, caller, ['household.addItem'], 2);
    const res = await call(A, token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    expect(res, 'a weight-3 act ran for a connection held to 2').toMatchObject({ ok: false, refusal: { code: 'needs-yes' } });
  }, 120_000);

  it('an act up to the ceiling runs', async () => {
    const { A, caller } = await owner();
    const [token] = await grant(A, caller, ['household.addItem'], 3);
    const res = await call(A, token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    expect(res?.ok === false ? res : null, JSON.stringify(res)).toBeNull();
  }, 120_000);

  it('the ceiling is in the grant on the lane', async () => {
    const { A, caller } = await owner();
    await grant(A, caller, ['household.addItem'], 1);
    const listed = await A.callSkill('household', 'listSurfaceGrants', {});
    const mine = (listed?.surfaces ?? []).find((g) => g.viewPubKey === caller.pubKey);
    expect(mine?.ceiling).toBe(1);
  }, 120_000);
});

describe('the menu and the ladder', () => {
  it('offers acts up to circle control, each with its weight; never keys', () => {
    const rows = connectionOpChoices({ manifests: [paramsManifest, householdManifest] });
    expect(rows.find((r) => r.id === 'params.set-param')?.weight).toBe(5);
    expect(rows.every((r) => typeof r.weight === 'number' && r.weight <= CONNECTION_YES_LIMIT)).toBe(true);
    expect(rows.some((r) => r.id.startsWith('params.restore-'))).toBe(false);
  });
  it('a grant without a ceiling, or with one out of range, reads as the highest a person may pick', () => {
    expect(ceilingOf(null)).toBe(3);
    expect(ceilingOf({ ceiling: 9 })).toBe(3);
    expect(ceilingOf({ ceiling: 0 })).toBe(3);
    expect(ceilingOf({ ceiling: 2 })).toBe(2);
  });
  it('the grant carries the ceiling picked', () => {
    expect(compileConnectionGrant({ viewPubKey: 'V', ops: ['a.b'], sections: [], ceiling: 2 })).toMatchObject({ ceiling: 2 });
  });
});
