/**
 * The start cover's logo lies where Android's start drew it, whatever `measureInWindow` answers.
 *
 * Seen on the Fairphone 2027-01-01 (APK f3ae9a5c8): the logo stepped 81 px (about 29.5 points, the status bar) DOWN in
 * one frame, just after the cover was mounted. The cover lies over the app's root, which draws under the status bar
 * from the display's top; React Native's measureInWindow on Android subtracts the visible window frame's top (the
 * status bar), so it answered y = -29.5 for a view whose top is the display's top, and the centre was moved by that.
 */
import { describe, it, expect } from 'vitest';
import { startCoverPlace } from '../src/rn/startCoverPlace.js';

const display = { width: 392.7, height: 850.9 };
const window = { width: 392.7, height: 805.1 };   // without the navigation bar
const STATUS = 29.5;

describe('startCoverPlace', () => {
  it('before the cover is measured: the logo on the display\'s centre', () => {
    const p = startCoverPlace({ display, window, box: null });
    expect(p.centreX).toBeCloseTo(display.width / 2);
    expect(p.centreY).toBeCloseTo(display.height / 2);
  });

  it('measured from below the status bar (y = -status bar): the logo does not move', () => {
    const before = startCoverPlace({ display, window, box: null });
    const after = startCoverPlace({ display, window, box: { x: 0, y: -STATUS, width: display.width, height: display.height } });
    expect(after.centreX).toBeCloseTo(before.centreX);
    expect(after.centreY).toBeCloseTo(before.centreY);
    expect(after.width).toBe(display.width);
    expect(after.height).toBe(display.height);
  });

  it('the bar\'s top, measured the same way, is turned into the cover\'s own points', () => {
    const box = { x: 0, y: -STATUS, width: display.width, height: display.height };
    // the bar's top at 780 points from the display's top reads 780 - 29.5 from measureInWindow
    const p = startCoverPlace({ display, window, box, barTop: 780 - STATUS });
    expect(p.barTop).toBeCloseTo(780);
  });
});
