/**
 * Where a retired address stopped on the content lanes: what its last membership statement names there, and what came
 * before that along its own chain, binds in any arrival order; anything past it does not.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../../src/eventLog.js';
import { makeChatRail } from '../../src/v2/chatRail.js';
import { makeGovernanceRail } from '../../src/v2/governanceAppWiring.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';
import { LINES_KEPT_PER_CIRCLE } from '../../src/v2/linesOfTheAddressLeft.js';

const C = 'c1';
const person = () => AgentIdentity.generate(new VaultMemory());
const line = (id, who, parent = null) => signSpine(who, { kind: 'message', circleId: C, subject: id, payload: { msgId: id, ts: 1, text: id, authorRef: 'anna' }, parent, deps: [] });

async function world({ heads }) {
  const [anna, cato, next] = await Promise.all([person(), person(), person()]);
  const log = new EventLog({ initial: [], muted: [] });
  const intro = (laneHeads) => signSpine(anna, { kind: 'address', circleId: C, subject: 'anna', payload: { ...(laneHeads.length ? { laneHeads } : {}), authorRef: 'anna' }, parent: null, deps: [] });
  const w = { anna, log };
  const callSkill = async () => ({ members: [{ webid: 'anna', role: 'admin', circleAddress: next.pubKey, retiredAddresses: [{ address: anna.pubKey, atSeq: 0, upTo: w.upTo }] }] });
  w.base = { eventLog: log, circleIdentityFor: async () => cato, myRef: 'cato', callSkill };
  w.retire = (laneHeads) => { const s = intro(laneHeads); w.upTo = s.body.hash; log.appendSilentEntry({ circleId: C, kind: MEMBERSHIP_LANE, payload: s, id: `${MEMBERSHIP_LANE}:${s.body.hash}` }); };
  if (heads) w.retire(heads(anna));
  return w;
}
const texts = (log) => log.query({}).filter((e) => e.type === 'chat-message').map((e) => e.id).sort();

describe('where a retired address stopped on the content lanes', () => {
  it('oldest first, as a catch-up brings them: each waits, and the last one named lets them all in', async () => {
    const w = await world({});
    const a = line('a', w.anna); const b = line('b', w.anna, a.body.hash); const c = line('c', w.anna, b.body.hash);
    w.retire([c.body.hash]);
    const rail = makeChatRail(w.base);
    expect((await rail.ingest(C, a)).ok).toBe(false);
    expect((await rail.ingest(C, b)).ok).toBe(false);
    expect(texts(w.log), 'one was shown before it was proven').toEqual([]);
    expect((await rail.ingest(C, c)).ok).toBe(true);
    expect(texts(w.log)).toEqual(['a', 'b', 'c']);
  });

  it('a line past the one named is refused, and so is one beside it: the old key says nothing new', async () => {
    const w = await world({});
    const a = line('a', w.anna); const last = line('last', w.anna, a.body.hash);
    w.retire([last.body.hash]);
    const rail = makeChatRail(w.base);
    for (const s of [a, last]) await rail.ingest(C, s);
    expect((await rail.ingest(C, line('after', w.anna, last.body.hash))).ok).toBe(false);
    expect((await rail.ingest(C, line('beside', w.anna, a.body.hash))).ok).toBe(false);
    expect(texts(w.log)).toEqual(['a', 'last']);
  });

  it('a second device at the same address has its own last line, and it counts too', async () => {
    const w = await world({});
    const a = line('a', w.anna); const phone = line('phone', w.anna, a.body.hash); const laptop = line('laptop', w.anna, a.body.hash);
    w.retire([phone.body.hash, laptop.body.hash]);
    const rail = makeChatRail(w.base);
    for (const s of [a, phone, laptop]) await rail.ingest(C, s);
    expect(texts(w.log)).toEqual(['a', 'laptop', 'phone']);
  });

  it('nothing named there: nothing of the old address lands late, and the kept lines are bounded', async () => {
    const w = await world({ heads: () => [] });
    const rail = makeChatRail(w.base);
    expect((await rail.ingest(C, line('x', w.anna))).ok).toBe(false);
    expect(LINES_KEPT_PER_CIRCLE).toBe(500);
  });

  it('a rules change of the old address lands late, and still reads after', async () => {
    const w = await world({});
    const kind = 'policy-update';
    const s = signSpine(w.anna, { kind, circleId: C, subject: 'policy-v2', payload: { policy: {}, version: 2, authorRef: 'anna' }, parent: null, deps: [] });
    w.retire([s.body.hash]);
    const rail = makeGovernanceRail(w.base);
    expect((await rail.ingest(C, s)).ok).toBe(true);
    expect((await rail.readVerifiedBodies(C)).length ?? (await rail.readVerifiedBodies(C)).bodies.length, 'landed, and refused at the next read').toBe(1);
  });
});
