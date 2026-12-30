/**
 * WHO A CIRCLE'S HISTORY IS SERVED TO. A catch-up request can arrive at a circle address, where the door asks the roster,
 * and at a person's own address, where anyone may write. At both, only a live address on that circle's roster (or another
 * device of the person) gets an answer; nobody else gets one, not even an empty one.
 */
import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../src/eventLog.js';
import { buildCircleLanes } from '../src/v2/circleLanes.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';

const LANES = ['chat', 'membership', 'key', 'items', 'governance'];
const request = (lane) => `circle-${lane}-catchup-request`;

describe('over a relay: two members and a stranger', () => {
  let relay; let anne; let bea; let stranger; let circle;
  const got = new Map();
  beforeAll(async () => {
    relay = await startJourneyRelay();
    const opts = () => ({ agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
    anne = await bootRealAgentNode('serve-a', opts()); bea = await bootRealAgentNode('serve-b', opts()); stranger = await bootRealAgentNode('serve-s', opts());
    await connectNodesOverRelay([anne, bea, stranger], { relayUrl: relay.url });
    ({ groupId: circle } = await pairCircle(anne, bea, { name: 'Thuis', handle: 'bea' }));
    await bindCircleAddresses([anne, bea], circle);
    await sendCircleChat(bea, { groupId: circle, msgId: 'line-1', text: 'alleen voor leden' });
    for (const node of [anne, stranger]) {
      const was = node._routerRef.fn;
      got.set(node, []);
      node._routerRef.fn = (env) => { if (/catchup-(batch|offer)$/.test(env?.payload?.subtype ?? '')) got.get(node).push(env.payload); return was?.(env); };
    }
  }, 120_000);
  afterAll(async () => { await teardown(...[anne, bea, stranger].filter(Boolean)); await relay?.close?.(); });

  it('a member is answered', async () => {
    await anne.agent.sendPeerMessage(bea.agent.circleAddressFor(circle), { subtype: request('chat'), circleId: circle, answerEmpty: true }, { circleId: circle });
    expect(await until(() => (got.get(anne).some((p) => p.subtype.startsWith('circle-chat')) ? true : null), { timeout: 15_000, step: 100 }), 'the member got no answer').toBe(true);
  }, 60_000);

  it('a stranger is answered on no lane, at the person\'s own address or at the circle\'s', async () => {
    // never awaited: the circle address acknowledges nothing to a stranger
    for (const to of [bea.pubKey, bea.agent.circleAddressFor(circle)]) {
      for (const lane of LANES) stranger.agent.sa.peer.sendTo(to, { subtype: request(lane), circleId: circle, answerEmpty: true }).catch(() => {});
    }
    await new Promise((r) => { setTimeout(r, 5000); });
    expect(got.get(stranger).map((p) => p.subtype)).toEqual([]);
  }, 60_000);
});

describe('the lane table every shell builds', () => {
  const asked = async (mayServeCircle) => {
    const sent = [];
    const rail = (entryKind) => ({ entryKind, ingest: async () => ({ ok: true }), storedStatements: () => [], catchUpStatements: () => [] });
    const { handlers } = buildCircleLanes({ govRail: rail('governance'), agent: {
      membershipRail: rail('membership'), keyRail: rail('key'), itemsRail: rail('items'), chatRail: rail('chat'), callSkill: async () => ({}),
      sendPeerMessage: async (to, payload) => { sent.push(payload.subtype); }, ...(mayServeCircle ? { mayServeCircle } : {}),
    } });
    for (const lane of LANES) await handlers[request(lane)]('asker', { subtype: request(lane), circleId: 'c1', answerEmpty: true });
    return sent.sort();
  };
  it('serves who the agent says may speak there, on every lane', async () => {
    expect(await asked(async (from, circleId) => from === 'asker' && circleId === 'c1')).toEqual(LANES.map((l) => `circle-${l}-catchup-batch`).sort());
  });
  it('serves nobody else, and nobody at all where the agent cannot say', async () => {
    expect(await asked(async () => false)).toEqual([]);
    expect(await asked(null)).toEqual([]);
  });
});
