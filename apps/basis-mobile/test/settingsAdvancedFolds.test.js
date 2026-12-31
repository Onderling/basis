// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The phone's Circle settings paints from the ONE shared layout (circleSettingsLayout.js) and holds no section order of
 * its own; the "Advanced" groups are drawn only while the fold is open.
 *
 * Before, the screen picked by hand what stood in view and what behind "Advanced" (ADVANCED_SETTINGS, axis by axis,
 * control by control), in an order of its own that had drifted from the web's. `src/screens/**` cannot be rendered
 * under vitest, so the paint is pinned as source text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleSettingsScreen.js', import.meta.url)), 'utf8');

describe('Circle settings on the phone', () => {
  it('paints the shared layout, and decides no place or order itself', () => {
    expect(src).toMatch(/from '[^']*circleSettingsLayout\.js'/);
    expect(src).toMatch(/circleSettingsPage\(/);
    // no hand-made pick of what is advanced, no axis filtered into a place
    expect(src).not.toMatch(/isAdvancedSetting|ADVANCED_SETTINGS/);
    expect(src).not.toMatch(/ENUM_AXES\.filter\(/);
    expect(src).not.toMatch(/SETTINGS_CONTROLS\.filter\(/);
  });

  it('draws the Advanced groups only while the fold is open', () => {
    expect(src).toMatch(/advancedOpen \? g\.groups\.map\(/);
  });

  it('paints the "pending" note in view, not inside Advanced', () => {
    const line = src.split('\n').find((l) => l.includes("t('circle.settings.pending')"));
    expect(line).toBeTruthy();
    expect(line).not.toMatch(/advancedOpen/);
    const idx = src.indexOf("t('circle.settings.pending')");
    expect(idx).toBeGreaterThan(src.indexOf('advancedOpen ? g.groups.map('));
  });
});
