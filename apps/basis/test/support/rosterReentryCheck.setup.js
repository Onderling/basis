/**
 * A ROSTER READ ASKED FROM INSIDE ITS OWN RUN FAILS THE TEST THAT CAUSED IT (the roster window, src/v2/rosterReadCache.js).
 * A check reached from within the roster read that reads the roster again is handed the read that is asking, and waits on
 * itself: every later roster read on that device hangs. Where the host can say which run a call is inside (node: the box,
 * every node the test harness boots), the window refuses such a read at once. Recorded as well as refused, because the
 * checks that reach it swallow their own errors (a refused binding is a quiet `false`), and the test would pass.
 *
 * The phone and the web cannot refuse it (no async context there); they run the same shared code, so every path a test
 * reaches is held to it here. No shell sets the check (pinned in test/v2/rosterReadCache.test.js).
 */
import { afterEach, expect } from 'vitest';
import { setRosterReentryCheck } from '../../src/v2/rosterReadCache.js';

const refused = [];
setRosterReentryCheck((key) => { refused.push(key); });

afterEach(() => {
  const seen = refused.splice(0);
  expect(seen, 'a roster read asked from inside its own run (a check reached from the roster read reads the roster again)').toEqual([]);
});
