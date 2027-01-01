/**
 * The hold for membership statements refused only for their binding (`v2/heldBindings.js`): what it keeps, what it
 * drops, and its bounds (a forger cannot fill it).
 */
import { describe, it, expect } from 'vitest';
import { createHeldBindings, HELD_BINDING_REASON } from '../../src/v2/heldBindings.js';

const st = (h) => ({ body: { hash: h, kind: 'role' }, sig: 'sig' });
const unbound = { ok: false, reason: HELD_BINDING_REASON };

describe('heldBindings', () => {
  it('keeps a statement refused for its binding only; any other refusal is not kept', () => {
    const h = createHeldBindings();
    expect(h.keep('c', st('a'), unbound)).toBe(true);
    expect(h.keep('c', st('b'), { ok: false, reason: 'bad signature' })).toBe(false);
    expect(h.keep('c', st('c'), { ok: true })).toBe(false);
    expect(h.keep('c', { body: { kind: 'role' } }, unbound)).toBe(false);   // no hash: nothing to know it by
    expect(h.size('c')).toBe(1);
  });

  it('a retry lands what binds now, keeps what still does not, drops what is refused for another reason', async () => {
    const h = createHeldBindings();
    for (const x of ['lands', 'still', 'other']) h.keep('c', st(x), unbound);
    const answers = { lands: { ok: true }, still: unbound, other: { ok: false, reason: 'undeclared kind: x' } };
    const landed = await h.retry('c', async (_c, s) => answers[s.body.hash]);
    expect(landed).toBe(1);
    expect(h.size('c')).toBe(1);
    expect(await h.retry('c', async () => ({ ok: true }))).toBe(1);
    expect(h.size('c')).toBe(0);
  });

  it('is bounded: at most so many per circle (the oldest goes), and each for so long', () => {
    let t = 0;
    const h = createHeldBindings({ maxPerCircle: 3, maxAgeMs: 1000, now: () => t });
    for (let i = 0; i < 10; i++) h.keep('c', st(`s${i}`), unbound);
    expect(h.size('c')).toBe(3);
    expect(h.size('other')).toBe(0);
    t = 1000;
    expect(h.size('c')).toBe(0);
  });

  it('one pass at a time per circle; a change during a pass asks for one more', async () => {
    const h = createHeldBindings();
    h.keep('c', st('a'), unbound);
    const answers = [unbound, { ok: true }];   // still unbound on the first pass, bound on the one asked for during it
    let calls = 0; let second = null;
    const ingest = async () => {
      const i = calls++;
      if (i === 0) second = h.retry('c', ingest);   // the membership changes during the pass: it joins it, one more pass
      await new Promise((r) => setTimeout(r, 5));
      return answers[i] ?? unbound;
    };
    const first = h.retry('c', ingest);
    expect(await first).toBe(1);
    expect(await second).toBe(1);
    expect(calls).toBe(2);
    expect(h.size('c')).toBe(0);
  });
});
