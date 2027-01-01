/**
 * THE SHARED PARTS on the phone read the one declaration (src/v2/uiParts.js), as web does (basis
 * test/v2/uiParts.dom.test.js): the primary button is the theme's accent and every button round; the label and the
 * empty line look as declared; the window closes the four declared ways; the confirm is that window; the tab bar's
 * words stay on one line at the largest OS text; the short choice is round, the chosen one in the primary's colours.
 */
// @reads-source: RN parts have no test runtime (src/screens is excluded), so their wiring is read as text
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BUTTON_VARIANTS } from '../../basis/src/v2/buttonVariants.js';
import { WINDOW_CLOSES_BY } from '../../basis/src/v2/uiParts.js';
import { btnStyles } from '../src/screens/v2/btnStyles.js';
import { partStyles } from '../src/screens/v2/partStyles.js';
import { THEME } from '../../basis/src/v2/theme.js';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf8');
const theme = { ...THEME, color: THEME.color };

describe('the buttons, from the one look', () => {
  // (no "not the terracotta" here any more: the looks took the terracotta out of the theme, so accentInk is the ink)
  it('the primary is the theme accent with its contrast; every kind is round', () => {
    const b = btnStyles(theme);
    expect(b.primary.box.backgroundColor).toBe(THEME.color.accent);
    expect(b.primary.text.color).toBe(THEME.color.accentContrast);
    for (const v of BUTTON_VARIANTS) expect(b[v].box.borderRadius, v).toBe(999);
  });
});

describe('the label, the row and the empty line', () => {
  it('a label is small grey capitals; an empty line is grey and upright', () => {
    const p = partStyles(theme);
    expect(p.label.textTransform).toBe('uppercase');
    expect(p.label.color).toBe(THEME.color.inkSoft);
    expect(p.empty.fontStyle).toBe('normal');
    expect(p.empty.color).toBe(THEME.color.inkSoft);
    expect(read('../src/screens/v2/Parts.js')).toMatch(/\{ROW_OPENS_MARK\}/);
  });
});

describe('the page header', () => {
  it('the way back on its own line above the title, small and grey; the title in the screen title size', () => {
    const h = partStyles(theme).header;
    expect(h.backText).toMatchObject({ fontSize: THEME.type.small, fontWeight: THEME.weight.regular, color: THEME.color.inkSoft });
    expect(h.title).toMatchObject({ fontSize: THEME.type.title, color: THEME.color.ink });
    const parts = read('../src/screens/v2/Parts.js');
    // the back stands before (above) the title's row, never in it
    expect(parts.indexOf('s.backText')).toBeLessThan(parts.indexOf('<View style={s.row}>'));
  });
});

describe('the short choice (the fifth part)', () => {
  it('equal parts in one row inside one outline, the app\'s letter; the chosen one in the primary\'s colours; only for a short choice', () => {
    const p = partStyles(theme).pick;
    const b = btnStyles(theme);
    expect(p.box.flexWrap).toBe('nowrap');
    expect(p.box.borderColor).toBe(THEME.color.line);
    expect(p.box.borderRadius).toBe(THEME.radius.pill);
    expect(p.one.flex).toBe(1);
    expect(p.text.fontFamily).toBeUndefined();   // the app's own letter, never the typewriter one
    expect(p.text.fontSize).toBe(THEME.type.small);
    expect(p.oneOn.backgroundColor).toBe(b.primary.box.backgroundColor);
    expect(p.textOn.color).toBe(b.primary.text.color);
    const parts = read('../src/screens/v2/Parts.js');
    expect(parts).toMatch(/export function ShortChoice\(/);
    expect(parts).toMatch(/if \(!isShortChoice\(options\)\) return null;/);
    expect(parts).toMatch(/accessibilityRole="radio" accessibilityState=\{\{ checked: on \}\}/);
  });
});

describe('the window', () => {
  const src = read('../src/screens/v2/PartWindow.js');
  it('closes every declared way: its ✕, a touch outside, the back key, a swipe down', () => {
    expect(WINDOW_CLOSES_BY).toEqual(['close-mark', 'outside', 'back', 'swipe-down']);
    expect(src).toMatch(/testID=\{`\$\{testID\}-close`\}/);                               // ✕
    expect(src).toMatch(/style=\{s\.backdrop\} onPress=\{close\}/);                        // outside
    expect(src).toMatch(/onRequestClose=\{close\}/);                                        // back
    expect(src).toMatch(/if \(swipeCloses\(\{ dy: g\.dy, vy: g\.vy \}\)\) closeRef\.current\?\.\(\)/);   // swipe down
    expect(src).toMatch(/accessibilityLabel=\{closeLabel \|\| t\('circle\.window\.close'\)\}/);
  });
  // the sheet is a Pressable, so it takes the touch the moment a finger lands; while it holds it, a move is offered
  // only to the sheet and what holds the sheet, never to the head inside it. The head claims the touch at the start
  // and keeps it, or a swipe on it does nothing (the Samsung, 2026-12-24).
  it('the head takes the swipe at the touch, before the sheet can, and does not give it up', () => {
    expect(src).toMatch(/onStartShouldSetPanResponder: \(\) => true/);
    expect(src).toMatch(/onPanResponderTerminationRequest: \(\) => false/);
  });
  it('the confirm question is that window, mounted once, and the screens hand the gate its presenter', () => {
    const host = read('../src/screens/v2/ConfirmWindowHost.js');
    expect(host).toMatch(/<PartWindow visible=\{!!open\}[^>]*onClose=\{\(\) => open\?\.settle\(false\)\}/s);
    expect(read('../App.js')).toMatch(/<ConfirmWindowHost \/>/);
    expect(read('../src/screens/v2/CircleLauncherScreen.js')).not.toMatch(/alertConfirmPresenter/);
    for (const f of ['CircleDetailScreen.js', 'CircleAdminPanelScreen.js']) {
      const s = read(`../src/screens/v2/${f}`);
      expect(s, f).toMatch(/present(Confirm)?: windowConfirmPresenter,/);   // the circle bot hands it to the shared ready dispatch
      expect(s, f).not.toMatch(/alertConfirmPresenter/);
    }
  });
});

describe('the tab bar at the largest OS text', () => {
  it("its words grow only so far, on one line, and shrink to fit rather than break", () => {
    const s = read('../src/screens/v2/CircleTabBar.js');
    expect(s).toMatch(/numberOfLines=\{TAB_LABEL_LOOK\.lines\} adjustsFontSizeToFit\s+minimumFontScale=\{TAB_LABEL_LOOK\.minScale\} maxFontSizeMultiplier=\{TAB_LABEL_LOOK\.maxScale\}/);
  });
});

describe('the parts hold no colour of their own: a new palette is one change to theme.js', () => {
  it('no colour value in a part file', () => {
    for (const f of ['partStyles.js', 'PartWindow.js', 'Parts.js', 'btnStyles.js', 'ConfirmWindowHost.js']) {
      expect(read(`../src/screens/v2/${f}`), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });
});
