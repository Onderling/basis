/**
 * "STOP SHARING" WHILE A MEMBER OF THE OTHER CIRCLE IS AWAY (two real agents on the in-process bus, which can take one
 * of them offline; the share itself over a relay is shareOverTheCircleStore.relay.test.js). Anna shares a list from a circle of her own (unsealed, so
 * the share is a plain pointer) into the one Bea is in, then stops sharing while Bea's device is offline. When Bea is
 * back the pointer is gone on her device too, her open screen hears that the circle changed (a removed row is a change
 * of the circle, as a landed one is), and Bea's old copy of the row does not serve the pointer back to Anna.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { circleListsOverAgent } from '../src/v2/circleListsService.js';
import { bootRealAgentNode, connectNodesOverBus, pairCircle, bindCircleAddresses, createCircle, goOffline, goOnline, until, teardown } from './support/pairRealAgents.js';
import { shareItemAcrossCircles, revokeItemShare } from '../src/v2/circleShare.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';

describe('stop sharing while a member of the other circle is away', () => {
  let A; let B;
  afterAll(async () => { await teardown(A, B); });

  it('the pointer is gone on every device once the member is back, and it does not come back', async () => {
    A = await bootRealAgentNode('anna-stop', { itemsLane: true });
    B = await bootRealAgentNode('bea-stop', { itemsLane: true });
    await connectNodesOverBus([A, B]);
    let G; let S;
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Samen', handle: 'bea' });
    await bindCircleAddresses([A, B], G);
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: G })));
    await createCircle(A, { setId: (id) => { S = id; }, name: 'Eigen' });
    await Promise.all([A.agent.ensureCircleSync(G), B.agent.ensureCircleSync(G), A.agent.ensureCircleSync(S)]);

    const svc = circleListsOverAgent(() => A.agent);
    const resolveService = async () => svc;
    const policyOf = async () => ({ sharePosture: 'canonical', storagePosture: 'p0' });
    const own = await svc.createList(S, 'te delen', A.pubKey);
    const done = await shareItemAcrossCircles({ resolveService, policyOf, itemId: own.id, fromCircleId: S, toCircleId: G, by: A.pubKey });
    expect(done?.ok, `the share: ${JSON.stringify(done)}`).toBe(true);

    const refsIn = async (node) => ((await node.agent.circleStoreFor(G)?.list?.()) ?? [])
      .filter((it) => it?.type === 'shared-ref').map((it) => it.sourceId);
    expect(await until(async () => ((await refsIn(B)).includes(own.id) ? true : null), { timeout: 30_000, step: 500 }), 'Bea never had the share: the case proves nothing').toBe(true);

    // Bea's open screen listens for changes of the circle; a change counts only if, when it is heard, the pointer is gone
    // (so another landing during the catch-up cannot answer for the removal)
    const removalHeard = [];
    const stopListening = B.agent.onCircleChanged((circleId) => {
      if (circleId === G) removalHeard.push(refsIn(B).then((refs) => !refs.includes(own.id)));
    });

    await goOffline(B);
    const r = await revokeItemShare({ resolveService, policyOf, itemId: own.id, fromCircleId: S, toCircleId: G, wholeShare: true });
    expect(r).toMatchObject({ ok: true, pointerOnly: true });
    expect(await refsIn(A), 'the pointer is gone on Anna\'s device').not.toContain(own.id);
    expect(await refsIn(B), 'Bea was not away: the case proves nothing').toContain(own.id);

    await goOnline(B, { announceTo: A });
    expect(await until(async () => (!(await refsIn(B)).includes(own.id) ? true : null), { timeout: 30_000, step: 500 }), `the pointer is still on Bea's device: ${JSON.stringify(await refsIn(B))}`).toBe(true);
    expect((await Promise.all(removalHeard)).some(Boolean), 'Bea\'s open screen did not hear the removal').toBe(true);
    stopListening();

    // a while later the pointer has not come back on either device (a pause, not a wait on a catch-up answer: the
    // catch-up both ways runs within it on the bus)
    await new Promise((res) => { setTimeout(res, 6000); });
    expect(await refsIn(A), 'Bea\'s old row served the pointer back to Anna').not.toContain(own.id);
    expect(await refsIn(B)).not.toContain(own.id);
  }, 180_000);
});
