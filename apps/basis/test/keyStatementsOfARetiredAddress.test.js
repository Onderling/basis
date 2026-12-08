/**
 * A MEMBER WHO CATCHES UP AFTER A RE-KEY GETS THE KEY STATEMENTS THE OLD ADDRESS SIGNED BEFORE ITS RETIREMENT.
 *
 * A re-key retires the address a person signed with. A member that was away, whose catch-up brings the retirement
 * before the key lane, refused the key versions the old address signed while it was live: a retired address bound on
 * the key lane only by position, and a statement arriving has none. What was sealed under those versions was unreadable.
 * The key lane now binds such a version when the live chain builds on it (keyRail.js `liveVersionDescends`); the oldest
 * arrives before its live descendant, so the rail keeps it and judges it again when the descendant lands.
 *
 * Real agents over the bus: A seals the circle and re-keys while B is away; B takes the retirement first, then A's key
 * statements by its own router, oldest first.
 */
import { describe, it, expect, afterAll } from 'vitest';
import {
  bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown, goOffline, goOnline, bootSealedCircle,
} from './support/pairRealAgents.js';
import { KEY_STATEMENT_BROADCAST, keyEventsFromRail } from '../src/v2/keyRail.js';
import { ownAnnouncementFor } from '../src/v2/circleAddressAnnounce.js';
import { rosterBindingVerifier, makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';
import { EventLog } from '../src/eventLog.js';

const GROUP = 'circle-key-statements-retired';

async function scene() {
  const logOpts = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
  const bRef = {};
  const productionBinding = rosterBindingVerifier((app, op, args) => bRef.node.agent.callSkill(app, op, args));
  const [A, B] = await Promise.all([
    bootRealAgentNode('A', { agentOpts: logOpts() }),
    bootRealAgentNode('B', { agentOpts: logOpts(), verifyChatBinding: productionBinding }),
  ]);
  bRef.node = B;
  await connectNodesOverBus([A, B]);
  await pairCircle(A, B, { groupId: GROUP, name: 'Sleutels', handle: 'bea' });
  const onMembership = makeMembershipPeerHandler({ rail: B.agent.membershipRail });
  const prior = B._routerRef.fn;
  B._routerRef.fn = (env) => (env?.payload?.subtype === MEMBERSHIP_BROADCAST ? onMembership(env.from, env.payload) : prior?.(env));
  const own = ownAnnouncementFor({ agent: A.agent, circleId: GROUP });
  for (const node of [A, B]) {
    expect((await node.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: GROUP, memberWebid: A.pubKey, ...own }))?.ok).toBe(true);
  }
  const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  // the first ceremony on a root-custody device cuts it over; B takes that while present
  const cut = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-0' });
  expect(cut.ok, JSON.stringify(cut)).toBe(true);
  const settled = A.agent.circleAddressFor(GROUP);
  const live = (row) => [row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean);
  const rowOfA = async () => ((await B.agent.callSkill('pinboard', 'listGroupMembers', { groupId: GROUP }))?.members ?? []).find((m) => m.webid === A.pubKey) ?? null;
  expect(await until(async () => (live(await rowOfA()).includes(settled) ? true : null), { timeout: 15000, step: 100 })).toBe(true);

  // B away: A seals the circle (a key statement signed by the address it is at), then re-keys, retiring that address
  await goOffline(B);
  await bootSealedCircle({ admin: A, members: [B], groupId: GROUP });
  const keyBySettled = (A.agent.keyRail.storedStatements(GROUP) ?? []).filter((st) => st?.body?.author === settled);
  expect(keyBySettled.length, 'A signed no key statement as the address it then retired').toBeGreaterThan(0);
  const one = await A.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: 'gone-1', circleIds: [GROUP] });
  expect(one.rekey?.ok, JSON.stringify(one.rekey)).toBe(true);
  return { A, B, settled, rowOfA };
}

const versionsOf = async (node) => (await keyEventsFromRail(node.agent.keyRail, GROUP)).map((e) => `v${e.version}:${e.sealed}`).sort();

describe('key statements an address signed before its retirement, reaching a member after it', () => {
  const nodes = [];
  afterAll(async () => { await teardown(...nodes); });

  it('the member takes the retirement first, then the key lane by the fan: it ends with every version the admin holds', async () => {
    const s = await scene(); nodes.push(s.A, s.B);
    const { A, B } = s;
    // the retirement reaches B first (its membership catch-up), while still away
    for (const st of A.agent.membershipRail.storedStatements(GROUP) ?? []) await B.agent.membershipRail.ingest(GROUP, st);
    expect(((await s.rowOfA())?.retiredAddresses ?? []).map((r) => r?.address ?? r), 'B never folded the retirement').toContain(s.settled);
    // back, and A's key statements reach B as a fan does, oldest first, through B's own router
    await goOnline(B, { announceTo: A });
    for (const st of A.agent.keyRail.storedStatements(GROUP) ?? []) {
      await B._routerRef.fn({ from: A.agent.circleAddressFor(GROUP), payload: { subtype: KEY_STATEMENT_BROADCAST, circleId: GROUP, event: st } });
    }
    const want = await versionsOf(A);
    const ok = await until(async () => (JSON.stringify(await versionsOf(B)) === JSON.stringify(want) ? true : null), { timeout: 20000, step: 200 });
    expect(ok, `B holds ${JSON.stringify(await versionsOf(B))}, A holds ${JSON.stringify(want)}`).toBe(true);
  }, 180_000);
});
