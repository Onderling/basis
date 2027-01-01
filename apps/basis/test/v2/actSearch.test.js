/**
 * The act search's pieces: its word hit (the help matcher's, plus the stems Dutch needs), the person's top k held to
 * its range, and the verdict the door's situations read. The recall over real lines is `actSearchRecall.test.js`.
 */
import { describe, it, expect } from 'vitest';
import { actWordHit, actSearchTopK, actSearchVerdict, actIndex, actSearch, ACT_SEARCH_TOP_K } from '../../src/assistant/actSearch.js';
import { wordHit } from '../../src/v2/help/helpAnswer.js';

describe('actWordHit', () => {
  it('keeps the help matcher hits: exact 2, a prefix stem 1', () => {
    expect(actWordHit('lijst', ['lijst'])).toBe(2);
    expect(actWordHit('kost', ['kosten'])).toBe(wordHit('kost', ['kosten']));
  });
  it('adds a shared stem, a compound tail and a Dutch past participle', () => {
    expect(actWordHit('afspraken', ['afspraak'])).toBe(1);
    expect(actWordHit('boodschappenlijst', ['lijst'])).toBe(1);
    expect(actWordHit('geblokkeerd', ['blokkeert'])).toBe(1);
    expect(actWordHit('melk', ['taak', 'kring'])).toBe(0);
  });
});

describe('actSearchTopK', () => {
  it('holds the person value to 3 to 20, and falls back to the default', () => {
    expect(actSearchTopK(13)).toBe(13);
    expect(actSearchTopK(0)).toBe(3);
    expect(actSearchTopK(99)).toBe(20);
    expect(actSearchTopK('x')).toBe(ACT_SEARCH_TOP_K);
    expect(ACT_SEARCH_TOP_K).toBe(8);
  });
});

describe('actSearchVerdict', () => {
  it('says none below the floor, sure with a lead, unsure otherwise', () => {
    expect(actSearchVerdict([])).toBe('none');
    expect(actSearchVerdict([{ score: 0.05 }])).toBe('none');
    expect(actSearchVerdict([{ score: 0.8 }, { score: 0.3 }])).toBe('sure');
    expect(actSearchVerdict([{ score: 0.8 }, { score: 0.75 }])).toBe('unsure');
    expect(actSearchVerdict([{ score: 0.3 }])).toBe('unsure');
  });
});

describe('actSearch over a small catalogue', () => {
  const op = (id, hint, extra = {}) => ({ op: { id, surfaces: { chat: { hint } }, ...extra }, appOrigin: 'demo' });
  const catalogue = { opsById: new Map([
    ['a', op('addThing', 'Put a thing on the shelf.')],
    ['b', op('listThings', 'Show the shelf.')],
    ['c', op('paint', 'Paint the wall a colour.', { params: [{ name: 'colour', schema: { enum: ['red', 'blue'] } }] })],
  ]) };
  const index = actIndex(catalogue, { manifests: [] });
  it('ranks by the rare words and reads enum values', () => {
    expect(actSearch(index, 'put a thing on it')[0].key).toBe('demo.addThing');
    expect(actSearch(index, 'make it blue')[0].key).toBe('demo.paint');
  });
  it('returns only the candidates it is handed', () => {
    expect(actSearch(index, 'shelf', { candidates: ['demo.listThings'] }).map((r) => r.key)).toEqual(['demo.listThings']);
  });
});
