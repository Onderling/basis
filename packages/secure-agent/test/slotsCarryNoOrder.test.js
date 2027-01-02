/**
 * A SLOT CARRIES NO ORDER (docs/decisions.md, the 2027-01-01 hold-order entry, added 2027-01-02). A slot is a send with a
 * `holdKey`: a request that the next one under the same key replaces, such as a catch-up request at start. It keeps no
 * send waiting and is flushed beside the messages. Without this, the catch-up requests held at start went ahead of a
 * person's own message, and a slow one kept it waiting, while their order means nothing.
 *
 * Here the slot is large and its put is parked by the transport, so a message that waits for it is seen waiting. The
 * order among messages is sendNeverOvertakesHold.test.js; a newer slot replacing the older is holdKeySupersede.test.js.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity, InternalBus, InternalTransport } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';

const BIG = 'x'.repeat(20_000);

/** An in-process transport that parks every put of a LARGE envelope (the slot) until `release()`. */
class BigOnesParked extends InternalTransport {
  constructor(bus, addr) {
    super(bus, addr);
    this.parked = 0;
    this.gate = new Promise((r) => { this.open = r; });
  }
  release() { this.open(); }
  async _put(to, env) {
    if (JSON.stringify(env ?? null).length > 15_000) { this.parked += 1; await this.gate; }
    return super._put(to, env);
  }
}

/** An in-process transport whose puts to `silentTo` find no one: they fail after a short wait, as a silent address does. */
class SilentTo extends InternalTransport {
  constructor(bus, addr) { super(bus, addr); this.silentTo = null; }
  async _put(to, env) {
    if (to === this.silentTo) { await new Promise((r) => { setTimeout(r, 300); }); throw new Error('timeout: no answer'); }
    return super._put(to, env);
  }
}

async function until(pred, { timeout = 5000, step = 20 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const v = pred(); if (v) return v; await new Promise((r) => { setTimeout(r, step); }); }
  return pred();
}

