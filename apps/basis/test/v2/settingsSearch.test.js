// @reads-source: this test reads the locale files as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * "Find a setting" (all-tabs slice F, Frits 2026-12-24 13:09): ONE search over what the manifest DECLARES as settings —
 * the settings home's rows and each group's sections, and a circle's declared controls — that both shells paint. It
 * matches a row's name, the heading it stands under and its declared keywords or description, in the current
 * language, without regard to case or accents; a result names the page that holds the row, so choosing it opens that
 * page at the row.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { basisManifest } from '../../manifest.js';
import { settingsSearch, circleSettingsSearch, foldForSearch, SETTINGS_FOUND_MARK_MS } from '../../src/v2/settingsSearch.js';
import { settingsHomeFor } from '../../src/v2/settingsHome.js';
import { settingsControlsFromManifest } from '../../src/v2/circleSettingsControls.js';

const en = JSON.parse(readFileSync(path.join(process.cwd(), 'src/locales/circle.en.json'), 'utf8'));
const nl = JSON.parse(readFileSync(path.join(process.cwd(), 'src/locales/circle.nl.json'), 'utf8'));
const word = (j, key) => { const v = key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], j); return typeof v === 'string' ? v : v?.text; };
const tEn = (key) => word(en, key) ?? key;
const tNl = (key) => word(nl, key) ?? key;
// every act given, as a host with the developer switch on gives them
const ALL = { group: true, 'per-circle': true, advanced: true, door: true };
const NO_DEV = { group: true, 'per-circle': true, door: true };

