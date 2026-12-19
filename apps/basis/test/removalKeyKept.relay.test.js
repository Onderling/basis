/**
 * An owner removes a member while the circle's key file refuses the write (the pod away). The removal stands: she is off
 * the roster here and on a member's phone. The key did not change, so the door says so; once the pod is back, the owner's
 * round takes her keys out.
 */
import { it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../src/eventLog.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { removeMemberDoor } from '../src/v2/governanceDoors.js';
import { runKeyAudienceCheck } from '../src/v2/keyAudienceCheck.js';
import { restoredOwnerCircle, openSealed } from './support/restoredOwner.js';
import { until } from './support/pairRealAgents.js';

it('a removal whose key could not change stands, says so, and the round finishes it', async () => {
  const s = await restoredOwnerCircle({});
  try {
    const { again, G, bea, cor } = s; const { agent } = again;
    const p = await openSealed(again, G, { vault: new VaultMemory(), pod: s.pod });
    const governance = bindCircleGovernance({
      eventLog: new EventLog({ initial: [], muted: [] }), callSkill: (...a) => agent.callSkill(...a), getPolicy: async () => ({}),
      myRef: () => agent.circleSelf(G)?.webid ?? again.pubKey, genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`,
      broadcast: makeGovernanceBroadcast((...a) => agent.callSkill(...a)), circleIdentityFor: agent.circleIdentityFor, spineGate: agent.spineGate ?? null, agent,
    });
    const ks = p.controlAgent.keyStore; const { write, writeIfUnchanged } = ks;
    const away = async () => { throw new Error('pod away'); };
    Object.assign(ks, { write: away, writeIfUnchanged: away });
    const listed = async () => { const f = await ks.read(); return s.beaKeys.filter((k) => f.recipients.includes(k)).length; };
    expect(await listed(), 'her keys before').toBe(2);

    expect(await removeMemberDoor({ governance, circleId: G, memberWebid: bea.pubKey })).toMatchObject({ outcome: 'done', keyChange: 'not-changed' });
    const gone = (node) => until(async () => ((await s.rowAt(node, bea.pubKey)) ? null : true), { timeout: 10_000, step: 200 });
    expect([await gone(again), await gone(cor)]).toEqual([true, true]);
    expect(await listed(), 'the key did change: this proves nothing').toBe(2);

    Object.assign(ks, { write, writeIfUnchanged });
    await runKeyAudienceCheck({ circleId: G, producer: p, callSkill: (...a) => agent.callSkill(...a) });
    expect(await listed(), 'the round did not finish the removal').toBe(0);

    expect(await removeMemberDoor({ governance, circleId: G, memberWebid: cor.pubKey }), 'a removal that changed the key').toMatchObject({ outcome: 'done', keyChange: 'changed' });
  } finally { await s.close(); }
}, 120_000);

it('an owner on a new phone removes a member before the circle was opened there: the key of her second device goes out too', async () => {
  const s = await restoredOwnerCircle({});
  try {
    const { again, G, bea } = s;
    const p = await openSealed(again, G, { vault: new VaultMemory(), pod: s.pod, seeded: false });
    const listed = async () => { const f = await p.controlAgent.keyStore.read(); return s.beaKeys.map((k) => f.recipients.includes(k)); };
    expect(await listed(), 'both her devices hold the key').toEqual([true, true]);
    expect(s.beaKeys.map((k) => p.keyHolders.of(k)), 'noted already: this proves nothing').toEqual([null, null]);
    const r = await again.agent.callSkill('pinboard', 'removeMember', { groupId: G, memberWebid: bea.pubKey });
    expect({ keyChange: r?.keyChange, listed: await listed() }, JSON.stringify(r)).toEqual({ keyChange: 'changed', listed: [false, false] });
  } finally { await s.close(); }
}, 120_000);
