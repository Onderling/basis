/**
 * The own store says so when it cannot be kept: when the device's durable medium fails to build, the session keeps the
 * person's own rows (a circle's invite code, own lists, appointments) in memory only, and the next start has lost them.
 * Before, that fallback was silent: two phones answered a redeem with "no code for this circle on this device" and no
 * log could say whether the code had ever reached the phone's storage. Now one warning names the cause.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { lazyOwnStore } from '../src/v2/ownDevicesStore.js';

// A medium whose BUILD fails (the adapter refuses the descriptor). A read that fails after the build is not this path:
// the snapshot gate answers it ("not readable", every save refused).
const unbuildable = { path: 'own-devices.json', dbName: 'own-devices' };

describe('the own store, when its medium fails', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('still works for this session, and warns once that its rows are in memory only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = lazyOwnStore(unbuildable);
    const store = await own();
    expect(store, 'the session has no own store').toBeTruthy();
    const said = warn.mock.calls.map((c) => c.join(' ')).filter((l) => l.includes('[own-store]'));
    expect(said, `warnings: ${JSON.stringify(warn.mock.calls)}`).toHaveLength(1);
    expect(said[0]).toMatch(/memory only/);
  });
});