describe('settingsSearch: the settings home', () => {
  it('an empty query is no search: the home shows as it is', () => {
    expect(settingsSearch(basisManifest, '', { t: tEn, acts: ALL })).toBeNull();
    expect(settingsSearch(basisManifest, '   ', { t: tEn, acts: ALL })).toBeNull();
    expect(settingsSearch(basisManifest, undefined, { t: tEn, acts: ALL })).toBeNull();
  });

  it('finds a section by its name, in the current language, and says the page that holds it', () => {
    const r = settingsSearch(basisManifest, 'language', { t: tEn, acts: ALL });
    expect(r[0]).toMatchObject({ opens: 'group', groupId: 'appearance', sectionId: 'language', labelKey: 'circle.mydata.language', whereKey: 'circle.settings_home.appearance' });
    const n = settingsSearch(basisManifest, 'taal', { t: tNl, acts: ALL });
    expect(n[0]).toMatchObject({ groupId: 'appearance', sectionId: 'language' });
    // the English word does not find it in Dutch (only the words the person reads are searched)
    expect(settingsSearch(basisManifest, 'language', { t: tNl, acts: ALL }).some((x) => x.sectionId === 'language')).toBe(false);
  });

  it('ignores case and accents', () => {
    const a = settingsSearch(basisManifest, 'LÁNGUÂGE', { t: tEn, acts: ALL });
    expect(a[0]?.sectionId).toBe('language');
    expect(foldForSearch('Één Café')).toBe('een cafe');
  });

  it('finds a home row (a group, a door) by its name; a row opens what it opens on the home', () => {
    const r = settingsSearch(basisManifest, 'report a problem', { t: tEn, acts: ALL });
    expect(r[0]).toMatchObject({ opens: 'door', row: { id: 'log-report', target: { kind: 'nav', to: 'logReport' } } });
    const g = settingsSearch(basisManifest, 'recovery', { t: tEn, acts: ALL });
    expect(g[0]).toMatchObject({ opens: 'group', groupId: 'recovery', sectionId: null });
  });

  it('a name match comes before a match on the heading the row stands under', () => {
    // "Help and feedback" is the band's heading: every row in it is found, the rows called so first
    const r = settingsSearch(basisManifest, 'feedback', { t: tEn, acts: ALL });
    expect(r[0].row?.id).toBe('feedback');
    expect(r.map((x) => x.row?.id)).toEqual(expect.arrayContaining(['help', 'intro', 'log-report']));
  });

  it('finds by the declared keywords', () => {
    expect(settingsSearch(basisManifest, 'dark', { t: tEn, acts: ALL })[0]).toMatchObject({ sectionId: 'theme' });
    expect(settingsSearch(basisManifest, 'donker', { t: tNl, acts: ALL })[0]).toMatchObject({ sectionId: 'theme' });
  });

  it('every word must match somewhere; no match is an empty list', () => {
    expect(settingsSearch(basisManifest, 'recovery file', { t: tEn, acts: ALL })[0]).toMatchObject({ sectionId: 'recovery-file' });
    expect(settingsSearch(basisManifest, 'zzqqx', { t: tEn, acts: ALL })).toEqual([]);
  });

  it('finds only what the home shows: no Advanced without the developer switch, no row whose act the host lacks', () => {
    expect(settingsSearch(basisManifest, 'advanced', { t: tEn, acts: NO_DEV }).some((x) => x.opens === 'advanced')).toBe(false);
    expect(settingsSearch(basisManifest, 'advanced', { t: tEn, acts: ALL }).some((x) => x.opens === 'advanced')).toBe(true);
    expect(settingsSearch(basisManifest, 'feedback', { t: tEn, acts: { group: true } }).some((x) => x.opens === 'door')).toBe(false);
  });

  it('reads the declaration, never a list of its own: a declared group is found, an undeclared one not', () => {
    const manifest = {
      settingsBands: [{ id: 'b', labelKey: 'k.band' }],
      settingsGroups: [{ id: 'g', band: 'b', labelKey: 'k.group', sections: [{ id: 's', kind: 'switch', labelKey: 'k.sec', keywordsKey: 'k.kw' }] }],
    };
    const t = (k) => ({ 'k.band': 'Band', 'k.group': 'Things', 'k.sec': 'Widget', 'k.kw': 'gizmo' })[k] ?? k;
    expect(settingsSearch(manifest, 'gizmo', { t, acts: ALL })).toEqual([
      expect.objectContaining({ id: 'g/s', opens: 'group', groupId: 'g', sectionId: 's', labelKey: 'k.sec', whereKey: 'k.group' }),
    ]);
    expect(settingsSearch(manifest, 'language', { t, acts: ALL })).toEqual([]);
  });

  it('one result per place: a section named as its group is the group row', () => {
    const r = settingsSearch(basisManifest, 'notifications', { t: tEn, acts: ALL });
    const names = r.map((x) => `${x.groupId}|${tEn(x.labelKey)}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it('every declared section has a name and its keywords in both languages', () => {
    for (const g of basisManifest.settingsGroups.filter((x) => Array.isArray(x.sections))) {
      for (const s of g.sections) {
        expect(s.labelKey, `${g.id}/${s.id}`).toBeTruthy();
        for (const key of [s.labelKey, s.keywordsKey].filter(Boolean)) {
          expect(word(en, key), `${key} en`).toBeTruthy();
          expect(word(nl, key), `${key} nl`).toBeTruthy();
        }
      }
    }
    // the search reads the same groups the home does
    expect(settingsHomeFor(basisManifest).groups.length).toBeGreaterThan(0);
  });

  it('the mark on the found row is short', () => {
    expect(SETTINGS_FOUND_MARK_MS).toBeGreaterThan(0);
    expect(SETTINGS_FOUND_MARK_MS).toBeLessThanOrEqual(3000);
  });
});

describe('circleSettingsSearch: inside a circle\'s settings', () => {
  it('empty is no search', () => {
    expect(circleSettingsSearch(basisManifest, ' ', { t: tEn })).toBeNull();
  });

  it('finds a declared control by its name and by its description, and names its group of the layout, folded or not', () => {
    const r = circleSettingsSearch(basisManifest, 'connection point', { t: tEn });
    expect(r[0]).toMatchObject({ id: 'relay-endpoint', labelKey: 'circle.settings.relayEndpoint', folded: true, whereKey: 'circle.settings.group.device' });
    const w = circleSettingsSearch(basisManifest, 'push service', { t: tEn });
    expect(w[0]).toMatchObject({ id: 'wake-nudges', folded: true, whereKey: 'circle.settings.group.device' });
    const d = circleSettingsSearch(basisManifest, 'member-to-member', { t: tEn });
    expect(d[0]).toMatchObject({ id: 'private-dm', folded: false, whereKey: 'circle.settings.group.has' });
  });

  it('searches only the declared controls', () => {
    const ids = new Set(settingsControlsFromManifest(basisManifest).map((c) => c.id));
    for (const q of ['a', 'e', 'o']) for (const x of circleSettingsSearch(basisManifest, q, { t: tEn })) expect(ids.has(x.id)).toBe(true);
    expect(circleSettingsSearch(basisManifest, 'zzqqx', { t: tEn })).toEqual([]);
  });
});
