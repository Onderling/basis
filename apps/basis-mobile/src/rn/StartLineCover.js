/**
 * The phone's start: the logo over the app until the first screen is there, then its line becomes the tab bar's edge,
 * as the shared src/v2/startLine.js says (web twin: web/v2/startScreen.js).
 *
 * App.js puts <StartLineCover /> over the app. The tab frame (CircleLauncherScreen's WithTabBar) calls
 * `landStartLine(barTop)` when its bar is laid out, and the launcher calls `startScreenReady()` once its circles are read
 * through the agent (or the boot failed), or `startScreenBare()` when its first read ran without the agent (the usual
 * start: App.js boots the agent after the landing, `afterStartLine`); with both, the line runs out, sinks onto the
 * bar's top edge and the cover goes.
 * `leaveStartLine()` is for a start whose first screen has no bar (the welcome, the restore or start-over page): the
 * cover goes at once. Either happens once per start; the content is waited for only START_LINE_READY_WAIT_MS after the
 * bar (the shared gate), and a start that says neither loses the cover after START_LINE_WAIT_MS.
 * With "remove animations" set on the phone it does not move. While its paper hides the screen it takes taps (nothing
 * unseen can be pressed); from START_LINE_TAPS_FROM in the move they pass. Paint only.
 *
 * One hand-over: Android's start (the splash, then the window behind the app) draws the logo at START_LOGO_PHONE_DISC
 * on the display's centre, with the status bar see-through; the cover's first frame draws the same logo at the same
 * size and centre (the display's, never its measured place: startCoverPlace.js), so nothing moves when it takes over. The move itself is transform and opacity only, so it runs on the native driver and does not wait
 * for the JS thread, which is busiest exactly then (the first tab mounting, the stores opening).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, AccessibilityInfo, Dimensions, StyleSheet, View } from 'react-native';
import { START_LINE_AGENT_WAIT_MS, START_LINE_MS, START_LINE_TAPS_FROM, START_LINE_WAIT_MS, START_LOGO_PHONE_DISC, bootMark, createStartLanding, startLinePlays, startLogo, startLineFrames } from '@onderling-app/basis';
import { useTheme } from '../screens/v2/themeContext.js';
import { startCoverPlace } from './startCoverPlace.js';

// once per start: the state lives as long as the JS does
let _state = { at: 'logo', barTop: null };
// the floor under a start that says nothing: armed once, at the first cover (App.js mounts the cover again when the
// first screen is known; a new wait then would let the logo stand longer)
let _floor = null;
// the landing waits for the bar's top edge and the first screen holding its content (the shared gate, as on the web)
const _landing = createStartLanding((barTop, why) => setState({ at: 'land', barTop, why }));
const _listeners = new Set();
function setState(next) {
  if (_state.at !== 'logo') return;
  _state = next;
  if (next.at === 'gone') settle();
  for (const fn of _listeners) fn(_state);
}

// THE LANDING BEFORE THE AGENT (2027-01-01): the agent's boot holds the JS thread for seconds (one stretch of ~370 ms on
// the Fairphone), and the cover's frame callbacks before the move wait for that thread; booted at the same time, the
// agent kept the logo standing ~0.7 s after the launcher had its screen. So App.js boots the agent once the move has
// started (the move runs on the native driver, the JS may go busy then), the cover is gone, or at most
// START_LINE_AGENT_WAIT_MS (shared startLine.js) after it asks: a start that never lands (a path nobody foresaw) delays the agent no longer.
let _settle = null;
const _settled = new Promise((resolve) => { _settle = resolve; });
function settle() { _settle?.(); _settle = null; }
/**
 * Resolves once the start's line has started its move (or the cover is gone), plus one frame so the move's first
 * frame is drawn, or after `capMs`, whichever is first.
 * @param {{ capMs?: number }} [o]
 */
export function afterStartLine({ capMs = START_LINE_AGENT_WAIT_MS } = {}) {
  let cap = null;
  return Promise.race([
    _settled.then(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))),
    new Promise((r) => { cap = setTimeout(r, capMs); }),
  ]).then(() => { clearTimeout(cap); });
}

/** The first screen with the bar is laid out: `barTop` is its top edge, in points from the window's top. */
export function landStartLine(barTop) {
  if (typeof barTop === 'number' && barTop > 0) _landing.bar(barTop);
}
/**
 * The first screen has its content (the circles read through the agent), or the boot failed and it never will. The
 * logo waits for it a moment after the bar is laid out (START_LINE_READY_WAIT_MS, the shared gate), not for the
 * agent's whole boot: then the line lands on the screen as it is, and the content comes in on it.
 */
