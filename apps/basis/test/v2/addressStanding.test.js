/**
 * WHAT A KEPT LINE SAYS IT WAITS FOR. A restored device that no member answered cannot tell whether they are away or have
 * retired the address it came back at, so the line names both ways out; the one that is certain is named alone.
 */
import { describe, it, expect } from 'vitest';
import { createAddressStanding } from '../../src/v2/addressStanding.js';

const reasonWhen = ({ retired = false, seeking = false, retireDue = false, historyAway = false }) => createAddressStanding({
  seeking: () => seeking, retired: async () => retired, retireDue: () => retireDue,
}).cannotSpeakIn('huis', { historyAway });

describe('why a line is kept', () => {
  it('the history is away and the retire is due: either a member answers, or the person retires their other devices', async () => {
    expect(await reasonWhen({ historyAway: true, retireDue: true })).toBe('history-or-retire');
    expect(await reasonWhen({ historyAway: true, retireDue: true, seeking: true })).toBe('history-or-retire');
  });

  it('…and the address is known to be retired: only the retire helps', async () => {
    expect(await reasonWhen({ historyAway: true, retireDue: true, retired: true })).toBe('retire-first');
  });

  it('no retire is due: a member\'s answer', async () => {
    expect(await reasonWhen({ historyAway: true })).toBe('circle-history');
    expect(await reasonWhen({ historyAway: true, retired: true })).toBe('circle-history');
  });

  it('the history is here: what the address itself says', async () => {
    expect(await reasonWhen({})).toBeNull();
    expect(await reasonWhen({ retireDue: true })).toBeNull();
    expect(await reasonWhen({ retired: true, retireDue: true })).toBe('retire-first');
    expect(await reasonWhen({ seeking: true, retireDue: true })).toBe('retire-first');
    expect(await reasonWhen({ retired: true })).toBe('address-moving');
  });
});
