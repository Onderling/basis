/**
 * The words of a refused subtask, through the REAL translator: every `errorKey` the tasks app's subtask ops return says
 * a sentence in English and Dutch (never its raw key), and adding them broke no neighbour (the Tasks tab's label is
 * still a string: the keys once landed inside `tabs.tasks` and turned that label into an object).
 */
// @reads-source
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initLocalisation, t } from '../src/localisation.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SUBTASKS = readFileSync(path.join(HERE, '../../tasks-v0/src/skills/subtasks.js'), 'utf8');
const KEYS = [...new Set([...SUBTASKS.matchAll(/errorKey:\s*'([^']+)'/g)].map((m) => m[1]))];

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

describe('a refused subtask says why, in the person\'s language', () => {
  it('the tasks app words its subtask refusals by key', () => {
    expect(KEYS.length).toBeGreaterThanOrEqual(3);
  });

  for (const lng of ['en', 'nl']) {
    it(`every subtask errorKey is a sentence in ${lng}`, () => {
      for (const key of KEYS) {
        const said = t(key, {}, lng);
        expect(typeof said, `${key} in ${lng}`).toBe('string');
        expect(said, `${key} in ${lng} came back as its raw key`).not.toBe(key);
        expect(said).not.toMatch(/returned an object/);
      }
    });

    it(`the lists' answers to an add under a task that waits are sentences in ${lng}`, () => {
      for (const key of ['circle.lists.subtask_provisional', 'circle.lists.subtask_held']) {
        const said = t(key, { text: 'Fietsen eruit', name: 'Schuur' }, lng);
        expect(typeof said, `${key} in ${lng}`).toBe('string');
        expect(said, `${key} in ${lng} came back as its raw key`).not.toBe(key);
        expect(said).toContain('Fietsen eruit');
        expect(said).toContain('Schuur');
      }
    });

    it(`the Tasks tab's label is still a string in ${lng}`, () => {
      const label = t('circle.tabs.tasks', {}, lng);
      expect(typeof label).toBe('string');
      expect(label).not.toMatch(/returned an object|^circle\.tabs\.tasks$/);
    });
  }
});
