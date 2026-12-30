/**
 * A LINE THAT GOES WITHOUT ASKING: the person ticked "next time without asking" for one place, and types a line for it
 * again. Only their own words, as typed, to one place that is on the list; everything else is still a card.
 */
import { describe, it, expect } from 'vitest';
import { setOwn, SENT_UNASKED_KEY } from '@onderling/agent-registry';
import { createPlusDoor, ownPlaceCatalogue } from '../../src/assistant/plusDoor.js';
import { PASS_LINE_OP } from '../../src/v2/passLine.js';
import { plusCardWords } from '../../src/v2/vandaagPlus.js';
import { sentUnaskedRow, sentUnaskedLine } from '../../src/v2/sentUnaskedRow.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { EventLog } from '../../src/eventLog.js';

const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);
const circles = [{ id: 'c1', name: 'Thuis' }, { id: 'c2', name: 'Werk' }];
const contacts = [
  { contactId: 'k-anna', name: 'Anna de Boer', peerAddr: 'a1' }, { contactId: 'k-anna2', name: 'Anna Smit', peerAddr: 'a2' },
  { contactId: 'k-bea', name: 'Bea', peerAddr: 'b1' },
];
const SLASH = ownPlaceCatalogue({}).catalogue.opsById.get(PASS_LINE_OP).op.surfaces.slash.command;

function make({ lists = {}, circlesHere = circles, llm = undefined, send = { ok: true, passed: { to: 'contact:k-bea', name: 'Bea' } }, ceiling = 3 } = {}) {
  const calls = [];
  const readAs = (self) => async (app, op, args) => {
    if (op === 'getPlusCeiling') return { ok: true, ceiling };
    if (op === 'getSentUnasked') return { ok: true, kinds: {}, to: lists[args.id] ?? {} };
    calls.push({ self, op, args });
    return op === PASS_LINE_OP ? send : { ok: true };
  };
  const threads = createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });
  const door = createPlusDoor({ t, readAs, llm, threads, threadId: 'own:me', circles: async () => circlesHere, contacts: async () => contacts, ownRoute: { kind: 'local' } });
  return { door, sent: () => calls.filter((c) => c.op === PASS_LINE_OP), calls: () => calls.filter((c) => [PASS_LINE_OP, 'setSentUnasked'].includes(c.op)) };
}
const bea = { default: { 'contact:k-bea': 'Bea' } };

describe('a line for a place on the list', () => {
  it('typed, to that one place: it goes at once, as typed, and the answer says to whom', async () => {
    const { door, sent } = make({ lists: bea });
    const r = await door.read(`${SLASH} Bea: ik ben later`);
    expect(r.card, JSON.stringify(r)).toBeUndefined();
    expect(sent().map((c) => c.args)).toEqual([{ text: 'ik ben later', to: 'contact:k-bea' }]);
    expect(r.done).toContain('plus_message_sent');
    expect(r.done).toContain('Bea');
  });

  it('the plain line to the circle too, with one circle; with two it is asked which', async () => {
    const lists = { default: { 'circle:c1': 'Thuis' } };
    const one = make({ lists, circlesHere: circles.slice(0, 1), send: { ok: true, passed: { to: 'circle:c1', name: 'Thuis' } } });
    expect((await one.door.read('tell the circle I am late')).done).toContain('Thuis');
    expect(one.sent().map((c) => c.args)).toEqual([{ text: 'I am late', to: 'circle:c1' }]);
    const two = make({ lists });
    expect((await two.door.read('tell the circle I am late')).card?.to).toHaveLength(2);
    expect(two.sent()).toEqual([]);
  });

  it('a place that is not on it, and a name that fits two, are asked', async () => {
    const { door, sent } = make({ lists: { default: { 'contact:k-anna': 'Anna de Boer' } } });
    expect((await door.read(`${SLASH} Bea: ik ben later`)).card).toBeTruthy();
    expect((await door.read(`${SLASH} Anna: ik ben later`)).card?.to).toHaveLength(2);
    expect(sent()).toEqual([]);
  });

  it('a line the model worded is always asked, also to that place, and its card offers no tick', async () => {
    const llm = { invoke: async () => ({ toolCalls: [{ id: PASS_LINE_OP, args: { text: 'ik ben later', to: 'Bea' } }] }) };
    const { door, sent } = make({ lists: bea, llm });
    const r = await door.read('zeg tegen Bea dat ik ben later');
    expect(r.card, JSON.stringify(r)).toBeTruthy();
    expect(r.card.mayRemember).toBeUndefined();
    expect(sent()).toEqual([]);
  });

  it('several selves read together: only when it is on every list', async () => {
    const both = { selves: ['default', 'p-1'], asSelf: 'default' };
    const half = make({ lists: bea });
    expect((await half.door.read(`${SLASH} Bea: ik ben later`, both)).card).toBeTruthy();
    const full = make({ lists: { ...bea, 'p-1': { 'contact:k-bea': 'Bea' } } });
    expect((await full.door.read(`${SLASH} Bea: ik ben later`, both)).done).toContain('Bea');
  });

  it('a persona kept to its own things sends nothing; a send that fails says so', async () => {
    const own = make({ lists: bea, ceiling: 2 });
    expect((await own.door.read(`${SLASH} Bea: ik ben later`)).error).toContain('plus_ceiling_refused');
    expect(own.sent()).toEqual([]);
    const down = make({ lists: bea, send: { ok: false, error: 'not-sent' } });
    expect((await down.door.read(`${SLASH} Bea: ik ben later`)).error).toContain('not-sent');
  });
});

