/**
 * THE CIRCLE ID NAMES ITS FOUNDER (core foundingId.js): the founder is the author of the one creation whose facts
 * give the circle's id, and nobody else. What a person who once founded it can still do after they LEAVE, with a
 * second creation or with a device they lost, and what a creation copied to another circle gives there.
 */
import { describe, it, expect } from 'vitest';
import { signJoinPair, Bootstrap, deriveCircleAddress, signCircleLinkFromSeed } from '@onderling/core';
import { projectCircleRoster } from '../src/skills/index.js';
import { foundCircle } from './support/founding.js';

const BEA = 'webid:bea';   // made admin by the founder
const MEL = 'webid:mel';   // a member

const body = (circleId, hash, parentHash, kind, author, subject, payload = {}, authorKey = `key-${hash}`) =>
  ({ hash, kind, author, authorKey, subject, parentHash, deps: [], payload: { ...payload, authorRef: author }, circleId });
const storeFor = (circleId, founderRef, redemptions) => ({
  async listOpen({ type } = {}) {
    if (type === 'membership-redemption') return redemptions;
    if (type === 'group-rules') return [{ id: 'rules-1', type: 'group-rules', addedBy: founderRef, addedAt: 1, source: { groupId: circleId, rules: { name: 'kring' }, version: 1 } }];
    return [];
  },
});
const rosterOf = (circleId, founderRef, bodies, redemptions = []) => projectCircleRoster({
  store: storeFor(circleId, founderRef, redemptions), groupId: circleId, memberMapList: [],
  membershipRead: async () => ({ bodies, disputed: new Set(), forkedKeys: new Map() }),
});
const rowOf = (roster, webid) => (roster ?? []).find((m) => m.webid === webid) ?? null;
const redemption = (circleId, id, who, by) => ({ id, source: { groupId: circleId, redeemedBy: who, confirmedBy: by, redeemedAt: 1000 } });

/** A circle Noor founded, let Mel in, made Bea an admin, and then left. */
async function noorLeft() {
  const f = await foundCircle();
  const C = f.circleId; const NOOR = f.founder;
  const reds = [redemption(C, 'red-mel', MEL, NOOR), redemption(C, 'red-bea', BEA, NOOR)];
  const lane = [
    body(C, 'c0', null, 'create', NOOR, NOOR, { joinPair: f.joinPair }, 'noor-phone'),
    body(C, 'j1', 'c0', 'join', MEL, MEL, { redemptionRef: 'red-mel' }),
    body(C, 'j2', 'j1', 'join', BEA, BEA, { redemptionRef: 'red-bea' }),
    body(C, 'r3', 'j2', 'role', NOOR, BEA, { role: 'admin' }, 'noor-phone'),
    body(C, 'l4', 'r3', 'leave', NOOR, NOOR, {}, 'noor-phone'),
  ];
  return { f, C, NOOR, reds, lane };
}

