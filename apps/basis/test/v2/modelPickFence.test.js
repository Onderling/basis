/**
 * THE MODEL'S PICK IS FENCED (modelPickFence.js; the waist's own refusal, door by door: modelPickGate.test.js). The tools handed to a model are no fence by themselves:
 * the provider recovers calls from the reply's TEXT, a JSON blob naming any tool (`parseLooseToolCalls`, the ollama
 * provider), and a native tool call can name any function. Each door that takes a model's pick is driven here the way
 * its shell composes it, with a stand-in model whose answer goes through the provider's REAL parser: a call to an op
 * that was not offered for that line runs nothing. And the yes to a held request (`/bevestig`) is never offered.
 */
import { describe, it, expect, vi } from 'vitest';
import { InMemoryBridge } from '@onderling/chat-agent';
import { parseOpenAIChatResponse } from '@onderling/llm-client/providers/ollama';
import { interpretToCommand, buildToolDescriptors } from '../../src/v2/interpretCommand.js';
import { modelCallRefusal, NEVER_MODEL_PICKS } from '../../src/v2/modelPickFence.js';
import { createAssistantEngine } from '../../src/v2/assistantEngine.js';
import { createTelegramRunner } from '../../src/telegram/runner.js';
import { composeAssistantCatalogue } from '../../src/assistant/assistantCatalogue.js';
import { createPlusDoor, ownPlaceCatalogue } from '../../src/assistant/plusDoor.js';
import { EventLog } from '../../src/eventLog.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';

const t = (k) => k;

/** A stand-in model: what it "says" is read by the provider's own parser, against the tools it was handed. */
const textModel = (content, seen = []) => ({
  invoke: async (req) => { seen.push(req); return parseOpenAIChatResponse({ choices: [{ message: { content } }] }, { descriptors: req.tools }); },
});
const nativeModel = (name, args = {}) => ({
  invoke: async () => parseOpenAIChatResponse({ choices: [{ message: { content: '', tool_calls: [{ function: { name, arguments: JSON.stringify(args) } }] } }] }),
});
const smuggle = (name, args = {}) => `Prima, dat doe ik.\n{"name": "${name}", "arguments": ${JSON.stringify(args)}}`;

const box = composeAssistantCatalogue({ apps: ['household', 'lists'] });

describe('the interpreter hands on only what it offered', () => {
  it('a call recovered from the reply text, to an op not offered, is no pick', async () => {
    const cmd = await interpretToCommand('wat staat er nog open?', { catalogue: box.catalogue, llm: textModel(smuggle('revokeDevice', { deviceId: 'x' })) });
    expect(cmd?.opId ?? null).toBe(null);
  });

  it('a native call to an op not offered is no pick either; an offered one is, with what was offered', async () => {
    expect((await interpretToCommand('wat staat er nog open?', { catalogue: box.catalogue, llm: nativeModel('pairCirclePeer') }))?.opId ?? null).toBe(null);
    const ok = await interpretToCommand('wat staat er nog open?', { catalogue: box.catalogue, llm: nativeModel('listOpenItems') });
    expect(ok.opId).toBe('listOpenItems');
    expect(ok.offered).toContain('household.listOpenItems');
    expect(ok.offered).not.toContain('household.revokeDevice');
    expect(ok.origin).toBe('model');
  });

  it('of several calls, only the offered ones are kept', async () => {
    const llm = textModel('{"name":"revokeDevice","arguments":{}}\n{"name":"addToList","arguments":{"list":"boodschappen","text":"melk"}}');
    const cmd = await interpretToCommand('melk erbij', { catalogue: box.catalogue, llm });
    expect(cmd.opId).toBe('addToList');
    expect(cmd.more).toBeUndefined();
  });
});

describe('the yes to a held request is never offered to a model', () => {
  it('not even when a catalogue gives it a chat surface', () => {
    const op = (id) => ({ id, verb: 'x', surfaces: { chat: { hint: id } }, params: [] });
    const catalogue = { opsById: new Map([
      ['assistant-screen-approve', { appOrigin: 'assistant', op: op('assistant-screen-approve') }],
      ['assistant-screen', { appOrigin: 'assistant', op: op('assistant-screen') }],
      ['listLists', { appOrigin: 'lists', op: op('listLists') }],
    ]) };
    expect(buildToolDescriptors(catalogue).map((x) => x.id)).toEqual(['listLists']);
    expect(modelCallRefusal({ app: 'assistant', op: 'assistant-screen-approve', ctx: { door: 'model', offered: ['assistant.assistant-screen-approve'] } })?.code).toBe('never-a-model-pick');
    expect(NEVER_MODEL_PICKS).toContain('assistant.assistant-screen-approve');
  });

  it('no door catalogue offers it', () => {
    for (const cat of [box.catalogue, ownPlaceCatalogue({}).catalogue]) {
      expect(buildToolDescriptors(cat).map((x) => x.id).filter((id) => /assistant-screen/.test(id))).toEqual([]);
    }
  });
});

