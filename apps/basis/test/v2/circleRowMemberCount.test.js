/**
 * A circle's row says "N members" on every shell: the count `listMyCircles` reports beside the name reaches the list
 * through the one circle source (`circleSourcesFromAgent` → `loadCircles`) and the shared row (`circleRowView`).
 */
import { describe, it, expect } from 'vitest';
import { circleSourcesFromAgent } from '../../src/v2/circleSources.js';
import { loadCircles } from '../../src/v2/circleModel.js';
import { circleRowView } from '../../src/v2/listRows.js';

const t = (k, p) => (k === 'circle.members' ? `${p.count} members` : k);

describe('the circle row\'s member count', () => {
  it('reaches the row from listMyCircles', async () => {
    const callSkill = async (opId) => (opId === 'listMyCircles'
      ? { circles: ['g1', 'g2'], names: { g1: 'Thuis', g2: 'Club' }, memberCounts: { g1: 1, g2: 4 } } : null);
    const list = await loadCircles(circleSourcesFromAgent({ callSkill }));
    const byId = Object.fromEntries(list.map((c) => [c.id, c]));
    expect(byId.g1.memberCount).toBe(1);
    expect(circleRowView(byId.g2, {}, t).line).toBe('4 members');
  });

  it('a circle with no count says none (no "0 members" invented)', async () => {
    const callSkill = async (opId) => (opId === 'listMyCircles' ? { circles: ['g1'], names: { g1: 'Thuis' } } : null);
    const [c] = await loadCircles(circleSourcesFromAgent({ callSkill }));
    expect(c.memberCount).toBeNull();
  });
});
