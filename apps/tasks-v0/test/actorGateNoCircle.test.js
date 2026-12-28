/**
 * The actor gate in front of the circle skills: a call that reached no circle (it named none, and there is no primary
 * circle to fall back to, as on a person's node) is answered as that, `circleId required`, so the host can tell it
 * from a host fault; a circle without a known host still refuses a named actor.
 */
import { describe, it, expect } from 'vitest';
import { vouchedActor, ACTOR_REFUSED } from '../src/skills/actor.js';
import { CIRCLE_ID_REQUIRED, isCircleIdRequired } from '../src/circleIdRequired.js';

describe('the actor gate when no circle is reached', () => {
  it('answers circleId required, not a host fault', () => {
    const r = vouchedActor(null, { actor: 'telegram:1' }, 'host-key');
    expect(r.error).toBe(CIRCLE_ID_REQUIRED);
    expect(isCircleIdRequired(r)).toBe(true);
  });
  it('a circle without a known host still refuses a named actor', () => {
    expect(vouchedActor({ hostKey: null }, { actor: 'telegram:1' }, 'host-key').error).toBe(ACTOR_REFUSED);
  });
  it('a call naming no actor passes, circle or not', () => {
    expect(vouchedActor(null, { text: 'x' }, 'anyone')).toEqual({ actor: null });
  });
});
