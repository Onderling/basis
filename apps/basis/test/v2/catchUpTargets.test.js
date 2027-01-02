/**
 * WHERE A CATCH-UP REQUEST GOES (2026-09-21). A lane's reconnect kick used to walk `listGroupRoster`, whose `addr` is the
 * member's GLOBAL webid — so circle traffic, spoken as this circle's identity, was aimed at global addresses on every
 * reconnect: the member's device answered the greeting canonically, to a per-circle address, and the requester's gate
 * refused it (the "one refusal per join" the share walk logged as L110). The fan resolves `circleAddress → … → webid`
 * behind the address-fallback setting; the catch-up now walks the same ladder: the derived roster's per-circle
 * addresses, never the caller's own row, the global key only when the person allows the fallback.
 *
 * EVERY live address on a member's row is asked, the primary first: a primary whose device is gone (lost, not retired
 * yet) takes the request and never answers, and nothing says so to the asker.
 */
import { describe, it, expect } from 'vitest';
import { catchUpTargets } from '../../src/v2/catchUpTargets.js';

const roster = {
  c1: [
    { webid: 'me', circleAddress: 'me@c1' },
    { webid: 'w1', circleAddress: 'w1@c1', circleAddresses: ['w1@c1', 'w1b@c1'] },   // two devices, primary first
    { webid: 'w2', circleAddresses: ['w2@c1'] },                                       // proven set, no primary slot
    { webid: 'w3' },                                                                    // never announced: global key only
  ],
};
const callSkill = async (app, op, a) => (op === 'listGroupMembers' ? { members: roster[a.groupId] ?? [] } : {});

describe('catchUpTargets', () => {
  it('names each other member at every address on their row, the primary first, each once; a member without one is skipped by default', async () => {
    const t = await catchUpTargets({ callSkill, circleId: 'c1', selfWebid: 'me' });
    expect(t).toEqual([{ webid: 'w1', addr: 'w1@c1', via: 'circle-address' }, { webid: 'w1', addr: 'w1b@c1', via: 'circle-address' }, { webid: 'w2', addr: 'w2@c1', via: 'circle-address' }]);
  });
  it('the global key only when the person allows the fallback — the fan\'s rung, the same gate', async () => {
    const t = await catchUpTargets({ callSkill, circleId: 'c1', selfWebid: 'me', allowGlobal: () => true });
    expect(t.map((x) => [x.webid, x.addr, x.via])).toEqual([['w1', 'w1@c1', 'circle-address'], ['w1', 'w1b@c1', 'circle-address'], ['w2', 'w2@c1', 'circle-address'], ['w3', 'w3', 'webid']]);
  });
  it('OWN DEVICES FIRST, by device address (the device map\'s live siblings), then the members; the own row is never asked', async () => {
    const rows = { c2: [
      { webid: 'me', circleAddress: 'me@c2', circleAddresses: ['me@c2', 'me-old@c2'] },   // the shared address + an old one
      { webid: 'w1', circleAddress: 'w1@c2' },
    ] };
    const cs = async (app, op, a) => (op === 'listGroupMembers' ? { members: rows[a.groupId] ?? [] } : {});
    const asked = [];
    const t = await catchUpTargets({ callSkill: cs, circleId: 'c2', selfWebid: 'me', ownDevices: async (cid) => { asked.push(cid); return ['dev-box', 'dev-laptop']; }, ownAddress: 'me@c2' });
    expect(asked).toEqual(['c2']);
    expect(t).toEqual([
      { webid: 'me', addr: 'dev-box', via: 'device', own: true },
      { webid: 'me', addr: 'dev-laptop', via: 'device', own: true },
      { webid: 'w1', addr: 'w1@c2', via: 'circle-address' },
    ]);
  });
  it('a device never asks its own circle address as a member\'s, whoever\'s row lists it; a device map that throws leaves the members', async () => {
    const rows = [{ webid: 'me', circleAddress: 'me@c3' }, { webid: 'w1', circleAddresses: ['me@c3', 'w1@c3'] }];
    const cs = async (app, op) => (op === 'listGroupMembers' ? { members: rows } : {});
    const t = await catchUpTargets({ callSkill: cs, circleId: 'c3', selfWebid: 'me', ownDevices: async () => { throw new Error('no map'); }, ownAddress: 'me@c3' });
    expect(t).toEqual([{ webid: 'w1', addr: 'w1@c3', via: 'circle-address' }]);
  });
  it('a circle this device has no roster for asks nobody; a roster read that throws asks nobody', async () => {
    expect(await catchUpTargets({ callSkill, circleId: 'c9', selfWebid: 'me' })).toEqual([]);
    expect(await catchUpTargets({ callSkill: async () => { throw new Error('x'); }, circleId: 'c1' })).toEqual([]);
  });
});
