/**
 * Where the start cover (StartLineCover.js) draws the logo and lands the line, in the cover's own points. Paint only.
 *
 * The cover lies over the app's root, and the app draws under the status bar from its first frame (MainActivity's
 * setStatusBarTranslucency), so the cover's top left is the display's: the logo stands on the display's centre, where
 * Android's start (the splash, then the window behind the app) drew it. The cover's measured place is NOT used for
 * that: React Native's measureInWindow on Android subtracts the visible window frame's top, the status bar, so it
 * answers y = -(status bar) for a view that starts at the display's top. Taken as the cover's place, it moved the logo
 * down by the status bar's height (81 px on the Fairphone, 2027-01-01). It is good for one thing: a difference with
 * another measureInWindow, the bar's top, which both answer from the same origin.
 * @param {{ display: { width: number, height: number }, window: { width: number, height: number },
 *   box: { x: number, y: number, width: number, height: number } | null, barTop?: number | null }} o
 *   display: Dimensions.get('screen'); window: Dimensions.get('window'); box: the cover's measureInWindow, or null
 *   while unmeasured; barTop: the bar's top from measureInWindow
 * @returns {{ width: number, height: number, centreX: number, centreY: number, barTop: number | null }}
 */
export function startCoverPlace({ display, window, box, barTop = null }) {
  const size = box ?? window;
  return {
    width: size.width,
    height: size.height,
    centreX: display.width / 2,
    centreY: display.height / 2,
    barTop: barTop === null || barTop === undefined ? null : barTop - (box?.y ?? 0),
  };
}