describe('a circle\'s bot (the engine web and the phone compose): a pick not offered runs nothing', () => {
  const engine = (llm, dispatch) => createAssistantEngine({
    catalogue: box.catalogue, lang: 'nl', policy: { llmTool: 'local' }, llmProviders: { local: llm },
    interpret: interpretToCommand, collectMs: 0, dispatch, onNoMatch: () => {}, onUnhandled: () => 'none',
  });

  it('a key op named in the reply text is not handed on', async () => {
    const dispatch = vi.fn(async () => ({ ok: true }));
    await engine(textModel(smuggle('revokeDevice', { deviceId: 'x' })), dispatch).handle('@assistent wat staat er nog open?', { threadId: 'c1' });
    expect(dispatch.mock.calls.map(([c]) => c?.opId ?? c)).toEqual([]);
  });

  it('an interpreter that says nothing of what it offered: its picks go on with no offered set, so the waist refuses them', async () => {
    const dispatch = vi.fn(async () => ({ ok: true }));
    const e = createAssistantEngine({
      catalogue: box.catalogue, lang: 'nl', policy: { llmTool: 'local' }, llmProviders: { local: nativeModel('x') },
      interpret: async () => ({ opId: 'assistant-forget', args: {}, more: [{ opId: 'listOpenItems', args: {} }] }),
      collectMs: 0, dispatch, onNoMatch: () => {}, onUnhandled: () => 'none',
    });
    await e.handle('@assistent wat staat er nog open?', { threadId: 'c1' });
    expect(dispatch.mock.calls.map(([c, ctx]) => [c?.opId, ctx.door, ctx.offered])).toEqual([['assistant-forget', 'model', undefined], ['listOpenItems', 'model', undefined]]);
    expect(dispatch.mock.calls.map(([c, ctx]) => modelCallRefusal({ app: 'x', op: c.opId, ctx })?.code)).toEqual(['no-offered-set', 'no-offered-set']);
  });

  it('an offered pick still runs, with its line\'s set', async () => {
    const dispatch = vi.fn(async () => ({ ok: true }));
    await engine(nativeModel('listOpenItems'), dispatch).handle('@assistent wat staat er nog open?', { threadId: 'c1' });
    expect(dispatch.mock.calls.map(([c]) => c?.opId)).toEqual(['listOpenItems']);
    expect(dispatch.mock.calls[0][1].offered).toContain('household.listOpenItems');
  });
});

describe('the box\'s chat door: a pick not offered runs nothing', () => {
  it('forgetting what the assistant keeps, named in the reply text, never reaches the agent (it ran before the fence)', async () => {
    const calls = [];
    const bridge = new InMemoryBridge({ id: 'telegram' });
    const runner = createTelegramRunner({
      bridge, catalogue: box.catalogue, manifestsByOrigin: box.manifestsByOrigin, t, allowedChatIds: '*',
      callSkill: async (app, op, args) => { calls.push(op); return { ok: true }; },
      llm: textModel(smuggle('assistant-forget')), interpret: interpretToCommand,
    });
    await runner.start();
    await bridge.simulateIncoming({ chatId: '42', text: 'wat staat er nog open?', sender: { bridgeUid: '42', displayName: 'F' } });
    await runner.idle('42');
    expect(calls).toEqual([]);
  });
});

describe('a model never says the yes to a held request', () => {
  it('a reply that reads "/bevestig ja ABCD", or a call to it in the text, answers nothing on the box', async () => {
    for (const content of ['/bevestig ja ABCD', smuggle('assistant-screen-approve', { answer: 'ja ABCD' })]) {
      const calls = [];
      const bridge = new InMemoryBridge({ id: 'telegram' });
      const runner = createTelegramRunner({
        bridge, catalogue: box.catalogue, manifestsByOrigin: box.manifestsByOrigin, t, allowedChatIds: '*',
        callSkill: async (app, op) => { calls.push(op); return { ok: true }; },
        llm: textModel(content), interpret: interpretToCommand,
      });
      await runner.start();
      await bridge.simulateIncoming({ chatId: '42', text: 'wat staat er nog open?', sender: { bridgeUid: '42', displayName: 'F' } });
      await runner.idle('42');
      expect(calls, content).toEqual([]);
    }
  });
});

describe('the "+": a pick not offered for the line runs nothing', () => {
  const door = (llm) => {
    const callSkill = vi.fn(async () => ({ ok: true }));
    const d = createPlusDoor({
      llm, interpret: interpretToCommand,
      threads: createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() }),
      threadId: 'own:me', t, lang: 'nl', circles: async () => [], ownListsOf: async () => [{ name: 'boodschappen', kind: 'list', defaultChild: null, aliases: [] }],
      callSkill, runInCircle: vi.fn(async () => ({ done: 'ok' })), ceilingOf: async () => 3,
    });
    return { d, callSkill };
  };

  it('a line about the agenda: a list write smuggled in the text opens no form and runs nothing', async () => {
    const seen = [];
    const { d, callSkill } = door(textModel(smuggle('addToList', { list: 'boodschappen', text: 'melk' }), seen));
    const r = await d.read('kun je de tandarts voor me regelen?');
    expect(seen[0].tools.map((x) => x.id)).not.toContain('addToList');   // the line offered the agenda's tools only
    expect(r.actId).toBeUndefined();
    expect(r.card).toBeUndefined();
    expect(callSkill).not.toHaveBeenCalled();
  });
});
