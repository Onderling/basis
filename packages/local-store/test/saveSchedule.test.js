import { describe, it, expect } from 'vitest';
import { saveSchedule, onePerFile, flushPendingSaves, pendingSaveCount } from '../index.js';

const gate = () => { let open; const shut = new Promise((r) => { open = r; }); return { shut, open }; };

describe('saveSchedule — when a persist adapter writes', () => {
  it('a burst is one save, of the last change', async () => {
    const saved = [];
    const s = saveSchedule({ save: async (m) => { saved.push(m); }, delayMs: 60_000 });
    s.schedule('one'); s.schedule('two');
    await flushPendingSaves();
    expect(saved).toEqual(['two']);
  });

  it('a save that has started is waited for by a flush, and counted until it is done', async () => {
    const g = gate(); let done = false;
    const s = saveSchedule({ save: async () => { await g.shut; done = true; }, delayMs: 0 });
    s.schedule('a');
    await new Promise((r) => setTimeout(r, 10));
    expect(pendingSaveCount()).toBe(1);
    const flushed = flushPendingSaves();
    setTimeout(g.open, 10);
    await flushed;
    expect(done).toBe(true);
    expect(pendingSaveCount()).toBe(0);
  });

  it('a change scheduled just as a flush starts is still saved', async () => {
    const saved = [];
    const s = saveSchedule({ save: async (m) => { saved.push(m); }, delayMs: 5 });
    s.schedule('old');
    const flushed = flushPendingSaves();   // holds the first save; the next line replaces it
    s.schedule('new');
    await flushed;
    await new Promise((r) => setTimeout(r, 20));
    expect(saved).toEqual(['new']);
  });

  it('cancel drops what waits', async () => {
    const saved = [];
    const s = saveSchedule({ save: async (m) => { saved.push(m); }, delayMs: 1 });
    s.schedule('a'); s.cancel();
    await new Promise((r) => setTimeout(r, 10));
    expect(saved).toEqual([]);
    expect(pendingSaveCount()).toBe(0);
  });
});

describe('onePerFile — one file, one operation at a time', () => {
  it('the next waits for the one before, also after a failure', async () => {
    const order = [];
    const g = gate();
    const a = onePerFile('/x', async () => { order.push('a'); await g.shut; order.push('a done'); throw new Error('no'); });
    const b = onePerFile('/x', async () => { order.push('b'); });
    g.open();
    await expect(a).rejects.toThrow('no');
    await b;
    expect(order).toEqual(['a', 'a done', 'b']);
  });
});
