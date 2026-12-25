/**
 * How the app looks, changed through one op: from a control, a command or the person's own assistant, with the way back
 * in the answer; a value that does not exist changes nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { opWeight } from '@onderling/app-manifest';
import { setAppearance, readAppearanceWords, appearanceWords, APPEARANCE_OP } from '../../src/v2/appearance.js';
import { basisParamRegistry, createParamsService } from '../../src/v2/paramsService.js';
import { paramsManifest } from '../../src/v2/paramsManifest.js';
import { createPlusDoor, ownPlaceCatalogue } from '../../src/assistant/plusDoor.js';
import { composeAssistantCatalogue } from '../../src/assistant/assistantCatalogue.js';
import { narrowCatalogueForLine } from '../../src/v2/toolFamilies.js';
import { plusCardWords, plusCardNoLabel, plusDoneLine } from '../../src/v2/vandaagPlus.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { EventLog } from '../../src/eventLog.js';
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const t = (key, vars = {}) => {
  const e = key.split('.').slice(1).reduce((o, k) => o?.[k], nl);
  return String(e?.text ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
};
const io = () => {
  const service = createParamsService({ register: basisParamRegistry() });
  const set = vi.fn((key, value) => service.callSkill('set-param', { key, value }));
  return { get: (k) => service.register.valueOf(k), set };
};

describe('the op', () => {
  it('sets what was asked, and answers what stood there; the same op with that puts it back', async () => {
    const reg = io();
    const r = await setAppearance({ look: 'warm', mode: 'dark' }, reg);
    expect(r).toMatchObject({ ok: true, appearance: { look: 'warm', mode: 'dark', evening: 'on' }, was: { look: 'neutral', mode: 'system' } });
    expect(reg.get('display.look')).toBe('warm');
    expect(reg.get('display.theme')).toBe('dark');
    await setAppearance(r.was, reg);
    expect(reg.get('display.look')).toBe('neutral');
    expect(reg.get('display.theme')).toBe('system');
  });
  it('the evening step is held as a switch', async () => {
    const reg = io();
    expect((await setAppearance({ evening: 'off' }, reg)).was).toEqual({ evening: 'on' });
    expect(reg.get('display.lookEvening')).toBe(false);
  });
  it('a value that does not exist changes nothing, also beside one that does', async () => {
    const reg = io();
    expect(await setAppearance({ mode: 'dark', look: 'green' }, reg)).toEqual({ ok: false, error: 'appearance-unknown', value: 'green' });
    expect(reg.set).not.toHaveBeenCalled();
  });
  it('asked for what it already is, or for nothing: nothing is written and there is nothing to undo', async () => {
    const reg = io();
    expect((await setAppearance({ look: 'neutral' }, reg)).was).toBe(null);
    expect(await setAppearance({}, reg)).toMatchObject({ ok: true, was: null, appearance: { look: 'neutral' } });
    expect(reg.set).not.toHaveBeenCalled();
  });
  it('a write that fails halfway: what was set goes back', async () => {
    const reg = io();
    const set = vi.fn((key, value) => (key === 'display.theme' && value === 'dark' ? { ok: false, error: 'disk' } : reg.set(key, value)));
    expect(await setAppearance({ look: 'warm', mode: 'dark' }, { get: reg.get, set })).toEqual({ ok: false, error: 'disk' });
    expect(reg.get('display.look')).toBe('neutral');
  });
  it('reads the typed words in both languages, and names the one it does not know', () => {
    expect(readAppearanceWords('warm donker')).toEqual({ look: 'warm', mode: 'dark' });
    expect(readAppearanceWords('Cool, light evening off')).toEqual({ look: 'cool', mode: 'light', evening: 'off' });
    expect(readAppearanceWords('groen')).toEqual({ unknown: 'groen' });
    expect(readAppearanceWords('constructor')).toEqual({ unknown: 'constructor' });
  });
  it('is a preference: the "+" may offer it, and the general settings write stays out of its reach', () => {
    const op = (id) => paramsManifest.operations.find((o) => o.id === id);
    expect(opWeight(paramsManifest, op(APPEARANCE_OP))).toBe(2);
    expect(opWeight(paramsManifest, op('set-param'))).toBe(5);
  });
});

describe('where it is offered', () => {
  const ids = (c) => [...c.opsById.values()].map((e) => e.op.id);
  it('in the own place, and of the settings only this one', () => {
    const own = ids(ownPlaceCatalogue({}).catalogue);
    expect(own).toContain(APPEARANCE_OP);
    expect(own).not.toContain('set-param');
    expect(own).not.toContain('restore-merge');
  });
  it('not at a door that is not the own place (the box\'s chat), nor in a circle the bot joined', () => {
    expect(ids(composeAssistantCatalogue({}).catalogue)).not.toContain(APPEARANCE_OP);
    expect(ids(composeAssistantCatalogue({ withoutDoorOps: true }).catalogue)).not.toContain(APPEARANCE_OP);
  });
  it('a line about how the app looks gets the tool; a line about a list does not', () => {
    const cat = ownPlaceCatalogue({}).catalogue;
    const narrowed = (line) => ids(narrowCatalogueForLine(cat, line, { keep: [], own: true, otherwise: () => false }));
    expect(narrowed('maak de achtergrond groen')).toContain(APPEARANCE_OP);
    expect(narrowed('can you use dark mode')).toContain(APPEARANCE_OP);
    expect(narrowed('zet melk op de lijst boodschappen')).not.toContain(APPEARANCE_OP);
  });
});

describe('through the "+"', () => {
  const door = (over = {}) => {
    const reg = io();
    const calls = [];
    const readAs = (self) => async (app, op, args) => {
      calls.push({ self, app, op, args });
      return op === APPEARANCE_OP ? setAppearance(args, reg) : { ok: true, items: [] };
    };
    const noteOwn = vi.fn();
    const d = createPlusDoor({
      llm: { invoke: async () => null }, interpret: async () => null, threads: createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() }), threadId: 'own:me',
      t, lang: 'nl', readAs, ceilingOf: async () => 3, noteOwn, ...over,
    });
    return { d, reg, calls, noteOwn };
  };
  it('the command changes it at once, says so, and its button puts it back', async () => {
    const { d, reg, noteOwn } = door();
    const r = await d.read('/uiterlijk warm donker');
    expect(reg.get('display.look')).toBe('warm');
    expect(r.card).toMatchObject({ undo: true, command: { appOrigin: 'params', opId: APPEARANCE_OP, args: { look: 'neutral', mode: 'system' } } });
    expect(plusCardWords(r.card, { t }).question).toBe('Zo ziet de app er nu uit: Warm, Donker. In de avond een stap warmer.');
    expect(plusCardWords(r.card, { t }).labelFor(r.card.to[0])).toBe('Ongedaan maken');
    expect(plusCardNoLabel(r.card, { t })).toBe('Zo laten');
    const undone = await setAppearance(r.card.command.args, reg);
    expect(reg.get('display.look')).toBe('neutral');
    expect(plusDoneLine(undone, { opId: APPEARANCE_OP, t })).toMatch(/Neutraal/);
    // leaving it is no refusal
    expect(await d.cardRefused({}, r.card)).toBe(null);
    expect(noteOwn).not.toHaveBeenCalled();
  });
  it('the model is really handed the op, for a line that asks for it: what the door offers is what the request carries', async () => {
    let handed = null;
    const { d } = door({ interpret: async (_text, o) => { handed = [...o.catalogue.opsById.values()].map((e) => e.op.id); return null; } });
    await d.read('kan het thema wat donkerder');
    expect(handed).toContain(APPEARANCE_OP);
    handed = null;
    await d.read('kun je de tandarts voor me regelen?');
    expect(handed).toContain('addEvent');
    expect(handed).not.toContain(APPEARANCE_OP);
  });

  it('the model\'s pick does the same; a colour there is not is answered with what there is', async () => {
    const a = door({ interpret: async () => ({ opId: APPEARANCE_OP, args: { mode: 'dark' } }) });
    expect((await a.d.read('kun je de app in donkere modus zetten?')).card.undo).toBe(true);
    expect(a.reg.get('display.theme')).toBe('dark');
    const b = door({ interpret: async () => ({ opId: APPEARANCE_OP, args: { look: 'green' } }) });
    const r = await b.d.read('maak de achtergrond groen');
    expect(r.error).toMatch(/green.*Koel, Neutraal, Warm/);
    expect(b.reg.set).not.toHaveBeenCalled();
  });
  it('the bare command says how it looks now, with nothing to undo', async () => {
    const r = await door().d.read('/uiterlijk');
    expect(r.card).toBeUndefined();
    expect(r.done).toBe(appearanceWords({ ok: true, was: null, appearance: { look: 'neutral', mode: 'system', evening: 'on' } }, { t }));
  });
  it('a persona whose "+" may only look things up does not change it', async () => {
    const { d, reg } = door({ ceilingOf: async () => 1 });
    expect((await d.read('/uiterlijk warm')).error).toBeTruthy();
    expect(reg.set).not.toHaveBeenCalled();
  });
});
