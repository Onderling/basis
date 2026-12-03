/**
 * A CARD SHARED IN NEARBY MAKES SOMEONE YOU CAN WRITE TO. Two phones (2026-11-27 and again 2026-12-03, with a probe):
 * Fair shares her card in the Nearby room, Tess receives it, the contact thread opens and the contact row is there —
 * and Tess's first line to Fair is held as 'unknown-address', then refused: "this device does not know who that
 * address is. Add their card first". The send gate lets a person-key send through for a contact in the CONTACT BOOK
 * (pinboard `listContacts`, `keptContactOf`); the phone keeps a Nearby card in its PEER GRAPH only (CircleLauncherScreen's
 * reach handler), which the gate never reads. A shared circle hides it: the address is then a roster member's.
 *
 * The real agents over a real relay; the card is received as the room binding receives it (`receiveReach`) and kept as
 * the phone keeps it today. RED until a Nearby card lands where the send gate looks.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { PeerGraph } from '@onderling/core';
import { startJourneyRelay } from './support/testRelay.js';
import { receiveReach, REACH_MESSAGE } from '../src/v2/nearbyRoomBinding.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from './support/pairRealAgents.js';

const requestsOf = async (node) => (await node.agent.callSkill('pinboard', 'listMessageRequests', {}))?.requests ?? [];
const boot = (label) => bootRealAgentNode(label, { itemsLane: true, contactChannel: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() } });

describe('a Nearby card, then the first direct line to that contact', () => {
  let relay; let tess; let fair;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    [tess, fair] = await Promise.all([boot('tess'), boot('fair')]);
    await connectNodesOverRelay([tess, fair], { relayUrl: relay.url });
  }, 120_000);
  afterAll(async () => { await teardown(tess, fair); await relay?.close?.(); });

  it('the first line goes, and Fair receives it', async () => {
    // Fair's card, as she shares it in the room: her room self's own address, and how to reach her
    const fairAddress = fair.agent.nearbyRoomOwnerOf?.('default') ?? fair.pubKey;
    const card = receiveReach({ subtype: REACH_MESSAGE, reach: { address: fairAddress, transports: { relay: { url: relay.url } }, wantBack: true } }, 'fair-room-key');
    expect(card?.address).toBe(fairAddress);
    // ...kept as the phone keeps it today (the reach handler's upsert into the bundle's peer graph)
    const peerGraph = new PeerGraph();
    await peerGraph.upsert({ type: 'native', pubKey: card.address, name: 'Fair', transports: card.transports, reachable: true, nearby: true });

    const t = tess.contactThreadChannel.sendTurn({ peerAddr: card.address, text: 'Hoi Fair, eerste regel', messageId: 'tess-first-1' });
    const sent = await t.sent.catch((e) => ({ error: String(e?.message ?? e) }));
    expect(JSON.stringify(sent), 'the first line to a contact made by a Nearby card is held as an unknown address').not.toMatch(/unknown-address/);
    expect(await until(async () => ((await requestsOf(fair)).some((q) => q.from === tess.pubKey) ? true : null), { timeout: 20_000, step: 300 }),
      'Fair never got the first line').toBe(true);
  }, 60_000);
});
