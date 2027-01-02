/**
 * THE HOLD WAITS FOR NOTHING FOR EVER. A send never goes ahead of what is held, so it waits for two things: the reading
 * of the outbox a previous run left, and a flush of what is held that is under way. Neither had a bound: a store whose
 * read never answers kept every send of the run waiting, and a transport whose put never settles kept every later send
 * to that peer (as that address of ours) waiting behind the flush. Both waits are bounded by a declared limit; past it
 * the agent says so and goes on:
 *   - the outbox: sends go without it. It is never written over unread, and what it holds joins the hold, in its own
 *     place, when the read does come.
 *   - the flush: the message on the wire stays held and the flush ends as one the address did not answer, so a send
 *     joins the hold behind it. The attempt is kept: a later flush waits for that same attempt and starts no second
 *     one beside it, so a send that is only slow (a large message in chunks) is still sent once. When the put settles
 *     after all, the message leaves the hold then.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity, InternalBus, InternalTransport } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';

afterEach(() => { vi.restoreAllMocks(); });

/** A transport whose next put waits until it is released (for ever, when the test never releases it). */
class OneHeldBack extends InternalTransport {
  constructor(bus, addr) { super(bus, addr); this.gate = null; this.parked = 0; }
  holdNext() { let open; this.gate = new Promise((r) => { open = r; }); this.gate.open = open; }
  release() { this.held?.open(); this.held = null; }
  async _put(to, env) {
    if (this.gate) { this.held = this.gate; this.gate = null; this.parked += 1; await this.held; }
    return super._put(to, env);
  }
}
/** A transport whose next `toPark` messages (not hellos) wait in it until `releaseAll()`. `puts` counts the messages put. */
class MessagesHeldBack extends InternalTransport {
  constructor(bus, addr) { super(bus, addr); this.toPark = 0; this.parked = []; this.puts = 0; }
  releaseAll() { for (const open of this.parked.splice(0)) open(); }
  async _put(to, env) {
    if (env?._p !== 'HI') {
      this.puts += 1;
      if (this.toPark > 0) { this.toPark -= 1; await new Promise((open) => { this.parked.push(open); }); }
    }
    return super._put(to, env);
  }
}
async function until(pred, { timeout = 5000, step = 20 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const v = pred(); if (v) return v; await new Promise((r) => { setTimeout(r, step); }); }
  return pred();
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** `p`, or the word 'still waiting' when it has not settled after `ms`. */
const orStillWaiting = (p, ms) => Promise.race([p, wait(ms).then(() => 'still waiting')]);
const SEND = { firstSendTimeoutMs: 300, retryDelays: [], guarantee: 'hold-forward' };
const URI = 'mem://secure-agent/outbox.json';
const aStore = () => {
  const store = { map: new Map(), slow: 0, never: false, writes: 0 };
  store.read = async (uri) => {
    if (store.never) await new Promise(() => {});
    if (store.slow) await wait(store.slow);
    return store.map.has(uri) ? store.map.get(uri) : null;
  };
  store.write = async (uri, body) => { store.writes += 1; store.map.set(uri, String(body)); };
  store.heldFor = (addr) => (JSON.parse(store.map.get(URI) ?? '{"peers":[]}').peers.find(([a]) => a === addr)?.[1] ?? []).map(([, e]) => e.payload?.msgId);
  return store;
};
const warnings = () => {
  const lines = [];
  vi.spyOn(console, 'warn').mockImplementation((...a) => { lines.push(a.map(String).join(' ')); });
  return lines;
};

describe('the reading of the stored outbox is waited for, for a bounded time', () => {
  it('a store whose read never answers: a send goes once the wait is over, the agent says so once, and nothing is written over the unread outbox', async () => {
    const store = aStore();
    store.never = true;
    store.map.set(URI, 'what the previous run left');
    const warned = warnings();
    const bus = new InternalBus();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 0, outboxRestoreWaitMs: 300 });
    const bram = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, onPeerMessage: (m) => received.push(m?.payload?.msgId) });
    await anna.addSecureTransport('relay', new InternalTransport(bus, anna.identity.pubKey));
    await bram.addSecureTransport('relay', new InternalTransport(bus, bram.identity.pubKey));
    const C = await AgentIdentity.generate(new VaultMemory());
    try {
      const first = await orStillWaiting(anna.peer.sendTo(bram.identity.pubKey, { subtype: 'note', msgId: 'm1' }, { ...SEND, firstSendTimeoutMs: 1500 }), 3000);
      expect(first, 'the send waits for a read that never comes').toMatchObject({ delivered: true, held: false });
      expect(await orStillWaiting(anna.peer.sendTo(bram.identity.pubKey, { subtype: 'note', msgId: 'm2' }, { ...SEND, firstSendTimeoutMs: 1500 }), 200), 'a later send waited again').toMatchObject({ delivered: true });
      expect((await orStillWaiting(anna.peer.sendTo(C.pubKey, { subtype: 'note', msgId: 'for-c' }, SEND), 3000)).held).toBe(true);
      expect(await orStillWaiting(anna.flushHeld(), 3000), 'a flush waits for the read').not.toBe('still waiting');
      expect(await until(() => received.length >= 2)).toBe(true);
      expect(received).toEqual(['m1', 'm2']);
      expect(warned.filter((l) => /stored outbox was not read within 300 ms/.test(l)), 'said once').toHaveLength(1);
      await wait(50);
      expect(store.writes, 'written over an outbox that was never read').toBe(0);
      expect(store.map.get(URI)).toBe('what the previous run left');
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);

  it('a read that comes after the wait: what the previous run held joins the hold ahead of what this run held since', async () => {
    const store = aStore();
    const bus = new InternalBus();
    const aVault = new VaultMemory();
    const identity = await AgentIdentity.generate(aVault);
    const C = await AgentIdentity.generate(new VaultMemory());
    const run = async (more = {}) => {
      const a = await createSecureAgent({ vault: aVault, holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 0, ...more });
      await a.addSecureTransport('relay', new InternalTransport(bus, identity.pubKey));
      return a;
    };
    const before = await run();
    expect((await before.peer.sendTo(C.pubKey, { subtype: 'note', msgId: 'before-the-restart' }, SEND)).held).toBe(true);
    await before.outboxFlushed();
    await before.shutdown();
    warnings();
    store.slow = 900;   // read after the wait is over
    const after = await run({ outboxRestoreWaitMs: 150 });
    try {
      const started = Date.now();
      expect((await after.peer.sendTo(C.pubKey, { subtype: 'note', msgId: 'after-the-restart' }, SEND)).held).toBe(true);
      expect(Date.now() - started, 'the send waited for the whole read').toBeLessThan(850);
      expect(after.heldFor(C.pubKey)).toBe(1);
      expect(await after.outboxRestored()).toBe(1);
      await after.outboxFlushed();
      expect(store.heldFor(C.pubKey), 'the stored outbox lost a message, or their order').toEqual(['before-the-restart', 'after-the-restart']);
    } finally { await after.shutdown(); }
  }, 30_000);
});

