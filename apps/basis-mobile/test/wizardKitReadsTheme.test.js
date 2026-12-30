// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE WIZARD KIT PAINTS FROM THE THEME AND THE SHARED PARTS (the all-tabs pass, "Make a circle"). The kit had a palette
 * of its own (`_palette.js`: a blue step marker, the only blue in the app, a green "done", an orange ⓘ) mapped from the
 * theme slot by slot. Now every colour in the kit and in the wizards' sheets names a theme token, the light theme
 * standing in when the host passes none, and the buttons take the shared button look (BUTTON_LOOK). The kit is JSX,
 * which vitest does not import here, so this reads it as text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../basis/src/rn/wizards/', import.meta.url));
const read = (f) => readFileSync(dir + f, 'utf8');
const code = (src) => src.split('\n').filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l)).join('\n');

describe('the wizard kit', () => {
  it('has no palette of its own any more', () => {
    expect(existsSync(dir + '_palette.js')).toBe(false);
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      expect(read(f), f).not.toMatch(/wizardPalette|_palette/);
    }
  });

  it('reads the theme, and the shared button look for its buttons', () => {
    const kit = read('_kit.js');
    expect(kit).toMatch(/import \{ THEME \} from '\.\.\/\.\.\/v2\/theme\.js'/);
    expect(kit).toMatch(/BUTTON_LOOK\.primary\.bg/);
    expect(kit).toMatch(/BUTTON_LOOK\.quiet\.border/);
    expect(kit).toMatch(/CLOSE_MARK/);
  });

  it('names no colour of its own: no hex and no rgba in the kit or a wizard sheet', () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      expect(code(read(f)), f).not.toMatch(/['"]#[0-9a-fA-F]{3,8}['"]|rgba?\(/);
    }
  });

  it('"Make a circle" closes by its close mark: no step carries a Cancel', () => {
    const create = read('createGroupWizardModal.js');
    expect(create).toMatch(/<WizardHead title=\{t\('circle\.wizard\.create\.step_identity'\)\}/);
    expect(create).not.toMatch(/common\.cancel/);
    expect(create).toMatch(/<Need testID="create-group-need">\{identityMissingKey\(state\)/);
  });
});
