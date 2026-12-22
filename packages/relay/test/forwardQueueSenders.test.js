// WHO MAY FILL THE QUEUE (second opinion 2026-12-22 on the byte caps). A relay-wide byte cap alone is the cheap
// attack: one socket sends queued envelopes for made-up addresses until the relay is full, and every honest sender
// is refused for a day. Three rules close it: (a) nothing waits for an address that never registered here, (b) a
// sender has a budget of its own, (c) when the relay is full, the sender holding most gives way, not everyone.
import { describe, it, expect } from 'vitest';
import { ForwardQueue } from '../src/ForwardQueue.js';

const env = (id, from, kb = 1) => ({ _id: id, _from: from, body: 'x'.repeat(kb * 1024) });
const weigh = (e) => ForwardQueue.bytesOf(e);

function queue(opts) {
  const told = [];
  const q = new ForwardQueue({ ttlMs: 60_000, topicAware: true, onGiveUp: (i) => told.push(i), ...opts });
  return { q, told };
}

describe('the offline queue holds only for addresses it knows, within each sender\'s share', () => {
  it('(a) an address that never registered here gets nothing held: address-unknown', () => {
    const known = new Set(['bob']);
    const { q, told } = queue({ acceptsFor: (to) => known.has(to) });
    expect(q.enqueue('bob', env('1', 'ann'), null, 'ann')).toBe('queued');
    expect(q.enqueue('made-up', env('2', 'ann'), null, 'ann')).toBe('refused');
    expect(told.map((t) => t.reason)).toEqual(['address-unknown']);
    expect(q.size).toBe(1);
  });

  it('(b) a sender past its own budget is refused, another sender is not: sender-bytes-full', () => {
    const one = weigh(env('m0', 'mal', 10));   // every id below is two characters: one weight each
    const { q, told } = queue({ queueBytesPerSender: one * 3 });
    for (let i = 0; i < 3; i += 1) expect(q.enqueue(`r${i}`, env(`m${i}`, 'mal', 10), null, 'mal')).toBe('queued');
    expect(q.enqueue('r9', env('m9', 'mal', 10), null, 'mal')).toBe('refused');
    expect(q.enqueue('r9', env('h1', 'ann', 10), null, 'ann')).toBe('queued');
    expect(told.map((t) => t.reason)).toEqual(['sender-bytes-full']);
  });

  it('(c) with the relay full, the biggest holder gives way to another sender, newest first, and is told', () => {
    const one = weigh(env('m0', 'mal', 10));   // every id below is two characters: one weight each
    const { q, told } = queue({ queueBytesTotal: one * 4 });
    for (let i = 0; i < 4; i += 1) expect(q.enqueue(`r${i}`, env(`m${i}`, 'mal', 10), null, 'mal')).toBe('queued');
    // the flooder itself, still sending, is refused: it holds most
    expect(q.enqueue('r5', env('m5', 'mal', 10), null, 'mal')).toBe('refused');
    // an honest sender gets in; the flooder's NEWEST waiting envelope gave way
    expect(q.enqueue('bob', env('h1', 'ann', 10), null, 'ann')).toBe('queued');
    expect(told.map((t) => [t.reason, t.envelope._id])).toEqual([['relay-bytes-full', 'm5'], ['relay-bytes-full', 'm3']]);
    expect(q.size).toBe(4);
    expect(q.bytes).toBeLessThanOrEqual(one * 4);
  });

  it('a delivered drain gives every sender its share back', () => {
    const one = weigh(env('h0', 'ann', 10));
    const { q } = queue({ queueBytesPerSender: one * 2 });
    q.enqueue('bob', env('h1', 'ann', 10), null, 'ann');
    q.enqueue('bob', env('h2', 'ann', 10), null, 'ann');
    expect(q.enqueue('bob', env('h3', 'ann', 10), null, 'ann')).toBe('refused');
    q.drain('bob', { readyState: 1, send() {} });
    expect(q.bytes).toBe(0);
    expect(q.enqueue('bob', env('h4', 'ann', 10), null, 'ann')).toBe('queued');
  });
});
