/**
 * Leaving the Nearby room is said on the wire: a presence with `leaving` set, read back field by field. A connection
 * between two phones can stay open after one leaves (two people who share a circle keep it), and it kept the leaver's
 * row and name on the other screen; the mark is what lets the other side drop them at once.
 */
import { describe, it, expect } from 'vitest';
import { receivePresence, PRESENCE_MESSAGE } from '../../src/v2/nearbyRoomBinding.js';

describe('a presence that says I left', () => {
  it('is read with its leaving mark, and never names anyone', () => {
    const p = receivePresence({ subtype: PRESENCE_MESSAGE, presence: { label: null, leaving: true } }, 'room-key-a', () => 5);
    expect(p).toEqual({ from: 'room-key-a', label: null, at: 5, leaving: true });
  });

  it('an ordinary presence carries no leaving mark, and only a true is one', () => {
    expect(receivePresence({ subtype: PRESENCE_MESSAGE, presence: { label: 'Noor' } }, 'k', () => 1).leaving).toBeUndefined();
    expect(receivePresence({ subtype: PRESENCE_MESSAGE, presence: { label: 'Noor', leaving: 'yes' } }, 'k', () => 1).leaving).toBeUndefined();
  });
});
