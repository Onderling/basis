/**
 * A box started at a time the test chooses, for tests only: `node --import <this file> bin/device-runner.mjs`. The box
 * takes no clock of its own (its ticks read `Date`), so a test that wants a reminder at 08:00 or the Sunday overview
 * at 18:00 moves the process's `Date` instead of the product.
 *
 * The time is read from the file named by `ONDERLING_TEST_CLOCK_FILE` (one ISO time): the box's clock reads that time
 * when the file is written, and runs on from there at the normal pace. The test writes the file again to move the
 * clock (forward only, as real time goes); setup first, then the jump, so no boot has to fit before a moment.
 * Without the variable this file changes nothing.
 */
import { readFileSync, watchFile } from 'node:fs';

const file = process.env.ONDERLING_TEST_CLOCK_FILE;
if (file) {
  const RealDate = Date;
  let shift = 0;
  const read = () => {
    let at = NaN;
    try { at = RealDate.parse(readFileSync(file, 'utf8').trim()); } catch { /* not written yet: real time */ }
    if (Number.isFinite(at)) shift = at - RealDate.now();
  };
  read();
  watchFile(file, { interval: 100, persistent: false }, read);
  class ShiftedDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + shift); else super(...a); }
    static now() { return RealDate.now() + shift; }
  }
  globalThis.Date = ShiftedDate;
}
