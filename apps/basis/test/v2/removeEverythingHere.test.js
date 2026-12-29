// REMOVE EVERYTHING FROM THIS DEVICE: the op only marks and asks the restart (the waist's stop); the next start clears before anything opens a
// store, and the mark goes only when the clear finished. Shared order, so no shell decides it.
import { describe, it, expect } from 'vitest';
import { removeEverythingHereOp, finishRemoveEverythingAtBoot, REMOVE_STAGE, REMOVE_CLEARING_STAGE } from '../../src/v2/removeEverythingHere.js';
import { readStartOverMark, START_OVER_PENDING_KEY } from '../../src/v2/startOver.js';
import { markerVaultOver } from '../../src/v2/enrolForgets.js';

const memStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
};
const t = (k) => k;

describe('remove everything from this device', () => {
  it('without a confirmation nothing is marked and no restart is asked', async () => {
    const vault = markerVaultOver(memStorage());
    const r = await removeEverythingHereOp({}, { device: { markerVault: vault }, t });
    expect(r).toMatchObject({ ok: false, code: 'not-confirmed' });
    expect(r.reloadRequired).toBeUndefined();
    expect(await readStartOverMark(vault)).toBeNull();
  });

  it('a shell that hands in no device (the box) says so, and marks nothing', async () => {
    const r = await removeEverythingHereOp({ confirmed: true }, { device: null, t });
    expect(r).toEqual({ ok: false, code: 'not-here', error: 'circle.remove_everything.not_here' });
  });

  it('confirmed: the mark is written and the restart is asked; nothing is cleared while the app runs', async () => {
    const store = memStorage({ 'basis.other': 'kept until the next start' });
    const vault = markerVaultOver(store);
    const r = await removeEverythingHereOp({ confirmed: true }, { device: { markerVault: vault }, t });
    expect(r).toEqual({ ok: true, reloadRequired: true });
    expect(await readStartOverMark(vault)).toEqual({ stage: REMOVE_STAGE, fingerprint: null });
    expect(store.m.get('basis.other')).toBe('kept until the next start');
  });

  it('a mark that could not be written is said, and no restart is asked', async () => {
    const vault = { get: async () => null, set: async () => {}, delete: async () => {} };   // swallows the write
    const r = await removeEverythingHereOp({ confirmed: true }, { device: { markerVault: vault }, t });
    expect(r).toMatchObject({ ok: false, code: 'storage' });
    expect(r.reloadRequired).toBeUndefined();
  });

  it('at the next start: the clear runs, then the mark goes', async () => {
    const vault = markerVaultOver(memStorage());
    await vault.set(START_OVER_PENDING_KEY, JSON.stringify({ stage: REMOVE_STAGE }));
    const mark = await readStartOverMark(vault);
    let wiped = 0;
    const r = await finishRemoveEverythingAtBoot({ mark, markerVault: vault, wipe: async () => { wiped += 1; } });
    expect(r).toEqual({ ran: true, ok: true });
    expect(wiped).toBe(1);
    expect(await readStartOverMark(vault)).toBeNull();
  });

  it('a mark taken away while the ask was open (another tab chose keep) clears nothing, and says another tab answered', async () => {
    const vault = markerVaultOver(memStorage());
    await vault.set(START_OVER_PENDING_KEY, JSON.stringify({ stage: REMOVE_STAGE }));
    const mark = await readStartOverMark(vault);          // read at the start, before the ask
    await vault.delete(START_OVER_PENDING_KEY);           // the other tab's "keep it"
    let wiped = 0;
    const r = await finishRemoveEverythingAtBoot({ mark, markerVault: vault, wipe: async () => { wiped += 1; } });
    expect(wiped, 'the kept identity is not wiped').toBe(0);
    expect(r, 'the shell is told, so it can say this tab did not decide').toEqual({ ran: false, code: 'answered-elsewhere' });
  });

  it('a clear that is refused (another tab holds a database) keeps the mark, so the next start tries again', async () => {
    const vault = markerVaultOver(memStorage());
    await vault.set(START_OVER_PENDING_KEY, JSON.stringify({ stage: REMOVE_STAGE }));
    const mark = await readStartOverMark(vault);
    const wipe = async () => { throw Object.assign(new Error('blocked'), { code: 'blocked' }); };
    expect(await finishRemoveEverythingAtBoot({ mark, markerVault: vault, wipe })).toEqual({ ran: true, ok: false, code: 'blocked' });
    // the mark stays, now saying the clear began: the next start finishes it without asking again
    expect(await readStartOverMark(vault)).toEqual({ stage: REMOVE_CLEARING_STAGE, fingerprint: null });
  });

  it('a shell that cannot clear all it keeps stops before anything is touched', async () => {
    const vault = markerVaultOver(memStorage());
    await vault.set(START_OVER_PENDING_KEY, JSON.stringify({ stage: REMOVE_STAGE }));
    const mark = await readStartOverMark(vault);
    let wiped = 0;
    const r = await finishRemoveEverythingAtBoot({ mark, markerVault: vault, canClear: async () => ({ ok: false, code: 'cannot-list' }), wipe: async () => { wiped += 1; } });
    expect(r).toEqual({ ran: true, ok: false, code: 'cannot-list' });
    expect(wiped).toBe(0);
  });

  it('a start-over mark is not a removal: the boot finish leaves it to the start-over page', async () => {
    const vault = markerVaultOver(memStorage());
    await vault.set(START_OVER_PENDING_KEY, JSON.stringify({ stage: 'marked', fingerprint: 'fp' }));
    const mark = await readStartOverMark(vault);
    let wiped = 0;
    expect(await finishRemoveEverythingAtBoot({ mark, markerVault: vault, wipe: async () => { wiped += 1; } })).toEqual({ ran: false });
    expect(wiped).toBe(0);
    expect(mark).toEqual({ stage: 'marked', fingerprint: 'fp' });
  });
});
