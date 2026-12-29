import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { declaredDataMark, markModule, MARK_MODULE } from './lint-data-mark.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

describe('lint-data-mark', () => {
  it('reads every declared break under apps/ and packages/, node_modules left out, as path@since, sorted', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'data-mark-'));
    const put = (rel, body) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), body); };
    put('apps/a/src/store.data-break.json', JSON.stringify({ since: '2026-12-01' }));
    put('packages/p/src/wire.data-break.json', JSON.stringify({ since: '2026-11-01' }));
    put('packages/p/node_modules/x/src/dep.data-break.json', JSON.stringify({ since: '2020-01-01' }));
    put('apps/a/src/broken.data-break.json', 'not json');
    expect(declaredDataMark(root)).toBe('apps/a/src/broken@?,apps/a/src/store@2026-12-01,packages/p/src/wire@2026-11-01');
  });

  it('no declaration: the mark says none', () => {
    expect(declaredDataMark(mkdtempSync(path.join(tmpdir(), 'data-mark-empty-')))).toBe('none');
  });

  it('the committed module says what this tree declares', () => {
    expect(readFileSync(path.join(ROOT, MARK_MODULE), 'utf8')).toBe(markModule(declaredDataMark(ROOT)));
  });
});
