/**
 * TWO PEOPLE WHO SWAPPED CARDS REACH EACH OTHER OVER NKN ALONE. A card carries its persona's own NKN address, proven by
 * the card's key (cardCarriesNknAddress.test.js); the contact row keeps it, the router sends to it, and the receiver
 * takes a line from that NKN address as the card's key (registerPeerAddress). No relay anywhere.
 *
 * Red while the card's address was verified and then dropped: a send left for the bare key, which no NKN client has.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory, RootKeyStoreVault } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { nknAddressOfSeed } from '@onderling/core';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { decodeContactCard } from '../src/v2/contactCardLink.js';
import { nknAlwaysOn } from './support/nknChoices.js';

/** One fake NKN network where a client's address is the one its seed derives, as on real NKN (no identifier). */
function nknNetwork() {
  const made = [];
  const hexBytes = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
  return {
    Client: function (opts) {
      const seed = typeof opts?.seed === 'string' ? opts.seed : null;
      const c = {
        addr: seed ? nknAddressOfSeed(hexBytes(seed)) : `anon${made.length}`, closed: false, sent: [],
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

function deviceStorage() {
  const vaults = new Map();
  const vaultFor = (prefix) => { if (!vaults.has(prefix)) vaults.set(prefix, new VaultMemory()); return vaults.get(prefix); };
  const ownerRootVault = new VaultMemory();
  return { vaultFor, ownerRootVault, rootKeyStore: new RootKeyStoreVault({ vault: ownerRootVault }), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
}

const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 25)); }
};

describe('two people who swapped cards, NKN only', () => {
  it("a line from A reaches B as A's card key, and B's reply reaches A", { timeout: 120_000 }, async () => {
    const net = nknNetwork();
    const boot = async () => {
      const inbox = [];
      const agent = await createRealHouseholdAgent({ seedHousehold: false, ...deviceStorage(), nknChoices: nknAlwaysOn() });
      await agent.connectPeerTransport({ nknLib: net, onPeerMessage: (env) => { inbox.push(env); } });
      return { agent, inbox };
    };
    const A = await boot();
    const B = await boot();
    const cardOf = async (n) => (await n.agent.callSkill('pinboard', 'getContactShareQr', {}))?.payload;
    const aCard = await cardOf(A); const bCard = await cardOf(B);
    const aKey = decodeContactCard(aCard).webid; const bKey = decodeContactCard(bCard).webid;
    expect(decodeContactCard(bCard).nknAddr, 'the card carries the NKN address').toMatch(/^[0-9a-f]{64}$/);
    expect((await A.agent.callSkill('pinboard', 'addContactFromQr', { payload: bCard }))?.error ?? null).toBeNull();
    expect((await B.agent.callSkill('pinboard', 'addContactFromQr', { payload: aCard }))?.error ?? null).toBeNull();

    const line = (eventId) => ({ type: 'p2p-chat', subtype: 'calendar-cancel', eventId, sentAt: Date.now() });
    A.agent.sendPeerMessage(bKey, line('from-a')).catch(() => {});   // its delivery answer is not waited for
    const atB = await until(() => B.inbox.find((e) => e?.payload?.eventId === 'from-a' || e?.eventId === 'from-a'));
    const aSent = net.made.flatMap((c) => c.sent.map((s) => s.to));
    expect(atB, `B got nothing; A's NKN sends went to: ${aSent.join(' ')}`).toBeTruthy();
    // the line arrives from A's NKN address (`from` is the transport's source, as for a per-circle address); B takes that
    // address as A's card key, proven: what B's gate and its contact lookup read
    expect(atB.from).toBe(decodeContactCard(aCard).nknAddr);
    expect(B.agent.sa.resolver.provenPubKeyForAddr(atB.from), "B takes the line as A's card key").toBe(aKey);

    B.agent.sendPeerMessage(aKey, line('from-b')).catch(() => {});
    const atA = await until(() => A.inbox.find((e) => e?.payload?.eventId === 'from-b' || e?.eventId === 'from-b'));
    expect(atA, "A got no reply").toBeTruthy();
    expect(A.agent.sa.resolver.provenPubKeyForAddr(atA.from)).toBe(bKey);
  });
});
