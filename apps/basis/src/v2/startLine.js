/**
 * The start of the app: the logo's line becomes the ground (start screen B, chosen 2026-12-24).
 *
 * Between pressing the icon and the first screen a person sees the logo: a disc with the line low in it. When the
 * first screen with the tab bar is ready, the disc lets go, its line runs out to both edges and sinks to where the bar
 * begins, thinning to the bar's own hairline; the cover over the screen goes, and the first screen stands on it. Half
 * a second, once per start. With the device set to reduce motion it does not move: the logo goes and the screen is
 * there.
 *
 * Both shells paint it from what this file says (the web with the Web Animations API, the phone with Animated), so the
 * two starts are one start by construction. A shell measures the screen and the bar's top; everything else is here.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long the move takes, start to end. */
export const START_LINE_MS = param({ key: 'display.startLineMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 500 });
/**
 * How long the logo waits for the first screen with the bar, at most. A start that paints another screen first (the
 * lock, the first open, the start-over page) lets the logo go there itself; this is only the floor under a start that
 * says nothing.
 */
export const START_LINE_WAIT_MS = param({ key: 'display.startLineWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 6000 });
/**
 * How long the logo waits, once the first screen with the bar is laid out, for that screen's content (the first circle
 * read through the agent). The read waits for the agent's whole boot, about 2 s on the Fairphone (2027-01-01: the logo
 * stood 5.3 s in all), so the line lands on the screen as it is by then and the content comes in on it.
 */
export const START_LINE_READY_WAIT_MS = param({ key: 'display.startLineReadyWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 300 });

/**
 * How long a shell that boots its agent after the landing (the phone: its first screen is read without the agent, and
 * the agent's boot holds the JS thread the cover's frames need) waits for the move to start, at most. A start that
 * never lands (a path nobody foresaw) delays the agent no longer than this.
 */
export const START_LINE_AGENT_WAIT_MS = param({ key: 'display.startLineAgentWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1000 });

/**
 * From where in the move taps reach the screen (0 to 1). Until then the paper hides the screen, so a tap would land on
 * something the person cannot see (a Remove, a Leave): the cover takes it. From here the paper fades and the screen
 * shows, so taps pass. A cover that never moves (less motion, a screen without the bar, the wait's floor) is gone at
 * once and takes nothing.
 */
export const START_LINE_TAPS_FROM = 0.8;

/** The logo's proportions (its 72-point drawing): the line's top and height, and the chord it makes in the disc. */
const LINE_TOP = 48 / 72;
const LINE_HEIGHT = 6 / 72;
const LINE_CHORD = 0.9;   // the line's width inside the disc, of the disc's width
/** The disc's diameter on a screen, of the screen's shorter side, and its bounds in points. */
const DISC_OF_SIDE = 0.28;
const DISC_MIN = 72;
const DISC_MAX = 120;
/**
 * The phone's logo has one size, in points: the one Android's own start draws before the app runs (the splash icon,
 * android res drawable/start_logo.xml, and the window behind the app). The cover's first frame takes this size and the
 * screen's centre, so the hand-over from Android's start to the app's does not move; the phone test pins the drawing
 * to these numbers.
 */
export const START_LOGO_PHONE_DISC = 108;

/**
 * WHEN the line lands, the same on every shell: once the tab bar is laid out AND the first screen has its content (the
 * first circle read through the agent, kept or failed), or START_LINE_READY_WAIT_MS after the bar, whichever is first.
 * The content is waited for a moment so the line moves over a screen already drawn; not for the agent's whole boot,
 * which would keep the logo standing for seconds. A shell tells the gate both (`bar` with what its landing needs, the
 * bar's top or the bar itself; `ready`) and the gate calls `land` once, with the last bar it was told and why it
 * landed ('read', 'bare' or 'wait'). A start whose first screen has no bar never lands: the shell lets the logo go
 * itself.
 *
 * `bare` is a first screen read WITHOUT the agent (the phone draws its launcher before the agent is up): what it shows
 * is what it will show until the agent's boot ends, so there is nothing to wait for and the line lands on it at once
 * (2027-01-01: the 300 ms wait stood in every phone start, since the phone's first read never has the agent).
 * @param {(bar: any, why: 'read' | 'bare' | 'wait') => void} land
 * @param {{ readyWaitMs?: number, setTimeout?: Function }} [o]
 */
export function createStartLanding(land, { readyWaitMs = START_LINE_READY_WAIT_MS, setTimeout: st = globalThis.setTimeout } = {}) {
  let bar = null;
  let why = null;   // set once the screen may be landed on: 'read', 'bare', or 'wait' (the wait after the bar ran out)
  let done = false;
  let waiting = false;
  const go = () => {
    if (done || bar === null || why === null) return;
    done = true;
    land(bar, why);
  };
  const say = (w) => { if (why === null) why = w; go(); };
  return {
    bar(b) {
      if (b === null || b === undefined) return;
      bar = b;
      if (!waiting && !done) { waiting = true; st(() => say('wait'), readyWaitMs); }
      go();
    },
    ready() { say('read'); },
    bare() { say('bare'); },
  };
}

/** Does the start move? Not when the device asks for less motion. */
export function startLinePlays({ reducedMotion = false } = {}) {
  return !reducedMotion;
}

/**
 * Where the logo stands on a screen of this size: the disc and its line, in points from the screen's top left.
 * By default the disc follows the screen's shorter side and stands in its middle; a shell whose start already drew the
 * logo at a fixed size and place (the phone: START_LOGO_PHONE_DISC, on the whole display's centre) passes `disc` and
 * the centre, in the same points.
 * @param {{ width: number, height: number, disc?: number, centreX?: number, centreY?: number }} screen
 */
export function startLogo({ width, height, disc: fixed, centreX = width / 2, centreY = height / 2 }) {
  const d = fixed ?? Math.round(Math.min(DISC_MAX, Math.max(DISC_MIN, Math.min(width, height) * DISC_OF_SIDE)));
  const disc = { left: centreX - d / 2, top: centreY - d / 2, size: d };
  const lineWidth = d * LINE_CHORD;
  const line = { left: centreX - lineWidth / 2, top: disc.top + d * LINE_TOP, width: lineWidth, height: Math.max(2, d * LINE_HEIGHT) };
  return { disc, line };
}

/**
 * The move, as keyframes a shell plays over START_LINE_MS. `at` runs from 0 to 1; each frame holds the line's box,
 * its tone (the text's colour, then on the ground the bar's own hairline colour), the disc's opacity and the cover's
 * opacity (the paper over the first screen). Between frames a shell eases.
 * @param {{ width: number, height: number, barTop: number, disc?: number, centreX?: number, centreY?: number }} screen
 *   barTop: the tab bar's top edge, in points; disc and the centre as startLogo takes them
 */
export function startLineFrames({ width, height, barTop, disc, centreX, centreY }) {
  const { line } = startLogo({ width, height, disc, centreX, centreY });
  const out = { left: 0, top: line.top, width, height: line.height };
  const ground = { left: 0, top: barTop, width, height: 1 };
  return [
    { at: 0, line: { ...line }, tone: 'ink', disc: 1, cover: 1 },
    { at: 0.2, line: { ...line }, tone: 'ink', disc: 0, cover: 1 },
    { at: 0.45, line: out, tone: 'ink', disc: 0, cover: 1 },
    { at: START_LINE_TAPS_FROM, line: ground, tone: 'ink', disc: 0, cover: 0.6 },
    { at: 1, line: { ...ground }, tone: 'line', disc: 0, cover: 0 },
  ];
}
