// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE RECOVERY PHRASE NEVER SHOWS BY ITSELF. It is the owner root: on screen in a café is a key handed to whoever
 * looks. The phone used to open the full phrase on every start until "Written down" was tapped ("Later" stored
 * nothing). Now a card on Vandaag says the key is not saved yet, and only its explicit "Toon" opens the words;
 * "Later" snoozes the card; "Opgeschreven" ends it. It shows for everyone whose device still holds words that are not
 * saved, a person with a handle and circles included. A restored device holds none, so it has nothing to show or save.
 */
import { describe, it, expect } from 'vitest';
import { onboardingCards, materializeOnboarding } from '../../src/v2/onboardingStrip.js';
import { createOnboardingFlags, KEY_SAVED_KEY, KEY_SNOOZED_UNTIL_KEY, keyCardPending } from '../../src/v2/onboardingFlags.js';

const memIo = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } }; };

describe('the key card', () => {
  it('comes first while the key is not saved — for everyone, a returning person included', () => {
    expect(onboardingCards({ handle: null, inCircle: false, introSeen: false, keyPending: true }).map((c) => c.id)).toEqual(['key', 'handle', 'intro']);
    expect(onboardingCards({ handle: 'anna', inCircle: false, introSeen: true, keyPending: false }).map((c) => c.id)).toEqual([]);
    expect(onboardingCards({ handle: 'anna', inCircle: true, introSeen: false, keyPending: true }).map((c) => c.id)).toEqual(['key']);
  });

  it('is pending until saved, and a snooze hides it until it runs out', async () => {
    const io = memIo();
    const flags = createOnboardingFlags(io);
    const now = 1_000_000;
    const wordsHere = () => true;
    expect(await keyCardPending(flags, { now, wordsHere })).toBe(true);
    await flags.snoozeKey(now + 5000);
    expect(io.m.get(KEY_SNOOZED_UNTIL_KEY)).toBe(String(now + 5000));
    expect(await keyCardPending(flags, { now: now + 4999, wordsHere })).toBe(false);
    expect(await keyCardPending(flags, { now: now + 5000, wordsHere })).toBe(true);
    await flags.markKeySaved();
    expect(io.m.get(KEY_SAVED_KEY)).toBe('1');
    expect(await keyCardPending(flags, { now: now + 99_999_999, wordsHere })).toBe(false);
  });

  it('never on a device that cannot show the words: a restored one, or a host that cannot say', async () => {
    const flags = createOnboardingFlags(memIo());
    expect(await keyCardPending(flags, { wordsHere: () => false })).toBe(false);
    expect(await keyCardPending(flags, { wordsHere: () => undefined })).toBe(false);   // the agent is not up yet
    expect(await keyCardPending(flags)).toBe(false);
  });

  it('materializes from the host\'s keyPending, and the card carries no words', async () => {
    const callSkill = async () => ({ entry: { handle: null } });
    const b = await materializeOnboarding({ id: 'o' }, { callSkill, introSeen: async () => true, keyPending: async () => true });
    expect(b.content.cards[0]).toEqual({ id: 'key' });
  });
});

describe('the phone does not open the phrase at start', () => {
  it('App.js has no boot-time phrase screen any more', async () => {
    const fs = await import('node:fs/promises');
    const src = await fs.readFile(new URL('../../../basis-mobile/App.js', import.meta.url), 'utf8');
    expect(src).not.toMatch(/shouldShowCreateMnemonic|mnemonicState|<MnemonicCreateScreen/);
  });
});
