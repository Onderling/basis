/**
 * The "+ Add" windows of Circles and Contacts: declared once in the manifest (`addWindows`), read by both shells
 * through `addWindowFor`; the Contacts field's button is grey until something is in it and says, in the window, why a
 * pasted code is not taken.
 */
import { describe, it, expect } from 'vitest';
import basisManifest from '../../manifest.js';
import { validateManifest } from '@onderling/app-manifest';
import { addWindowFor, addFieldReady, addFieldVerdict } from '../../src/v2/addWindows.js';

describe('the "+ Add" windows (manifest addWindows)', () => {
  it('Circles: one window with "Make a circle" and "I have an invitation", each with its line', () => {
    const w = addWindowFor(basisManifest, 'circles');
    expect(w.buttonKey).toBe('circle.add_window.button');
    expect(w.titleKey).toBe('circle.launcher.add_title');
    expect(w.field).toBeNull();
    expect(w.rows.map((r) => [r.id, r.labelKey, r.target])).toEqual([
      ['new', 'circle.vandaag.onboarding_begin_create', { kind: 'nav', to: 'createCircle' }],
      ['join', 'circle.vandaag.onboarding_begin_join', { kind: 'nav', to: 'joinCircle' }],
    ]);
    expect(w.rows.every((r) => typeof r.subKey === 'string')).toBe(true);
  });

  it('Contacts: the field (sentence, Scan, paste, one Add) and "Show my own card"', () => {
    const w = addWindowFor(basisManifest, 'contacts');
    expect(w.buttonKey).toBe('circle.add_window.button');
    expect(w.field).toEqual({
      for: 'contacts-add', leadKey: 'circle.contacts.add_lead', scanKey: 'circle.contacts.add_scan',
      hintKey: 'circle.contacts.add_hint', submitKey: 'circle.contacts.add_submit',
    });
    expect(w.rows.map((r) => [r.id, r.target])).toEqual([['share-contact', { kind: 'nav', to: 'shareContact' }]]);
  });

  it('a list with no declared window has none', () => {
    expect(addWindowFor(basisManifest, 'nearby')).toBeNull();
    expect(addWindowFor({}, 'circles')).toBeNull();
  });

  it('the declaration passes the strict manifest check', () => {
    const errs = (validateManifest(basisManifest, { strict: true }).errors ?? []).filter((e) => String(e.path).startsWith('/addWindows'));
    expect(errs).toEqual([]);
  });

  it('a malformed declaration is refused', () => {
    const bad = (addWindows) => (validateManifest({ ...basisManifest, addWindows }).errors ?? []).filter((e) => String(e.path).startsWith('/addWindows'));
    expect(bad('nope').length).toBeGreaterThan(0);
    expect(bad([{ id: 'circles', titleKey: 'k', rows: [] }]).length).toBeGreaterThan(0);   // no button words
    expect(bad([{ id: 'circles', buttonKey: 'b', titleKey: 'k', rows: [{ id: 'x', labelKey: 'l' }] }]).length).toBeGreaterThan(0);   // a row with no target
    expect(bad([{ id: 'c', buttonKey: 'b', titleKey: 'k', field: { for: 'contacts-add' }, rows: [] }]).length).toBeGreaterThan(0);   // a field without its words
  });
});

describe('the Contacts field', () => {
  it('its button is grey until something other than spaces is in it', () => {
    expect(addFieldReady('')).toBe(false);
    expect(addFieldReady('   ')).toBe(false);
    expect(addFieldReady(null)).toBe(false);
    expect(addFieldReady(' x ')).toBe(true);
  });

  it('an empty field does nothing; an unreadable text is said and kept; a bot address is routed', () => {
    expect(addFieldVerdict('  ', 'contacts-add')).toEqual({ kind: 'empty' });
    expect(addFieldVerdict('hello there', 'contacts-add')).toEqual({ kind: 'say', sayKey: 'scan_qr.scan_unknown' });
    const v = addFieldVerdict(' https://bot.example/agent ', 'contacts-add');
    expect(v.kind).toBe('route');
    expect(v.text).toBe('https://bot.example/agent');
    expect(v.route.kind).toBe('bot');
  });
});
