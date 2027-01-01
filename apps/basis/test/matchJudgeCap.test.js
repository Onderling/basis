// The daily cap of posts the person's own model judges (`matchJudgeBudget.js`): matching works with or without a model,
// and in a busy circle a model spends the person's credits, so past their cap the board and an arriving post match on
// shared labels only, and the person is told once that day. Counted on the device, per persona. A scripted model.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tEn } from './support/bundleTranslator.js';
import { createDriver } from '@onderling/agent-registry';
import { boardResonance } from '../src/v2/boardResonance.js';
import { forgetMatchVerdicts, matchJudgeFor, MatchJudgeCapReached } from '../src/v2/matchJudge.js';
import {
  createMatchJudgeBudget, matchCapInput, matchCapOf, MATCH_JUDGE_PER_DAY, MATCH_JUDGE_PER_DAY_KEY,
} from '../src/v2/matchJudgeBudget.js';
import { BASIS_USER_PARAMS } from '../src/v2/paramsService.js';

const BIKE = { bike: createDriver({ kind: 'offering', text: 'I can fix a flat tyre', tags: ['bicycle-repair'] }) };
const LOCAL = { set: true, kind: 'local', confidential: false, host: '127.0.0.1:11434' };
const post = (id, text) => ({ id, postType: 'request', type: 'ask', text, addedBy: 'anne' });
const POSTS = [post('p1', 'my wheel keeps going soft'), post('p2', 'the chain jumps off'), post('p3', 'brakes squeak all day')];

const memIo = () => { let v = null; return { load: async () => v, save: async (x) => { v = x; }, peek: () => v }; };
const yes = () => ({ invoke: vi.fn(async () => ({ replyText: '{"match": true, "reason": "fits your repairs"}' })) });
const callSkillWith = (cap) => async (_app, op, args) => {
  if (op === 'getProfileDrivers') return { ok: true, drivers: BIKE };
  if (op === 'getProfileProperties') return { ok: true, properties: {} };
  if (op === 'get-param' && args?.key === MATCH_JUDGE_PER_DAY_KEY) return { ok: true, value: cap };
  return {};
};
const board = ({ model, budget, cap, personaId = 'default', posts = POSTS }) => boardResonance({
  posts, callSkill: callSkillWith(cap), personaId, circleId: 'oost', t: tEn,
  ownModel: async () => ({ llm: model, route: LOCAL, budget }), circlePolicyOf: async () => ({ llmTool: 'user' }),
});

beforeEach(() => forgetMatchVerdicts());

