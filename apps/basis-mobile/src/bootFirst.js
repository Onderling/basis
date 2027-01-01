/**
 * The first thing the JS bundle runs: the moment its evaluation began, so a start's time splits in three (2027-01-01):
 * Android's own (from the tap to here), the bundle's evaluation (here to `js.start`, the whole static import graph of
 * App.js), and the app's (from `js.start` on). Imported first in index.js, as a bare import so Metro keeps it in its
 * place; it imports nothing and touches no crypto, so it may stand before the polyfills. index.js writes the mark
 * (`boot/bundle.start`) once the logger can reach logcat.
 */
const at = Date.now();

/** When the bundle's evaluation began (ms since the epoch, the clock bootMark reads). */
export function bundleStartAt() {
  return at;
}
