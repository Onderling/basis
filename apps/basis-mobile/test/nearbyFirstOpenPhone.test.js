// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * Nearby the first time it is opened, on the phone: the host asks the shared `nearbyFirstOpenIntro` (the
 * introduction's own Nearby words, once per device) and marks it seen through the first-run flags; the screen paints
 * the note under its title, also while the first-time wizard is the page. The screens have no renderer in vitest,
 * so this reads the source, as the other Nearby phone tests do.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = readFileSync(fileURLToPath(new URL('../src/screens/v2/CircleLauncherScreen.js', import.meta.url)), 'utf8');
const slice = (from, to) => { const a = SRC.indexOf(from); const b = SRC.indexOf(to, a + 1); return a < 0 ? '' : SRC.slice(a, b < 0 ? undefined : b); };

describe('the Nearby tab the first time, phone', () => {
  it('the host reads the once-only mark, asks the shared decision and marks it seen', () => {
    const host = slice('function NearbyScreenHost(', '\nfunction ');
    expect(host).toMatch(/nearbyFirstOpenIntro\(\{ seen/);
    expect(host).toMatch(/isNearbyIntroSeen\(\)/);
    expect(host).toMatch(/markNearbyIntroSeen\(\)/);
    expect(host).toMatch(/intro=\{intro\}/);
  });
  it('the screen paints the deck\'s key under the title, in both of its pages', () => {
    const screen = slice('function NearbyScreen({', '\nfunction ');
    expect(screen).toMatch(/testID="nearby-intro">\{t\(intro\.bodyKey\)\}/);
    const painted = screen.match(/\{introNote\}/g) ?? [];
    expect(painted.length, 'with the wizard open and without').toBe(2);
  });
  it('the chat: the shared empty line, and "nothing is kept" one small line right above the composer (web parity)', () => {
    const screen = slice('function NearbyScreen({', '\nfunction ');
    expect(screen).toMatch(/<EmptyLine>\{t\('circle\.nearbyScreen\.chat_empty'\)\}<\/EmptyLine>/);
    const eph = screen.indexOf('testID="nearby-chat-ephemeral"');
    const composer = screen.indexOf('<View style={styles.nearbyComposer}>', eph);
    expect(eph).toBeGreaterThan(0);
    expect(composer - eph, 'the line sits right above the composer').toBeLessThan(200);
    expect(SRC).not.toMatch(/doorKey\)\} ›/);
  });
  it('the note goes by its close mark and when the first-time wizard is done: the host repaints (nearbyIntroAfter)', () => {
    const host = slice('function NearbyScreenHost(', '\nfunction ');
    expect(host).toMatch(/onIntroClose=\{\(\) => setIntro\(\(i\) => nearbyIntroAfter\(i, 'close'\)\)\}/);
    expect(host).toMatch(/if \(r\.done\) setIntro\(\(i\) => nearbyIntroAfter\(i, 'wizard-done'\)\)/);
    const screen = slice('function NearbyScreen({', '\nfunction ');
    expect(screen).toMatch(/onPress=\{onIntroClose\}[^>]*testID="nearby-intro-close"/);
    expect(screen).toMatch(/\{CLOSE_MARK\}/);
  });
});
