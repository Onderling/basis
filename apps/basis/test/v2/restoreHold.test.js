/**
 * The restore's hold, on its own: what lifts it, per circle and lane, and what never does.
 */
import { describe, it, expect } from 'vitest';
import { createRestoreHold, isHandedFounding, saysCreationAgain } from '../../src/v2/restoreHold.js';
import { ownAsk } from '../../src/v2/ownAsk.js';

// A founder alone in their circle, restored without a pod, got its lane back from nobody and came back a plain member
// (the Samsung, 2026-12-08). The alone answer says the creation again, and only where it was lost and theirs.
describe('the alone answer says a creation again only where it was lost and the file names the person admin', () => {
  it('alone as admin, the lane holds no creation: said', () => {
    expect(saysCreationAgain('s', { aloneAdmin: ['s'], laneStatements: [{ kind: 'address-revoke' }, { kind: 'member-props' }] })).toBe(true);
  });
  it('a pod or a member gave the lane back with its creation: nothing is said', () => {
    expect(saysCreationAgain('s', { aloneAdmin: ['s'], laneStatements: [{ kind: 'create' }, { kind: 'address-revoke' }] })).toBe(false);
  });
  it('alone but not named admin in the file: nothing is said', () => {
    expect(saysCreationAgain('s', { aloneAdmin: ['other'], laneStatements: [] })).toBe(false);
    expect(saysCreationAgain('s', {})).toBe(false);
  });
});

const quiet = { info() {} };
const onRegistry = (ids) => async (c) => ids.includes(c);

