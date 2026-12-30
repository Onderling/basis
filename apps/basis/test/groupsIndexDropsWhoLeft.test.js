/**
 * "Shares a circle with me" is read from the groups index (groupsIndex.js), which the roster feed fills
 * (householdRosterPairing.js). The person-key chain is served to whoever shares a circle, and a contact's relay scope
 * takes the shared circles' points. So a member the roster no longer names must leave the index too, not only the
 * circle's peers; else a removed member is served as if still in the circle until the next start.
 */
import { describe, it, expect } from 'vitest';
import { feedHouseholdRoster, bindCircleAddressKeysFor, reindexCircle } from '../src/v2/householdRosterPairing.js';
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

describe('whether this person is out of the circle is asked only when the read does not show them in it', () => {
  // `listMyCircles` folds every circle; at start every circle is written, so asking it each time folded circles squared
  const withCircles = (mine, rows) => {
    const agent = agentWith({ current: rows });
    const read = agent.callSkill;
    agent.asked = 0;
    agent.callSkill = async (app, op, args) => { if (op === 'listMyCircles') { agent.asked += 1; return mine; } return read(app, op, args); };
    return agent;
  };
  const bea = { addr: 'bea', webid: 'bea' };

  it('eight circles this person is in: none of the writers asks', async () => {
    const agent = withCircles({ circles: [], left: [], removed: [] }, [{ addr: 'me-c', webid: 'me' }, bea]);
    const circles = Array.from({ length: 8 }, (_, i) => `c${i}`);
    for (const circleId of circles) { await bindCircleAddressKeysFor({ agent, circleId }); await feedHouseholdRoster({ agent, circleId }); await reindexCircle({ agent, circleId }); }
    expect(agent._circleGroupsIndex.groupsFor('bea')).toEqual(circles);
    expect(agent.asked).toBe(0);
  });

  for (const [how, mine] of [['left', { left: ['c1'] }], ['was removed from', { left: [], removed: [{ id: 'c1', name: null }] }]]) {
    it(`a circle this person ${how} stays out, whichever read writes it`, async () => {
      const agent = withCircles(mine, [bea]);
      for (const write of [bindCircleAddressKeysFor, feedHouseholdRoster, reindexCircle]) {
        agent._circleGroupsIndex.add('c1', 'bea');
        await write({ agent, circleId: 'c1' });
        expect(agent._circleGroupsIndex.groupsFor('bea'), write.name).toEqual([]);
      }
    });
  }

  it('a joiner whose own row has not landed yet is in it', async () => {
    const agent = withCircles({ circles: ['c1'], left: [], removed: [] }, [bea]);
    await bindCircleAddressKeysFor({ agent, circleId: 'c1' });
    expect(agent._circleGroupsIndex.groupsFor('bea')).toEqual(['c1']);
  });
});
