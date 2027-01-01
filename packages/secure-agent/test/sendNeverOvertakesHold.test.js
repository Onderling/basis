/**
 * A SEND NEVER OVERTAKES WHAT IS HELD FOR THE SAME PEER. Messages held for an address wait for a flush: a presence
 * signal, a reconnect. A new send to that address that finds a live route used to go out at once, ahead of them, while
 * they waited for the next flush. Where order carries meaning that is wrong, and it lost a key rotation for good: a
 * restarted device held its rotation for a member (sent as its old address, the one that member still knew), then sent
 * the retirement of that old address directly; the member folded the retirement first and from then on refused every
 * envelope from the old address, the held rotation among them, when the flush finally came.
 *
 * So a send to an address with held messages AS THE SAME ADDRESS OF OURS first flushes those, in order, as a presence
 * signal would, and then goes on as before. What the flush cannot send yet stays held.
 * A message held as another address of ours does not hold it back (youngAddressRetry.test.js: a door refuses an address
 * it does not know in silence, so one address's hold says nothing of another's send).
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity, InternalBus, InternalTransport } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';

async function until(pred, { timeout = 5000, step = 20 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const v = pred(); if (v) return v; await new Promise((r) => { setTimeout(r, step); }); }
  return pred();
}

describe('a send never overtakes what is held for the same peer', () => {
  async function setUp({ notYetAttemptIntervalMs = 60_000 } = {}) {
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs });
    await anna.addSecureTransport('relay', new InternalTransport(bus, anna.identity.pubKey));
    const bVault = new VaultMemory();   // bram's own key, there before bram is
    const B = await AgentIdentity.generate(bVault);
    const SEND = { firstSendTimeoutMs: 300, retryDelays: [], guarantee: 'hold-forward' };
    return { bus, anna, B, bVault, SEND };
  }

  it('the held message goes first when the next send finds the peer there, before any sign of life flushed it', async () => {
    // every send gets its wire attempt (no not-yet wait): the one that finds bram there is the first word anna has of him
    const { bus, anna, B, bVault, SEND } = await setUp({ notYetAttemptIntervalMs: 0 });
    const order = [];
    let bram = null;
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'held-first' }, SEND)).held, 'held: bram is not there yet').toBe(true);
      bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      const r = await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'sent-later' }, { ...SEND, firstSendTimeoutMs: 1500 });
      expect(r.held === true || r.delivered === true, JSON.stringify(r)).toBe(true);
      await until(() => order.includes('sent-later') && order.includes('held-first'), { timeout: 4000 });
      expect(order, 'the held message arrives before the one sent after it').toEqual(['held-first', 'sent-later']);
      expect(anna.heldFor(B.pubKey)).toBe(0);
    } finally {
      await anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('the held message goes first once the peer is there, and the new one after it', async () => {
    const { bus, anna, B, bVault, SEND } = await setUp();
    const order = [];
    let bram = null;
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'held-first' }, SEND)).held, 'held: bram is not there yet').toBe(true);
      bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      // bram speaks first: anna has seen him alive, and no presence signal has flushed her hold for him yet
      await bram.peer.sendTo(anna.identity.pubKey, { subtype: 'note', msgId: 'hello' }, { firstSendTimeoutMs: 1500, retryDelays: [] });
      const r = await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'sent-later' }, { ...SEND, firstSendTimeoutMs: 1500 });
      expect(r.held === true || r.delivered === true, JSON.stringify(r)).toBe(true);
      await until(() => order.includes('sent-later') && order.includes('held-first'), { timeout: 4000 });
      expect(order, 'the held message arrives before the one sent after it').toEqual(['held-first', 'sent-later']);
      expect(anna.heldFor(B.pubKey)).toBe(0);
    } finally {
      await anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('while the peer still cannot be reached, the new message joins the hold behind the held one', async () => {
    const { anna, B, SEND } = await setUp();
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'one' }, SEND)).held).toBe(true);
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'two' }, SEND)).held).toBe(true);
      expect(anna.heldFor(B.pubKey)).toBe(2);
    } finally {
      await anna.shutdown();
    }
  }, 30_000);
});
