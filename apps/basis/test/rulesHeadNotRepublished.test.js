/**
 * A CIRCLE'S RULES HEAD IS NEVER AN ITEMS-LANE SNAPSHOT, also not in the catch-up republish a fresh peer (a reconnect)
 * triggers. Its own lane carries it past an admin check; the republish sent every open row of the circle's store except
 * the roster rows, so a phone that reconnected signed its rules row onto the items lane and fanned it (seen on a phone
 * walk, 2026-12-05: a joiner's mirrored copy). A snapshot may be sealed: it is matched by its subject, the row's id.
 * This harness held no rules head where the republish lists rows, so this was green before the fix as well: it pins
 * the path end to end on real agents. The red test is the emitter's own (`v2/itemsRailRulesHeadKept.test.js`).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, teardown } from './support/pairRealAgents.js';

const GID = 'rules-not-republished';
const itemsSnapshotSubjects = (log) => log.query()
  .filter((e) => e?.type === 'items' && e?.payload?.body?.kind === 'snapshot')
  .map((e) => e.payload.body.subject);
const rulesIdsOf = async (node) => {
  const listed = await node.agent.callSkill('pinboard', 'listOpenRequests', { type: 'group-rules' });
  return (listed?.items ?? listed ?? []).filter((it) => (it?.source?.groupId ?? it?.groupId) === GID).map((it) => it.id);
};

describe('the catch-up republish leaves the rules head to its own lane', () => {
  let A; let B;
  afterAll(async () => { await teardown(A, B); });

  it('founder and joiner each republish their circle (a reconnect): neither signs its rules head onto the items lane', async () => {
    [A, B] = await Promise.all([bootRealAgentNode('A', { itemsLane: true }), bootRealAgentNode('B', { itemsLane: true })]);
    await connectNodesOverBus([A, B]);
    await createCircle(A, { groupId: GID, name: 'Kaartproef' });
    await joinExistingCircle(A, B, { groupId: GID, handle: 'tess' });
    for (const [label, node] of [['founder', A], ['joiner', B]]) {
      const rulesIds = await rulesIdsOf(node);
      expect(rulesIds.length, `the ${label} holds the rules head`).toBeGreaterThan(0);
      await node.agent.resyncHouseholdCircle(GID);
      const subjects = itemsSnapshotSubjects(node.deviceLog);
      expect(subjects.filter((s) => rulesIds.includes(s)), `the ${label} signed no rules head onto the items lane (rules ${rulesIds}, snapshots ${subjects})`).toEqual([]);
    }
  });
});
