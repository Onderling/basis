/**
 * A creation this device never handed to the point and does not hold is UNKNOWN, not held: `circleCreateLanded` answers
 * true, so the pair roster's invite is still tried as it was before the wait existed (and at worst refused). Only a
 * hand-over that said held answers false at once.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

describe('circleCreateLanded on a creation this device knows nothing of', () => {
  let n;
  afterAll(async () => { await teardown(n); });
  it('not handed over, not on the rail: true at once, so the invite is still tried', async () => {
    n = await bootRealAgentNode('lone', { agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) } });
    expect(typeof n.agent.circleCreateLanded).toBe('function');
    const t0 = Date.now();
    expect(await n.agent.circleCreateLanded('pair-0123456789abcdef01234567')).toBe(true);
    expect(Date.now() - t0, 'it waited for a creation nobody handed over').toBeLessThan(1000);
  }, 60_000);
});
