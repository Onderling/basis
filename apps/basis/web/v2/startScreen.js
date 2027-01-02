/**
 * The web's start: paints the logo cover that index.html puts on the page, and moves it as src/v2/startLine.js says.
 *
 * The cover (#start-line) is in the page itself, so it shows from the first paint, before any module runs. The app
 * calls `landStartLine(bar)` when the first screen with the tab bar is painted, and `startScreenReady()` once its first
 * circle read through the agent is done (kept or failed); with both, or START_LINE_READY_WAIT_MS after the bar (the
 * shared gate, createStartLanding, as on the phone), the line runs out, sinks onto the bar's top edge and the cover goes. `leaveStartLine()` is for a start whose first screen has no bar (the lock, the first
 * open, the start-over page): the cover goes at once. Either happens once; a start that says neither loses the cover
 * after START_LINE_WAIT_MS. Paint only: what moves where, and when it does not move, is the shared file's.
 */
import { START_LINE_MS, START_LINE_TAPS_FROM, START_LINE_WAIT_MS, createStartLanding, startLinePlays, startLogo, startLineFrames } from '../../src/v2/startLine.js';

let _done = false;
/** The shared frames' tones, as this shell's colour tokens. */
const TONE = { ink: 'var(--ink)', line: 'var(--line)' };
const cover = () => (typeof document === 'undefined' ? null : document.getElementById('start-line'));

function remove() {
  _done = true;
  cover()?.remove();
}

/** The cover goes at once: the first screen is not one that stands on the bar. */
export function leaveStartLine() {
  if (_done) return;
  remove();
}

/** The first screen with the bar is painted: the line becomes the bar's edge (once the first read is done too). */
export function landStartLine(bar) {
  if (_done) return;
  _landing.bar(bar ?? null);
}

/** The first screen has its content (the first circle read through the agent, kept or failed). */
export function startScreenReady() {
  if (_done) return;
  _landing.ready();
}

const _landing = createStartLanding(play);

/** The move itself: the line becomes the bar's edge, then the cover goes. */
function play(bar) {
  if (_done) return;
  const el = cover();
  if (!el) { _done = true; return; }
  _done = true;
  const reducedMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const line = el.querySelector('.start-line__line');
  const disc = el.querySelector('.start-line__disc');
  const mask = el.querySelector('.start-line__mask');
  const paperEl = el.querySelector('.start-line__paper');
  const barTop = bar?.getBoundingClientRect?.().top;
  if (!startLinePlays({ reducedMotion }) || !line || !disc || !mask || !paperEl || typeof line.animate !== 'function' || !(barTop > 0)) {
    el.remove();
    return;
  }
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const frames = startLineFrames({ ...screen, barTop });
  // the line stands in the logo's box (circle.css places it there before any script): its frames are in screen points
  const { disc: box } = startLogo(screen);
  const timing = { duration: START_LINE_MS, easing: 'ease-in-out', fill: 'forwards' };
  const px = (n) => `${n}px`;
  // the line is placed by left/top/width/height from here on, not by the stylesheet's percentages
  line.animate(frames.map((f) => ({ offset: f.at, left: px(f.line.left - box.left), top: px(f.line.top - box.top), width: px(f.line.width), height: px(f.line.height), backgroundColor: TONE[f.tone] })), timing);
  disc.animate(frames.map((f) => ({ offset: f.at, opacity: f.disc })), timing);
  // the logo's line as it shows, cut by the ring: it fades under the moving line once that has grown out of the circle
  mask.animate(frames.map((f) => ({ offset: f.at, opacity: f.mask })), timing);
  // the cover takes taps while the paper hides the screen; once it fades, taps reach the screen the person now sees
  setTimeout(() => { el.style.pointerEvents = 'none'; }, START_LINE_MS * START_LINE_TAPS_FROM);
  const paper = paperEl.animate(frames.map((f) => ({ offset: f.at, opacity: f.cover })), timing);
  paper.finished.then(() => el.remove(), () => el.remove());
}

/** The floor under a start that never says which screen came first. */
export function armStartLine() {
  if (_done || !cover()) return;
  setTimeout(leaveStartLine, START_LINE_WAIT_MS);
}
