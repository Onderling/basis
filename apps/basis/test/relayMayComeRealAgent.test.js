/**
 * A REAL AGENT WITH NO CONNECTION POINT says no relay can come (the join is then told at once that one is needed);
 * connected to a relay, it says one can. Read off the agent itself (its relay status and its route explanation), as
 * the shells hand it to the redeem.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverRelay, teardown } from './support/pairRealAgents.js';
import { startJourneyRelay } from './support/testRelay.js';
import { relayMayCome } from '../src/core/handlers/groupRedeem.js';

describe('relayMayCome on a real agent', () => {
  let a; let b; let relay;
  afterAll(async () => { await teardown(a, b); await relay?.close?.(); });
  it('no point: false; on a relay: true', async () => {
    [a, b] = await Promise.all(['ana', 'bo'].map((n) => bootRealAgentNode(n)));
    expect(await relayMayCome(a.agent)(b.agent.pubKey ?? 'someone')).toBe(false);
    relay = await startJourneyRelay();
    await connectNodesOverRelay([a, b], { relayUrl: relay.url });
    expect(await relayMayCome(a.agent)(b.agent.pubKey ?? 'someone')).toBe(true);
  }, 60_000);
});
