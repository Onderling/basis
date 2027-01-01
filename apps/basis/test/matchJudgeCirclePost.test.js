// The match judge on an arrived circle post (docs/decisions.md 2026-12-23, rule 5 as amended): a post that shares no
// label with my offering meets it only through my own model's verdict, said with the model's own reason. The model
// is a scripted one; it judges only under the persona's yes, on a route nobody outside can read, in a circle not set
// to "no model".
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tEn } from './support/bundleTranslator.js';
import { createDriver } from '@onderling/agent-registry';
import { makeHandleCirclePost } from '../src/core/handlers/circlePost.js';
import { matchJudgeAllowed, matchJudgeRequest, forgetMatchVerdicts } from '../src/v2/matchJudge.js';

const BIKE = { bike: createDriver({ kind: 'offering', text: 'I can fix a flat tyre', tags: ['bicycle-repair'] }) };
const POST = { requestId: 'p1', type: 'request', text: 'my wheel keeps going soft, who can help?', from: 'anne' };
const LOCAL = { set: true, kind: 'local', confidential: false, host: '127.0.0.1:11434' };
const CLOUD = { set: true, kind: 'cloud', confidential: false, host: 'api.example.test' };

function scriptedModel(answer) {
  const calls = [];
  return { calls, invoke: vi.fn(async (req) => { calls.push(req); return { replyText: answer }; }) };
}

function harness({ model, route = LOCAL, llmTool = 'user', consent, drivers = BIKE }) {
  const events = [];
  const callSkill = vi.fn(async (_app, op) => {
    if (op === 'getProfileDrivers') return { ok: true, drivers };
    if (op === 'getProfileProperties') return { ok: true, properties: consent === undefined ? {} : { 'model.consent': { mode: 'own', value: consent } } };
    return {};
  });
  const handler = makeHandleCirclePost({
    t: tEn, callSkill, publishEvent: (e) => events.push(e), logger: { info() {}, warn() {}, error() {} },
    ownModel: async () => ({ llm: model, route }),
    circlePolicyOf: async () => ({ llmTool }),
  });
  return { handler, events };
}

beforeEach(() => forgetMatchVerdicts());

const notified = (events) => events.find((e) => e.payload?.driverMatch);

describe('the match judge on an arrived circle post', () => {
  it("a post with no shared label notifies through my model's yes, with the model's own reason", async () => {
    const model = scriptedModel('{"match": true, "reason": "A soft wheel is a flat tyre, which you fix."}');
    const { handler, events } = harness({ model });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    expect(model.invoke).toHaveBeenCalledTimes(1);
    expect(notified(events)?.payload.topReason).toBe('a model says: A soft wheel is a flat tyre, which you fix.');
    expect(notified(events).payload.message).toContain('A soft wheel is a flat tyre');
  });

  it("my model's no: nothing is said", async () => {
    const model = scriptedModel('{"match": false}');
    const { handler, events } = harness({ model });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    expect(model.invoke).toHaveBeenCalledTimes(1);
    expect(notified(events)).toBeUndefined();
  });

  it('a yes without a reason is dropped, and I am told my model answered unusably', async () => {
    const model = scriptedModel('{"match": true}');
    const { handler, events } = harness({ model });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    expect(notified(events)?.payload.topReason).toBeNull();
    expect(notified(events)?.payload.message).toMatch(/model/i);
  });

  it('a circle set to "no model" (the default) is never judged', async () => {
    const model = scriptedModel('{"match": true, "reason": "fits"}');
    const { handler, events } = harness({ model, llmTool: 'off' });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    expect(model.invoke).not.toHaveBeenCalled();
    expect(notified(events)).toBeUndefined();
  });

  it("a route a company can read is not used: the widening is not built", async () => {
    const model = scriptedModel('{"match": true, "reason": "fits"}');
    const { handler } = harness({ model, route: CLOUD });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    expect(model.invoke).not.toHaveBeenCalled();
  });

  it('a persona that said no is never judged', async () => {
    const model = scriptedModel('{"match": true, "reason": "fits"}');
    const { handler } = harness({ model, consent: false });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    expect(model.invoke).not.toHaveBeenCalled();
  });

  it('the model sees the post and my one offering, not the author', async () => {
    const model = scriptedModel('{"match": false}');
    const { handler } = harness({ model });
    await handler('peer.addr', { groupId: 'oost', payload: POST });
    const sent = JSON.stringify(model.calls[0].messages);
    expect(sent).toContain('my wheel keeps going soft');
    expect(sent).toContain('I can fix a flat tyre');
    expect(sent).not.toContain('anne');
    expect(sent).not.toContain('oost');
  });
});

describe('matchJudgeAllowed', () => {
  const open = { llmTool: 'user' };
  it('holds every rule', () => {
    expect(matchJudgeAllowed({ consent: true, route: LOCAL, circlePolicy: open })).toEqual({ ok: true });
    expect(matchJudgeAllowed({ consent: true, route: { set: true, kind: 'confidential' }, circlePolicy: open }).ok).toBe(true);
    expect(matchJudgeAllowed({ consent: false, route: LOCAL, circlePolicy: open }).why).toBe('no-consent');
    expect(matchJudgeAllowed({ consent: true, route: { set: false }, circlePolicy: open }).why).toBe('no-model');
    expect(matchJudgeAllowed({ consent: true, route: { set: true, kind: 'confidential-asserted' }, circlePolicy: open }).why).toBe('open-route');
    expect(matchJudgeAllowed({ consent: true, route: LOCAL, circlePolicy: null }).why).toBe('circle-no-model');
    expect(matchJudgeAllowed({ consent: true, route: LOCAL, circlePolicy: { llmTool: 'local', policyPending: true } }).why).toBe('circle-no-model');
  });
  it('the request carries only the two texts, their labels and the side', () => {
    const req = matchJudgeRequest({ driver: { kind: 'offering', text: 'x', tags: ['a'] }, signature: { text: 'y', tags: ['b'], side: 'seeks' } });
    expect(JSON.parse(req.messages[0].content)).toEqual({ post: { says: 'y', labels: ['b'], side: 'asks for something' }, mine: { kind: 'offering', says: 'x', labels: ['a'] } });
  });
});
