import { describe, it, expect } from 'vitest';
import { missingRowWords } from './lint-capability-row-words.mjs';
import { catalogueManifests } from '../apps/basis/src/v2/manifestSources.js';
import { sharedLocale } from '../apps/basis/src/locales/index.js';

const manifest = { app: 'repairbot', nouns: { repair: { atoms: ['add', 'submit'] } }, operations: [] };
const words = (verbs, nouns) => ({
  nl: { circle: { settings: { verb: verbs } }, noun: nouns },
  en: { circle: { settings: { verb: verbs } }, noun: nouns },
});

describe('lint-capability-row-words', () => {
  it('names a verb and a noun with no word, per language', () => {
    const out = missingRowWords([manifest], words({ add: { text: 'Toevoegen' } }, {}));
    expect(out.some((l) => l.startsWith('nl: verb "submit"'))).toBe(true);
    expect(out.some((l) => l.startsWith('en: noun "repair"'))).toBe(true);
    expect(out.some((l) => l.includes('verb "add"'))).toBe(false);
  });

  it('is quiet when every declinable row has both words', () => {
    const out = missingRowWords([manifest], words({ add: { text: 'Add' }, submit: { text: 'Submit' } }, { repair_other: { text: 'repairs' } }));
    expect(out).toEqual([]);
  });

  it('the app as it runs: every declinable row of the catalogue has its words', () => {
    expect(missingRowWords(catalogueManifests(), sharedLocale)).toEqual([]);
  });
});
