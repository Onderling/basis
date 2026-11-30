/**
 * THE PERSON'S OWN VIEW SAYS WHAT A CIRCLE CALLS THEM (Frits 2026-11-30: one persona name everywhere, another only by
 * choice): the Me view's per-circle section names the name chosen for that circle (the join's mask, on the circle's
 * registry record), and nothing for a circle that hears the persona's name.
 */
import { describe, it, expect } from 'vitest';
import { buildMijViewModel } from '../../src/v2/personaView.js';

const memberships = (m) => ({ circleMemberships: { mode: 'own', value: m } });

describe('the Me view names a circle\'s chosen name', () => {
  it('a masked circle carries its chosen name; another carries none', () => {
    const vm = buildMijViewModel({
      personas: [{ id: 'default', name: 'Bea', properties: memberships({
        twee: { address: 'a2', handle: 'Masker', chosenName: { handle: 'Masker', at: 5 } },
        een: { address: 'a1', handle: 'Bea' },
      }) }],
      circles: [{ id: 'een', name: 'Een' }, { id: 'twee', name: 'Twee' }],
    });
    const by = Object.fromEntries(vm.circles.map((c) => [c.circleId, c]));
    expect(by.twee.chosenName).toBe('Masker');
    expect(by.een.chosenName).toBeNull();
  });
  it('a cleared mask (a mark with no name) names nothing', () => {
    const vm = buildMijViewModel({
      personas: [{ id: 'default', properties: memberships({ twee: { address: 'a2', chosenName: { handle: null, at: 9 } } }) }],
      circles: [{ id: 'twee', name: 'Twee' }],
    });
    expect(vm.circles[0].chosenName).toBeNull();
  });
  it('a persona\'s circle: read off that persona\'s record', () => {
    const vm = buildMijViewModel({
      personas: [{ id: 'default', properties: {} }, { id: 'p-1', name: 'Werk', properties: memberships({ w: { address: 'a3', chosenName: { handle: 'Collega', at: 1 } } }) }],
      circles: [{ id: 'w', name: 'Werkkring' }],
    });
    expect(vm.circles[0].chosenName).toBe('Collega');
  });
});
