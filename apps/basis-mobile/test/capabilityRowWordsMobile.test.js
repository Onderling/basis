/**
 * The capability rows of a circle's "What I take part in" on a phone read as words, through the real mobile t() the
 * screen wires (CircleSettingsScreen paints `circleOwnRowLabel`, which reads `capabilityLabel`): never a raw key such
 * as "Afronden · shopping" or "submit · contact". The rule over every row is the guard lint-capability-row-words;
 * this pins that the phone's bundle carries the same words.
 */
import { describe, it, expect } from 'vitest';
import { capabilityLabel } from '../../basis/src/v2/capabilityLabel.js';
import { t } from '../src/core/localisation.js';

const inLang = (lng) => (key, params) => t(key, params, lng);

describe('capability rows on a phone', () => {
  it('say a verb and a noun word in Dutch', () => {
    const tt = inLang('nl');
    expect(capabilityLabel(tt, { atom: 'complete', noun: 'shopping' })).toBe('Afronden · boodschap');
    expect(capabilityLabel(tt, { atom: 'submit', noun: 'contact' })).toBe('Indienen · contact');
    expect(capabilityLabel(tt, { atom: 'approve', noun: 'inbox-item' })).toBe('Goedkeuren · melding in je inbox');
  });
  it('and in English', () => {
    const tt = inLang('en');
    expect(capabilityLabel(tt, { atom: 'complete', noun: 'shopping' })).toBe('Complete · shopping item');
    expect(capabilityLabel(tt, { atom: 'revoke', noun: 'agent' })).toBe('Revoke · agent');
  });
});
