// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * Two ops whose declaration or words said less than they do (the op-descriptions check of 2026-12-31). The chat's
 * offer, the gate and `opWeight` read the declaration, and a model reads the description: both must be the truth.
 *   - `basis.settings` changes the app's language when it gets one: it is a write on this device, not a read.
 *   - `household.replaceDevice` retires EVERY other device of the person, not only the old phone; its sentence and the
 *     restore's own question say so.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { opWeight, verbKind } from '@onderling/app-manifest';
import { basisManifest } from '../manifest.js';

const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const settings = basisManifest.operations.find((o) => o.id === 'settings');

describe('basis.settings is declared as what it does', () => {
  it('it writes on this device (the language), so it is not a read', () => {
    expect(verbKind(basisManifest, settings.verb)).toBe('write');
    expect(settings.writes).toEqual({ scope: 'device', what: 'preference' });
    expect(opWeight(basisManifest, settings)).toBe(2);
  });
  it('its sentence names the language', () => {
    expect(json('../descriptions.en.json').settings.what).toMatch(/language/i);
    expect(json('../descriptions.nl.json').settings.what).toMatch(/taal/i);
  });
});

describe('household.replaceDevice says that every other device stops', () => {
  it('its sentence, in both languages', () => {
    expect(json('../../household/descriptions.en.json').replaceDevice.what).toMatch(/all your other devices/i);
    expect(json('../../household/descriptions.nl.json').replaceDevice.what).toMatch(/al je andere apparaten/i);
  });
  it("the restore's question before the retire says it is not only the old phone", () => {
    const hint = (lang) => {
      const v = json(`../src/locales/circle.${lang}.json`).restore_finish.intent_hint;
      return typeof v === 'string' ? v : v.text;
    };
    expect(hint('en')).toMatch(/every other device of yours/i);
    expect(hint('nl')).toMatch(/elk ander apparaat van je/i);
  });
});
