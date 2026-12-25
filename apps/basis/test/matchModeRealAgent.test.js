/**
 * The three-way "use for matching" choice through a booted agent: set through the waist (`setProfileDisclosure`),
 * stored on the persona's record, read back by the on-device reader (`matchModesOf`). A value that is not one of the
 * three is refused and changes nothing.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { matchModesOf, setMatchMode } from '../src/v2/matchSteering.js';

describe('"use for matching" through a booted agent', () => {
  let A;
  afterAll(async () => { await teardown(A); });

  it('a choice set through the waist is the one the matcher reads; another circle keeps its default', async () => {
    A = await bootRealAgentNode('anne');
    const callSkill = (app, op, args) => A.agent.callSkill(app, op, args);
    expect(await setMatchMode({ callSkill, personaId: 'default', circleId: 'c1', key: 'fiets', mode: 'quiet' })).toEqual({ ok: true });

    const here = await matchModesOf({ callSkill, personaId: 'default', circleId: 'c1' });
    expect(here('fiets', 'offering')).toBe('quiet');
    const elsewhere = await matchModesOf({ callSkill, personaId: 'default', circleId: 'c2' });
    expect(elsewhere('fiets', 'offering')).toBe('notify');

    const stored = (await callSkill('agents', 'getProfileDisclosure', { id: 'default' })).disclosure.perContext.c1.fiets;
    expect(stored).toMatchObject({ matchMode: 'quiet', matchable: true });
  });

  it('a value that is not one of the three is refused by the op and leaves the choice as it was', async () => {
    const callSkill = (app, op, args) => A.agent.callSkill(app, op, args);
    // the waist refuses it by the manifest's declaration, before the handler
    await expect(callSkill('agents', 'setProfileDisclosure', { id: 'default', contextId: 'c1', key: 'fiets', matchMode: 'loud' }))
      .rejects.toThrow(/matchMode/);
    expect((await matchModesOf({ callSkill, personaId: 'default', circleId: 'c1' }))('fiets', 'offering')).toBe('quiet');
  });
});
