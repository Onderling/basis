/**
 * THE HOLD IS FLUSHED PER ADDRESS OF OURS. What is held for a peer is spoken as one of our addresses (the default one, a
 * circle address, a persona's), and a member's door judges each of them by itself: it can refuse one in silence and
 * admit the next. So each is flushed by itself, side by side, and "the address did not answer" is a finding about the
 * one that was tried, never about what another address of ours holds for the same peer.
 *
 * The cases here are the ones where treating the peer's hold as ONE queue went wrong: a send held untried because a
 * message as another address met silence, a rotation stuck behind such a message at the head, a presence signal lost
 * because a send was flushing its own address, a message that was on the wire missing from the stored outbox, and a
 * send that left before the previous run's outbox was read. (The order itself: sendNeverOvertakesHold.test.js.)
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity, InternalBus, InternalTransport, circleIdentity, deriveCircleAddress, allowSender, refuseSender } from '@onderling/core';
import nacl from 'tweetnacl';
import { createSecureAgent } from '../src/createSecureAgent.js';
import { fakeNknNetwork } from './helpers/fakeNknNetwork.js';

/** A transport whose next put waits until it is released: a send that is on the wire for as long as the test says. */
class OneHeldBack extends InternalTransport {
  constructor(bus, addr) { super(bus, addr); this.gate = null; this.parked = 0; }
  holdNext() { let open; this.gate = new Promise((r) => { open = r; }); this.gate.open = open; }
  release() { this.held?.open(); this.held = null; }
  async _put(to, env) {
    if (this.gate) { this.held = this.gate; this.gate = null; this.parked += 1; await this.held; }
    return super._put(to, env);
  }
}
/** A mesh (BLE-like): reachable, but it cannot carry per-circle addresses. */
class MeshTransport extends InternalTransport {
  get supportsAliases() { return false; }
}
async function until(pred, { timeout = 5000, step = 20 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const v = pred(); if (v) return v; await new Promise((r) => { setTimeout(r, step); }); }
  return pred();
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const SEND = { firstSendTimeoutMs: 300, retryDelays: [], guarantee: 'hold-forward' };
const URI = 'mem://secure-agent/outbox.json';
const aStore = () => {
  const store = { map: new Map(), slow: 0 };
  store.read = async (uri) => { if (store.slow) await wait(store.slow); return store.map.has(uri) ? store.map.get(uri) : null; };
  store.write = async (uri, body) => { store.map.set(uri, String(body)); };
  store.heldFor = (addr) => (JSON.parse(store.map.get(URI) ?? '{"peers":[]}').peers.find(([a]) => a === addr)?.[1] ?? []).map(([, e]) => e.payload?.msgId);
  return store;
};
/** A circle address of `agent`'s, with its identity, open on `tx`. */
async function aCircleAddress(agent, tx, circle, { register = true } = {}) {
  const seed = new Uint8Array(nacl.randomBytes(32));
  const id = await circleIdentity(seed, circle, new VaultMemory());
  const address = deriveCircleAddress(seed, circle);
  if (register) agent.registerSelfIdentity(address, id);
  await tx.addAddress(address);
  return { address, key: id.pubKey, id };
}

describe('silence that met one address of ours says nothing about another', () => {
  /** Anna holds r1 (as an address Bram's door refuses) and a1 (as one it admits) for Bram's circle address. */
  async function twoAddressesOneRefused() {
    const CIRCLE = 'circle-oosterpoort';
    const bus = new InternalBus();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, youngAddressWindowMs: 1, notYetAttemptIntervalMs: 0 });
    const bram = await createSecureAgent({ vault: new VaultMemory(), onPeerMessage: (m) => received.push(m.payload?.msgId), warnOnInsecure: false });
    const annaTx = new InternalTransport(bus, anna.identity.pubKey);
    const bramTx = new InternalTransport(bus, bram.identity.pubKey);
    await anna.addSecureTransport('relay', annaTx);
    await bram.addSecureTransport('relay', bramTx);
    const refused = await aCircleAddress(anna, annaTx, CIRCLE);
    const admitted = await aCircleAddress(anna, annaTx, CIRCLE);
    const bramThere = await aCircleAddress(bram, bramTx, CIRCLE);
    const door = { open: false };
    bram.registerPeerAddress(admitted.address, anna.identity.pubKey, { signingKey: admitted.key });
    bram.setSenderAuthorizer(({ senderKey, ownAddress }) => {
      if (!ownAddress) return allowSender('out-of-circle');
      return door.open && senderKey === admitted.key ? allowSender('on-the-roster') : refuseSender('not-on-this-roster');
    });
    const ask = (from, msgId) => anna.peer.sendTo(bramThere.address, { subtype: 'ask', msgId }, { firstSendTimeoutMs: 400, retryDelays: [], sendAs: from.address, guarantee: 'hold-forward' });
    expect((await ask(refused, 'r1')).held).toBe(true);
    expect((await ask(admitted, 'a1')).held).toBe(true);
    door.open = true;   // from here Bram admits the second address; the first stays refused, in silence
    return { anna, bram, received, refused, admitted, ask, B: bramThere.address };
  }

  it('a flush goes on with what another address of ours holds behind a message that met silence', async () => {
    const { anna, bram, received } = await twoAddressesOneRefused();
    try {
      await anna.flushHeld();   // r1 is the oldest: the flush must not end with it
      expect(await until(() => received.includes('a1'), { timeout: 2000 }), 'a1 stayed held behind a message spoken as another address').toBe(true);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);

  it('a send asked while such a flush is under way is tried, and arrives after what was held as its own address', async () => {
    const { anna, bram, received, admitted, ask } = await twoAddressesOneRefused();
    try {
      const flush = anna.flushHeld();
      const a2 = await ask(admitted, 'a2');   // r1 is meeting silence meanwhile: not this send's concern
      await flush;
      expect(a2, 'held untried because of the silence another address met').toMatchObject({ delivered: true, held: false });
      expect(await until(() => received.includes('a2'), { timeout: 2000 })).toBe(true);
      // r1 never arrives: Bram's door refuses the address it is said as. It is not asserted to stay HELD, and it does
      // not: once Bram's key is known (he answered a1), r1 goes on the wire and leaves the hold as sent. The sender
      // cannot tell. "Answered" cannot be counted per address of ours, because the answer to a hello said as an
      // address of ours is handed to whichever device of this person holds that address (createSecureAgent.js, the
      // handshake's `peerKeyKnown`).
      expect(received).toEqual(['a1', 'a2']);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('silence that met one address of ours, while the peer answered another, is no failure of the peer', () => {
  /** A transport on which what is said as one address of ours does not go out (after a moment), while the rest does. */
  class OneAddressCannotLeave extends InternalTransport {
    constructor(bus, addr) { super(bus, addr); this.stuck = new Set(); }
    async _put(to, env) {
      if (this.stuck.has(env?._from)) { await wait(250); throw new Error('no path for this address of ours'); }
      return super._put(to, env);
    }
  }
  it('a send that waited for such a flush is held, and the peer is not written off', async () => {
    const bus = new InternalBus();
    const received = [];
    // one failure writes an address off here, so a single wrong count shows
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, youngAddressWindowMs: 1, notYetAttemptIntervalMs: 0, holdMaxDeliveryFailures: 1 });
    const bram = await createSecureAgent({ vault: new VaultMemory(), onPeerMessage: (m) => received.push(m.payload?.msgId), warnOnInsecure: false });
    const tx = new OneAddressCannotLeave(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    await bram.addSecureTransport('relay', new InternalTransport(bus, bram.identity.pubKey));
    const silent = await aCircleAddress(anna, tx, 'circle-oosterpoort');
    const answered = await aCircleAddress(anna, tx, 'circle-oosterpoort');
    const B = bram.identity.pubKey;
    const ask = (from, msgId) => anna.peer.sendTo(B, { subtype: 'ask', msgId }, { firstSendTimeoutMs: 1000, retryDelays: [], sendAs: from.address, guarantee: 'hold-forward' });
    try {
      tx.stuck = new Set([silent.address, answered.address]);
      expect((await ask(silent, 's1')).held).toBe(true);
      expect((await ask(answered, 'a1')).held).toBe(true);
      tx.stuck = new Set([silent.address]);   // from here what is said as the second address goes out
      const flush = anna.flushHeld();         // a1 is answered; s1 meets silence
      const s2 = await ask(silent, 's2');     // waits for the flush of its own address, which ends unanswered
      await flush;
      expect(received).toEqual(['a1']);
      expect(s2, 'counted as a failure of Bram, who answered a1 in the same flush').toMatchObject({ held: true, delivered: false });
      expect(anna.holdStats().givenUpOn).toBe(0);
      expect(await ask(answered, 'a2'), 'Bram was written off').toMatchObject({ delivered: true, held: false });
      expect(await until(() => received.includes('a2'), { timeout: 2000 })).toBe(true);
      expect(anna.heldFor(B), 's1 and s2 stay held').toBe(2);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('a peer written off for its silence to one address of ours, while a message as another is still in the transport', () => {
  /** What is said as an address in `stuck` does not go out; the next `toPark` messages (not hellos) wait in the transport. */
  class StuckAndHeldBack extends InternalTransport {
    constructor(bus, addr) { super(bus, addr); this.stuck = new Set(); this.toPark = 0; this.parked = []; }
    releaseAll() { for (const open of this.parked.splice(0)) open(); }
    async _put(to, env) {
      if (this.stuck.has(env?._from)) { await wait(100); throw new Error('no path for this address of ours'); }
      if (env?._p !== 'HI' && this.toPark > 0) { this.toPark -= 1; await new Promise((open) => { this.parked.push(open); }); }
      return super._put(to, env);
    }
  }
  it('that message is not dropped with the rest: it stays held, and is reported as sent when its put settles', async () => {
    const bus = new InternalBus();
    const received = [];
    const sent = [];
    const dropped = [];
    const anna = await createSecureAgent({
      vault: new VaultMemory(), warnOnInsecure: false, youngAddressWindowMs: 1, notYetAttemptIntervalMs: 0, holdMaxDeliveryFailures: 3, flushPutWaitMs: 300,
      onHeldSent: ({ msgId }) => sent.push(msgId), onHoldDropped: ({ msgId, reason }) => dropped.push(`${msgId}:${reason}`),
    });
    const bram = await createSecureAgent({ vault: new VaultMemory(), onPeerMessage: (m) => received.push(m.payload?.msgId), warnOnInsecure: false });
    const tx = new StuckAndHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    await bram.addSecureTransport('relay', new InternalTransport(bus, bram.identity.pubKey));
    const silent = await aCircleAddress(anna, tx, 'circle-oosterpoort');
    const B = bram.identity.pubKey;
    const ask = (msgId, sendAs = null) => anna.peer.sendTo(B, { subtype: 'ask', msgId }, { firstSendTimeoutMs: 1000, retryDelays: [], guarantee: 'hold-forward', ...(sendAs ? { sendAs } : {}) });
    try {
      expect(await ask('m0'), 'Bram answers once: from here his silence counts').toMatchObject({ delivered: true });
      tx.stuck = new Set([anna.identity.pubKey, silent.address]);
      expect((await ask('m1')).held, 'failure 1 of 3').toBe(true);
      expect((await ask('s1', silent.address)).held, 'failure 2 of 3').toBe(true);
      tx.stuck = new Set([silent.address]);
      tx.toPark = 1;
      await anna.flushHeld();   // m1 waits in the transport past the flush's wait; s1 meets silence: failure 3 of 3
      expect(anna.holdStats().givenUpOn, 'Bram was not written off: this case tests nothing').toBe(1);
      expect(dropped, 'a message that can still be delivered was reported as dropped').toEqual(['s1:peer-unreachable']);
      expect(anna.heldFor(B)).toBe(1);
      tx.releaseAll();
      expect(await until(() => received.includes('m1'), { timeout: 2000 })).toBe(true);
      expect(await until(() => anna.heldFor(B) === 0, { timeout: 2000 })).toBe(true);
      expect(sent).toEqual(['m1']);
      expect(dropped).toEqual(['s1:peer-unreachable']);
    } finally { tx.releaseAll(); await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('what is held as another address of ours, or on its own terms, keeps no send back', () => {
  it('a send as the default address is tried at once, whatever is held as a circle address', async () => {
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, youngAddressWindowMs: 1 });
    const tx = new OneHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const mine = await aCircleAddress(anna, tx, 'circle-oosterpoort');
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    let bram = null;
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'c1' }, { ...SEND, sendAs: mine.address })).held).toBe(true);
      bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      tx.holdNext();   // the send's own first put waits: nothing of Bram's has come in yet, so nothing else flushes
      const sent = anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'd1' }, { ...SEND, firstSendTimeoutMs: 1500 });
      await until(() => tx.parked > 0);
      expect(anna.heldFor(B.pubKey), 'the send took up what another address of ours holds').toBe(1);
      expect(order).toEqual([]);
      tx.release();
      expect(await sent).toMatchObject({ delivered: true, held: false });
      expect(await until(() => order.includes('d1'))).toBe(true);
    } finally { await anna.shutdown(); await bram?.shutdown(); }
  }, 30_000);

  it('a message held because its scope allows no route keeps no send back, and stays held', async () => {
    const bus = new InternalBus();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0 });
    const bram = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, onPeerMessage: (m) => received.push(m.payload?.msgId) });
    await anna.addSecureTransport('ble', new MeshTransport(bus, anna.identity.pubKey));
    await bram.addSecureTransport('ble', new MeshTransport(bus, bram.identity.pubKey));
    const B = bram.identity.pubKey;
    try {
      const s1 = await anna.peer.sendTo(B, { subtype: 'circle', msgId: 's1' }, { ...SEND, scope: { points: [], requireAliasCapable: true } });
      expect(s1).toMatchObject({ held: true, reason: 'no-eligible-route' });
      const r = await anna.peer.sendTo(B, { subtype: 'note', msgId: 'd1' }, { ...SEND, firstSendTimeoutMs: 1500 });
      expect(r, 'held behind a message only a change of its own terms can release').toMatchObject({ delivered: true, held: false });
      expect(await until(() => received.includes('d1'))).toBe(true);
      expect(received).toEqual(['d1']);
      expect(anna.heldFor(B)).toBe(1);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);

  it('a message held because its address of ours has no identity yet survives a flush, and goes once the identity is there', async () => {
    const bus = new InternalBus();
    const dropped = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, youngAddressWindowMs: 1, onHoldDropped: (d) => dropped.push(d) });
    const tx = new InternalTransport(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    try {
      const mine = await aCircleAddress(anna, tx, 'circle-oosterpoort', { register: false });
      const r = await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'u1' }, { ...SEND, firstSendTimeoutMs: 1500, sendAs: mine.address });
      expect(r).toMatchObject({ held: true, reason: 'send-as-unregistered' });
      await anna.flushHeld();
      await wait(100);
      expect(anna.heldFor(B.pubKey), 'dropped by the flush, and nobody was told').toBe(1);
      expect(dropped).toEqual([]);
      expect(order, 'it left as some other address of ours').toEqual([]);
      anna.registerSelfIdentity(mine.address, mine.id);
      await anna.flushHeld();
      expect(await until(() => order.includes('u1')), 'held for good: the identity is there now').toBe(true);
      expect(anna.heldFor(B.pubKey)).toBe(0);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('a flush asked while a send is flushing its own address', () => {
  it('a presence signal still flushes what is held as another address of ours', async () => {
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, youngAddressWindowMs: 1 });
    const tx = new OneHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const mine = await aCircleAddress(anna, tx, 'circle-oosterpoort');
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    let bram = null;
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'm1' }, SEND)).held).toBe(true);
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'c1' }, { ...SEND, sendAs: mine.address })).held).toBe(true);
      bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      tx.holdNext();
      const later = anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'later' }, { ...SEND, firstSendTimeoutMs: 1500 });   // sends m1 first: on the wire, held back
      await until(() => tx.parked > 0);
      await anna.presenceSignal(B.pubKey);   // Bram is there: the one event that flushes c1
      tx.release();
      expect(await later).toMatchObject({ delivered: true });
      await until(() => order.length >= 3, { timeout: 1500 });
      expect(anna.heldFor(B.pubKey), 'the presence signal was lost: c1 stays held until the next one').toBe(0);
      expect(order.filter((id) => id !== 'c1'), 'the default address keeps its order').toEqual(['m1', 'later']);
      expect(order).toContain('c1');
    } finally { await anna.shutdown(); await bram?.shutdown(); }
  }, 30_000);
});

