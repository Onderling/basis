// @reads-source: RN screens have no test runtime (src/screens is excluded), so their wiring is read as text
/**
 * "Find a setting" on the phone, the twin of web's (basis test/v2/settingsSearch.dom.test.js): the settings home and
 * a circle's settings paint the shared search's results (src/v2/settingsSearch.js) in the one field part; a section's
 * result opens its group's screen at that row, which scrolls to it and marks it; the look is the declared one, every
 * value a theme token.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { settingsSearchStyles } from '../src/screens/v2/partStyles.js';
import { SETTINGS_SEARCH_LOOK } from '../../basis/src/v2/uiParts.js';
import { THEME } from '../../basis/src/v2/theme.js';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf8');
const home = read('../src/screens/v2/SettingsHomeScreen.js');
const circle = read('../src/screens/v2/CircleSettingsScreen.js');
const myData = read('../src/screens/v2/CircleMyDataScreen.js');
const launcher = read('../src/screens/v2/CircleLauncherScreen.js');
const parts = read('../src/screens/v2/Parts.js');

describe('Find a setting (phone)', () => {
  it('the settings home searches what it shows, with the field at the top, and its bands give way to the results', () => {
    expect(home).toMatch(/settingsSearch\(basisManifest, query, \{ t, acts: act \}\)/);
    expect(home).toMatch(/<SettingsSearchField [^>]*placeholder=\{t\('circle\.settings_search\.field'\)\}/);
    expect(home).toMatch(/noneText=\{t\('circle\.settings_search\.none'\)\}/);
    expect(home).toMatch(/found === null && bands\.map/);
    // a section's result opens its group at the row; a home row's result does what the row does (web parity)
    expect(home).toMatch(/r\.sectionId \? onOpenGroup\(r\.groupId, \{ focus: r\.sectionId \}\) : act\[r\.opens\]\(r\.row\)/);
  });

  it('the host carries the row to the group\'s screen, which scrolls to it and marks it', () => {
    expect(launcher).toMatch(/onOpenGroup=\{\(id, \{ focus \} = \{\}\) => \{ setSettingsGroupId\(id\); setSettingsFocus\(focus \?\? null\)/);
    expect(launcher).toMatch(/focus: settingsFocus, onFocusShown: \(\) => setSettingsFocus\(null\)/);
    expect(myData).toMatch(/onLayout=\{onSlotLayout\(id\)\}/);
    expect(myData).toMatch(/<FoundSection\.Provider value=\{found === id\}>/);
    expect(myData).toMatch(/SETTINGS_FOUND_MARK_MS/);
  });

  it('inside a circle\'s settings: the declared controls, the fold opened for a folded one, the row marked', () => {
    expect(circle).toMatch(/circleSettingsSearch\(basisManifest, findQuery, \{ t \}\)/);
    expect(circle).toMatch(/if \(r\.folded\) setAdvancedOpen\(true\)/);
    const rows = circle.split('\n').filter((l) => /<View key=\{ctl\.id\}/.test(l));
    expect(rows.length).toBeGreaterThan(0);
    for (const l of rows) expect(l.trim()).toMatch(/onLayout=\{rowLayout\(ctl\.id\)\} style=\{\[styles\.controlRow, foundCtl === ctl\.id && foundStyle\]\}/);
  });

  it('the field is the themed input, and its look is the declared tokens', () => {
    expect(parts).toMatch(/<ThemedTextInput style=\{s\.field\}/);
    const theme = { color: THEME.color, radius: THEME.radius, space: THEME.space, type: THEME.type };
    const s = settingsSearchStyles(theme);
    const L = SETTINGS_SEARCH_LOOK;
    expect(s.field).toMatchObject({ fontSize: THEME.type[L.field.size], borderRadius: THEME.radius[L.field.radius], paddingVertical: THEME.space[L.field.padY], paddingHorizontal: THEME.space[L.field.padX], color: THEME.color[L.field.fg], borderColor: THEME.color[L.field.border] });
    expect(s.none).toMatchObject({ fontSize: THEME.type[L.none.size], color: THEME.color[L.none.fg] });
    expect(s.found).toMatchObject({ backgroundColor: THEME.color[L.found.bg], borderRadius: THEME.radius[L.found.radius] });
    // no number of its own besides the hairline
    for (const part of Object.values(s)) for (const [k, v] of Object.entries(part)) if (typeof v === 'number' && k !== 'borderWidth') expect(Object.values({ ...THEME.type, ...THEME.space, ...THEME.radius })).toContain(v);
  });
});
