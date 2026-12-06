/**
 * THE MALICIOUS CLIENTS' CASES AS JOURNEYS, over a real relay: an adversary node (test/support/adversaryNode.js) is a
 * real member that misbehaves on purpose; an honest member's device is where each gate binds. Each journey names its
 * gate and was seen red with that gate taken out.
 *
 *   - announces an address it does not hold (a co-member's), with its own member key signing for it: the honest roster
 *     does not put that address on the adversary's row, and the co-member keeps it. FOUR gates, each enough alone (seen:
 *     the journey stays green with any one of them left, and goes red only with all four out): the receiver's check of
 *     the address proof (`makeCircleAddressAnnouncePeerHandler`), the record's own check of it (`recordCircleAddress`),
 *     the record's refusal of an address another member's row holds (`address-held-by-another-member`), and the roster
 *     fold's re-check of every link proof (`deriveRoster`). Taking one out is not a hole; this journey is what says so.
 *   - forks its key chain (an admin, who may rotate): two contradictory rotations off one parent, both sent to a member.
 *     Both arrive and are stored (the sender is a member: no sender check refuses it); the member's key chain trusts
 *     neither, and keeps what came before the split. Gate: the key lane's fork detection (`keyEventsFromRail`).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown, sealCircleViaProducer } from './support/pairRealAgents.js';
import { keyEventsFromRail } from '../src/v2/keyRail.js';
import { bootAdversaryNode } from './support/adversaryNode.js';

const G = 'adversary-node';
const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });

/** `node`'s roster row for `webid` in G, or null. */
async function rowOf(node, webid) {
  const rows = (await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G }))?.members ?? [];
  return rows.find((m) => m.webid === webid) ?? null;
}
const addressesOf = (row) => [...new Set([...(row?.circleAddresses ?? []), row?.circleAddress].filter(Boolean))];

describe('the adversary node: the malicious clients\' cases as journeys', () => {
  let relay; let olga; let bea; let mal;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    olga = await bootRealAgentNode('olga', { agentOpts: log() });
    bea = await bootRealAgentNode('bea', { agentOpts: log() });
    mal = await bootAdversaryNode('mal', { agentOpts: log() });
    await connectNodesOverRelay([olga, bea, mal], { relayUrl: relay.url });
    await createCircle(olga, { groupId: G, name: 'Tegen' });
    await joinExistingCircle(olga, bea, { groupId: G, handle: 'bea' });
    await joinExistingCircle(olga, mal, { groupId: G, handle: 'mal' });
    await bindCircleAddresses([olga, bea, mal], G);
  }, 180_000);

  afterAll(async () => {
    await teardown(olga, bea, mal);
    await relay?.close?.();
  });

  it('positive control: the adversary\'s OWN address is on its row at Olga (the announce path carries)', async () => {
    const own = mal.agent.circleAddressFor(G);
    expect(own, 'the adversary has no address in the circle').toBeTruthy();
    expect(await until(async () => (addressesOf(await rowOf(olga, mal.pubKey)).includes(own) ? true : null), { timeout: 20_000, step: 200 }),
      `Olga never recorded the adversary's own address: ${JSON.stringify(await rowOf(olga, mal.pubKey))}`).toBe(true);
  }, 60_000);

  it('announces an address it does not hold (Bea\'s): Olga does not put it on the adversary\'s row, and Bea keeps it', async () => {
    const beas = bea.agent.circleAddressFor(G);
    expect(await until(async () => (addressesOf(await rowOf(olga, bea.pubKey)).includes(beas) ? true : null), { timeout: 20_000, step: 200 }),
      'Olga does not know Bea\'s address yet: the case proves nothing').toBe(true);
    // what reaches Olga's router: the forged announce must ARRIVE, or a clean roster proves nothing
    const heard = [];
    const route = olga._routerRef.fn;
    olga._routerRef.fn = (env) => {
      const p = env?.payload;
      if (p?.subtype === 'circle-address-announce' && (p.announcements ?? []).some((a) => a?.circleAddress === beas)) heard.push(p.msgId);
      return route(env);
    };
    let sent = 0;
    try {
      ({ sent } = await mal.adversary.announceAddressItDoesNotHold({ circleId: G, address: beas, to: [olga.agent.circleAddressFor(G)] }));
      expect(sent, 'the forged announce was not sent: the case proves nothing').toBeGreaterThan(0);
      expect(await until(() => (heard.length ? true : null), { timeout: 15_000, step: 100 }), 'the forged announce never reached Olga: the case proves nothing').toBe(true);
      await new Promise((r) => setTimeout(r, 1500));   // the handler judges it
    } finally { olga._routerRef.fn = route; }
    expect(addressesOf(await rowOf(olga, mal.pubKey)), 'Olga put Bea\'s address on the adversary\'s row').not.toContain(beas);
    expect(addressesOf(await rowOf(olga, bea.pubKey)), 'Bea lost her own address at Olga').toContain(beas);
  }, 60_000);
});

describe('the adversary node forks its key chain', () => {
  const C = 'adversary-fork';
  let relay; let mal; let bea;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    mal = await bootAdversaryNode('mal-admin', { agentOpts: log() });
    bea = await bootRealAgentNode('bea-fork', { agentOpts: log() });
    await connectNodesOverRelay([mal, bea], { relayUrl: relay.url });
    await createCircle(mal, { groupId: C, name: 'Vork' });
    await joinExistingCircle(mal, bea, { groupId: C, handle: 'bea' });
    await bindCircleAddresses([mal, bea], C);
    await sealCircleViaProducer({ admin: mal, members: [bea], groupId: C });
  }, 180_000);

  afterAll(async () => {
    await teardown(mal, bea);
    await relay?.close?.();
  });

  it('two rotations off one parent reach Bea; her key chain trusts neither and keeps what came before', async () => {
    const held = (hash) => (bea.agent.keyRail.storedStatements(C) ?? []).some((st) => st?.body?.hash === hash);
    const { a, b, parent, sent } = await mal.adversary.forkKeyChain({ circleId: C, to: [bea.agent.circleAddressFor(C)] });
    expect(sent, 'the fork was not sent: the case proves nothing').toBe(2);
    expect(await until(() => (held(a.body.hash) && held(b.body.hash) ? true : null), { timeout: 20_000, step: 200 }),
      'both halves of the fork never reached Bea\'s key lane: the case proves nothing').toBe(true);
    expect(held(parent), 'Bea does not hold the statement the fork splits from').toBe(true);
    const events = await keyEventsFromRail(bea.agent.keyRail, C);
    expect(events.filter((e) => e?.fork), `Bea's key chain trusts a half of the fork: ${JSON.stringify(events.map((e) => [e?.version, e?.fork ?? null]))}`).toEqual([]);
    expect(events.length, 'Bea dropped what came before the fork too').toBeGreaterThan(0);
  }, 60_000);
});
