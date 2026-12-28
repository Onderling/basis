/**
 * A persona SPEAKS on its own NKN client too (decision 2026-12-03, "NKN per persona"): a send made as the persona leaves
 * on that persona's sockets only, and its NKN client is one of them while NKN is on for it. It comes after the persona's
 * relays (the router ranks relay above NKN: an NKN send cannot tell whether the address is on NKN), and never for a send
 * held to named relays.
 */
import { describe, it, expect, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';
import { fakeNknNetwork as fakeNkn } from './helpers/fakeNknNetwork.js';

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

  it("a send to a contact's KEY leaves for the NKN address that persona knows, never for one only the device's graph knows", async () => {
    const lib = fakeNkn();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const bram = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, onPeerMessage: (m) => received.push(m) });
    const pa = await AgentIdentity.generate(new VaultMemory());
    const pb = await AgentIdentity.generate(new VaultMemory());
    try {
      anna.registerSelfIdentity(pa.pubKey, pa, { owner: pa.pubKey });
      bram.registerSelfIdentity(pb.pubKey, pb, { owner: pb.pubKey });
      await anna.peer.personas.add(pa, { seed: new Uint8Array(32).fill(5) });
      const { address: bramAt } = await bram.peer.personas.add(pb, { seed: new Uint8Array(32).fill(7) });
      // another self learned it: the device-wide answer has the address, this persona's own has none
      let mine = {};
      anna.attachPeerGraph({ addressesOf: async () => ({ nkn: bramAt }), addressesForSelf: async (id, self) => (id === pb.pubKey && self === pa.pubKey ? mine : {}) });
      const quick = { ...FAST, firstSendTimeoutMs: 200, sendAs: pa.pubKey };
      await anna.peer.sendTo(pb.pubKey, { subtype: 'note', text: 'not mine', msgId: 'k0' }, quick).catch(() => null);
      expect(lib.made[0].sent.some((x) => x.to === bramAt), "it used another persona's address").toBe(false);
      mine = { nkn: bramAt };
      lib.made[0].sent.length = 0;
      anna.registerPeerAddress?.(bramAt, pb.pubKey, { proven: true });
      await anna.peer.sendTo(pb.pubKey, { subtype: 'note', text: 'by key', msgId: 'k1' }, { ...FAST, firstSendTimeoutMs: 2000, sendAs: pa.pubKey }).catch(() => null);
      await new Promise((res) => setTimeout(res, 50));
      expect([...new Set(lib.made[0].sent.map((x) => x.to))], 'where it went').toEqual([bramAt]);
      expect(received.some((m) => m.payload?.text === 'by key'), 'it arrived').toBe(true);
      const got = received.find((m) => m.payload?.text === 'by key');
      expect({ signer: got.signer, via: got.via }, 'who signed it, and how it came').toEqual({ signer: pa.pubKey, via: 'nkn' });
    } finally {
      await anna.shutdown(); await bram.shutdown();
    }
  }, 15_000);

  // The persona and the person must not be told to be one: whoever reads what the persona's client sends, the contact it
  // writes to or the network, finds the persona's key there and never the device's own.
  it("nothing on the persona's client names the device's main key: the hello is the persona's, and the contact knows only that key", async () => {
    const lib = fakeNkn();
    const received = [];
    const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const bram = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false, onPeerMessage: (m) => received.push(m) });
    const pa = await AgentIdentity.generate(new VaultMemory());
    const pb = await AgentIdentity.generate(new VaultMemory());
    try {
      anna.registerSelfIdentity(pa.pubKey, pa, { owner: pa.pubKey });
      bram.registerSelfIdentity(pb.pubKey, pb, { owner: pb.pubKey });
      const { address: annaAt } = await anna.peer.personas.add(pa, { seed: new Uint8Array(32).fill(5) });
      const { address: bramAt } = await bram.peer.personas.add(pb, { seed: new Uint8Array(32).fill(7) });
      await anna.peer.sendTo(bramAt, { subtype: 'note', text: 'as the persona', msgId: 'p1' }, { ...FAST, firstSendTimeoutMs: 2000, sendAs: pa.pubKey }).catch(() => null);
      await new Promise((res) => setTimeout(res, 50));
      const wire = lib.made.flatMap((c) => c.sent.map((x) => Buffer.from(x.payload ?? x.data ?? x[1] ?? '').toString()));
      expect(wire.length, 'something was sent').toBeGreaterThan(0);
      expect(wire.filter((t) => t.includes(anna.identity.pubKey)).length, "messages that name anna's main key").toBe(0);
      expect(wire.filter((t) => t.includes(bram.identity.pubKey)).length, "messages that name bram's main key").toBe(0);
      expect(bram.agent.security.getPeerKey(annaAt), 'the key the contact has for that address').toBe(pa.pubKey);
      expect(received.some((m) => m.payload?.text === 'as the persona'), 'it arrived').toBe(true);
    } finally {
      await anna.shutdown(); await bram.shutdown();
    }
  }, 15_000);

  it("a persona's client whose identity is not registered any more sends nothing at all", async () => {
    const lib = fakeNkn();
    const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const pa = await AgentIdentity.generate(new VaultMemory());
    try {
      anna.registerSelfIdentity(pa.pubKey, pa, { owner: pa.pubKey });
      const { address } = await anna.peer.personas.add(pa, { seed: new Uint8Array(32).fill(5) });
      anna.agent.security.removeSelfIdentity(address);
      const r = await anna.peer.sendTo('nkn.somebody', { subtype: 'note', msgId: 'u1' }, { ...FAST, sendAs: pa.pubKey }).catch((e) => ({ error: e?.message }));
      expect(r?.delivered).not.toBe(true);
      expect(lib.made[0].sent.length).toBe(0);
    } finally {
      await anna.shutdown();
    }
  }, 15_000);

  // THE GUESS. Somebody who knows a person's main key and a persona's NKN address greets the main key AT that address. An
  // answer in the main key's name would confirm that the two are one.
  it("a hello for the main key, or for an address nobody has, sent to the persona's client gets no answer that names the main key", async () => {
    const lib = fakeNkn();
    const warned = vi.spyOn(console, 'warn');
    const at = {};   // where the stranger's network really brings a name
    const strangerLib = { Client: function (o) { const c = new lib.Client(o); const send = c.send.bind(c); c.send = (to, x) => send(at[to] ?? to, x); return c; } };
    const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const stranger = await createSecureAgent({ vault: new VaultMemory(), nknLib: strangerLib, warnOnInsecure: false });
    const pa = await AgentIdentity.generate(new VaultMemory());
    const nobody = await AgentIdentity.generate(new VaultMemory());
    try {
      anna.registerSelfIdentity(pa.pubKey, pa, { owner: pa.pubKey });
      const { address: annaAt } = await anna.peer.personas.add(pa, { seed: new Uint8Array(32).fill(5) });
      // …and the default persona's own NKN is open beside it: the answer must not leave there either
      await anna.peer.connect({ nknLib: lib, nknSeed: new Uint8Array(32).fill(4), onPeerMessage: () => {} });
      const annaClients = lib.made.slice(0, 2);
      await stranger.peer.connect({ nknLib: strangerLib, nknSeed: new Uint8Array(32).fill(8), onPeerMessage: () => {} });
      for (const name of [anna.identity.pubKey, nobody.pubKey]) {
        at[name] = annaAt;
        await stranger.peer.sendTo(name, { subtype: 'note', text: 'are you there' }, { ...FAST, firstSendTimeoutMs: 500 }).catch(() => null);
      }
      const reached = lib.made.filter((c) => !annaClients.includes(c)).flatMap((c) => c.sent).length;
      expect(reached, 'the stranger did greet').toBeGreaterThan(0);
      await new Promise((res) => setTimeout(res, 300));
      const out = annaClients.flatMap((c) => c.sent).map((x) => Buffer.from(x.payload).toString());
      expect(out.filter((t) => t.includes(anna.identity.pubKey)).length, "answers that name anna's main key").toBe(0);
      expect(warned.mock.calls.filter((c) => String(c[0]).includes('refused to send as')).length, 'no answer in another name is even tried').toBe(0);
    } finally {
      warned.mockRestore(); await anna.shutdown(); await stranger.shutdown();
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

  it('a send that must carry the circle address (a join) does not take the NKN client either, and says why', async () => {
    const lib = fakeNkn();
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
    const persona = await AgentIdentity.generate(new VaultMemory());
    try {
      sa.registerSelfIdentity(persona.pubKey, persona, { owner: persona.pubKey });
      await sa.peer.personas.add(persona, { seed: new Uint8Array(32).fill(8) });
      const peer = (await AgentIdentity.generate(new VaultMemory())).pubKey;
      const r = await sa.peer.sendTo(peer, { subtype: 'note', msgId: 'm3' }, { ...FAST, guarantee: 'now', sendAs: persona.pubKey, nknAddr: 'nkn.peer.test', scope: { requireAliasCapable: true } }).catch((e) => ({ error: e?.message }));
      expect(lib.made[0].sent.length, 'it left on NKN').toBe(0);
      expect(r?.delivered).not.toBe(true);
      expect(r?.reason, JSON.stringify(r)).toBe('no-eligible-route');
    } finally {
      await sa.shutdown();
    }
  }, 15_000);
});
