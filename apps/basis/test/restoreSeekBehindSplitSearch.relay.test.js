/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY: step 6 where the relay has few places left (the
 * whole story is in test/support/memberBehind.js).
 *
 * Cas missed three retires before the file was made; the connection has places for fourteen addresses, so the search's
 * second round is split, and must still reach every epoch below the rows.
 */
import { describe, it, afterEach, vi } from 'vitest';
import { memberBehind, casMissedThree } from './support/memberBehind.js';

// how many addresses the connection has places for, where a case says so (null: what the relay leaves)
const places = vi.hoisted(() => ({ room: null }));
vi.mock('../src/core/agent/otherEpochs.js', async (original) => {
  const real = await original();
  return { ...real, createOtherEpochs: (a) => { const o = real.createOtherEpochs(a); return { ...o, room: (...c) => places.room ?? o.room(...c) }; } };
});

describe('a retire after a restore, with a member who missed the last re-key', () => {
  const { world, cleanup } = memberBehind();
  afterEach(async () => { await cleanup(); places.room = null; });

  it('Cas missed THREE retires before the file was made: the search still reaches every epoch below the rows, and the first press puts the lost phone out, also when the relay has fourteen places and splits the search', () => {
    places.room = 14;
    return casMissedThree(world);
  }, 900_000);   // ~580 s alone (2026-12-31): the lost phone's three retires with Cas away take ~375 s, and no test option shortens them

});