describe('a flush that has ended is not the flush under way', () => {
  // The turn in which a flush of one address of ours ends: it has decided nothing is left, and is still listed as under
  // way for one more step. What is held in that step was taken for "being flushed" by the next flush (nothing sent) or
  // by a send (which then went ahead of it). The step is entered here the one way a test can: from the report of the
  // last message sent, with the address of ours forgotten and registered again so that a send is held at once.
  it('a message held in the very turn a flush ended is sent by the flush asked right after it', async () => {
    const bus = new InternalBus();
    let inTheTurnItEnds = null;
    const anna = await createSecureAgent({
      vault: new VaultMemory(), warnOnInsecure: false, notYetAttemptIntervalMs: 0, youngAddressWindowMs: 1,
      onHeldSent: ({ msgId }) => { if (msgId === 'c1') queueMicrotask(() => inTheTurnItEnds?.()); },
    });
    const tx = new InternalTransport(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const mine = await aCircleAddress(anna, tx, 'circle-oosterpoort');
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    let bram = null;
    const AS = { ...SEND, firstSendTimeoutMs: 1500, sendAs: mine.address };
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'c1' }, AS)).held).toBe(true);
      bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      let after = null;
      inTheTurnItEnds = () => {
        anna.forgetSelfIdentity(mine.address);
        anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'c2' }, AS);   // no identity for its address: held at once
        anna.registerSelfIdentity(mine.address, mine.id);
        tx.addAddress(mine.address);
        after = anna.flushHeld();                                           // asked in the same turn
      };
      await anna.flushHeld();
      expect(after, 'the turn the flush ended in was not reached').not.toBe(null);
      expect(await after, 'c2 was taken for part of the flush that had ended').toEqual({ flushed: 1 });
      expect(await until(() => order.includes('c2'), { timeout: 1500 })).toBe(true);
      expect(order.filter((id) => id === 'c1' || id === 'c2')).toEqual(['c1', 'c2']);
    } finally { await anna.shutdown(); await bram?.shutdown(); }
  }, 30_000);
});

