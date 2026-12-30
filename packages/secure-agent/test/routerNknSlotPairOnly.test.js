/**
 * THE ROUTER'S NKN SLOT CARRIES THE DEFAULT PERSONA'S PERSON-TO-PERSON TRAFFIC ONLY (decision 2026-12-03, "NKN per
 * persona": larger circles stay on relays and pods, and the main-address fallback is retired for NKN). The router's
 * slot is the default persona's own NKN client. NKN cannot carry an address of ours as the sender (no aliases), so a
 * send that speaks as another address of ours (a circle's, a Nearby room's) would leave there as the person: never.
 * Refused on that client whatever scope the caller hands (the fallback setting no longer opens it); the failover loop
 * moves on, and a send with nothing left is not delivered. The neighbour: SEND_AS_NOT_CARRIED for a room send.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { AgentIdentity } from '@onderling/core';
import { createSecureAgent } from '../src/createSecureAgent.js';
import { fakeNknNetwork } from './helpers/fakeNknNetwork.js';

const FAST = { firstSendTimeoutMs: 300, retryDelays: [] };

async function pair() {
  const lib = fakeNknNetwork();
  const anna = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
  const bram = await createSecureAgent({ vault: new VaultMemory(), nknLib: lib, warnOnInsecure: false });
  await anna.peer.connect({ nknSeed: new Uint8Array(32).fill(1) });
  await bram.peer.connect({ nknSeed: new Uint8Array(32).fill(2) });
  const annaClient = lib.made[0];
  return { lib, anna, bram, annaClient, bramAt: bram.securityStatus().peerAddress };
}

describe("the router's NKN slot carries only the default persona's person-to-person traffic", () => {
  it('a plain send to a person goes out on it', async () => {
    const { anna, bram, annaClient, bramAt } = await pair();
    try {
      await anna.peer.sendTo(bramAt, { subtype: 'note', msgId: 'p1' }, FAST).catch(() => null);
      expect(annaClient.sent.length).toBeGreaterThan(0);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 15_000);

  it('a circle send never leaves on it, even with the old address fallback on (no requireAliasCapable)', async () => {
    const { anna, bram, annaClient, bramAt } = await pair();
    const circle = await AgentIdentity.generate(new VaultMemory());
    try {
      expect(anna.registerSelfIdentity(circle.pubKey, circle)).toBe(true);
      const r = await anna.peer.sendTo(bramAt, { subtype: 'chat', msgId: 'c1' },
        { ...FAST, sendAs: circle.pubKey, scope: { requireAliasCapable: false } }).catch((e) => ({ error: e?.code ?? e?.message }));
      expect(annaClient.sent.length, JSON.stringify(r)).toBe(0);
      expect(r?.delivered).not.toBe(true);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 15_000);

  it('a send that speaks as another address of ours, unscoped, never leaves on it either', async () => {
    const { anna, bram, annaClient, bramAt } = await pair();
    const circle = await AgentIdentity.generate(new VaultMemory());
    try {
      anna.registerSelfIdentity(circle.pubKey, circle);
      const r = await anna.peer.sendTo(bramAt, { subtype: 'chat', msgId: 'c2' }, { ...FAST, sendAs: circle.pubKey }).catch((e) => ({ error: e?.code ?? e?.message }));
      expect(annaClient.sent.length, JSON.stringify(r)).toBe(0);
      expect(r?.delivered).not.toBe(true);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 15_000);

  it('a room send (requireSendAs) never leaves on it', async () => {
    const { anna, bram, annaClient, bramAt } = await pair();
    const room = await AgentIdentity.generate(new VaultMemory());
    try {
      anna.registerSelfIdentity(room.pubKey, room);
      const r = await anna.peer.sendTo(bramAt, { subtype: 'room-hello', msgId: 'r1' },
        { ...FAST, sendAs: room.pubKey, requireSendAs: true, guarantee: 'now' }).catch((e) => ({ error: e?.code ?? e?.message }));
      expect(annaClient.sent.length, JSON.stringify(r)).toBe(0);
      expect(r?.delivered).not.toBe(true);
    } finally { await anna.shutdown(); await bram.shutdown(); }
  }, 15_000);
});
