/**
 * A circle's head on the phone, the twin of web's (basis test/v2/circleHead.dom.test.js): the shared header part with
 * "‹ Circles" above the name and the "⋯" beside it, the tabs right under it in ordinary letters (scrolling sideways when
 * five do not fit) instead of a bar under the composer, and every screen inside the circle going back to the circle by
 * its name (src/v2/circleHead.js).
 */
// @reads-source: RN screens have no test runtime (src/screens is excluded), so their wiring is read as text
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { partStyles } from '../src/screens/v2/partStyles.js';
import { THEME } from '../../basis/src/v2/theme.js';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf8');
const screen = read('../src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../src/screens/v2/CircleDetailScreen.js');
const detail = screen.slice(screen.indexOf('function CircleDetail('), screen.indexOf('function renderBubblesWithDayDividers('));

describe('a circle\'s head on the phone', () => {
  it('is the shared header: "‹ Circles" (the shared word) above, the name with the "⋯" beside it', () => {
    // the head's words come from the shared circleViewHead (circleHead.js): "‹ Circles" for a circle, "‹ Contacts" for
    // a contact's conversation (contactCircleHead.dom.test.js holds both)
    expect(detail).toMatch(/const head = useMemo\(\(\) => circleViewHead\(circle, t, buildCircleTabs\(policy, t\)\)/);
    expect(detail).toMatch(/<ScreenHeader\s+back=\{\{ label: head\.back\.place, onBack \}\}\s+title=\{head\.title\}/);
    expect(detail).toMatch(/button=\{head\.menu \? \{ label: '⋯', variant: 'ghost', a11yLabel: t\('circle\.view\.more'\)/);
    expect(detail).toMatch(/buttonTestID="circle-detail-more"/);
    expect(detail).not.toMatch(/<View style=\{styles\.bar\}>/);
  });

  it('the tabs come right under the head, before the pane and the composer; none under the composer any more', () => {
    const head = detail.indexOf('<ScreenHeader');
    const tabs = detail.indexOf('<CircleTabs');
    const composer = detail.indexOf('testID="circle-detail-composer-input"');
    expect(head).toBeGreaterThan(-1);
    expect(tabs).toBeGreaterThan(head);
    expect(composer).toBeGreaterThan(tabs);
    // two rows of the tabs part: the circle's tabs, and under them the kinds inside Items; both above the composer
    expect(detail.match(/<CircleTabs\b/g)).toHaveLength(2);
    expect(detail.indexOf('testID="circle-detail-kinds"')).toBeGreaterThan(tabs);
    expect(composer).toBeGreaterThan(detail.indexOf('testID="circle-detail-kinds"'));
    expect(detail).not.toMatch(/styles\.circleTabs/);
  });

  it('the tabs part: ordinary letters, one line, never shrunk, a row that scrolls sideways', () => {
    const parts = read('../src/screens/v2/Parts.js');
    const tabsPart = parts.slice(parts.indexOf('export function CircleTabs('));
    expect(tabsPart).toMatch(/<ScrollView horizontal/);
    expect(tabsPart).toMatch(/numberOfLines=\{CIRCLE_TABS_LOOK\.lines\}/);
    expect(tabsPart).not.toMatch(/adjustsFontSizeToFit/);
    const s = partStyles({ ...THEME, color: THEME.color }).tabs;
    expect(s.text.textTransform).toBe('none');
    expect(s.tab.flexGrow).toBe(1);
    expect(s.content.flexGrow).toBe(1);
    expect(s.tabOn.borderBottomColor).toBe(THEME.color.accent);
  });

  it('a screen inside the circle goes back to it by name; none says the old "circles" key', () => {
    expect(screen).toMatch(/const toCircle = selected \? backToCircle\(selected\)\.text : ''/);
    for (const comp of ['CircleGovernanceScreen', 'CircleSettingsScreen', 'CircleViewAsScreen', 'CircleAdvisorScreen',
      'CircleOfferingEditorScreen', 'CircleFolioScreen', 'CircleRulesScreen', 'CircleRecipeEditorScreen']) {
      const at = screen.indexOf(`<${comp}`);
      expect(at, comp).toBeGreaterThan(-1);
      const src = read(`../src/screens/v2/${comp}.js`);
      expect(src, comp).not.toMatch(/t\('circle\.back'\)/);
      if (comp === 'CircleSettingsScreen') {
        // a circle's settings wear the shared page header: the launcher names the circle, the header puts "‹" before it
        const el = screen.slice(at, screen.indexOf('/>', screen.indexOf('backPlace=', at)) + 2);
        expect(el, comp).toMatch(/backPlace=\{selected \? backToCircle\(selected\)\.place : ''\}/);
        expect(src, comp).toMatch(/<ScreenHeader back=\{typeof onBack === 'function' \? \{ label: backPlace, onBack \} : null\}/);
        continue;
      }
      const el = screen.slice(at, screen.indexOf('/>', screen.indexOf('backLabel=', at)) + 2);
      expect(el, comp).toMatch(/backLabel=\{toCircle\}/);
      expect(src, comp).toMatch(/\{backLabel\}/);
    }
    expect(screen).not.toMatch(/t\('circle\.back'\)/);
  });
});
