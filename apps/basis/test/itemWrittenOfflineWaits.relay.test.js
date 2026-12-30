/**
 * AN ITEM WRITTEN WITHOUT A CONNECTION SAYS SO, AND STOPS SAYING IT WHEN IT GOES — over a real relay, through the real
 * agent. The relay goes away; Anna adds a task: her task's line says it waits (the fan held every copy on her device).
 * A relay comes back on the same address; the held copy goes out, and the line goes. Composed as a shell composes it:
 * the app's delivery map, the give-up consumers handed to the agent, the item follower over the agent's device log.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, until, teardown } from './support/pairRealAgents.js';
import { createAppDeliveryMap } from '../src/v2/deliveryState.js';
import { makeGiveUpConsumers } from '../src/v2/deliveryGiveUp.js';
import { followItemDelivery } from '../src/v2/itemDelivery.js';

describe('an item written with no connection: over a relay', () => {
  let relay; let A; let B; let C;
  afterAll(async () => { try { await teardown(A, B); } catch { /* best-effort */ } try { await relay?.close(); } catch { /* best-effort */ } });

  it('waits while every copy is held here, and the line goes when the copy goes out', async () => {
    relay = await startJourneyRelay();
    const port = Number(new URL(relay.url).port);
    const map = createAppDeliveryMap();
    [A, B] = await Promise.all([
      bootRealAgentNode('A', { itemsLane: true, agentOpts: { secureAgentOpts: makeGiveUpConsumers({ deliveryMap: map, onWarn: () => {} }) } }),
      bootRealAgentNode('B', { itemsLane: true }),
    ]);
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { C = id; }, name: 'Offline line', handle: 'bee' });
    const items = followItemDelivery({ eventLog: A.deviceLog, deliveryMap: map });

    const online = await A.agent.callSkill('tasks', 'addTask', { text: 'online', circleId: C });
    await new Promise((r) => setTimeout(r, 1500));
    expect(items.presentationOf(C, online.itemId), 'a task that left has no line').toBe(null);

    await relay.close();
    await new Promise((r) => setTimeout(r, 500));
    const offline = await A.agent.callSkill('tasks', 'addTask', { text: 'offline', circleId: C });
    expect(offline?.ok).toBe(true);
    expect(await until(() => items.presentationOf(C, offline.itemId)?.state === 'pending', { timeout: 5000 }), 'the offline task waits').toBeTruthy();
    // a noticeboard post rides the same lane: written offline, it waits too
    const post = await A.agent.callSkill('pinboard', 'postRequest', { groupId: C, text: 'wie heeft een ladder?', intent: 'ask' });
    const postId = post?.item?.id ?? post?.itemId ?? post?.id;
    expect(typeof postId, `the post's id (${JSON.stringify(post).slice(0, 160)})`).toBe('string');
    expect(await until(() => items.presentationOf(C, postId)?.state === 'pending', { timeout: 5000 }), 'the offline post waits').toBeTruthy();

    relay = await startJourneyRelay({ port });
    expect(await until(() => items.presentationOf(C, offline.itemId) === null, { timeout: 45_000 }), 'the line goes once the copy went out').toBeTruthy();
  }, 120_000);
});
