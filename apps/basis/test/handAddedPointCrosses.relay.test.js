/**
 * A CONNECTION POINT ADDED BY HAND, ON A DEVICE THAT STARTED WITH NONE, IS TAKEN UP WITH NO RESTART (phone walks
 * 2026-12-05). The phone boots with no relay: its agent connects with NKN alone. The person then adds a point by hand;
 * the shell's set-relay saves it and calls `connectPeerTransport` again with the relay. That second connect must put
 * the device on the relay as its primary, so the circle addresses can be registered there and a post crosses.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, teardown } from './support/pairRealAgents.js';
import { startJourneyRelay } from './support/testRelay.js';

// a client that connects at once and sends nowhere (as nknSwitchOps.test.js's)
function makeFakeNkn({ address = 'app.fake.hand' } = {}) {
  const instance = {
    addr: address, sends: [],
    handlers: { connect: [], message: [], error: [] },
    on(event, cb) { (this.handlers[event] ??= []).push(cb); },
    async send(to, payload) { this.sends.push({ to, payload }); },
    close() {},
  };
  return { Client: function () { queueMicrotask(() => { for (const cb of instance.handlers.connect) cb(); }); return instance; } };
}

let HAND_ADDED;   // the circle ids, as the helper mints them

describe('a point added by hand on a device that started with none', () => {
  let relay; let A; let B;
  afterAll(async () => { await teardown(A, B); await relay?.close?.(); });

  it('the second connect (set-relay) puts the device on the relay as its primary, and a circle crosses with no restart', async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('A-hand');
    B = await bootRealAgentNode('B-hand');
    const nknLib = makeFakeNkn();
    const onPeerMessage = (env) => A._routerRef.fn?.(env);
    // the phone's boot with no relay: NKN only
    await A.agent.connectPeerTransport({ nknLib, onPeerMessage });
    expect(A.agent.relay?.url ?? null, 'no relay at boot').toBe(null);
    // the person adds a point by hand: set-relay saves it and connects again, with the relay
    await A.agent.connectPeerTransport({ nknLib, onPeerMessage, relayUrl: relay.url, awaitRelayReady: true });
    expect(A.agent.relay?.url, 'the relay is the primary now').toBe(relay.url);
    expect(A.agent.relay?.supportsAliases, 'the presence step can register circle addresses on it').toBe(true);

    await connectNodesOverRelay([B], { relayUrl: relay.url });
    await createCircle(A, { setId: (id) => { HAND_ADDED = id; }, name: 'Hand' });
    await bindCircleAddresses([A], HAND_ADDED);
    await joinExistingCircle(A, B, { groupId: HAND_ADDED, handle: 'b' });
    const names = (await B.agent.callSkill('pinboard', 'listMyCircles', {}))?.names ?? {};
    expect(names[HAND_ADDED], 'B joined over the relay A took up with no restart').toBe('Hand');
  }, 120_000);
});
