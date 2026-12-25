/**
 * A CONNECTION HELD TO ITS CIRCLES. The pairing form shows a list of circles to tick beside the acts; a person who ticks
 * "Family" and "list the open items" means the program may list Family's items. The circles ticked are in the signed
 * grant on the grants lane, and the person's own device checks each call against them at its A2A door: a call that names
 * another circle, or names none (it would fall to whichever circle is open on the device), is refused before the op.
 * "All circles" stays a choice made on purpose (`'*'`).
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { householdManifest } from '../../household/manifest.js';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { mockTasksManifest } from '../src/core/manifests/mockManifests.js';

const OP = 'household.listOpenItems';

async function ownerWithTwoCircles() {
  const A = await createRealHouseholdAgent({
    seedHousehold: false,
    settingsDataSource: memoryDataSource(),
    a2aManifests: [householdManifest, mockTasksManifest],
  });
  const caller = await AgentIdentity.generate(new VaultMemory());
  await A.callSkill('household', 'addItem', { circleId: 'family', type: 'shopping', text: 'bananas' });
  await A.callSkill('household', 'addItem', { circleId: 'work', type: 'shopping', text: 'printer paper' });
  return { A, caller };
}

/** A grant made the way the pairing form makes it (`compileConnectionGrant`'s shape), and the token for the one op. */
async function grant(A, caller, reads, op = OP) {
  await A.surfaceGrantsReady?.();
  const r = await A.callSkill('household', 'grantSurface', { viewPubKey: caller.pubKey, ops: [op], reads });
  if (!r?.ok) throw new Error(`grantSurface: ${JSON.stringify(r)}`);
  return r.tokens[0];
}

/** The call as the kernel hands it to the registered skill: the parts, and the verified token on the envelope. */
async function call(A, token, args, op = OP) {
  const skill = A.sa.agent.skills.get(op);
  expect(skill, 'the op is not exposed over A2A').toBeTruthy();
  return skill.handler({ parts: [DataPart(args)], envelope: { payload: { type: 'task', skillId: op, _token: token } } });
}

const texts = (res) => JSON.stringify(res);

describe('a connection held to the circles ticked for it', () => {
  it('answers for a ticked circle', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const token = await grant(A, caller, { circles: ['family'] });
    const res = await call(A, token, { circleId: 'family', type: 'shopping' });
    expect(texts(res)).toContain('bananas');
  }, 120_000);

  it('refuses a call that names a circle not ticked, before the op runs', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const token = await grant(A, caller, { circles: ['family'] });
    const res = await call(A, token, { circleId: 'work', type: 'shopping' });
    expect(texts(res), 'the work circle was read through a Family-only connection').not.toContain('printer paper');
    expect(res).toMatchObject({ ok: false, refusal: { code: 'circle-not-held' } });
  }, 120_000);

  it('refuses a call that names no circle: it would reach whichever circle is open', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const token = await grant(A, caller, { circles: ['family'] });
    const res = await call(A, token, { type: 'shopping' });
    expect(res).toMatchObject({ ok: false, refusal: { code: 'circle-not-held' } });
  }, 120_000);

  it('no circle ticked reaches no circle: acting only means the person\'s own things and this device', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const token = await grant(A, caller, null);
    const res = await call(A, token, { circleId: 'family', type: 'shopping' });
    expect(texts(res), 'a connection with no circle ticked read Family').not.toContain('bananas');
    expect(res).toMatchObject({ ok: false, refusal: { code: 'circle-not-held' } });
  }, 120_000);

  it('only this device ticked reaches no circle either', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const token = await grant(A, caller, { circles: [], device: true });
    expect(await call(A, token, { circleId: 'family', type: 'shopping' })).toMatchObject({ ok: false, refusal: { code: 'circle-not-held' } });
  }, 120_000);

  it('a read across circles is refused for a connection held to Family, even naming Family', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const across = 'tasks.listMyTasksAcrossCircles';
    const token = await grant(A, caller, { circles: ['family'] }, across);
    expect(await call(A, token, { circleId: 'family' }, across)).toMatchObject({ ok: false, refusal: { code: 'across-circles' } });
  }, 120_000);

  it('all circles, chosen on purpose, reaches every circle', async () => {
    const { A, caller } = await ownerWithTwoCircles();
    const token = await grant(A, caller, { circles: '*' });
    expect(texts(await call(A, token, { circleId: 'work', type: 'shopping' }))).toContain('printer paper');
  }, 120_000);
});
