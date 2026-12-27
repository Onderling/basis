/**
 * A CONTACT OF ONE PERSONA IS A STRANGER TO ANOTHER. Cor is a contact of persona A and writes to persona B's address, on
 * one device. B does not know Cor: the line is a request at B, no receipt says "kept", nothing lands in A's thread, and
 * nothing that goes back to Cor for it is from A or from the general persona.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { acceptMessageRequest } from '../src/v2/messageRequestAccept.js';
import { makeReceiptSender } from '../src/v2/deliverySettings.js';
import { RECEIPT_MESSAGE } from '../src/v2/deliveryState.js';
import { contactIdOf } from '../src/v2/contactId.js';

describe('two personas on one device, one contact', () => {
  let relay; let phone; let cor; let A; let B; let aId; let bId;
  const requests = async (persona = null) => ((await phone.agent.callSkill('pinboard', 'listMessageRequests', persona ? { persona } : {}))?.requests ?? []);

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { contactChannel: true, pairRoster: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    cor = await bootRealAgentNode('cor', { contactChannel: true, pairRoster: true, agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });
    await connectNodesOverRelay([phone, cor], { relayUrl: relay.url });
    aId = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Club' })).id;
    bId = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Buurt' })).id;
    A = phone.agent.persona(aId); B = phone.agent.persona(bId);
    for (const p of [A, B]) await phone.agent.sa.relays.add(relay.url, { identity: p.chatId, awaitReady: true });
    // Cor is A's contact, and knows B's address (B's link, B's circle) as a contact of their own
    await phone.agent.callSkill('pinboard', 'addContact', { webid: cor.pubKey, pubKey: cor.pubKey, displayName: 'Cor' });
    expect((await phone.agent.callSkill('pinboard', 'setContactPersona', { webid: cor.pubKey, persona: aId }))?.error ?? null).toBe(null);
    await cor.agent.callSkill('pinboard', 'addContact', { webid: B.chatId.pubKey, pubKey: B.chatId.pubKey, displayName: 'Buur' });
  }, 120_000);
  afterAll(async () => { await teardown(phone, cor); await relay?.close?.(); });

  it('Cor writes to B: a request at B, nothing in A\'s thread, no answer from A', async () => {
    const before = cor.received.length;
    await cor.contactThreadChannel.sendTurn({ peerAddr: B.chatId.pubKey, threadId: B.chatId.pubKey, text: 'hoi buur', messageId: 'w-1' }).sent;
    const held = await until(async () => (await requests(bId)).find((q) => q.from === cor.pubKey) ?? null, { timeout: 8_000, step: 200 }).catch(() => null);
    await new Promise((r) => { setTimeout(r, 2500); });
    const back = JSON.stringify(cor.received.slice(before));
    const seen = {
      held: held ? held.turns?.map((x) => x.text) ?? [] : null, atOthers: [...(await requests()), ...(await requests(aId))].length,
      inThread: ((await phone.contactThreadChannel.rehydrate(contactIdOf(cor.pubKey, aId))) ?? []).map((t) => t.text),
      backFromA: back.includes(A.chatId.pubKey), backFromGeneral: back.includes(phone.pubKey), back: cor.received.slice(before).map((m) => JSON.stringify(m).slice(0, 200)),
    };
    expect(seen.held, 'held as a request to B').toEqual(['hoi buur']);
    expect(seen.atOthers, 'no other persona has it').toBe(0);
    expect(seen.inThread, 'nothing in the thread A has with Cor').toEqual([]);
    expect(seen.backFromA || seen.backFromGeneral, 'an answer named another persona').toBe(false);
  }, 60_000);

  it('Cor writes to A: it is A\'s thread, and the receipt is from A, never from the general persona', async () => {
    phone.contactThreadChannel.setLandedHook(makeReceiptSender({
      getSettings: () => ({ sendReceipts: true, receipts: true }), sendTo: (to, payload, o) => phone.agent.sendPeerMessage(to, payload, o),
    }));
    // A wrote first: Cor accepts, and Cor's answer is known to A
    await phone.contactThreadChannel.sendTurn({ peerAddr: cor.pubKey, threadId: contactIdOf(cor.pubKey, aId), text: 'hoi, hier Club', messageId: 'w-2' }).sent;
    const ask = await until(async () => ((await cor.agent.callSkill('pinboard', 'listMessageRequests', {}))?.requests ?? []).find((q) => q.from === A.chatId.pubKey) ?? null, { timeout: 20_000, step: 200 });
    expect(ask, 'Cor has it from A').toBeTruthy();
    await acceptMessageRequest({ callSkill: (a, o, x) => cor.agent.callSkill(a, o, x), channel: cor.contactThreadChannel, from: A.chatId.pubKey });
    const before = cor.received.length;
    await cor.contactThreadChannel.sendTurn({ peerAddr: A.chatId.pubKey, threadId: A.chatId.pubKey, text: 'dag Club', messageId: 'w-3' }).sent;
    const receipt = await until(async () => cor.received.slice(before).find((m) => m.payload?.messageId === 'w-3' && m.payload?.subtype === RECEIPT_MESSAGE) ?? null, { timeout: 20_000, step: 200 }).catch(() => null);
    expect(((await phone.contactThreadChannel.rehydrate(contactIdOf(cor.pubKey, aId))) ?? []).map((t) => t.text)).toContain('dag Club');
    expect(receipt?.from, `the receipt is from A (general: ${phone.pubKey.slice(0, 8)})`).toBe(A.chatId.pubKey);
  }, 60_000);

  it('what A wrote does not make Cor known to B', async () => {
    const before = cor.received.length;
    await cor.contactThreadChannel.sendTurn({ peerAddr: B.chatId.pubKey, threadId: B.chatId.pubKey, text: 'nog eens', messageId: 'w-4' }).sent;
    const held = await until(async () => (await requests(bId)).find((q) => q.turns?.some((x) => x.text === 'nog eens')) ?? null, { timeout: 15_000, step: 200 }).catch(() => null);
    expect(held, 'held at B').toBeTruthy();
    expect(((await phone.contactThreadChannel.rehydrate(contactIdOf(cor.pubKey, aId))) ?? []).map((t) => t.text)).not.toContain('nog eens');
    await new Promise((r) => { setTimeout(r, 1500); });
    expect(cor.received.slice(before).filter((m) => m.payload?.messageId === 'w-4'), 'no receipt for it from anyone').toEqual([]);
  }, 60_000);

  it('the general persona is behind the wall too: Cor writes to its address, and it is a request there', async () => {
    const G = phone.pubKey;
    await cor.agent.callSkill('pinboard', 'addContact', { webid: G, pubKey: G, displayName: 'Algemeen' });
    await cor.contactThreadChannel.sendTurn({ peerAddr: G, threadId: G, text: 'hoi algemeen', messageId: 'w-5' }).sent;
    const held = await until(async () => (await requests()).find((q) => q.turns?.some((x) => x.text === 'hoi algemeen')) ?? null, { timeout: 15_000, step: 200 }).catch(() => null);
    expect(held, 'held at the general persona').toBeTruthy();
    expect(((await phone.contactThreadChannel.rehydrate(cor.pubKey)) ?? []).map((t) => t.text)).not.toContain('hoi algemeen');
  }, 60_000);

  it('each address of mine asks its own persona; no address is the general one; an address that is not mine knows nobody', async () => {
    const known = (to) => phone.agent.messageRequests.isKnown(cor.pubKey, to);
    const kept = (to) => phone.agent.isKeptContact(cor.pubKey, to);
    expect(A.personIdentity?.pubKey, 'A has a person address').toBeTruthy();
    for (const to of [A.chatId.pubKey, A.personIdentity.pubKey]) expect([await known(to), await kept(to)], 'Cor is A\'s contact').toEqual([true, true]);
    for (const to of [B.chatId.pubKey, B.personIdentity.pubKey, phone.pubKey, null, 'an-address-that-is-not-mine']) expect([await known(to), await kept(to)], `asked at ${to}`).toEqual([false, false]);
  });
});
