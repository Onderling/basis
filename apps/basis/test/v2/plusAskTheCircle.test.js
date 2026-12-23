/**
 * "ASK THE CIRCLE WHETHER SOMEONE CAN ON SATURDAY" IS A CIRCLE ASK (the board's postRequest), model off: the words
 * that say "ask the circle" lead the line and are not the ask itself, and a line that names its circle first
 * ("Straat: ask whether …") is that circle's ask, never an appointment of the person's own.
 */
import { describe, it, expect } from 'vitest';
import { plusLineOutcome, plusCardWords } from '../../src/v2/vandaagPlus.js';
import { initLocalisation, t } from '../../src/localisation.js';
import { catalogueManifests } from '../../src/v2/manifestSources.js';

const byOrigin = Object.fromEntries(catalogueManifests().filter((m) => m?.app).map((m) => [m.app, m]));
const circle = (id, name, apps) => ({ id, name, lists: [], manifestsByOrigin: Object.fromEntries(apps.map((a) => [a, byOrigin[a]])) });
const STRAAT = circle('c1', 'Straat', ['pinboard', 'lists', 'tasks']);

describe('the "+" reads an ask to the circle', () => {
  it.each([
    ['ask the circle whether someone can on Saturday', 'someone can on Saturday'],
    ['ask the circle if someone has a ladder', 'someone has a ladder'],
    ['vraag aan de kring of iemand zaterdag kan', 'iemand zaterdag kan'],
    ['vraag de kring of iemand een ladder heeft', 'iemand een ladder heeft'],
  ])('%s → the ask "%s"', (line, text) => {
    const r = plusLineOutcome(line, { circles: [STRAAT] });
    expect(r).toMatchObject({ kind: 'circle', command: { appOrigin: 'pinboard', opId: 'postRequest', args: { text } } });
  });

  it.each([
    ['Straat: ask whether someone can on Saturday', 'someone can on Saturday'],
    ['Straat: vraag of iemand zaterdag kan', 'iemand zaterdag kan'],
  ])('%s names its circle: its ask there, not an appointment', (line, text) => {
    const r = plusLineOutcome(line, { circles: [STRAAT, circle('c2', 'Werk', ['pinboard'])] });
    expect(r).toMatchObject({ kind: 'circle', to: [{ circleId: 'c1', name: 'Straat' }], command: { opId: 'postRequest', args: { text } } });
  });
});

describe('an ask reaches every member, so the "+" offers it as a card, never at once (Fable 2026-12-23, (A))', () => {
  it('one circle reads it: still a card, with that circle to confirm', () => {
    const r = plusLineOutcome('ask the circle whether someone can on Saturday', { circles: [STRAAT] });
    expect(r).toMatchObject({ kind: 'circle', atOnce: false, to: [{ circleId: 'c1', name: 'Straat' }] });
    expect(r.command).toMatchObject({ appOrigin: 'pinboard', opId: 'postRequest', args: { text: 'someone can on Saturday' } });
  });
  it('a line that names its circle: a card for that circle', () => {
    const r = plusLineOutcome('Straat: vraag of iemand zaterdag kan', { circles: [STRAAT, circle('c2', 'Werk', ['pinboard'])] });
    expect(r).toMatchObject({ kind: 'circle', atOnce: false, to: [{ circleId: 'c1', name: 'Straat' }] });
  });
  it('a list line still runs at once (only a post to everyone waits for the yes)', () => {
    const r = plusLineOutcome('zet melk op de boodschappen', { circles: [{ ...STRAAT, lists: [{ name: 'Boodschappen', kind: 'shopping' }] }] });
    expect(r).toMatchObject({ kind: 'circle', atOnce: true });
  });
});

describe('the card says the ask itself', () => {
  it.each([['en', 'ask the circle whether someone can on Saturday', 'Ask the circle: “someone can on Saturday”?'],
           ['nl', 'vraag aan de kring of iemand zaterdag kan', 'Vraag aan de kring: “iemand zaterdag kan”?']])('%s', async (lng, line, question) => {
    await initLocalisation({ lng });
    const r = plusLineOutcome(line, { circles: [STRAAT] });
    const words = plusCardWords(r, { t });
    expect(words.question).toBe(question);
    expect(words.labelFor(r.to[0])).toContain('Straat');
  });
});