describe('what is on the wire is still held', () => {
  it('the stored outbox keeps a message while a flush is sending it: a process killed then has lost nothing', async () => {
    const store = aStore();
    const bus = new InternalBus();
    const anna = await createSecureAgent({ vault: new VaultMemory(), holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 0 });
    const tx = new OneHeldBack(bus, anna.identity.pubKey);
    await anna.addSecureTransport('relay', tx);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const C = await AgentIdentity.generate(new VaultMemory());
    const order = [];
    let bram = null;
    try {
      expect((await anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'm1' }, SEND)).held).toBe(true);
      await anna.outboxFlushed();
      expect(store.heldFor(B.pubKey)).toEqual(['m1']);
      bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
      await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
      tx.holdNext();
      const later = anna.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'later' }, { ...SEND, firstSendTimeoutMs: 1500 });   // m1 is on the wire, held back
      await until(() => tx.parked > 0);
      expect((await anna.peer.sendTo(C.pubKey, { subtype: 'note', msgId: 'for-c' }, SEND)).held).toBe(true);                   // any other hold writes the outbox
      await anna.outboxFlushed();
      expect(store.heldFor(B.pubKey), 'told "held", not delivered, and not in the stored outbox').toContain('m1');
      expect(anna.heldFor(B.pubKey), 'one on the wire is still held').toBe(1);
      tx.release();
      expect(await later).toMatchObject({ delivered: true });
      await anna.outboxFlushed();
      expect(store.heldFor(B.pubKey), 'sent: gone from the stored outbox too').toEqual([]);
      expect(order).toEqual(['m1', 'later']);
    } finally { await anna.shutdown(); await bram?.shutdown(); }
  }, 30_000);
});

