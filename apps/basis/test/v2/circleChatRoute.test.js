/**
 * A circle's own chat follows the route: other people's words go to a model only where nobody outside reads them. Driven
 * through the real engine and the real interpreter, with a model that keeps what it was sent.
 */
import { describe, it, expect } from 'vitest';
import { mergeManifests } from '../../src/manifestMerge.js';
import { mockHouseholdManifest } from '../../src/core/agent/mockAgent.js';
import { createAssistantEngine } from '../../src/v2/assistantEngine.js';
import { interpretToCommand } from '../../src/v2/interpretCommand.js';
import { recentCircleTurns } from '../../src/v2/circleMemory.js';
import { circleRoutesOf } from '../../src/v2/userLlmRuntime.js';
import { circleAssistantReply, sendOnceLine } from '../../src/assistant/circleWords.js';

const catalogue = mergeManifests([{ manifest: mockHouseholdManifest }]);
const LOCAL = { set: true, kind: 'local', confidential: false, host: '127.0.0.1:11434' };
const COMPANY = { set: true, kind: 'cloud', confidential: false, host: 'model.example' };

const row = (actor, text, ts) => ({ actor, ts, event: { ts, payload: { kind: 'chat-message', text } } });
const ROWS = [
  row('webid:anna', 'the spare key is under the blue pot', 1),
  row('me', 'I water the plants on Friday', 2),
  row('bot', 'Open: ladder for Bram', 3),
];
const ITEMS = [{ id: 'n1', kind: 'note', label: 'the garage code is with Bram' }];

/** A circle's chat on `route`; `answers` are the model's, in order. */
function chat(route, { answers = [{ replyText: 'I cannot tell.' }], embedRoute = route, embedder, read = { items: [{ id: 'i1', label: 'milk for Anna' }] } } = {}) {
  const sent = [];
  const embedded = [];
  const done = [];
  const said = [];
  const peeked = [];
  const engine = createAssistantEngine({
    catalogue, lang: 'en', collectMs: 0, policy: { llmTool: 'local' },
    llmProviders: { local: { invoke: async (req) => { sent.push(JSON.stringify({ system: req.system, messages: req.messages })); return answers[Math.min(sent.length, answers.length) - 1]; } } },
    interpret: interpretToCommand,
    route: () => route,
    embedRoute: () => embedRoute,
    ...(embedder ? { embedder: () => ({ id: 'e', dim: 2, embed: async (texts) => { embedded.push(...texts); return texts.map(() => [1, 0]); } }) } : {}),
    recentTurns: (o) => recentCircleTurns({ rows: ROWS, ...o }),
    loadItems: async () => ITEMS,
    dispatch: (cmd) => { done.push(cmd.opId); },
    peek: async (cmd) => { peeked.push(cmd.opId); return read; },
    onNoMatch: (line, _ctx, opts) => { said.push({ line, opts }); },
  });
  return { engine, sent, embedded, done, said, peeked };
}
const ask = (c, line = '@assistant who has the garage code') => c.engine.handle(line, { id: 'c1' });

