/**
 * HIDING ON NEARBY DIALS NOBODY. On two phones (2026-12-23) a device on Quiet still made a newcomer show "1 more here":
 * it dialled every device it discovered, and a dial hands the newcomer its key and a connection. Now, while the view is
 * open and the device hides (Quiet, no level chosen yet, or appearing as nobody), the screen tells the surface to dial
 * nobody; announced it dials as before, and at rest (the view closed) it dials again, so a phone still finds its own
 * siblings (they match by the whisper, which needs a connection).
 */
import { describe, it, expect } from 'vitest';
import { createNearbyScreen } from '../../src/v2/nearbyScreen.js';

const settle = () => new Promise((r) => setTimeout(r, 0));

function build({ chosen = true, level = 'handle' } = {}) {
  const dialing = [];
  let last = null;
  const control = {
    set(state) { last = { requested: state, effective: state }; return last; },
    report: () => last,
    setHiding(on) { dialing.push(!on); },   // recorded as "dials": hiding = dials nobody
  };
  const state = { chosen, level };
  const screen = createNearbyScreen({
    control, levelChosen: () => state.chosen, roomLevel: async () => state.level, t: (k) => k,
  });
  return { screen, dialing, state, now: () => dialing.at(-1) };
}

describe('Nearby: hiding dials nobody', () => {
  it('announced (a level chosen, not quiet): dials', async () => {
    const { screen, now } = build();
    screen.open(); await settle();
    expect(now()).toBe(true);
    screen.close();
  });

  it('Quiet: dials nobody; out of Quiet: dials again', async () => {
    const { screen, now } = build();
    screen.open(); await settle();
    screen.setQuiet(true); await settle();
    expect(now()).toBe(false);
    screen.setQuiet(false); await settle();
    expect(now()).toBe(true);
    screen.close();
  });

  it('appearing as nobody: dials nobody', async () => {
    const { screen, now } = build({ level: 'none' });
    screen.open(); await settle();
    expect(now()).toBe(false);
    screen.close();
  });

  it('the level changed to nobody with the view open: dials nobody from then on', async () => {
    const { screen, state, now } = build();
    screen.open(); await settle();
    expect(now()).toBe(true);
    state.level = 'none';
    screen.levelChanged(); await settle();
    expect(now()).toBe(false);
    screen.close();
  });

  it('no level chosen yet (unlisted): dials nobody', async () => {
    const { screen, now } = build({ chosen: false });
    screen.open(); await settle();
    expect(now()).toBe(false);
    screen.close();
  });

  it('the view closed while quiet: at rest it dials again (siblings are found that way)', async () => {
    const { screen, now } = build();
    screen.open(); await settle();
    screen.setQuiet(true); await settle();
    screen.close(); await settle();
    expect(now()).toBe(true);
  });
});
