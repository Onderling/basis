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
    hears: (s) => rail.ingest(C, s),
    hearsTheRetirement: () => {
      log.appendSilentEntry({ circleId: C, kind: MEMBERSHIP_LANE, payload: intro, id: `${MEMBERSHIP_LANE}:${intro.body.hash}` });
      const atSeq = Math.max(...seqs()) + 1;
      row = { webid: 'anna', role: 'admin', circleAddress: next.pubKey, retiredAddresses: [{ address: old.pubKey, atSeq, upTo: intro.body.hash }] };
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

  it('her own change stands for both, whatever arrived first', async () => {
    const { own, first, later } = await circle();
    await first.hears(own); first.hearsTheRetirement();
    later.hearsTheRetirement(); await later.hears(own);
    expect(await first.rules()).toEqual(['policy-v1']);
    expect(await later.rules()).toEqual(['policy-v1']);
  });
});
