/**
 * A CIRCLE OFFERED IN THE ROOM THAT YOU ARE IN SAYS SO, AND OPENS (two phones, 2026-12-23). The Fairphone joined Team
 * Oost from the Samsung's offer in the Nearby room: the join worked, the wizard closed, and the room showed the same
 * offer with the same Join button and no word, which reads as a join that failed. The offer row now asks whether this
 * device is in that circle: then it says so and its one action opens the circle.
 *
 * The note and the label are both looked up in shared maps (`NEARBY_INVITE_NOTES`, `NEARBY_INVITE_LABELS`), so neither
 * shell can say or offer what the other does not.
 */
import { describe, it, expect } from 'vitest';
import { createNearbyScreen, NEARBY_INVITE_LABELS, NEARBY_INVITE_NOTES } from '../../src/v2/nearbyScreen.js';
import EN from '../../src/locales/circle.en.json' with { type: 'json' };
import NL from '../../src/locales/circle.nl.json' with { type: 'json' };

const T0 = 1_700_000_000_000;
const URI = `onderling-invite://${globalThis.btoa(JSON.stringify({ kind: 'membershipCode', groupId: 'c1', code: 'CODE-1' }))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
const textOf = (dict, key) => key.split('.').slice(1).reduce((o, k) => o?.[k], dict)?.text;

function room(inCircles) {
  let push = null;
  const screen = createNearbyScreen({
    subscribeToInvites: (fn) => { push = fn; return () => { push = null; }; },
    isInCircle: (id) => inCircles.has(id),
    myRoomAddress: () => 'me', now: () => T0, t: (k) => k,
  });
  screen.open();
  push({ uri: URI, circleId: 'c1', circleName: 'Team Oost', expiresAt: T0 + 60_000, from: 'them' });
  return screen;
}

describe('a circle offered in the room', () => {
  it('that this device is not in: Join, and the note that it is a real join', () => {
    expect(room(new Set()).model().invites[0]).toMatchObject({ actions: ['join-published-circle'], note: 'join-is-a-join' });
  });

  it('that this device is in (the join from this offer worked): it says so, and its one action opens the circle', () => {
    const screen = room(new Set(['c1']));
    expect(screen.model().invites[0]).toMatchObject({ actions: ['open-joined-circle'], note: 'joined' });
  });

  it('the join landing re-reads the offer: refresh shows the joined state without a new offer', () => {
    const inCircles = new Set();
    const screen = room(inCircles);
    expect(screen.model().invites[0].note).toBe('join-is-a-join');
    inCircles.add('c1');
    screen.refresh();
    expect(screen.model().invites[0]).toMatchObject({ actions: ['open-joined-circle'], note: 'joined' });
  });

  it('every note and label has words in both languages', () => {
    for (const key of [...Object.values(NEARBY_INVITE_NOTES), ...Object.values(NEARBY_INVITE_LABELS)]) {
      expect(textOf(EN, key), key).toBeTruthy();
      expect(textOf(NL, key), key).toBeTruthy();
    }
    expect(Object.keys(NEARBY_INVITE_NOTES).sort()).toEqual(['join-is-a-join', 'joined']);
    expect(NEARBY_INVITE_LABELS['open-joined-circle']).toBeTruthy();
  });
});