describe('what the previous run still held is read before a send goes', () => {
  it('a send made before the stored outbox is read does not leave ahead of what that outbox holds', async () => {
    const store = aStore();
    const bus = new InternalBus();
    const aVault = new VaultMemory();
    const identity = await AgentIdentity.generate(aVault);
    const bVault = new VaultMemory();
    const B = await AgentIdentity.generate(bVault);
    const order = [];
    const run = async () => {
      const a = await createSecureAgent({ vault: aVault, holdStore: store, holdStoreUri: URI, warnOnInsecure: false, notYetAttemptIntervalMs: 60_000 });
      await a.addSecureTransport('relay', new InternalTransport(bus, identity.pubKey));
      return a;
    };
    const before = await run();
    expect((await before.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'before-the-restart' }, SEND)).held).toBe(true);
    await before.outboxFlushed();
    await before.shutdown();
    const bram = await createSecureAgent({ vault: bVault, warnOnInsecure: false, onPeerMessage: (m) => order.push(m?.payload?.msgId) });
    await bram.addSecureTransport('relay', new InternalTransport(bus, B.pubKey));
    store.slow = 400;   // the stored outbox is read late
    const after = await run();
    try {
      await after.peer.sendTo(B.pubKey, { subtype: 'note', msgId: 'after-the-restart' }, { ...SEND, firstSendTimeoutMs: 1500 });
      await after.outboxRestored();
      await after.flushHeld();
      await until(() => order.length >= 2, { timeout: 3000 });
      expect(order).toEqual(['before-the-restart', 'after-the-restart']);
    } finally { await after.shutdown(); await bram.shutdown(); }
  }, 30_000);
});

