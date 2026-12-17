/**
 * "Shares a circle with me" is read from the groups index (groupsIndex.js), which the roster feed fills
 * (householdRosterPairing.js). The person-key chain is served to whoever shares a circle, and a contact's relay scope
 * takes the shared circles' points. So a member the roster no longer names must leave the index too, not only the
 * circle's peers; else a removed member is served as if still in the circle until the next start.
 */
import { describe, it, expect } from 'vitest';
import { feedHouseholdRoster, bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { GroupsIndex } from '../src/v2/groupsIndex.js';
import { membershipLanded } from '../src/v2/circleLanes.js';

const agentWith = (rows) => {
  const peers = new Set();
  return {
    _circleGroupsIndex: new GroupsIndex(),
    peer: { address: 'me' },
    identity: { pubKey: 'me' },
    rows,
    callSkill: async (_app, op) => (op === 'listGroupRoster' || op === 'listGroupMembers' ? { members: rows.current } : null),
    addCirclePeer: (_c, addr) => { peers.add(addr); },
    listCirclePeers: async () => [...peers],
    removeHouseholdPeer: async (_c, addr) => { peers.delete(addr); },
    registerPeerAddress: () => {},
    peers,
  };
};

describe('the groups index follows the roster down, as the circle peers do', () => {
  it('a member the roster no longer names no longer shares the circle', async () => {
    const rows = { current: [{ addr: 'ann', webid: 'ann' }, { addr: 'bea', webid: 'bea' }] };
    const agent = agentWith(rows);
    await feedHouseholdRoster({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea')).toEqual(['c1']);
    rows.current = [{ addr: 'ann', webid: 'ann' }];   // Bea was removed
    await feedHouseholdRoster({ agent, circleId: 'c1' });
    expect(agent.peers.has('bea'), 'the circle peers already drop her').toBe(false);
    expect(agent._circleGroupsIndex.groupsFor('bea'), 'still "shares a circle" after her removal').toEqual([]);
    expect(agent._circleGroupsIndex.groupsFor('ann')).toEqual(['c1']);
  });
  it('the members read alone drops her too; an empty read drops nobody (a failed read is far likelier)', async () => {
    const rows = { current: [{ addr: 'ann', webid: 'ann' }, { addr: 'bea', webid: 'bea', pubKey: 'bea-key' }] };
    const agent = agentWith(rows);
    await bindCircleAddressKeysFor({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea-key')).toEqual(['c1']);
    rows.current = [];
    await bindCircleAddressKeysFor({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea-key')).toEqual(['c1']);
    rows.current = [{ addr: 'ann', webid: 'ann' }];
    await bindCircleAddressKeysFor({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea-key')).toEqual([]);
    expect(agent._circleGroupsIndex.groupsFor('bea')).toEqual([]);
  });
  it('on a member\'s device that only HEARS of the removal: the landed statement re-reads the circle into the index', async () => {
    const rows = { current: [{ addr: 'ann', webid: 'ann' }, { addr: 'bea', webid: 'bea' }] };
    const agent = agentWith(rows);
    await feedHouseholdRoster({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea')).toEqual(['c1']);
    rows.current = [{ addr: 'ann', webid: 'ann' }];   // Ann removed Bea on her own device; the statement lands here
    membershipLanded(agent)('c1');
    await new Promise((go) => { setTimeout(go, 20); });
    expect(agent._circleGroupsIndex.groupsFor('bea'), 'a removal heard of leaves her "sharing a circle" until the next start').toEqual([]);
  });
  it('the narrow roster read never takes anyone OUT: a key only the members read carries stays when the feed runs', async () => {
    // listGroupRoster reads the same fold but gives flat {addr, role} rows and leaves out the caller; listGroupMembers
    // also names each member's person key, so only it may set a circle
    const full = [{ addr: 'me', webid: 'me' }, { addr: 'bea-c1', webid: 'bea', role: 'founder' }];
    let membersRead = 'ok';
    const agent = agentWith({ current: full });
    agent.callSkill = async (_app, op) => {
      if (op === 'listGroupRoster') return { members: [{ addr: 'bea-c1', role: 'founder' }] };
      if (op === 'listGroupMembers') { if (membersRead !== 'ok') throw new Error('read failed'); return { members: full }; }
      return null;
    };
    await bindCircleAddressKeysFor({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea')).toEqual(['c1']);
    membersRead = 'fails';   // the feed's own full read fails this time
    await feedHouseholdRoster({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea'), 'the narrow read took out a key it does not carry').toEqual(['c1']);
  });
});
