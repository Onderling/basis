/**
 * What the restore's hydrate ANSWERED — the one fact a restored device needs before it may sign as an address that
 * already has history: the history was READ (sign from the real heads), the pod holds NOTHING (sign), or the read
 * FAILED (hold). A listing that throws is a failure, and so is a mirror whose head is there while its log lists
 * nothing: the phone's pod client once listed 0 without a throw, and every restore that believed it forked.
 */
import { describe, it, expect } from 'vitest';
import { hydrateHistory } from '../../src/v2/historyMirror.js';
import { EventLog } from '../../src/eventLog.js';

const quiet = { info() {}, warn() {} };

/** A plain DataSource over a map: `list` answers one level, containers included on request (as a pod does). */
function mapSource(map, { listThrows = false, listsNothing = false } = {}) {
  return {
    async read(uri) { return map.has(uri) ? map.get(uri) : null; },
    async write(uri, body) { map.set(uri, String(body)); },
    async delete(uri) { map.delete(uri); },
    async list(prefix, { containers = false } = {}) {
      if (listThrows) throw new Error('pod unreachable');
      if (listsNothing) return [];
      const out = new Set();
      for (const k of map.keys()) {
        if (!k.startsWith(prefix) || k === prefix) continue;
        const rest = k.slice(prefix.length);
        const i = rest.indexOf('/');
        if (i < 0) out.add(k);
        else if (containers) out.add(prefix + rest.slice(0, i + 1));
      }
      return [...out];
    },
  };
}

function mirroredPod() {
  const map = new Map();
  const e = { id: 'e1', app: 'circle', type: 'chat-message', actor: 'me', circleId: 'c1', ts: Date.now(), payload: { text: 'hi' } };
  map.set('basis/history/log/d-a/batch-1.json', JSON.stringify({ n: 1, firstSeq: 1, lastSeq: 1, entries: [e] }));
  map.set('basis/history/log/d-a/cursor.json', JSON.stringify({ batch: 1, lastSeq: 1 }));
  map.set('basis/history/head.json', JSON.stringify({ v: 1, writtenAt: Date.now() }));
  return map;
}

describe('the hydrate says what it answered', () => {
  it('READ when the pod gave history back, and the tail is part of the answer', async () => {
    const r = await hydrateHistory({ source: mapSource(mirroredPod()), eventLog: new EventLog(), logger: quiet });
    expect(r.answer).toBe('read');
    await r.tailDone;
  });

  it('EMPTY when the pod holds no mirror at all (no head, no log)', async () => {
    const r = await hydrateHistory({ source: mapSource(new Map()), eventLog: new EventLog(), logger: quiet });
    expect(r.answer).toBe('empty');
  });

  it('FAILED when the listing throws', async () => {
    const r = await hydrateHistory({ source: mapSource(mirroredPod(), { listThrows: true }), eventLog: new EventLog(), logger: quiet });
    expect(r.answer).toBe('failed');
    expect(r.recent).toBe(0);
  });

  it('FAILED when the head is there but the log lists nothing (the false zero)', async () => {
    const r = await hydrateHistory({ source: mapSource(mirroredPod(), { listsNothing: true }), eventLog: new EventLog(), logger: quiet });
    expect(r.answer).toBe('failed');
  });
});
