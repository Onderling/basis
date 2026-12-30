/**
 * A lost phone's key signs a rules change. One member hears it before they hear that the address was retired, another
 * after. What a circle's rules are may not depend on which of the two a member's device heard first.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../../src/eventLog.js';
import { makeGovernanceRail } from '../../src/v2/governanceAppWiring.js';
import { MEMBERSHIP_LANE } from '../../src/v2/membershipManifest.js';

const C = 'c1';
const person = () => AgentIdentity.generate(new VaultMemory());
const rules = (who, version, parent = null) => signSpine(who, {
  kind: 'policy-update', circleId: C, subject: `policy-v${version}`, payload: { policy: {}, version, authorRef: 'anna' }, parent, deps: [],
});

/** One member's device: Anna on its roster at her old address, until it hears the retirement. */
async function memberDevice({ old, next, intro }) {
  const self = await person();
  const log = new EventLog({ initial: [], muted: [] });
  const seqs = () => log.query({}).map((e) => e.seq).filter(Number.isFinite);
  let row = { webid: 'anna', role: 'admin', circleAddress: old.pubKey };
  const rail = makeGovernanceRail({ eventLog: log, circleIdentityFor: async () => self, myRef: 'self', callSkill: async () => ({ members: [row] }) });
  return {
    old,
    hears: (s) => rail.ingest(C, s),
    hearsTheRetirement: () => {
      if (intro) log.appendSilentEntry({ circleId: C, kind: MEMBERSHIP_LANE, payload: intro, id: `${MEMBERSHIP_LANE}:${intro.body.hash}` });
      const atSeq = Math.max(...seqs()) + 1;
      row = { webid: 'anna', role: 'admin', circleAddress: next.pubKey, retiredAddresses: [{ address: old.pubKey, atSeq, ...(intro ? { upTo: intro.body.hash } : {}) }] };
    },
    rules: async () => { const r = await rail.readVerifiedBodies(C); return (r.bodies ?? r).map((b) => b.subject).sort(); },
  };
}

describe('a rules change signed with a lost device\'s key', () => {
  const circle = async () => {
    const [old, next] = await Promise.all([person(), person()]);
    const own = rules(old, 1);
    // Anna's own phone retires the old address, and names the last thing it knows she signed there
    const intro = signSpine(old, { kind: 'address', circleId: C, subject: 'anna', payload: { laneHeads: [own.body.hash], authorRef: 'anna' }, parent: null, deps: [] });
    return { own, forged: rules(old, 2, own.body.hash), first: await memberDevice({ old, next, intro }), later: await memberDevice({ old, next, intro }) };
  };

  it('counts the same for who heard it before the retirement and who heard it after', async () => {
    const { own, forged, first, later } = await circle();
    await first.hears(own); await first.hears(forged); first.hearsTheRetirement();
    await later.hears(own); later.hearsTheRetirement(); await later.hears(forged);
    expect(await later.rules(), 'her own change stands').toEqual(['policy-v1']);
    expect(await first.rules(), 'the forged change still counts for who heard it first').toEqual(['policy-v1']);
  });

  it.each([
    ['vote', { voter: 'anna', choice: 'yes' }, false],
    ['propose', { by: 'anna', action: 'removeMember', subject: 'bram' }, false],
    ['report-file', { by: 'anna', targetType: 'message', targetRef: 'm1', reason: 'x' }, true],
  ])('a %s the old address signed past its end: an act does not count, what it says stays', async (kind, payload, stays) => {
    const { own, first } = await circle();
    const s = signSpine(first.old, { kind, circleId: C, subject: 's1', payload: { ...payload, authorRef: 'anna' }, parent: own.body.hash, deps: [] });
    await first.hears(own); expect((await first.hears(s)).ok, 'it never landed: this proves nothing').toBe(true);
    first.hearsTheRetirement();
    expect(await first.rules()).toEqual(stays ? ['policy-v1', 's1'] : ['policy-v1']);
  });

  it('nothing named at its end, because it had said nothing: an act that turns up does not count either', async () => {
    const [old, next] = await Promise.all([person(), person()]);
    const intro = signSpine(old, { kind: 'address', circleId: C, subject: 'anna', payload: { authorRef: 'anna' }, parent: null, deps: [] });
    const m = await memberDevice({ old, next, intro });
    await m.hears(rules(old, 1)); m.hearsTheRetirement();
    expect(await m.rules()).toEqual([]);
  });

  it('a retirement that names no end leaves it to what landed first', async () => {
    const [old, next] = await Promise.all([person(), person()]);
    const m = await memberDevice({ old, next, intro: null });
    await m.hears(rules(old, 1)); m.hearsTheRetirement();
    expect(await m.rules()).toEqual(['policy-v1']);
  });

  it('her own change stands for both, whatever arrived first', async () => {
    const { own, first, later } = await circle();
    await first.hears(own); first.hearsTheRetirement();
    later.hearsTheRetirement(); await later.hears(own);
    expect(await first.rules()).toEqual(['policy-v1']);
    expect(await later.rules()).toEqual(['policy-v1']);
  });
});
