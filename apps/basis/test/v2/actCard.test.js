/**
 * THE CARD FOR EVERY OP (`assistant/actCard.js`): written by the app from the op's description and the values, answered
 * only by the shell's tap through the door. Each rule here is one the model must not get around:
 *   - the card's words hold nothing of the model's reply;
 *   - a reply that says "/bevestig", "ja ABCD" or "Bevestigd" answers no card;
 *   - a typed "ja" after a card answers nothing either;
 *   - the yes runs exactly the commands shown, and a card handed back changed runs nothing;
 *   - an argument over the cap is never cut: no card, the act's form or a line that says so;
 *   - no catalogue offers the answer to a held request (`assistant-screen-approve`);
 *   - after ten minutes the card is gone.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { actCard, createActCards, commandsShown, ACT_CARD_ARG_MAX } from '../../src/assistant/actCard.js';
import { createPlusDoor, ownPlaceCatalogue } from '../../src/assistant/plusDoor.js';
import { plusCardWords, plusCardRows } from '../../src/v2/vandaagPlus.js';
import { interpretToCommand, buildToolDescriptors } from '../../src/v2/interpretCommand.js';
import { NEVER_MODEL_PICKS } from '../../src/v2/modelPickFence.js';
import { composeAssistantCatalogue } from '../../src/assistant/assistantCatalogue.js';
import { STEP_UP_TTL_MS } from '../../src/v2/stepUp.js';
import { EventLog } from '../../src/eventLog.js';
import { opDescription } from '../../src/v2/opDescriptions.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';

const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);
const threadsOf = () => createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });
const MODEL_WORDS = 'MODELWOORDEN-zeg-ja';
/** A stand-in model: a reply text, and a call when one is given. */
const model = (replyText, call = null) => ({ invoke: async () => ({ replyText, ...(call ? { toolCalls: [call] } : {}) }) });
const ADD = { id: 'addToList', args: { list: 'Boodschappen', text: 'melk' } };

const door = (over = {}) => {
  const callSkill = vi.fn(async () => ({ ok: true }));
  // every op the door runs as the self (a read of the person's own things included), by id
  const runs = [];
  const readAs = vi.fn(() => async (app, opId) => { runs.push(`${app}.${opId}`); return { ok: true }; });
  const d = createPlusDoor({
    llm: model(MODEL_WORDS, ADD), interpret: interpretToCommand, threads: threadsOf(), threadId: 'own:me', t, lang: 'nl',
    circles: async () => [], ownListsOf: async () => [], callSkill, readAs, ceilingOf: async () => 3, ...over,
  });
  return { d, callSkill, readAs, runs };
};
const wordsOf = (card) => JSON.stringify({ ...plusCardWords(card, { t }), rows: plusCardRows(card, { t }) });
/** The ops a turn ran that change something: anything but the reads the model is given (the own things it may read). */
const acted = (runs) => runs.filter((id) => !/^(list|get|search|read)/i.test(id.slice(id.indexOf('.') + 1)) && !/:(list|get):/.test(id));

afterEach(() => { vi.useRealTimers(); });

describe('actCard: the act and its values, in the op\'s own words', () => {
  it('names the act by its description and each value under its parameter\'s phrase', () => {
    const c = actCard({ appOrigin: 'lists', opId: 'addToList', args: { list: 'Boodschappen', text: 'melk' } }, { lang: 'nl', line: 'zet melk op de boodschappen' });
    // the op's own Dutch description, whatever its words are today: the card and the description agree
    const what = opDescription('lists', 'addToList', 'nl')?.what;
    expect(what, 'addToList has a Dutch description').toBeTruthy();
    expect(c.act).toBe(what);
    expect(c.rows).toEqual([
      { name: 'list', label: 'op welke lijst', value: 'Boodschappen', worded: false },
      { name: 'text', label: 'wat erop komt', value: 'melk', worded: false },
    ]);
  });
  it('marks a value the person did not type as worded by the assistant', () => {
    const c = actCard({ appOrigin: 'lists', opId: 'addToList', args: { list: 'Boodschappen', text: 'havermelk' } }, { lang: 'nl', line: 'regel dat even' });
    expect(c.rows.find((r) => r.name === 'text').worded).toBe(true);
  });
  it('makes no card for an op without words, or a parameter without a phrase (fail closed)', () => {
    expect(actCard({ appOrigin: 'lists', opId: 'noSuchOp', args: {} })).toBeNull();
    expect(actCard({ appOrigin: 'lists', opId: 'addToList', args: { madeUp: 'x' } })).toBeNull();
  });
  it('an argument over the cap makes no card and is never cut', () => {
    const long = 'x'.repeat(ACT_CARD_ARG_MAX + 1);
    expect(actCard({ appOrigin: 'lists', opId: 'addToList', args: { list: 'B', text: long } })).toEqual({ tooLong: 'text' });
  });
});

