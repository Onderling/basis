/**
 * "Use for matching" asked in the add form of a driver (offering · interest · goal), with the kind's usual value
 * pre-selected. The choice stays the existing one per driver per circle: no new layer. Untouched, nothing is written and
 * every circle shows the usual value as "not chosen"; tapped, the value is written for each circle the person is in
 * NOW, and a circle joined later still gets the usual value, shown as not chosen.
 */
import { describe, it, expect, vi } from 'vitest';
import { createDisclosurePolicy, setDisclosure, MATCH_MODES } from '@onderling/agent-registry';
import { driverSections, saveDriver, addFormMatchChoice, matchChoiceTargets, matchUnwrittenNote } from '../../src/v2/driversSection.js';
import { buildMijViewModel } from '../../src/v2/personaView.js';

const C1 = 'circle-1';
const C2 = 'circle-2';

/** A waist over personas held in memory, as `agents:setProfileDriver` / `setProfileDisclosure` answer. */
const waist = (personas) => {
  const byId = new Map(personas.map((p) => [p.id, { ...p, properties: { ...(p.properties ?? {}) }, disclosure: p.disclosure ?? createDisclosurePolicy() }]));
  const callSkill = vi.fn(async (_app, op, args) => {
    const p = byId.get(args.id);
    if (!p) return { ok: false };
    if (op === 'setProfileDriver') { p.properties[args.key] = { kind: args.kind, text: args.text, tags: String(args.tags).split(',').filter(Boolean) }; return { ok: true }; }
    if (op === 'setProfileDisclosure') { p.disclosure = setDisclosure(p.disclosure, args.contextId, args.key, { matchMode: args.matchMode }); return { ok: true }; }
    return { ok: false };
  });
  return { callSkill, personas: () => [...byId.values()] };
};

describe('addFormMatchChoice — what the add form asks', () => {
  const [offerings, interests, goals] = driverSections([]);

  it('the three values, the usual one for the kind pre-selected and not chosen', () => {
    expect(addFormMatchChoice(offerings)).toEqual({ modes: MATCH_MODES, preset: 'notify', mode: 'notify', chosen: false });
    expect(addFormMatchChoice(goals)).toMatchObject({ preset: 'notify', mode: 'notify', chosen: false });
    expect(addFormMatchChoice(interests)).toMatchObject({ preset: 'quiet', mode: 'quiet', chosen: false });
  });

  it('a tap is a choice, also of the usual value', () => {
    expect(addFormMatchChoice(offerings, 'off')).toMatchObject({ mode: 'off', chosen: true });
    expect(addFormMatchChoice(offerings, 'notify')).toMatchObject({ mode: 'notify', chosen: true });
    expect(addFormMatchChoice(offerings, 'loud')).toMatchObject({ mode: 'notify', chosen: false });
  });

  it('interests are one driver: asked when it is new, not when a tag is added to it', () => {
    const [, held] = driverSections([{ key: 'interests', kind: 'interest', tags: ['tuin'] }]);
    expect(addFormMatchChoice(held)).toBeNull();
  });
});

describe('matchChoiceTargets — the circles the person is in now, each with the self that is in it', () => {
  it('a persona\'s circle is the persona\'s, the others the general persona\'s', () => {
    const general = { id: 'default', properties: {} };
    const masked = { id: 'p-buurt', properties: { circleMemberships: { mode: 'own', value: { [C2]: { joinedAt: 1 } } } } };
    const model = buildMijViewModel({ personas: [general, masked], circles: [{ id: C1 }, { id: C2 }] });
    expect(matchChoiceTargets(model)).toEqual([{ circleId: C1, personaId: 'default' }, { circleId: C2, personaId: 'p-buurt' }]);
    expect(matchChoiceTargets(null)).toEqual([]);
  });
});

