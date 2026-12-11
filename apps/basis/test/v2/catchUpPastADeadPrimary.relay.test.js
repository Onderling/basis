/**
 * A CATCH-UP REACHES A MEMBER WHOSE PRIMARY ADDRESS IS DEAD.
 *
 * Anna has two addresses in the circle and the primary one belongs to a device that is gone (a lost phone, not retired
 * yet). A request sent there waits out its greeting and is then held; nobody answers. Bea missed a statement of Anna's
 * and asks for it; Anna's living address is on the same row, behind the primary, and is asked at the same moment.
 *
 * Over a real relay with the real factory.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, readRoster, until, teardown } from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { primeCircleSecurity } from '../../src/v2/circleSecurityPriming.js';
import { MEMBERSHIP_BROADCAST } from '../../src/v2/membershipRail.js';
import { EventLog } from '../../src/eventLog.js';

const CIRCLE = 'circle-dead-primary';
const NAME = 'Anna Heel';
const settle = (ms = 1500) => new Promise((r) => setTimeout(r, ms));

describe('a member whose primary address is dead', () => {
  let relay; let anna; let bea;
  const annaOnBea = async () => (await readRoster(bea, CIRCLE)).find((m) => m?.webid === anna.pubKey) ?? null;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    const opts = () => ({ agentOpts: { allowAddressFallback: false, deviceLog: new EventLog({ initial: [], muted: [] }) } });
    [anna, bea] = await Promise.all(['anna', 'bea'].map((n) => bootRealAgentNode(n, opts())));
    await connectNodesOverRelay([anna, bea], { relayUrl: relay.url });
    await createCircle(anna, { groupId: CIRCLE, name: 'C' });
    expect((await joinExistingCircle(anna, bea, { groupId: CIRCLE, handle: 'bea' })).joined.ok).toBe(true);
    for (const n of [anna, bea]) { await bindCircleAddresses([n], CIRCLE); await primeCircleSecurity({ agent: n.agent, onWarn: () => {} }); }
    await settle();
    for (const n of [anna, bea]) await bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE });
  }, 120_000);

  afterAll(async () => {
    try { await teardown(anna, bea); } catch { /* */ }
    try { await relay?.stop?.(); } catch { /* */ }
  });

  it('is asked at the living address too, and what was missed arrives', async () => {
    // Bea misses Anna's statement
    const hear = bea._routerRef.fn;
    bea._routerRef.fn = (env) => (env?.payload?.subtype === MEMBERSHIP_BROADCAST ? undefined : hear?.(env));
    await anna.agent.emitMemberProps({ circleIds: [CIRCLE], props: { displayName: NAME } });
    await settle();
    bea._routerRef.fn = hear;
    expect((await annaOnBea())?.displayName, 'the statement was missed').not.toBe(NAME);

    // Anna's primary on Bea's row is the address of a device nobody runs any more
    const seed = new Uint8Array(randomBytes(32));
    const gone = deriveCircleAddress(seed, CIRCLE);
    await bea.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', {
      groupId: CIRCLE, memberWebid: anna.pubKey, circleAddress: gone, primary: true,
      circleAddressProof: signCircleLinkFromSeed(seed, CIRCLE, CIRCLE, gone, anna.pubKey),
    });
    const row = await annaOnBea();
    expect(row.circleAddress, 'the dead address is the primary').toBe(gone);
    expect(row.circleAddresses, 'the living one is behind it').toContain(anna.agent.circleAddressFor(CIRCLE));

    // not awaited: the ask ends only when the dead address's greeting has run out
    const asking = bea.membershipCatchUp.requestCircle(CIRCLE, { callSkill: (a, o, g) => bea.agent.callSkill(a, o, g) });
    const named = await until(async () => ((await annaOnBea())?.displayName === NAME ? true : null), { timeout: 15_000, step: 300 });
    expect(named, 'the missed statement arrived, without waiting for the dead address').toBe(true);
    await asking;
  }, 60_000);
});
