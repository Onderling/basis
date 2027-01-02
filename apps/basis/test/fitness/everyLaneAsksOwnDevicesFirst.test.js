/**
 * EVERY LANE ASKS THE PERSON'S OWN DEVICES FIRST, BY DEVICE ADDRESS, AT EVERY CONNECT (decisions 2027-01-02).
 *
 * A sibling that missed the once-sent carry (siblingCarry.js) catches up from the other at the next connect. That holds
 * only while every lane's pull goes through the one target function (`catchUpTargets`) with the device map handed in
 * (`catchUpAim`). Until 2027-01-02 the deny-wins lanes asked other members only, and the content lanes asked "own
 * devices" at the own row's circle addresses: since one address per persona that is the address the device itself
 * presents, or a retired one.
 *
 * Driven by the lane registry (`JOIN_PULL_LANES`, the lanes every join and start pulls) over the lane table every shell
 * builds (`buildCircleLanes`): a new lane is checked here without anyone remembering, and a catch-up in the table that is
 * not in the registry fails the second case.
 */
import { describe, it, expect } from 'vitest';
import { buildCircleLanes, JOIN_PULL_LANES } from '../../src/v2/circleLanes.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';

const C = 'circle:own-first';
const ME = 'me-webid';
const MY_ADDRESS = 'me@c';          // this device's own address in the circle (the persona's shared one)
const OLD_ROW = 'me-old@c';         // another address on the own row
const SIBLING = 'device:box';       // the box, in the device map
const rows = [
  { webid: ME, circleAddress: MY_ADDRESS, circleAddresses: [MY_ADDRESS, OLD_ROW] },
  { webid: 'w1', circleAddress: 'w1@c' },
];

const rail = (entryKind) => ({
  entryKind,
  storedStatements: () => [],
  statementsAsArrived: () => [],
  catchUpStatements: () => [],
  ingest: async () => ({ ok: true }),
});

function table() {
  const sent = [];
  const agent = {
    callSkill: async (_app, op) => (op === 'listMyCircles' ? { circles: [C] } : op === 'listGroupMembers' ? { members: rows } : null),
    identity: { chat: { pubKey: ME } },
    circleAddressFor: () => MY_ADDRESS,
    ownDevicesIn: async (cid) => (cid === C ? [SIBLING] : []),
    membershipRail: rail(MEMBERSHIP_LANE),
    keyRail: rail('key'),
    itemsRail: rail('items'),
    chatRail: rail('chat'),
  };
  const { catchUps } = buildCircleLanes({ agent, govRail: rail('governance'), sendToPeer: async (addr, payload) => { sent.push({ addr, subtype: payload?.subtype }); } });
  return { agent, catchUps, sent };
}

describe('every registered lane asks the own devices first, by device address', () => {
  it.each(JOIN_PULL_LANES)('%s: the sibling first; never the own row, never this device\'s own address; then the members', async (lane) => {
    const { agent, catchUps, sent } = table();
    expect(typeof catchUps[lane]?.requestCircle, `the lane table has no catch-up for "${lane}"`).toBe('function');
    await catchUps[lane].requestCircle(C, { callSkill: agent.callSkill });
    const asked = sent.map((s) => s.addr);
    expect(asked[0], `${lane} asks the sibling's device address first`).toBe(SIBLING);
    expect(asked, `${lane} asks this device's own address`).not.toContain(MY_ADDRESS);
    expect(asked, `${lane} asks the own row as a member`).not.toContain(OLD_ROW);
    expect(asked, `${lane} asks the member too`).toContain('w1@c');
  });

  it('the registry holds every catch-up of the table that pulls a circle', () => {
    const { catchUps } = table();
    const pulling = Object.entries(catchUps).filter(([, cu]) => typeof cu?.requestCircle === 'function').map(([k]) => k);
    expect(pulling.filter((k) => !JOIN_PULL_LANES.includes(k)), 'a lane that pulls a circle and is not in JOIN_PULL_LANES').toEqual([]);
  });
});
