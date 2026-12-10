/**
 * A CIRCLE MADE HERE IS RECORDED ON THE RELAY IT RIDES, as a joined one is. A join records its circle on the relay the
 * invite named; a circle made by the wizard was recorded on no point, so its founder's sends named no route: a circle
 * send was narrowed to nothing, and a direct message to a member was tried on EVERY relay of the founder's own. A relay
 * the member is not on then learned who the founder writes to.
 *
 * Cato founds a circle on relay 1 and is also on relay 2 (a point he added himself). Bea joins over relay 1. The harness
 * is composed as a shell: a points store per device, the agent's `circlePointsFor` read from it.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, teardown } from '../support/pairRealAgents.js';
import { circleRelayUrls } from '../../src/v2/connectionPoints.js';

const CIRCLE = 'made-circle-point';
const SEND = { hold: true, firstSendTimeoutMs: 3000, retryDelays: [] };

describe('a circle made by the wizard records its connection point', () => {
  let relay1; let relay2; let cato; let bea;

  beforeAll(async () => {
    [relay1, relay2] = await Promise.all([startJourneyRelay(), startJourneyRelay()]);
    [cato, bea] = await Promise.all([bootRealAgentNode('cato'), bootRealAgentNode('bea')]);
    await connectNodesOverRelay([cato, bea], { relayUrl: relay1.url });
    await createCircle(cato, { groupId: CIRCLE, name: 'Thuis' });
    expect((await joinExistingCircle(cato, bea, { groupId: CIRCLE, handle: 'bea' })).joined.ok).toBe(true);
    await bindCircleAddresses([cato, bea], CIRCLE);
    expect((await cato.agent.addRelay(relay2.url)).ok, 'Cato is on a second relay of his own').toBe(true);
  }, 120_000);

  afterAll(async () => {
    await teardown(cato, bea);
    for (const r of [relay1, relay2]) { try { await r?.close?.(); } catch { /* */ } }
  });

  it('the founder\'s device holds the circle on the relay it was made on, as the joiner\'s does', () => {
    expect(circleRelayUrls(bea.points.list(), CIRCLE), 'the joiner: from the invite').toEqual([relay1.url]);
    expect(circleRelayUrls(cato.points.list(), CIRCLE), 'the founder: from the create').toEqual([relay1.url]);
  });

  it('a message to a member who is away, spoken as the person, is not tried on the founder\'s other relay', async () => {
    await bea.agent.relays.remove(relay1.url);   // Bea is away: her one socket is closed
    const frames = [];
    const stop = relay2.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push(JSON.parse(String(raw))); } catch { /* binary */ } } });
    await cato.agent.sendPeerMessage(bea.pubKey, { type: 'p2p-chat', msgId: 'dm-away', ts: Date.now(), text: 'ben je er' }, { ...SEND, asPerson: true }).catch(() => null);
    await new Promise((r) => { setTimeout(r, 2000); });
    stop();
    expect(frames.filter((f) => f?.type === 'send').map((f) => f.to), 'relay 2 sees no message for Bea').toEqual([]);
  }, 60_000);
});
