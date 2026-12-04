/**
 * Every persona with NKN on runs its OWN NKN client, opened at the persona's seed (decision 2026-12-03, "NKN per
 * persona"), the way a persona has its own relay sockets: it receives into this one agent, it never joins the router
 * (a persona's send never leaves on another identity's client), and it stops when NKN goes off for that persona.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';

function fakeNkn() {
  const made = [];
  return {
    Client: function (opts) {
      const c = {
        opts, addr: `nkn.${made.length}`, closed: false,
        handlers: { connect: [], message: [], error: [] },
        on(ev, cb) { (this.handlers[ev] ??= []).push(cb); },
        async send() {},
        close() { this.closed = true; },
      };
      queueMicrotask(() => { for (const cb of c.handlers.connect) cb(); });
      made.push(c);
      return c;
    },
    made,
  };
}

describe("a persona's own NKN client", () => {
  it('opens at the persona seed, is listed once however often it is added, and closes on remove', async () => {
    const lib = fakeNkn();
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib });
    const persona = await AgentIdentity.generate(new VaultMemory());
    const seed = new Uint8Array(32).fill(3);

    const a = await sa.peer.personas.add(persona, { seed });
    const b = await sa.peer.personas.add(persona, { seed });
    expect(lib.made.length).toBe(1);
    expect(Buffer.from(lib.made[0].opts.seed).equals(Buffer.from(seed)) || lib.made[0].opts.seed === Buffer.from(seed).toString('hex')).toBe(true);
    expect(a.address).toBe('nkn.0');
    expect(b.address).toBe('nkn.0');
    expect(sa.peer.personas.list()).toEqual([{ persona: persona.pubKey, address: 'nkn.0' }]);
    // the general client is untouched: a persona's client is not the agent's
    expect(sa.peer.status).toBe('idle');

    await sa.peer.personas.remove(persona.pubKey);
    expect(lib.made[0].closed).toBe(true);
    expect(sa.peer.personas.list()).toEqual([]);
    await sa.peer.personas.remove(persona.pubKey);   // a second remove is nothing
    await sa.shutdown();
  });

  it('opens the bare address: no identifier, so each of the persona\'s devices gets every message', async () => {
    const lib = fakeNkn();
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib });
    const persona = await AgentIdentity.generate(new VaultMemory());
    await sa.peer.personas.add(persona, { seed: new Uint8Array(32).fill(4), identifier: 'dev1' });
    expect(lib.made[0].opts.identifier).toBeUndefined();
    await sa.shutdown();
  });

  it('a persona client needs a seed: never one nkn-sdk makes up, never one from a key', async () => {
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: fakeNkn() });
    const persona = await AgentIdentity.generate(new VaultMemory());
    await expect(sa.peer.personas.add(persona, {})).rejects.toThrow(/seed/);
    await sa.shutdown();
  });

  it('shutdown closes every persona client', async () => {
    const lib = fakeNkn();
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib });
    await sa.peer.personas.add(await AgentIdentity.generate(new VaultMemory()), { seed: new Uint8Array(32).fill(5) });
    await sa.shutdown();
    expect(lib.made[0].closed).toBe(true);
  });
});
