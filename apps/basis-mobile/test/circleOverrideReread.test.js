// @reads-source
// Coming back from a circle's settings, the circle's conversation reads the person's own switches again: a notice kind
// switched off on the settings page (circleOwnSettings.js) is the one the conversation then leaves out. The open
// circle's override is read with its policy, so the reload the settings' way back calls reads both.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/screens/v2/CircleLauncherScreen.js', import.meta.url), 'utf8');

describe("the circle's own switches after its settings", () => {
  it('the way back from settings rereads the override the conversation is given', () => {
    const back = src.match(/<CircleSettingsScreen[\s\S]*?onBack=\{\(\) => \{([^}]*)\}\}/);
    expect(back, 'the settings route').toBeTruthy();
    expect(back[1]).toMatch(/reloadSelectedPolicy\(\)/);
    const reload = src.match(/const reloadSelectedPolicy = useCallback\(async \(\) => \{([\s\S]*?)\n {2}\}, \[/);
    expect(reload, 'the reload').toBeTruthy();
    expect(reload[1]).toMatch(/overrideStore\.get\(selected\.id\)/);
    expect(reload[1]).toMatch(/setSelectedOverride\(/);
  });
});
