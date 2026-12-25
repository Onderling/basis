/**
 * PASSING A LINE from the "+" to a circle, a person or a bot: one op (`passLine`), always a card, and its yes goes out by
 * the two sends that exist (a circle line's, a contact thread's). Nothing leaves before a button is pressed.
 */
import { describe, it, expect, vi } from 'vitest';
import { opWeight } from '@onderling/app-manifest';
import { PASS_LINE_OP, passRef, passPlaces, passCard, passLine, sendContactLine } from '../../src/v2/passLine.js';
import { messagesManifest } from '../../src/v2/messagesManifest.js';
import { plusLineOutcome, plusCardCommands, plusCircleOp } from '../../src/v2/vandaagPlus.js';
import { narrowCatalogueForLine } from '../../src/v2/toolFamilies.js';
import { EventLog } from '../../src/eventLog.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { createPlusDoor, ownPlaceCatalogue, ownPlaceWeight } from '../../src/assistant/plusDoor.js';

const t = (k, v) => `${k}${v ? JSON.stringify(v) : ''}`;
const circles = [{ id: 'c1', name: 'Thuis', lists: [], manifestsByOrigin: {} }, { id: 'c2', name: 'Werk', lists: [], manifestsByOrigin: {} }];
const contacts = [
  { contactId: 'k-anna', name: 'Anna de Boer', peerAddr: 'a-anna' },
  { contactId: 'k-bot', name: 'Huisbot', peerAddr: 'a-bot', isBot: true },
  { contactId: 'k-gone', name: 'Bas', peerAddr: 'a-bas', hidden: true },
  { contactId: 'k-shut', name: 'Cor', peerAddr: 'a-cor', writeTo: { blocked: 'no-route' } },
];

describe('who a line can be passed to', () => {
  const places = passPlaces({ circles, contacts });
  it('the circles, the people and the bots that can be written to; not a hidden one, not one with no way there', () => {
    expect(places.map((p) => p.ref)).toEqual(['circle:c1', 'circle:c2', 'contact:k-anna', 'contact:k-bot']);
  });
  it('a name picks its place, also by its first word; no name offers the circles only', () => {
    expect(passCard('x', { text: 'hoi', to: 'anna' }, places).to.map((r) => r.ref)).toEqual(['contact:k-anna']);
    expect(passCard('x', { text: 'hoi', to: 'Huisbot' }, places).to.map((r) => r.ref)).toEqual(['contact:k-bot']);
    expect(passCard('x', { text: 'hoi' }, places).to.map((r) => r.ref)).toEqual(['circle:c1', 'circle:c2']);
  });
  it('a name that fits two is asked, and one nobody has gives no card', () => {
    const two = passPlaces({ circles, contacts: [...contacts, { contactId: 'k-anna2', name: 'Anna Smit', peerAddr: 'a2' }] });
    expect(passCard('x', { text: 'hoi', to: 'Anna' }, two).to).toHaveLength(2);
    expect(passCard('x', { text: 'hoi', to: 'Dirk' }, places)).toBeNull();
    expect(passCard('x', { text: '  ', to: 'Anna' }, places)).toBeNull();
  });
});

describe('the op', () => {
  it('is offered in the own place, and weighs as writing in a circle: a persona kept to its own things has none of it', () => {
    const op = messagesManifest.operations.find((o) => o.id === PASS_LINE_OP);
    expect(op.scopes).toEqual(['own']);
    expect(opWeight(messagesManifest, op)).toBe(3);
    expect(ownPlaceWeight(messagesManifest, op)).toBe(3);
    expect(ownPlaceCatalogue({}).catalogue.opsById.has(PASS_LINE_OP)).toBe(true);
  });
  it('hands the words to the send of the place that was picked, and to no other', async () => {
    const circle = vi.fn(async () => ({ ok: true })); const contact = vi.fn(async () => ({ ok: true }));
    expect(await passLine({ text: ' hoi ', to: 'circle:c2' }, { circle, contact })).toMatchObject({ ok: true, passed: { to: 'circle:c2' } });
    expect(circle).toHaveBeenCalledWith('c2', 'hoi'); expect(contact).not.toHaveBeenCalled();
    await passLine({ text: 'hoi', to: 'contact:k-anna' }, { circle, contact });
    expect(contact).toHaveBeenCalledWith('k-anna', 'hoi'); expect(circle).toHaveBeenCalledTimes(1);
  });
  it('a name is no place, and a shell that gave no send says so: nothing goes out, and never "sent"', async () => {
    const circle = vi.fn();
    expect(await passLine({ text: 'hoi', to: 'Thuis' }, { circle })).toMatchObject({ ok: false, error: 'no-such-place' });
    expect(await passLine({ text: 'hoi', to: 'contact:k-anna' }, { circle })).toMatchObject({ ok: false, error: 'no-way-to-send' });
    expect(circle).not.toHaveBeenCalled();
  });
});

