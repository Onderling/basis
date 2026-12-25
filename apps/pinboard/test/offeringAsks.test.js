/**
 * QUESTIONS ABOUT WHAT I OFFER — one `offering-ask` row per question on the person's OWN-devices store, never in a
 * circle's: a circle's store syncs to every member, which would show all of them that Ann asked Bram. Accept, answer
 * and decline are state on that same row. Rows here are put by the test (`keep`): nothing arriving writes one yet.
 */
import { describe, it, expect } from 'vitest';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { validate, OWN_SCOPE_TYPES } from '@onderling/item-types';
import { createOfferingAsks, OFFERING_ASK_TEXT_MAX_BYTES } from '../src/lib/OfferingAsks.js';
import { OWN_TYPES } from '../src/lib/routedStore.js';

const ME = { id: 'default', writer: 'pk-me' };
const WERK = { id: 'p-werk', writer: 'pk-werk' };
function setup({ now = () => 1000 } = {}) {
  const circles = createCircleStores({ dataSource: memoryDataSource(), registry: { validate } });
  const circle = circles.getStore('kring-a');
  const own = createCircleStores({ dataSource: memoryDataSource(), registry: { validate }, rootPrefix: 'mem://own/' }).getStore('own-devices');
  const asks = createOfferingAsks({ store: async () => own, selfFor: (p) => (p === 'werk' ? WERK : p === 'gone' ? null : ME), now });
  return { circle, own, asks };
}
const question = (o = {}) => ({ from: 'pk-ann', circleId: 'kring-a', offering: 'Fietsen maken', askId: 'q1', text: 'Kun je mijn band plakken?', ts: 500, ...o });

describe('where a question is kept', () => {
  it('one row on the own store, written as the self it is for; the circle\'s store holds nothing', async () => {
    const { circle, own, asks } = setup();
    const { kept, ask } = await asks.keep(question());
    expect(kept).toBe(true);
    const rows = await own.listByType('offering-ask');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ self: 'default', from: 'pk-ann', circleId: 'kring-a', offering: 'Fietsen maken', state: 'open', createdBy: 'pk-me' });
    expect(ask.id).toBe(rows[0].id);
    expect(await circle.list()).toEqual([]);
  });

  it('the answer is state on that row: nothing is added anywhere, in the circle least of all', async () => {
    const { circle, own, asks } = setup();
    const { ask } = await asks.keep(question());
    const done = await asks.decide(ask.id, { verdict: 'answer', text: 'Ja, kom zaterdag langs.' });
    expect(done).toMatchObject({ ok: true, ask: { state: 'answered', answer: 'Ja, kom zaterdag langs.' } });
    expect(await own.list()).toHaveLength(1);
    expect((await own.get(ask.id)).state).toBe('answered');
    expect(await circle.list()).toEqual([]);
  });

  it('the type is an own-devices type, and not one a circle store is handed', () => {
    expect(OWN_SCOPE_TYPES).toContain('offering-ask');
    expect(OWN_TYPES).not.toContain('offering-ask');   // not through the routed store either: the own store directly
  });

  it('the row id comes from who asked, in which circle, and the asker\'s id: a repeat is the same row', async () => {
    const { own, asks } = setup();
    const a = await asks.keep(question());
    const b = await asks.keep(question({ text: 'Kun je mijn band plakken? (nog eens)' }));
    expect(b.ask.id).toBe(a.ask.id);
    expect(await own.listByType('offering-ask')).toHaveLength(1);
    expect((await asks.keep(question({ circleId: 'kring-b' }))).ask.id).not.toBe(a.ask.id);
  });

  it('at most one OPEN question per member per offering: a second one updates the first row', async () => {
    const { own, asks } = setup();
    const first = await asks.keep(question());
    const second = await asks.keep(question({ askId: 'q2', text: 'Of mijn ketting?', ts: 600 }));
    expect(second.ask.id).toBe(first.ask.id);
    expect(second.ask.text).toBe('Of mijn ketting?');
    expect(await own.listByType('offering-ask')).toHaveLength(1);
    // another offering, or another member, is another row
    await asks.keep(question({ askId: 'q3', offering: 'Oppassen' }));
    await asks.keep(question({ askId: 'q4', from: 'pk-bob' }));
    expect(await own.listByType('offering-ask')).toHaveLength(3);
  });

  it('a question after an answered one is a new row; the answered one stays as it was', async () => {
    const { asks } = setup();
    const first = await asks.keep(question());
    await asks.decide(first.ask.id, { verdict: 'decline' });
    const again = await asks.keep(question({ askId: 'q2' }));
    expect(again.ask.id).not.toBe(first.ask.id);
    expect((await asks.get(first.ask.id)).state).toBe('declined');
  });
});

