/**
 * THE "+" LINE ACTS WHERE ITS TARGET IS UNAMBIGUOUS, AND ASKS WHERE IT IS NOT. A line that names something of the
 * person's own is an own act. A line that names something living in a circle reads to that circle's act: at once when
 * exactly one of the person's circles reads it (or the line names the circle), otherwise as a card with a circle
 * chooser. The outcome carries the command; the shell runs it as the person through `callSkill` (the circle's own
 * doors and governance apply), or shows the card. A circle reads a line with the SAME phrase table the box reads
 * (`listsGateRules` over that circle's lists), then its manifests' own gate.
 */
import { describe, it, expect } from 'vitest';
import { plusLineOutcome } from '../../src/v2/vandaagPlus.js';
import { listsGateRules } from '../../src/v2/circleGate.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';

const byOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const circle = (id, name, apps, lists = []) => ({ id, name, lists, manifestsByOrigin: Object.fromEntries(apps.map((a) => [a, byOrigin[a]])) });
const SHOP = { name: 'Boodschappen', kind: 'shopping' };

describe('the "+" line: own acts, else the circle act — at once when the circle is clear, else a card', () => {
  it("an own act stays the sheet's own (an appointment, a note)", () => {
    const r = plusLineOutcome('notitie: sleutel bij de buren', { circles: [circle('c1', 'Straat', ['pinboard'])] });
    expect(r).toMatchObject({ kind: 'own', actId: expect.any(String) });
  });

  it('exactly one circle holds the list the line names: the act runs at once there', () => {
    const r = plusLineOutcome('zet melk op de boodschappen', { circles: [circle('c1', 'Thuis', ['lists'], [SHOP]), circle('c2', 'Werk', ['lists'], [])] });
    expect(r).toEqual({
      kind: 'circle', atOnce: true, circleId: 'c1', to: [{ circleId: 'c1', name: 'Thuis' }],
      command: { appOrigin: 'lists', opId: 'addToList', args: { list: 'Boodschappen', text: 'melk', circleId: 'c1' } },
    });
  });

  it("a circle with the lists app but NOT that list does not read it (the lists table decides holding, not the manifest's gate)", () => {
    // found in the browser: the person's Help circle has no Boodschappen, but the tasks manifest's own phrasing reads
    // "zet melk op …" as a new task "melk", so a card asked "Help or Plus Kring"
    const r = plusLineOutcome('zet melk op de boodschappen', { circles: [circle('help', 'Help', ['lists', 'tasks'], []), circle('c1', 'Thuis', ['lists', 'tasks'], [SHOP])] });
    expect(r).toMatchObject({ kind: 'circle', atOnce: true, circleId: 'c1' });
  });

  it('two circles hold it: a card with both to choose from, nothing runs', () => {
    const r = plusLineOutcome('zet melk op de boodschappen', { circles: [circle('c1', 'Thuis', ['lists'], [SHOP]), circle('c2', 'Ouders', ['lists'], [SHOP])] });
    expect(r).toMatchObject({ kind: 'circle', atOnce: false, circleId: null, to: [{ circleId: 'c1', name: 'Thuis' }, { circleId: 'c2', name: 'Ouders' }] });
    expect(r.command).toMatchObject({ appOrigin: 'lists', opId: 'addToList', args: { list: 'Boodschappen', text: 'melk' } });
  });

  it("a pick on the card runs in THAT circle, on its own list (the reading names the list by name, not a circle-local id)", async () => {
    const { plusCircleOp } = await import('../../src/v2/vandaagPlus.js');
    const both = [circle('c1', 'Thuis', ['lists'], [SHOP]), circle('c2', 'Ouders', ['lists'], [SHOP])];
    const r = plusLineOutcome('zet melk op de boodschappen', { circles: both });
    const second = plusCircleOp(r.command, r.to[1].circleId);
    expect(second).toEqual({ app: 'lists', opId: 'addToList', args: { list: 'Boodschappen', text: 'melk', circleId: 'c2' } });
    // and the second circle read the line to the same command on its own (nothing of the first circle rides along)
    const own = plusLineOutcome('zet melk op de boodschappen', { circles: [both[1]] });
    expect(second).toEqual(plusCircleOp(own.command, 'c2'));
  });

  it('the line names one of them ("<circle>: …"): that circle, at once', () => {
    const r = plusLineOutcome('ouders: zet melk op de boodschappen', { circles: [circle('c1', 'Thuis', ['lists'], [SHOP]), circle('c2', 'Ouders', ['lists'], [SHOP])] });
    expect(r).toMatchObject({ kind: 'circle', atOnce: true, circleId: 'c2', command: { args: { list: 'Boodschappen', text: 'melk', circleId: 'c2' } } });
    // a name no circle has is just words: the line is read as it stands
    expect(plusLineOutcome('zolder: zet melk op de boodschappen', { circles: [circle('c1', 'Thuis', ['lists'], [SHOP])] })).toBeNull();
  });

  it("a circle's manifest phrasing still reads (a request on the pinboard), only where the circle offers it", () => {
    const r = plusLineOutcome('vraag: wie heeft een boor?', { circles: [circle('c1', 'Straat', ['pinboard']), circle('c2', 'Werk', ['tasks'])] });
    // a board post reaches every member: a card for that circle, never at once (Fable 2026-12-23, ledger L1786)
    expect(r).toMatchObject({ kind: 'circle', atOnce: false, to: [{ circleId: 'c1', name: 'Straat' }], command: { appOrigin: 'pinboard' } });
  });

  it("what lands on the others' screens is a card first, even in the one circle that reads it; a list item stays at once (Frits 2026-12-23)", async () => {
    const one = [circle('c1', 'Thuis', ['calendar', 'tasks', 'lists'], [SHOP])];
    for (const [line, opId] of [['Thuis: new appointment dentist', 'addEvent'], ['nieuwe taak gras maaien', 'addTask'], ['Thuis: nieuwe taak gras maaien', 'addTask']]) {
      const r = plusLineOutcome(line, { circles: one });
      expect(r, line).toMatchObject({ kind: 'circle', atOnce: false, circleId: null, to: [{ circleId: 'c1', name: 'Thuis' }], command: { opId } });
    }
    expect(plusLineOutcome('zet melk op de boodschappen', { circles: one })).toMatchObject({ atOnce: true, circleId: 'c1', command: { opId: 'addToList' } });
    // the card for one circle confirms the act by name, the circle on its button; it does not ask "which circle?"
    const { plusCardWords } = await import('../../src/v2/vandaagPlus.js');
    const t = (k, v) => `${k}${v ? JSON.stringify(v) : ''}`;
    const w = plusCardWords({ line: 'Thuis: new appointment dentist', ...plusLineOutcome('Thuis: new appointment dentist', { circles: one }) }, { t });
    expect(w.question).toContain('circle.vandaag.plus_circle_confirm');
    expect(w.question).toContain('circle.vandaag.plus_card_act.calendar_addEvent');
    expect(w.question).toContain('Thuis: new appointment dentist');
    expect(w.labelFor({ circleId: 'c1', name: 'Thuis' })).toContain('plus_circle_in');
  });

  it('only what works there: a circle whose availability hides the op is not offered', () => {
    const hidden = { ...circle('c1', 'Straat', ['pinboard']), availability: { of: () => ({ state: 'hidden' }) } };
    expect(plusLineOutcome('vraag: wie heeft een boor?', { circles: [hidden, circle('c3', 'Buurt', ['pinboard'])] })).toMatchObject({ to: [{ circleId: 'c3', name: 'Buurt' }], atOnce: false });
  });

  it('a line no circle reads is no reading (the fields stay empty)', () => {
    expect(plusLineOutcome('vraag: wie heeft een boor?', { circles: [circle('c2', 'Werk', ['tasks'])] })).toBeNull();
  });

  it('ONE phrase table: the "+" and the box read a circle\'s lists to the same {opId, args}', () => {
    const lists = [SHOP, { name: 'Klusjes', defaultChild: 'task' }];
    const box = listsGateRules('nl', lists);
    for (const line of ['zet melk op de boodschappen', 'nieuwe taak: ramen lappen', 'wat staat er op de boodschappen']) {
      const rule = box.find((x) => x.test(line));
      const boxCmd = rule ? rule.command(line) : null;
      const plus = plusLineOutcome(line, { circles: [circle('c1', 'Thuis', ['lists', 'tasks'], lists)] });
      expect(boxCmd, line).not.toBeNull();
      const { circleId, ...args } = plus?.command?.args ?? {};
      expect({ opId: plus?.command?.opId, args }, line).toEqual({ opId: boxCmd.opId, args: boxCmd.args });
    }
  });
});

