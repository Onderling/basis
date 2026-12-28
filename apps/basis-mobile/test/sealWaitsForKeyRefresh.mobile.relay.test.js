/**
 * A POST MADE WHILE THE ROTATION IS IN THE LANE BUT NOT YET IN THE KEY STORE (three phones on one relay, no pod).
 * Anna removes Cato; the key rotates. Bram's phone has the rotation's statement in its event log while the store his
 * seal reads is still being refreshed from the lane (held here for a few seconds, so the slow order is the order every
 * run). Bram posts in that moment. The post waits for the refresh and is sealed under the new version: Cato, removed,
 * cannot open it; Anna reads it.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { startJourneyRelay } from '../../basis/test/support/testRelay.js';
import { createCircle, joinExistingCircle, until } from '../../basis/test/support/pairRealAgents.js';
import { policyPatchFromState } from '../../basis/src/core/wizards/createGroupState.js';
import { bootMobileNode } from './support/mobileNode.js';

describe('a post in the moment between the rotation and the key store\'s refresh', () => {
  let relay; let anna; let bram; let cato;
  afterAll(async () => {
    for (const n of [anna, bram, cato]) { try { await n?.dispose?.(); } catch { /* */ } }
    try { await relay?.close?.(); } catch { /* */ }
  });

  it('is sealed under the new version: the removed member cannot open it, the founder reads it', async () => {
    let G;
    relay = await startJourneyRelay();
    anna = await bootMobileNode({ name: 'anna', relayUrl: relay.url });
    const { state: made } = await createCircle(anna, { setId: (id) => { G = id; }, name: 'Wissel', handle: 'anna' });
    await anna.persistPolicy(G, policyPatchFromState(made));
    expect(await until(() => anna.eventLog.query({}).some((e) => e?.type === 'governance' && JSON.stringify(e).includes(G) && /policy-update/.test(JSON.stringify(e))), { timeout: 15_000, step: 200 })).toBe(true);
    await anna.openCircle(G);
    await anna.bundle.registerCirclePresence?.([G]);
    bram = await bootMobileNode({ name: 'bram', relayUrl: relay.url });
    cato = await bootMobileNode({ name: 'cato', relayUrl: relay.url });
    for (const n of [bram, cato]) { n.sendPeerRedeem = n.bundle.sendPeerRedeem; n.onJoined = n.bundle.onCircleJoined; }
    for (const [n, h] of [[bram, 'bram'], [cato, 'cato']]) {
      const j = await joinExistingCircle(anna, n, { groupId: G, handle: h });
      expect(j.joined?.ok, JSON.stringify(j.joined)).toBe(true);
    }
    for (const n of [bram, cato]) expect(await until(async () => (await n.policyOf(G))?.storagePosture === 'p2', { timeout: 30_000, step: 500 }), `${n.name} holds the circle as sealed`).toBe(true);
    await bram.openCircle(G);
    const postAs = async (node, text) => { for (let i = 0; i < 40; i += 1) { const r = await (await node.circleCall(G))('pinboard', 'postRequest', { intent: 'ask', text, groupId: G }).catch((e) => ({ thrown: e?.message })); if (r?.ok) return r; await new Promise((res) => { setTimeout(res, 500); }); } return null; };
    const sealedOf = (r) => String(r?.message ?? '').replace(/^.*Posted:\s*/, '');
    const before = await postAs(bram, 'voor de wissel');
    expect(before?.ok, 'Bram posts before the removal').toBe(true);
    // the control: Cato, still in, opens Bram's post (his opener works)
    expect(await until(async () => ((await cato.openSealed(G, sealedOf(before))) === 'voor de wissel' ? true : null), { timeout: 30_000, step: 500 }), 'Cato opens the post from before the removal').toBe(true);

    // A SLOW KEY STORE ON BRAM'S PHONE: each read of his key lane lands 3 s late (what load does to the verify)
    const rail = bram.agent.keyRail;
    const readVerifiedBodies = rail.readVerifiedBodies.bind(rail);
    rail.readVerifiedBodies = async (...a) => { const out = await readVerifiedBodies(...a); await new Promise((res) => { setTimeout(res, 3_000); }); return out; };

    const catoWebid = cato.agent.circleSelf?.(G)?.webid ?? cato.pubKey;
    const removed = await anna.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: catoWebid, reason: 'test' });
    expect(removed?.ok ?? !removed?.error, `the removal: ${JSON.stringify(removed)}`).toBeTruthy();
    const keyVersions = (n) => n.eventLog.query({}).filter((e) => e?.type === 'key-event' && JSON.stringify(e).includes(G)).map((e) => (e.payload?.event ?? e.payload?.body?.payload?.event ?? e.payload)?.version ?? null);
    expect(await until(() => keyVersions(bram).includes(2), { timeout: 30_000, step: 100 }), `Bram's event log holds version 2: ${JSON.stringify(keyVersions(bram))}`).toBe(true);
    // THE WINDOW: the statement is in his log, his key store (what the seal reads) still shows version 1
    expect(bram.keyStoreVersion(G), 'the window: Bram\'s key store does not show version 2 yet').toBe(1);

    const after = await postAs(bram, 'na de wissel');
    expect(after?.ok, 'Bram posts in the window').toBe(true);
    expect(await cato.openSealed(G, sealedOf(after)), 'Cato opens Bram\'s post from the window: it was sealed under the old version').toBeNull();
    const texts = async (node) => ((await (await node.circleCall(G))('pinboard', 'listFeed', { groupId: G }).catch(() => null))?.items ?? []).map((i) => i?.text ?? '').filter(Boolean);
    expect(await until(async () => ((await texts(anna)).includes('na de wissel') ? true : null), { timeout: 20_000, step: 500 }), `Anna reads it: ${JSON.stringify(await texts(anna))}`).toBe(true);
  }, 240_000);
});
