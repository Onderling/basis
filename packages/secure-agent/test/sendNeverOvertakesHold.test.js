/**
 * A SEND NEVER OVERTAKES WHAT IS HELD FOR THE SAME PEER. Messages held for an address wait for a flush: a presence
 * signal, a reconnect. A new send to that address that finds a live route used to go out at once, ahead of them, while
 * they waited for the next flush. Where order carries meaning that is wrong, and it lost a key rotation for good: a
 * restarted device held its rotation for a member (sent as its old address, the one that member still knew), then sent
 * the retirement of that old address directly; the member folded the retirement first and from then on refused every
 * envelope from the old address, the held rotation among them, when the flush finally came.
 *
 * The rule, per peer address and per address of ours a send speaks as:
 *  - a send first sends what is held for the address AS THE SAME ADDRESS OF OURS, in order, as a presence signal would,
 *    and waits for a flush that is already sending such entries;
 *  - where those cannot go because the address does not answer, the send joins the hold behind them;
 *  - the hold keeps the order the sends were asked in: an entry held again, a send whose own attempt failed late and
 *    what a previous run still held each take their own place, never the end of the queue.
 * A message held as another address of ours does not hold a send back (youngAddressRetry.test.js: a door refuses an
 * address it does not know in silence, so one address's hold says nothing of another's send). How each address of ours
 * is flushed by itself, and what stays held while it is on the wire: holdFlushPerOwnAddress.test.js.
 * It is the sender's own order only: nothing is promised about arrival (two routes, a relay's queue), so a receiver
 * still folds what it gets in any order.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity, InternalBus, InternalTransport } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';

/** An in-process transport that can hold back ONE put by hand: after `holdNext()` the next put waits for `release()`,
 *  the puts after it pass. */
class OneHeldBack extends InternalTransport {
  constructor(bus, addr) { super(bus, addr); this.gate = null; this.parked = 0; }
  holdNext() { let open; this.gate = new Promise((r) => { open = r; }); this.gate.open = open; }
  release() { this.held?.open(); this.held = null; }
  async _put(to, env) {
    if (this.gate) { this.held = this.gate; this.gate = null; this.parked += 1; await this.held; }
    return super._put(to, env);
  }
}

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

describe('the hold keeps the order the sends were asked in', () => {
  const bramArrives = async ({ bus, B, bVault, order }) => {
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    return bram;
  };
  async function setUp(agentOpts = {}) {
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 60_000, ...agentOpts });
    const tx = new OneHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    return { bus, anna, tx, B, bVault, order: [], SEND: { firstSendTimeoutMs: 300, retryDelays: [], guarantee: 'hold-forward' } };
  }

  it('where the held message cannot go (the peer does not answer), the next send joins the hold behind it, and both arrive in order', async () => {
    const s = await setUp({ notYetAttemptIntervalMs: 0 });   // every send may try the wire
    let bram = null;
    try {
      expect((await s.anna.peer.sendTo(s.B.pubKey, { subtype: 'note', msgId: 'one' }, s.SEND)).held).toBe(true);
      expect((await s.anna.peer.sendTo(s.B.pubKey, { subtype: 'note', msgId: 'two' }, s.SEND)).held, 'held behind the first').toBe(true);
      expect(s.anna.heldFor(s.B.pubKey)).toBe(2);
      bram = await bramArrives(s);
      await s.anna.flushHeld();
      await until(() => s.order.length >= 2);
      expect(s.order).toEqual(['one', 'two']);
    } finally {
      await s.anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('a send whose own attempt fails late is held at its own place, ahead of what was asked after it', async () => {
    const s = await setUp();
    let bram = null;
    try {
      s.tx.holdNext();
      const first = s.anna.peer.sendTo(s.B.pubKey, { subtype: 'note', msgId: 'asked-first' }, s.SEND);   // its attempt is on the wire
      await until(() => s.tx.parked > 0);
      // within the not-yet interval: the second joins the hold at once, while the first is still trying
      expect((await s.anna.peer.sendTo(s.B.pubKey, { subtype: 'note', msgId: 'asked-second' }, s.SEND)).held).toBe(true);
      s.tx.release();
      expect((await first).held, 'the first is held too: bram is not there').toBe(true);
      bram = await bramArrives(s);
      await s.anna.flushHeld();
      await until(() => s.order.length >= 2);
      expect(s.order, 'in the order they were asked').toEqual(['asked-first', 'asked-second']);
    } finally {
      await s.anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('a send waits for a flush that is already sending what was held as the same address', async () => {
    const s = await setUp();
    let bram = null;
    try {
      expect((await s.anna.peer.sendTo(s.B.pubKey, { subtype: 'note', msgId: 'held-first' }, s.SEND)).held).toBe(true);
      bram = await bramArrives(s);
      // bram speaks first: the two have shaken hands, anna has seen him alive, her hold for him is not flushed yet
      await bram.peer.sendTo(s.anna.identity.pubKey, { subtype: 'note', msgId: 'hello' }, { firstSendTimeoutMs: 1500, retryDelays: [] });
      s.tx.holdNext();
      const flush = s.anna.flushHeld();                                   // 'held-first' is on the wire, held back
      await until(() => s.tx.parked > 0);
      const later = s.anna.peer.sendTo(s.B.pubKey, { subtype: 'note', msgId: 'sent-later' }, { ...s.SEND, firstSendTimeoutMs: 1500 });
      await new Promise((r) => { setTimeout(r, 150); });
      expect(s.order, 'nothing went beside the flush').toEqual([]);
      s.tx.release();
      await Promise.all([flush, later]);
      await until(() => s.order.length >= 2);
      expect(s.order).toEqual(['held-first', 'sent-later']);
    } finally {
      await s.anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('what a previous run still held goes before what this run holds, also when the stored outbox is read late', async () => {
    const URI = 'mem://secure-agent/outbox.json';
    const store = { map: new Map(), slow: 0 };
    store.read = async (uri) => { if (store.slow) await new Promise((r) => { setTimeout(r, store.slow); }); return store.map.has(uri) ? store.map.get(uri) : null; };
    store.write = async (uri, body) => { store.map.set(uri, String(body)); };
    const bus = new InternalBus();
    const aVault = new VaultMemory();
    const identity = await AgentIdentity.generate(aVault);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    const SEND = { firstSendTimeoutMs: 300, retryDelays: [], guarantee: 'hold-forward' };
    const run = async () => {
      const a = await createSecureAgent({ vault: aVault, holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 60_000 });
      await a.addSecureTransport('relay', new InternalTransport(bus, identity.pubKey));
      return a;
    };
    const before = await run();
    expect((await before.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'before-the-restart' }, SEND)).held).toBe(true);
    await before.outboxFlushed();
    await before.shutdown();
    store.slow = 400;   // the stored outbox is read late: a send of this run is held before it is back
    const after = await run();
    let bram = null;
    try {
      expect((await after.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'after-the-restart' }, SEND)).held).toBe(true);
      await after.outboxRestored();
      expect(after.heldFor(B.pubKey)).toBe(2);
      bram = await bramArrives({ bus, B, bVault, order });
      await after.flushHeld();
      await until(() => order.length >= 2);
      expect(order).toEqual(['before-the-restart', 'after-the-restart']);
    } finally {
      await after.shutdown(); await bram?.shutdown();
    }
  }, 30_000);
});
