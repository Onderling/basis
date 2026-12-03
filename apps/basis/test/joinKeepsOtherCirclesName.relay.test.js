/**
 * A JOIN KEEPS EVERY OTHER CIRCLE'S NAME. Measured on a phone (2026-12-03): a member of one circle joined a second one
 * under another name, and the FIRST circle lost its rules row on that device, so its name, at that very moment
 * ('[rules] circle …: no rules row here (codes 0, redemptions 1, admin no)'), and kept it lost after a restart.
 * A circle's rules row is the device's own; a join into another circle has no business with it.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, teardown } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
const namesOn = async (node) => {
  const r = await node.agent.callSkill('pinboard', 'listMyCircles', {});
  return Object.fromEntries((r?.circles ?? []).map((c) => { const id = typeof c === 'string' ? c : (c.groupId ?? c.id); return [id, r?.names?.[id] ?? null]; }));
};
const rulesRowsOn = async (node, groupId) => {
  const r = await node.agent.callSkill('pinboard', 'getGroupRules', { groupId });
  return r && !r.error && (r.rules || r.version || r.id) ? 1 : 0;
};

describe('a join keeps every other circle\'s name', () => {
  let relay; let A; let B;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('fair', { agentOpts: log() });
    B = await bootRealAgentNode('samuela', { agentOpts: log() });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
  }, 120_000);
  afterAll(async () => { await teardown(A, B); await relay?.close?.(); });

  it('a member of circle one joins circle two under another name: circle one keeps its rules row and its name', async () => {
    await pairCircle(A, B, { groupId: 'kring-een', name: 'Proef1', handle: 'schim' });
    const before = await namesOn(B);
    expect(before['kring-een'], `circle one has no name on the member before the second join: ${JSON.stringify(before)}`).toBe('Proef1');
    const rowsBefore = await rulesRowsOn(B, 'kring-een');
    await pairCircle(A, B, { groupId: 'kring-twee', name: 'Proef2', handle: 'andra' });
    await new Promise((res) => { setTimeout(res, 3000); });
    const after = await namesOn(B);
    expect(after['kring-twee'], JSON.stringify(after)).toBe('Proef2');
    expect(await rulesRowsOn(B, 'kring-een'), `circle one's rules rows on the member: ${rowsBefore} before the join, now`).toBeGreaterThanOrEqual(1);
    expect(after['kring-een'], `circle one lost its name at the second join: ${JSON.stringify(after)}`).toBe('Proef1');
  }, 120_000);
});