describe('a circle\'s chat on a company\'s route', () => {
  it('sends the person\'s line and their own messages, not the circle\'s items and not what others said', async () => {
    const c = chat(COMPANY);
    await ask(c);
    expect(c.sent).toHaveLength(1);
    expect(c.sent[0]).toContain('who has the garage code');
    expect(c.sent[0]).toContain('I water the plants on Friday');
    expect(c.sent[0]).not.toContain('with Bram');
    expect(c.sent[0]).not.toContain('blue pot');
    expect(c.sent[0]).not.toContain('ladder');
  });

  it('says that something stayed here and offers to send it once; the offer sends it for that one question', async () => {
    const c = chat(COMPANY);
    await ask(c);
    expect(c.said[0].opts).toMatchObject({ reply: 'I cannot tell.', held: true });
    const reply = circleAssistantReply(c.said[0].opts, { line: c.said[0].line, route: COMPANY, t: (k, v) => `${k}${v?.host ? ` ${v.host}` : ''}`, fallbackKey: 'x' });
    expect(reply.text).toContain('I cannot tell.');
    expect(reply.text).toContain('circle.bot.words_stayed model.example');
    const line = sendOnceLine(reply.buttons[0].id);
    expect(line).toBe('who has the garage code');

    await c.engine.sendOnce(line, { id: 'c1' });
    expect(c.sent[1]).toContain('the garage code is with Bram');
    expect(c.sent[1]).toContain('blue pot');
    expect(c.said[1].opts.held).toBeUndefined();

    await ask(c);
    expect(c.sent[2]).not.toContain('with Bram');
  });

  it('a list the model picks is shown to the person and never handed back to the model', async () => {
    const c = chat(COMPANY, { answers: [{ toolCall: { id: 'listOpenItems', args: {} } }] });
    await ask(c, '@assistant what is open');
    expect(c.done).toEqual(['listOpenItems']);
    expect(c.peeked).toEqual([]);
    expect(c.sent.join()).not.toContain('milk for Anna');
    expect(c.said).toEqual([]);
  });

  it('an unknown route counts as a company\'s', async () => {
    const c = chat(null);
    await ask(c);
    expect(c.sent[0]).not.toContain('with Bram');
  });

  it('sends no item to a company\'s search model either, also when the person sends once', async () => {
    const c = chat(LOCAL, { embedRoute: COMPANY, embedder: true });
    await ask(c);
    await c.engine.sendOnce('who has the garage code', { id: 'c1' });
    expect(c.embedded).toEqual([]);
    expect(c.sent[0]).toContain('the garage code is with Bram');
  });

  it('after "send once" a list is handed back, and a read that is not a list is not: its fields say who did what', async () => {
    const answers = [{ toolCall: { id: 'listOpenItems', args: {} } }];
    const list = chat(COMPANY, { answers });
    await list.engine.sendOnce('what is open', { id: 'c1' });
    expect(list.sent[1]).toContain('milk for Anna');

    const other = chat(COMPANY, { answers, read: { post: { text: 'hello', author: 'Anna' } } });
    await other.engine.sendOnce('what is open', { id: 'c1' });
    expect(other.peeked).toEqual(['listOpenItems']);
    expect(other.sent.join()).not.toContain('Anna');
  });
});

describe('a circle\'s chat on a route nobody outside reads', () => {
  for (const [name, route] of [['a model on this machine', LOCAL], ['a confidential route checked here', { ...LOCAL, kind: 'confidential', confidential: true }]]) {
    it(`sends what it sent before, with no offer: ${name}`, async () => {
      const c = chat(route);
      await ask(c);
      expect(c.sent[0]).toContain('the garage code is with Bram');
      expect(c.sent[0]).toContain('blue pot');
      expect(c.said[0].opts.held).toBeUndefined();
    });
  }
  it('a confidential route this app did not check is a company\'s', async () => {
    const c = chat({ ...COMPANY, kind: 'confidential-asserted', confidential: true });
    await ask(c);
    expect(c.sent[0]).not.toContain('with Bram');
  });
});

describe('which route a circle\'s chat takes', () => {
  const COMPANY_CFG = { preset: 'openai-compatible', llmBaseUrl: 'https://model.example/v1', embedBaseUrl: 'https://search.example' };
  it('the person\'s own setting when it has an address', () => {
    const r = circleRoutesOf(COMPANY_CFG, { env: { llmBaseUrl: 'http://127.0.0.1:1' } });
    expect(r.llm).toMatchObject({ kind: 'cloud', host: 'model.example' });
    expect(r.embed).toMatchObject({ kind: 'cloud', host: 'search.example' });
    expect(circleRoutesOf({ preset: 'local-ollama', llmBaseUrl: 'http://127.0.0.1:11434' }).llm.kind).toBe('local');
  });
  it('else the build\'s: on this machine, or a company\'s', () => {
    expect(circleRoutesOf(null, { env: { llmBaseUrl: 'http://localhost:8080' } }).llm.kind).toBe('local');
    expect(circleRoutesOf(null, { env: { llmBaseUrl: 'http://localhost:8080', confidential: true } }).llm.kind).toBe('confidential');
    const far = circleRoutesOf({ preset: 'off' }, { env: { llmBaseUrl: 'https://llm.example/v1', embedBaseUrl: 'https://llm.example/v1', confidential: true } });
    expect(far.llm).toMatchObject({ kind: 'confidential-asserted', host: 'llm.example' });
    expect(far.embed.kind).toBe('confidential-asserted');
    expect(circleRoutesOf(null, {}).llm.kind).toBe('none');
  });
});
