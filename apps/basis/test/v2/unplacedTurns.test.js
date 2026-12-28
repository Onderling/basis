/**
 * A TURN ON AN ADDRESS OF MINE THAT NAMES NO PERSONA HERE YET waits, as it came, and is judged again by the same door
 * when the circle behind the address becomes one of this device's own (just after an enrolment, before the governance
 * catch-up brought the rules row). Who may write does not change: a stranger is still a request after the wait.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createUnplacedTurns, UNPLACED_TURN_WAIT_MS } from '../../src/v2/unplacedTurns.js';
import { createContactThreadChannel } from '../../src/v2/contactThreadChannel.js';

const tick = () => new Promise((r) => { setTimeout(r, 0); });

describe('the waiting turns', () => {
  const timers = () => { const set = []; return { set, setTimer: (fn, ms) => { const t = { fn, ms }; set.push(t); return t; }, clearTimer: (t) => { t.cleared = true; } }; };

  it('an address that names a persona: nothing waits', async () => {
    const w = createUnplacedTurns({ placed: () => true, ...timers() });
    expect(await w.keep('addr-me', vi.fn())).toBe(false);
    expect(await w.keep(null, vi.fn())).toBe(false);
  });
  it('kept until the address is placed; a change that does not place it lets nothing go', async () => {
    let known = false; const run = vi.fn();
    const w = createUnplacedTurns({ placed: () => known, ...timers() });
    expect(await w.keep('addr-circle', run)).toBe(true);
    await w.retry(); await tick();
    expect(run).not.toHaveBeenCalled();
    known = true;
    await w.retry(); await tick();
    expect(run).toHaveBeenCalledTimes(1);
    await w.retry(); await tick();
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('never dropped: after the wait it is judged as it is, and past the most that wait the oldest is judged at once', async () => {
    const t = timers(); const runs = [];
    const w = createUnplacedTurns({ placed: () => false, max: 2, ...t });
    for (const n of [1, 2, 3]) await w.keep('addr-x', () => runs.push(n));
    await tick();
    expect(runs).toEqual([1]);
    expect(t.set[0].ms).toBe(UNPLACED_TURN_WAIT_MS);
    t.set[1].fn(); await tick();
    expect(runs).toEqual([1, 2]);
    expect(w.size()).toBe(1);
  });
});

describe('at the contact door: a member\'s question before this device knows the circle', () => {
  afterEach(() => { vi.useRealTimers(); });
  const Q = { circleId: 'k1', offering: 'fietsen maken', id: 'q1' };
  function compose({ member }) {
    let known = false; let changed = null;
    const holds = [];
    const messageRequests = {
      isKnown: () => false,
      isBlocked: () => false,
      // what the agent answers: no persona behind the address until the circle is known here, and so no member either
      placesAddress: async () => known,
      isMember: async () => known && member,
      policy: async () => 'request',
      hold: async (turn) => { holds.push(turn); return { held: true }; },
      onCircleChanged: (fn) => { changed = fn; },
    };
    const asks = { arrived: vi.fn(async (m) => ({ offeringAsk: m.offeringAsk })), isMemberQuestion: vi.fn(async () => known && member), sendWith: vi.fn() };
    const ch = createContactThreadChannel({ sendToPeer: vi.fn(async () => ({ delivered: true })), messageRequests, offeringAsks: asks });
    const landed = vi.fn();
    const handler = ch.messageHandler(landed);
    const arrive = () => handler('addr-bea', { subtype: 'contact-msg', messageId: 'm1', text: 'Kun je mijn band plakken?', ts: 1, offeringAsk: Q }, { to: 'addr-me-in-k1' });
    return { arrive, landed, holds, asks, know: () => { known = true; changed?.('k1', { origin: 'landed' }); } };
  }

  it('it waits, and lands with its question when the circle becomes mine here, never as a stranger\'s request', async () => {
    const c = compose({ member: true });
    await c.arrive();
    expect(c.landed).not.toHaveBeenCalled();
    expect(c.holds, 'held as a stranger before the circle is known').toEqual([]);
    c.know();
    await vi.waitFor(() => expect(c.landed).toHaveBeenCalledTimes(1));
    expect(c.landed.mock.calls[0][0]).toMatchObject({ fromAddr: 'addr-bea', text: 'Kun je mijn band plakken?', offeringAsk: Q });
    expect(c.asks.arrived).toHaveBeenCalledTimes(1);
    expect(c.holds).toEqual([]);
  });
  it('a stranger on an address that is never placed is a request after the wait, as before', async () => {
    vi.useFakeTimers();
    const c = compose({ member: false });
    await c.arrive();
    expect(c.holds).toEqual([]);
    await vi.advanceTimersByTimeAsync(UNPLACED_TURN_WAIT_MS + 1);
    expect(c.holds).toHaveLength(1);
    expect(c.holds[0]).toMatchObject({ from: 'addr-bea', text: 'Kun je mijn band plakken?' });
    expect(c.landed).not.toHaveBeenCalled();
  });
  it('a stranger on a circle that becomes known is judged by the same door: still a request', async () => {
    const c = compose({ member: false });
    await c.arrive();
    c.know();
    await vi.waitFor(() => expect(c.holds).toHaveLength(1));
    expect(c.landed).not.toHaveBeenCalled();
  });
});
