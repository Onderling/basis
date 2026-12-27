/**
 * A member leaves while an earlier statement of theirs never reached the owner. On real agents: the owner's device
 * loses the one before the leave, the leave arrives, and the member is off the owner's roster (the leave names the join
 * it ends). Before, the leave folded ahead of the join and they stayed a member, for good: the catch-up brings nothing
 * from someone who is gone.
 */
import { describe, it, expect } from 'vitest';
import { bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, bindCircleAddresses, teardown, until } from './support/pairRealAgents.js';
import { leaveCircleLocally } from '../src/v2/circleMembershipHygiene.js';

describe('leaving after a statement that got lost', () => {
  it('takes the member off the owner\'s roster', async () => {
    const [O, M] = await Promise.all([bootRealAgentNode('owner', { itemsLane: true }), bootRealAgentNode('member', { itemsLane: true })]);
    try {
      await connectNodesOverBus([O, M]);
      const { groupId: G } = await createCircle(O, { name: 'Vertrek' });
      await joinExistingCircle(O, M, { groupId: G, handle: 'em' });
      await bindCircleAddresses([O, M], G);
      const row = async () => (await O.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === M.pubKey) ?? null;
      expect(await row(), 'M is a member').not.toBe(null);

      // the owner's device never takes M's line about themselves, however it comes
      const lost = [];
      const inner = O._routerRef.fn;
      O._routerRef.fn = (env) => {
        const p = env?.payload;
        if (p?.event?.body?.kind === 'member-props') { lost.push(p.event.body.hash); return undefined; }
        if (p?.subtype === 'circle-membership-catchup-batch') return undefined;
        return inner(env);
      };
      const said = await M.agent.emitMemberProps({ circleIds: [G], props: { displayName: 'Em de Vries' } });
      expect(said.emitted, JSON.stringify(said)).toContain(G);
      expect(await until(async () => (lost.length ? true : null), { timeout: 10_000, step: 50 }), 'the line was sent, and lost').toBe(true);

      expect((await leaveCircleLocally({ agent: M.agent, circleId: G })).ok).toBe(true);
      const held = () => O.agent.membershipRail.storedStatements(G).map((x) => x.body);
      const leave = await until(async () => held().find((b) => b.kind === 'leave') ?? null, { timeout: 10_000, step: 50 });
      expect(leave?.parentHash, 'the leave arrived, and hangs on what was lost').toBe(lost.at(-1));
      expect(await row(), 'M is off the roster').toBe(null);
    } finally { await teardown(O, M); }
  }, 60_000);
});
