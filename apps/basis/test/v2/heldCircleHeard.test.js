/**
 * A held circle asks again when someone in it is heard (heldCircleHeard.js), once per quiet window, and only while it
 * is held; the agent's inbound path hands it every frame that names a circle (routedReceive.js, the receive every
 * transport takes).
 */
import { describe, it, expect } from 'vitest';
import { createHeldCircleAsk } from '../../src/v2/heldCircleHeard.js';
import { createRoutedReceive } from '../../src/core/agent/routedReceive.js';

describe('a held circle asks again when someone in it is heard', () => {
  it('asks a held circle once per window; never an answered circle, never when the device is not held', async () => {
    let t = 0; let deviceHeld = true;
    const heldCircles = new Set(['c1']);
    const asked = [];
    const h = createHeldCircleAsk({
      held: () => deviceHeld,
      heldLanes: async (c, lanes) => (heldCircles.has(c) ? lanes : []),
      lanes: () => ['membership', 'governance'],
      ask: (c, lanes) => { asked.push([c, lanes]); },
      quietMs: 1000, now: () => t,
    });
    expect(await h.heard('c1')).toBe(true);
    expect(await h.heard('c1')).toBe(false);          // the same window: one ask
    expect(await h.heard('c2')).toBe(false);          // not held there
    t = 1500;
    expect(await h.heard('c1')).toBe(true);           // the next window
    heldCircles.delete('c1'); t = 3000;
    expect(await h.heard('c1')).toBe(false);          // answered meanwhile
    deviceHeld = false; heldCircles.add('c1'); t = 5000;
    expect(await h.heard('c1')).toBe(false);          // the hold lifted everywhere
    expect(asked).toEqual([['c1', ['membership', 'governance']], ['c1', ['membership', 'governance']]]);
  });

  it('remembers only circles that are held: an id nobody holds costs one lookup and no entry', async () => {
    let lookups = 0;
    const h = createHeldCircleAsk({
      held: () => true,
      heldLanes: async (c, lanes) => { lookups += 1; return c === 'held' ? lanes : []; },
      lanes: () => ['membership'], ask: () => {}, quietMs: 1000, now: () => 0,
    });
    for (let i = 0; i < 3; i++) expect(await h.heard('nobody-holds-this')).toBe(false);
    expect(lookups).toBe(3);                          // not remembered: looked up each time, never kept
    expect(h.remembered()).toEqual([]);
    expect(await h.heard('held')).toBe(true);
    expect(h.remembered()).toEqual(['held']);
  });

  /** A held circle with a clock and timers of its own, and a look that waits until it is let go. */
  const bench = ({ still = ['membership', 'governance'], wait = false } = {}) => {
    let t = 0; const timers = []; const asked = []; const b = { still, asked };
    let go = () => {}; const looked = wait ? new Promise((r) => { go = r; }) : null;
    const h = createHeldCircleAsk({
      held: () => true,
      heldLanes: async () => { await looked; return [...b.still]; },
      lanes: () => ['membership', 'governance'], ask: (_c, lanes) => { asked.push(lanes); }, quietMs: 1000, now: () => t,
      setTimer: (fn, ms) => { timers.push({ at: t + ms, fn }); },
    });
    const pass = async (ms) => {
      t += ms;
      for (const x of timers.filter((y) => y.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    return Object.assign(b, { h, go, pass });
  };

  it('a burst that comes in while it looks whether the circle is held is one round', async () => {
    const b = bench({ wait: true });
    const all = Promise.all([b.h.heard('c', 'x'), b.h.heard('c', 'x'), b.h.heard('c', 'y')]);
    b.go(); await all;
    expect(b.asked.length).toBe(1);
    b.still = []; await b.pass(1000);
    expect(b.asked.length).toBe(1);
  });

  it('a join that says it asks while a look is under way takes the window over: that look asks nothing', async () => {
    const b = bench({ wait: true });
    const first = b.h.heard('c', 'x');
    const giveBack = b.h.asked('c');          // the join's own pull follows
    b.go(); expect(await first).toBe(false);
    expect(await b.h.heard('c', 'y')).toBe(false);
    expect(b.asked).toEqual([]);
    giveBack(); for (let i = 0; i < 5; i++) await Promise.resolve();   // it could ask nobody: whoever was heard counts
    expect(b.asked.length).toBe(1);
  });

  it('a look that finds the circle not held leaves the window of the join that took it over', async () => {
    const b = bench({ wait: true, still: [] });
    const first = b.h.heard('c', 'x');
    b.h.asked('c');
    b.go(); await first;
    expect(b.h.remembered()).toEqual(['c']);
  });

  it('someone heard inside the window while a lane stays held: once more at its end, for that lane only', async () => {
    const b = bench();
    await b.h.heard('c', 'x');
    await b.pass(300);
    b.still = ['governance'];
    expect(await b.h.heard('c', 'y')).toBe(false);
    expect(b.asked.length).toBe(1);
    await b.pass(700);
    expect(b.asked).toEqual([['membership', 'governance'], ['governance']]);
  });

  it('nobody heard inside the window, or every lane answered by its end: nothing more, and nothing kept', async () => {
    const quiet = bench(); await quiet.h.heard('c', 'x'); await quiet.pass(1000);
    expect([quiet.asked.length, quiet.h.remembered()]).toEqual([1, []]);
    const done = bench(); await done.h.heard('c', 'x'); await done.h.heard('c', 'y'); done.still = []; await done.pass(1000);
    expect([done.asked.length, done.h.remembered()]).toEqual([1, []]);
  });

  it('members whose answers free nothing do not keep it asking; someone new is still asked', async () => {
    const b = bench();
    await b.h.heard('c', 'x');
    const bothAnswer = async () => { await b.h.heard('c', 'x'); await b.h.heard('c', 'y'); };
    await bothAnswer(); await b.pass(1000);
    expect(b.asked.length).toBe(2);    // heard inside the window, still held: once more
    await bothAnswer(); await b.h.heard('c', 'new'); await b.pass(1000);
    expect(b.asked.length).toBe(3);    // only for the one not heard before
    await bothAnswer(); await b.h.heard('c', 'new'); await b.pass(1000);
    expect(b.asked.length).toBe(3);    // nobody new: it stops
    expect(b.h.remembered()).toEqual([]);
  });

  it('the pull of a join or a start opens the window; one that reached nobody gives it back', async () => {
    const b = bench();
    b.h.asked('c');
    expect(await b.h.heard('c', 'x')).toBe(false);
    expect(b.asked.length).toBe(0);
    await b.pass(1000);
    expect(b.asked.length).toBe(1);   // x was heard in it and the circle is held still
    const n = bench(); const giveBack = n.h.asked('c'); giveBack();
    expect(await n.h.heard('c', 'x')).toBe(true);
  });

  it('the agent hands it every inbound frame that names a circle, before the shell router', () => {
    // the routed receive is the one every transport and the bus harness take (busReceiveIsTheShellReceive.test.js
    // pins that by source); here its order, by behaviour: heard first, then the router, for every frame naming a circle
    const seen = [];
    const receive = createRoutedReceive({
      shellDoorRef: {}, speakAsHeard: { read: () => {} }, restoredAskBack: { receive: () => null },
      circleAddressFor: () => null, maySpeakIn: () => false, onParked: () => {}, refused: () => {},
      selfPubKey: () => 'me', pairRequestAllowed: async () => false, addCirclePeer: async () => {},
      notUnderstood: { noteAnswer: () => null, answerFor: () => null }, ourWire: () => 1, peerSend: async () => {},
      heldCircleAsk: { heard: async (c, from) => { seen.push(['heard', c, from]); return false; } },
    })((env) => { seen.push(['router', env.payload.type]); return { ok: true }; });
    expect(receive({ from: 'p1', payload: { type: 'post', circleId: 'c1' } })).toEqual({ ok: true });
    expect(receive({ from: 'p2', payload: { type: 'msg', groupId: 'g1' } })).toEqual({ ok: true });
    expect(receive({ from: 'p3', payload: { type: 'dm' } })).toEqual({ ok: true });   // names no circle: not handed
    expect(seen).toEqual([['heard', 'c1', 'p1'], ['router', 'post'], ['heard', 'g1', 'p2'], ['router', 'msg'], ['router', 'dm']]);
  });
});
