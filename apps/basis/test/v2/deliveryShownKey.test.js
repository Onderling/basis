/**
 * A DELIVERY CHIP OPENED BY A TAP CLOSES WHEN WHAT IT SAYS CHANGES (L2091, from the #2215 review). The phone's chip
 * remembers which line a tap opened; web repaints a new chip on every change, so it closes then. The phone keyed the
 * open line on the state and the reason only, so "2 of 5" moving to "3 of 5", or the relay's give-up hint arriving,
 * kept the old words open. `deliveryShownKey` is the one key: it moves whenever the words or the mark move.
 */
import { describe, it, expect } from 'vitest';
import { DELIVERY } from '../../src/v2/deliveryState.js';
import { deliveryPresentation, deliveryShownKey } from '../../src/v2/deliverySettings.js';

const keyOf = (state, o) => deliveryShownKey(deliveryPresentation(state, o));

describe('the key a tapped delivery chip stays open for', () => {
  it('the count it waits for moves the key ("2 of 5" to "3 of 5")', () => {
    expect(keyOf(DELIVERY.MAYBE, { waiting: { sent: 2, of: 5 } })).not.toBe(keyOf(DELIVERY.MAYBE, { waiting: { sent: 3, of: 5 } }));
  });
  it('the relay\'s give-up hint moves the key', () => {
    expect(keyOf(DELIVERY.MAYBE, {})).not.toBe(keyOf(DELIVERY.MAYBE, { relayGaveUp: true }));
  });
  it('the state and the reason move it, as before; the same words keep it', () => {
    expect(keyOf(DELIVERY.MAYBE, {})).not.toBe(keyOf(DELIVERY.STORED, {}));
    expect(keyOf(DELIVERY.FAILED, { reason: 'persona-no-connection' })).not.toBe(keyOf(DELIVERY.FAILED, {}));
    expect(keyOf(DELIVERY.MAYBE, { waiting: { sent: 2, of: 5 } })).toBe(keyOf(DELIVERY.MAYBE, { waiting: { sent: 2, of: 5 } }));
  });
  it('nothing shown: no key', () => {
    expect(deliveryShownKey(null)).toBe(null);
  });
});
