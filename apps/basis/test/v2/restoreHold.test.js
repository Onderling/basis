/**
 * The restore's hold, on its own: what lifts it, per circle and lane, and what never does.
 */
import { describe, it, expect } from 'vitest';
import { createRestoreHold } from '../../src/v2/restoreHold.js';
import { ownAsk } from '../../src/v2/ownAsk.js';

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
