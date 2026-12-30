// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The Me panel and "Name and personas", web ≡ mobile, and their look from the theme only (Frits 2026-12-27: "make sure
 * it will be easy to change fonts, shapes of divs, lettersizes, lettertypes, alignments"). The Me panel is the shared
 * window with the shared rows, so it has no look of its own; the editor's cards are ONE declaration
 * (PERSONA_CARD_LOOK, src/v2/uiParts.js), read by web as `--persona-*` and by the phone through `personaCardStyles`.
 * The files this pass touched hold no size, room or corner of their own any more but hairline borders; the counts are
 * pinned here so they only go down.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { personaCardStyles } from '../src/screens/v2/partStyles.js';
import { PERSONA_CARD_LOOK } from '../../basis/src/v2/uiParts.js';
import { THEME } from '../../basis/src/v2/theme.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, rel), 'utf8');
const theme = { color: THEME.color, radius: THEME.radius, space: THEME.space, type: THEME.type, leading: THEME.leading, weight: THEME.weight, box: THEME.box };

// a number of its own in a style: a size, a room, a corner, a weight or the mono font (hairline borders, flex and
// opacity are not looks)
const phoneLiterals = (src) => {
  const s = src.replace(/(borderWidth|borderTopWidth|borderBottomWidth|flexShrink|flexGrow|flex|opacity): [\d.]+/g, '');
  return [
    ...(s.match(/\b(fontSize|padding\w*|margin\w*|gap|borderRadius\w*|letterSpacing|width|height|lineHeight|minWidth|top): \d+(\.\d+)?\b/g) ?? []),
    ...(s.match(/fontWeight: '\d+'/g) ?? []),
    ...(s.match(/theme\.font\.mono/g) ?? []),
  ];
};
const fromStyles = (src) => src.slice(src.indexOf('const makeStyles'));

describe('the Me panel and its switcher are the shared window, with no look of their own', () => {
  for (const f of ['PersonaPanelSheet.js', 'PersonaSwitcherModal.js', 'useMeBlocks.js']) {
    it(f, () => {
      const src = read(`../src/screens/v2/${f}`);
      expect(src).not.toMatch(/<Modal\b|StyleSheet\.create/);
      expect(phoneLiterals(src)).toEqual([]);
    });
  }
});

describe('"Name and personas": the cards from the one look, the theme\'s tokens only', () => {
  const s = personaCardStyles(theme);
  it('the card, the row, the chip, the choice and the field read the look\'s tokens', () => {
    expect(s.panel.backgroundColor).toBe(THEME.color[PERSONA_CARD_LOOK.card.bg]);
    expect(s.panel.borderRadius).toBe(THEME.radius[PERSONA_CARD_LOOK.card.radius]);
    expect(s.panel.paddingHorizontal).toBe(THEME.space[PERSONA_CARD_LOOK.card.padX]);
    expect(s.key.fontSize).toBe(THEME.type[PERSONA_CARD_LOOK.key.size]);
    expect(s.value.fontWeight).toBe(THEME.weight[PERSONA_CARD_LOOK.value.weight]);
    expect(s.chip.borderRadius).toBe(THEME.radius[PERSONA_CARD_LOOK.chip.radius]);
    expect(s.choice.paddingVertical).toBe(THEME.space[PERSONA_CARD_LOOK.choice.padY]);
    expect(s.input.fontSize).toBe(THEME.type[PERSONA_CARD_LOOK.field.size]);
    expect(s.hint.color).toBe(THEME.color[PERSONA_CARD_LOOK.hint.fg]);
  });

  it('the look names only tokens the theme has', () => {
    const fam = { radius: THEME.radius, padY: THEME.space, padX: THEME.space, gap: THEME.space, between: THEME.space,
      size: THEME.type, weight: THEME.weight, fg: THEME.color, bg: THEME.color, border: THEME.color, unsetFg: THEME.color, onBorder: THEME.color };
    for (const [part, vals] of Object.entries(PERSONA_CARD_LOOK)) {
      for (const [k, v] of Object.entries(vals)) expect(fam[k]?.[v], `${part}.${k} = ${v}`).toBeDefined();
    }
  });

  it('personaCardStyles holds no number of its own but hairline borders', () => {
    const src = read('../src/screens/v2/partStyles.js');
    expect(phoneLiterals(src.slice(src.indexOf('export function personaCardStyles'), src.indexOf('export function chatLineStyles')))).toEqual([]);
  });

  it('the editor\'s screens hold none either (CircleMijScreen 113 → 0, ProfileBasics 24 → 0)', () => {
    expect(phoneLiterals(fromStyles(read('../src/screens/v2/CircleMijScreen.js')))).toEqual([]);
    expect(phoneLiterals(fromStyles(read('../src/screens/v2/ProfileBasics.js')))).toEqual([]);
  });
});