describe('after the founder leaves', () => {
  it('the circle carries on under the admin the founder made', async () => {
    const { C, NOOR, reds, lane } = await noorLeft();
    const roster = await rosterOf(C, NOOR, lane, reds);
    expect(rowOf(roster, NOOR)).toBeNull();
    expect(rowOf(roster, BEA)).toMatchObject({ role: 'admin' });
    expect(rowOf(roster, MEL)).toMatchObject({ role: 'member' });
  });

  it('a second creation, with facts of its own, gives the founder nothing: not before the leave, not after it', async () => {
    const { f, C, NOOR, reds, lane } = await noorLeft();
    // the same member key founds again: a new nonce and commitment, a pair signed for THIS circle's id, which those
    // facts do not give
    const again = await foundCircle({ identity: f.identity });
    const pair = signJoinPair(f.identity, { circleId: C, commitment: again.facts.commitment, personKey: again.facts.personKey, nonce: again.facts.nonce });
    for (const parent of ['l4', null]) {
      const second = body(C, `c-again-${parent}`, parent, 'create', NOOR, NOOR, { joinPair: pair }, 'noor-new-laptop');
      const roster = await rosterOf(C, NOOR, [...lane, second], reds);
      expect(rowOf(roster, NOOR), `a second creation after ${parent ?? 'nothing'}`).toBeNull();
      expect(rowOf(roster, BEA)).toMatchObject({ role: 'admin' });
      expect(rowOf(roster, MEL)).toMatchObject({ role: 'member' });
    }
  });

  it('the founder\'s lost device gives nothing: not by saying the real creation again, not by evicting, not by a role', async () => {
    const { f, C, NOOR, reds, lane } = await noorLeft();
    const lost = 'noor-lost-laptop';
    const attempts = [
      [body(C, 'x1', 'l4', 'create', NOOR, NOOR, { joinPair: f.joinPair }, lost)],                    // the real creation, said again
      [body(C, 'x1', null, 'create', NOOR, NOOR, { joinPair: f.joinPair }, lost)],                    // …parentless, at the start
      [body(C, 'x1', 'l4', 'create', NOOR, NOOR, { joinPair: f.joinPair }, lost), body(C, 'x2', 'x1', 'evict', NOOR, BEA, {}, lost)],
      [body(C, 'x1', 'l4', 'role', NOOR, BEA, { role: 'member' }, lost)],
      [body(C, 'x1', 'l4', 'join', NOOR, NOOR, {}, lost)],                                            // their own way back, without an invite
    ];
    for (const extra of attempts) {
      const roster = await rosterOf(C, NOOR, [...lane, ...extra], reds);
      const kinds = extra.map((s) => s.kind).join('+');
      expect(rowOf(roster, NOOR), kinds).toBeNull();
      expect(rowOf(roster, BEA), kinds).toMatchObject({ role: 'admin' });
      expect(rowOf(roster, MEL), kinds).toMatchObject({ role: 'member' });
    }
  });

  it('with no other admin, the caretaker carries on, and a creation said again does not take the circle back', async () => {
    const f = await foundCircle();
    const C = f.circleId; const NOOR = f.founder;
    const reds = [redemption(C, 'red-mel', MEL, NOOR)];
    const lane = [
      body(C, 'c0', null, 'create', NOOR, NOOR, { joinPair: f.joinPair }, 'noor-phone'),
      body(C, 'j1', 'c0', 'join', MEL, MEL, { redemptionRef: 'red-mel' }),
      body(C, 'l2', 'j1', 'leave', NOOR, NOOR, {}, 'noor-phone'),
    ];
    const before = await rosterOf(C, NOOR, lane, reds);
    expect(rowOf(before, MEL)?.adminVia).toMatch(/^caretaker:/);
    const after = await rosterOf(C, NOOR, [...lane, body(C, 'x1', 'l2', 'create', NOOR, NOOR, { joinPair: f.joinPair }, 'noor-lost-laptop')], reds);
    expect(rowOf(after, NOOR)).toBeNull();
    expect(rowOf(after, MEL)).toMatchObject({ role: 'admin', adminVia: rowOf(before, MEL).adminVia });
  });

  it('a founder an admin lets in again is a member, and keeps what their creation said, whatever the new join carries', async () => {
    const { f, C, NOOR, reds, lane } = await noorLeft();
    const back = body(C, 'j5', 'l4', 'join', BEA, NOOR, {
      joinPair: signJoinPair(f.identity, { circleId: C, commitment: 'another-commitment', personKey: { version: 1, pubKey: 'another-key' } }),
    }, 'bea-phone');
    const roster = await rosterOf(C, NOOR, [...lane, back], reds);
    expect(rowOf(roster, NOOR)).toMatchObject({ role: 'member' });
    expect(rowOf(roster, BEA)).toMatchObject({ role: 'admin' });
    expect(rowOf(roster, NOOR)).toMatchObject({ ceremonyCommitment: f.facts.commitment, ceremonyNonce: f.facts.nonce, foundingPersonKey: f.facts.personKey });
  });
});

