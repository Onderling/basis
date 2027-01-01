// A CIRCLE TILE IN THE CIRCLE'S OWN WORDS (walk 2026-12-29): the preview of a task names it by the declared noun
// (noun.task, the tasks manifest), never the household bot's own word, and the circle's own answer carries no "bot:" in
// front; the member count is singular for one member.
import { describe, it, expect, beforeAll } from 'vitest';
import { initLocalisation, t } from '../../src/localisation.js';
import { buildTilePreviews } from '../../src/v2/circleTilePreviews.js';
import { circleRowView } from '../../src/v2/listRows.js';

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

const line = (actor, text) => ({ id: `m-${text}`, ts: 1000, type: 'chat-message', actor, payload: { circleId: 'c1', text, actor } });

const said = (key, vars) => ({ key, vars });
const botLine = (text, s) => ({ id: `m-${text}`, ts: 1000, type: 'chat-message', actor: 'bot', payload: { circleId: 'c1', text, actor: 'bot', said: s } });

describe('the tile preview', () => {
  it("the circle's own answer to a claimed task names the task by its declared noun, with no bot: in front", () => {
    const s = said('circle.reply.chore_claimed', { title: 'Water the plants' });
    const p = buildTilePreviews({ events: [botLine(t('circle.reply.chore_claimed', { title: 'Water the plants', when: '' }), s)], circles: [{ id: 'c1' }], t });
    expect(p.c1.subtitle).toBe("Task 'Water the plants' is taken.");
  });

  it('every line of a task the reply says is worded on the tile with the noun, never the reply\'s own word', () => {
    for (const [key, vars] of [['chore_claimed', {}], ['chore_theirs', { name: 'Ann' }], ['chore_given', {}], ['chore_open', {}], ['chore_due', {}], ['chore_removed', {}], ['chore_edited', {}]]) {
      const p = buildTilePreviews({ events: [botLine('x', said(`circle.reply.${key}`, { title: 'Lamp', ...vars }))], circles: [{ id: 'c1' }], t });
      expect(p.c1.subtitle, key).toMatch(/^Task 'Lamp' /);
    }
  });

  it('the read lines too: a held task names who holds it, an open one says nobody has it yet', () => {
    const held = { key: 'circle.reply.who_held', vars: { title: 'Lamp' }, who: [{ name: 'Ann' }], when: { at: null, dayOnly: 'auto', suffix: true } };
    const open = { key: 'circle.reply.who_open', vars: { title: 'Lamp' }, when: { at: null, dayOnly: 'auto', suffix: true } };
    expect(buildTilePreviews({ events: [botLine('x', held)], circles: [{ id: 'c1' }], t }).c1.subtitle).toBe("Task 'Lamp' is held by Ann.");
    expect(buildTilePreviews({ events: [botLine('x', open)], circles: [{ id: 'c1' }], t }).c1.subtitle).toBe("Task 'Lamp' has nobody yet.");
  });

  it('a task with a day keeps its day on the tile, as the reply said it', () => {
    const at = new Date(2027, 0, 4, 12, 0).getTime();
    const due = { key: 'circle.reply.chore_due', vars: { title: 'Lamp' }, when: { at, dayOnly: true, suffix: false } };
    const sub = buildTilePreviews({ events: [botLine('x', due)], circles: [{ id: 'c1' }], t }).c1.subtitle;
    expect(sub).toMatch(/^Task 'Lamp' is on .*4/);
    expect(sub).not.toMatch(/has a day/);
  });

  it('in Dutch the tile names a taak (the declared noun), as the tab says Taken', () => {
    const tn = (k, o) => t(k, o, 'nl');
    const p = buildTilePreviews({ events: [botLine('x', said('circle.reply.chore_claimed', { title: 'Planten' }))], circles: [{ id: 'c1' }], t: tn });
    expect(p.c1.subtitle).toBe("Taak 'Planten' is opgepakt.");
  });

  it('an older answer with no said (written before it was kept) is read back from its text and named by the noun', () => {
    const tile = (text, tr = t) => buildTilePreviews({ events: [botLine(text, undefined)], circles: [{ id: 'c1' }], t: tr }).c1.subtitle;
    expect(tile("Chore 'Water the plants' is taken.")).toBe("Task 'Water the plants' is taken.");
    expect(tile("Chore 'Lamp' is Ann's, Fri 9 Oct.")).toBe("Task 'Lamp' is Ann's, Fri 9 Oct.");
    expect(tile("Chore 'Lamp' is held by you.")).toBe("Task 'Lamp' is held by you.");
    // the bot answered in Dutch, the reader reads English: still the reader's noun and words
    expect(tile("Klusje 'Planten' is opgepakt.")).toBe("Task 'Planten' is taken.");
    expect(tile("Chore 'Planten' is taken.", (k, o) => t(k, o, 'nl'))).toBe("Taak 'Planten' is opgepakt.");
    // a line that only looks like one is left as it was
    expect(tile("Chore list for today")).toBe('Chore list for today');
  });

  it('a bot line that says nothing structured shows its text; the person\'s own line says You, never me', () => {
    expect(buildTilePreviews({ events: [botLine('Hallo daar', undefined)], circles: [{ id: 'c1' }], t }).c1.subtitle).toBe('Hallo daar');
    expect(buildTilePreviews({ events: [line('me', 'hallo')], circles: [{ id: 'c1' }], t }).c1.subtitle).toBe('You: hallo');
  });
});

describe('the member count', () => {
  it('one member is singular, more are plural, in en and nl', () => {
    expect(circleRowView({ id: 'c1', name: 'W', memberCount: 1 }, {}, t).line).toBe('1 member');
    expect(circleRowView({ id: 'c1', name: 'W', memberCount: 3 }, {}, t).line).toBe('3 members');
    expect(t('circle.members', { count: 1 }, 'nl')).toBe('1 lid');
    expect(t('circle.members', { count: 3 }, 'nl')).toBe('3 leden');
  });
});