describe('web: the editor\'s rules read the --persona-* look; the Me panel has no rules of its own', () => {
  const css = read('../../basis/web/v2/circle.css');
  const rules = css.split('\n').filter((l) => /^\.(cc-mij|cc-profile|cc-persona-panel|cc-persona-switcher)\b/.test(l));
  const block = css.slice(css.indexOf('.cc-profile {'), css.indexOf('.cc-profile__busy')) + rules.join('\n');
  it('no length but hairline borders and four widths in em (116 + 44 → 4)', () => {
    const lengths = (block.replace(/\b1px (solid|dashed)/g, '').match(/(?<![\w-])\d*\.?\d+(px|em)\b/g) ?? []);
    expect(lengths.filter((x) => x.endsWith('px'))).toEqual([]);
    expect(lengths.length).toBeLessThanOrEqual(4);
    expect(block).not.toMatch(/--font-mono/);
  });
  it('the Me panel is the shared window: no .cc-persona-panel rule', () => {
    expect(css).not.toMatch(/^\.cc-persona-panel/m);
  });
  it('the words that went are gone from both editors', () => {
    for (const src of [read('../../basis/web/v2/circleMij.js'), read('../src/screens/v2/CircleMijScreen.js')]) {
      expect(src).not.toMatch(/ladder_hint|truth_tag|_tagline/);
    }
  });
});

describe('"Name and personas" on the phone: the shared window with the five cards (web: circleMij.js)', () => {
  it('opens in the phone\'s one window (PartWindow), not a Modal of its own', () => {
    const src = read('../src/screens/v2/CircleLauncherScreen.js');
    const editor = src.slice(src.indexOf('function PersonaEditor('), src.indexOf('\n}\n', src.indexOf('function PersonaEditor(')));
    expect(editor).toMatch(/<PartWindow visible=\{!!personaId\} title=\{t\('circle\.mij\.title'\)\}/);
    expect(editor).not.toMatch(/<Modal\b/);
  });
  it('paints the cards in the shared order (PERSONA_EDITOR_CARDS), the drivers through the shared split', () => {
    const src = read('../src/screens/v2/CircleMijScreen.js');
    expect(src).toMatch(/PERSONA_EDITOR_CARDS\.map\(\(card\) =>/);
    expect(src).toMatch(/driverSectionsOfCard\(cardId,/);
    expect(src).not.toMatch(/labelKey="circle\.mij\.\w+_eyebrow"/);
    expect(src).not.toMatch(/<ScrollView\b/);   // the window scrolls
  });
});

describe('"Name and personas" scrolls in the window, and the device walks scroll that', () => {
  it('the editor body names no scroll of its own; the walks wait for the window\'s (PartWindow `<testID>-scroll`) and swipe it', () => {
    expect(read('../src/screens/v2/CircleMijScreen.js')).not.toMatch(/mij-scroll/);
    expect(read('../src/screens/v2/PartWindow.js')).toMatch(/testID=\{`\$\{testID\}-scroll`\}/);
    // the editor opens from the persona panel's name and is ready once its first card exists: the window's scroll view
    // is there at once (PartWindow), with Loading… painted inside it, so waiting for that waits for nothing
    const ui = read('../e2e/support/ui.js');
    expect(ui).toMatch(/tapSoon\(by\.id\('persona-panel-name'\)/);
    expect(ui).toMatch(/waitFor\(element\(by\.id\('mij-section-general'\)\)\)\.toExist\(\)/);
    expect(ui).not.toMatch(/soon\(by\.id\('circle-aboutme-panel-scroll'\)/);
    expect(read('../src/screens/v2/CircleMijScreen.js')).toMatch(/testID=\{`mij-section-\$\{card\}`\}/);
    // Detox's scroll() does not move a ScrollView inside the window's RN Modal: the walks swipe (scrollUntilVisible)
    for (const walk of ['../e2e/messaging.test.js', '../e2e/messagingRequest.test.js', '../e2e/support/plusWalk.js']) {
      const src = read(walk);
      expect(src, walk).not.toMatch(/mij-scroll/);
      expect(src, walk).not.toMatch(/whileElement\(by\.id\('circle-aboutme-panel-scroll'\)\)/);
      expect(src, walk).toMatch(/scrollUntilVisible\(/);
    }
  });
});
