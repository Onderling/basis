/**
 * WHAT THE ROOM SEES OF ME, SAID AS IT IS (two phones, 2026-12-23). With "Nobody" picked, the other phone showed only "1
 * more here" and no name, as designed, yet this phone's own line still said "You appear here as Noa." The line now comes
 * from one shared function that knows the level: under Nobody it says the room sees no name.
 */
import { describe, it, expect } from 'vitest';
import { nearbyAppearLine, nearbyRoomSelfView } from '../../src/v2/nearbyIdentity.js';
import EN from '../../src/locales/circle.en.json' with { type: 'json' };
import NL from '../../src/locales/circle.nl.json' with { type: 'json' };

const textOf = (dict, key) => key.split('.').slice(1).reduce((o, k) => o?.[k], dict)?.text;
const view = nearbyRoomSelfView({ self: 'default', ask: false, choices: ['default'] }, [], { handle: 'Noa' });

describe('the own line in the Nearby room', () => {
  it('under Nobody: no name, and it says the room sees none', () => {
    for (const where of ['menu', 'face']) {
      const line = nearbyAppearLine(view, { level: 'none', where });
      expect(line.key).toBe('circle.nearbyScreen.as_self_nobody');
      expect(line.name).toBeUndefined();
    }
  });

  it('under any other level: the name the room sees, in the menu and under the face', () => {
    for (const level of ['handle', 'profile', 'full']) {
      expect(nearbyAppearLine(view, { level, where: 'menu' })).toEqual({ key: 'circle.nearbyScreen.menu_appear_as', name: view.self });
      expect(nearbyAppearLine(view, { level, where: 'face' })).toEqual({ key: 'circle.nearbyScreen.as_self', name: view.self });
    }
  });

  it('while the level is still being read: the name, not a claim of Nobody', () => {
    expect(nearbyAppearLine(view, { level: null, where: 'face' }).key).toBe('circle.nearbyScreen.as_self');
  });

  it('several selves and none chosen: the one question; no room self: nothing', () => {
    const asking = nearbyRoomSelfView({ self: null, ask: true, choices: ['default', 'p2'] }, [{ id: 'p2', name: 'Werk' }]);
    expect(nearbyAppearLine(asking, { level: 'none', where: 'menu' })).toEqual({ key: 'circle.nearbyScreen.as_self_pick' });
    expect(nearbyAppearLine(null, { level: 'handle', where: 'menu' })).toBeNull();
  });

  it('the Nobody line has words in both languages', () => {
    expect(textOf(EN, 'circle.nearbyScreen.as_self_nobody')).toBeTruthy();
    expect(textOf(NL, 'circle.nearbyScreen.as_self_nobody')).toBeTruthy();
  });
});
