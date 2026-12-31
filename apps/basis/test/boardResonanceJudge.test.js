// The board's match line under a post, judged by the person's own model where the rules let it (`matchJudge.js`):
// a post that shares no label with my offering shows the model's own reason under it. A scripted model; the same
// rules as an arrived post, and one question per post and driver however often the board paints.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tEn } from './support/bundleTranslator.js';
import { createDriver } from '@onderling/agent-registry';
import { boardResonance } from '../src/v2/boardResonance.js';
import { forgetMatchVerdicts } from '../src/v2/matchJudge.js';

const BIKE = { bike: createDriver({ kind: 'offering', text: 'I can fix a flat tyre', tags: ['bicycle-repair'] }) };
const POST = { id: 'p1', postType: 'request', type: 'ask', text: 'my wheel keeps going soft, who can help?', addedBy: 'anne' };
const LOCAL = { set: true, kind: 'local', confidential: false, host: '127.0.0.1:11434' };

function scriptedModel(answer) {
  return { invoke: vi.fn(async () => ({ replyText: answer })) };
}
const callSkill = async (_app, op) => (op === 'getProfileDrivers' ? { ok: true, drivers: BIKE } : op === 'getProfileProperties' ? { ok: true, properties: {} } : {});
const board = (model, { llmTool = 'user', route = LOCAL } = {}) => boardResonance({
  posts: [POST], callSkill, personaId: 'default', circleId: 'oost', t: tEn,
  ownModel: async () => ({ llm: model, route }), circlePolicyOf: async () => ({ llmTool }),
});

beforeEach(() => forgetMatchVerdicts());

describe("the board's match line, by my own model", () => {
  it("a post with no shared label shows my model's reason under it", async () => {
    const model = scriptedModel('{"match": true, "reason": "A soft wheel is a flat tyre, which you fix."}');
    const [row] = await board(model);
    expect(row.resonance?.reason).toBe('a model says: A soft wheel is a flat tyre, which you fix.');
  });

  it('painting the board again does not ask the model again', async () => {
    const model = scriptedModel('{"match": true, "reason": "fits: a flat tyre"}');
    await board(model);
    await board(model);
    expect(model.invoke).toHaveBeenCalledTimes(1);
  });

  it('a circle set to "no model" shows no model line, and the model is not asked', async () => {
    const model = scriptedModel('{"match": true, "reason": "fits"}');
    const [row] = await board(model, { llmTool: 'off' });
    expect(row.resonance).toBeUndefined();
    expect(model.invoke).not.toHaveBeenCalled();
  });

  it('a route a company can read is not used', async () => {
    const model = scriptedModel('{"match": true, "reason": "fits"}');
    await board(model, { route: { set: true, kind: 'cloud', host: 'api.example.test' } });
    expect(model.invoke).not.toHaveBeenCalled();
  });
});