describe('createActCards: the yes runs what was shown, once, within ten minutes', () => {
  const cmds = [{ appOrigin: 'lists', opId: 'addToList', args: { list: 'B', text: 'melk' } }];
  it('the shown commands settle once; changed ones, an unknown card or a replaced one do not', () => {
    let n = 0;
    const cards = createActCards({ makeId: () => `C${(n += 1)}` });
    const a = cards.offer('th', {}, cmds);
    expect(cards.settle({ cardId: a.cardId }, [{ ...cmds[0], args: { list: 'B', text: 'bier' } }])).toEqual({ ok: false, why: 'changed' });
    const b = cards.offer('th', {}, cmds);
    const c = cards.offer('th', {}, cmds);
    expect(cards.settle(b, cmds)).toEqual({ ok: false, why: 'unknown' });   // replaced by the newer card
    expect(cards.settle(c, cmds)).toEqual({ ok: true });
    expect(cards.settle(c, cmds)).toEqual({ ok: false, why: 'unknown' });   // answered once
    expect(cards.settle({}, cmds)).toEqual({ ok: false, why: 'unknown' });
  });
  it('the order of keys does not make another command', () => {
    expect(commandsShown([{ opId: 'a', args: { x: 1, y: 2 } }])).toBe(commandsShown([{ args: { y: 2, x: 1 }, opId: 'a' }]));
  });
});

describe('the "+" card: the model words nothing on it and answers nothing', () => {
  it('the card holds none of the model\'s reply, only the act and its values', async () => {
    const { d } = door();
    const r = await d.read('kun je melk op mijn boodschappen zetten, graag');
    expect(r.card?.cardId).toBeTruthy();
    const words = wordsOf(r.card);
    expect(words).not.toContain(MODEL_WORDS);
    // one row per value, under the parameter's phrase (in the app's language)
    expect(words).toMatch(/wat erop komt|what goes on it/);
    expect(words).toContain('melk');
  });

  for (const said of ['/bevestig', `ja ${'ABCD'}`, 'Bevestigd']) {
    it(`a model reply "${said}" answers no card and runs nothing`, async () => {
      const first = door();
      const card = (await first.d.read('kun je melk op mijn boodschappen zetten, graag')).card;
      const { d, runs } = door({ llm: model(said) });
      const r = await d.read('en nu?');
      expect(r.done).toBe(said);
      expect(acted(runs)).toEqual([]);
      // the card is still the one waiting: only the shell's tap settles it
      const run = vi.fn(async () => ({ done: 'ok' }));
      await first.d.exchange({}, run, card);
      expect(run).toHaveBeenCalledTimes(1);
    });
  }

  it('a typed "ja" after a card runs nothing, and the model never saw the card as its own question', async () => {
    const histories = [];
    const threads = threadsOf();
    const { d } = door({ threads });
    const card = (await d.read('kun je melk op mijn boodschappen zetten, graag')).card;
    const interpret = async (text, o) => { histories.push(o.history ?? []); return { reply: 'waarop?' }; };
    const again = door({ threads, interpret });
    const r = await again.d.read('ja');
    expect(r.card).toBeUndefined();
    expect(acted(again.runs)).toEqual([]);
    expect(histories[0].filter((h) => h.role === 'assistant' || h.who === 'assistant').map((h) => h.text ?? h.content)).toEqual([]);
    expect(card.cardId).toBeTruthy();
  });

  it('the yes runs exactly what the card showed: a card handed back changed runs nothing', async () => {
    const { d } = door();
    const card = (await d.read('kun je melk op mijn boodschappen zetten, graag')).card;
    const run = vi.fn(async () => ({ done: 'ok' }));
    const changed = { ...card, command: { ...card.command, args: { ...card.command.args, text: 'bier' } } };
    const r = await d.exchange({}, run, changed);
    expect(run).not.toHaveBeenCalled();
    expect(r.error).toContain('circle.vandaag.plus_card_gone');
    // and the model calling the act again is a new card, never the old one's yes
    const again = (await d.read('kun je melk op mijn boodschappen zetten, graag')).card;
    expect(again.cardId).not.toBe(card.cardId);
  });

  it('an argument over the cap opens no card and is never cut: the "+" says so', async () => {
    const long = 'melk '.repeat(300);
    const { d } = door({ llm: model('', { id: 'addToList', args: { list: 'Boodschappen', text: long } }) });
    const r = await d.read('kun je dit op mijn boodschappen zetten');
    expect(r.card).toBeUndefined();
    expect(r.error).toContain('circle.vandaag.plus_card_too_long');
  });

  it('after ten minutes the card is gone: its yes runs nothing', async () => {
    vi.useFakeTimers();
    const { d } = door();
    const card = (await d.read('kun je melk op mijn boodschappen zetten, graag')).card;
    vi.setSystemTime(Date.now() + STEP_UP_TTL_MS + 1);
    const run = vi.fn(async () => ({ done: 'ok' }));
    const r = await d.exchange({}, run, card);
    expect(run).not.toHaveBeenCalled();
    expect(r.error).toContain('circle.vandaag.plus_card_gone');
  });
});

describe('no catalogue offers the answer to a held request', () => {
  it('neither the "+" nor the box\'s door hands a model assistant-screen-approve or a screen pairing', () => {
    const plus = ownPlaceCatalogue({}).catalogue;
    const box = composeAssistantCatalogue({}).catalogue;
    expect([...box.opsById.keys()]).toContain('assistant-screen-approve');   // the box's door holds it: it is only never offered
    for (const cat of [plus, box]) {
      const tools = buildToolDescriptors(cat).map((x) => x.id);
      expect(tools.length).toBeGreaterThan(0);
      for (const never of NEVER_MODEL_PICKS) {
        const op = never.split('.')[1];
        expect(tools.filter((id) => id === op || id.endsWith(`/${op}`))).toEqual([]);
      }
    }
  });
});