describe('a send as a persona', () => {
  it('goes after what is held for the address as that persona', async () => {
    const lib = fakeNknNetwork();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, notYetAttemptIntervalMs: 0 });
    const bram = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, onPeerMessage: (m) => received.push(m.payload?.msgId) });
    const pa = await AgentIdentity.generate(new VaultMemory());
    const pb = await AgentIdentity.generate(new VaultMemory());
    const bramSeed = new Uint8Array(32).fill(7);
    const bramAt = `nkn.${Buffer.from(bramSeed).toString('hex').slice(0, 12)}`;   // where Bram's persona will be (the fake network's rule)
    const AS = { ...SEND, firstSendTimeoutMs: 400, sendAs: pa.pubKey };
    try {
      anna.registerSelfIdentity(pa.pubKey, pa, { owner: pa.pubKey });
      await anna.peer.personas.add(pa, { seed: new Uint8Array(32).fill(5) });
      expect((await anna.peer.sendTo(bramAt, { subtype: 'note', msgId: 'p1' }, AS)).held, 'nobody at the address yet').toBe(true);
      bram.registerSelfIdentity(pb.pubKey, pb, { owner: pb.pubKey });
      expect((await bram.peer.personas.add(pb, { seed: bramSeed })).address).toBe(bramAt);
      const p2 = await anna.peer.sendTo(bramAt, { subtype: 'note', msgId: 'p2' }, { ...AS, firstSendTimeoutMs: 2000 });
      expect(p2).toMatchObject({ delivered: true });
      await until(() => received.length >= 2, { timeout: 2000 });
      expect(received).toEqual(['p1', 'p2']);
      expect(anna.heldFor(bramAt)).toBe(0);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 30_000);
});
