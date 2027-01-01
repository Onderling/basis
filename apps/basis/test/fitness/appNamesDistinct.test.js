/**
 * No two apps a circle composes have the same name in one language (`circle.settings.app.*`).
 *
 * The household app and the lists app were both "Lists" / "Lijsten": the settings page showed two "Lists" folds and two
 * "Lists" switches, and nothing told a person which was which. A new app named like an existing one gives no error, so
 * this reads the locale files.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const appNames = (lang) => {
  const json = JSON.parse(readFileSync(fileURLToPath(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url)), 'utf8'));
  return Object.entries((json.circle ?? json).settings.app).map(([app, v]) => [app, v.text]);
};

describe('app names in a circle\'s settings', () => {
  for (const lang of ['en', 'nl']) {
    it(`are distinct in ${lang}`, () => {
      const byName = new Map();
      for (const [app, name] of appNames(lang)) byName.set(name, [...(byName.get(name) ?? []), app]);
      expect([...byName].filter(([, apps]) => apps.length > 1)).toEqual([]);
    });
  }
});
