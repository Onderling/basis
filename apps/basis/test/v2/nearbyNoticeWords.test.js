// @reads-source
/**
 * WHAT A CARD SHARE SAYS IS FILLED IN ONCE (phone walk 2026-12-07): after "Share back" in a contact thread the line
 * read "You shared how to reach you with" and then the raw name placeholder in double braces, where the Nearby screen
 * said "… with Fair." for the same share. The thread painted the notice's key and dropped its name. `nearbyNoticeText`
 * (nearbyRoomBinding.js) turns a notice into its words, name included; every shell that paints a share notice calls it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { reachShareNotice, nearbyNoticeText } from '../../src/v2/nearbyRoomBinding.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const en = JSON.parse(read('../../src/locales/circle.en.json'));
// the app's own fill: a name that is not handed over stays as its placeholder, which is what the phone showed
const t = (key, vars = {}) => {
  const entry = key.split('.').slice(1).reduce((o, k) => o?.[k], en);
  return String(entry?.text ?? key).replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
};

describe('the words of a card share', () => {
  it('a share that names the receiver says the name, never a placeholder', () => {
    const said = nearbyNoticeText(reachShareNotice({ ok: true, name: 'Fair' }), t);
    expect(said).toBe('You shared how to reach you with Fair.');
  });
  it('every share notice comes out without a double brace', () => {
    const results = [
      { ok: true, name: 'Noor' }, { ok: true }, { ok: false },
      { ok: false, reason: 'nothing-to-share', why: 'no-address' }, { ok: false, reason: 'nothing-to-share', why: 'no-self' },
      { ok: false, reason: 'nothing-to-share' }, { ok: false, reason: 'not-in-room' },
    ];
    for (const r of results) {
      const said = nearbyNoticeText(reachShareNotice(r), t);
      expect(said, JSON.stringify(r)).toBeTruthy();
      expect(said, JSON.stringify(r)).not.toMatch(/\{\{|\}\}/);
      expect(said, JSON.stringify(r)).not.toMatch(/^circle\./);
    }
  });
  it('nothing to say stays nothing', () => {
    expect(nearbyNoticeText(null, t)).toBeNull();
    expect(nearbyNoticeText(reachShareNotice({ ok: false, reason: 'no-press' }), t)).toBeNull();
  });
});

describe('every shell paints a share notice through nearbyNoticeText', () => {
  const SHELLS = {
    'web host': read('../../web/v2/circleApp.js'),
    'web nearby screen': read('../../web/v2/circleNearby.js'),
    'mobile launcher': read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js'),
    'mobile contact thread': read('../../../basis-mobile/src/screens/v2/ContactThreadScreen.js'),
  };
  for (const [shell, src] of Object.entries(SHELLS)) {
    it(`${shell}: fills no nearbyScreen key from a notice itself`, () => {
      expect(src, `${shell} builds a notice sentence from its key`).not.toMatch(/circle\.nearbyScreen\.\$\{(said|notice)\.key\}/);
    });
  }
});
