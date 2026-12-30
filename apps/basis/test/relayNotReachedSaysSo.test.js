/**
 * "CONNECTED VIA" ONLY AFTER THE RELAY ANSWERED. Two phone walks (2026-11-30): Settings, Connection, an address, "Save &
 * connect": the note said "Connected via ws://127.0.0.1:8787" and the log "relay connected" while nothing listened there.
 * The relay step swallowed its own failure (a warning, then on as if connected), so no caller could say otherwise.
 * Now the agent keeps the relay's outcome of the last connect, and a connect that waited for the socket and did not
 * get it says so.
 */
import { describe, it, expect } from 'vitest';
import net from 'node:net';
import { VaultMemory } from '@onderling/vault';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';

/** A port nothing listens on: bound, then closed again. */
async function closedPort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

describe('a connect to a relay that does not answer says it was not reached', () => {
  it('waited for the socket on a closed port: the outcome is not reached, never connected', async () => {
    const agent = await createRealHouseholdAgent({ seedHousehold: false, seedDemoData: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), relayReadyTimeoutMs: 1500 });
    const url = `ws://127.0.0.1:${await closedPort()}`;
    await agent.connectPeerTransport({ relayUrl: url, onPeerMessage: () => {}, awaitRelayReady: true });
    const outcome = agent.relayConnectOutcome?.() ?? null;
    expect(outcome, 'the agent says nothing about the relay it just tried').not.toBe(null);
    expect(outcome.ok, `a closed port was reported as connected: ${JSON.stringify(outcome)}`).toBe(false);
    expect(outcome.url).toBe(url);
    await agent.shutdown?.();
  }, 30_000);

  it('a relay that answers: the outcome is reached', async () => {
    const { startJourneyRelay } = await import('./support/testRelay.js');
    const relay = await startJourneyRelay();
    const agent = await createRealHouseholdAgent({ seedHousehold: false, seedDemoData: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() });
    await agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: () => {}, awaitRelayReady: true });
    expect(agent.relayConnectOutcome?.()).toMatchObject({ url: relay.url, ok: true, waited: true });
    await agent.shutdown?.();
    await relay.close?.();
  }, 30_000);
});

describe('the settings line says what the relay answered', () => {
  it('saved but not reached is its own line, never "Connected via"', async () => {
    const { relaySavedLine } = await import('../src/v2/relayPref.js');
    expect(relaySavedLine({ ok: true, effective: 'ws://127.0.0.1:8787', reached: false }))
      .toEqual({ key: 'circle.mydata.relay_not_reached', vars: { url: 'ws://127.0.0.1:8787' } });
    expect(relaySavedLine({ ok: true, effective: 'ws://127.0.0.1:8787', reached: true }).key).toBe('circle.mydata.relay_saved');
  });
});
