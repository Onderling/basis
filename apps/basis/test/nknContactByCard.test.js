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
import { nknAddressOfSeed, signNknCardProof, AgentIdentity } from '@onderling/core';
import { encodeContactCard } from '@onderling-app/pinboard/lib/contactCard';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { decodeContactCard } from '../src/v2/contactCardLink.js';
import { nknAlwaysOn } from './support/nknChoices.js';
import { bootRealAgentNode, addCardOf, teardown } from './support/pairRealAgents.js';
import { contactIdOf } from '../src/v2/contactId.js';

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

  // the card key alone cannot prove an NKN address: anyone's card could name someone else's, and the bind would take
  // what arrives from it as theirs. Mallory's card names Alice's address under Mallory's own key's proof; after Bea
  // takes both cards, a line from Alice's NKN address is still Alice's.
  it("a card naming someone else's NKN address does not take it over", { timeout: 120_000 }, async () => {
    const net = nknNetwork();
    const boot = async () => {
      const inbox = [];
      const agent = await createRealHouseholdAgent({ seedHousehold: false, ...deviceStorage(), nknChoices: nknAlwaysOn() });
      await agent.connectPeerTransport({ nknLib: net, onPeerMessage: (env) => { inbox.push(env); } });
      return { agent, inbox };
    };
    const alice = await boot();
    const bea = await boot();
    const aCard = (await alice.agent.callSkill('pinboard', 'getContactShareQr', {}))?.payload;
    const aKey = decodeContactCard(aCard).webid;
    const aNkn = decodeContactCard(aCard).nknAddr;
    const bCard = (await bea.agent.callSkill('pinboard', 'getContactShareQr', {}))?.payload;
    const bKey = decodeContactCard(bCard).webid;
    const mallory = await AgentIdentity.generate(new VaultMemory());
    const mCard = `onderling-contact://${encodeContactCard({
      webid: mallory.pubKey, pubKey: mallory.pubKey, displayName: 'Mallory', nknAddr: aNkn, nknProof: signNknCardProof(mallory, aNkn),
    })}`;
    expect((await alice.agent.callSkill('pinboard', 'addContactFromQr', { payload: bCard }))?.error ?? null).toBeNull();
    expect((await bea.agent.callSkill('pinboard', 'addContactFromQr', { payload: aCard }))?.error ?? null).toBeNull();
    expect((await bea.agent.callSkill('pinboard', 'addContactFromQr', { payload: mCard }))?.error ?? null).toBeNull();
    expect(decodeContactCard(mCard)?.nknAddr ?? null, "Mallory's card does not carry Alice's address").toBeNull();

    alice.agent.sendPeerMessage(bKey, { type: 'p2p-chat', subtype: 'calendar-cancel', eventId: 'from-alice', sentAt: Date.now() }).catch(() => {});
    const atBea = await until(() => bea.inbox.find((e) => e?.payload?.eventId === 'from-alice' || e?.eventId === 'from-alice'));
    expect(atBea, 'Bea got nothing').toBeTruthy();
    expect(atBea.from).toBe(aNkn);
    expect(bea.agent.sa.resolver.provenPubKeyForAddr(atBea.from), "a line from Alice's NKN address is Alice's").toBe(aKey);
  });

  // at the consumer, not only the wire: a contact message in the person-to-person thread, each way, over NKN alone (no
  // relay, no in-process bus), lands in the other's thread for that contact
  it("a contact message each way over NKN alone lands in the other's thread", { timeout: 120_000 }, async () => {
    const net = nknNetwork();
    const boot = async (label) => {
      const n = await bootRealAgentNode(label, { itemsLane: true, contactChannel: true, agentOpts: { seedHousehold: false, ...deviceStorage(), nknChoices: nknAlwaysOn() } });
      await n.agent.connectPeerTransport({ nknLib: net, onPeerMessage: (env) => n._routerRef.fn?.(env) });
      return n;
    };
    const ann = await boot('ann');
    const bo = await boot('bo');
    try {
      await addCardOf(ann, bo);
      await addCardOf(bo, ann);
      const threadOf = async (n, contactId) => ((await n.contactThreadChannel.rehydrate?.(contactId)) ?? []).map((t) => t.text);
      await ann.contactThreadChannel.sendTurn({ peerAddr: bo.pubKey, text: 'hoi Bo, over NKN', messageId: 'ann-nkn-1' }).sent;
      expect(await until(async () => ((await threadOf(bo, ann.pubKey)).includes('hoi Bo, over NKN') ? true : null), 15_000),
        "Ann's message is not in Bo's thread").toBe(true);
      await bo.contactThreadChannel.sendTurn({ peerAddr: ann.pubKey, text: 'hoi Ann, terug', messageId: 'bo-nkn-1' }).sent;
      expect(await until(async () => ((await threadOf(ann, bo.pubKey)).includes('hoi Ann, terug') ? true : null), 15_000),
        "Bo's reply is not in Ann's thread").toBe(true);
      // NKN carried both: every send left from a seeded client (no relay, no bus is set up here)
      expect(net.made.some((c) => c.sent.length > 0)).toBe(true);
    } finally { await teardown(ann, bo); }
  });

  // a second persona's contact: the message leaves on that persona's own NKN client, to the address on the contact's card
  it("a second persona's message to a contact lands over NKN alone, and nothing on the network names the person's main key", { timeout: 120_000 }, async () => {
    const net = nknNetwork();
    const on = await nknAlwaysOn().read();
    const boot = async (label, persona = null) => {
      const n = await bootRealAgentNode(label, { contactChannel: true, agentOpts: { ...deviceStorage(), nknChoices: { read: async () => ({ ...on }) } } });
      if (persona) { n.personaId = (await n.agent.callSkill('agents', 'createProfile', { name: persona })).id; on[n.personaId] = on.default; }
      await n.agent.connectPeerTransport({ nknLib: net, onPeerMessage: (env) => n._routerRef.fn?.(env) });
      return n;
    };
    const ann = await boot('ann', 'Werk');
    const bo = await boot('bo');
    try {
      const card = async (n, args = {}) => (await n.agent.callSkill('pinboard', 'getContactShareQr', args))?.payload;
      const werkCard = await card(ann, { persona: ann.personaId });
      const werk = decodeContactCard(werkCard).webid;
      expect(werk).not.toBe(ann.pubKey);
      expect((await ann.agent.callSkill('pinboard', 'addContactFromQr', { payload: await card(bo), persona: ann.personaId }))?.error ?? null).toBeNull();
      await addCardOf(bo, null, { payload: werkCard });
      expect(await until(() => net.made.length === 3, 10_000), 'the persona has an NKN client of its own').toBe(true);
      const threadOf = async (n, id) => ((await n.contactThreadChannel.rehydrate?.(id)) ?? []).map((x) => x.text);
      await ann.contactThreadChannel.sendTurn({ peerAddr: bo.pubKey, threadId: contactIdOf(bo.pubKey, ann.personaId), text: 'hoi Bo, van Werk', messageId: 'werk-1' }).sent;
      expect(await until(async () => ((await threadOf(bo, werk)).includes('hoi Bo, van Werk') ? true : null), 10_000),
        `not in Bo's thread; sends went to: ${net.made.flatMap((c) => c.sent.map((x) => x.to.slice(0, 10))).join(' ')}`).toBe(true);
      const wire = net.made.flatMap((c) => c.sent.map((x) => Buffer.from(x.payload).toString()));
      expect(wire.filter((x) => x.includes(ann.pubKey)).length, "messages that name Ann's main key").toBe(0);
    } finally { await teardown(ann, bo); }
  });
});
