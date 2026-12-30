/**
 * THE PHRASE'S OWN WORDS DO NOT STAY IN WHAT IT MAKES. "nieuwe taak: lamp vervangen" made the task ": lamp vervangen",
 * "add task mow the lawn" the task "task mow the lawn" (the shorter verb "add" won), 'mark "lamp vervangen" done'
 * ticked an item called 'mark "lamp vervangen"', and "remind me to call the dentist tomorrow" made an appointment
 * titled "remind me to call the dentist". Each line makes the thing by its own words, in en and nl.
 */
import { describe, it, expect } from 'vitest';
import { plusLineOutcome } from '../../src/v2/vandaagPlus.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';

const byOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const circle = (id, name, apps, lists = []) => ({ id, name, lists, manifestsByOrigin: Object.fromEntries(apps.map((a) => [a, byOrigin[a]])) });
const circles = [circle('c1', 'Thuis', ['lists', 'tasks', 'calendar', 'pinboard'], [{ name: 'Boodschappen', kind: 'shopping' }]), circle('c2', 'Straat', ['pinboard'])];
const read = (line, lang) => plusLineOutcome(line, { circles, lang });

describe('a phrase\'s command words stay out of what it makes', () => {
  for (const [lang, line, text] of [
    ['nl', 'nieuwe taak: lamp vervangen', 'lamp vervangen'],
    ['en', 'new task: replace the lamp', 'replace the lamp'],
    // the longer phrase first: "add task" is not "add" with a task called "task …"
    ['en', 'add task mow the lawn', 'mow the lawn'],
    ['en', 'add a task: mow the lawn', 'mow the lawn'],
    ['nl', 'voeg taak gras maaien toe', 'gras maaien'],
    ['nl', 'maak een taak: gras maaien', 'gras maaien'],
    // unchanged: the plain verb still takes the rest of the line
    ['en', 'new task mow the lawn', 'mow the lawn'],
  ]) {
    it(`${lang}: "${line}" makes the task "${text}"`, () => {
      expect(read(line, lang)).toMatchObject({ kind: 'circle', command: { appOrigin: 'tasks', opId: 'addTask', args: { text } } });
    });
  }

  for (const [lang, line] of [
    ['en', 'mark "lamp vervangen" done'],
    ['en', 'mark lamp vervangen as done'],
    ['nl', 'markeer "lamp vervangen" als gedaan'],
    ['nl', 'vink lamp vervangen af'],
    ['en', 'tick off lamp vervangen'],
  ]) {
    it(`${lang}: '${line}' ticks "lamp vervangen", not the phrase`, () => {
      expect(read(line, lang)).toMatchObject({ kind: 'circle', command: { opId: 'markListItemDone', args: { item: 'lamp vervangen' } } });
    });
  }

  for (const [lang, line, title] of [
    ['en', 'remind me to call the dentist tomorrow', 'call the dentist'],
    ['nl', 'herinner me eraan de tandarts te bellen morgen', 'de tandarts te bellen'],
    ['nl', 'herinner me eraan om morgen de tandarts te bellen', 'de tandarts te bellen'],
  ]) {
    it(`${lang}: "${line}" makes an appointment titled "${title}"`, () => {
      expect(read(line, lang)).toMatchObject({ kind: 'own', actId: 'calendar.calendar-event', values: { title } });
    });
  }
});
