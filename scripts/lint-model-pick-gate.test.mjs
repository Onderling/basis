import { describe, it, expect } from 'vitest';
import { modelPickGateProblems, codeOnly, importsName, callArgCounts } from './lint-model-pick-gate.mjs';

const parts = ['interpretToCommand', 'createAssistantEngine'];
const waists = [
  { file: 'apps/basis/src/core/agent/realAgent.js', text: 'const r = modelCallRefusal({ app, op, ctx });' },
  { file: 'apps/basis/src/v2/assistantOps.js', text: 'const r = modelCallRefusal({ app, op, ctx });' },
  { file: 'apps/basis/src/v2/circleDispatch.js', text: 'await dispatch(c, modelCtx(ctx, cmd));' },
];
const doors = [{ file: 'apps/basis/src/telegram/runner.js' }];
const run = (extra, d = doors) => modelPickGateProblems([...waists, { file: 'apps/basis/src/telegram/runner.js', text: "import { createAssistantEngine } from './x.js';" }, ...extra], { doors: d, parts });

describe('lint-model-pick-gate', () => {
  it('is green on the declared shape', () => {
    expect(run([])).toEqual([]);
  });

  it('a door that reads the provider\'s tool calls itself is red, a comment naming them is not', () => {
    expect(run([{ file: 'apps/basis/src/v2/newDoor.js', text: 'for (const c of result.toolCalls) run(c);' }])[0]).toMatch(/newDoor\.js:1: reads a provider's tool calls/);
    expect(run([{ file: 'apps/basis/src/v2/newDoor.js', text: 'const x = parseLooseToolCalls(text);' }])).toHaveLength(1);
    expect(run([{ file: 'apps/basis/src/v2/newDoor.js', text: '// result.toolCalls are read elsewhere\n/* tool_calls */ const a = 1;' }])).toEqual([]);
    expect(run([{ file: 'packages/llm-client/src/providers/ollama.js', text: 'return { toolCalls: parseLooseToolCalls(t) }; x.toolCalls' }])).toEqual([]);
    expect(run([{ file: 'apps/basis/test/x.test.js', text: 'result.toolCalls' }])).toEqual([]);
  });

  it('a call to the one reader outside the interpreter is red', () => {
    expect(run([{ file: 'apps/basis/src/v2/other.js', text: 'const calls = modelCalls(result);' }])[0]).toMatch(/names modelCalls/);
    expect(run([{ file: 'apps/basis/src/v2/interpretCommand.js', text: 'const calls = modelCalls(result);' }])).toEqual([]);
  });

  it('a new door that composes the engine without being declared is red; a listed file that is gone too', () => {
    expect(run([{ file: 'apps/basis/web/v2/newBot.js', text: "import {\n  interpretToCommand,\n} from './interpretCommand.js';" }])[0]).toMatch(/newBot\.js: composes a model door/);
    expect(run([], [...doors, { file: 'apps/basis/src/gone.js' }])[0]).toMatch(/lists apps\/basis\/src\/gone\.js, which does not exist/);
  });

  it('a Basis file that builds a ChatAgent is red', () => {
    expect(run([{ file: 'apps/basis/src/v2/bot.js', text: "import { ChatAgent } from '@onderling/chat-agent';" }]).join('\n')).toMatch(/names ChatAgent/);
  });

  it('a waist that stops asking, or an engine that names the model door by hand, is red', () => {
    const noAsk = [waists[0], { ...waists[1], text: 'const r = null;' }, waists[2]];
    expect(modelPickGateProblems([...noAsk, { file: 'apps/basis/src/telegram/runner.js', text: '' }], { doors, parts })[0]).toMatch(/assistantOps\.js: no longer asks/);
    const byHand = [waists[0], waists[1], { ...waists[2], text: "await dispatch(c, modelCtx(ctx, cmd)); await dispatch(c, through(ctx, 'model'));" }];
    expect(modelPickGateProblems([...byHand, { file: 'apps/basis/src/telegram/runner.js', text: '' }], { doors, parts })[0]).toMatch(/names the model door by hand/);
  });

  it('reads code, not comments; imports over several lines', () => {
    expect(codeOnly("const u = 'https://x'; // result.toolCalls")).toContain('https://x');
    expect(codeOnly("const u = 1; // result.toolCalls")).not.toContain('toolCalls');
    expect(importsName("import { a,\n  createAssistantEngine } from 'x';", 'createAssistantEngine')).toBe(true);
    expect(importsName("const createAssistantEngine = 1;", 'createAssistantEngine')).toBe(false);
  });
  // the shapes a review found green before (each is a way around the gate a new file could take)
  describe('ways around it that are red', () => {
    const allParts = ['interpretToCommand', 'createAssistantEngine', 'createCircleTurn', 'createLlmChat'];
    const listed = [
      { file: 'apps/basis/src/telegram/runner.js', role: 'door', door: 'box-chat' },
      { file: 'apps/basis/web/v2/circleApp.js', role: 'door', door: 'circle-bot' },
      { file: 'apps/basis/src/v2/assistantEngine.js', role: 'engine' },
      { file: 'apps/basis/src/v2/circleTurn.js', role: 'engine' },
    ];
    const green = [
      ...waists,
      { file: 'apps/basis/src/telegram/runner.js', text: "import { createAssistantEngine } from '../v2/assistantEngine.js';\nrunDispatch(r, callFor(chatId, door));" },
      { file: 'apps/basis/web/v2/circleApp.js', text: "import { createAssistantEngine } from '../../src/v2/assistantEngine.js';\nconst d = createReadyDispatch({});\nrunDispatch(route, rawCallSkill, door);" },
      { file: 'apps/basis/src/v2/assistantEngine.js', text: 'export function createAssistantEngine() {}' },
      { file: 'apps/basis/src/v2/circleTurn.js', text: 'export function createCircleTurn() {}' },
    ];
    const check = (files) => modelPickGateProblems(files, { doors: listed, parts: allParts });
    const withNew = (text, file = 'apps/basis/src/v2/newDoor.js') => check([...green, { file, text }]);
    const withDoor = (file, text) => check(green.map((f) => (f.file === file ? { ...f, text } : f)));

    it('the declared shape is green', () => { expect(check(green)).toEqual([]); });

    it.each([
      ['a destructured read of the calls', 'const { toolCalls } = await llm.invoke(req);'],
      ['a destructured single call', 'const { toolCall } = result;'],
      ['a bracket read of the calls', "const calls = result['toolCalls'];"],
      ['the one reader under an alias', "import { modelCalls as picks } from './modelPickFence.js';"],
      ['the engine through a namespace import', "import * as eng from './assistantEngine.js'; eng.createAssistantEngine({});"],
      ['a part module imported whole', "import * as eng from './assistantEngine.js'; eng.make({});"],
      ['the engine through a dynamic import', "const { createAssistantEngine } = await import('./assistantEngine.js');"],
      ['the turn adapter', "import { createCircleTurn } from './circleTurn.js';"],
      ['a ChatAgent wrapper', "import { createLlmChat } from '@onderling/pinboard/chat';"],
      ['a ChatAgent outside Basis', "import { ChatAgent } from '@onderling/chat-agent';", 'apps/pinboard/src/chat/other.js'],
      ['a model op marked as a door op\'s own', "callSkill(app, op, args, doorOpOwnCtx(ctx, 'assistant', 'x'));"],
      ['a script', "const { toolCalls } = r;", 'scripts/new-bot.mjs'],
      ['a deploy file', "import { createAssistantEngine } from 'x';", 'deploy/box/bot.mjs'],
      ['an example', "const { toolCalls } = r;", 'examples/demo/bot.js'],
    ])('%s', (_name, text, file) => { expect(withNew(text, file)).not.toEqual([]); });

    it.each([
      ['an async hook that drops the turn', 'dispatch: async (input) => rawCallSkill(app, input.opId, input.args)'],
      ['a hook that names the turn and ignores it', 'dispatch: (input, _ctx) => rawCallSkill(app, input.opId, input.args)'],
      ['a method shorthand hook', 'dispatch(input) { return rawCallSkill(app, input.opId, input.args); }'],
      ['an async method shorthand hook', 'async peek(input) { return rawCallSkill(app, input.opId, input.args); }'],
      ['runDispatch with an empty context', 'dispatch: (input, ctx) => runDispatch(resolve(input), rawCallSkill, {})'],
      ['runDispatch with an undefined context', 'execute: (route, door) => runDispatch(route, rawCallSkill, undefined)'],
    ])('in a listed door: %s', (_name, hook) => {
      const out = withDoor('apps/basis/web/v2/circleApp.js', `createReadyDispatch({}); createAssistantEngine({ ${hook} });`);
      expect(out.join('\n')).toMatch(/drops the turn|runDispatch without the call's context/);
    });

    it('a hook that takes the turn and hands it on stays green', () => {
      expect(withDoor('apps/basis/web/v2/circleApp.js', 'createReadyDispatch({}); createAssistantEngine({ dispatch: (input, ctx) => runDispatch(resolve(input), rawCallSkill, doorOnly(ctx)) });')).toEqual([]);
      expect(withDoor('apps/basis/web/v2/circleApp.js', 'createReadyDispatch({}); createAssistantEngine({ async dispatch(input, ctx) { return go(input, ctx); } });')).toEqual([]);
    });

    it('the engine\'s exports are pinned; a part is never re-exported under another name', () => {
      expect(check(green.map((f) => (f.file === 'apps/basis/src/v2/circleTurn.js' ? { ...f, text: 'export function createCircleTurn() {}\nexport const makeBot = createCircleTurn;' } : f))).join('\n')).toMatch(/exports makeBot, not in the pinned list/);
      expect(withNew("export { createAssistantEngine as makeBot } from './v2/assistantEngine.js';", 'apps/basis/src/index.js').join('\n')).toMatch(/re-exports createAssistantEngine under another name/);
      expect(withNew("import { makeBot } from './assistantEngine.js';").join('\n')).toMatch(/imports makeBot from/);
      expect(withNew("import { buildToolDescriptors } from './interpretCommand.js';")).toEqual([]);
      expect(withNew("import * as f from './modelPickFence.js';").join('\n')).toMatch(/imports modelPickFence whole/);
      expect(withNew('const {\n  toolCall,\n} = result;').join('\n')).toMatch(/destructured over several lines/);
    });

    it('a listed door that drops the turn on its way to the waist is red', () => {
      const web = 'apps/basis/web/v2/circleApp.js';
      expect(withDoor(web, "createReadyDispatch({}); createAssistantEngine({ dispatch: (input) => runDispatch(resolve(input), rawCallSkill) });").join('\n')).toMatch(/runDispatch without the call's context/);
      expect(withDoor(web, "createReadyDispatch({}); createAssistantEngine({ dispatch: (cmd) => go(cmd) });").join('\n')).toMatch(/drops the turn/);
      expect(withDoor(web, "createReadyDispatch({}); runDispatch(r, raw, doorOnly());").join('\n')).toMatch(/doorOnly of nothing/);
      expect(withDoor(web, "runDispatch(r, raw, door);").join('\n')).toMatch(/does not route through createReadyDispatch/);
      expect(withDoor('apps/basis/src/telegram/runner.js', 'runDispatch(r, callSkill);').join('\n')).toMatch(/runDispatch without/);
    });

    it('counts a call\'s top-level arguments', () => {
      expect(callArgCounts("runDispatch(scope(r, x), raw, { a: [1, 2], s: 'a,b' })", 'runDispatch')[0].count).toBe(3);
      expect(callArgCounts('runDispatch(r, f(a, b))', 'runDispatch')[0].count).toBe(2);
      expect(callArgCounts('x.runDispatch(r)', 'runDispatch')).toEqual([]);
    });
  });
});
