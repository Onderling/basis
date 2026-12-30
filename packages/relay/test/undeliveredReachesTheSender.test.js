/**
 * End-to-end: a real relay gives up on a queued message, and the SENDER'S transport hears about it.
 *
 * The unit tests next door prove ForwardQueue announces a give-up and that RelayTransport understands the
 * frame. Neither proves they are connected to each other — and that is precisely the failure this repo
 * keeps having: Decision 3 shipped a correct seam that nothing passed through, and it looked exactly like
 * working code. So this test runs the real server, sends to an address nobody has registered, forces the
 * eviction, and asserts the notice arrives at the sender over a real socket.
 *
 * It lives in the RELAY package, not in transports: `packages/relay` already carries
 * `@onderling/transports` as a devDependency and its tests already drive RelayTransport, whereas the
 * reverse edge would point a lower layer at a higher one (invariant 5).
 */

import { describe, it, expect, afterEach } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { RelayTransport } from '@onderling/transports';
import { startRelay } from '../src/server.js';
import { openClient, registerAndWait, addr } from './helpers/provenClient.js';

/** A vault that keeps nothing — this suite needs a signing key, not persistence. */
const throwawayVault = () => {
  const store = new Map();
  return { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } };
};

let stop = null;
afterEach(async () => { try { await stop?.(); } finally { stop = null; } });

const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

/** An address that registered on the relay once and went away: the relay holds only for addresses it knows. */
async function registeredThenAway(url) {
  const identity = await AgentIdentity.generate(throwawayVault());
  const tx = new RelayTransport({ identity, relayUrl: url });
  await tx.connect();
  await settle();
  await tx.disconnect?.();
  await settle();
  return identity.pubKey;
}

describe('the relay tells the sender it gave up', () => {
  it('delivers an `undelivered` notice naming the sender\'s own message', async () => {
    // A tiny queue cap is the deterministic way to force a give-up: the second message to an offline
    // address evicts the first. (The TTL path is the same code — proven in the relay\'s own suite.)
    const relay = await startRelay({ port: 0, host: '127.0.0.1', queueCap: 1, queueCapTotal: 1 });
    stop = () => relay.close?.();
    const url = `ws://127.0.0.1:${relay.port}`;

    const identity = await AgentIdentity.generate(throwawayVault());
    const seen = [];
    const tx = new RelayTransport({ identity, relayUrl: url, onUndelivered: (i) => seen.push(i) });
    await tx.connect();
    await settle();

    // registered here once and gone: both sends queue
    const absent = await registeredThenAway(url);
    await tx.sendOneWay(absent, { hello: 1, msgId: 'chat-msg-1', subtype: 'circle-chat' });
    await tx.sendOneWay(absent, { hello: 2, msgId: 'chat-msg-2', subtype: 'circle-chat' });
    await settle();

    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(seen[0]).toMatchObject({ reason: 'bucket-full' });
    // who it was for and what kind it was: the sender's own memory of its send (the relay's frame names neither)
    expect(seen[0]).toMatchObject({ to: absent, subtype: 'circle-chat' });
    // THE id the app can act on — the payload's msgId, which is what the delivery state is keyed by — not
    // the envelope's, which only the wire ever knew. The envelope id rides along, named as such.
    expect(seen[0].msgId).toBe('chat-msg-1');
    expect(typeof seen[0].envelopeId).toBe('string');
    expect(seen[0].envelopeId).not.toBe('chat-msg-1');

    await tx.disconnect?.();
  }, 20_000);
});

describe('an id-less payload is reported by its envelope id — the app never tracked it, so nothing else names it', () => {
  it('falls back to the envelope id', async () => {
    const relay = await startRelay({ port: 0, host: '127.0.0.1', queueCap: 1, queueCapTotal: 1 });
    stop = () => relay.close?.();
    const identity = await AgentIdentity.generate(throwawayVault());
    const seen = [];
    const tx = new RelayTransport({ identity, relayUrl: `ws://127.0.0.1:${relay.port}`, onUndelivered: (i) => seen.push(i) });
    await tx.connect();
    await settle();
    const absent = await registeredThenAway(`ws://127.0.0.1:${relay.port}`);
    await tx.sendOneWay(absent, { hello: 1 });
    await tx.sendOneWay(absent, { hello: 2 });
    await settle();
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(seen[0].msgId).toBe(seen[0].envelopeId);
    await tx.disconnect?.();
  }, 20_000);
});

