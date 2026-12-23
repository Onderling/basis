/**
 * THE OFFLINE QUEUE IS CAPPED IN BYTES, per address and relay-wide (Frits 2026-12-22, before a tutorial hands out our
 * relay). The count caps alone let one offline address hold 200 envelopes of up to 256 KB, about 50 MB, in memory,
 * and nothing bounded the relay as a whole. Over either byte cap an envelope is REFUSED, not queued: the sender is told
 * with a typed reason through the one give-up path, nobody else's held messages are evicted for it, and no wake fires.
 */
import { describe, it, expect } from 'vitest';
import { ForwardQueue } from '../src/ForwardQueue.js';

const env = (id, size) => ({ _id: id, _from: 'alice', body: 'x'.repeat(size) });
const bytesOf = (e) => Buffer.byteLength(JSON.stringify(e));

describe('the offline queue is capped in bytes', () => {
  it('per address: an envelope that would pass the address cap is refused with address-bytes-full', () => {
    const gaveUp = [];
    const wakes = [];
    const one = bytesOf(env('a1', 1000));
    const q = new ForwardQueue({ ttlMs: 60_000, queueBytesPerAddress: one * 2, onGiveUp: (i) => gaveUp.push(i), onWake: (to) => wakes.push(to) });
    expect(q.deliverOrEnqueue('bob', env('a1', 1000))).toBe('queued');
    expect(q.deliverOrEnqueue('bob', env('a2', 1000))).toBe('queued');
    expect(q.deliverOrEnqueue('bob', env('a3', 1000))).toBe('refused');
    expect(gaveUp.map((g) => [g.envelope._id, g.reason])).toEqual([['a3', 'address-bytes-full']]);
    expect(q.size).toBe(2);
    expect(wakes).toEqual(['bob', 'bob']);   // a refused envelope wakes nobody
    expect(q.deliverOrEnqueue('carol', env('c1', 1000))).toBe('queued');   // another address has its own room
  });
  it('relay-wide: past the total cap every address is refused with relay-bytes-full, and nothing held is evicted', () => {
    const gaveUp = [];
    const one = bytesOf(env('a1', 1000));
    const q = new ForwardQueue({ ttlMs: 60_000, queueBytesTotal: one * 2, onGiveUp: (i) => gaveUp.push(i) });
    q.enqueue('bob', env('a1', 1000));
    q.enqueue('carol', env('c1', 1000));
    expect(q.enqueue('dave', env('d1', 1000))).toBe('refused');
    expect(gaveUp.map((g) => [g.envelope._id, g.reason])).toEqual([['d1', 'relay-bytes-full']]);
    expect(q.size).toBe(2);
    expect(q.bytes).toBe(one * 2);
  });
  it('the room comes back: a drain, an expiry or a count eviction gives its bytes back', () => {
    const one = bytesOf(env('a1', 1000));
    const sock = { readyState: 1, sent: [], send(f) { this.sent.push(f); } };
    const q = new ForwardQueue({ ttlMs: 60_000, queueBytesTotal: one * 2, topicAware: true, queueCap: 1 });
    q.enqueue('bob', env('a1', 1000), 't');
    q.enqueue('bob', env('a2', 1000), 't');   // the bucket cap evicts a1: its bytes are given back
    expect(q.bytes).toBe(one);
    q.drain('bob', sock);
    expect(q.bytes).toBe(0);
    expect(q.enqueue('carol', env('c1', 1000))).toBe('queued');
  });
  it('without byte caps nothing changes', () => {
    const q = new ForwardQueue({ ttlMs: 60_000 });
    for (let i = 0; i < 20; i += 1) expect(q.enqueue('bob', env(`b${i}`, 10_000))).toBe('queued');
    expect(q.size).toBe(20);
  });
});