describe('what is kept of it', () => {
  it('the text is plain and cut to the bound; the offering\'s name to its key length', async () => {
    const { asks } = setup();
    const long = 'é'.repeat(OFFERING_ASK_TEXT_MAX_BYTES);
    const { ask } = await asks.keep(question({ text: long, offering: 'x'.repeat(90) }));
    expect(new TextEncoder().encode(ask.text).length).toBeLessThanOrEqual(OFFERING_ASK_TEXT_MAX_BYTES);
    expect(ask.offering).toHaveLength(40);
  });

  it('a question with nobody, no circle, no offering or no id is not kept, with the reason', async () => {
    const { own, asks } = setup();
    for (const [bad, reason] of [[{ from: '' }, 'no-sender'], [{ circleId: null }, 'no-circle'], [{ offering: ' ' }, 'no-offering'], [{ askId: '' }, 'no-id']]) {
      expect(await asks.keep(question(bad))).toEqual({ kept: false, reason });
    }
    expect(await asks.keep(question({ persona: 'gone' }))).toEqual({ kept: false, reason: 'no-self' });
    expect(await own.list()).toEqual([]);
  });
});

describe('the list and the three answers', () => {
  it('lists this self\'s questions, open first then newest; another self\'s are not shown', async () => {
    const { asks } = setup();
    await asks.keep(question({ askId: 'q1', ts: 100 }));
    await asks.keep(question({ askId: 'q2', from: 'pk-bob', ts: 300 }));
    const { ask: old } = await asks.keep(question({ askId: 'q3', from: 'pk-cas', ts: 900 }));
    await asks.decide(old.id, { verdict: 'accept' });
    await asks.keep(question({ askId: 'q9', persona: 'werk', from: 'pk-dan' }));
    expect((await asks.list()).map((a) => [a.from, a.state])).toEqual([['pk-bob', 'open'], ['pk-ann', 'open'], ['pk-cas', 'accepted']]);
    expect((await asks.list({ state: 'open' })).map((a) => a.from)).toEqual(['pk-bob', 'pk-ann']);
    expect((await asks.list({ persona: 'werk' })).map((a) => a.from)).toEqual(['pk-dan']);
  });

  it('accept, answer, decline: each from open; accept may still be answered; a closed one is left as it is', async () => {
    const { asks } = setup({ now: () => 2000 });
    const a = (await asks.keep(question({ askId: 'a' }))).ask;
    const b = (await asks.keep(question({ askId: 'b', from: 'pk-bob' }))).ask;
    expect(await asks.decide(a.id, { verdict: 'accept' })).toMatchObject({ ok: true, ask: { state: 'accepted', decidedAt: 2000 } });
    expect(await asks.decide(a.id, { verdict: 'answer', text: 'Tot zaterdag' })).toMatchObject({ ok: true, ask: { state: 'answered', answer: 'Tot zaterdag' } });
    expect(await asks.decide(a.id, { verdict: 'decline' })).toEqual({ ok: false, reason: 'already-decided' });
    expect(await asks.decide(b.id, { verdict: 'decline' })).toMatchObject({ ok: true, ask: { state: 'declined' } });
    expect(await asks.decide(b.id, { verdict: 'accept' })).toEqual({ ok: false, reason: 'already-decided' });
  });

  it('refuses what it cannot do, with the reason', async () => {
    const { asks } = setup();
    const { ask } = await asks.keep(question());
    expect(await asks.decide('offering-ask:nope', { verdict: 'accept' })).toEqual({ ok: false, reason: 'no-such-question' });
    expect(await asks.decide(ask.id, { verdict: 'maybe' })).toEqual({ ok: false, reason: 'unknown-verdict' });
    expect(await asks.decide(ask.id, { verdict: 'answer', text: '  ' })).toEqual({ ok: false, reason: 'no-text' });
    expect(await asks.decide(ask.id, { verdict: 'accept', persona: 'werk' })).toEqual({ ok: false, reason: 'no-such-question' });
  });
});
