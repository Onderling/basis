/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY: steps 5 and 6 (the whole story is in
 * test/support/memberBehind.js).
 *
 * The file was made AFTER the retire Cas missed: its rows show the epoch above the one Cas admits, and the search asks
 * the epochs below it too. When Cas missed three, the second round asks every epoch below the rows, down to the first;
 * that case with fourteen places on the relay is in restoreSeekBehindSplitSearch.relay.test.js.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { until } from './support/pairRealAgents.js';
import { memberBehind, casMissedThree } from './support/memberBehind.js';

describe('a retire after a restore, with a member who missed the last re-key', () => {
  const { world, cleanup } = memberBehind();
  afterEach(cleanup);

  it('the file was made after the retire Cas missed, Cas alone in a circle with this person: the first press finds Cas below it', async () => {
    const { cas, withCas, older, lost, liveAt, admits, casHears, press, stands } = await world({ fileEpoch: 3, together: false, fileAfter: true });
    cas._routerRef.fn = casHears;
    const r = await press();
    const now = stands();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(now.epoch).toBe(lost.epoch + 1);
    expect(await admits(cas, withCas, now.addresses[1]), 'Cas, one retire behind, never admitted the new phone').toBe(true);
    expect(await until(async () => ((await liveAt(cas, withCas)).includes(older) ? null : true), { timeout: 30_000, step: 250 }), 'the address Cas was left at stays admitted').toBe(true);
  }, 400_000);

  it('Cas missed THREE retires before the file was made: the search still reaches every epoch below the rows, and the first press puts the lost phone out', () => casMissedThree(world), 600_000);
});
