import { describe, it, expect } from 'vitest';
import { createRestoreEpochSeek, createMemberAnswers } from '../../src/v2/restoreEpochSeek.js';

const quiet = { info: () => {} };
/** `answersAt`: where the one member answers; `silentFirst`: another member answers nowhere in the first round */
const harness = (answersAt, steps = 6, { silentFirst = false } = {}) => {
  const moves = []; const asked = [];
  const seek = createRestoreEpochSeek({
    moveTo: async (e) => { moves.push(e); },
    answeredAmong: async (epochs) => {
      asked.push(epochs);
      const epoch = epochs.filter((e) => answersAt.includes(e)).sort((a, b) => b - a)[0] ?? null;
      return { epoch, everyone: epoch !== null && !(silentFirst && asked.length === 1) };
    },
    steps, logger: quiet,
  });
  return { seek, moves, asked };
};

describe('a restored device finds the epoch its members hold', () => {
  it('asks from the likeliest first, then from all at once, the likeliest in front, and moves once, to the one a member answered at', async () => {
    const { seek, moves, asked } = harness([5]);
    expect(await seek.seek(0)).toEqual({ found: 5, tried: [1, 2, 3, 4, 5, 6] });
    expect(asked).toEqual([[1, 2], [1, 2, 3, 4, 5, 6]]);
    expect(moves).toEqual([5]);
  });

  it('an answer in the first round ends it: the others are not asked, and no member has to refuse them', async () => {
    const { seek, asked } = harness([12]);
    expect((await seek.seek(0, { first: [10, 11], above: 11, here: true })).found).toBe(12);
    expect(asked).toEqual([[10, 9, 11, 12, 13, 0]]);
  });

  it('never moves when nobody answers', async () => {
    const { seek, moves } = harness([9], 3);
    expect(await seek.seek(1)).toEqual({ found: null, tried: [2, 3, 4] });
    expect(moves).toEqual([]);
  });

  it('the epoch the own row names comes first, after the two below it, also below the start, and none is asked from twice', async () => {
    const below = harness([1]);
    expect(await below.seek.seek(4, { first: [1] })).toEqual({ found: 1, tried: [0, 1, 5, 6] });
    const above = harness([9], 3);
    expect(await above.seek.seek(1, { first: [3, 1] })).toEqual({ found: null, tried: [2, 3, 4, 0] });   // …and every epoch below the rows, last
  });

  it('a device that starts low asks above what its rows prove: the two below the highest live one, that one, then upward, then the rest, then every epoch below', async () => {
    const { seek, moves } = harness([12]);
    expect(await seek.seek(0, { first: [10, 11], above: 11 })).toEqual({ found: 12, tried: [10, 9, 11, 12, 13] });
    expect((await harness([]).seek.seek(0, { first: [10, 11], above: 11 })).tried).toEqual([10, 9, 11, 12, 13, 14, 15, 16, 17, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(moves).toEqual([12]);
  });

  it('asked to look where it stands too: stays there when that is the highest, and goes on when another answers higher', async () => {
    const stays = harness([4]);
    expect(await stays.seek.seek(4, { first: [2], here: true })).toEqual({ found: 4, tried: [1, 0, 2, 5, 6, 4] });
    expect(stays.moves).toEqual([]);
    const moves = [];
    const seek = createRestoreEpochSeek({ moveTo: async (e) => { moves.push(e); }, answeredAmong: async (epochs) => ({ epoch: epochs.includes(4) && epochs.includes(5) ? 5 : null, everyone: true }), logger: quiet });
    expect((await seek.seek(4, { here: true })).found).toBe(5);
    expect(moves).toEqual([5]);
  });

  it('a file made after a re-key: the two epochs below the highest live one are asked in the first round, before it', async () => {
    const { seek, asked, moves } = harness([3, 4]);
    expect((await seek.seek(0, { first: [4], above: 4 })).found).toBe(4);
    expect(asked).toEqual([[3, 2, 4, 5, 6]]);
    expect(moves).toEqual([4]);
  });

  it('a member still silent after the first round: it asks again, from all, also when another member answered', async () => {
    const { seek, asked, moves } = harness([4], 6, { silentFirst: true });
    expect(await seek.seek(0, { first: [4], above: 4 })).toEqual({ found: 4, tried: [3, 2, 4, 5, 6, 7, 8, 9, 10, 1] });
    expect(asked).toEqual([[3, 2, 4, 5, 6], [3, 2, 4, 5, 6, 7, 8, 9, 10, 1]]);
    expect(moves).toEqual([4]);
  });

  it('a bound of 0 asks nothing and moves nowhere', async () => {
    const { seek, moves, asked } = harness([1], 0);
    expect(await seek.seek(0)).toEqual({ found: null, tried: [] });
    expect([...moves, ...asked]).toEqual([]);
  });

  it('runs one seek at a time', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const moves = [];
    const seek = createRestoreEpochSeek({ moveTo: async (e) => { moves.push(e); }, answeredAmong: async () => { await gate; return { epoch: 1, everyone: true }; }, logger: quiet });
    const a = seek.seek(0); const b = seek.seek(0);
    expect(seek.running()).toBe(true);
    release();
    expect(await a).toEqual(await b);
    expect(moves).toEqual([1]);
    expect(seek.running()).toBe(false);
  });
});

describe('at which of several addresses does a member answer', () => {
  const places = { 'mine-2': 2, 'mine-3': 3 };
  const set = (waitMs = 40, moreMs = 20) => {
    const asks = [];
    const answers = createMemberAnswers({
      membersOf: async () => [{ webid: 'me', circleAddress: 'my-row' }, { webid: 'bea', circleAddress: 'bea-1', circleAddresses: ['bea-1', 'bea-2'] }],
      selfRefOf: () => 'me', askerId: 'ask-1', waitMs, moreMs,
    });
    const ids = [];
    const run = () => answers.answeredAt(['c'], { epochOf: (_c, a) => places[a] ?? null, ask: (at, asker) => { asks.push([...(at.get('c') ?? [])]); ids.push(asker); } });
    /** An answer to the question asked last, as a member gives it: with the question's own id. */
    const tell = (answer) => answers.tell({ asker: ids.at(-1), ...answer });
    return { answers, asks, ids, run, tell };
  };
  const tick = () => new Promise((r) => { setTimeout(r, 5); });

  it.each([['the higher one first', ['mine-3', 'mine-2']], ['the lower one first', ['mine-2', 'mine-3']]])('the highest epoch an answer arrived at: %s', async (_what, order) => {
    const { tell, run } = set();
    const r = run(); await tick();
    for (const to of order) { tell({ circleId: 'c', from: 'bea-1', to }); await tick(); }
    expect(await r).toMatchObject({ epoch: 3, everyone: true });
  });

  it('says of every answer at which epoch it arrived, once each, the lower ones too', async () => {
    const { tell, run } = set();
    const r = run(); await tick();
    for (const to of ['mine-2', 'mine-3', 'mine-2']) { tell({ circleId: 'c', from: 'bea-1', to }); await tick(); }
    expect((await r).at).toEqual([{ circleId: 'c', epoch: 2, from: 'bea-1' }, { circleId: 'c', epoch: 3, from: 'bea-1' }]);
  });

  it('a first answer at the end of the window still leaves the others a moment', async () => {
    const { tell, run } = set(30, 60);
    const r = run();
    setTimeout(() => tell({ circleId: 'c', from: 'bea-1', to: 'mine-2' }), 15);
    setTimeout(() => tell({ circleId: 'c', from: 'bea-2', to: 'mine-3' }), 45);
    expect(await r).toMatchObject({ epoch: 3, everyone: true });
  });

  it('while a member has not answered, it goes on to the end of the window', async () => {
    const rows = [{ webid: 'bea', circleAddress: 'bea-1' }, { webid: 'cas', circleAddress: 'cas-1' }];
    const answers = createMemberAnswers({ membersOf: async () => rows, selfRefOf: () => 'me', askerId: 'ask-1', waitMs: 120, moreMs: 10 });
    let asker = null;
    const run = () => answers.answeredAt(['c'], { epochOf: (_c, a) => places[a] ?? null, ask: (_at, id) => { asker = id; } });
    const tell = (answer) => answers.tell({ asker, ...answer });
    const slow = run(); await tick();
    tell({ circleId: 'c', from: 'cas-1', to: 'mine-2' });
    setTimeout(() => tell({ circleId: 'c', from: 'bea-1', to: 'mine-3' }), 60);   // long after `moreMs`
    expect(await slow).toMatchObject({ epoch: 3, everyone: true });
    const alone = run(); await tick();
    tell({ circleId: 'c', from: 'cas-1', to: 'mine-2' });
    expect(await alone).toMatchObject({ epoch: 2, everyone: false });
  });

  describe('asked in two lanes, the membership and the keys', () => {
    const two = (o = {}) => {
      const asks = []; let asker = null;
      const answers = createMemberAnswers({
        membersOf: async () => [{ webid: 'bea', circleAddress: 'bea-1' }], selfRefOf: () => 'me', askerId: 'ask-1',
        lanes: () => ['member', 'key'], waitMs: 80, moreMs: 5, greetedMs: 200, ...o,
      });
      const run = () => answers.answeredAt(['c'], { epochOf: (_c, a) => places[a] ?? null, ask: (at, id) => { asker = id; asks.push([...(at.get('c') ?? [])]); } });
      return { asks, run, tell: (lane) => answers.tell({ asker, circleId: 'c', from: 'bea-1', to: 'mine-3', lane }) };
    };

    it('a member who answered in one has not answered yet: the addresses stay open for the other', async () => {
      const { run, tell } = two();
      let ended = false;
      const r = run().then((x) => { ended = true; return x; }); await tick();
      tell('member');
      await new Promise((go) => { setTimeout(go, 30); });
      expect(ended, 'the search ended with the key answer still on its way').toBe(false);
      tell('key');
      expect(await r).toMatchObject({ epoch: 3, everyone: true });
    });

    it('…also past the window, and halfway they are asked again', async () => {
      const { asks, run, tell } = two({ waitMs: 40 });
      let ended = false;
      const r = run().then((x) => { ended = true; return x; }); await tick();
      tell('member');
      await new Promise((go) => { setTimeout(go, 80); });
      expect(ended).toBe(false);
      expect(asks).toEqual([['bea-1'], ['bea-1']]);
      tell('key');
      expect(await r).toMatchObject({ epoch: 3, everyone: true });
    });

    it('…and one whose other answer never comes holds it up to the ceiling only, and still counts as found', async () => {
      const { run, tell } = two({ waitMs: 20, greetedMs: 60 });
      const r = run(); await tick();
      tell('member');
      expect(await r).toMatchObject({ epoch: 3, everyone: true });
    });
  });

  it('halfway it asks only who has not answered', async () => {
    const rows = [{ webid: 'bea', circleAddress: 'bea-1' }, { webid: 'cas', circleAddress: 'cas-1' }];
    const answers = createMemberAnswers({ membersOf: async () => rows, selfRefOf: () => 'me', askerId: 'ask-1', waitMs: 40, moreMs: 5 });
    const asks = [];
    const r = answers.answeredAt(['c', 'd'], { epochOf: (_c, a) => places[a] ?? null, ask: (at, asker) => {
      asks.push([...at].map(([c, who]) => [c, ...who]));
      if (asks.length === 1) for (const [circleId, from] of [['c', 'bea-1'], ['d', 'bea-1'], ['d', 'cas-1']]) answers.tell({ circleId, from, to: 'mine-2', asker });
    } });
    expect(await r).toMatchObject({ epoch: 2, everyone: false });
    expect(asks).toEqual([[['c', 'bea-1', 'cas-1'], ['d', 'bea-1', 'cas-1']], [['c', 'cas-1']]]);
  });

  describe('a member who greeted an address asked from, and has not answered yet', () => {
    const rows = [{ webid: 'me', circleAddress: 'my-row' }, { webid: 'bea', circleAddress: 'bea-1' }, { webid: 'cas', circleAddress: 'cas-1' }];
    const open = () => {
      const answers = createMemberAnswers({ membersOf: async () => rows, selfRefOf: () => 'me', askerId: 'ask-1', waitMs: 40, moreMs: 5, greetedMs: 200 });
      let asker = null; const t0 = Date.now();
      const r = answers.answeredAt(['c'], { epochOf: (_c, a) => places[a] ?? null, ask: (_at, id) => { asker = id; } }).then((x) => ({ x, ms: Date.now() - t0 }));
      return { answers, r, tell: (a) => answers.tell({ circleId: 'c', asker, ...a }) };
    };
    it('is waited for past the window, and the search ends with their answer', async () => {
      const { answers, r, tell } = open(); await tick();
      answers.greeted({ from: 'bea-1', to: 'mine-3' });
      setTimeout(() => tell({ from: 'bea-1', to: 'mine-3' }), 100);
      const { x, ms } = await r;
      expect(x).toMatchObject({ epoch: 3, everyone: false });
      expect(ms).toBeLessThan(180);   // not for Cas, who neither greeted nor answered
    });
    it('also after somebody else answered: the one on their way may be further on', async () => {
      const { answers, r, tell } = open(); await tick();
      tell({ from: 'cas-1', to: 'mine-2' }); answers.greeted({ from: 'bea-1', to: 'mine-3' });
      setTimeout(() => tell({ from: 'bea-1', to: 'mine-3' }), 100);
      expect((await r).x).toMatchObject({ epoch: 3, everyone: true });
    });
    it('an answer to an earlier search of this start keeps the window open like a greeting, and never counts as found', async () => {
      const { answers, r, tell } = open(); await tick();
      answers.tell({ circleId: 'c', asker: 'ask-1/an-earlier-search', from: 'bea-1', to: 'mine-3' });
      setTimeout(() => tell({ from: 'bea-1', to: 'mine-2' }), 100);   // her answer to this search, past the window
      const { x, ms } = await r;
      expect(x).toMatchObject({ epoch: 2, everyone: false });   // 2, where she answered this search; not 3
      expect(ms).toBeLessThan(180);
    });
    it('…alone it finds nothing, and the search ends at its ceiling; an answer to another start keeps nothing open', async () => {
      const kept = open(); await tick();
      kept.answers.tell({ circleId: 'c', asker: 'ask-1/an-earlier-search', from: 'bea-1', to: 'mine-3' });
      const { x, ms } = await kept.r;
      expect(x).toBeNull();
      expect(ms).toBeGreaterThanOrEqual(190);
      const other = open(); await tick();
      other.answers.tell({ circleId: 'c', asker: 'ask-2/a-search', from: 'bea-1', to: 'mine-3' });
      const shut = await other.r;
      expect(shut.x).toBeNull();
      expect(shut.ms).toBeLessThan(150);
    });
    it('a greeting is no answer: without one the search ends at its ceiling, with nothing found', async () => {
      const { answers, r } = open(); await tick();
      answers.greeted({ from: 'bea-1', to: 'mine-3' });
      const { x, ms } = await r;
      expect(x).toBeNull();
      expect(ms).toBeGreaterThanOrEqual(190);
    });
    it.each([
      ['at an address not asked from', { from: 'bea-1', to: 'mine-now' }], ['from somebody on no row', { from: 'eve', to: 'mine-3' }],
      ['from this person\'s own other device', { from: 'my-row', to: 'mine-3' }], ['that does not say where it arrived', { from: 'bea-1' }],
    ])('a greeting %s keeps nothing open', async (_what, greeting) => {
      const { answers, r } = open(); await tick();
      answers.greeted(greeting);
      const { x, ms } = await r;
      expect(x).toBeNull();
      expect(ms).toBeLessThan(150);
    });
  });

  it('asks only the other members, twice in the window, and ends with null', async () => {
    const { asks, run } = set();
    expect(await run()).toBeNull();
    expect(asks).toEqual([['bea-1', 'bea-2'], ['bea-1', 'bea-2']]);
  });

  it.each([
    ['the person\'s own other device', { circleId: 'c', from: 'my-row', to: 'mine-2' }],
    ['someone on no row', { circleId: 'c', from: 'cas', to: 'mine-2' }],
    ['an answer that does not say where it arrived', { circleId: 'c', from: 'bea-1' }],
    ['an answer at an address not asked from', { circleId: 'c', from: 'bea-1', to: 'mine-now' }],
    ['an answer in another circle', { circleId: 'd', from: 'bea-1', to: 'mine-2' }],
  ])('does not count: %s', async (_what, answer) => {
    const { tell, run } = set();
    const r = run(); await tick();
    tell(answer);
    expect(await r).toBeNull();
  });

  it('a search asked in rounds: an answer to the first round that comes in the second counts', async () => {
    const { answers, ids } = set(40, 10);
    const ask = (at, asker) => { ids.push(asker); };
    const id = answers.newSearch();
    expect(await answers.answeredAt(['c'], { epochOf: (_c, a) => places[a] ?? null, ask, asker: id })).toBeNull();
    const second = answers.answeredAt(['c'], { epochOf: (_c, a) => places[a] ?? null, ask, asker: id }); await tick();
    answers.tell({ circleId: 'c', from: 'bea-1', to: 'mine-3', asker: ids[0] });   // the answer to the first round's question
    expect(await second).toMatchObject({ epoch: 3, everyone: true });
    expect(new Set(ids).size).toBe(1);
  });

  it('an answer to another question does not count, nor does it say that its member has answered', async () => {
    const { answers, ids, tell, run } = set(40, 10);
    const before = run(); await tick();
    const old = ids.at(-1);
    expect(await before).toBeNull();
    const none = run(); await tick();
    for (const asker of [old, 'ask-1', undefined, null]) answers.tell({ circleId: 'c', from: 'bea-1', to: 'mine-2', asker });
    expect(await none).toBeNull();
    const late = run(); await tick();
    answers.tell({ circleId: 'c', from: 'bea-1', to: 'mine-2', asker: old });
    setTimeout(() => tell({ circleId: 'c', from: 'bea-1', to: 'mine-3' }), 25);   // well after the old one, and past `moreMs`
    expect(await late).toMatchObject({ epoch: 3, everyone: true });
  });
});
