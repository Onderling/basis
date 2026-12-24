// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * FITNESS: the phone's start (src/rn/StartLineCover.js) is the shared start (apps/basis/src/v2/startLine.js), reached.
 *
 * App.js puts the cover over the app and takes it away on a first screen without the tab bar; the tab frame lands the
 * line on its bar. Before the app runs, Android draws the start itself (the window, and on Android 12 and later the
 * splash): it shows the same logo on the Neutral look's paper, so the app's first frame continues it. Those colours
 * live in Android's resources, so their agreement with the Neutral look is pinned here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOKS } from '@onderling-app/basis';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(here, '..', rel), 'utf-8');
const res = (rel) => read(path.join('android', 'app', 'src', 'main', 'res', rel));
const colour = (xml, name) => xml.match(new RegExp(`<color name="${name}">(#[0-9a-fA-F]{6})</color>`))?.[1]?.toLowerCase();

describe('the phone start', () => {
  it('paints the shared frames and asks the phone about less motion', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/startLineFrames\(/);
    expect(cover).toMatch(/startLinePlays\(\{ reducedMotion/);
    expect(cover).toMatch(/AccessibilityInfo\.isReduceMotionEnabled/);
    // taps are taken while the paper hides the screen, and pass from START_LINE_TAPS_FROM on
    expect(cover).not.toMatch(/pointerEvents="none"/);
    expect(cover).toMatch(/pointerEvents=\{passTaps \? 'none' : 'auto'\}/);
    expect(cover).toMatch(/onStartShouldSetResponder=\{\(\) => !passTaps\}/);
    expect(cover).toMatch(/START_LINE_MS \* START_LINE_TAPS_FROM/);
  });

  it('is reached: App.js covers the app and leaves it on the first-run screens; the tab frame lands the line', () => {
    const app = read('App.js');
    expect(app).toMatch(/<StartLineCover \/>/);
    // the moments before the first screen is known show the logo too, never a bare window
    expect(app).toMatch(/if \(!localeReady\) return <StartLineCover \/>;/);
    expect(app).toMatch(/if \(firstRun === 'checking'\) return <StartLineCover \/>;/);
    expect(app).toMatch(/\['show', 'restart', 'startover', 'restore'\]\.includes\(firstRun\)\) leaveStartLine\(\)/);
    const launcher = read('src/screens/v2/CircleLauncherScreen.js');
    const frame = launcher.match(/function WithTabBar\([\s\S]*?\n\}/)?.[0] ?? '';
    expect(frame).toMatch(/landStartLine\(y\)/);
  });

  it('Android draws the start on the Neutral look\'s paper, with its ink and line, light and dark', () => {
    for (const [file, mode] of [['values/colors.xml', 'light'], ['values-night/colors.xml', 'dark']]) {
      const xml = res(file);
      const look = LOOKS.neutral[mode];
      expect(colour(xml, 'splashscreen_background'), `${file} paper`).toBe(look.paper.toLowerCase());
      expect(colour(xml, 'start_ink'), `${file} ink`).toBe(look.ink.toLowerCase());
      expect(colour(xml, 'start_line'), `${file} line`).toBe(look.line.toLowerCase());
    }
    const v31 = res('values-v31/styles.xml');
    expect(v31).toMatch(/windowSplashScreenAnimatedIcon">@drawable\/start_logo</);
    expect(v31).toMatch(/windowSplashScreenBackground">@color\/splashscreen_background</);
    expect(res('drawable/ic_launcher_background.xml')).toMatch(/@drawable\/start_logo/);
    // after the splash, until React Native draws, the app's own window shows the start too (seen white on the Samsung)
    const appTheme = res('values/styles.xml').match(/<style name="AppTheme"[\s\S]*?<\/style>/)?.[0] ?? '';
    expect(appTheme).toMatch(/windowBackground">@drawable\/ic_launcher_background</);
  });
});
