/**
 * WHAT THE ROOM SEES OF ME, SAID AS IT IS (two phones, 2026-12-23). With "Nobody" picked, this phone's own line still
 * said "You appear here as Noa." The line now comes from one shared function that knows the level. Under Nobody the
 * device hides like Quiet (not seen, and seeing nobody), and the line says that (2026-12-24).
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

  it('the Nobody line says what the screen does: appearing as nobody hides (not seen, and seeing nobody)', async () => {
    // Under Nobody the screen hides like Quiet (nearbyScreen `hidingNow`): no link is opened or kept, so the room shows
    // nobody, not "one more person", and this device sees nobody either (two phones, 2026-12-24).
    const { createNearbyScreen } = await import('../../src/v2/nearbyScreen.js');
    const hiding = [];
    const screen = createNearbyScreen({
      control: { set: (s) => ({ requested: s, effective: s }), report: () => null, setHiding: (on) => hiding.push(on) },
      levelChosen: () => true, roomLevel: async () => 'none', t: (k) => k,
    });
    screen.open(); await new Promise((r) => setTimeout(r, 0));
    expect(hiding.at(-1), 'the screen hides under Nobody').toBe(true);
    screen.close();
    const en = textOf(EN, 'circle.nearbyScreen.as_self_nobody');
    const nl = textOf(NL, 'circle.nearbyScreen.as_self_nobody');
    expect(en).not.toMatch(/one more person/);
    expect(en).toMatch(/you see nobody/);
    expect(nl).not.toMatch(/nog iemand/);
    expect(nl).toMatch(/ziet ook niemand/);
  });
});
