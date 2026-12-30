/**
 * The join wizard opens before its background reads are back (the rules, the personas, your own names). What a person
 * did meanwhile stands: a late load brings only what it read. The phone used to put back a copy of the state made when
 * the wizard opened, which undid the step, the typed name and every choice.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  initialState, loadJoinLate, withJoinLate, prepareJoinIdentity, setJoinReveal, setPersona, typeJoinName, joinName,
} from '../../../src/core/wizards/joinGroupState.js';

const invite = { kind: 'membershipCode', groupId: 'g1', code: 'c', rules: { purpose: 'Samen koken' }, suggestedReveal: 'handle' };
const callSkill = vi.fn(async (app, op) => {
  if (op === 'listAgents') return { items: [{ agentId: 'default', name: 'Anna', role: 'profile' }] };
  if (op === 'getMyProfile') return { entry: { handle: 'anna', displayName: 'Anna' } };
  return {};
});
const opened = () => ({ ...initialState(), invite });

describe('join wizard: a late load', () => {
  it('leaves what the person did while it ran', async () => {
    const loading = loadJoinLate({ invite, callSkill, circles: [{ id: 'g2', name: 'Buurt' }] });
    const now = opened();
    Object.assign(now, { step: 3, rulesAccepted: true, privacyAccepted: true, shareAddress: true, capabilityOptOuts: ['tasks add task'] });
    typeJoinName(now, 'Sam');
    setPersona(now, 'street');
    const after = withJoinLate(now, await loading);
    expect(after).toMatchObject({
      step: 3, rulesAccepted: true, privacyAccepted: true, shareAddress: true, capabilityOptOuts: ['tasks add task'],
      handle: 'Sam', handleTyped: true, foldOpen: true, persona: 'street',
    });
    expect(joinName(after)).toBe('Sam');
  });

  it('brings what it read', async () => {
    const after = withJoinLate(opened(), await loadJoinLate({ invite, callSkill, circles: [{ id: 'g2', name: 'Buurt' }] }));
    expect(after.personas.map((p) => p.id)).toEqual(['default']);
    expect(after.rulesText).toBeTruthy();
    expect(after.existingSelves).toHaveLength(1);
    expect(after.circleSuggestedReveal).toBe('handle');
    expect(after.revealPreset).toBeTruthy();
    expect(after.invite).toBe(invite);
  });

  it('never widens how much you show after you chose: the choice made first stands, on both shells', async () => {
    const picked = setJoinReveal(opened(), 'handle');
    expect(withJoinLate(picked, await loadJoinLate({ invite, callSkill, circles: [] })).revealPreset).toBe('handle');
    const live = setJoinReveal(opened(), 'handle');
    await prepareJoinIdentity({ state: live, callSkill, circles: [] });   // the web's wizard fills its live state
    expect(live.revealPreset).toBe('handle');
  });

  it('keeps a persona made in the wizard while the list was loading', async () => {
    const now = { ...opened(), personas: [{ id: 'fresh', name: 'Sam' }], persona: 'fresh' };
    const after = withJoinLate(now, await loadJoinLate({ invite, callSkill, circles: [] }));
    expect(after.personas.map((p) => p.id)).toEqual(['default', 'fresh']);
  });
});
