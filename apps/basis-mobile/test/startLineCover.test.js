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
import { LOOKS, START_LINE_AGENT_WAIT_MS, START_LOGO_PHONE_DISC, startLogo } from '@onderling-app/basis';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(here, '..', rel), 'utf-8');
const res = (rel) => read(path.join('android', 'app', 'src', 'main', 'res', rel));
const colour = (xml, name) => xml.match(new RegExp(`<color name="${name}">(#[0-9a-fA-F]{6})</color>`))?.[1]?.toLowerCase();

describe('the phone start', () => {
  it('paints the shared frames and asks the phone about less motion', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/startLineTracks\(/);   // the shared frames, as tracks (test/v2/startStages.test.js pins them to startLineFrames)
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

// Android 12 and later draw a splash icon without its own plate at 288 dp for the drawing's 108-unit viewport (only the
// middle 72 units, a 192 dp circle, show). The window behind the app (ic_launcher_background) draws the same drawing at
// the same 288 dp, so Android's two starts are one; the cover's first frame is the third, from START_LOGO_PHONE_DISC.
const SPLASH_ICON_DP = 288;
const VIEWPORT = 108;
const dp = (units) => (units * SPLASH_ICON_DP) / VIEWPORT;
const near = (a, b) => Math.abs(a - b) < 0.01;

describe('the hand-over from Android\'s start to the cover does not move', () => {
  it('the splash drawing is the shared phone logo: disc, hairline and line, in the same place and size', () => {
    const xml = res('drawable/start_logo.xml');
    expect(xml).toMatch(new RegExp(`android:width="${SPLASH_ICON_DP}dp" android:height="${SPLASH_ICON_DP}dp"`));
    expect(xml).toMatch(new RegExp(`android:viewportWidth="${VIEWPORT}" android:viewportHeight="${VIEWPORT}"`));
    const bg = res('drawable/ic_launcher_background.xml');
    expect(bg).toMatch(new RegExp(`android:width="${SPLASH_ICON_DP}dp" android:height="${SPLASH_ICON_DP}dp" android:drawable="@drawable/start_logo"`));

    // the logo centred on any screen; the drawing is centred on the screen too, so compare from the centre
    const W = 400; const H = 860;
    const { disc, line } = startLogo({ width: W, height: H, disc: START_LOGO_PHONE_DISC });
    expect(disc.size).toBe(START_LOGO_PHONE_DISC);
    const stroke = Number(xml.match(/strokeWidth="([\d.]+)"/)?.[1]);
    const r = Number(xml.match(/pathData="M54,[\d.]+a([\d.]+),/)?.[1]);
    expect(stroke > 0 && r > 0, 'the ring as a stroked circle').toBe(true);
    // the cover's disc: a 1-point border inside its box, so the stroke's middle is half a point in
    expect(near(dp(stroke), 1), `hairline ${dp(stroke)} dp`).toBe(true);
    expect(near(dp(r), disc.size / 2 - 0.5), `ring radius ${dp(r)} dp`).toBe(true);

    // the line as the logo shows it: the band across the ring's inside, its ends arcs of the mask's circle (shared
    // startLogo's mask), so nothing of it is outside the ring
    const band = xml.match(/fillColor="@color\/start_ink" android:pathData="M([\d.]+),([\d.]+)H([\d.]+)A([\d.]+),([\d.]+) 0,0 1,([\d.]+),([\d.]+)H([\d.]+)A([\d.]+),([\d.]+) 0,0 1,([\d.]+),([\d.]+)z"/);
    expect(band, 'the line as a band cut by the ring').toBeTruthy();
    const [x0, y0, x1, r1, r1b, x2, y2, x3, r2, r2b, x4, y4] = band.slice(1).map(Number);
    const centreY = H / 2;
    const { mask } = startLogo({ width: W, height: H, disc: START_LOGO_PHONE_DISC });
    for (const rr of [r1, r1b, r2, r2b]) expect(near(dp(rr), mask.size / 2), `mask radius ${dp(rr)} dp`).toBe(true);
    expect(near(dp(y0 - 54), mask.band.top - centreY), 'band top').toBe(true);
    expect(near(dp(y2 - 54), mask.band.top + mask.band.height - centreY), 'band bottom').toBe(true);
    expect(y4).toBe(y0);
    // every corner of the band lies on the mask's circle
    for (const [px, py] of [[x0, y0], [x1, y0], [x2, y2], [x3, y2], [x4, y4]]) {
      expect(Math.abs(Math.hypot(dp(px - 54), dp(py - 54)) - mask.size / 2) < 0.05, `corner ${px},${py} on the ring's inside`).toBe(true);
    }
    expect(line.top).toBeCloseTo(mask.band.top);
    expect(line.height).toBeCloseTo(mask.band.height);
  });

  it('the cover draws the logo from the first frame, on the screen\'s centre, at the phone logo\'s one size', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/START_LOGO_PHONE_DISC/);
    expect(cover).toMatch(/Dimensions\.get\('screen'\)/);
    // its place from startCoverPlace (test/startCoverPlace.test.js), never its measured box: measureInWindow answers
    // from below the status bar, and the logo stepped down by it on the Fairphone
    expect(cover).toMatch(/startCoverPlace\(\{ display: Dimensions\.get\('screen'\), window: Dimensions\.get\('window'\), box, barTop: state\.barTop \}\)/);
    expect(cover).not.toMatch(/display\.height \/ 2 - /);
    // one floor for the start, not one per mount (App.js mounts the cover again when the first screen is known)
    expect(cover).toMatch(/if \(_floor === null\) \{ _floor = setTimeout\(leaveStartLine, START_LINE_WAIT_MS\)/);
    // no frame of bare paper before the logo
    expect(cover).not.toMatch(/: <View style=\{\[StyleSheet\.absoluteFill, \{ backgroundColor: theme\.color\.paper \}\]\} \/>/);
  });

  it('the move runs on the native driver: transform and opacity only', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/useNativeDriver: true/);
    expect(cover).not.toMatch(/useNativeDriver: false/);
    for (const prop of ['left', 'top', 'width', 'height', 'backgroundColor']) {
      expect(cover, `${prop} is not animated`).not.toMatch(new RegExp(`\\b${prop}: along\\(`));
    }
    expect(cover).toMatch(/translateY: Animated\.add\(along\(/);
    expect(cover).toMatch(/scaleX: along\(/);
    expect(cover).toMatch(/maskOpacity: along\('mask'\)/);   // the logo's line cut by the ring (test/v2/startLineMasked.test.js)
    expect(cover).toMatch(/borderRadius: mask\.size \/ 2,\s+overflow: 'hidden', opacity: maskOpacity/);
  });

  it('the status bar after the splash is the splash\'s: see-through over the paper, icons by light or dark, from the first native frame', () => {
    const appTheme = res('values/styles.xml').match(/<style name="AppTheme"[\s\S]*?<\/style>/)?.[0] ?? '';
    expect(appTheme).toMatch(/statusBarColor">@android:color\/transparent</);
    expect(appTheme).toMatch(/windowLightStatusBar">@bool\/start_light_bars</);
    expect(res('values/bools.xml')).toMatch(/<bool name="start_light_bars">true<\/bool>/);
    expect(res('values-night/bools.xml')).toMatch(/<bool name="start_light_bars">false<\/bool>/);
    // the app draws under the status bar from the start (expo-status-bar's translucent default does the same later)
    const activity = read('android/app/src/main/java/org/onderling/basis/MainActivity.kt');
    expect(activity).toMatch(/window\.setStatusBarTranslucency\(true\)/);
  });
});

describe('the splash leaves without a fade, and the move waits for the first screen\'s content', () => {
  it('Android 12+ hands the splash to the app, which removes it at once (no exit fade, so the line never dims)', () => {
    const activity = read('android/app/src/main/java/org/onderling/basis/MainActivity.kt');
    expect(activity).toMatch(/Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.S/);
    expect(activity).toMatch(/splashScreen\.setOnExitAnimationListener \{ view -> view\.remove\(\) \}/);
  });

  it('the line lands only when the bar is laid out AND the first screen has its content (or the boot failed)', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/export function startScreenReady\(\)/);
    // the move starts in the landing's own turn (the staged start): no frame callback, which a busy JS thread delays
    expect(cover).not.toMatch(/requestAnimationFrame/);
    expect(cover).toMatch(/createStartLanding\(\(barTop, why\) => \{ _mover\?\.\(barTop, why\); setState\(/);
    const launcher = read('src/screens/v2/CircleLauncherScreen.js');
    expect(launcher).toMatch(/import \{ landStartLine, startScreenBare, startScreenReady \} from '\.\.\/\.\.\/rn\/StartLineCover\.js';/);
    // ready = the circles read through the agent, or a boot that failed
    expect(launcher).toMatch(/useEffect\(\(\) => \{ if \(bootError\) startScreenReady\(\); \}, \[bootError\]\);/);
  });

  it('a first read without the agent lands as it is: no wait (the shared gate\'s bare)', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/export function startScreenBare\(\) \{\n\s+_landing\.bare\(\);/);
    const launcher = read('src/screens/v2/CircleLauncherScreen.js');
    expect(launcher).toMatch(/if \(resolveSkill\) startScreenReady\(\); else startScreenBare\(\);/);
    // the mark says which landing it was, for the timing runs
    expect(cover).toMatch(/bootMark\('start\.land', \{ why \}\)/);
  });
});

describe('the staged start: the agent boots at the landing\'s decision, while the line moves', () => {
  it('App.js waits for afterStartLine before the agent\'s boot, and the wait has a cap', () => {
    const app = read('App.js');
    const i = app.indexOf('await afterStartLine();');
    expect(i).toBeGreaterThan(0);
    expect(app.indexOf("bootMark('agent.boot');")).toBeGreaterThan(i);
    expect(app.indexOf('await bootAgentBundle(')).toBeGreaterThan(i);
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/afterStartLine\(\{ capMs = START_LINE_AGENT_WAIT_MS \} = \{\}\)/);
    expect(START_LINE_AGENT_WAIT_MS).toBeGreaterThan(0);
    expect(START_LINE_AGENT_WAIT_MS).toBeLessThanOrEqual(1500);
    expect(cover).toMatch(/return whenAgentMayBoot\(_landing, \{ capMs \}\);/);
  });

  it('the agent\'s boot hands the JS thread back at its phase edges: App.js gives yieldToUi, the bundle hands it on', () => {
    const app = read('App.js');
    expect(app).toMatch(/import \{ yieldToUi \} from '\.\.\/basis\/src\/v2\/startLine\.js';/);
    const call = app.slice(app.indexOf('await bootAgentBundle('), app.indexOf('await bootAgentBundle(') + 600);
    expect(call).toMatch(/\n\s+yieldToUi,\n/);
    const bundle = read('src/core/agentBundle.js');
    expect(bundle).toMatch(/yieldToUi: opts\.yieldToUi,/);
    // the network (stage 3) after the agent, with the UI first
    expect(bundle.indexOf('if (opts.yieldToUi) await opts.yieldToUi();')).toBeLessThan(bundle.indexOf("bootMark('mesh.start')"));
    const agent = read('../basis/src/core/agent/realAgent.js');
    expect((agent.match(/if \(opts\.yieldToUi\) await opts\.yieldToUi\(\);/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  it('the move\'s tracks are attached from the first frame, the bar\'s top an animated value the landing sets', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/startLineTracks\(\{ \.\.\.at, width: builtFor \}\)/);
    expect(cover).toMatch(/barTopValue\.setValue\(place\.barTop \?\? 0\);/);
    expect(cover).toMatch(/Animated\.add\(along\('y'\), Animated\.multiply\(along\('onBar'\), barTopValue\)\)/);
    // the moment taps pass is marked, so a timing run shows how late a busy thread let it come
    expect(cover).toMatch(/bootMark\('start\.taps'\)/);
  });

  it('every way the start ends lets the agent go: a landing (moved or less motion) decides the gate, the cover gone too', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/if \(next\.at === 'gone'\) _landing\.gone\(\);/);
    expect(cover).toMatch(/if \(!startLinePlays\(\{ reducedMotion \}\)\) \{ setDone\(true\); return; \}/);
  });

  it('no move before the cover\'s box or the less-motion answer: the landing goes through the shared createStartMove', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/move\.current = createStartMove\(/);
    expect(cover).toMatch(/_mover = \(barTop, why\) => move\.current\.land\(barTop, why\);/);
    // the measure hands the box to the move itself, not only through a render (a parked landing plays from there)
    expect(cover).toMatch(/measureInWindow\?\.\(\(x, y, width, height\) => \{\n\s+move\.current\.box\(\{ x, y, width, height \}\);/);
    expect(cover).toMatch(/\.then\(\(r\) => move\.current\.motion\(r\)\)/);
    // the bar's top is converted with the measured box the move was given, never a render's box
    expect(cover).toMatch(/startCoverPlace\(\{ display: Dimensions\.get\('screen'\), window: Dimensions\.get\('window'\), box: measured, barTop \}\)/);
    expect(cover).not.toMatch(/boxRef/);
  });

  it('the tracks stay the same nodes through the move: built for a width frozen when it plays', () => {
    const cover = read('src/rn/StartLineCover.js');
    expect(cover).toMatch(/trackWidth\.current\.frozen = trackWidth\.current\.attached;/);
    expect(cover).toMatch(/const builtFor = trackWidth\.current\.frozen \?\? widthNow;/);
    expect(cover).toMatch(/\}, \[builtFor, progress, barTopValue\]\);/);
  });
});

describe('the bundle\'s first moment is marked apart from the app\'s', () => {
  it('index.js imports src/bootFirst.js before anything else and marks bundle.start before js.start', () => {
    const index = read('index.js');
    const firstImport = index.match(/^import [^\n]+$/m)?.[0];
    expect(firstImport).toBe("import './src/bootFirst.js';");
    expect(index.indexOf("bootMark('bundle.start', {}, bundleStartAt());")).toBeGreaterThan(0);
    expect(index.indexOf("bootMark('bundle.start'")).toBeLessThan(index.indexOf("bootMark('js.start')"));
    expect(read('src/bootFirst.js')).not.toMatch(/^import /m);
  });
});
