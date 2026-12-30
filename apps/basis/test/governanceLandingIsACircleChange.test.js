/**
 * A DECISION THAT LANDS IS A CHANGE TO ITS CIRCLE. An open Decisions screen re-reads on the agent's `onCircleChanged`,
 * the one signal every shell hears; a proposal or a vote is a statement on the circle's governance lane, which each shell
 * builds over the agent's device log. Until now nothing on that lane said "this circle changed", so a vote from the other
 * phone stayed unseen until the screen was left and opened again (seen on two phones, 2026-11-27). The agent watches its
 * own device log: any governance statement written there, the shell's own or a member's that landed, is a change.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { EventLog } from '../src/eventLog.js';
import { GOVERNANCE_LANE } from '../src/v2/governanceManifest.js';

describe('a decision that lands is a change to its circle', () => {
  it('a governance statement in the device log fires onCircleChanged for its circle, nothing else does', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const agent = await createRealHouseholdAgent({
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog, seedDemoData: false, seedHousehold: false,
    });
    try {
      const heard = [];
      const stop = agent.onCircleChanged((circleId, e) => heard.push([circleId, e?.origin]));
      deviceLog.appendSilentEntry({ circleId: 'c-vote', kind: GOVERNANCE_LANE, payload: { body: { kind: 'vote' } } });
      deviceLog.appendSilentEntry({ circleId: 'c-other', kind: 'some-other-lane', payload: {} });
      stop();
      deviceLog.appendSilentEntry({ circleId: 'c-after', kind: GOVERNANCE_LANE, payload: {} });
      expect(heard).toEqual([['c-vote', 'landed']]);
    } finally {
      await agent.sa?.shutdown?.();
    }
  });
});
