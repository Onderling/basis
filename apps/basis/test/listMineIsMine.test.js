/**
 * "What do I still have to do" (`tasks.listMine`) is the person's own open tasks: the ones they hold. It used to be
 * mapped onto `listOpen` on a person's node, so it answered with every open task in the circle under "mine".
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';

const nodes = [];
afterAll(async () => { await teardown(...nodes); });

const labels = (r) => (r?.items ?? []).map((t) => t.text ?? t.title ?? t.label);

describe('tasks.listMine on a person\'s node', () => {
  it('lists only the open tasks the person holds, not every open task in the circle', async () => {
    const ann = await bootRealAgentNode('ann'); nodes.push(ann);
    const circleId = 'circle-mine';
    expect((await ann.agent.callSkill('tasks', 'addTask', { text: 'ramen lappen', circleId }))?.ok).toBe(true);
    expect((await ann.agent.callSkill('tasks', 'addTask', { text: 'gras maaien', circleId }))?.ok).toBe(true);
    const open = await ann.agent.callSkill('tasks', 'listOpen', { circleId });
    const grass = (open?.items ?? []).find((t) => (t.text ?? t.title) === 'gras maaien');
    expect(grass?.id).toBeTruthy();
    const claimed = await ann.agent.callSkill('tasks', 'claimTask', { id: grass.id, circleId });
    expect(claimed?.ok, JSON.stringify(claimed)).not.toBe(false);
    const mine = await ann.agent.callSkill('tasks', 'listMine', { circleId });
    expect(labels(mine)).toContain('gras maaien');
    expect(labels(mine)).not.toContain('ramen lappen');
  }, 60_000);
});