// a MODEL reading never acts in a circle: the door's tests (plusDoor.test.js, 'a model\'s proposal never widens the "+"')

describe("the sheet's own acts, most used first (this device's counts, an 'own' key space)", () => {
  it('orders by the own counts; acts never used keep their declared order after', async () => {
    const { orderedPlusActs, PLUS_ACTS, OWN_USAGE_SCOPE } = await import('../../src/v2/vandaagPlus.js');
    const { createActionFrequencyStore } = await import('../../src/v2/actionFrequency.js');
    const f = createActionFrequencyStore();
    const last = PLUS_ACTS.at(-1);
    f.bump(OWN_USAGE_SCOPE, last.id, 3);
    expect(orderedPlusActs(PLUS_ACTS, f)[0].id).toBe(last.id);
    expect(orderedPlusActs(PLUS_ACTS, null).map((a) => a.id)).toEqual(PLUS_ACTS.map((a) => a.id));
  });
});

describe('a line that puts something on a list NOBODY holds asks to make that list, never a chore (help-card audit)', () => {
  it('"zet melk op boodschappen" with no list of that name anywhere: the own card asks to make it; no task', async () => {
    const { OWN_DEVICES_SCOPE } = await import('../../src/v2/grantsManifest.js');
    for (const line of ['zet melk op boodschappen', 'zet melk op de boodschappen']) {
      const r = plusLineOutcome(line, { circles: [circle('c1', 'Thuis', ['lists', 'tasks'], [])], own: { lists: [] } });
      expect(r, line).toMatchObject({ kind: 'circle', atOnce: false, makeList: 'boodschappen', to: [{ own: true }] });
      expect(r.command, line).toEqual({ appOrigin: 'lists', opId: 'createList', args: { text: 'boodschappen', circleId: OWN_DEVICES_SCOPE } });
    }
  });

  it('the card says so, in the words of the ruling', async () => {
    const { plusCardWords } = await import('../../src/v2/vandaagPlus.js');
    const t = (k, v = {}) => (k === 'circle.vandaag.plus_make_list_ask' ? `Een lijst '${v.list}' bestaat nog niet. Maken?` : k);
    const words = plusCardWords({ line: 'zet melk op boodschappen', makeList: 'boodschappen', to: [{ own: true }], command: { appOrigin: 'lists', opId: 'createList' } }, { t });
    expect(words.question).toBe("Een lijst 'boodschappen' bestaat nog niet. Maken?");
  });

  // A line naming a list nobody holds asks to make the list: never a circle's task by a guess.
  it('"zet zonnebrand en slippers op vakantie" in a circle without that list: asks to make the list, never a circle task', () => {
    const r = plusLineOutcome('zet zonnebrand en slippers op vakantie', { circles: [circle('c1', 'Thuis', ['lists', 'tasks'], [])], own: { lists: [] } });
    expect(r, JSON.stringify(r)).toMatchObject({ makeList: 'vakantie', atOnce: false, command: { opId: 'createList' } });
    expect(r.circleId ?? null, 'not a circle act').toBeNull();
    expect(r.command.opId).not.toBe('addTask');
  });

  it('a list that DOES exist is not asked about: a circle holding it still runs there at once', () => {
    const r = plusLineOutcome('zet melk op de boodschappen', { circles: [circle('c1', 'Thuis', ['lists', 'tasks'], [SHOP])], own: { lists: [] } });
    expect(r).toMatchObject({ kind: 'circle', atOnce: true, circleId: 'c1', command: { opId: 'addToList' } });
  });
});