describe('the bounded wait for the stored outbox, at its edges', () => {
  it('a send that is waiting for the outbox when the agent stops does not wait for ever', async () => {
    const store = aStore();
    store.never = true;
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 0, outboxRestoreWaitMs: 5000 });
    await anna.addSecureTransport('relay', new InternalTransport(bus, anna.identity.pubKey));
    const B = await AgentIdentity.generate(new VaultMemory());
    const ended = (p) => p.then(() => 'ended', () => 'ended');
    const send = ended(anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'asked-before-the-stop' }, SEND));   // waits for the outbox
    await wait(100);
    expect(await orStillWaiting(ended(anna.shutdown()), 3000)).toBe('ended');
    expect(await orStillWaiting(send, 3000), 'the stop took the timer away and left the send waiting').toBe('ended');
  }, 30_000);

  it('a read that comes after the wait does not bring back "written off" for an address that answered in this run', async () => {
    const store = aStore();
    const bus = new InternalBus();
    const aVault = new VaultMemory();
    const identity = await AgentIdentity.generate(aVault);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const received = [];
    const run = async (more = {}) => {
      // one failure writes an address off here
      const a = await createSecureAgent({ vault: aVault, holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 0, holdMaxDeliveryFailures: 1, ...more });
      await a.addSecureTransport('relay', new InternalTransport(bus, identity.pubKey));
      return a;
    };
    const before = await run();
    await before.presenceSignal(B.pubKey);   // seen alive once, then gone: the next failure counts
    expect(await before.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'lost' }, SEND)).toMatchObject({ held: false, reason: 'peer-unreachable' });
    await before.outboxFlushed();
    expect(JSON.parse(store.map.get(URI)).dead, 'the previous run stored no verdict: this case tests nothing').toHaveLength(1);
    await before.shutdown();
    warnings();
    store.slow = 1200;   // read after the wait is over
    const after = await run({ outboxRestoreWaitMs: 150 });
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => received.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    try {
      expect(await after.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'in-the-gap' }, { ...SEND, firstSendTimeoutMs: 1500 })).toMatchObject({ delivered: true });
      await after.outboxRestored();
      const later = await after.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'after-the-read' }, { ...SEND, firstSendTimeoutMs: 1500 });
      expect(later, 'refused as written off, by a verdict older than the answer of this run').toMatchObject({ delivered: true });
      expect(after.holdStats().givenUpOn).toBe(0);
      expect(await until(() => received.length >= 2)).toBe(true);
      expect(received).toEqual(['in-the-gap', 'after-the-read']);
      await after.outboxFlushed();
      expect(JSON.parse(store.map.get(URI)).dead, 'the stored verdict outlived the answer').toEqual([]);
    } finally { await after.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('a flush whose put never settles is waited for, for a bounded time', () => {
  async function aPutThatNeverSettles() {
    const bus = new InternalBus();
    const sent = [];
    const anna = await createSecureAgent({
      vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, flushPutWaitMs: 400,
      onHeldSent: ({ msgId }) => sent.push(msgId),
    });
    const tx = new OneHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'm1' }, SEND)).held).toBe(true);
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    tx.holdNext();   // the next put (the flush's first) never settles, until the test releases it
    return { anna, bram, tx, B: B.pubKey, order, sent };
  }

  it('the flush ends, the message stays held, the agent says so, and a send joins the hold behind it', async () => {
    const { anna, bram, tx, B, order, sent } = await aPutThatNeverSettles();
    const warned = warnings();
    try {
      const flush = await orStillWaiting(anna.flushHeld(), 3000);
      expect(flush, 'the flush waits for a put that never settles').toEqual({ flushed: 0 });
      expect(tx.parked).toBe(1);
      expect(anna.heldFor(B), 'the message on the wire left the hold').toBe(1);
      expect(sent).toEqual([]);
      expect(warned.filter((l) => /did not settle within 400 ms/.test(l))).toHaveLength(1);
      const later = await orStillWaiting(anna.peer.sendTo(B, { subtype: 'note', msgId: 'later' }, { ...SEND, firstSendTimeoutMs: 1500 }), 3000);
      expect(later, 'a send waits behind the flush for ever').toMatchObject({ held: true, delivered: false });
      expect(anna.heldFor(B)).toBe(2);
      expect(order).toEqual([]);
    } finally { tx.release(); await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);

  it('the put settles after all: what was held goes in order, each message once', async () => {
    const { anna, bram, tx, B, order, sent } = await aPutThatNeverSettles();
    warnings();
    try {
      expect(await orStillWaiting(anna.flushHeld(), 3000)).toEqual({ flushed: 0 });
      expect((await anna.peer.sendTo(B, { subtype: 'note', msgId: 'later' }, { ...SEND, firstSendTimeoutMs: 1500 })).held).toBe(true);
      tx.release();   // Bram's answer to the hello is a presence signal: the hold is flushed
      expect(await until(() => order.includes('later'), { timeout: 3000 }), 'what was held never went').toBe(true);
      await wait(200);
      expect(order, 'the attempts the flushes stopped waiting for delivered m1 again').toEqual(['m1', 'later']);
      expect(sent).toEqual(['m1', 'later']);
      expect(anna.heldFor(B)).toBe(0);
    } finally { tx.release(); await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);

  it('a put that settles after the wait, with no flush since: the message leaves the hold then, and is reported as sent', async () => {
    // Held on its own terms (a scope no route here can carry), to a peer that has answered already: the flush that
    // sends it under new terms puts the message itself on the wire, and nothing comes back that would flush again.
    class HeldBackMesh extends OneHeldBack { get supportsAliases() { return false; } }
    class Mesh extends InternalTransport { get supportsAliases() { return false; } }
    const bus = new InternalBus();
    const sent = [];
    const order = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, flushPutWaitMs: 400, onHeldSent: ({ msgId }) => sent.push(msgId) });
    const bram = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
    const tx = new HeldBackMesh(bus, anna.identity.pubKey);
    await anna.addSecureTransport('ble', tx);
    await bram.addSecureTransport('ble', new Mesh(bus, bram.identity.pubKey));
    const B = bram.identity.pubKey;
    const warned = warnings();
    try {
      expect(await anna.peer.sendTo(B, { subtype: 'note', msgId: 'm0' }, { ...SEND, firstSendTimeoutMs: 1500 })).toMatchObject({ delivered: true });
      expect(await anna.peer.sendTo(B, { subtype: 'circle', msgId: 'm1' }, { ...SEND, scope: { points: [], requireAliasCapable: true } })).toMatchObject({ held: true, reason: 'no-eligible-route' });
      tx.holdNext();
      expect(await orStillWaiting(anna.flushHeld({ rescope: (o) => ({ ...o, scope: null }) }), 3000)).toEqual({ flushed: 0 });
      expect(tx.parked, 'the message was not put on the wire').toBe(1);
      expect(warned.filter((l) => /did not settle within 400 ms/.test(l))).toHaveLength(1);
      expect(anna.heldFor(B)).toBe(1);
      expect(sent).toEqual([]);
      tx.release();
      expect(await until(() => order.includes('m1'), { timeout: 2000 })).toBe(true);
      expect(await until(() => anna.heldFor(B) === 0, { timeout: 2000 }), 'sent, and still held: the next flush sends it again').toBe(true);
      expect(sent).toEqual(['m1']);
      expect(await anna.flushHeld()).toEqual({ flushed: 0 });
      expect(order).toEqual(['m0', 'm1']);
    } finally { tx.release(); await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
  it('a put that settles after the wait, with no flush since: what is held behind it goes then, without waiting for a later trigger', async () => {
    // As above, and a send joins the hold behind the stalled message. Nothing comes back from the peer once the put
    // settles, so no sign of life flushes the hold: the settling itself must send what waited behind it.
    class HeldBackMesh extends OneHeldBack { get supportsAliases() { return false; } }
    class Mesh extends InternalTransport { get supportsAliases() { return false; } }
    const bus = new InternalBus();
    const sent = [];
    const order = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, flushPutWaitMs: 400, onHeldSent: ({ msgId }) => sent.push(msgId) });
    const bram = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
    const tx = new HeldBackMesh(bus, anna.identity.pubKey);
    await anna.addSecureTransport('ble', tx);
    await bram.addSecureTransport('ble', new Mesh(bus, bram.identity.pubKey));
    const B = bram.identity.pubKey;
    warnings();
    try {
      expect(await anna.peer.sendTo(B, { subtype: 'note', msgId: 'm0' }, { ...SEND, firstSendTimeoutMs: 1500 })).toMatchObject({ delivered: true });
      expect(await anna.peer.sendTo(B, { subtype: 'circle', msgId: 'photo' }, { ...SEND, scope: { points: [], requireAliasCapable: true } })).toMatchObject({ held: true, reason: 'no-eligible-route' });
      tx.holdNext();
      expect(await orStillWaiting(anna.flushHeld({ rescope: (o) => ({ ...o, scope: null }) }), 3000)).toEqual({ flushed: 0 });
      expect(tx.parked, 'the message was not put on the wire').toBe(1);
      const caption = await orStillWaiting(anna.peer.sendTo(B, { subtype: 'note', msgId: 'caption' }, { ...SEND, firstSendTimeoutMs: 1500 }), 3000);
      expect(caption, 'the caption went ahead of the photo').toMatchObject({ held: true, delivered: false });
      expect(anna.heldFor(B)).toBe(2);
      tx.release();
      expect(await until(() => order.includes('caption'), { timeout: 2000 }), 'the caption stayed held after the photo went').toBe(true);
      expect(await until(() => anna.heldFor(B) === 0, { timeout: 2000 })).toBe(true);
      await wait(100);
      expect(order).toEqual(['m0', 'photo', 'caption']);
      expect(sent).toEqual(['photo', 'caption']);
    } finally { tx.release(); await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('an attempt the flush stopped waiting for is kept, not made again', () => {
  it('a message that is in the transport is not put there again by the flushes that follow, and arrives once', async () => {
    const bus = new InternalBus();
    const sent = [];
    const arrived = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, flushPutWaitMs: 200, onHeldSent: ({ msgId }) => sent.push(msgId) });
    const tx = new MessagesHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'm1' }, SEND)).held).toBe(true);
    // Bram keeps no record of what he took: every copy that reaches him is handed on
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => arrived.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    const warned = warnings();
    try {
      tx.toPark = 5;   // the transport stalls
      for (let i = 0; i < 3; i++) expect(await orStillWaiting(anna.flushHeld(), 3000)).toEqual({ flushed: 0 });
      expect(tx.puts, 'each flush put the message in the transport once more').toBe(1);
      expect(anna.heldFor(B.pubKey)).toBe(1);
      expect(warned.filter((l) => /did not settle within 200 ms/.test(l)), 'said once per attempt').toHaveLength(1);
      tx.releaseAll();   // the stall ends
      expect(await until(() => arrived.length > 0, { timeout: 2000 })).toBe(true);
      expect(await until(() => anna.heldFor(B.pubKey) === 0, { timeout: 2000 })).toBe(true);
      await wait(200);
      expect(arrived).toEqual(['m1']);
      expect(sent).toEqual(['m1']);
    } finally { tx.releaseAll(); await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);

  it('a send that takes longer than the wait (a large message in chunks, on a slow route) is sent once, and leaves the hold', async () => {
    class SlowChunks extends InternalTransport {
      constructor(bus, addr) { super(bus, addr); this.chunkPuts = 0; }
      get maxEnvelopeBytes() { return 12 * 1024; }
      async _put(to, env) { if (env?._p !== 'HI') { this.chunkPuts += 1; await wait(60); } return super._put(to, env); }
    }
    const bus = new InternalBus();
    const sent = [];
    const handed = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, flushPutWaitMs: 400, onHeldSent: ({ msgId }) => sent.push(msgId) });
    const tx = new SlowChunks(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const big = { subtype: 'note', msgId: 'big', body: 'x'.repeat(60 * 1024) };   // about 15 chunks: some 0.9 s on this route
    expect((await anna.peer.sendTo(B.pubKey, big, SEND)).held).toBe(true);
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => handed.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    warnings();
    try {
      // Bram is there and says something now and then: each sign of life flushes the hold
      const started = Date.now();
      while (Date.now() - started < 4000 && anna.heldFor(B.pubKey) > 0) { await anna.presenceSignal(B.pubKey); await wait(50); }
      expect(anna.heldFor(B.pubKey), 'every flush started the transfer again, and none was waited out').toBe(0);
      await wait(300);
      const oneTransfer = tx.chunkPuts;
      expect(handed).toEqual(['big']);
      expect(sent).toEqual(['big']);
      expect(oneTransfer, 'the transfer was started more than once').toBeLessThan(20);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});
