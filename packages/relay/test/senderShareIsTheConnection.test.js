/**
 * THE SENDER'S SHARE IS THE CONNECTION'S, not one per address it registers. A socket may register up to 64 addresses
 * (one per circle); if each were a sender of its own, one stranger would hold 64 shares, spread thin enough never to be
 * the biggest holder, and an honest sender would give way to them. The share is named by the connection's FIRST
 * registered address, so sending from its other addresses draws on the same budget. (Many connections are many shares:
 * what bounds that is a per-IP connection limit at the reverse proxy, the README's deployment section.)
 */
import { describe, it, expect, afterEach } from 'vitest';
import { startRelay } from '../src/server.js';
import { openClient, send, addr, registerAndWait, seenBefore } from './helpers/provenClient.js';

let relay = null;
afterEach(async () => { await relay?.stop?.(); relay = null; });

const until = async (pred, ms = 2_000) => {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => setTimeout(r, 10));
  }
  return true;
};

describe("one connection's addresses share one budget", () => {
  it('sending from a second, third, fourth address of the same socket is refused once the share is full', async () => {
    const body = 'x'.repeat(3_000);
    // a share of about two envelopes; the address budget and the total far above it
    relay = await startRelay({ port: 0, host: '127.0.0.1', queueBytesPerSender: 7_000, queueBytesPerAddress: 1_000_000 });
    const url = `ws://127.0.0.1:${relay.port}`;
    const away = addr('away-member');
    await seenBefore(url, away);

    const stranger = await openClient(url);
    const mine = ['s@c1', 's@c2', 's@c3', 's@c4'].map(addr);
    for (const a of mine) await registerAndWait(stranger, a);
    mine.forEach((from, i) => send(stranger, { type: 'send', to: away, envelope: { _p: 'OW', _id: `m${i}`, _from: from, payload: { body } } }));
    const refusals = () => stranger.messages.filter((m) => m.type === 'undelivered');
    expect(await until(() => refusals().length >= 2)).toBe(true);
    expect(refusals().map((m) => m.reason)).toEqual(['sender-bytes-full', 'sender-bytes-full']);
    stranger.close();
  });
});