describe('the daily cap of posts my model judges', () => {
  it('past the cap the model is not asked; those posts match on shared labels only, and I am told once', async () => {
    const model = yes();
    const budget = createMatchJudgeBudget(memIo());
    const rows = await board({ model, budget, cap: 2 });
    expect(model.invoke).toHaveBeenCalledTimes(2);
    expect(rows.filter((r) => r.resonance).length).toBe(2);
    expect(rows[0].judgeNote).toBe('Your model has judged 2 posts today, your daily limit. Until tomorrow the matches here come from shared labels only.');
    // painting again the same day: the kept verdicts still show, the model is not asked, and nothing is said again
    const again = await board({ model, budget, cap: 2 });
    expect(model.invoke).toHaveBeenCalledTimes(2);
    expect(again.some((r) => r.judgeNote)).toBe(false);
  });

  it('a post compared with two of my drivers counts once', async () => {
    const budget = createMatchJudgeBudget(memIo());
    const model = yes();
    const { judge } = await matchJudgeFor({ callSkill: callSkillWith(1), circleId: 'oost', ownModel: async () => ({ llm: model, route: LOCAL, budget }), circlePolicyOf: async () => ({ llmTool: 'user' }) });
    const signature = { text: 'my wheel keeps going soft', tags: [] };
    await judge({ driver: { kind: 'offering', text: 'I fix tyres' }, signature });
    await judge({ driver: { kind: 'interest', text: 'cycling' }, signature });
    await expect(judge({ driver: { kind: 'offering', text: 'I fix tyres' }, signature: { text: 'another post', tags: [] } })).rejects.toBeInstanceOf(MatchJudgeCapReached);
    expect(model.invoke).toHaveBeenCalledTimes(2);
  });

  it('each persona has its own count, and a new day starts again', async () => {
    let now = new Date(2026, 11, 31, 10).getTime();
    const io = memIo();
    const budget = createMatchJudgeBudget(io, { now: () => now });
    await board({ model: yes(), budget, cap: 1, posts: [POSTS[0]] });
    expect(await budget.take('default', 'other-post', 1)).toBe(false);
    expect(await budget.take('work', 'other-post', 1)).toBe(true);
    now = new Date(2027, 0, 1, 9).getTime();
    expect(await budget.take('default', 'other-post', 1)).toBe(true);
  });

  it('the count is kept on the device: a restart the same day goes on from it', async () => {
    const io = memIo();
    const first = createMatchJudgeBudget(io);
    await first.take('default', 'a', 2);
    await first.take('default', 'b', 2);
    await first.settled();
    const after = createMatchJudgeBudget(io);
    expect(await after.judgedToday('default')).toBe(2);
    expect(await after.take('default', 'c', 2)).toBe(false);
    expect(JSON.stringify(io.peek())).not.toContain('wheel');
  });

  it('a post judged today is answered from the kept verdict after a restart or a reload: the model is asked 0 times', async () => {
    const io = memIo();
    const model = yes();
    const first = await board({ model, budget: createMatchJudgeBudget(io), cap: 5 });
    expect(model.invoke).toHaveBeenCalledTimes(3);
    // a restart (a new count over the same stored value) and the judge's memory gone (a reload, or evicted)
    forgetMatchVerdicts();
    const again = await board({ model, budget: createMatchJudgeBudget(io), cap: 5 });
    expect(model.invoke).toHaveBeenCalledTimes(3);
    expect(again.map((r) => Boolean(r.resonance))).toEqual(first.map((r) => Boolean(r.resonance)));
    // what is kept of a post is a hash and the verdict, never the post's words
    expect(JSON.stringify(io.peek())).not.toContain('wheel');
  });

  it('0 = the model judges nothing, and the matching still runs', async () => {
    const model = yes();
    const rows = await board({ model, budget: createMatchJudgeBudget(memIo()), cap: 0 });
    expect(model.invoke).not.toHaveBeenCalled();
    expect(rows).toHaveLength(3);
  });

  it('the cap is a setting of the person in the parameter register, with its default', () => {
    const row = BASIS_USER_PARAMS.find((p) => p.key === MATCH_JUDGE_PER_DAY_KEY);
    expect(row).toMatchObject({ scope: 'agent', kind: 'user', default: MATCH_JUDGE_PER_DAY });
    expect(matchCapOf(undefined)).toBe(MATCH_JUDGE_PER_DAY);
    expect(matchCapInput('12')).toEqual({ value: 12 });
    expect(matchCapInput('-1')).toEqual({ error: 'circle.params.bad_number' });
    expect(matchCapInput('abc')).toEqual({ error: 'circle.params.bad_number' });
  });
});

describe('an arriving post past the cap', () => {
  it('is matched without the model, and the news says so once that day', async () => {
    const { makeHandleCirclePost } = await import('../src/core/handlers/circlePost.js');
    const model = yes();
    const budget = createMatchJudgeBudget(memIo());
    const events = [];
    const handler = makeHandleCirclePost({
      t: tEn, callSkill: callSkillWith(1), publishEvent: (e) => events.push(e), logger: { info() {}, warn() {}, error() {} },
      ownModel: async () => ({ llm: model, route: LOCAL, budget }), circlePolicyOf: async () => ({ llmTool: 'user' }),
    });
    for (const [i, text] of ['my wheel keeps going soft', 'the chain jumps off', 'brakes squeak'].entries()) {
      await handler('peer.addr', { groupId: 'oost', payload: { requestId: `r${i}`, type: 'request', text, from: 'anne' } });
    }
    expect(model.invoke).toHaveBeenCalledTimes(1);
    const capped = events.filter((e) => e.payload?.judgeCapped);
    expect(capped).toHaveLength(1);
    expect(capped[0].payload.message).toContain('Your model has judged 1 post today, your daily limit.');
  });
});
