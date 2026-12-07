/**
 * TWO RE-KEYS BEFORE A MEMBER TOOK THE FIRST ONE. The device-revocation ceremony re-keys the persona in each circle:
 * the next circle address is introduced from the current one, then the current one is retired. A member that has not
 * yet admitted the first new address when the second re-key comes (its phone was off, or its own record lagged ~1.7 s
 * on a loaded runner, measured 2026-12-05) receives the second introduction from an address it does not know, while
 * the one it does know is already retired. The member must still end at the newest address.
 *
 * B is taken off the bus for both ceremonies: A holds what it sends and hands it over when B is back, in order.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown, goOffline, goOnline,
} from './support/pairRealAgents.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { rosterBindingVerifier, makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { EventLog } from '../src/eventLog.js';

const GROUP = 'circle-two-rekeys-away';
const rowFor = async (node, webid) => {
  const res = await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP });
  return (res?.members ?? []).find((m) => m.webid === webid) ?? null;
};
const live = (row) => [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);

describe('two re-keys while a member is away', () => {
  let A; let B;

  beforeAll(async () => {
    const logOpts = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
    const bRef = {};
    const productionBinding = rosterBindingVerifier((app, op, args) => bRef.node.agent.callSkill(app, op, args));
    [A, B] = await Promise.all([
      bootRealAgentNode('A', { agentOpts: logOpts() }),
      bootRealAgentNode('B', { agentOpts: logOpts(), verifyChatBinding: productionBinding }),
    ]);
    bRef.node = B;
    await connectNodesOverBus([A, B]);
    await pairCircle(A, B, { groupId: GROUP, name: 'Twee keer', handle: 'bea' });
    const onMembership = makeMembershipPeerHandler({ rail: B.agent.membershipRail });
    const prior = B._routerRef.fn;
    B._routerRef.fn = (env) => (env?.payload?.subtype === MEMBERSHIP_BROADCAST ? onMembership(env.from, env.payload) : prior?.(env));
  }, 120_000);

  afterAll(async () => { await teardown(A, B); });

  it('the member ends at the newest address, and the ones before it are gone', async () => {
    const own = ownAnnouncementFor({ agent: A.agent, circleId: GROUP });
    for (const node of [A, B]) {
      expect((await node.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: GROUP, memberWebid: A.pubKey, ...own }))?.ok).toBe(true);
    }
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const first = A.agent.circleAddressFor(GROUP);
    // the first ceremony on a root-custody device cuts it over; let B take whatever that moved before going away
    const cut = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-0' });
    expect(cut.ok, JSON.stringify(cut)).toBe(true);
    const settled = A.agent.circleAddressFor(GROUP);
    expect(await until(async () => (live(await rowFor(B, A.pubKey)).includes(settled) ? true : null), { timeout: 15000, step: 100 }),
      `B never took ${settled.slice(0, 8)} (first was ${first.slice(0, 8)})`).toBe(true);

    await goOffline(B);
    const one = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-1', circleIds: [GROUP] });
    expect(one.rekey?.ok, JSON.stringify(one.rekey)).toBe(true);
    const mid = A.agent.circleAddressFor(GROUP);
    const two = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-2', circleIds: [GROUP] });
    expect(two.rekey?.ok, JSON.stringify(two.rekey)).toBe(true);
    const newest = A.agent.circleAddressFor(GROUP);
    expect(new Set([settled, mid, newest]).size, 'the two ceremonies did not move the persona twice').toBe(3);
    await goOnline(B, { announceTo: A });

    const ok = await until(async () => {
      const l = live(await rowFor(B, A.pubKey));
      return l.includes(newest) && !l.includes(settled) && !l.includes(mid) ? true : null;
    }, { timeout: 30000, step: 200 });
    const row = await rowFor(B, A.pubKey);
    const name = (a) => ({ [settled]: 'settled', [mid]: 'mid', [newest]: 'newest' }[a] ?? a.slice(0, 8));
    expect(ok, `B holds for A: ${JSON.stringify(live(row).map(name))}, retired ${JSON.stringify((row?.retiredAddresses ?? []).map((r) => name(r?.address ?? r)))}`).toBe(true);
  }, 180_000);
});
