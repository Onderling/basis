/**
 * THE SHOPPING LIST IS FOUND BY ITS ROLE'S WORDS, IN EITHER LANGUAGE. With the circle Thuis holding the shopping list
 * "Boodschappen", "add bread and cheese to shopping" offered to make a NEW own list "shopping": the list was found by
 * its name only. The role's words ("shopping", "groceries", "the shopping list", "boodschappen") name the circle's
 * shopping list whatever it is called; a list really called so keeps its own name.
 *
 * What is ONE item stays the model's call (docs/decisions.md 2026-10-22): "bread and cheese" without a model is one
 * line on the list, never a split by rule.
 */
import { describe, it, expect } from 'vitest';
import { plusLineOutcome } from '../../src/v2/vandaagPlus.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';

const byOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const circle = (id, name, apps, lists = []) => ({ id, name, lists, manifestsByOrigin: Object.fromEntries(apps.map((a) => [a, byOrigin[a]])) });
const thuis = circle('c1', 'Thuis', ['lists', 'tasks', 'calendar', 'pinboard'], [{ name: 'Boodschappen', kind: 'shopping' }]);
const straat = circle('c2', 'Straat', ['pinboard']);

describe('the shopping list by its role\'s words', () => {
  for (const [line, text] of [
    ['add bread to shopping', 'bread'],
    ['add milk to the shopping list', 'milk'],
    ['put bread on the groceries', 'bread'],
    ['add bread and cheese to shopping', 'bread and cheese'],
    ['zet melk op de boodschappenlijst', 'melk'],
  ]) {
    it(`"${line}" lands on Thuis' Boodschappen, at once, never a new own list`, () => {
      const r = plusLineOutcome(line, { circles: [thuis, straat], lang: 'en' });
      expect(r?.makeList, 'no new list offered').toBeUndefined();
      expect(r).toMatchObject({ kind: 'circle', atOnce: true, circleId: 'c1', command: { appOrigin: 'lists', opId: 'addToList', args: { list: 'Boodschappen', text } } });
    });
  }

  it('a list really called "Shopping" keeps its own name (the role word does not take it over)', () => {
    const werk = circle('c3', 'Werk', ['lists'], [{ name: 'Shopping', kind: 'list' }, { name: 'Inkoop', kind: 'shopping' }]);
    const r = plusLineOutcome('add pens to shopping', { circles: [werk], lang: 'en' });
    expect(r).toMatchObject({ kind: 'circle', circleId: 'c3', command: { opId: 'addToList', args: { list: 'Shopping', text: 'pens' } } });
  });

  it('a circle with no shopping list does not read the role word', () => {
    const r = plusLineOutcome('add bread to shopping', { circles: [circle('c4', 'Club', ['lists'], [{ name: 'Feest', kind: 'list' }])], lang: 'en' });
    expect(r?.kind === 'circle' && r.circleId === 'c4').toBe(false);
  });
});
