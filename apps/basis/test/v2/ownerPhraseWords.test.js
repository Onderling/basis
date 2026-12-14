import { describe, it, expect } from 'vitest';
import { typeBackSaid, checkSaid } from '../../src/v2/ownerPhraseWords.js';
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
  it('every key it names is in both languages', () => {
    const keys = ['typeback_done', 'typeback_wrong', 'typeback_failed', 'check_right', 'check_wrong'].map((k) => `circle.mydata.${k}`);
    for (const k of keys) { expect(has(en, k), `en ${k}`).toBe(true); expect(has(nl, k), `nl ${k}`).toBe(true); }
  });
});
