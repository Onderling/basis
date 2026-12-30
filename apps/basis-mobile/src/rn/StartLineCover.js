/**
 * The phone's start: the logo over the app until the first screen is there, then its line becomes the tab bar's edge,
 * as the shared src/v2/startLine.js says (web twin: web/v2/startScreen.js).
 *
 * App.js puts <StartLineCover /> over the app. The tab frame (CircleLauncherScreen's WithTabBar) calls
 * `landStartLine(barTop)` when its bar is laid out: the line runs out, sinks onto the bar's top edge and the cover goes.
 * `leaveStartLine()` is for a start whose first screen has no bar (the welcome, the restore or start-over page): the
 * cover goes at once. Either happens once per start; a start that says neither loses the cover after START_LINE_WAIT_MS.
 * With "remove animations" set on the phone it does not move. While its paper hides the screen it takes taps (nothing
 * unseen can be pressed); from START_LINE_TAPS_FROM in the move they pass. Paint only.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, AccessibilityInfo, StyleSheet, View } from 'react-native';
import { START_LINE_MS, START_LINE_TAPS_FROM, START_LINE_WAIT_MS, startLinePlays, startLogo, startLineFrames } from '@onderling-app/basis';
import { useTheme } from '../screens/v2/themeContext.js';

// once per start: the state lives as long as the JS does
let _state = { at: 'logo', barTop: null };
const _listeners = new Set();
function setState(next) {
  if (_state.at !== 'logo') return;
  _state = next;
  for (const fn of _listeners) fn(_state);
}

/** The first screen with the bar is laid out: `barTop` is its top edge, in points from the window's top. */
export function landStartLine(barTop) {
  if (typeof barTop === 'number' && barTop > 0) setState({ at: 'land', barTop });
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
    const floor = setTimeout(leaveStartLine, START_LINE_WAIT_MS);
    return () => { _listeners.delete(setLocal); clearTimeout(floor); };
  }, []);

  useEffect(() => {
    if (state.at === 'gone') { setDone(true); return undefined; }
    if (state.at !== 'land' || !box) return undefined;
    let alive = true;
    let pass = null;
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.()).catch(() => false).then((reducedMotion) => {
      if (!alive) return;
      if (!startLinePlays({ reducedMotion: !!reducedMotion })) { setDone(true); return; }
      Animated.timing(progress, { toValue: 1, duration: START_LINE_MS, useNativeDriver: false }).start(() => { if (alive) setDone(true); });
      pass = setTimeout(() => { if (alive) setPassTaps(true); }, START_LINE_MS * START_LINE_TAPS_FROM);
    });
    return () => { alive = false; clearTimeout(pass); };
  }, [state, box, progress]);

  if (done) return null;
  const onLayout = () => self.current?.measureInWindow?.((x, y, width, height) => setBox({ y, width, height }));
  const screen = box ?? { y: 0, width: 0, height: 0 };
  const { disc, line } = startLogo(screen);
  let lineStyle = { left: line.left, top: line.top, width: line.width, height: line.height, backgroundColor: theme.color.ink };
  let discOpacity = 1;
  let coverOpacity = 1;
  if (state.at === 'land' && box) {
    const frames = startLineFrames({ width: screen.width, height: screen.height, barTop: state.barTop - screen.y });
    const inputRange = frames.map((f) => f.at);
    const along = (pick) => progress.interpolate({ inputRange, outputRange: frames.map(pick) });
    const tone = { ink: theme.color.ink, line: theme.color.line };
    lineStyle = {
      left: along((f) => f.line.left), top: along((f) => f.line.top), width: along((f) => f.line.width), height: along((f) => f.line.height),
      backgroundColor: along((f) => tone[f.tone]),
    };
    discOpacity = along((f) => f.disc);
    coverOpacity = along((f) => f.cover);
  }
  return (
    <View ref={self} onLayout={onLayout} pointerEvents={passTaps ? 'none' : 'auto'} onStartShouldSetResponder={() => !passTaps} style={StyleSheet.absoluteFill} testID="start-line"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {box ? (
        <>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.paper, opacity: coverOpacity }]} />
          <Animated.View style={{ position: 'absolute', left: disc.left, top: disc.top, width: disc.size, height: disc.size, borderRadius: disc.size / 2,
            borderWidth: 1, borderColor: theme.color.line, opacity: discOpacity }} />
          <Animated.View style={[{ position: 'absolute' }, lineStyle]} />
        </>
      ) : <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.paper }]} />}
    </View>
  );
}
