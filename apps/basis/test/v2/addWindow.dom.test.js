/**
 * Web's "+ Add" windows (Frits's points a and b, 2026-12-23; design agreed 2026-12-24): Circles and Contacts each have
 * ONE "+ Add" in the header that opens the declared window; the Circles window holds "Make a circle" and "I have an
 * invitation", and an empty Circles list shows the two itself; the Contacts window holds the sentence, the field with
 * one "Add" (grey until something is in it) and "Show my own card". No `prompt` box.
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import basisManifest from '../../manifest.js';
import { addWindowFor } from '../../src/v2/addWindows.js';
import { renderCircleLauncher } from '../../web/v2/circleLauncher.js';
import { renderContactsRoster } from '../../web/v2/contactsRoster.js';

const t = (k) => k;
const circles = [{ id: 'g1', name: 'Club', memberCount: 4 }];
const circlesWin = addWindowFor(basisManifest, 'circles');
const contactsWin = addWindowFor(basisManifest, 'contacts');
const sheet = (id) => document.querySelector(`[data-testid="add-window-${id}"]`);
afterEach(() => { for (const w of document.querySelectorAll('.cc-window')) w.remove(); });

describe('Circles: one "+ Add" and its window', () => {
  it('the header has one button, "+ Add", and no "Make a circle" beside it', () => {
    const el = renderCircleLauncher(document.createElement('div'), { circles, t, addWindow: circlesWin, onAddRow: () => {} });
    const head = el.querySelector('.cc-list-head');
    expect([...head.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['circle.add_window.button']);
    expect(head.querySelector('.circle-launcher__add').className).toMatch(/cc-btn--quiet/);
    expect(el.querySelector('.cc-add__row--new')).toBeNull();   // a list with circles shows no choices in it
  });

  it('"+ Add" opens the window with the two choices; a tap closes it and hands the row on', () => {
    const onAddRow = vi.fn();
    const el = renderCircleLauncher(document.createElement('div'), { circles, t, addWindow: circlesWin, onAddRow });
    el.querySelector('.circle-launcher__add').click();
    const w = sheet('circles');
    expect(w.querySelector('.cc-window__title').textContent).toBe('circle.launcher.add_title');
    expect([...w.querySelectorAll('.cc-row__label')].map((n) => n.textContent)).toEqual(['circle.vandaag.onboarding_begin_create', 'circle.vandaag.onboarding_begin_join']);
    expect([...w.querySelectorAll('.cc-row__sub')].map((n) => n.textContent)).toEqual(['circle.launcher.add_new_sub', 'circle.launcher.add_join_sub']);
    w.querySelector('.cc-add__row--join').click();
    expect(onAddRow).toHaveBeenCalledWith(expect.objectContaining({ id: 'join', target: { kind: 'nav', to: 'joinCircle' } }));
    expect(sheet('circles')).toBeNull();
  });

  it('with no circle yet the two choices stand in the empty list itself', () => {
    const onAddRow = vi.fn();
    const el = renderCircleLauncher(document.createElement('div'), { circles: [], t, addWindow: circlesWin, onAddRow });
    expect(el.querySelector('.circle-launcher__empty').textContent).toBe('circle.empty');
    el.querySelector('.cc-add__row--new').click();
    expect(onAddRow).toHaveBeenCalledWith(expect.objectContaining({ id: 'new' }));
  });

  it('not while loading, and nothing without a declared window', () => {
    expect(renderCircleLauncher(document.createElement('div'), { circles: [], t, loading: true, addWindow: circlesWin, onAddRow: () => {} }).querySelector('.circle-launcher__add')).toBeNull();
    expect(renderCircleLauncher(document.createElement('div'), { circles, t }).querySelector('.circle-launcher__add')).toBeNull();
  });
});

describe('Contacts: the window replaces the prompt box', () => {
  const open = (props = {}) => {
    const el = renderContactsRoster(document.createElement('div'), { contacts: [], t, addWindow: contactsWin, onAddRow: () => {}, onAddText: () => {}, ...props });
    el.querySelector('.cc-contacts__add').click();
    return sheet('contacts');
  };

  it('the sentence above the field, the field, one primary "Add" grey until something is in it, "Show my own card"', () => {
    const w = open();
    expect(w.querySelector('.cc-add__lead').textContent).toBe('circle.contacts.add_lead');
    expect(w.querySelector('.cc-add__field').placeholder).toBe('circle.contacts.add_hint');
    const add = w.querySelector('.cc-add__submit');
    expect(add.className).toMatch(/cc-btn--primary/);
    expect(w.querySelectorAll('.cc-btn--primary')).toHaveLength(1);
    expect(add.disabled).toBe(true);
    const field = w.querySelector('.cc-add__field');
    field.value = 'x'; field.dispatchEvent(new Event('input'));
    expect(add.disabled).toBe(false);
    expect(w.querySelector('.cc-add__row--share-contact .cc-row__label').textContent).toBe('circle.contacts.show_my_card');
    expect(w.textContent).not.toContain('circle.contacts.add_scan');   // web has no camera: no Scan (a listed exception)
  });

  it('a text the field does not take is said in the window and stays; a bot address is handed on and the window closes', () => {
    const onAddText = vi.fn();
    const w = open({ onAddText });
    const field = w.querySelector('.cc-add__field');
    field.value = 'hello there'; field.dispatchEvent(new Event('input'));
    w.querySelector('.cc-add__submit').click();
    expect(w.querySelector('.cc-add__say').hidden).toBe(false);
    expect(w.querySelector('.cc-add__say').textContent).toBe('scan_qr.scan_unknown');
    expect(onAddText).not.toHaveBeenCalled();
    expect(field.value).toBe('hello there');
    field.value = 'https://bot.example/agent'; field.dispatchEvent(new Event('input'));
    w.querySelector('.cc-add__submit').click();
    expect(onAddText).toHaveBeenCalledWith(expect.objectContaining({ text: 'https://bot.example/agent' }));
    expect(sheet('contacts')).toBeNull();
  });

  it('"Show my own card" hands its row on (the share-my-card view)', () => {
    const onAddRow = vi.fn();
    open({ onAddRow }).querySelector('.cc-add__row--share-contact').click();
    expect(onAddRow).toHaveBeenCalledWith(expect.objectContaining({ target: { kind: 'nav', to: 'shareContact' } }));
  });

  it('the window closes by ✕ and by Escape', () => {
    open().querySelector('.cc-window__close').click();
    expect(sheet('contacts')).toBeNull();
    open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(sheet('contacts')).toBeNull();
  });
});
