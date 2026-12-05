/**
 * "NOBODY CAN REACH YOU" FOLLOWS A CHANGE OF CONNECTION POINT (phone walk 2026-12-05).
 *
 * Seen: a person removes their one point (NKN off) and Today says nothing, also after a tab change; a person adds a
 * point and the invite still says "With no connection point, NKN stays on". Both shells read "does this device know a
 * relay" from the saved setting first (`knownRelayUrl`), and the invite's fallback skipped a point added by hand.
 */
import { describe, it, expect } from 'vitest';
import { createConnectionPoints, knownRelayUrl, inviteRelayUrl, removingForgetsRelaySetting, handAddedPointRoute } from '../../src/v2/connectionPoints.js';

const P = 'wss://relay.test';
const Q = 'wss://other.relay.test';

describe('the relay a device knows follows the points it adds and removes', () => {
  it('removing the one point that is the saved setting: the device knows no relay afterwards', () => {
    const store = createConnectionPoints({ initial: null, save: () => {} });
    expect(store.addManually(P)).toEqual({ ok: true });
    let saved = P;
    store.remove(P);
    // what both shells did: the store forgot the point, the saved setting still names it
    expect(knownRelayUrl({ saved, list: store.list() }), 'the saved setting outlives the removed point').toBe(P);
    if (removingForgetsRelaySetting({ url: P, saved })) saved = null;
    expect(knownRelayUrl({ saved, list: store.list() }), 'nobody can reach you: no relay known').toBe(null);
  });

  it('removing another point leaves the saved setting alone', () => {
    expect(removingForgetsRelaySetting({ url: Q, saved: P })).toBe(false);
    expect(removingForgetsRelaySetting({ url: `${P}/`, saved: P })).toBe(true);
    expect(removingForgetsRelaySetting({ url: P, saved: null })).toBe(false);
  });

  it('an invite made after a point was added by hand names that point, not "no connection point"', () => {
    const store = createConnectionPoints({ initial: null, save: () => {} });
    store.addManually(P);
    // a new circle has no recorded point and there is no saved setting: the hand-added point is the device's relay
    expect(inviteRelayUrl({ circleId: 'new-circle', pointsFor: (id) => store.pointsFor(id), saved: null, list: store.list() })).toBe(P);
  });

  it('the circle\'s own recorded relay comes first; with none known at all the invite names none', () => {
    const pointsFor = (id) => (id === 'c1' ? [{ url: Q, kind: 'relay' }] : []);
    expect(inviteRelayUrl({ circleId: 'c1', pointsFor, saved: P, list: [] })).toBe(Q);
    expect(inviteRelayUrl({ circleId: 'c2', pointsFor, saved: P, list: [] })).toBe(P);
    expect(inviteRelayUrl({ circleId: 'c2', pointsFor, saved: null, list: [] })).toBe(null);
  });

  it('a point added by hand on a device with no relay becomes its relay (a primary, the circle addresses on it)', () => {
    expect(handAddedPointRoute({ saved: null, primaryUrl: null })).toBe('set-relay');
    expect(handAddedPointRoute({ saved: '  ', primaryUrl: null })).toBe('set-relay');
    expect(handAddedPointRoute({ saved: P, primaryUrl: null }), 'a saved relay: added beside it').toBe('add');
    expect(handAddedPointRoute({ saved: null, primaryUrl: P }), 'a live primary: added beside it').toBe('add');
  });
});
