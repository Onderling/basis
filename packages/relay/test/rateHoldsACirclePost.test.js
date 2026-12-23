// THE BURST HOLDS ONE POST TO A WHOLE CIRCLE (ledger L1717, Fable 2026-12-22: keep 30/s, burst 60). A device sends one
// copy per member for a circle post, all at once; a burst below the circle's size makes the post's tail wait for the
// rate (and a refused frame shows as "not sent yet"). No member cap is declared for a circle today; the largest the
// relay was measured with is the 30-member post (scripts/load.mjs, README "What one relay carries"). Pinned here:
// the default burst carries that post whole, and the rate refills a second one within two seconds.
import { describe, it, expect } from 'vitest';
import { RELAY_MSG_RATE } from '../src/server.js';

const LARGEST_MEASURED_CIRCLE = 30;

describe('the relay message rate against a circle post', () => {
  it('the burst holds one post to the largest measured circle', () => {
    expect(RELAY_MSG_RATE.burst).toBeGreaterThanOrEqual(LARGEST_MEASURED_CIRCLE);
  });
  it('the sustained rate refills a whole post within two seconds', () => {
    expect(RELAY_MSG_RATE.perSec * 2).toBeGreaterThanOrEqual(LARGEST_MEASURED_CIRCLE);
  });
});