// Walked on a phone: "zet chips op de lijst Feestlijst in de kring Admintest" asked in which circle, and read as a task.
describe('a line that names its circle at the END, and its list as "the list X"', () => {
  const FEAST = { name: 'Feestlijst', kind: 'list' };
  const both = () => [circle('a', 'Admintest', ['lists', 'tasks'], [FEAST]), circle('b', 'Ander', ['lists', 'tasks'], [FEAST])];
  const there = { kind: 'circle', atOnce: true, circleId: 'a', command: { appOrigin: 'lists', opId: 'addToList', args: { list: 'Feestlijst', text: 'chips', circleId: 'a' } } };

  it.each([
    'zet chips op de lijst Feestlijst in de kring Admintest',
    'zet chips op de Feestlijst in de kring Admintest',
    'zet chips op Feestlijst in Admintest',
    'Zet chips op Feestlijst in de kring admintest.',
    'put chips on the list Feestlijst in the circle Admintest',
    'add chips to Feestlijst in Admintest',
  ])('"%s": that circle, at once, the list itself', (line) => {
    expect(plusLineOutcome(line, { circles: both(), own: { lists: [] } })).toMatchObject(there);
  });

  it('"de lijst X" alone is list X: no circle named, two hold it, so the card asks', () => {
    expect(plusLineOutcome('zet chips op de lijst Feestlijst', { circles: both(), own: { lists: [] } }))
      .toMatchObject({ atOnce: false, to: [{ circleId: 'a' }, { circleId: 'b' }], command: { opId: 'addToList', args: { list: 'Feestlijst', text: 'chips' } } });
  });

  it.each(['zet chips op de lijst Feestlijst in de kring Admintest', 'Admintest: zet chips op de lijst Feestlijst'])(
    '"%s", and that circle has no such list: asks to make it THERE, never a chore', (line) => {
      const circles = [circle('a', 'Admintest', ['lists', 'tasks'], []), circle('b', 'Ander', ['lists', 'tasks'], [FEAST])];
      const r = plusLineOutcome(line, { circles, own: { lists: [] } });
      expect(r).toMatchObject({
        kind: 'circle', atOnce: false, makeList: 'Feestlijst', to: [{ circleId: 'a', name: 'Admintest' }],
        command: { appOrigin: 'lists', opId: 'createList', args: { text: 'Feestlijst', circleId: 'a' } },
        followUp: { appOrigin: 'lists', opId: 'addToList', args: { list: 'Feestlijst', text: 'chips', circleId: 'a' } },
      });
    });

  it('that card names the circle on its button', async () => {
    const { plusCardWords } = await import('../../src/v2/vandaagPlus.js');
    const t = (k, v = {}) => (k === 'circle.vandaag.plus_circle_in' ? `In ${v.name}` : k);
    const w = plusCardWords({ line: 'x', makeList: 'Feestlijst', to: [{ circleId: 'a', name: 'Admintest' }], command: { appOrigin: 'lists', opId: 'createList' } }, { t });
    expect(w.labelFor({ circleId: 'a', name: 'Admintest' })).toBe('In Admintest');
  });

  it('an ending that is no circle, or that the line needs, stays part of the line', () => {
    // a name no circle has
    expect(plusLineOutcome('zet chips op de boodschappen in Verweg', { circles: both(), own: { lists: [] } })?.circleId ?? null).toBeNull();
    // the circle's own name is also its list's: "in" names nothing apart
    const r = plusLineOutcome('zet chips op Feestlijst', { circles: [circle('f', 'Feestlijst', ['lists'], [FEAST])], own: { lists: [] } });
    expect(r).toMatchObject({ circleId: 'f', command: { args: { text: 'chips' } } });
    // two circles of one name: no guess
    const twins = [circle('a', 'Admintest', ['lists'], [FEAST]), circle('a2', 'Admintest', ['lists'], [FEAST])];
    expect(plusLineOutcome('zet chips op Feestlijst in de kring Admintest', { circles: twins, own: { lists: [] } })?.atOnce ?? false).toBe(false);
  });

  it('the person\'s own list of that name does not take a line that names a circle', () => {
    expect(plusLineOutcome('zet chips op Feestlijst in de kring Admintest', { circles: both(), own: { lists: [FEAST] } })).toMatchObject(there);
  });
});

