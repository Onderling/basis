/**
 * Nearby the first time it is opened: the introduction's own Nearby sentences, once per device.
 * Frits 2026-12-29 12:57: "the first-use intro already explains Nearby; show those same sentences on the Nearby tab the
 * first time it is opened" — the deck's own locale key (no copy), a once-only mark kept like the other first-run flags.
 */
import { describe, it, expect } from 'vitest';
import { introStep, INTRO_CARDS, nearbyFirstOpenIntro, nearbyIntroAfter } from '../../src/v2/introDeck.js';
import { createOnboardingFlags, NEARBY_INTRO_SEEN_KEY } from '../../src/v2/onboardingFlags.js';
import { STORAGE } from '../../src/v2/storageRegister.js';

const memIo = () => {
  const m = new Map();
  return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
};

describe('the Nearby tab the first time', () => {
  it('not seen on this device: the deck\'s own Nearby body key, not a copy', () => {
    const card = introStep(INTRO_CARDS.indexOf('nearby'));
    expect(nearbyFirstOpenIntro({ seen: false })).toEqual({ bodyKey: card.bodyKey });
    expect(card.bodyKey).toBe('circle.introDeck.nearby_body');
  });

  it('seen, or not known yet: nothing (a failed read never shows it twice in a row)', () => {
    expect(nearbyFirstOpenIntro({ seen: true })).toBeNull();
    expect(nearbyFirstOpenIntro({})).toBeNull();
    expect(nearbyFirstOpenIntro()).toBeNull();
  });

  it('the once-only mark is a first-run flag of the storage register, kept per device', async () => {
    expect(NEARBY_INTRO_SEEN_KEY).toBe(STORAGE.nearbyIntroSeen.name);
    expect(STORAGE.nearbyIntroSeen).toMatchObject({ kind: 'key', forget: 'keep', shells: ['web', 'mobile'] });
    const io = memIo();
    const flags = createOnboardingFlags(io);
    expect(await flags.isNearbyIntroSeen()).toBe(false);
    await flags.markNearbyIntroSeen();
    expect(await flags.isNearbyIntroSeen()).toBe(true);
    expect(io.m.get(NEARBY_INTRO_SEEN_KEY)).toBe('1');
  });
});

describe('the Nearby intro goes when it has done its work (ledger: it stayed until another tab and back)', () => {
  const shown = { bodyKey: 'circle.introDeck.nearby_body' };
  it('its close mark takes it away at once', () => {
    expect(nearbyIntroAfter(shown, 'close')).toBeNull();
  });
  it('the first-time wizard done: the explanation went with it', () => {
    expect(nearbyIntroAfter(shown, 'wizard-done')).toBeNull();
  });
  it('anything else keeps it for this open; nothing shown stays nothing', () => {
    expect(nearbyIntroAfter(shown, 'tab')).toBe(shown);
    expect(nearbyIntroAfter(shown)).toBe(shown);
    expect(nearbyIntroAfter(null, 'close')).toBeNull();
  });
});