describe('the tick on the card', () => {
  const run = async () => ({ error: null, done: 'gone' });
  it('stands on the card of a typed line for one place; ticked and sent, that place is on the list of the self the "+" writes as', async () => {
    const { door, calls } = make();
    const { card } = await door.read(`${SLASH} Bea: ik ben later`);
    expect(plusCardWords(card, { t }).remember).toContain('plus_message_remember');
    await door.exchange({ asSelf: 'p-1' }, run, card, { remember: true });
    expect(calls()).toEqual([{ self: 'p-1', op: 'setSentUnasked', args: { id: 'p-1', to: 'contact:k-bea', name: 'Bea', how: 'written' } }]);
  });

  it('several selves in the turn: kept for each, or the next line would still be asked', async () => {
    const { door, calls } = make();
    const { card } = await door.read(`${SLASH} Bea: ik ben later`);
    await door.exchange({ selves: ['p-1', 'p-2'] }, run, card, { remember: true });
    expect(calls().map((c) => c.args.id)).toEqual(['p-1', 'p-2']);
  });

  it('not ticked, not sent, or a card without the tick: nothing is kept', async () => {
    const { door, calls } = make();
    const { card } = await door.read(`${SLASH} Bea: ik ben later`);
    await door.exchange({}, run, card);
    await door.exchange({}, async () => ({ error: 'not-sent' }), card, { remember: true });
    await door.exchange({}, run, { ...card, mayRemember: undefined }, { remember: true });
    expect(calls()).toEqual([]);
  });

  it('a choice of places has no tick: the same words would be asked again', async () => {
    const { door } = make();
    const { card } = await door.read(`${SLASH} Anna: ik ben later`);
    expect(card.to).toHaveLength(2);
    expect(plusCardWords(card, { t }).remember).toBeUndefined();
  });
});

describe('the persona card in Mij', () => {
  it('names each place, and takes it off by the list\'s own op', () => {
    const row = sentUnaskedRow({ id: 'p-1', properties: setOwn({}, SENT_UNASKED_KEY, { kinds: { iban: 'without' }, to: { 'contact:k-bea': 'Bea' } }) });
    expect(row.entries).toHaveLength(2);
    expect(sentUnaskedLine(row.entries[1], { t })).toContain('Bea');
    expect(row.entries[1].remove).toEqual({ app: 'agents', opId: 'setSentUnasked', args: { id: 'p-1', to: 'contact:k-bea', how: 'ask' } });
  });
});
