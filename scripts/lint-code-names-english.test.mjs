import { describe, it, expect } from 'vitest';
import { dutchIn, dutchNames, exportedNames, redMessage } from './lint-code-names-english.mjs';

describe('lint-code-names-english', () => {
  it('finds a Dutch word as a word of the name, in any casing', () => {
    expect(dutchIn('vandaagPlus.js')).toEqual(['vandaag']);
    expect(dutchIn('renderMij')).toEqual(['mij']);
    expect(dutchIn('MIJ_TABS')).toEqual(['mij']);
    expect(dutchIn('circle-kring.css')).toEqual(['kring']);
  });
  it('not a word inside another word, and not one that is English too', () => {
    for (const n of ['kringloop', 'admijt', 'todayPlus', 'mapOf', 'makerOf', 'tasksTaken', 'dagOrder']) expect(dutchIn(n), n).toEqual([]);
  });
  it('reads every way a file exports a name, by the name it is exported under', () => {
    expect(exportedNames('export function a() {}\nexport async function b() {}\nexport const c = 1;\nexport class D {}\nexport default function e() {}\nexport { f, g as h };\nconst mijOwn = 1;\n'))
      .toEqual(['a', 'b', 'c', 'D', 'e', 'f', 'h']);
  });
  it('names the file, or the file and the export; a name that is not exported is left alone', () => {
    const src = { 'apps/x/src/vandaag.js': 'export const ok = 1;', 'apps/x/src/b.js': 'export const mijTabs = 1;\nconst kringen = 2;', 'apps/x/kring.css': '.x{}' };
    expect(dutchNames(Object.keys(src), (f) => src[f])).toEqual(['apps/x/kring.css', 'apps/x/src/b.js#mijTabs', 'apps/x/src/vandaag.js']);
  });
  it('the red message says which word, what to call it, and what to do with a renamed one', () => {
    const msg = redMessage(['apps/x/src/b.js#mijTabs'], ['apps/x/src/vandaag.js']);
    expect(msg).toMatch(/b\.js#mijTabs.*mij → me/);
    expect(msg).toMatch(/--write/);
  });
});
