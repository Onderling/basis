// A post keeps the category its author accepted (the label chips of the composer), so a member's phone can say
// "the same kind of help" when no label is shared. A category the taxonomy does not know is not kept.
import { describe, it, expect } from 'vitest';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';

const ADMIN = 'https://id.example/admin';
const GROUP = 'oosterpoort';

async function callSkill(agent, skillId, args, from = ADMIN) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}
async function buildBundle() {
  const id = await AgentIdentity.generate(new VaultMemory());
  const tx = new InternalTransport(new InternalBus(), id.pubKey);
  const bundle = await createNeighbourhoodAgent({ identity: id, transport: tx, offeringMatch: { group: GROUP, localActor: ADMIN, peers: [] }, members: [{ webid: ADMIN, role: 'admin' }] });
  await bundle.offeringMatch.start();
  return bundle;
}

describe('postRequest — the accepted category and labels', () => {
  it('keeps a category of the taxonomy on the item source, and the accepted labels as its required skills', async () => {
    const bundle = await buildBundle();
    await callSkill(bundle.agent, 'postRequest', { text: 'Mijn band is lek', intent: 'ask', categoryId: 'vervoer', requiredSkills: ['band', 'bicycle'] });
    const [post] = (await bundle.itemStore.listOpen({})).filter((i) => i.text === 'Mijn band is lek');
    expect(post.source.categoryId).toBe('vervoer');
    expect(post.requiredSkills).toEqual(['band', 'bicycle']);
  });

  it('keeps no category when none is given, and none the taxonomy does not know', async () => {
    const bundle = await buildBundle();
    await callSkill(bundle.agent, 'postRequest', { text: 'plain post', intent: 'ask' });
    await callSkill(bundle.agent, 'postRequest', { text: 'made up', intent: 'ask', categoryId: 'no-such-category' });
    await callSkill(bundle.agent, 'postRequest', { text: 'not a string', intent: 'ask', categoryId: { id: 'vervoer' } });
    const items = await bundle.itemStore.listOpen({});
    expect(items.every((i) => !('categoryId' in (i.source ?? {})))).toBe(true);
  });
});
