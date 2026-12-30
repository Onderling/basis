/**
 * A task that names no circle goes nowhere. A person's node used to give the tasks engine a circle of its own
 * ('cc-default', "Onderling tasks"): every task call that named no circle landed there, an invite or a pause named it
 * by itself, and it was carried to the general persona's other devices. No decision keeps it. Now a person's node has
 * no such circle: the call is refused with the one code a call that names no circle gets (`circle-required`), and a
 * task in a named circle is unchanged. A household bot keeps its own circle as the default (its chores are its
 * household's).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { CIRCLE_REQUIRED } from '../src/v2/householdBucketGone.js';

const OLD_DEFAULT = 'cc-default';
const nodes = [];
afterAll(async () => { await teardown(...nodes); });

describe("a person's node: tasks have no circle of their own", () => {
  it('a task that names no circle is refused by name, and nothing is written anywhere', async () => {
    const ann = await bootRealAgentNode('ann'); nodes.push(ann);
    const r = await ann.agent.callSkill('tasks', 'addTask', { text: 'ramen lappen' });
    expect(r?.code, JSON.stringify(r)).toBe(CIRCLE_REQUIRED);
    expect(r?.ok).toBe(false);
    const mine = await ann.agent.callSkill('tasks', 'listMine', {});
    expect(JSON.stringify(mine)).not.toContain('ramen lappen');
  }, 60_000);

  it('an invite, a pause or the members list names no circle by itself any more', async () => {
    const ann = await bootRealAgentNode('ann'); nodes.push(ann);
    for (const op of ['issueInvite', 'pauseCircle', 'listCircleMembers']) {
      const r = await ann.agent.callSkill('tasks', op, {});
      expect(r?.code, `${op}: ${JSON.stringify(r)}`).toBe(CIRCLE_REQUIRED);
    }
  }, 60_000);

  it('the circles the tasks engine knows hold no circle of its own', async () => {
    const ann = await bootRealAgentNode('ann'); nodes.push(ann);
    const r = await ann.agent.callSkill('tasks', 'getMyCircles', {});
    expect(JSON.stringify(r ?? null)).not.toContain(OLD_DEFAULT);
  }, 60_000);

  it('a task in a named circle is added as before', async () => {
    const ann = await bootRealAgentNode('ann'); nodes.push(ann);
    const r = await ann.agent.callSkill('tasks', 'addTask', { text: 'ramen lappen', circleId: 'c-buurt' });
    expect(r?.code ?? null, JSON.stringify(r)).not.toBe(CIRCLE_REQUIRED);
    const listed = await ann.agent.callSkill('tasks', 'listOpen', { circleId: 'c-buurt' });
    expect(JSON.stringify(listed)).toContain('ramen lappen');
  }, 60_000);
});
