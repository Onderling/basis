// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The phone's "Download sealed archive" says, right under the button, that the file cannot be restored in the app
 * yet — web parity (circleMyData.js paints the same shared key under its button). Nothing in the app reads the file
 * back (archiveSource is only called in tests), so without the line a person without a pod holds a file that looks
 * like a backup.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sharedCircleLocale } from '@onderling-app/basis';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('the archive download on a phone', () => {
  const src = read('../src/screens/v2/CircleMyDataScreen.js');
  it('says the file cannot be restored yet, right after the button', () => {
    const at = src.indexOf('testID="mydata-history-export"');
    expect(at).toBeGreaterThan(0);
    const after = src.slice(at, at + 900);
    expect(after).toMatch(/testID="mydata-history-export-note"/);
    expect(after).toMatch(/t\('circle\.mydata\.history_export_note'\)/);
  });
  it('reads the one shared key, in both languages', () => {
    for (const lang of ['en', 'nl']) {
      expect(sharedCircleLocale[lang]?.mydata?.history_export_note?.text, lang).toBeTruthy();
    }
  });
});
