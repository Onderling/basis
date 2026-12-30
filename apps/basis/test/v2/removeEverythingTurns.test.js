// REMOVE EVERYTHING, ANSWERED ONCE: two tabs can both show the start's ask. One says "remove", the other "keep it"; the
// re-read, the clear and the mark's delete are one turn, and "keep it" waits for that turn, so the device is never left
// half cleared with no mark to go on from. A re-read that fails is said as not finished, never a plain start.
import { describe, it, expect } from 'vitest';
import { finishRemoveEverythingAtBoot, cancelRemoveEverything, removalTurns, REMOVE_STAGE, REMOVE_CLEARING_STAGE, REMOVE_EVERYTHING_LOCK, isRemoveMark } from '../../src/v2/removeEverythingHere.js';
import { readStartOverMark, START_OVER_PENDING_KEY } from '../../src/v2/startOver.js';
import { markerVaultOver } from '../../src/v2/enrolForgets.js';

const memStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
};
const markedVault = () => {
  const store = memStorage();
  const vault = markerVaultOver(store);
  return { store, vault, mark: () => vault.set(START_OVER_PENDING_KEY, JSON.stringify({ at: 'x', stage: REMOVE_STAGE })) };
};
/** A Web Lock as navigator.locks gives it: one holder per name, the others wait their turn. */
function fakeLocks() {
  const tails = new Map(); const asked = [];
  return {
    asked,
    request(name, opts, fn) {
      asked.push([name, opts]);
      const prev = tails.get(name) ?? Promise.resolve();
      const run = prev.then(() => fn());
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
}

describe('two tabs answer the start\'s ask', () => {
  it('"keep it" while the other tab clears waits its turn, finds the clear begun, and keeps nothing: the clear finishes', async () => {
    const { vault, store, mark } = markedVault(); await mark();
    store.m.set('basis.items', 'rows');
    const exclusive = removalTurns(fakeLocks());
    let release; const wiping = new Promise((go) => { release = go; });
    let wipeStarted;
    const started = new Promise((go) => { wipeStarted = go; });
    const remove = finishRemoveEverythingAtBoot({ mark: { stage: REMOVE_STAGE }, markerVault: vault, exclusive,
      wipe: async () => { wipeStarted(); await wiping; store.m.delete('basis.items'); } });
    await started;
    const keep = cancelRemoveEverything(vault, { exclusive });
    release();
    expect(await remove).toEqual({ ran: true, ok: true });
    expect(await keep).toEqual({ kept: true });   // nothing left to keep: the mark went with the finished clear
    expect(store.m.has('basis.items')).toBe(false);
  });

  it('a clear cut short in one tab: a "keep it" waiting in the other does not take the mark, so the next start goes on', async () => {
    const { vault, mark } = markedVault(); await mark();
    const exclusive = removalTurns(fakeLocks());
    let wipeStarted; const started = new Promise((go) => { wipeStarted = go; });
    let fail; const failing = new Promise((_, no) => { fail = no; });
    const remove = finishRemoveEverythingAtBoot({ mark: { stage: REMOVE_STAGE }, markerVault: vault, exclusive,
      wipe: async () => { wipeStarted(); await failing; } });
    await started;
    const keep = cancelRemoveEverything(vault, { exclusive });
    fail(Object.assign(new Error('held'), { code: 'blocked' }));
    expect(await remove).toEqual({ ran: true, ok: false, code: 'blocked' });
    expect(await keep).toEqual({ kept: false, code: 'clearing' });
    // the mark stays, saying the clear began: the next start asks nothing and finishes it
    expect(await readStartOverMark(vault)).toEqual({ stage: REMOVE_CLEARING_STAGE, fingerprint: null });
    expect(isRemoveMark(await readStartOverMark(vault))).toBe(true);
    const next = await finishRemoveEverythingAtBoot({ mark: await readStartOverMark(vault), markerVault: vault, wipe: async () => {} });
    expect(next).toEqual({ ran: true, ok: true });
    expect(await readStartOverMark(vault)).toBeNull();
  });

  it('"keep it" first: the other tab\'s "remove" re-reads in its turn, finds nothing asked, and clears nothing', async () => {
    const { vault, store, mark } = markedVault(); await mark();
    store.m.set('basis.items', 'rows');
    const exclusive = removalTurns(fakeLocks());
    expect(await cancelRemoveEverything(vault, { exclusive })).toEqual({ kept: true });
    let wiped = false;
    expect(await finishRemoveEverythingAtBoot({ mark: { stage: REMOVE_STAGE }, markerVault: vault, exclusive, wipe: async () => { wiped = true; } })).toEqual({ ran: false, code: 'answered-elsewhere' });
    expect(wiped).toBe(false);
  });

  it('the turn is a Web Lock under one name, exclusive', async () => {
    const locks = fakeLocks();
    const { vault, mark } = markedVault(); await mark();
    await finishRemoveEverythingAtBoot({ mark: { stage: REMOVE_STAGE }, markerVault: vault, exclusive: removalTurns(locks), wipe: async () => {} });
    await cancelRemoveEverything(vault, { exclusive: removalTurns(locks) });
    expect(locks.asked).toEqual([[REMOVE_EVERYTHING_LOCK, { mode: 'exclusive' }], [REMOVE_EVERYTHING_LOCK, { mode: 'exclusive' }]]);
  });

  it('a shell without locks runs the answer as it is', async () => {
    expect(await removalTurns(null)(async () => 7)).toBe(7);
  });
});

describe('a re-read that fails', () => {
  it('is said as not finished, nothing is cleared, and the start does not go on as if nothing was asked', async () => {
    let wiped = false;
    const vault = { get: async () => { throw new Error('storage refused'); }, set: async () => {}, delete: async () => {} };
    const r = await finishRemoveEverythingAtBoot({ mark: { stage: REMOVE_STAGE }, markerVault: vault, wipe: async () => { wiped = true; } });
    expect(r).toEqual({ ran: true, ok: false, code: 'storage' });
    expect(wiped).toBe(false);
  });

  it('a clearing mark that cannot be written stops before anything is cleared', async () => {
    const { vault, mark } = markedVault(); await mark();
    const refusing = { get: vault.get, delete: vault.delete, set: async () => {} };   // swallows the write
    let wiped = false;
    expect(await finishRemoveEverythingAtBoot({ mark: { stage: REMOVE_STAGE }, markerVault: refusing, wipe: async () => { wiped = true; } })).toEqual({ ran: true, ok: false, code: 'storage' });
    expect(wiped).toBe(false);
  });
});
