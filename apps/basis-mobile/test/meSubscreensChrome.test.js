// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The screens under Me: a way back, clear of the status bar, saying where back goes — and the developer tool hidden.
 *
 * Walked on a real phone (2026-10-08): every screen under Me drew its title and back link under the status bar (where
 * the system takes the touch); Availability and Advanced had no back link at all; Shared with me and Blocked said
 * "← circles" although they open from Me; Availability's times were painted in the default dark text on a dark field;
 * and Advanced — raw parameter keys and raw values, a developer tool — was offered to every person.
 * `src/screens/**` cannot be rendered under vitest, so the paint is pinned as source text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BASIS_USER_PARAMS, DEVELOPER_PARAM_KEY } from '../../basis/src/v2/paramsService.js';

const read = (name) => readFileSync(fileURLToPath(new URL(`../src/screens/v2/${name}`, import.meta.url)), 'utf8');
// where each one goes back to: Me, or My data (availability, shared with me and blocked sit behind My data since 2026-10-15)
// (2026-11-20: Mij left the tab bar — share my card and shared with me go back to the tab they were opened from, named;
// Advanced to the settings home, through the shared page header; blocked opens from Contacts and names it, 2026-11-29)
const SUBSCREENS = { 'ShareMyContactScreen.js': 'back_to', 'CircleAvailabilityScreen.js': 'back_mydata', 'SharedWithMeScreen.js': 'back_to', 'CircleBlockedScreen.js': 'back_to', 'CircleAdvancedScreen.js': 'settings_home\\.title' };   // Advanced: the page header, "‹ Settings"

describe('the screens under Me', () => {
  for (const [name, backKey] of Object.entries(SUBSCREENS)) {
    it(`${name}: clears the status bar and says where back goes`, () => {
      const src = read(name);
      expect(src).toMatch(/useSafeAreaInsets\(\)/);
      expect(src).toMatch(/insets\?\.top/);
      expect(src).toMatch(new RegExp(`t\\('circle\\.${backKey}'`));
      expect(src).not.toMatch(/t\('circle\.back'\)/);
    });
  }

  it('Advanced has a back link, and the launcher hands Availability and Advanced their way back', () => {
    expect(read('CircleAdvancedScreen.js')).toMatch(/onBack/);
    const launcher = read('CircleLauncherScreen.js');
    expect(launcher).toMatch(/<CircleAdvancedScreen[^>]*onBack=\{\(\) => setView\('settingsHome'\)\}/);
    // availability opens only from the persona panel's row (it left Verbinding and then Vandaag, 2026-11-20): back to the
    // tab the panel was opened over
    expect(launcher).toMatch(/<CircleAvailabilityScreen[\s\S]{0,400}onBack=\{\(\) => onTab\(lastTabRef\.current \?\? 'screens'\)\}/);
    expect(launcher).not.toMatch(/availabilityFromRef/);
    // the copy-log screen's door sits on the settings home: its back goes there
    expect(launcher).toMatch(/<LogReportScreen onBack=\{\(\) => setView\('settingsHome'\)\} \/>/);
  });

  it('Availability paints its field text in ink, and its placeholders in the soft ink', () => {
    const src = read('CircleAvailabilityScreen.js');
    expect(src).toMatch(/input:\s*\{[^}]*color: theme\.color\.ink/);
    expect(src.match(/placeholderTextColor=\{theme\.color\.inkSoft\}/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });
});

describe('the developer switch', () => {
  it('is a register param, off by default, settable (kind user)', () => {
    const p = BASIS_USER_PARAMS.find((x) => x.key === DEVELOPER_PARAM_KEY);
    expect(p).toMatchObject({ key: 'app.developer', kind: 'user', default: false });
  });

  it('Advanced is offered at the settings home\'s foot only when it is on (mobile and web)', () => {
    expect(read('CircleLauncherScreen.js')).toMatch(/onAdvanced=\{developerOn \? \(\) => setView\('advanced'\) : undefined\}/);
    const web = readFileSync(fileURLToPath(new URL('../../basis/web/v2/circleApp.js', import.meta.url)), 'utf8');
    expect(web).toMatch(/onAdvanced: developer \? showAdvanced : undefined/);
  });
});

// Frits 2026-12-26 (the all-tabs drawing): the settings home paints the declared bands with the shared parts, and a page
// under the settings button shows the bar, lights no tab and shows no gear (web the same, Frits 2026-12-27)
describe('the settings pages', () => {
  it('the home paints the shared bands, each under the shared label, every row the shared row', () => {
    const src = read('SettingsHomeScreen.js');
    expect(src).toMatch(/settingsHomeBands\(basisManifest, act\)/);
    expect(src).toMatch(/<SectionLabel>\{t\(b\.labelKey\)\}<\/SectionLabel>/);
    expect(src).toMatch(/<OpenRow key=\{r\.id\}/);
    expect(src).not.toMatch(/function Door/);
  });
  // a walk found the floating "+" over the own-model page's Save (2026-11-17). The "+" is docked in the bar; each settings page also ends with room for it
  it('every settings page keeps room at its foot, so its last button never sits under the "+"', () => {
    expect(read('SettingsHomeScreen.js')).toMatch(/paddingBottom: FAB_CLEARANCE/);
    expect(read('CircleMyDataScreen.js')).toMatch(/\{ paddingBottom: FAB_CLEARANCE \}\]\} testID="circle-settings-group"/);
    expect(read('LogReportScreen.js')).toMatch(/paddingBottom: FAB_CLEARANCE/);
    expect(read('CircleAdvancedScreen.js')).toMatch(/paddingBottom: FAB_CLEARANCE/);
  });
  it('the home, a group, the chooser, the log report and Advanced light no tab and carry no gear', () => {
    const launcher = read('CircleLauncherScreen.js');
    // the rule is the shared SETTINGS_PAGE_CHROME (basis src/v2/settingsHome.js), web's too
    expect(launcher).toMatch(/const settingsPageBar = \(openSettings\) => \(\{ active: SETTINGS_PAGE_CHROME\.activeTab, onSettings: SETTINGS_PAGE_CHROME\.gear \? openSettings : null \}\);/);
    for (const v of ['settingsHome', 'settingsGroup', 'settingsCircles', 'logReport', 'advanced']) {
      const at = launcher.indexOf(`  if (view === '${v}') {\n`);
      expect(at, v).toBeGreaterThan(-1);
      const bar = launcher.slice(at, launcher.indexOf('>', launcher.indexOf('<WithTabBar', at)));
      expect(bar, v).toMatch(/\{\.\.\.settingsPageBar\(openSettings\)\}/);
      expect(bar, v).not.toMatch(/onSettings=|active=/);
    }
  });
});
