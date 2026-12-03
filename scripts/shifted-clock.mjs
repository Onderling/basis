/**
 * A DATED TEST EXPIRES: a test that writes down a moment ("17 November, 11:00") and then asks the real clock about it
 * passes until that moment is behind us, and from then on stops every merge. It happened twice.
 *
 * Preloaded into a node process (`NODE_OPTIONS="--import <this file>"`) with `CLOCK_SHIFT_DAYS=<n>`, the clock reads
 * n days ahead: `Date.now()` and `new Date()` answer the shifted time, timers run as they always do. A test that would
 * expire within n days fails NOW, while the person who wrote it still remembers it. Without the variable this file
 * does nothing.
 *
 * A PRELOAD, not a test setup file, on purpose: a suite that starts the box as a child process needs the child on the
 * same clock, or the two sit a month apart and every token between them is refused (the first try did exactly that:
 * twenty reds, none of them a dated test). NODE_OPTIONS reaches every node process the run starts.
 *
 *   CLOCK_SHIFT_DAYS=30 NODE_OPTIONS="--import $PWD/scripts/shifted-clock.mjs" npm test --prefix apps/basis
 *
 * CI runs exactly that once a day and after each merge (`.github/workflows/dated-tests.yml`).
 *
 * Only the clock's READING moves; a `new Date(<a moment>)` is the moment asked for, and a test that injects its own
 * `now` is untouched (which is the way to write a dated test).
 */
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const days = Number(process.env.CLOCK_SHIFT_DAYS);

if (Number.isFinite(days) && days !== 0) {
  // A CHILD GIVEN ITS OWN ENVIRONMENT STILL GETS THE CLOCK. The walks start the box with a hand-written `env` (PATH,
  // HOME, the relay), which drops NODE_OPTIONS: the box then reads the real clock, a month behind the test that
  // started it. So a child started with an explicit `env` has the two clock variables added to it.
  const carry = { CLOCK_SHIFT_DAYS: process.env.CLOCK_SHIFT_DAYS, NODE_OPTIONS: process.env.NODE_OPTIONS ?? '' };
  const withClock = (options) => (options && typeof options === 'object' && options.env && options.env.CLOCK_SHIFT_DAYS === undefined
    ? { ...options, env: { ...options.env, CLOCK_SHIFT_DAYS: carry.CLOCK_SHIFT_DAYS, NODE_OPTIONS: [options.env.NODE_OPTIONS, carry.NODE_OPTIONS].filter(Boolean).join(' ') } }
    : options);
  for (const name of ['spawn', 'spawnSync', 'fork', 'execFile', 'execFileSync']) {
    const real = childProcess[name];
    childProcess[name] = function clockCarrying(file, args, options, ...rest) {
      // (file, options) and (file, args, options) are both allowed
      if (args && typeof args === 'object' && !Array.isArray(args)) return real.call(this, file, withClock(args), options, ...rest);
      return real.call(this, file, args, withClock(options), ...rest);
    };
  }
  syncBuiltinESMExports();

  const RealDate = Date;
  const shiftMs = Math.round(days * 24 * 60 * 60 * 1000);
  class ShiftedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + shiftMs);
      else super(...args);
    }

    static now() { return RealDate.now() + shiftMs; }
  }
  // `Date()` called without `new` gives a string of the current time; keep that true of the shifted clock
  const Shifted = new Proxy(ShiftedDate, { apply: () => new ShiftedDate().toString() });
  globalThis.Date = Shifted;
}
