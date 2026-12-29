// @reads-source
/**
 * Every settings sub-page wears the ONE page header (the way back on its own line above the title, "‹ <place>"), and
 * the Appearance page's short choices are the ONE short choice part, on both shells. Each page names the shared part
 * it paints with, so a page cannot pick its own arrow, font or chip again. The parts' looks themselves are pinned in
 * test/v2/uiParts.dom.test.js and the phone's test/uiPartsParity.test.js.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { THEME_CHOICES, APP_LANGUAGE_CHOICES } from '../../src/v2/appearanceChoices.js';
import { START_SCREEN_CHOICES } from '../../src/v2/startScreen.js';
import { isShortChoice } from '../../src/v2/uiParts.js';
import en from '../../src/locales/circle.en.json';
import nl from '../../src/locales/circle.nl.json';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8');

// a settings sub-page: where web paints it, where the phone paints it
const PAGES = {
  'the settings home and the circle chooser': ['web/v2/circleSettingsHome.js', '../basis-mobile/src/screens/v2/SettingsHomeScreen.js'],
  "a settings group's page": ['web/v2/circleMyData.js', '../basis-mobile/src/screens/v2/CircleMyDataScreen.js'],
  'report a problem': ['web/v2/logReport.js', '../basis-mobile/src/screens/v2/LogReportScreen.js'],
  'connection points': ['web/v2/circleConnectionPoints.js', '../basis-mobile/src/screens/v2/CircleLauncherScreen.js'],
  "a circle's settings": ['web/v2/circleSettings.js', '../basis-mobile/src/screens/v2/CircleSettingsScreen.js'],
};

describe('the page header on every settings sub-page', () => {
  for (const [page, [web, phone]] of Object.entries(PAGES)) {
    it(`${page}: the shared header on both shells`, () => {
      expect(read(web), web).toMatch(/paintHeader\(\{/);
      expect(read(phone), phone).toMatch(/<ScreenHeader back=/);
    });
  }
  it('Advanced too (web paints it in the host)', () => {
    expect(read('web/v2/circleApp.js')).toMatch(/paintHeader\(\{ back: \{ label: t\('circle\.settings_home\.title'\), onBack: \(\) => showSettingsHome\(\) \}, title: t\('circle\.advanced\.title'\) \}\)/);
    expect(read('../basis-mobile/src/screens/v2/CircleAdvancedScreen.js')).toMatch(/<ScreenHeader back=/);
  });
  it('no page spells its own "‹ Settings" any more: the header puts the mark before the place', () => {
    expect(en.settings_home.back).toBeUndefined();
    expect(nl.settings_home.back).toBeUndefined();
  });
});

describe("the Appearance page's short choices", () => {
  it('the theme, the language and the start screen are short choices', () => {
    for (const c of [THEME_CHOICES, APP_LANGUAGE_CHOICES, START_SCREEN_CHOICES]) expect(isShortChoice(c)).toBe(true);
  });
  it('the languages are named in their own language, in both locales', () => {
    for (const j of [en, nl]) {
      expect(j.mydata.language_name_nl.text).toBe('Nederlands');
      expect(j.mydata.language_name_en.text).toBe('English');
    }
  });
  it('both shells paint them with the shared part over the shared choices', () => {
    const web = read('web/v2/circleMyData.js');
    expect(web).toMatch(/shortChoice\(\{ options: choiceOptions\(APP_LANGUAGE_CHOICES, tr\)/);
    expect(web).toMatch(/shortChoice\(\{ options: choiceOptions\(startScreen\.choices \?\? \[\], tr\)/);
    expect(read('web/v2/themeToggle.js')).toMatch(/shortChoice\(\{\s+options: choiceOptions\(THEME_CHOICES, tr\)/);
    const phone = read('../basis-mobile/src/screens/v2/CircleMyDataScreen.js');
    for (const c of ['THEME_CHOICES', 'APP_LANGUAGE_CHOICES', 'START_SCREEN_CHOICES']) {
      expect(phone, c).toMatch(new RegExp(`<ShortChoice options=\\{choiceOptions\\(${c}, t\\)\\}`));
    }
  });
});
