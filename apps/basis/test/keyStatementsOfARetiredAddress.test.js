/**
 * A MEMBER WHO CATCHES UP AFTER A RE-KEY GETS THE KEY STATEMENTS THE OLD ADDRESS SIGNED BEFORE ITS RETIREMENT.
 *
 * A re-key retires the address a person signed with. On a content lane (keys among them) a retired address binds only
 * by POSITION: a statement that landed on this device before the retirement did still binds, anything after is refused
 * (`addressBindsOnRow`), and a statement arriving at ingest has no position yet. So a member that was away, and whose
 * catch-up brings the membership lane (with the retirement) before the key lane, would refuse the key statements the
 * old address signed while it was live: the key versions sealed before the re-key, and what was sealed with them.
 *
 * Forced here with the real signed statements: A seals the circle and re-keys while B is away; B then takes A's lanes
 * by its own ingest, in both orders.
 */
import { describe, it, expect, afterAll } from 'vitest';
import {
  bootRealAgentNode, connectNodesOverBus, pairCircle, until, teardown, goOffline, bootSealedCircle,
} from './support/pairRealAgents.js';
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
  return { A, B, settled, keyBySettled, rowOfA };
}

/** B takes A's lanes by its own ingest: membership first (`membershipFirst`) or keys first. Returns each key verdict. */
async function catchUp({ A, B, keyBySettled }, { membershipFirst }) {
  const membership = async () => {
    for (const st of A.agent.membershipRail.storedStatements(GROUP) ?? []) await B.agent.membershipRail.ingest(GROUP, st);
  };
  const keys = async () => {
    const out = [];
    for (const st of keyBySettled) out.push(await B.agent.keyRail.ingest(GROUP, st));
    return out;
  };
  if (membershipFirst) { await membership(); return keys(); }
  const r = await keys(); await membership(); return r;
}

describe('key statements an address signed before its retirement, reaching a member after it', () => {
  const nodes = [];
  afterAll(async () => { await teardown(...nodes); });

  it('keys first, then the retirement (the control): taken', async () => {
    const s = await scene(); nodes.push(s.A, s.B);
    const verdicts = await catchUp(s, { membershipFirst: false });
    expect(verdicts.map((v) => (v?.ok ? 'taken' : `refused: ${v?.reason}`))).toEqual(verdicts.map(() => 'taken'));
  }, 180_000);

  it('the retirement first, then the keys: still taken (they were signed while the address was live)', async () => {
    const s = await scene(); nodes.push(s.A, s.B);
    const verdicts = await catchUp(s, { membershipFirst: true });
    const row = await s.rowOfA();
    expect((row?.retiredAddresses ?? []).map((r) => r?.address ?? r), 'B never folded the retirement').toContain(s.settled);
    const said = verdicts.map((v) => (v?.ok ? 'taken' : `refused: ${v?.reason}`));
    expect(said, JSON.stringify(said)).toEqual(verdicts.map(() => 'taken'));
  }, 180_000);
});
