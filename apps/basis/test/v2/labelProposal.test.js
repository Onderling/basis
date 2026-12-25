/**
 * The labels a person is offered for their own offering, hobby or ask: the content words of their text, with a word
 * the table knows replaced by its one label (so Dutch and English meet), and for an offering or a post the table's
 * category. One function for web, phone and box; no model in it.
 */
import { describe, it, expect } from 'vitest';
import { proposeLabels, labelChips, toggleLabel } from '../../src/v2/labelProposal.js';
import { driverWriteArgs } from '../../src/v2/driversSection.js';

describe('proposeLabels — the chips a person accepts, changes or skips', () => {
  it('a word the table knows becomes its one label, in either language', () => {
    expect(proposeLabels({ text: 'Ik repareer fietsen', kind: 'offering' }).labels).toContain('bicycle');
    expect(proposeLabels({ text: 'I can fix your bike', kind: 'offering' }).labels).toContain('bicycle');
  });

  it('a content word the table does not know is proposed as written, filler words are not', () => {
    const { labels } = proposeLabels({ text: 'Ik help met de zonnepanelen van iemand', kind: 'offering' });
    expect(labels).toContain('zonnepanelen');
    for (const filler of ['ik', 'de', 'van', 'iemand', 'met']) expect(labels).not.toContain(filler);
  });

  it('"help" is never a label: it says nothing about what the help is', () => {
    expect(proposeLabels({ text: 'Need help filling in a form', kind: 'offering' }).labels).not.toContain('help');
    expect(proposeLabels({ text: 'ik help graag', kind: 'offering' }).labels).toEqual([]);
  });

  it('no label twice, and in the order of the text', () => {
    expect(proposeLabels({ text: 'fiets, bike, bicycle en een ladder', kind: 'offering' }).labels).toEqual(['bicycle', 'ladder']);
  });

  it('an offering and a post get the table\'s category; a hobby or an interest gets labels only', () => {
    expect(proposeLabels({ text: 'Ik repareer fietsen', kind: 'offering' }).categoryId).toBe('vervoer');
    expect(proposeLabels({ text: 'Wie kan mijn belasting aangifte nakijken?' }).categoryId).toBe('administratie');
    expect(proposeLabels({ text: 'tuinieren', kind: 'hobby' })).toEqual({ labels: ['gardening'], categoryId: null });
    expect(proposeLabels({ text: 'tuinieren', kind: 'interest' }).categoryId).toBe(null);
  });

  it('a thing to lend and a common hobby are in the table', () => {
    expect(proposeLabels({ text: 'Heeft iemand een hamer?' }).labels).toEqual(['hammer']);
    expect(proposeLabels({ text: 'aanhanger te leen', kind: 'offering' }).labels).toContain('trailer');
    expect(proposeLabels({ text: 'schaken', kind: 'hobby' }).labels).toEqual(['chess']);
    expect(proposeLabels({ text: 'I love chess', kind: 'hobby' }).labels).toContain('chess');
  });

  it('nothing to propose for an empty text, and never a throw', () => {
    expect(proposeLabels({ text: '' })).toEqual({ labels: [], categoryId: null });
    expect(proposeLabels()).toEqual({ labels: [], categoryId: null });
    expect(proposeLabels({ text: null, kind: 'offering' })).toEqual({ labels: [], categoryId: null });
  });
});

describe('labelChips — what the form shows and what is saved', () => {
  it('every proposed label is a chip that is on; the person switches one off by a tap, and on again', () => {
    const first = labelChips({ text: 'Ik repareer fietsen', kind: 'offering' });
    expect(first.chips).toEqual([{ label: 'repareer', on: true }, { label: 'bicycle', on: true }]);
    expect(first.labels).toEqual(['repareer', 'bicycle']);
    const off = toggleLabel([], 'repareer');
    expect(labelChips({ text: 'Ik repareer fietsen', kind: 'offering', off })).toMatchObject({ chips: [{ label: 'repareer', on: false }, { label: 'bicycle', on: true }], labels: ['bicycle'] });
    expect(toggleLabel(off, 'repareer')).toEqual([]);
  });

  it('with no label left it says what that costs; with one it says nothing', () => {
    expect(labelChips({ text: 'Ik repareer fietsen', kind: 'offering' }).costKey).toBe(null);
    expect(labelChips({ text: 'Ik repareer fietsen', kind: 'offering', off: ['repareer', 'bicycle'] }).costKey).toBe('circle.labels.none_cost');
    expect(labelChips({ text: 'ik help graag', kind: 'offering' }).costKey).toBe('circle.labels.none_cost');
    expect(labelChips({ text: '', kind: 'offering' }).costKey).toBe(null);   // nothing typed yet: nothing to say
  });

  it('the category comes with the labels, also when every chip is off (the text still says it)', () => {
    expect(labelChips({ text: 'Ik repareer fietsen', kind: 'offering', off: ['repareer', 'bicycle'] }).categoryId).toBe('vervoer');
  });
});

describe('saving an offering keeps the accepted labels and the category', () => {
  it('driverWriteArgs joins the typed tags and the accepted labels, none twice, and passes the category', () => {
    expect(driverWriteArgs('offerings', { text: 'Ik repareer fietsen', tags: 'banden, bicycle', labels: ['bicycle', 'repareer'], categoryId: 'vervoer' }))
      .toEqual({ key: 'ik repareer fietsen', kind: 'offering', text: 'Ik repareer fietsen', tags: 'banden,bicycle,repareer', categoryId: 'vervoer' });
  });

  it('without labels it writes what it wrote before; a goal never gets a category', () => {
    expect(driverWriteArgs('offerings', { text: 'Koken', tags: '' })).toEqual({ key: 'koken', kind: 'offering', text: 'Koken', tags: '' });
    expect(driverWriteArgs('goals', { text: 'Leren zeilen', labels: ['zeilen'], categoryId: 'vervoer' })).toEqual({ key: 'goal:leren zeilen', kind: 'goal', text: 'Leren zeilen', tags: 'zeilen' });
  });
});