describe('the restore\'s hold', () => {
  it('a device that was not restored is never held', async () => {
    const h = createRestoreHold({ held: false, logger: quiet });
    expect(await h.mayChain('c1', 'membership')).toBe(true);
  });

  it('holds every registry circle, frees a circle it was never in', async () => {
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['c1']), logger: quiet });
    expect(await h.mayChain('c1', 'membership')).toBe(false);
    expect(await h.mayChain('c2', 'membership')).toBe(true);
  });

  it('the pod: read lifts it everywhere; failed does not, and EMPTY does not (the mirror may have been off)', async () => {
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['c1']), logger: quiet });
    expect(h.answer('failed')).toBe(false);
    expect(await h.mayChain('c1', 'membership')).toBe(false);
    expect(h.answer('empty')).toBe(false);
    expect(await h.mayChain('c1', 'membership'), 'an empty pod beside a registry circle: wait for a catch-up').toBe(false);
    expect(await h.mayChain('c2', 'membership'), 'a circle not on the registry is free either way').toBe(true);
    expect(h.answer('read')).toBe(true);
    expect(await h.mayChain('c1', 'key-event')).toBe(true);
  });

  // A POD COPY CAN BE SHORT (the lost phone signed after its last flush) or OLD (a host serving an earlier copy): after
  // the read, a circle with someone else who can answer waits the answer window for their catch-up, and takes the newer
  // head it brings, before this device signs there. A circle nobody else can answer for is not held by it (the pod is all
  // there is); when the window ends the hold lifts everywhere, as before (an all-offline circle can still fork: narrowed).
  it('after the read, a circle with others waits the window for their catch-up; one with nobody else does not', async () => {
    const timers = [];
    const h = createRestoreHold({
      held: true, hadHistory: onRegistry(['shared', 'solo']), logger: quiet,
      hasOthers: async (c) => c === 'shared',
      settleMs: 15_000,
      setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
    });
    expect(h.answer('read')).toBe(false);   // not lifted yet: the window runs
    expect(await h.mayChain('solo', 'membership'), 'nobody else to answer: the pod read is all there is').toBe(true);
    expect(await h.mayChain('shared', 'membership'), 'a member may hold a newer head').toBe(false);
    h.answerCircle('shared', 'membership');
    expect(await h.mayChain('shared', 'membership'), 'their catch-up answered that lane').toBe(true);
    expect(await h.mayChain('shared', 'key-event'), 'another lane still waits').toBe(false);
    expect(timers.map((t) => t.ms)).toEqual([15_000]);
    timers[0].fn();   // the window ends: nobody answered the key lane
    expect(h.status().held).toBe(false);
    expect(h.status().liftedBy).toBe('answer:read');
    expect(await h.mayChain('shared', 'key-event')).toBe(true);
  });

  // A read that answers before any transport is up must not spend the window with nobody able to answer: the window
  // starts at the later of the read and the first connect.
  it('the window starts at the first connect when the read answered before it', async () => {
    const timers = [];
    const h = createRestoreHold({
      held: true, hadHistory: onRegistry(['shared', 'solo']), logger: quiet,
      hasOthers: async (c) => c === 'shared',
      settleMs: 15_000, connected: false,
      setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
    });
    h.answer('read');
    expect(timers, 'no transport yet: the window has not started').toEqual([]);
    expect(await h.mayChain('solo', 'membership'), 'nobody else to answer: free at the read').toBe(true);
    expect(await h.mayChain('shared', 'membership')).toBe(false);
    h.connected();   // the transport comes up, long after the window's length
    expect(timers.map((t) => t.ms)).toEqual([15_000]);
    expect(await h.mayChain('shared', 'membership'), 'an act right after the connect still waits for the catch-up').toBe(false);
    h.connected();   // a reconnect starts no second window
    expect(timers.length).toBe(1);
    timers[0].fn();
    expect(h.status().held).toBe(false);
  });

  it('connected before the read: the window starts at the read', async () => {
    const timers = [];
    const h = createRestoreHold({
      held: true, hadHistory: onRegistry(['shared']), logger: quiet, hasOthers: async () => true,
      settleMs: 15_000, connected: false,
      setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
    });
    h.connected();
    expect(timers).toEqual([]);
    h.answer('read');
    expect(timers.map((t) => t.ms)).toEqual([15_000]);
  });

  it('who else can answer, not known: the circle waits (the safe side)', async () => {
    const h = createRestoreHold({
      held: true, hadHistory: onRegistry(['c1']), logger: quiet,
      hasOthers: async () => { throw new Error('roster not readable'); },
      settleMs: 15_000, setTimer: () => null,
    });
    h.answer('read');
    expect(await h.mayChain('c1', 'membership')).toBe(false);
  });

  it('a catch-up lifts ONE lane of ONE circle', async () => {
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['c1', 'c2']), logger: quiet });
    h.answerCircle('c1', 'membership');
    expect(await h.mayChain('c1', 'membership')).toBe(true);
    expect(await h.mayChain('c1', 'key-event'), 'another lane of the same circle').toBe(false);
    expect(await h.mayChain('c2', 'membership'), 'the same lane of another circle').toBe(false);
    expect(await h.heldOf(['c1', 'c2'], ['membership', 'key-event'])).toEqual(['c1', 'c2']);
    h.answerCircle('c1', 'key-event');
    expect(await h.heldOf(['c1', 'c2'], ['membership', 'key-event'])).toEqual(['c2']);
  });

  it('a held act waits for its answers, and gives up after its window', async () => {
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['c1']), logger: quiet });
    const waiting = h.whenAnswered(['c1'], ['membership'], 5000);
    h.answerCircle('c1', 'membership');
    expect(await waiting).toEqual([]);
    const h2 = createRestoreHold({ held: true, hadHistory: onRegistry(['c1']), logger: quiet });
    expect(await h2.whenAnswered(['c1'], ['membership'], 20)).toEqual(['c1']);
  });

  it('every answer is told, so what was held is tried again', async () => {
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['c1']), logger: quiet });
    const heard = [];
    h.onAnswer((a) => heard.push(a));
    h.answerCircle('c1', 'chat-message');
    h.answer('read');
    await new Promise((r) => setTimeout(r, 0));
    expect(heard).toEqual([{ circleId: 'c1', lane: 'chat-message' }, { all: true, by: 'answer:read' }]);
  });

  it('a circle FOUNDED while held has no earlier history: once its creation passed, every lane chains there, also after the registry lists it', async () => {
    const registry = [];
    const kept = [];
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(registry), onFounded: (id) => kept.push(id), logger: quiet });
    expect(await h.mayChain('pair-1', 'membership', { founding: true }), 'the creation itself').toBe(true);
    registry.push('pair-1');   // the founding writes the registry row right after
    expect(await h.mayChain('pair-1', 'membership'), 'the join and role after it').toBe(true);
    expect(await h.mayChain('pair-1', 'governance'), 'a lane nobody answered').toBe(true);
    expect(kept, 'the founding is handed to the mark, so it survives a restart').toEqual(['pair-1']);
  });

  it('a creation for a circle the registry ALREADY lists is no founding: it stays held, and frees nothing after it', async () => {
    const kept = [];
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['old']), onFounded: (id) => kept.push(id), logger: quiet });
    expect(await h.mayChain('old', 'membership', { founding: true })).toBe(false);
    expect(await h.mayChain('old', 'membership')).toBe(false);
    expect(kept).toEqual([]);
  });

  it('after a RESTART the founded circles come from the mark: the founder is not held again', async () => {
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['pair-1', 'old']), founded: ['pair-1'], logger: quiet });
    expect(await h.mayChain('pair-1', 'membership')).toBe(true);
    expect(await h.mayChain('old', 'membership')).toBe(false);
  });

  it('a lane that is not a founding never adds to the founded circles, even for a circle off the registry', async () => {
    const kept = [];
    const h = createRestoreHold({ held: true, hadHistory: onRegistry([]), onFounded: (id) => kept.push(id), logger: quiet });
    expect(await h.mayChain('c9', 'membership')).toBe(true);
    expect(kept).toEqual([]);
  });

  it('a founding a SIBLING handed over is free also when the circle is already on the registry (its carry came first), and kept in the mark', async () => {
    const kept = [];
    const h = createRestoreHold({ held: true, hadHistory: onRegistry(['sib']), onFounded: (id) => kept.push(id), logger: quiet });
    expect(await h.mayChain('sib', 'membership', { founding: true }), 'the registry row the carry wrote holds the creation').toBe(false);
    h.foundedBySibling('sib');
    expect(await h.mayChain('sib', 'membership', { founding: true })).toBe(true);
    expect(await h.mayChain('sib', 'governance')).toBe(true);
    expect(kept).toEqual(['sib']);
    expect(h.status().held, 'the founding was exempt, not the device').toBe(true);
  });

  it('a handed act is a founding only as a marked creation, for a circle the point\'s own lane holds nothing of', () => {
    const create = { kind: 'create', circleId: 'c1', founding: true };
    expect(isHandedFounding(create, [])).toBe(true);
    expect(isHandedFounding(create, [{ body: { kind: 'create' } }]), 'the point\'s lane has entries there: no founding, the hold judges it').toBe(false);
    expect(isHandedFounding({ ...create, founding: undefined }, []), 'an unmarked creation').toBe(false);
    expect(isHandedFounding({ ...create, kind: 'join' }, []), 'not a creation').toBe(false);
    expect(isHandedFounding({ ...create, circleId: '' }, [])).toBe(false);
    expect(isHandedFounding(create, undefined), 'an unreadable lane is not an empty one').toBe(false);
  });
});

describe('a device never answers its own ask', () => {
  it('an ask carrying this start\'s id is its own; another device\'s, or an untagged one, is not', () => {
    const mine = ownAsk(() => 'ask-1');
    expect(mine.askerField()).toEqual({ asker: 'ask-1' });
    expect(mine.isOwnAsk({ asker: 'ask-1' })).toBe(true);
    expect(mine.isOwnAsk({ asker: 'ask-2' })).toBe(false);
    expect(mine.isOwnAsk({})).toBe(false);
    expect(ownAsk(null).isOwnAsk({ asker: 'ask-1' }), 'a composition without an id answers every ask').toBe(false);
  });
});
