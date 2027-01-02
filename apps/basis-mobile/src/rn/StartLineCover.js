/**
 * The phone's start: the logo over the app until the first screen is there, then its line becomes the tab bar's edge,
 * as the shared src/v2/startLine.js says (web twin: web/v2/startScreen.js).
 *
 * App.js puts <StartLineCover /> over the app. The tab frame (CircleLauncherScreen's WithTabBar) calls
 * `landStartLine(barTop)` when its bar is laid out, and the launcher calls `startScreenReady()` once its circles are read
 * through the agent (or the boot failed), or `startScreenBare()` when its first read ran without the agent (the usual
 * start: App.js boots the agent at the landing's decision, `afterStartLine`); with both, the line runs out, sinks onto the
 * bar's top edge and the cover goes.
 * `leaveStartLine()` is for a start whose first screen has no bar (the welcome, the restore or start-over page): the
 * cover goes at once. Either happens once per start; the content is waited for only START_LINE_READY_WAIT_MS after the
 * bar (the shared gate), and a start that says neither loses the cover after START_LINE_WAIT_MS.
 * With "remove animations" set on the phone it does not move. While its paper hides the screen it takes taps (nothing
 * unseen can be pressed); from START_LINE_TAPS_FROM in the move they pass. Paint only.
 *
 * One hand-over: Android's start (the splash, then the window behind the app) draws the logo at START_LOGO_PHONE_DISC
 * on the display's centre, with the status bar see-through (its line cut by the ring, startLogo's mask); the cover's first frame draws the same logo at the same
 * size and centre (the display's, never its measured place: startCoverPlace.js), so nothing moves when it takes over. The move itself is transform and opacity only, so it runs on the native driver and does not wait
 * for the JS thread, which is busiest exactly then (the first tab mounting, the stores opening).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AccessibilityInfo, Dimensions, StyleSheet, View } from 'react-native';
import { START_LINE_AGENT_WAIT_MS, START_LINE_MS, START_LINE_TAPS_FROM, START_LINE_WAIT_MS, START_LOGO_PHONE_DISC, bootMark, createStartLanding, createStartMove, startLinePlays, startLogo, startLineTracks, whenAgentMayBoot } from '@onderling-app/basis';
import { useTheme } from '../screens/v2/themeContext.js';
import { startCoverPlace } from './startCoverPlace.js';

// once per start: the state lives as long as the JS does
let _state = { at: 'logo', barTop: null };
// the floor under a start that says nothing: armed once, at the first cover (App.js mounts the cover again when the
// first screen is known; a new wait then would let the logo stand longer)
let _floor = null;
// THE MOVE STARTS IN THE LANDING'S OWN TURN (the staged start, 2027-01-01): the mounted cover hands in how it starts
// its move (`_mover`); the gate's decision calls it at once, no render and no frame callback between, so a JS thread
// that the agent's boot (stage 2, which starts at this same decision) keeps busy cannot hold the line.
let _mover = null;
// _mover before setState on purpose: the move is started (or parked until the cover is measured) in this turn, before the
// listeners' renders and before the agent, which waits on the same decision
const _landing = createStartLanding((barTop, why) => { _mover?.(barTop, why); setState({ at: 'land', barTop, why }); });
const _listeners = new Set();
function setState(next) {
  if (_state.at !== 'logo') return;
  _state = next;
  if (next.at === 'gone') _landing.gone();
  for (const fn of _listeners) fn(_state);
}

/**
 * Stage 2's start (shared startLine.js whenAgentMayBoot): once the line has started its move (or the start ended
 * without one), one turn later, or after `capMs`, whichever is first. App.js boots the agent on it.
 * @param {{ capMs?: number }} [o]
 */
