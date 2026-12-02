/**
 * AN APPEND DOES NOT RE-READ THE WHOLE LOG FOR THE KEPT DECISIONS. Every append prunes, and the prune used to start by
 * collecting, over EVERY entry in the log, the decisions a kept statement names (`keptDecisionKeys`): with years of
 * history each arriving message paid for the whole log again (measured: at 10 thousand entries that scan was the
 * largest single cost of building a log by append). The keys now live beside the log's index and an append adds its
 * own entry's key. Counted, not timed: how many entries the scan reads per append, against the log's length.
 */
import { describe, it, expect, vi } from 'vitest';

const scanned = { entries: 0 };
vi.mock('@onderling/item-store', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    keptDecisionKeys: (entries = []) => { scanned.entries += Array.isArray(entries) ? entries.length : 0; return real.keptDecisionKeys(entries); },
  };
});
const { EventLog } = await import('../src/eventLog.js');

const LANE = 'membership';
const initialOf = (n, now) => Array.from({ length: n }, (_, i) => ({
  id: `old-${i}`, type: LANE, circleId: `circle-${i % 10}`, silent: true, ts: now - i, landedAt: now - i, seq: n - i, payload: { i },
}));

describe('the cost of one append against the length of the log', () => {
  it('the kept-decision scan reads a bounded number of entries per append, whatever the log holds', async () => {
    const now = Date.now();
    const perAppend = [];
    for (const n of [1_000, 10_000]) {
      const log = new EventLog({ initial: initialOf(n, now), muted: [] });
      log.appendSilentEntry({ circleId: 'circle-0', kind: LANE, payload: { warm: true }, id: `warm-${n}`, ts: now });   // the first append may build the index
      scanned.entries = 0;
      const k = 20;
      for (let i = 0; i < k; i += 1) log.appendSilentEntry({ circleId: 'circle-1', kind: LANE, payload: { i }, id: `new-${n}-${i}`, ts: now });
      perAppend.push(scanned.entries / k);
    }
    expect(perAppend[1], `entries read per append at 1 thousand and 10 thousand: ${perAppend.join(' and ')}`).toBeLessThanOrEqual(2);
  });
});
