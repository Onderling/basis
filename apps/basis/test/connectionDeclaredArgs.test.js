/**
 * A CONNECTION SENDS ITS OP'S DECLARED ARGUMENTS, NOTHING ELSE. A connection is a program of the person's that runs
 * elsewhere: its call reaches the op on the person's own device, as the household bot's screens reach the bot's. The
 * manifest is the contract: an argument the op does not declare (an `actor` naming someone else, a `groupId` aiming at
 * another circle) is dropped at the door, as it is for a bot's screen. The one undeclared argument that passes is
 * `circleId`: it says where the act lands, and the circle hold judges it against the circles ticked for the connection.
 * The act runs as the self that issued the grant (`actAs`), and the op is told it came through a connection.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { householdManifest } from '../../household/manifest.js';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { mockTasksManifest } from '../src/core/manifests/mockManifests.js';
import { connectionActsAs } from '../src/v2/connectionActing.js';

async function owner() {
  const A = await createRealHouseholdAgent({
    seedHousehold: false,
    settingsDataSource: memoryDataSource(),
    a2aManifests: [householdManifest, mockTasksManifest],
  });
  const caller = await AgentIdentity.generate(new VaultMemory());
  return { A, caller };
}

async function grant(A, caller, op, reads = { circles: ['family'] }) {
  await A.surfaceGrantsReady?.();
  const r = await A.callSkill('household', 'grantSurface', { viewPubKey: caller.pubKey, ops: [op], reads });
  if (!r?.ok) throw new Error(`grantSurface: ${JSON.stringify(r)}`);
  return r.tokens[0];
}

async function call(A, token, op, args) {
  const skill = A.sa.agent.skills.get(op);
  expect(skill, 'the op is not exposed over A2A').toBeTruthy();
  return skill.handler({ parts: [DataPart(args)], envelope: { payload: { type: 'task', skillId: op, _token: token } } });
}

describe('a connection sends its op\'s declared arguments only', () => {
  it('an undeclared actor is dropped: the task is not made in someone else\'s name', async () => {
    const { A, caller } = await owner();
    const token = await grant(A, caller, 'tasks.addTask');
    const res = await call(A, token, 'tasks.addTask', { circleId: 'family', text: 'water the plants', actor: 'telegram:999' });
    expect(JSON.stringify(res), 'a connection made a task in the name of someone it named').not.toContain('telegram:999');
  }, 120_000);

  it('the circle it names still reaches the op, and the hold still judges it', async () => {
    const { A, caller } = await owner();
    const token = await grant(A, caller, 'household.addItem');
    const ok = await call(A, token, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
    expect(ok?.ok === false ? ok : null, JSON.stringify(ok)).toBeNull();
    const listed = await A.callSkill('household', 'listOpenItems', { circleId: 'family', type: 'shopping' });
    expect(JSON.stringify(listed)).toContain('bananas');
    const other = await call(A, token, 'household.addItem', { circleId: 'work', type: 'shopping', text: 'paper' });
    expect(other).toMatchObject({ ok: false, refusal: { code: 'circle-not-held' } });
  }, 120_000);

  it('a call whose token no self here issued is refused before the op', async () => {
    const { A, caller } = await owner();
    const token = await grant(A, caller, 'household.addItem');
    const res = await call(A, { ...token, issuer: caller.pubKey }, 'household.addItem', { circleId: 'family', type: 'shopping', text: 'x' });
    expect(res).toMatchObject({ ok: false, refusal: { code: 'not-bound' } });
  }, 120_000);
});

describe('connectionActsAs', () => {
  const own = (k) => k === 'SELF';
  it('acts as the self that issued the token, through a connection', () => {
    const ctx = connectionActsAs({ envelope: { payload: { _token: { id: 't', issuer: 'SELF', subject: 'VIEW' } } } }, { isOwnSelf: own });
    expect(ctx).toEqual({ via: 'connection', actAs: 'SELF', viewPubKey: 'VIEW' });
  });
  it('no token, or an issuer that is no self here: no one to act as', () => {
    expect(connectionActsAs({}, { isOwnSelf: own })).toBeNull();
    expect(connectionActsAs({ envelope: { payload: { _token: { issuer: 'OTHER' } } } }, { isOwnSelf: own })).toBeNull();
  });
});
