/**
 * WHAT A MEMBER SAYS, PER CIRCLE: one persona name everywhere, another only by choice (Frits 2026-11-30). A circle with
 * a name chosen for it hears that name and nothing else of the persona's names (no handle, no display name); every
 * other circle hears the persona's names. A rename under Me therefore reaches every circle except the masked ones.
 */
import { describe, it, expect } from 'vitest';
import { memberPropsPerCircle } from '../src/circleMembershipWriters.js';

const said = { handle: 'Bea', displayName: 'Bea de Vries' };

describe('memberPropsPerCircle', () => {
  it('no chosen names: one group, the persona\'s names, every circle', () => {
    expect(memberPropsPerCircle({ circleIds: ['een', 'twee'], props: said, chosenHandleOf: () => null }))
      .toEqual([{ circleIds: ['een', 'twee'], props: said }]);
  });
  it('a masked circle hears ONLY its chosen name: the persona\'s handle and display name do not leave for it', () => {
    const groups = memberPropsPerCircle({
      circleIds: ['een', 'twee', 'drie'], props: said, chosenHandleOf: (c) => (c === 'twee' ? 'Masker' : null),
    });
    expect(groups).toEqual([
      { circleIds: ['een', 'drie'], props: said },
      { circleIds: ['twee'], props: { handle: 'Masker' } },
    ]);
    const forTwee = JSON.stringify(groups.find((g) => g.circleIds.includes('twee')).props);
    expect(forTwee).not.toContain('Bea');
  });
  it('every circle masked: no group with the persona\'s names at all', () => {
    const groups = memberPropsPerCircle({ circleIds: ['een'], props: said, chosenHandleOf: () => 'Masker' });
    expect(groups).toEqual([{ circleIds: ['een'], props: { handle: 'Masker' } }]);
  });
  it('no circles: nothing to say', () => {
    expect(memberPropsPerCircle({ circleIds: [], props: said, chosenHandleOf: () => null })).toEqual([]);
  });
});
