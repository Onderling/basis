import { describe, it, expect } from 'vitest';
import { modelPickGateProblems, codeOnly, importsName } from './lint-model-pick-gate.mjs';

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
    expect(run([{ file: 'apps/basis/src/v2/other.js', text: 'const calls = modelCalls(result);' }])[0]).toMatch(/calls modelCalls/);
    expect(run([{ file: 'apps/basis/src/v2/interpretCommand.js', text: 'const calls = modelCalls(result);' }])).toEqual([]);
  });

  it('a new door that composes the engine without being declared is red; a listed file that is gone too', () => {
    expect(run([{ file: 'apps/basis/web/v2/newBot.js', text: "import {\n  interpretToCommand,\n} from './interpretCommand.js';" }])[0]).toMatch(/newBot\.js: composes a model door/);
    expect(run([], [...doors, { file: 'apps/basis/src/gone.js' }])[0]).toMatch(/lists apps\/basis\/src\/gone\.js, which does not exist/);
  });

  it('a Basis file that builds a ChatAgent is red', () => {
    expect(run([{ file: 'apps/basis/src/v2/bot.js', text: "import { ChatAgent } from '@onderling/chat-agent';" }]).join('\n')).toMatch(/imports ChatAgent/);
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
});