describe('a device that does not hold the creation yet', () => {
  it('knows no founder there and no admin: it shows the members its lane admits, and the founder once the creation comes', async () => {
    const f = await foundCircle();
    const C = f.circleId; const NOOR = f.founder;
    const reds = [redemption(C, 'red-mel', MEL, NOOR)];
    const create = body(C, 'c0', null, 'create', NOOR, NOOR, { joinPair: f.joinPair }, 'noor-phone');
    const melJoin = body(C, 'j1', 'c0', 'join', MEL, MEL, { redemptionRef: 'red-mel' });
    const without = await rosterOf(C, NOOR, [melJoin], reds);
    expect(rowOf(without, NOOR)).toBeNull();
    expect((without ?? []).filter((m) => m.role === 'admin')).toEqual([]);
    expect(rowOf(without, MEL)).toMatchObject({ role: 'member' });
    const withIt = await rosterOf(C, NOOR, [create, melJoin], reds);
    expect(rowOf(withIt, NOOR)).toMatchObject({ role: 'admin', adminVia: 'founder' });
    expect(rowOf(withIt, MEL)).toMatchObject({ role: 'member' });
  });
});

describe('the same facts at another address', () => {
  it('a creation copied into another circle founds nothing there', async () => {
    const real = await foundCircle();
    const other = await foundCircle();
    const copied = body(other.circleId, 'c0', null, 'create', real.founder, real.founder, { joinPair: real.joinPair });
    const roster = await rosterOf(other.circleId, real.founder, [copied]);
    expect(rowOf(roster, real.founder)).toBeNull();
    expect(roster ?? []).toEqual([]);
  });

  it('the real creation said twice, at two places: one founder, one row', async () => {
    const f = await foundCircle();
    const C = f.circleId;
    const a = body(C, 'aa', null, 'create', f.founder, f.founder, { joinPair: f.joinPair }, 'phone');
    const b = body(C, 'zz', null, 'create', f.founder, f.founder, { joinPair: f.joinPair }, 'laptop');
    for (const lane of [[a, b], [b, a]]) {
      const roster = await rosterOf(C, f.founder, lane);
      expect(roster.filter((m) => m.webid === f.founder)).toHaveLength(1);
      expect(rowOf(roster, f.founder)).toMatchObject({ role: 'admin', adminVia: 'founder' });
    }
  });

  it('the real creation said again with ANOTHER proven address, in either order of reading: the lost one is never the founder\'s', async () => {
    const f = await foundCircle();
    const C = f.circleId;
    // the phone's address, and the one a lost laptop makes from a seed of its own; both proven for the founder's key
    const addressOf = (name) => {
      const seed = Bootstrap.fromMnemonic(Bootstrap.create().mnemonic).deriveAgentSeed(name);
      const circleAddress = deriveCircleAddress(seed, C);
      return { circleAddress, circleAddressProof: signCircleLinkFromSeed(seed, C, C, circleAddress, f.founder) };
    };
    const phone = addressOf('phone'); const lost = addressOf('lost-laptop');
    const real = body(C, 'c0', null, 'create', f.founder, f.founder, { joinPair: f.joinPair, ...phone, peerDisplay: 'noor' }, 'phone');
    const again = body(C, 'c9', null, 'create', f.founder, f.founder, { joinPair: f.joinPair, ...lost, peerDisplay: 'not noor', kind: 'function' }, 'lost-laptop');
    const rows = [];
    for (const lane of [[real, again], [again, real]]) {
      const row = rowOf(await rosterOf(C, f.founder, lane), f.founder);
      expect(row).toMatchObject({ role: 'admin', adminVia: 'founder' });
      expect(row.circleAddress ?? null, 'the lost laptop\'s address').not.toBe(lost.circleAddress);
      expect(row.handle ?? null).not.toBe('not noor');
      expect(row.kind ?? null).not.toBe('function');
      rows.push(row);
    }
    expect(rows[0]).toEqual(rows[1]);   // the order of reading decides nothing
  });

  it('after the disagreement the founder gets a live address back by their retire, and the lost one stays out', async () => {
    const f = await foundCircle();
    const C = f.circleId;
    const addressOf = (name) => {
      const seed = Bootstrap.fromMnemonic(Bootstrap.create().mnemonic).deriveAgentSeed(name);
      const circleAddress = deriveCircleAddress(seed, C);
      return { circleAddress, circleAddressProof: signCircleLinkFromSeed(seed, C, C, circleAddress, f.founder) };
    };
    const phone = addressOf('phone'); const lost = addressOf('lost-laptop'); const renewed = addressOf('after-retire');
    const real = body(C, 'c0', null, 'create', f.founder, f.founder, { joinPair: f.joinPair, ...phone }, 'phone');
    const again = body(C, 'c9', null, 'create', f.founder, f.founder, { joinPair: f.joinPair, ...lost }, 'lost-laptop');
    // the disagreement: no address from either creation
    expect(rowOf(await rosterOf(C, f.founder, [real, again]), f.founder).circleAddress ?? null).toBe(null);
    // the retire (the phrase's ceremony) says the address it moves to, and retires the lost one, deny-wins; the lost
    // device saying its own address again after that brings nothing back
    const said = body(C, 'a1', 'c9', 'address', f.founder, f.founder, { address: renewed.circleAddress, proof: renewed.circleAddressProof, primary: true }, 'phone');
    const retired = body(C, 'v2', 'a1', 'address-revoke', f.founder, lost.circleAddress, {}, 'phone');
    const lostAgain = body(C, 'a3', 'v2', 'address', f.founder, f.founder, { address: lost.circleAddress, proof: lost.circleAddressProof, primary: true }, 'lost-laptop');
    for (const lane of [[real, again, said, retired, lostAgain], [again, real, said, retired, lostAgain]]) {
      const row = rowOf(await rosterOf(C, f.founder, lane), f.founder);
      expect(row).toMatchObject({ role: 'admin', adminVia: 'founder', circleAddress: renewed.circleAddress });
      expect((row.circleAddresses ?? []).map((p) => p.address)).not.toContain(lost.circleAddress);
    }
  });

  it('somebody else saying the founder\'s creation founds nothing for them', async () => {
    const f = await foundCircle();
    const C = f.circleId;
    const eve = 'webid:eve';
    const roster = await rosterOf(C, f.founder, [body(C, 'c0', null, 'create', eve, eve, { joinPair: f.joinPair }, 'eve-phone')]);
    expect(rowOf(roster, eve)).toBeNull();
  });
});

describe('a person lets themselves in only on an admission, never on an announced address', () => {
  const lane = (f, ref) => [
    body(f.circleId, 'c0', null, 'create', f.founder, f.founder, { joinPair: f.joinPair }, 'noor-phone'),
    body(f.circleId, 'j1', 'c0', 'join', MEL, MEL, { redemptionRef: ref }),
  ];
  it('a join that names the row an announcement made, its id handed over: no member', async () => {
    const f = await foundCircle();
    const announced = { id: 'red-mel', source: { groupId: f.circleId, redeemedBy: MEL, channel: 'announce', circleAddress: 'addr-mel' } };
    expect(rowOf(await rosterOf(f.circleId, f.founder, lane(f, 'red-mel'), [announced]), MEL)).toBeNull();
    // the same join on an admission stands: the case is about the row, nothing else
    expect(rowOf(await rosterOf(f.circleId, f.founder, lane(f, 'red-mel'), [redemption(f.circleId, 'red-mel', MEL, f.founder)]), MEL)).not.toBeNull();
  });
});