export function afterStartLine({ capMs = START_LINE_AGENT_WAIT_MS } = {}) {
  return whenAgentMayBoot(_landing, { capMs });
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
  // the bar's top in the cover's points: set at the landing, the move's tracks follow it (startLineTracks' onBar)
  const barTopValue = useRef(new Animated.Value(0)).current;
  const self = useRef(null);
  const alive = useRef(true);
  const pass = useRef(null);
  // the width the move's tracks were built for, frozen once the move plays, so no render swaps its nodes mid-move
  const trackWidth = useRef({ attached: null, frozen: null });
  // THE MOVE PLAYS ONCE, when the landing, the cover's measured box and the less-motion answer are all in (shared
  // createStartMove): a landing before the measure or the answer is parked, never played with a guess
  const move = useRef(null);
  if (move.current === null) {
    move.current = createStartMove(({ barTop, why, box: measured, reducedMotion }) => {
      if (!alive.current) return;
      if (!startLinePlays({ reducedMotion })) { setDone(true); return; }
      const place = startCoverPlace({ display: Dimensions.get('screen'), window: Dimensions.get('window'), box: measured, barTop });
      trackWidth.current.frozen = trackWidth.current.attached;
      barTopValue.setValue(place.barTop ?? 0);
      bootMark('start.land', { why });
      Animated.timing(progress, { toValue: 1, duration: START_LINE_MS, useNativeDriver: true }).start(() => { if (alive.current) setDone(true); });
      // taps reach the screen once the paper fades; the mark shows how late a busy JS thread let this timer run
      pass.current = setTimeout(() => { if (alive.current) { setPassTaps(true); bootMark('start.taps'); } }, START_LINE_MS * START_LINE_TAPS_FROM);
    });
  }

  useEffect(() => {
    _listeners.add(setLocal);
    if (_floor === null) { _floor = setTimeout(leaveStartLine, START_LINE_WAIT_MS); bootMark('start.cover'); }
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.()).catch(() => false).then((r) => move.current.motion(r));
    return () => { _listeners.delete(setLocal); };
  }, []);

  useEffect(() => {
    alive.current = true;
    _mover = (barTop, why) => move.current.land(barTop, why);
    // a cover mounted after the decision (App.js mounts it again when the first screen is known) plays it itself, once
    // its own box and the less-motion answer are in
    if (_state.at === 'land') _mover(_state.barTop, _state.why);
    return () => { alive.current = false; _mover = null; clearTimeout(pass.current); };
  }, []);

  useEffect(() => { if (state.at === 'gone') setDone(true); }, [state]);

  // the cover's own place in the window (for the bar's top only: startCoverPlace.js says why)
  // the measure hands the box to the move itself (a parked landing plays from here), not only through a render
  const onLayout = () => self.current?.measureInWindow?.((x, y, width, height) => {
    move.current.box({ x, y, width, height });
    setBox((b) => (b && b.x === x && b.y === y && b.width === width && b.height === height ? b : { x, y, width, height }));
  });
  // the logo where Android's start drew it: its one size, on the display's centre, in the cover's own points
  const place = startCoverPlace({ display: Dimensions.get('screen'), window: Dimensions.get('window'), box, barTop: state.barTop });
  const at = { width: place.width, height: place.height, disc: START_LOGO_PHONE_DISC, centreX: place.centreX, centreY: place.centreY };
  const { disc, line, mask } = startLogo(at);
  // the line is drawn once, in its place in the logo; the move scales and shifts it (both on the native driver). The
  // tracks are attached from the first frame (at 0 they are the logo as it stands), so the landing only starts them.
  // Kept per screen size, so a render during the move attaches no new nodes.
  const widthNow = Math.round(at.width);
  const builtFor = trackWidth.current.frozen ?? widthNow;
  trackWidth.current.attached = builtFor;
  const { lineMove, inkOpacity, discOpacity, maskOpacity, coverOpacity } = useMemo(() => {
    const tracks = startLineTracks({ ...at, width: builtFor });
    const along = (name) => progress.interpolate({ inputRange: tracks.inputRange, outputRange: tracks[name] });
    return {
      lineMove: [
        { translateX: along('x') },
        { translateY: Animated.add(along('y'), Animated.multiply(along('onBar'), barTopValue)) },
        { scaleX: along('scaleX') },
        { scaleY: along('scaleY') },
      ],
      inkOpacity: along('ink'),   // the ink fades to the bar's hairline colour under it
      discOpacity: along('disc'),
      maskOpacity: along('mask'),   // the logo's line as it shows, cut by the ring; it fades under the line grown out
      coverOpacity: along('cover'),
    };
  }, [builtFor, progress, barTopValue]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (done) return null;
  return (
    <View ref={self} onLayout={onLayout} pointerEvents={passTaps ? 'none' : 'auto'} onStartShouldSetResponder={() => !passTaps} style={StyleSheet.absoluteFill} testID="start-line"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.paper, opacity: coverOpacity }]} />
      <Animated.View style={{ position: 'absolute', left: disc.left, top: disc.top, width: disc.size, height: disc.size, borderRadius: disc.size / 2,
        borderWidth: 1, borderColor: theme.color.line, opacity: discOpacity }} />
      {/* the logo's line as it shows: a band across the ring's inside, clipped to that circle, so its ends follow the ring */}
      <Animated.View style={{ position: 'absolute', left: mask.left, top: mask.top, width: mask.size, height: mask.size, borderRadius: mask.size / 2,
        overflow: 'hidden', opacity: maskOpacity }}>
        <View style={{ position: 'absolute', left: mask.band.left - mask.left, top: mask.band.top - mask.top, width: mask.band.width, height: mask.band.height,
          backgroundColor: theme.color.ink }} />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', left: line.left, top: line.top, width: line.width, height: line.height,
        backgroundColor: theme.color.line, transform: lineMove }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.ink, opacity: inkOpacity }]} />
      </Animated.View>
    </View>
  );
}
