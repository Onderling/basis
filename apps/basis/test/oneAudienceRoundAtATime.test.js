/**
 * ONE AUDIENCE ROUND PER CIRCLE AT A TIME, whoever starts it. A landing starts one (audienceRound), and so does every
 * key act of the owner (a grant, a revoke). Two side by side on one circle can take a dropped device out before the
 * other round bans a retired address, so the device never holds the version between: what it may be handed back later
 * is measured from what it held. An act during a round asks for one more round after it, as a landing does.
 */
import { describe, it, expect } from 'vitest';
import { createCircleControlAgentRouter } from '../src/v2/circlePodProducer.js';

describe('the key owner runs one audience round per circle at a time', () => {
  it('a grant during a landing\'s round waits for it, then has its own', async () => {
    let active = 0; let most = 0; let calls = 0;
    let open; const gate = new Promise((r) => { open = r; });
    const audienceCheck = async () => {
      calls += 1; active += 1; most = Math.max(most, active);
      if (calls === 1) await gate;
      active -= 1;
    };
    const prod = { ownsRoot: true, controlAgent: { grantRecipient: async () => ({ granted: true }) }, keyHolders: { note: async () => {} } };
    const router = createCircleControlAgentRouter(async () => prod, { audienceCheck });

    const landing = router.audienceRound('c1');
    await new Promise((r) => setTimeout(r, 0));
    const grant = router.grantRecipient({ publicKey: 'k', groupId: 'c1', ownDevice: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(most, 'two rounds ran on one circle at once').toBe(1);
    open();
    await Promise.all([landing, grant]);
    expect(most).toBe(1);
    expect(calls, 'the grant had a round of its own after the landing\'s').toBe(2);
  });
});