// EVERYDAY LINES THE "+" READS WITHOUT A MODEL (Frits 2026-12-23): gate phrases, en and nl, onto ops that exist.
describe('everyday lines: something ran out, today\'s plan, is X on the list', () => {
  const home = [circle('c1', 'Thuis', ['lists', 'calendar', 'tasks'], [SHOP, { name: 'Feestlijst', kind: 'list' }])];
  it('"we have no eggs left" puts eggs on the shopping list, at once', () => {
    for (const [line, text] of [['we hebben geen eieren meer', 'eieren'], ['de melk is op', 'melk'], ["we're out of eggs", 'eggs'], ['we have no milk left', 'milk']]) {
      expect(plusLineOutcome(line, { circles: home }), line).toMatchObject({ kind: 'circle', atOnce: true, circleId: 'c1', command: { opId: 'addToList', args: { list: 'Boodschappen', text } } });
    }
    // not a running-out line: needing nothing, or no shopping list to put it on
    expect(plusLineOutcome('we hebben geen melk nodig', { circles: home })?.command?.opId).not.toBe('addToList');
    expect(plusLineOutcome('we hebben geen eieren meer', { circles: [circle('c2', 'Werk', ['lists'], [])] })?.command?.opId).not.toBe('addToList');
  });
  it('"what is on the plan today?" reads that day', () => {
    for (const line of ['wat staat er vandaag op de planning?', 'wat staat er vandaag op het programma', "what's the plan for today?", "what's on the plan for tomorrow"]) {
      expect(plusLineOutcome(line, { circles: home }), line).toMatchObject({ kind: 'circle', atOnce: true, command: { opId: 'weekOverview', args: { day: expect.any(String) } } });
    }
  });
  it('"is there milk on the list?" reads the list: the shopping list when no list is named', () => {
    for (const [line, list] of [['is there milk on the list?', 'Boodschappen'], ['staat er melk op de lijst?', 'Boodschappen'], ['staat er chips op de Feestlijst?', 'Feestlijst'], ['is there cake on the Feestlijst', 'Feestlijst']]) {
      expect(plusLineOutcome(line, { circles: home }), line).toMatchObject({ kind: 'circle', atOnce: true, command: { opId: 'listEntries', args: { list } } });
    }
  });
});