// THE BYTE CAPS (Frits 2026-12-22): over the relay-wide byte cap a message is refused, not queued, and the sender hears
// it with the cap's own reason, over a real socket, the same way as any give-up.
describe('a message over the relay-wide byte cap is refused, and the sender hears relay-bytes-full', () => {
  it('names the sender\'s own message and the byte cap', async () => {
    const relay = await startRelay({ port: 0, host: '127.0.0.1', queueBytesTotal: 2_000 });
    stop = () => relay.close?.();
    const identity = await AgentIdentity.generate(throwawayVault());
    const seen = [];
    const tx = new RelayTransport({ identity, relayUrl: `ws://127.0.0.1:${relay.port}`, onUndelivered: (i) => seen.push(i) });
    await tx.connect();
    await settle();
    const absent = await registeredThenAway(`ws://127.0.0.1:${relay.port}`);
    await tx.sendOneWay(absent, { msgId: 'big-1', subtype: 'circle-chat', body: 'x'.repeat(3_000) });
    await settle();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ reason: 'relay-bytes-full', msgId: 'big-1', to: absent });
    await tx.disconnect?.();
  }, 20_000);
});

// A MADE-UP ADDRESS FILLS NOTHING (second opinion 2026-12-22): holding for any address was the cheap way to fill the
// relay. An address that has not registered here waits only within the sender's small allowance; past it the sender
// is refused and hears why, over a real socket. A NEW MEMBER is such an address until their device first connects, and
// what was sent to them meanwhile reaches them when it does.
describe('a message for an address that has not registered on this relay', () => {
  it('past the sender\'s allowance, is refused, and the sender hears address-unknown', async () => {
    const relay = await startRelay({ port: 0, host: '127.0.0.1', queueBytesUnknownPerSender: 1 });
    stop = () => relay.stop();
    const identity = await AgentIdentity.generate(throwawayVault());
    const seen = [];
    const tx = new RelayTransport({ identity, relayUrl: `ws://127.0.0.1:${relay.port}`, onUndelivered: (i) => seen.push(i) });
    await tx.connect();
    await settle();
    const madeUp = (await AgentIdentity.generate(throwawayVault())).pubKey;
    await tx.sendOneWay(madeUp, { hello: 1, msgId: 'for-nobody' });
    await settle(300);
    expect(seen[0]).toMatchObject({ reason: 'address-unknown', msgId: 'for-nobody', to: madeUp });
    await tx.disconnect?.();
  });

  it('within it, waits, and reaches the new member when their device first connects', async () => {
    const relay = await startRelay({ port: 0, host: '127.0.0.1' });
    stop = () => relay.stop();
    const sender = await AgentIdentity.generate(throwawayVault());
    const seen = [];
    const tx = new RelayTransport({ identity: sender, relayUrl: `ws://127.0.0.1:${relay.port}`, onUndelivered: (i) => seen.push(i) });
    await tx.connect();
    await settle();
    const newcomer = addr('newcomer@circle');
    await tx.sendOneWay(newcomer, { hello: 1, msgId: 'welcome' });
    await settle(300);
    expect(seen).toEqual([]);
    const rx = await openClient(`ws://127.0.0.1:${relay.port}`);
    await registerAndWait(rx, newcomer);
    for (let i = 0; i < 50 && !rx.messages.some((m) => m.type === 'message'); i += 1) await settle(50);
    expect(JSON.stringify(rx.messages.filter((m) => m.type === 'message'))).toContain('welcome');
    rx.close();
    await tx.disconnect?.();
  });
});
