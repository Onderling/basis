/**
 * The words of a match come from the locale files, in the person's language: the reason on a post and on a nearby
 * ask, and the notification. They were fixed English sentences in the code.
 */
import { describe, it, expect, vi } from 'vitest';
import { createDriver } from '@onderling/agent-registry';
import { matchReasonParts, matchReasonText, notifyIfResonant, annotateResonantPosts } from '../src/core/handlers/driverMatchNotify.js';
import { makeHandleCirclePost } from '../src/core/handlers/circlePost.js';
import { evaluateIncomingAsk } from '../src/v2/nearbyAsks.js';
import { tEn, tNl } from './support/bundleTranslator.js';

const FIETS = { fiets: createDriver({ kind: 'offering', text: 'Fietsen maken', tags: ['fiets'] }) };
const getDrivers = async () => FIETS;

describe('a match reason is a key and its values; the words are the locale\'s', () => {
  it('a shared label, the category alone, a model\'s sentence, a model that gave none', () => {
    expect(matchReasonParts({ reason: { kind: 'tags', tags: ['fiets', 'band'] } })).toEqual({ key: 'circle.match.reason_labels', vars: { labels: 'fiets, band' } });
    expect(matchReasonParts({ reason: { kind: 'category', categoryId: 'vervoer' } })).toEqual({ key: 'circle.match.reason_category', vars: {} });
    expect(matchReasonParts({ reason: { kind: 'llm', text: 'boating ≈ sailing' } })).toEqual({ key: 'circle.match.reason_model', vars: { text: 'boating ≈ sailing' } });
    expect(matchReasonParts({ reason: { kind: 'llm', text: '' } })).toEqual({ key: 'circle.match.reason_model_unsaid', vars: {} });
    expect(matchReasonParts({})).toEqual({ key: 'circle.match.reason_model_unsaid', vars: {} });
  });

  it('in English and in Dutch, and no key is missing from either file', () => {
    const cases = [
      { reason: { kind: 'tags', tags: ['fiets'] } }, { reason: { kind: 'category', categoryId: 'vervoer' } },
      { reason: { kind: 'llm', text: 'both about boats' } }, { reason: { kind: 'llm', text: '' } },
    ];
    for (const m of cases) for (const t of [tEn, tNl]) expect(matchReasonText(m, t)).not.toContain('circle.match.');
    expect(matchReasonText(cases[0], tEn)).toBe('you both name: fiets');
    expect(matchReasonText(cases[0], tNl)).toBe('jullie noemen allebei: fiets');
    expect(matchReasonText(cases[1], tNl)).toBe('hetzelfde soort hulp');
    expect(matchReasonText(cases[2], tEn)).toBe('a model says: both about boats');
  });
});

describe('every place that words a match takes the translator', () => {
  const post = { id: 'p1', type: 'request', text: 'Band lek, wie helpt?', tags: ['fiets'] };

  it('the notification, title and reason', async () => {
    const notify = vi.fn();
    await notifyIfResonant({ item: { ...post, title: post.text }, getDrivers, notify, t: tNl });
    expect(notify.mock.calls[0][0]).toMatchObject({ topReason: 'jullie noemen allebei: fiets', message: 'Dit past misschien bij jou: “Band lek, wie helpt?” (jullie noemen allebei: fiets)' });
    const english = vi.fn();
    await notifyIfResonant({ item: { ...post, title: '' , text: '' }, getDrivers, notify: english, t: tEn });
    expect(english.mock.calls[0][0].message).toBe('Something that may fit you (you both name: fiets)');
  });

  it('the post handler hands its translator on', async () => {
    const events = [];
    const handler = makeHandleCirclePost({ callSkill: async () => ({}), getDrivers, publishEvent: (e) => events.push(e), t: tNl, logger: { info() {}, warn() {}, error() {} } });
    await handler('peer.addr', { groupId: 'c', payload: { requestId: 'r1', type: 'request', text: 'Band lek', tags: ['fiets'], from: 'ann' } });
    expect(events.find((e) => e.payload?.driverMatch)?.payload.topReason).toBe('jullie noemen allebei: fiets');
  });

  it('the line under a post on the board', async () => {
    const [shown] = await annotateResonantPosts({ posts: [post], getDrivers, t: tNl });
    expect(shown.resonance.reason).toBe('jullie noemen allebei: fiets');
  });

  it('the reason on a nearby ask', async () => {
    const ask = { id: 'a1', text: 'fiets kapot', tags: ['fiets'], createdAt: Date.now(), expiresAt: Date.now() + 60000 };
    const r = await evaluateIncomingAsk({ ask, getDrivers, t: tNl });
    expect(r).toMatchObject({ resonant: true, reason: 'jullie noemen allebei: fiets' });
  });
});

describe('a model that gives no sentence gives no made-up one', () => {
  it('the matcher keeps the reason text empty; the app says a model gave no reason', async () => {
    const { matchDriversSemantic } = await import('@onderling/agent-registry');
    const hobby = { boats: createDriver({ kind: 'hobby', text: 'boats', tags: ['boats'] }) };
    const out = await matchDriversSemantic({ drivers: hobby, signature: { text: 'sailing trip', tags: [] }, judge: async () => ({ match: true }), modelConsent: true });
    expect(out[0].reason).toEqual({ kind: 'llm', text: '' });
    expect(matchReasonText(out[0], tEn)).toBe('a model sees a likeness and gave no reason');
  });
});
