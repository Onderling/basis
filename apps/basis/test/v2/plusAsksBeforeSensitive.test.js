/**
 * Before text that has the FORM of a bank account, a citizen number, a phone number or an e-mail address goes to a
 * model a company runs, the person's own "+" asks. The check looks at everything one model call carries (the line, the
 * own things looked up for it), on this device, and nothing has left when the card is shown.
 */
import { describe, it, expect } from 'vitest';
import { createPlusDoor } from '../../src/assistant/plusDoor.js';

const IBAN = 'NL91 ABNA 0417 1643 00';
const LINE = `can you think about the plumber, account ${IBAN}, some day`;
const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);

function door({ kind = 'cloud', unasked = {}, notes = [], reply = { replyText: 'fine' }, unreadable = false } = {}) {
  const sent = [];
  const writes = [];
  const turns = [];
  const memory = {
    remember: (_th, who, text) => turns.push({ who, text }),
    recent: () => turns.map((x) => `${x.who}: ${x.text}`),
    turns: () => turns,
  };
  const d = createPlusDoor({
    llm: { invoke: async (req) => { sent.push(JSON.stringify(req.messages)); return typeof reply === 'function' ? reply(req) : reply; } },
    threads: { memory }, threadId: 'own:me', t, lang: 'en',
    ownRoute: () => ({ set: true, kind, confidential: kind !== 'cloud' && kind !== 'local', host: 'model.example' }),
    readAs: () => async (_app, op, args) => {
      if (op === 'getPlusCeiling') return { ok: true, ceiling: 3 };
      if (op === 'getSentUnasked') { if (unreadable) throw new Error('no'); return { ok: true, kinds: unasked }; }
      if (op === 'setSentUnasked') { writes.push(args); return { ok: true }; }
      if (/note/i.test(op)) return { ok: true, items: notes };
      return { ok: true, items: [] };
    },
  });
  return { d, sent, writes, turns };
}

describe('the "+" asks before sensitive text goes to a company\'s model', () => {
  it('asks, and nothing has left: which kind, which words, whose model', async () => {
    const { d, sent } = door();
    const r = await d.read(LINE);
    expect(sent).toEqual([]);
    expect(r.askSend).toMatchObject({ line: LINE, kinds: ['iban'], host: 'model.example' });
    expect(r.askSend.found).toEqual([{ kind: 'iban', value: IBAN }]);
  });

  it('a route nobody outside reads is never asked about; one only said to be confidential is', async () => {
    for (const kind of ['local', 'confidential']) {
      const { d, sent } = door({ kind });
      expect((await d.read(LINE)).askSend).toBeUndefined();
      expect(sent[0]).toContain(IBAN);
    }
    const said = door({ kind: 'confidential-asserted' });
    expect((await said.d.read(LINE)).askSend).toBeTruthy();
    expect(said.sent).toEqual([]);
  });

  it('"without": the model sees a placeholder; what comes back holds the real value again', async () => {
    const { d, sent } = door({ reply: { replyText: 'I read account [iban].' } });
    const r = await d.answerSend((await d.read(LINE)).askSend, { how: 'without' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('[iban]');
    expect(sent[0]).not.toContain('0417');
    expect(r.done).toBe(`I read account ${IBAN}.`);
  });

  it('"written": sent as written', async () => {
    const { d, sent } = door();
    expect((await d.answerSend((await d.read(LINE)).askSend, { how: 'written' })).done).toBe('fine');
    expect(sent[0]).toContain(IBAN);
  });

  it('an own thing looked up for a harmless line is asked about too', async () => {
    const { d, sent } = door({ notes: [{ id: 'n1', type: 'note', text: `plumber account ${IBAN}`, label: `plumber account ${IBAN}` }] });
    const r = await d.read('what was that about the plumber account, roughly');
    expect(r.askSend?.kinds).toEqual(['iban']);
    expect(sent).toEqual([]);
  });

  it('an earlier turn is not asked about again: its value goes as a placeholder', async () => {
    const { d, sent } = door();
    await d.answerSend((await d.read(LINE)).askSend, { how: 'written' });
    const r = await d.read('and what do you think of the garden');
    expect(r.askSend).toBeUndefined();
    expect(sent[1]).not.toContain('0417');
    expect(sent[1]).toContain('[iban]');
  });

  it('"do not ask again" keeps the answer given, for that kind only', async () => {
    const { d, writes } = door();
    await d.answerSend((await d.read(LINE)).askSend, { how: 'without', remember: true });
    expect(writes).toEqual([{ id: 'default', kind: 'iban', how: 'without' }]);
    const kept = door({ unasked: { iban: 'without' } });
    expect((await kept.d.read(LINE)).askSend).toBeUndefined();
    expect(kept.sent[0]).not.toContain('0417');
    const both = door({ unasked: { iban: 'written' } });
    expect((await both.d.read(`${LINE} mail ann@mail.example`)).askSend.kinds).toEqual(['email']);
    expect(both.sent).toEqual([]);
  });

  it('a list that cannot be read asks', async () => {
    const { d, sent } = door({ unreadable: true });
    expect((await d.read(LINE)).askSend).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it('"not now": nothing is sent, and the conversation says so', async () => {
    const { d, sent, turns } = door();
    await d.answerSend((await d.read(LINE)).askSend, { how: 'no' });
    expect(sent).toEqual([]);
    expect(turns.map((x) => x.who)).toEqual(['you', 'system']);
  });

  it('an answer covers what the card showed, never a value found later', async () => {
    const { d, sent } = door();
    const card = (await d.read(LINE)).askSend;
    const r = await d.answerSend({ ...card, line: `${LINE} and also NL20 INGB 0001 2345 67` }, { how: 'written' });
    expect(r.askSend.found.map((f) => f.value)).toEqual(['NL20 INGB 0001 2345 67']);
    expect(sent).toEqual([]);
  });

  it('two numbers of one kind stay two: each comes back as itself', async () => {
    const other = 'NL20 INGB 0001 2345 67';
    const { d, sent } = door({ reply: { replyText: 'from [iban] to [iban 2]' } });
    const r = await d.answerSend((await d.read(`${LINE} and ${other}`)).askSend, { how: 'without' });
    expect(sent[0]).toContain('[iban 2]');
    expect(r.done).toBe(`from ${IBAN} to ${other}`);
  });
});
