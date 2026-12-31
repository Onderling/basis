/**
 * A circle's three menus on the phone — the "⋯", the composer's "+" and the circle's long-press menu — are the shared
 * window (PartWindow) with the shared menu row (MenuRow), holding the rows the shared module says
 * (basis src/v2/menuWindows.js), as web does (basis test/v2/menuWindows.test.js, uiParts.dom.test.js).
 */
// @reads-source: RN screens have no test runtime (src/screens is excluded), so their wiring is read as text
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { partStyles } from '../src/screens/v2/partStyles.js';
import { THEME } from '../../basis/src/v2/theme.js';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf8');
const screen = read('../src/screens/v2/CircleLauncherScreen.js') + '\n' + read('../src/screens/v2/CircleDetailScreen.js');

describe('the menu row on the phone', () => {
  it('reads the shared row (menuRowParts): ›, its reason when grey, its own "Pin to +" as a ghost button', () => {
    const parts = read('../src/screens/v2/Parts.js');
    expect(parts).toMatch(/export function MenuRow\(/);
    expect(parts).toMatch(/menuRowParts\(\{ label, sub, opens, danger, disabled, reason, pin \}\)/);
    expect(parts).toMatch(/<Btn variant="ghost" label=\{p\.pin\.label\}/);
  });

  it('Leave in the theme\'s danger colour, a row that cannot be used yet in its grey', () => {
    const m = partStyles({ ...THEME, color: THEME.color }).menu;
    expect(m.tone.danger.color).toBe(THEME.color.danger);
    expect(m.tone.off.color).toBe(THEME.color.inkSoft);
    expect(m.tone.ink.color).toBe(THEME.color.ink);
  });
});

describe('the three menus are the window', () => {
  it('"⋯": PartWindow titled with the circle, rows from moreMenuRows', () => {
    expect(screen).toMatch(/<PartWindow visible=\{menuOpen\} title=\{circle\.name \|\| circle\.id\}[\s\S]{0,120}testID="circle-detail-more-menu">/);
    expect(screen).toMatch(/moreMenuRows\(circleActionsMobile\(basisManifest,/);
  });

  it('the composer\'s "+": "Add to <circle>", rows from attachMenuRows, "Pin to +" in words, no pin emoji', () => {
    expect(screen).toMatch(/title=\{t\('circle\.view\.attach_title', \{ name: circle\.name \|\| circle\.id \}\)\}/);
    expect(screen).toMatch(/attachMenuRows\(attachEntries, \{ canPin: typeof onPinEntry === 'function' \}\)/);
    expect(screen).toMatch(/pin=\{r\.pin \? \{ label: t\('circle\.vandaag\.pin_to_plus'\)/);
    expect(screen).not.toMatch(/<Text>📌<\/Text>/);
  });

  it('the long-press menu: PartWindow with the rows tileMenuRows says (no list of its own)', () => {
    expect(screen).toMatch(/<PartWindow visible=\{!!menuCircle\}[\s\S]{0,200}testID="circle-launcher-tile-menu">/);
    expect(screen).toMatch(/return tileMenuRows\(menuCircle, \{/);
    expect(screen).not.toMatch(/styles\.tileMenu/);
  });
});