describe('a slot carries no order', () => {
  async function setUp() {
    // presence-aware: a send to bram while he is not there finds no route and is held, as a relay that knows he is gone
    const bus = new InternalBus({ presenceAware: true });
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0 });
    const tx = new BigOnesParked(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const SEND = { firstSendTimeoutMs: 300, retryDelays: [], guarantee: 'hold-forward' };
    const got = [];
    const bramArrives = async () => {
      const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => got.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      return bram;
    };
    return { anna, tx, B, SEND, got, bramArrives };
  }
  const slot = (n) => [{ subtype: 'catch-up', msgId: `slot-${n}`, pad: BIG }, { holdKey: 'catch-up:circle-1' }];

  it('a held slot keeps no send waiting: the message goes, and the slot is flushed beside it', async () => {
    const { anna, tx, B, SEND, got, bramArrives } = await setUp();
    let bram = null;
    try {
      const [p, o] = slot(1);
      expect((await anna.peer.sendTo(B.pubKey, p, { ...SEND, ...o })).held, 'held: bram is not there yet').toBe(true);
      bram = await bramArrives();
      const r = await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'mine' }, { ...SEND, firstSendTimeoutMs: 1500 });
      expect(r.delivered, `the message is not kept behind the slot: ${JSON.stringify(r)}`).toBe(true);
      await until(() => got.includes('mine'), { timeout: 3000 });
      expect(got, 'the message arrived while the slot was still on the wire').toEqual(['mine']);
      expect(tx.parked, 'the slot was flushed beside the message').toBe(1);
      tx.release();
      await until(() => got.includes('slot-1') && anna.heldFor(B.pubKey) === 0, { timeout: 3000 });
      expect(got).toEqual(['mine', 'slot-1']);
      expect(anna.heldFor(B.pubKey)).toBe(0);
    } finally {
      tx.release();
      await anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('a flush sends the held messages beside the held slot, not behind it', async () => {
    const { anna, tx, B, SEND, got, bramArrives } = await setUp();
    let bram = null;
    try {
      const [p, o] = slot(1);
      expect((await anna.peer.sendTo(B.pubKey, p, { ...SEND, ...o })).held).toBe(true);
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'one' }, SEND)).held).toBe(true);
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'two' }, SEND)).held).toBe(true);
      bram = await bramArrives();
      anna.presenceSignal(B.pubKey);
      await until(() => got.includes('two'), { timeout: 3000 });
      expect(got, 'the messages went in their order while the slot was still on the wire').toEqual(['one', 'two']);
      tx.release();
      await until(() => got.includes('slot-1') && anna.heldFor(B.pubKey) === 0, { timeout: 3000 });
      expect(anna.heldFor(B.pubKey)).toBe(0);
    } finally {
      tx.release();
      await anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('a newer slot still replaces the held one, and neither is sent first', async () => {
    const { anna, tx, B, SEND, got, bramArrives } = await setUp();
    let bram = null;
    try {
      for (const n of [1, 2]) {
        const [p, o] = slot(n);
        expect((await anna.peer.sendTo(B.pubKey, p, { ...SEND, ...o })).held).toBe(true);
      }
      expect(anna.heldFor(B.pubKey), 'one slot held: the newer replaced the older').toBe(1);
      bram = await bramArrives();
      const r = await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'mine' }, { ...SEND, firstSendTimeoutMs: 1500 });
      expect(r.delivered, JSON.stringify(r)).toBe(true);
      tx.release();
      await until(() => got.includes('slot-2') && anna.heldFor(B.pubKey) === 0, { timeout: 3000 });
      expect(got, 'the newer slot went, the older never').toEqual(['mine', 'slot-2']);
    } finally {
      tx.release();
      await anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('a slot sent while an older one is held replaces it: the older is never sent, not even after the newer', async () => {
    const { anna, tx, B, SEND, got, bramArrives } = await setUp();
    let bram = null;
    try {
      tx.release();   // nothing parked here: the order of arrival is the point
      const [p1, o] = slot(1);
      expect((await anna.peer.sendTo(B.pubKey, p1, { ...SEND, ...o })).held).toBe(true);
      bram = await bramArrives();
      const [p2] = slot(2);
      await anna.peer.sendTo(B.pubKey, p2, { ...SEND, ...o, firstSendTimeoutMs: 1500 });
      await until(() => got.includes('slot-2') && anna.heldFor(B.pubKey) === 0, { timeout: 3000 });
      await new Promise((r) => { setTimeout(r, 400); });
      expect(got, 'the replaced slot does not arrive after its replacement').toEqual(['slot-2']);
      expect(anna.heldFor(B.pubKey)).toBe(0);
    } finally {
      await anna.shutdown(); await bram?.shutdown();
    }
  }, 30_000);

  it('a burst of slots to a silent address joins the hold: one attempt, one failure, not written off', async () => {
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0 });
    const tx = new SilentTo(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const SEND = { firstSendTimeoutMs: 400, retryDelays: [], guarantee: 'hold-forward' };
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'hi' }, SEND)).delivered, 'seen alive first').toBe(true);
      await bram.shutdown();
      tx.silentTo = B.pubKey;
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'req', msgId: 'a' }, { ...SEND, holdKey: 'a' })).held).toBe(true);
      const burst = await Promise.all(['b', 'c', 'd'].map((k) => anna.peer.sendTo(B.pubKey, { subtype: 'req', msgId: k }, { ...SEND, holdKey: k })));
      expect(burst.map((r) => (r.held ? 'held' : r.reason)), 'each joins the hold behind the slot that met silence').toEqual(['held', 'held', 'held']);
      expect(anna.holdStats().givenUpOn, 'the address is not written off by one start').toBe(0);
      expect(anna.heldFor(B.pubKey)).toBe(4);
    } finally {
      await anna.shutdown(); await bram.shutdown();
    }
  }, 30_000);
});
