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

describe('two personas on one device, one contact', () => {
  let relay; let phone; let cor; let A; let B; let aId; let bId;
  const requests = async () => ((await phone.agent.callSkill('pinboard', 'listMessageRequests', {}))?.requests ?? []);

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
    const held = await until(async () => (await requests()).find((q) => q.from === cor.pubKey) ?? null, { timeout: 8_000, step: 200 }).catch(() => null);
    await new Promise((r) => { setTimeout(r, 2500); });
    const back = JSON.stringify(cor.received.slice(before));
    const seen = {
      held: held ? { persona: held.persona ?? null } : null,
      inThread: ((await phone.contactThreadChannel.rehydrate(cor.pubKey)) ?? []).map((t) => t.text),
      backFromA: back.includes(A.chatId.pubKey), backFromGeneral: back.includes(phone.pubKey), back: cor.received.slice(before).map((m) => JSON.stringify(m).slice(0, 200)),
    };
    console.info('MEASURED', JSON.stringify(seen, null, 1));
    expect(seen.held?.persona, 'held as a request to B').toBe(bId);
    expect(seen.inThread, 'nothing in the thread A has with Cor').toEqual([]);
    expect(seen.backFromA || seen.backFromGeneral, 'an answer named another persona').toBe(false);
  }, 60_000);
});
