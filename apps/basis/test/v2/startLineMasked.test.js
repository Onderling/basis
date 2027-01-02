/**
 * THE START'S LINE BEGINS MASKED BY THE DISC (Frits 2027-01-02): in the logo the line lies wholly inside the ring, its
 * ends cut by the circle, and only in the move does it break out and run to the screen's edges. The shared start
 * (src/v2/startLine.js) says so for both shells: the logo's line as a band clipped to the ring's inside (`mask`), and
 * the moving line short enough to lie inside the ring until the move grows it.
 */
import { describe, it, expect } from 'vitest';
import { START_LOGO_PHONE_DISC, startLineFrames, startLineTracks, startLogo } from '../../src/v2/startLine.js';

const corners = (b) => [[b.left, b.top], [b.left + b.width, b.top], [b.left, b.top + b.height], [b.left + b.width, b.top + b.height]];
const farthest = (b, cx, cy) => Math.max(...corners(b).map(([x, y]) => Math.hypot(x - cx, y - cy)));

const SCREENS = [
  { width: 411, height: 914, disc: START_LOGO_PHONE_DISC, centreX: 205.5, centreY: 457 },
  { width: 390, height: 780 },
  { width: 200, height: 300 },
  { width: 1400, height: 900 },
];

describe('the logo\'s line starts masked by the disc', () => {
  for (const screen of SCREENS) {
    it(`at the start nothing of the line is outside the ring (${screen.width}x${screen.height})`, () => {
      const { disc, line, mask } = startLogo(screen);
      const cx = disc.left + disc.size / 2; const cy = disc.top + disc.size / 2;
      // the ring is a 1-point hairline inside the disc's box: its inside is the mask
      expect(mask.size).toBe(disc.size - 2);
      expect(mask.left + mask.size / 2).toBeCloseTo(cx);
      expect(mask.top + mask.size / 2).toBeCloseTo(cy);
      // the moving line lies wholly inside the ring at progress 0
      expect(farthest(line, cx, cy)).toBeLessThan(mask.size / 2);
      const frames = startLineFrames({ ...screen, barTop: screen.height - 60 });
      expect(farthest(frames[0].line, cx, cy)).toBeLessThan(mask.size / 2);
      // the masked band is the logo's line at the ring's full width, cut by the ring: at the start it shows
      expect(mask.band).toMatchObject({ top: line.top, height: line.height });
      expect(mask.band.width).toBe(mask.size);
      expect(frames[0].mask).toBe(1);
    });
  }

  it('later the line breaks out of the disc and the mask goes', () => {
    const screen = SCREENS[0];
    const { disc } = startLogo(screen);
    const cx = disc.left + disc.size / 2; const cy = disc.top + disc.size / 2;
    const frames = startLineFrames({ ...screen, barTop: 850 });
    const out = frames.find((f) => f.line.width === screen.width);
    expect(farthest(out.line, cx, cy)).toBeGreaterThan(disc.size / 2);
    // the mask stays until the ring has let go, and is gone once the line is out
    expect(frames.find((f) => f.at === 0.2).mask).toBe(1);
    expect(out.mask).toBe(0);
    expect(frames[frames.length - 1].mask).toBe(0);
    // the phone's tracks carry it too
    expect(startLineTracks(screen).mask).toEqual(frames.map((f) => f.mask));
  });
});
