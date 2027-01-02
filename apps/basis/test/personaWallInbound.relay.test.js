/**
 * THE INBOUND DOOR, OVER A REAL RELAY. Cor is a contact of persona Club on the phone and sends an invite to Club's
 * address. It travels the production receive path (`connectPeerTransport`, the one door that asks which self owns the
 * address) into the shared inbound table every shell composes: the appointment is Club's, not the general persona's.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { buildInboundWiring } from '../src/v2/inboundWiring.js';
import { makePeerRouter } from '../src/core/handlers/peerRouter.js';

const QUIET = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

describe('an invite to a persona\'s address, over a relay', () => {
  let relay; let phone; let cor; let club; let clubId; const seen = [];

  beforeAll(async () => {
    relay = await startJourneyRelay();
    phone = await bootRealAgentNode('phone', { contactChannel: true, pairRoster: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    cor = await bootRealAgentNode('cor', { contactChannel: true, pairRoster: true, agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });
    await connectNodesOverRelay([phone, cor], { relayUrl: relay.url });
    clubId = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Club' })).id;
    club = phone.agent.persona(clubId);
    await phone.agent.sa.relays.add(relay.url, { identity: club.chatId, awaitReady: true });
    await phone.agent.callSkill('pinboard', 'addContact', { webid: cor.pubKey, pubKey: cor.pubKey, displayName: 'Cor' });
    expect((await phone.agent.callSkill('pinboard', 'setContactPersona', { webid: cor.pubKey, persona: clubId }))?.error ?? null).toBe(null);
    await cor.agent.callSkill('pinboard', 'addContact', { webid: club.chatId.pubKey, pubKey: club.chatId.pubKey, displayName: 'Club' });
    // the phone's router: the shared inbound table, as every shell composes it, behind the agent's one door
    const { handlers } = buildInboundWiring({
      agent: phone.agent, callSkill: (app, op, args, ctx) => phone.agent.callSkill(app, op, args, ctx), logger: QUIET,
      contactChannel: phone.contactThreadChannel, onContactReply: () => {},
      calendar: { addMainBubble: () => {} },
    });
    const router = makePeerRouter({ handlers, logger: QUIET });
    phone._routerRef.fn = (env) => { if (env.selfAt) seen.push(env.selfAt()); return router(env); };
  }, 120_000);
  afterAll(async () => { await teardown(phone, cor); await relay?.close?.(); });

  it('the appointment is Club\'s, and the door said so', async () => {
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const sent = await cor.agent.sendPeerMessage(club.chatId.pubKey, { type: 'p2p-chat', subtype: 'calendar-invite', sentAt: Date.now(), event: { id: 'ev-club', title: 'clubavond', startsAt } }).catch((e) => ({ err: String(e?.message ?? e) }));
    expect(sent?.delivered, JSON.stringify(sent)).toBe(true);
    const listed = async (ctx) => ((await phone.agent.callSkill('calendar', 'listEvents', {}, ctx))?.items ?? []);
    const ev = await until(async () => [...await listed({ actAs: club.chatId.pubKey }), ...await listed()].find((e) => e.title === 'clubavond') ?? null, { timeout: 15_000, step: 200 }).catch(() => null);
    expect(ev, 'the invite was kept').toBeTruthy();
    expect(ev.createdBy, 'kept as Club, not as the general persona').toBe(club.chatId.pubKey);
    expect((await Promise.all(seen)).find((s) => s?.id === clubId), 'the door handed it on as Club').toBeTruthy();
  }, 60_000);
});
