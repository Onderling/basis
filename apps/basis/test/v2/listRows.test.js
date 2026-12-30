// The Circles and Contacts lists paint ONE row shape and filter by ONE name rule, on web and phone alike.
import { describe, it, expect } from 'vitest';
import { circleRowView, contactRowView, nameMatches, filterByName } from '../../src/v2/listRows.js';

const t = (k, v = {}) => (v.count != null ? `${k}:${v.count}` : k);

describe('circleRowView: one line under the name, chosen once for both shells', () => {
  it('a removed circle says so, before any preview', () => {
    const r = circleRowView({ id: 'c1', name: 'Huis', removed: true, memberCount: 3 }, { preview: { subtitle: 'Ann: hi', unread: 2 } }, t);
    expect(r).toMatchObject({ key: 'c1', name: 'Huis', initial: 'H', line: 'circle.membership.removed_note', unread: 0 });
  });
  it('a circle being left says so', () => {
    expect(circleRowView({ id: 'c1', name: 'Huis', leaving: { held: true } }, {}, t).line).toBe('circle.membership.leaving_note_held');
    expect(circleRowView({ id: 'c1', name: 'Huis', leaving: {} }, {}, t).line).toBe('circle.membership.leaving_note');
  });
  it('the last line said, else the member count, else nothing', () => {
    expect(circleRowView({ id: 'c1', name: 'Huis', memberCount: 3 }, { preview: { subtitle: 'Ann: hi', unread: 2 } }, t)).toMatchObject({ line: 'Ann: hi', unread: 2 });
    expect(circleRowView({ id: 'c1', name: 'Huis', memberCount: 3 }, {}, t).line).toBe('circle.members:3');
    expect(circleRowView({ id: 'c1', name: 'Huis' }, {}, t).line).toBe('');
  });
});

describe('contactRowView: the same shape for a contact', () => {
  it('names by what the person says, never the key; the meta line is the shared one', () => {
    const r = contactRowView({ contactId: 'k1', name: 'Ann', reachable: true, trustLevel: 'known' }, { unread: { k1: { unread: 4 } } }, t);
    expect(r).toMatchObject({ key: 'k1', name: 'Ann', initial: 'A', unread: 4 });
    expect(typeof r.line).toBe('string');
  });
  it('a stamped label wins', () => {
    expect(contactRowView({ contactId: 'k1', label: 'Help', name: 'x' }, {}, t).name).toBe('Help');
  });
});

describe('nameMatches: part of the name, case and accents ignored', () => {
  it('matches a part anywhere in the name', () => {
    expect(nameMatches('Buurtkring Oost', 'oost')).toBe(true);
    expect(nameMatches('Buurtkring Oost', 'KRING')).toBe(true);
    expect(nameMatches('Émile', 'emi')).toBe(true);
    expect(nameMatches('Ann', 'bob')).toBe(false);
  });
  it('an empty or blank query matches everything', () => {
    expect(nameMatches('Ann', '')).toBe(true);
    expect(nameMatches('Ann', '   ')).toBe(true);
    expect(nameMatches('Ann', null)).toBe(true);
  });
  it('filterByName keeps the order and reads the name through the given function', () => {
    const rows = [{ n: 'Ann' }, { n: 'Bob' }, { n: 'Anneke' }];
    expect(filterByName(rows, 'ann', (r) => r.n).map((r) => r.n)).toEqual(['Ann', 'Anneke']);
    expect(filterByName(rows, '', (r) => r.n)).toEqual(rows);
  });
});