describe('saveDriver with the add form\'s choice', () => {
  const targets = [{ circleId: C1, personaId: 'default' }];

  it('untouched: the driver only, no choice written', async () => {
    const { callSkill } = waist([{ id: 'default' }]);
    expect(await saveDriver({ callSkill, section: 'offerings', input: { text: 'Fietsen maken' }, matchTargets: targets })).toEqual({ ok: true });
    expect(callSkill.mock.calls.map((c) => c[1])).toEqual(['setProfileDriver']);
  });

  it('tapped: the choice for the new driver\'s key in each circle now', async () => {
    const { callSkill } = waist([{ id: 'default' }]);
    await saveDriver({ callSkill, section: 'goals', input: { text: 'Leren zeilen', matchMode: 'quiet' }, matchTargets: targets });
    const disclosure = callSkill.mock.calls.filter((c) => c[1] === 'setProfileDisclosure').map((c) => c[2]);
    expect(disclosure).toEqual([{ id: 'default', contextId: C1, key: 'goal:leren zeilen', matchMode: 'quiet' }]);
  });

  it('a refused driver write writes no choice', async () => {
    const callSkill = vi.fn(async () => ({ ok: false, reason: 'no' }));
    await saveDriver({ callSkill, section: 'offerings', input: { text: 'x', matchMode: 'off' }, matchTargets: targets });
    expect(callSkill).toHaveBeenCalledTimes(1);
  });

  it('a driver write that does not say ok writes no choice', async () => {
    for (const answer of [undefined, {}, { ok: 'maybe' }]) {
      const callSkill = vi.fn(async () => answer);
      await saveDriver({ callSkill, section: 'offerings', input: { text: 'x', matchMode: 'off' }, matchTargets: targets });
      expect(callSkill).toHaveBeenCalledTimes(1);
    }
  });

  it('a circle whose choice was refused is named back; the others are written', async () => {
    const callSkill = vi.fn(async (_app, op, args) => (op === 'setProfileDisclosure' && args.contextId === C2 ? { ok: false, reason: 'no' } : { ok: true }));
    const res = await saveDriver({ callSkill, section: 'offerings', input: { text: 'x', matchMode: 'off' }, matchTargets: [...targets, { circleId: C2, personaId: 'default' }] });
    expect(res).toEqual({ ok: true, matchUnwritten: [C2] });
    expect(await saveDriver({ callSkill: vi.fn(async () => ({ ok: true })), section: 'offerings', input: { text: 'x', matchMode: 'off' }, matchTargets: targets })).toEqual({ ok: true });
  });
});

describe('matchUnwrittenNote — the one line both shells show for a choice that was not written', () => {
  const model = { circles: [{ circleId: C1, name: 'Straat' }, { circleId: C2, name: 'Buurt' }] };
  const t = (k, v) => `${k}|${v?.circles}`;
  it('names the circles, under the section that saved', () => {
    expect(matchUnwrittenNote(model, 'offerings', { ok: true, matchUnwritten: [C1, C2] }, t)).toEqual({ section: 'offerings', text: 'circle.mij.add_matching_unwritten|Straat, Buurt' });
  });
  it('nothing to say when everything was written', () => {
    expect(matchUnwrittenNote(model, 'offerings', { ok: true }, t)).toBeNull();
    expect(matchUnwrittenNote(model, 'offerings', null, t)).toBeNull();
  });
});

describe('saveDriver, the later circle', () => {

  it('a circle joined later gets the usual value, shown as not chosen', async () => {
    const w = waist([{ id: 'default' }]);
    const before = buildMijViewModel({ personas: w.personas(), circles: [{ id: C1 }] });
    await saveDriver({ callSkill: w.callSkill, section: 'offerings', input: { text: 'Fietsen maken', matchMode: 'quiet' }, matchTargets: matchChoiceTargets(before) });
    const after = buildMijViewModel({ personas: w.personas(), circles: [{ id: C1 }, { id: C2 }] });
    expect(after.circles.map((c) => c.matching.map((m) => [m.mode, m.chosen]))).toEqual([[['quiet', true]], [['notify', false]]]);
  });
});
