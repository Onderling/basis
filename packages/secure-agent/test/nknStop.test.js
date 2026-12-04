/**
 * NKN runs only while the person has it switched on (decision 2026-12-03), so the NKN client must STOP while the agent
 * runs, not only at shutdown: the client closed, its address gone, the router no longer offering it, and a later start
 * opening a fresh client.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createSecureAgent } from '../src/createSecureAgent.js';

function fakeNkn(address) {
  const made = [];
  const lib = {
    Client: function () {
      const c = {
        addr: address, sends: [], closed: false,
        handlers: { connect: [], message: [], error: [] },
        on(ev, cb) { (this.handlers[ev] ??= []).push(cb); },
        async send(to, payload) { this.sends.push({ to, payload }); },
        close() { this.closed = true; },
      };
      queueMicrotask(() => { for (const cb of c.handlers.connect) cb(); });
      made.push(c);
      return c;
    },
    made,
  };
  return lib;
}

describe('the NKN client stops while the agent runs', () => {
  it('disconnect closes the client, clears the address and the route; connect opens a new one', async () => {
    const lib = fakeNkn('app.fake.nkn');
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib });
    await sa.peer.connect();
    expect(sa.peer.status).toBe('connected');

    await sa.peer.disconnect();
    expect(lib.made[0].closed).toBe(true);
    expect(sa.peer.status).toBe('idle');
    expect(sa.peer.address).toBeNull();
    // nothing goes out over the stopped client
    sa.agent.security.registerPeer('app.peer.x', sa.identity.pubKey);
    await sa.peer.sendTo('app.peer.x', { body: 'after stop' }).catch(() => null);
    expect(lib.made[0].sends).toEqual([]);
    expect((await sa.peer.explainRoute('app.peer.x'))?.kind ?? null).not.toBe('nkn');

    await sa.peer.connect();
    expect(lib.made.length).toBe(2);
    expect(sa.peer.status).toBe('connected');
    expect(sa.peer.address).toBe('app.fake.nkn');
    await sa.shutdown();
  });

  it('disconnect with no client is a no-op', async () => {
    const sa = await createSecureAgent({ vault: new VaultMemory(), nknLib: fakeNkn('a') });
    await sa.peer.disconnect();
    expect(sa.peer.status).toBe('idle');
    await sa.shutdown();
  });
});
