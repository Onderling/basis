/**
 * A re-key that was closed between its first introduction and its move: the start finishes the move with the next root kept
 * in the slot, all of it, and only where the person's own row says it still is their next address.
 */
import { describe, it, expect } from 'vitest';
import { deriveCircleAddress } from '@onderling/core';
import { createUnfinishedMove } from '../src/core/agent/unfinishedMove.js';

const P = 'default';
const NEXT = { epoch: 1, seed: new Uint8Array(32).fill(9) };
const next = (c) => deriveCircleAddress(NEXT.seed, c);
function device({ rows = {}, running = false, next: kept = NEXT, moves = true } = {}) {
  const d = { order: [], at: 'old', running, rows };
  const rt = {
    circleRoot: { epoch: 0, seed: new Uint8Array(32) }, nextRoot: kept,
    switchCircleRoot: async (r) => { if (!moves) throw new Error('disk full'); d.at = 'new'; rt.circleRoot = r; rt.nextRoot = null; d.order.push(`move ${r.epoch}`); return true; },
    dropNextRoot: async () => { rt.nextRoot = null; d.order.push('drop'); },
  };
  d.move = createUnfinishedMove({
    personas: new Map([[P, rt], ['werk', { circleRoot: null }]]), circlesOf: async (pid) => (pid === P ? Object.keys(d.rows) : []), circleAddressFor: () => d.at,
    ownRowOf: async (c) => { if (d.rows[c] === 'unread') throw new Error('no'); return d.rows[c]; },
    keepWhatItOpens: async (cs) => { d.order.push(`keep opened ${cs.join('+')} at ${d.at}`); }, moveCircleRootHeld: async (pid, cs, move) => { d.order.push(`hold ${cs.join('+')}`); return move(); },
    rootMove: { installIn: async (cs) => { d.order.push(`install ${cs.join('+')}`); }, tell: async ({ epoch }) => { d.order.push(`tell ${epoch}`); } },
    speakAsHeard: { moved: (c, a) => { d.order.push(`left ${c} ${a}`); } },
    owed: { running: () => d.running, movedOtherwise: async (pid, stood) => { d.order.push(`forget above ${stood}`); } },
  });
  d.rt = rt;
  return d;
}
const live = (c) => ({ circleAddress: 'old', circleAddresses: ['old', next(c)], retiredAddresses: [] });
const silent = { circleAddress: 'old', circleAddresses: ['old'], retiredAddresses: [] };

describe('a move that a re-key left unfinished', () => {
  it('two circles, closed between their introductions: the whole persona moves, once', async () => {
    const d = device({ rows: { g1: live('g1'), g2: silent } });
    expect(d.move.pending()).toBe(true);
    await Promise.all([d.move.finishMoves(), d.move.finishMoves()]);
    expect(d.order).toEqual(['keep opened g1+g2 at old', 'hold g1+g2', 'move 1', 'left g1 old', 'left g2 old', 'install g1+g2', 'tell 1']);
    expect(d.move.pending()).toBe(false);
  });
  it('the old address retired already, the next one standing alone: it moves', async () => {
    const d = device({ rows: { g1: { circleAddress: next('g1'), circleAddresses: [next('g1')], retiredAddresses: [{ address: 'old' }] } } });
    await d.move.finishMoves(); expect(d.order).toContain('move 1');
  });
  it('nobody heard of it yet, or no row can be read: it stays kept, and nothing moves', async () => {
    for (const row of [silent, null, 'unread']) {
      const d = device({ rows: { g1: row } });
      await d.move.finishMoves(); expect([d.order, d.move.pending()]).toEqual([[], true]);
    }
  });
  it('its address is retired, or handed over to a later one, in any circle: given up, and never moved to', async () => {
    const retired = { ...silent, retiredAddresses: [{ address: next('g2') }] };
    const passed = { ...live('g2'), movedAddresses: [{ from: next('g2'), to: 'later' }] };
    for (const g2 of [retired, passed]) {
      const d = device({ rows: { g1: live('g1'), g2 } });
      await d.move.finishMoves(); expect(d.order).toEqual(['drop', 'forget above 0']);
    }
  });
  it('not while the re-key itself runs, and not without a kept root', async () => {
    const d = device({ rows: { g1: live('g1') }, running: true }); await d.move.finishMoves(); expect([d.order, d.move.pending()]).toEqual([[], false]);
    const e = device({ rows: { g1: live('g1') }, next: null }); await e.move.finishMoves(); expect(e.order).toEqual([]);
  });
  it('a move that fails is said, and tried again', async () => {
    const d = device({ rows: { g1: live('g1') }, moves: false });
    await d.move.finishMoves(); expect([d.at, d.move.pending()]).toEqual(['old', true]);
  });
});
