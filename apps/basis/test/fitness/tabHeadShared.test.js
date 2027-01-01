/**
 * EVERY TAB WEARS THE ONE TAB HEAD (Frits 2026-12-30: the persona button, the settings button and the title sat in
 * slightly different places on different tabs, because each tab painted its own title line with its own room and size).
 * The tab head is said once (src/v2/uiParts.js `TAB_HEAD_PLACE` / `TAB_HEAD_LOOK`) and painted by one part per shell
 * (web `paintTabHead`, the phone `TabHead`). This test fails when a tab paints its own title line again, when the
 * persona button's place is said a second time, or when a tab's page starts somewhere else than the buttons' line.
 * The real geometry is pinned in the browser (test-browser/tab-head-aligned.spec.js).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TAB_HEAD_PLACE, TAB_HEAD_LOOK } from '../../src/v2/uiParts.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const web = (f) => read(`../../web/v2/${f}`);
const phone = (f) => read(`../../../basis-mobile/src/screens/v2/${f}`);

/** The body of a function, from its declaration to the next top-level declaration. */
function body(src, decl) {
  const at = src.indexOf(decl);
  if (at < 0) return '';
  const rest = src.slice(at + decl.length);
  const next = rest.search(/\n(?:export |async )?function |\nconst [A-Za-z_]+ = \(/);
  return next < 0 ? rest : rest.slice(0, next);
}

describe('the tab head: one part, every tab', () => {
  it('says the place once: the line is the persona and settings buttons\' line', () => {
    expect(TAB_HEAD_LOOK.box.top).toBe(TAB_HEAD_PLACE.top);
    expect(TAB_HEAD_LOOK.box.height).toBe(TAB_HEAD_PLACE.button);
    expect(TAB_HEAD_LOOK.box.right).toBe(TAB_HEAD_PLACE.right);
    // the room kept free on the right holds both buttons, their gap and their inset
    expect(TAB_HEAD_LOOK.box.reserve).toBeGreaterThanOrEqual(TAB_HEAD_PLACE.right + 2 * TAB_HEAD_PLACE.button + TAB_HEAD_PLACE.gap);
  });

  it('web: Today, Circles, Contacts and Nearby paint the shared tab head, not a title line of their own', () => {
    expect(body(web('listRow.js'), 'export function paintListHeader(')).toMatch(/paintTabHead\(/);
    expect(web('circleLauncher.js')).toMatch(/paintListHeader\(/);
    expect(web('contactsRoster.js')).toMatch(/paintListHeader\(/);
    const today = body(web('circleApp.js'), 'async function _showVandaag(');
    expect(today, 'Today').toMatch(/paintTabHead\(/);
    expect(today, 'Today paints no heading of its own').not.toMatch(/createElement\('h[12]'\)/);
    const nearby = web('circleNearby.js');
    expect(nearby).toMatch(/paintTabHead\(/);
    expect(nearby).not.toMatch(/circle-nearby__title';/);
  });

  it('web: no tab rule moves or resizes its own title line, and the persona button stands on the tab head\'s place', () => {
    const css = web('circle.css');
    for (const own of ['.cc-list-head__top', '.cc-list-head__title {', '.circle-vandaag__day {', '.circle-vandaag__head {', '.circle-nearby__top', '.circle-page .circle-launcher__title']) {
      expect(css.includes(own), `circle.css still has a rule of its own for ${own}`).toBe(false);
    }
    // a clearance for the fixed buttons is the tab head's reserve, never a number of its own
    expect(css).not.toMatch(/padding-right: 44px/);
    const app = web('circleApp.js');
    expect(app).toMatch(/top:var\(--tab-head-box-top\);right:var\(--tab-head-box-right\)/);
  });

  it('phone: the list header, Today and Nearby are the shared TabHead; every tab page starts at tabPageTop', () => {
    const list = phone('ListRow.js');
    expect(body(list, 'export function ListHeader(')).toMatch(/<TabHead\b/);
    const launcher = phone('CircleLauncherScreen.js');
    expect(launcher).toMatch(/<TabHead title=\{dayHeader\(/);
    expect(launcher).toMatch(/<TabHead title=\{t\('circle\.nearbyScreen\.title'\)\}/);
    expect(launcher).not.toMatch(/testID="vandaag-day">/);
    expect(launcher).toMatch(/style=\{\[styles\.page, \{ paddingTop: tabPageTop\(insets\?\.top\) \}\]\} testID="circle-launcher"/);
    expect(phone('ContactsScreen.js')).toMatch(/wrap: \{[^}]*paddingTop: tabPageTop\(insets\?\.top\)/);
    // the persona button's place is the tab head's, not a second set of numbers
    const fab = phone('fab.js');
    expect(fab).toMatch(/PERSONA_BUTTON = Object\.freeze\(\{ top: TAB_HEAD_PLACE\.top, right: TAB_HEAD_PLACE\.right, size: TAB_HEAD_PLACE\.button \}\)/);
    expect(fab).toMatch(/SETTINGS_BUTTON_GAP = TAB_HEAD_PLACE\.gap/);
  });
});