describe('to a contact: the thread\'s own send', () => {
  const channel = () => ({ sendTurn: vi.fn(({ text }) => ({ messageId: 'm1', text, sent: Promise.resolve({ ok: true }) })) });
  it('goes to the address the thread would use, with the filter the contact asked for', async () => {
    const ch = channel();
    const rows = [{ contactId: 'k-anna', peerAddr: 'a-anna', writeTo: { peerAddr: 'circle-anna' }, redact: 'pre-send' }];
    expect(await sendContactLine({ channel: ch, rows, contactId: 'k-anna', text: 'hoi' })).toMatchObject({ ok: true });
    expect(ch.sendTurn.mock.calls[0][0]).toMatchObject({ peerAddr: 'circle-anna', threadId: 'k-anna', text: 'hoi' });
    expect(ch.sendTurn.mock.calls[0][0].floor).toBeTruthy();
  });
  it('a contact with no way there, or one that is not on the list: nothing leaves', async () => {
    const ch = channel();
    expect(await sendContactLine({ channel: ch, rows: contacts, contactId: 'k-shut', text: 'hoi' })).toMatchObject({ ok: false });
    expect(await sendContactLine({ channel: ch, rows: contacts, contactId: 'k-nobody', text: 'hoi' })).toMatchObject({ ok: false });
    expect(ch.sendTurn).not.toHaveBeenCalled();
  });
});

describe('the "+"', () => {
  it('the own model is handed the op for a line that asks to tell somebody something, and not for another line', () => {
    const { catalogue } = ownPlaceCatalogue({});
    const offered = (line) => narrowCatalogueForLine(catalogue, line, { own: true, keep: [], otherwise: () => false }).opsById.has(PASS_LINE_OP);
    for (const line of ['zeg tegen Anna dat ik later ben', 'stuur Huisbot een berichtje: licht uit', 'tell Anna I am late']) expect(offered(line), line).toBe(true);
    expect(offered('zet melk op boodschappen')).toBe(false);
  });

  it('the plain line "tell the circle …" makes the same card, and its yes is this op', () => {
    const o = plusLineOutcome('tell the circle I am late', { circles });
    expect(o).toMatchObject({ kind: 'circle', atOnce: false, command: { opId: PASS_LINE_OP, args: { text: 'I am late' } } });
    expect(o.to.map(passRef)).toEqual(['circle:c1', 'circle:c2']);
    const [cmd] = plusCardCommands(o);
    expect(plusCircleOp(cmd, passRef(o.to[1]))).toEqual({ app: 'messages', opId: PASS_LINE_OP, args: { text: 'I am late', to: 'circle:c2' } });
  });

  it('a slash line is a card too, never sent at once', async () => {
    const calls = [];
    const readAs = () => async (app, op, args) => { calls.push([op, args]); return op === 'getPlusCeiling' ? { ok: true, ceiling: 3 } : { ok: true }; };
    const door = createPlusDoor({ t, readAs, circles: async () => circles, contacts: async () => contacts });
    const slash = ownPlaceCatalogue({}).catalogue.opsById.get(PASS_LINE_OP).op.surfaces.slash.command;
    const r = await door.read(`${slash} Anna: ik ben later`);
    expect(r.card).toMatchObject({ command: { opId: PASS_LINE_OP, args: { text: 'ik ben later' } }, to: [{ ref: 'contact:k-anna' }] });
    expect(calls.some(([op]) => op === PASS_LINE_OP)).toBe(false);
  });

  it('what the own model proposes is a card for the person it names, and the model was not told who the contacts are', async () => {
    let request = null;
    const llm = { invoke: async (req) => { request = req; return { toolCalls: [{ id: PASS_LINE_OP, args: { text: 'ik ben later', to: 'Anna' } }] }; } };
    const threads = createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });
    const door = createPlusDoor({ t, llm, threads, threadId: 'own:me', circles: async () => circles, contacts: async () => contacts, ownRoute: { kind: 'local' } });
    const r = await door.read('zeg tegen Anna dat ik later ben');
    expect(r.card, JSON.stringify(r)).toMatchObject({ door: 'model', message: { text: 'ik ben later' }, to: [{ ref: 'contact:k-anna' }] });
    const sent = JSON.stringify(request);
    expect(sent).toContain(PASS_LINE_OP);
    for (const held of ['de Boer', 'Huisbot', 'k-anna']) expect(sent, held).not.toContain(held);
  });

  it('a persona kept to its own things (2) is refused', async () => {
    const readAs = () => async () => ({ ok: true, ceiling: 2 });
    const door = createPlusDoor({ t, readAs, circles: async () => circles, contacts: async () => contacts });
    const slash = ownPlaceCatalogue({}).catalogue.opsById.get(PASS_LINE_OP).op.surfaces.slash.command;
    expect((await door.read(`${slash} Anna: ik ben later`)).error).toContain('plus_ceiling_refused');
  });
});
