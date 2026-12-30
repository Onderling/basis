/**
 * Circles and Contacts are one kind of list: one row, one header (title, name filter, add buttons), one filter.
 * @vitest-environment happy-dom
 */
import basisManifest from '../../manifest.js';
import { addWindowFor } from '../../src/v2/addWindows.js';
import { describe, it, expect, vi } from 'vitest';
import { renderCircleLauncher } from '../../web/v2/circleLauncher.js';
import { renderContactsRoster } from '../../web/v2/contactsRoster.js';

const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);
const circles = [
  { id: 'c1', name: 'Buurtkring Oost', memberCount: 4 },
  { id: 'c2', name: 'Huis', memberCount: 2 },
  { id: 'c3', name: 'Émile en co', memberCount: 3 },
];
const contacts = [
  { contactId: 'k1', name: 'Ann', reachable: true },
  { contactId: 'k2', name: 'Bob', reachable: true },
];
const typeInto = (el, text) => {
  const field = el.querySelector('.cc-list-head__filter');
  field.value = text;
  field.dispatchEvent(new Event('input'));
  return field;
};
const visibleNames = (el) => [...el.querySelectorAll('[data-row-name]')].filter((r) => !r.hidden).map((r) => r.dataset.rowName);

describe('one row, one header for Circles and Contacts', () => {
  it('both lists paint the same row parts: face, name, one line, under the same header', () => {
    const a = renderCircleLauncher(document.createElement('div'), { circles, t, onNewCircle: () => {} });
    const b = renderContactsRoster(document.createElement('div'), { contacts: contacts.map((c) => ({ ...c, pairCircleId: 'p' })), t });
    for (const el of [a, b]) {
      const row = el.querySelector('.cc-row');
      expect(row.querySelector('.cc-row__face')).not.toBeNull();
      expect(row.querySelector('.cc-row__name')).not.toBeNull();
      expect(row.querySelector('.cc-row__line')).not.toBeNull();
      expect(el.firstElementChild.classList.contains('cc-list-head')).toBe(true);
      expect(el.querySelector('.cc-list-head__filter')).not.toBeNull();
    }
  });

  it('one "+ Add" sits in each header, also with no circles', () => {
    const win = addWindowFor(basisManifest, 'circles');
    for (const list of [circles, []]) {
      const el = renderCircleLauncher(document.createElement('div'), { circles: list, t, addWindow: win, onAddRow: () => {} });
      const head = el.querySelector('.cc-list-head');
      expect(head.querySelectorAll('button')).toHaveLength(1);
      expect(head.querySelector('.circle-launcher__add')).not.toBeNull();
    }
    const c = renderContactsRoster(document.createElement('div'), { contacts: [], t, addWindow: addWindowFor(basisManifest, 'contacts'), onAddText: () => {} });
    expect(c.querySelector('.cc-list-head').querySelectorAll('button')).toHaveLength(1);
  });

  it('an empty list has no filter field', () => {
    expect(renderCircleLauncher(document.createElement('div'), { circles: [], t }).querySelector('.cc-list-head__filter')).toBeNull();
    expect(renderContactsRoster(document.createElement('div'), { contacts: [], t }).querySelector('.cc-list-head__filter')).toBeNull();
  });
});

describe('the name filter', () => {
  it('Circles: part of the name, case and accents ignored; the kind sections with nothing left go', () => {
    const el = renderCircleLauncher(document.createElement('div'), { circles, t });
    typeInto(el, 'OOST');
    expect(visibleNames(el)).toEqual(['Buurtkring Oost']);
    typeInto(el, 'emile');
    expect(visibleNames(el)).toEqual(['Émile en co']);
    typeInto(el, '');
    expect(visibleNames(el)).toHaveLength(3);
  });

  it('Contacts: the same rule, and a line when nothing matches', () => {
    const el = renderContactsRoster(document.createElement('div'), { contacts, t });
    typeInto(el, 'an');
    expect(visibleNames(el)).toEqual(['Ann']);
    typeInto(el, 'zz');
    expect(visibleNames(el)).toEqual([]);
    expect(el.querySelector('.cc-list-none').textContent).toBe('circle.contacts.filter_none:{"query":"zz"}');
    typeInto(el, '');
    expect(el.querySelector('.cc-list-none')).toBeNull();
  });

  it('a repaint (a line landed) keeps what was typed, and the field keeps the focus', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    renderCircleLauncher(host, { circles, t });
    const field = typeInto(host, 'huis');
    field.focus();
    renderCircleLauncher(host, { circles, t });
    const again = host.querySelector('.cc-list-head__filter');
    expect(again.value).toBe('huis');
    expect(document.activeElement).toBe(again);
    expect(visibleNames(host)).toEqual(['Huis']);
    host.remove();
  });

  it('leaving the tab clears it: another screen painted into the same root, then Circles again, starts empty; and Contacts never takes Circles\' text', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    renderCircleLauncher(root, { circles, t });
    typeInto(root, 'huis');
    renderContactsRoster(root, { contacts, t });            // the Contacts tab, painted into the same root
    expect(root.querySelector('.cc-list-head__filter').value).toBe('');
    expect(visibleNames(root)).toEqual(['Ann', 'Bob']);
    root.innerHTML = '<div class="circle-vandaag">today</div>';   // any other tab
    renderCircleLauncher(root, { circles, t });
    expect(root.querySelector('.cc-list-head__filter').value).toBe('');
    expect(visibleNames(root)).toHaveLength(3);
    root.remove();
  });

  it('kind sections: a section left with no match is hidden', () => {
    const el = renderCircleLauncher(document.createElement('div'), {
      circles: [{ id: 'a', name: 'Huis', kind: 'household' }, { id: 'b', name: 'Vrienden', kind: 'friends' }], t,
    });
    typeInto(el, 'huis');
    const sections = [...el.querySelectorAll('.circle-launcher__section')];
    expect(sections.find((s) => s.dataset.kind === 'household').hidden).toBe(false);
    expect(sections.find((s) => s.dataset.kind === 'friends').hidden).toBe(true);
  });
});
