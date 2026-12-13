import { describe, it, expect, vi } from 'vitest';
import { quickCreateCircle } from '../../src/v2/circleCreate.js';

/**
 * A circle's id is made by the CREATE, not by the quick create and never from what someone typed.
 *
 * It used to be `slugify(name)`, and the cost showed up twenty minutes into the first session with a person on the real
 * UI: two peers each made a circle called "Proeftuin", both devices called it `proeftuin`, and the one that learned of
 * both MERGED them. Then it came from the founder's key before the create. Now the agent's createGroupV2 seam mints it
 * from the facts of the creation (foundingFacts.js `mintAtCreate`; core `foundingId.js` proves two creations never share
 * one), and the quick create sends none: it reads the id from the create's answer.
 */
const okCall = (extra = {}) => {
  let n = 0;
  return vi.fn(async (app, op, args) => ({ groupId: args.groupId ?? `${args.idPrefix ?? ''}minted-${++n}`, code: 'X', ...extra }));
};

describe('quickCreateCircle', () => {
  it('names its kind (the wizard no longer assumes one): a household by default, as before; the caller may name another', async () => {
    const { TEMPLATE_INVITE_MAX_REDEMPTIONS } = await import('../../src/v2/circleTemplates.js');
    const home = okCall();
    await quickCreateCircle({ callSkill: home, name: 'Thuis' });
    expect(home.mock.calls.at(-1)[2].inviteMaxRedemptions, 'a quick create keeps the household ceiling it always had')
      .toBe(TEMPLATE_INVITE_MAX_REDEMPTIONS.household);
    const street = okCall();
    await quickCreateCircle({ callSkill: street, name: 'Straat', kind: 'neighbourhood' });
    expect(street.mock.calls.at(-1)[2].inviteMaxRedemptions).toBe(TEMPLATE_INVITE_MAX_REDEMPTIONS.neighbourhood);
  });

  it('dispatches createGroupV2 with the typed name and NO id: the create mints it and answers it', async () => {
    const callSkill = okCall();
    const res = await quickCreateCircle({ callSkill, name: 'Selwerd Circle!' });
    const args = callSkill.mock.calls.at(-1)[2];
    expect(callSkill.mock.calls.map((c) => c[1]), 'one call: the create').toEqual(['createGroupV2']);
    expect(args.name, 'the name is what people read and is kept verbatim').toBe('Selwerd Circle!');
    expect(args.groupId, 'no id leaves the quick create').toBeUndefined();
    expect(res.groupId).toBe('minted-1');
  });

  it('hands the create the persona that founds it, and a pair circle\'s prefix', async () => {
    const callSkill = okCall();
    const res = await quickCreateCircle({ callSkill, name: 'bea', personaId: 'p-1', idPrefix: 'pair-', relayUrl: 'ws://relay.test' });
    const args = callSkill.mock.calls.at(-1)[2];
    expect(args).toMatchObject({ personaId: 'p-1', idPrefix: 'pair-', relayUrl: 'ws://relay.test' });
    expect(res.groupId).toBe('pair-minted-1');
  });

  it('still pins a SYSTEM circle, where every device must reach the same id', async () => {
    const callSkill = okCall();
    await quickCreateCircle({ callSkill, name: 'Help', id: 'cc-help' });
    expect(callSkill.mock.calls.at(-1)[2].groupId).toBe('cc-help');
  });

  it('rejects an empty name', async () => {
    await expect(quickCreateCircle({ callSkill: okCall(), name: '  ' })).rejects.toThrow(/name/);
  });

  it('throws when the substrate returns an error', async () => {
    const callSkill = vi.fn(async () => ({ error: 'nope' }));
    await expect(quickCreateCircle({ callSkill, name: 'X' })).rejects.toThrow('nope');
  });
});
