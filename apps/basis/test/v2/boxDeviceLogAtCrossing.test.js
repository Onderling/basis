// @reads-source: this test reads the declaration storageRegister.data-break.json as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A BOX THAT CROSSES THE DECLARED STORAGE RENAME DROPS THE DEVICE LOG IT CANNOT OPEN, ONCE, AND PERSISTS AGAIN.
 *
 * Every storage name moved under `basis.` with no migration (`storageRegister.data-break.json`). Web and the phone open
 * a store under a NEW name and start empty. The box keeps its device log in the same folder, and the store's name is
 * sealed inside each row, so a v0.1.87 box's log (sealed as `cc-device-log`) does not open on the new build, and by
 * design is not written over (a wrong key or a failing read must never wipe a record). The log then ran in memory
 * and was lost at every restart (the box rehearsal, 2026-12-28).
 *
 * Now the declaration names the old name, and a row of THIS store sealed under that old name, opened with this
 * device's own key, is dropped once, said once. Anything else that will not open is kept, as before.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { groupKeyStrategy } from '@onderling/pod-client';
import { createSealingBackend } from '@onderling/pseudo-pod';
import { setShellContentSeal } from '../../src/v2/localStoreSeal.js';
import { boxDeviceLogIo, fileStorageBackend } from '../../src/v2/boxStorage.js';
import { backendSnapshotIo, wireEventLogPersistence } from '../../src/v2/eventLogPersistence.js';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const KEY = Buffer.from(new Uint8Array(32).fill(7)).toString('base64url');
const OTHER_KEY = Buffer.from(new Uint8Array(32).fill(9)).toString('base64url');
const BREAK = JSON.parse(readFileSync(new URL('../../src/v2/storageRegister.data-break.json', import.meta.url), 'utf8'));
afterEach(() => { setShellContentSeal(null); vi.restoreAllMocks(); });

/** A device log as a box of an older build left it: sealed with `key`, the rows bound to `name`. */
async function oldLog(dir, name, key = KEY) {
  const old = createSealingBackend({ backend: fileStorageBackend(dir), getStrategy: () => groupKeyStrategy({ groupKey: key }), markScope: `${dir}#old`, bindName: name, onWarn: () => {} });
  await backendSnapshotIo(old).save([{ id: 'old-2' }, { id: 'old-1' }]);
  return Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]));
}
function fakeLog() {
  const log = { events: [], persist: null };
  log.hydrate = (evs) => { log.events = evs; return evs.length; };
  log.setPersist = (fn) => { log.persist = fn; };
  return log;
}
async function boot(dir) {
  const log = fakeLog();
  const wired = await wireEventLogPersistence({ eventLog: log, io: boxDeviceLogIo(dir), debounceMs: 1 });
  return { log, wired };
}
const settle = () => new Promise((r) => setTimeout(r, 40));
const files = (dir) => Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]));

describe('the box at the declared storage rename', () => {
  it('the declaration names the device log\'s old name (the one the rows of v0.1.87 carry)', () => {
    expect(BREAK.formerNames?.deviceLog).toBe('cc-device-log');
    expect(typeof BREAK.what).toBe('string');
  });

  it('drops the old log once, said once, and the new log persists across two restarts', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'box-crossing-'));
    await oldLog(dir, 'cc-device-log');
    setShellContentSeal(groupKeyStrategy({ groupKey: KEY }));
    const warn = vi.spyOn(console, 'warn');

    const first = await boot(dir);
    expect(first.wired).toEqual({ hydrated: 0 });
    await first.log.persist([{ id: 'new-1' }]);
    await settle();
    const dropped = warn.mock.calls.map((c) => String(c[0])).filter((m) => /former name/.test(m));
    expect(dropped, 'the drop is said once').toHaveLength(1);
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => /persist failed/.test(m))).toEqual([]);

    for (const round of [1, 2]) {
      const again = await boot(dir);
      expect(again.wired, `restart ${round}`).toEqual({ hydrated: 1 });
      expect(again.log.events).toEqual([{ id: 'new-1' }]);
    }
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => /former name/.test(m)), 'never said again').toHaveLength(1);
  });

  it('a log sealed with another key is KEPT (a wrong key never wipes a record)', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'box-crossing-'));
    const before = await oldLog(dir, 'cc-device-log', OTHER_KEY);
    setShellContentSeal(groupKeyStrategy({ groupKey: KEY }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { log } = await boot(dir);
    if (typeof log.persist === 'function') await log.persist([{ id: 'new-1' }]);
    await settle();
    expect(files(dir)).toEqual(before);
  });

  it('a log bound to a name the declaration does not name is KEPT', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'box-crossing-'));
    const before = await oldLog(dir, 'basis.pinboard');
    setShellContentSeal(groupKeyStrategy({ groupKey: KEY }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { log } = await boot(dir);
    if (typeof log.persist === 'function') await log.persist([{ id: 'new-1' }]);
    await settle();
    expect(files(dir)).toEqual(before);
  });
});
