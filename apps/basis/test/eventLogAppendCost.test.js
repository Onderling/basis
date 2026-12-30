/**
 * AN APPEND DOES NOT RE-READ THE WHOLE LOG FOR THE KEPT DECISIONS. Every append prunes, and the prune used to start by
 * collecting, over EVERY entry in the log, the decisions a kept statement names (`keptDecisionKeys`): with years of
 * history each arriving message paid for the whole log again (measured: at 10 thousand entries that scan was the
 * largest single cost of building a log by append). The keys now live beside the log's index and an append adds its
 * own entry's key. Counted, not timed: how many entries the scan reads per append, against the log's length.
 */
import { describe, it, expect, vi } from 'vitest';

const scanned = { entries: 0, visited: 0 };
vi.mock('@onderling/item-store', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    keptDecisionKeys: (entries = []) => { scanned.entries += Array.isArray(entries) ? entries.length : 0; return real.keptDecisionKeys(entries); },
    // the prune classes every entry it walks: one call is one entry visited
    retentionOfEntry: (entry) => { scanned.visited += 1; return real.retentionOfEntry(entry); },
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

/**
 * THE PRUNE DOES NOT WALK A LOG IN WHICH NOTHING CAN HAVE EXPIRED. It keeps the earliest moment anything it kept can
 * expire (an entry's time plus its class's window, over what is neither a record nor a kept decision); an append lowers
 * that moment for its own entry, and a prune before it returns without walking. Exact by construction: the same entries
 * go at the same prune as before. Every other change to the log (or to the windows) makes the moment unknown again.
 */
describe('the prune\'s walk against the length of the log', () => {
  const SHORT = 'delivery-state';   // a short-window kind: it expires
  it('a prune with nothing due reads a bounded number of entries per append, whatever the log holds', () => {
    const now = Date.now();
    const perAppend = [];
    for (const n of [1_000, 10_000]) {
      const log = new EventLog({ initial: initialOf(n, now), muted: [] });
      log.appendSilentEntry({ circleId: 'circle-0', kind: LANE, payload: { warm: true }, id: `warm-${n}`, ts: now });   // the first prune walks once
      scanned.visited = 0;
      const k = 20;
      for (let i = 0; i < k; i += 1) log.appendSilentEntry({ circleId: 'circle-1', kind: SHORT, payload: { i }, id: `due-${n}-${i}`, ts: now });
      perAppend.push(scanned.visited / k);
    }
    expect(perAppend[1], `entries the prune visits per append at 1 thousand and 10 thousand: ${perAppend.join(' and ')}`).toBeLessThanOrEqual(2);
  });

  it('an entry appended with an OLD time still expires at the very next prune', () => {
    let clock = 10_000;
    const log = new EventLog({ now: () => clock, retention: { short: 500, chat: 1000, audit: 2000 }, initial: [], muted: [] });
    log.appendSilentEntry({ circleId: 'c', kind: SHORT, payload: {}, id: 'fresh', ts: clock });
    log.prune();   // nothing due: the moment is set to fresh's expiry
    log.appendSilentEntry({ circleId: 'c', kind: SHORT, payload: {}, id: 'old', ts: clock - 600 });   // already past its window
    const ids = log.query().map((e) => e.id);
    expect(ids, 'the old entry outlived the prune its own append ran').not.toContain('old');
    expect(ids).toContain('fresh');
  });

  it('a shorter window takes effect at once, and the moment follows it', () => {
    let clock = 10_000;
    const log = new EventLog({ now: () => clock, retention: { short: 5000, chat: 5000, audit: 5000 }, initial: [], muted: [] });
    log.appendSilentEntry({ circleId: 'c', kind: SHORT, payload: {}, id: 'a', ts: clock - 1000 });
    log.prune();
    expect(log.setRetention({ short: 500 })).toBe(1);
    log.appendSilentEntry({ circleId: 'c', kind: SHORT, payload: {}, id: 'b', ts: clock - 600 });
    expect(log.query().map((e) => e.id)).not.toContain('b');
  });
});

