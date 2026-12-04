/**
 * A persona SPEAKS on its own NKN client too (decision 2026-12-03, "NKN per persona"): a send made as the persona leaves
 * on that persona's sockets only, and its NKN client is one of them while NKN is on for it. It comes after the persona's
 * relays (the router ranks relay above NKN: an NKN send cannot tell whether the address is on NKN), and never for a send
 * held to named relays.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';

// One fake NKN network: a client's address follows its seed (two clients on one seed share it), and a send reaches
// EVERY open client at the address, the sender's own included: what real NKN did in the probe of 2026-12-04.
function fakeNkn(made = []) {
  const seedTag = (s) => (typeof s === 'string' ? s : Buffer.from(s ?? []).toString('hex')).slice(0, 12);
  return {
    Client: function (opts) {
      const c = {
        opts, addr: opts?.seed ? `nkn.${seedTag(opts.seed)}` : `nkn.anon${made.length}`, closed: false, sent: [],
        handlers: { connect: [], message: [], error: [] },
        on(ev, cb) { (this.handlers[ev] ??= []).push(cb); },
        async send(to, payload) {
          this.sent.push({ to, payload });
          for (const d of made.filter((x) => x.addr === to && !x.closed)) {
            queueMicrotask(() => { for (const cb of d.handlers.message) cb({ src: c.addr, payload: Buffer.from(payload) }); });
          }
        },
        close() { this.closed = true; },
      };
      queueMicrotask(() => { for (const cb of c.handlers.connect) cb(); });
      made.push(c);
      return c;
    },
    made,
  };
}

const FAST = { firstSendTimeoutMs: 300, retryDelays: [] };

describe("a persona's send leaves on its own NKN client", () => {
  it('a persona with only an NKN client sends on it to a contact persona, arriving as itself; the route is named nkn', async () => {
    const lib = fakeNkn();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const bram = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, onPeerMessage: (m) => received.push(m) });
    const pa = await AgentIdentity.generate(new VaultMemory());
    const pb = await AgentIdentity.generate(new VaultMemory());
    try {
      expect(anna.registerSelfIdentity(pa.pubKey, pa, { owner: pa.pubKey })).toBe(true);
      expect(bram.registerSelfIdentity(pb.pubKey, pb, { owner: pb.pubKey })).toBe(true);
      await anna.peer.personas.add(pa, { seed: new Uint8Array(32).fill(5) });
      const { address: bramAt } = await bram.peer.personas.add(pb, { seed: new Uint8Array(32).fill(7) });
      const taken = [];
      const r = await anna.peer.sendTo(bramAt, { subtype: 'note', text: 'over nkn', msgId: 'm1' }, { ...FAST, firstSendTimeoutMs: 2000, sendAs: pa.pubKey, onRouteTaken: (k) => taken.push(k) }).catch((e) => ({ error: e?.message }));
      expect(r?.reason, JSON.stringify(r)).not.toBe('persona-no-connection');
      expect(lib.made[0].sent.length, 'it left on the persona client').toBeGreaterThan(0);
      expect(taken, JSON.stringify(r)).toContain('nkn');
      await new Promise((res) => setTimeout(res, 50));
      const got = received.find((m) => m.payload?.text === 'over nkn');
      expect(got, 'it arrived').toBeTruthy();
      expect(got.from).not.toBe(anna.identity.pubKey);
    } finally {
      await anna.shutdown(); await bram.shutdown();
    }
  }, 15_000);

  // THE ECHO. All of a persona's devices open ONE bare address, and NKN hands a send to every client there, the
  // sender's own included. A message this device SENT (its id known only from sending, never seen inbound) must not be
  // handed to its own app when it comes back: no second row, no unread mark, no notification, nothing fanned again
  // all start from that hand-over. The sibling device gets it, once.
  it('a send to the persona\'s own address reaches the sibling once, and is not handed back to the sender', async () => {
    const lib = fakeNkn();
    const atOne = []; const atTwo = [];
    // the durable record of messages taken, as the app hands it (seenInbound.js); in memory here
    const record = () => { const k = new Set(); return { has: async (x) => k.has(x), add: async (x) => { k.add(x); } }; };
    const one = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, seenInbound: record(), onPeerMessage: (m) => atOne.push(m) });
    const two = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, seenInbound: record(), onPeerMessage: (m) => atTwo.push(m) });
    const vault = new VaultMemory();
    const p = await AgentIdentity.generate(vault);
    try {
      one.registerSelfIdentity(p.pubKey, p, { owner: p.pubKey });
      two.registerSelfIdentity(p.pubKey, p, { owner: p.pubKey });
      const seed = new Uint8Array(32).fill(9);
      const { address: own } = await one.peer.personas.add(p, { seed });
      await two.peer.personas.add(p, { seed });
      const r = await one.peer.sendTo(own, { subtype: 'note', text: 'to my other device', msgId: 'echo-1' }, { ...FAST, firstSendTimeoutMs: 2000, sendAs: p.pubKey }).catch((e) => ({ error: e?.message }));
      await new Promise((res) => setTimeout(res, 100));
      const mine = (arr) => arr.filter((m) => m.payload?.msgId === 'echo-1');
      expect(mine(atTwo).length, `the sibling gets it once ${JSON.stringify(r)}`).toBe(1);
      expect(mine(atOne).length, 'the sender is not handed its own send').toBe(0);
      expect(one.securityStatus().repeatsDropped, 'dropped as an ordinary repeat').toBeGreaterThan(0);
    } finally {
      await one.shutdown(); await two.shutdown();
    }
  }, 15_000);

  it('the default persona (the router\'s NKN) is not handed its own send to its own address either', async () => {
    const lib = fakeNkn();
    const got = [];
    const k = new Set();
    const one = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, seenInbound: { has: async (x) => k.has(x), add: async (x) => { k.add(x); } } });
    try {
      await one.peer.connect({ nknLib: lib, nknSeed: new Uint8Array(32).fill(3), onPeerMessage: (m) => got.push(m) });
      const own = one.securityStatus().peerAddress;
      expect(own).toBeTruthy();
      await one.peer.sendTo(own, { subtype: 'note', msgId: 'echo-d' }, { ...FAST, firstSendTimeoutMs: 2000 }).catch(() => null);
      await new Promise((res) => setTimeout(res, 100));
      expect(lib.made[0].sent.length, 'it went out').toBeGreaterThan(0);
      expect(got.filter((m) => m.payload?.msgId === 'echo-d').length).toBe(0);
    } finally {
      await one.shutdown();
    }
  }, 15_000);

  it('a send held to named relays does not take the NKN client', async () => {
    const lib = fakeNkn();
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const persona = await AgentIdentity.generate(new VaultMemory());
    try {
      sa.registerSelfIdentity(persona.pubKey, persona, { owner: persona.pubKey });
      await sa.peer.personas.add(persona, { seed: new Uint8Array(32).fill(6) });
      const peer = (await AgentIdentity.generate(new VaultMemory())).pubKey;
      const r = await sa.peer.sendTo(peer, { subtype: 'note', msgId: 'm2' }, { ...FAST, sendAs: persona.pubKey, scope: { points: ['ws://relay.test'] } }).catch((e) => ({ error: e?.message }));
      expect(lib.made[0].sent.length).toBe(0);
      expect(r?.delivered).not.toBe(true);
    } finally {
      await sa.shutdown();
    }
  }, 15_000);
});
