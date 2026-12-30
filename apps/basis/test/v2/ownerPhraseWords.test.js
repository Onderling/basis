import { describe, it, expect } from 'vitest';
import { typeBackSaid, checkSaid, revealSaid } from '../../src/v2/ownerPhraseWords.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const has = (bundle, key) => Boolean(key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], bundle));

describe('what a shell says about the phrase', () => {
  it('typed back: done only when the op moved the device; a wrong word and another person\'s phrase say the same', () => {
    expect(typeBackSaid({ ok: true, migrated: true })).toEqual({ done: true, key: 'circle.mydata.typeback_done' });
    expect(typeBackSaid({ ok: false, error: 'invalid-phrase' }).key).toBe('circle.mydata.typeback_wrong');
    expect(typeBackSaid({ ok: false, error: 'not-this-phrase' }).key).toBe('circle.mydata.typeback_wrong');
    for (const r of [null, { ok: false, error: 'not-moved' }, { ok: false, error: 'phrase-not-stored' }]) expect(typeBackSaid(r)).toEqual({ done: false, key: 'circle.mydata.typeback_failed' });
  });
  it('checked: right only on alreadyYou', () => {
    expect(checkSaid({ ok: true, alreadyYou: true })).toBe('circle.mydata.check_right');
    for (const r of [null, { ok: false, error: 'invalid-phrase' }, { ok: true, alreadyYou: false, checked: true }]) expect(checkSaid(r)).toBe('circle.mydata.check_wrong');
  });
  it('revealed on the phone: the words, the no-lock line beside them, or why they stay hidden', () => {
    const m = 'a b c';
    expect(revealSaid({ shown: false, mnemonic: m, noLock: false })).toEqual({ words: m, refusedKey: null, noLockKey: null });
    expect(revealSaid({ shown: false, mnemonic: m, noLock: true }).noLockKey).toBe('circle.mydata.mnemonic_no_screen_lock');
    expect(revealSaid({ ok: false, error: 'lock-not-passed' })).toEqual({ words: '', refusedKey: 'circle.mydata.mnemonic_lock_not_passed', noLockKey: null });
    expect(revealSaid({ ok: false, error: 'phrase-not-stored' })).toEqual({ words: '', refusedKey: null, noLockKey: null });
  });
  it('every key it names is in both languages', () => {
    const keys = ['typeback_done', 'typeback_wrong', 'typeback_failed', 'check_right', 'check_wrong', 'mnemonic_lock_not_passed', 'mnemonic_no_screen_lock', 'mnemonic_lock_prompt'].map((k) => `circle.mydata.${k}`);
    for (const k of keys) { expect(has(en, k), `en ${k}`).toBe(true); expect(has(nl, k), `nl ${k}`).toBe(true); }
  });
});
