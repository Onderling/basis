/**
 * A CIRCLE WITH NO RULES ROW HERE IS SAID, ONCE PER START (Fable's ruling 2026-12-01 on the Fairphone's nameless circle:
 * a founder's rules row and code were gone, with no delete anywhere and nothing that says so). `listMyCircles` names it
 * once per start per circle, with counts and the admin yes/no only, never a row's content, so the next one is caught with
 * its data. A circle that has its rules row says nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';

const ME = 'https://me.example/profile/card#me';

async function boot() {
  const id = await AgentIdentity.generate(new VaultMemory());
  const tx = new InternalTransport(new InternalBus(), id.pubKey);
  const bundle = await createNeighbourhoodAgent({
    identity: id, transport: tx,
    offeringMatch: { group: 'oosterpoort', localActor: ME, peers: [] },
    members: [{ webid: ME }],
  });
  await bundle.offeringMatch.start();
  return bundle.agent;
}
async function callSkill(agent, skillId, args, from = ME) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}

afterEach(() => vi.restoreAllMocks());

describe('a circle with no rules row here is said once per start', () => {
  it('names the circle once, with counts and admin yes/no, and says nothing for a circle that has its row', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const agent = await boot();
    await callSkill(agent, 'recordRemoteRedemption', { groupId: 'g-norules-1', code: 'CODE', confirmedBy: 'admin-addr' });
    await callSkill(agent, 'recordRemoteRedemption', { groupId: 'g-named-2', code: 'CODE', confirmedBy: 'admin-addr', rules: { purpose: 'x' }, name: 'Named' });
    await callSkill(agent, 'listMyCircles', {});
    await callSkill(agent, 'listMyCircles', {});
    const lines = warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[rules]'));
    expect(lines, JSON.stringify(lines)).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[rules\] circle g-norules-1: no rules row here \(codes 0, redemptions 1, admin (yes|no)\)$/);
    expect(lines.join('\n')).not.toContain('g-named-2');
  });
});
