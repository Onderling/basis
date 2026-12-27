// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A page under the settings button (its home, a group, the circle chooser, the log report, Advanced): the tab bar
 * shows, no tab is lit (Settings is on none), and the settings button is not shown on the screen it opens. Frits
 * 2026-12-27: web as the phone ("parity, unless"). One rule, `SETTINGS_PAGE_CHROME`, read by both shells
 * (the phone's reading of it is pinned in basis-mobile's meSubscreensChrome.test.js).
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SETTINGS_PAGE_CHROME } from '../../src/v2/settingsHome.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('the settings pages\' chrome, one rule for both shells', () => {
  it('the bar shows, no tab is lit, no gear', () => {
    expect(SETTINGS_PAGE_CHROME).toEqual({ tabBar: true, activeTab: null, gear: false });
    expect(Object.isFrozen(SETTINGS_PAGE_CHROME)).toBe(true);
  });

  it('web: every settings page paints the bar by the rule, and the bar and the gear read it', () => {
    const web = read('../../web/v2/circleApp.js');
    expect(web).toMatch(/SETTINGS_PAGE_CHROME/);
    for (const fn of ['showSettingsHome', 'showSettingsCircleChooser', 'showLogReport', 'showAdvanced', 'showMyData']) {
      const at = web.search(new RegExp(`(async )?function ${fn}\\(`));
      expect(at, fn).toBeGreaterThan(-1);
      const body = web.slice(at, web.indexOf('\n}\n', at));
      expect(body, fn).toMatch(/showSettingsPage\(\)/);
      expect(body, fn).not.toMatch(/hideTabBar\(/);
    }
    expect(web).toMatch(/active: _onSettingsPage \? SETTINGS_PAGE_CHROME\.activeTab : _activeTab/);
    expect(web).toMatch(/onSettings: _onSettingsPage && !SETTINGS_PAGE_CHROME\.gear \? undefined :/);
  });
});