export function startScreenReady() {
  _landing.ready();
}
/**
 * The first screen was read WITHOUT the agent (it is not up yet): what it shows is what it shows until the agent is,
 * so the line lands on it as it is, with no wait (the shared gate's `bare`).
 */
export function startScreenBare() {
  _landing.bare();
}
/** The first screen is not one that stands on the bar: the cover goes at once. */
export function leaveStartLine() {
  setState({ at: 'gone', barTop: null });
}

export function StartLineCover() {
  const theme = useTheme();
  const [state, setLocal] = useState(_state);
  const [box, setBox] = useState(null);   // the cover's own place in the window
  const [done, setDone] = useState(_state.at === 'gone');
  // taps are the cover's while its paper hides the screen; from START_LINE_TAPS_FROM in the move they reach the screen
  const [passTaps, setPassTaps] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const self = useRef(null);

  useEffect(() => {
    _listeners.add(setLocal);
    if (_floor === null) { _floor = setTimeout(leaveStartLine, START_LINE_WAIT_MS); bootMark('start.cover'); }
    return () => { _listeners.delete(setLocal); };
  }, []);

  useEffect(() => {
    if (state.at === 'gone') { setDone(true); settle(); return undefined; }
    if (state.at !== 'land' || !box) return undefined;
    let alive = true;
    let pass = null;
    let raf = null;
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.()).catch(() => false).then((reducedMotion) => {
      if (!alive) return;
      if (!startLinePlays({ reducedMotion: !!reducedMotion })) { setDone(true); settle(); return; }
      // two frames first: a frame callback comes only once the UI thread has drawn, so a long first render of the screen
      // below ends before the line starts, never inside its move
      raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => {
        if (!alive) return;
        bootMark('start.land', { why: state.why });
        Animated.timing(progress, { toValue: 1, duration: START_LINE_MS, useNativeDriver: true }).start(() => { if (alive) setDone(true); });
        settle();
        pass = setTimeout(() => { if (alive) setPassTaps(true); }, START_LINE_MS * START_LINE_TAPS_FROM);
      }); });
    });
    return () => { alive = false; clearTimeout(pass); if (raf !== null) cancelAnimationFrame(raf); };
  }, [state, box, progress]);

  if (done) return null;
  // the cover's own place in the window (for the bar's top only: startCoverPlace.js says why)
  const onLayout = () => self.current?.measureInWindow?.((x, y, width, height) => setBox((b) => (
    b && b.x === x && b.y === y && b.width === width && b.height === height ? b : { x, y, width, height })));
  // the logo where Android's start drew it: its one size, on the display's centre, in the cover's own points
  const place = startCoverPlace({ display: Dimensions.get('screen'), window: Dimensions.get('window'), box, barTop: state.barTop });
  const at = { width: place.width, height: place.height, disc: START_LOGO_PHONE_DISC, centreX: place.centreX, centreY: place.centreY };
  const { disc, line } = startLogo(at);
  // the line is drawn once, in its place in the logo; the move scales and shifts it (both on the native driver)
  let lineMove = [];
  let inkOpacity = 1;
  let discOpacity = 1;
  let coverOpacity = 1;
  if (state.at === 'land' && box) {
    const frames = startLineFrames({ ...at, barTop: place.barTop });
    const inputRange = frames.map((f) => f.at);
    const along = (pick) => progress.interpolate({ inputRange, outputRange: frames.map(pick) });
    const mid = (b) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
    lineMove = [
      { translateX: along((f) => mid(f.line).x - mid(line).x) },
      { translateY: along((f) => mid(f.line).y - mid(line).y) },
      { scaleX: along((f) => f.line.width / line.width) },
      { scaleY: along((f) => f.line.height / line.height) },
    ];
    inkOpacity = along((f) => (f.tone === 'ink' ? 1 : 0));   // the ink fades to the bar's hairline colour under it
    discOpacity = along((f) => f.disc);
    coverOpacity = along((f) => f.cover);
  }
  return (
    <View ref={self} onLayout={onLayout} pointerEvents={passTaps ? 'none' : 'auto'} onStartShouldSetResponder={() => !passTaps} style={StyleSheet.absoluteFill} testID="start-line"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.paper, opacity: coverOpacity }]} />
      <Animated.View style={{ position: 'absolute', left: disc.left, top: disc.top, width: disc.size, height: disc.size, borderRadius: disc.size / 2,
        borderWidth: 1, borderColor: theme.color.line, opacity: discOpacity }} />
      <Animated.View style={{ position: 'absolute', left: line.left, top: line.top, width: line.width, height: line.height,
        backgroundColor: theme.color.line, transform: lineMove }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.ink, opacity: inkOpacity }]} />
      </Animated.View>
    </View>
  );
}
