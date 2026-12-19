/**
 * An owner restores their phone and removes a member as soon as the members are on the screen, while the circle's history
 * is still coming in. The removal goes through the door the screens use, with the governance composed as the shells do.
 * "Done" means done: she is off the roster here and on a member's phone, and the circle's key does not list her.
 */
import { it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../src/eventLog.js';
import { bindCircleGovernance, makeGovernanceBroadcast } from '../src/v2/governanceAppWiring.js';
import { removeMemberDoor } from '../src/v2/governanceDoors.js';
import { restoredOwnerCircle, openSealed } from './support/restoredOwner.js';
import { until } from './support/pairRealAgents.js';

// what the members can answer for the key differs per circle: an answer that holds nothing is an answer too, or the
// removal would stay on "history loading" for good
for (const [circle, how] of [
  ['sealed', {}],
  ['sealed, and the members hold no key event', { firstOpens: { keyEventLog: null } }],
  ['not sealed', { sealed: false }],
]) it(`${circle}: a removal on a restored phone waits for the history it is signed on, and is done when it says so`, async () => {
  const s = await restoredOwnerCircle({ lanes: [], ...how });
  try {
    const { again, G, bea, cor } = s; const { agent } = again;
    const p = how.sealed === false ? null : await openSealed(again, G, { vault: new VaultMemory(), pod: s.pod });
    if (circle !== 'sealed') expect(cor.agent.keyRail.storedStatements(G), 'a member holds a key event: this proves nothing').toEqual([]);
    const governance = bindCircleGovernance({
      eventLog: new EventLog({ initial: [], muted: [] }), callSkill: (...a) => agent.callSkill(...a), getPolicy: async () => ({}),
      myRef: () => agent.circleSelf(G)?.webid ?? again.pubKey, genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`,
      broadcast: makeGovernanceBroadcast((...a) => agent.callSkill(...a)), circleIdentityFor: agent.circleIdentityFor, spineGate: agent.spineGate ?? null, agent,
    });
    expect(agent.restoreHoldStatus()?.answered?.[G] ?? [], 'the membership lane answered already: this proves nothing').not.toContain('membership');

    expect(await removeMemberDoor({ governance, circleId: G, memberWebid: bea.pubKey })).toMatchObject({ outcome: 'done' });

    const gone = (node) => until(async () => ((await s.rowAt(node, bea.pubKey)) ? null : true), { timeout: 10_000, step: 200 });
    expect([await gone(again), await gone(cor)], 'off the roster here, and on a member\'s phone').toEqual([true, true]);
    if (!p) return;
    const file = await p.controlAgent.keyStore.read();
    expect(s.beaKeys.filter((k) => file.recipients.includes(k)), 'her keys still in the circle\'s key').toEqual([]);
  } finally { await s.close(); }
}, 120_000);
