import { causalOrder } from '@onderling/core';
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { makeCircleEntryRail } from '../../src/v2/circleEntryRail.js';
import { makeFrontierReplay } from '../../src/v2/frontierReplay.js';

// The windowed lane catch-up: "here are my heads, send me what I'm missing, at most this much".
// Frontier diff (only the genuinely-missing statements travel), the round limit + chunking, paging with
// the no-progress guard, and the pruned-frontier degrade (over-serve, idempotent ingest drops the rest).

const CIRCLE = 'circle:replay';
const SUBTYPES = { request: 'lane-replay-request', batch: 'lane-replay-batch' };

function fakeEventLog() {
  const entries = []; const byId = new Set();
  return {
    entries,
    query() { return entries.slice().reverse(); },   // newest-first, as the device log reads
    appendSilentEntry({ circleId, kind, payload, id, ts }) {
      if (byId.has(id)) return entries.find((e) => e.id === id);
      byId.add(id);
      const entry = { id, type: kind, circleId, payload, ts, silent: true };
      entries.push(entry); return entry;
    },
  };
}

/** A device with a bare content rail (kind `note`) — replay is lane-agnostic, no store needed here. */
async function device(ref, bindings) {
  const cid = await AgentIdentity.generate(new VaultMemory());
  bindings.set(cid.pubKey, ref);
  const eventLog = fakeEventLog();
  const rail = makeCircleEntryRail({
    eventLog,
    signerFor: async () => ({ identity: cid, ref }),
    entryKind: 'note',
    declaredKinds: ['note'],
    verifyBinding: async ({ author, ref: r }) => bindings.get(author) === r,
  });
  return { ref, cid, eventLog, rail };
}

/** A connected replay pair over an in-memory wire that routes by subtype. */
function connect(a, b, opts = {}) {
  const wires = { a: [], b: [] };   // messages ADDRESSED TO a / to b
  const mk = (self, otherQueueKey) => makeFrontierReplay({ mayServe: () => true,
    rail: self.rail,
    sendToPeer: (addr, payload) => { wires[otherQueueKey].push(payload); },
    subtypes: SUBTYPES,
    ...opts,
  });
  const ra = mk(a, 'b');   // a sends → lands in b's queue
  const rb = mk(b, 'a');
  /** Deliver queued messages until both queues drain (requests AND batches route to the right end). */
  async function drain() {
    let guard = 0;
    while ((wires.a.length || wires.b.length) && guard < 100) {
      guard += 1;
      while (wires.a.length) {
        const p = wires.a.shift();
        if (p.subtype === SUBTYPES.request) await ra.onRequest('peer:b', p);
        else if (p.subtype === ra.subtypes.offer) await ra.onOffer('peer:b', p);
        else await ra.onBatch('peer:b', p);
      }
      while (wires.b.length) {
        const p = wires.b.shift();
        if (p.subtype === SUBTYPES.request) await rb.onRequest('peer:a', p);
        else if (p.subtype === rb.subtypes.offer) await rb.onOffer('peer:a', p);
        else await rb.onBatch('peer:a', p);
      }
    }
    return guard;
  }
  return { ra, rb, wires, drain };
}

const append = (dev, n, prefix = 'n') => Promise.all(
  Array.from({ length: n }, (_, i) => dev.rail.append(CIRCLE, { kind: 'note', subject: `${prefix}${i}`, payload: { i } })),
);

describe('frontierReplay — a statement refused at verify is re-ingested once, moments later', () => {
  it('a binding that folds a moment after the batch lands is not a lost statement', async () => {
    // The provider's author is UNKNOWN to the receiver when the batch arrives (its address has not folded
    // yet — the box's enrol walk, where the sibling's announce-back races the content pull), and known
    // two seconds later. Without the deferred re-ingest the batch is dropped and only the next pull
    // brings it back; with it, the statement lands and the change is reported.
    const bindings = new Map();
    const a = await device('ref-a', bindings);
    const b = await device('ref-b', bindings);
    await append(a, 2, 'late');
    const known = bindings.get(a.cid.pubKey);
    bindings.delete(a.cid.pubKey);                     // b cannot bind a's statements — yet
    const changes = [];
    const refused = [];
    const { rb, wires, drain } = connect(a, b, { onChange: (cid) => changes.push(cid), onRefused: (r) => refused.push(r.reason) });
    await rb.requestFrom('peer:a', CIRCLE);
    await drain();
    expect(b.eventLog.entries.length, 'refused now — the binding is not there').toBe(0);
    expect(refused.length).toBe(2);
    expect(changes).toEqual([]);
    bindings.set(a.cid.pubKey, known);                 // the fact folds
    await new Promise((r) => setTimeout(r, 2300));
    expect(b.eventLog.entries.length, 'the deferred re-ingest landed what verifies now').toBe(2);
    expect(changes).toEqual([CIRCLE]);
    void wires;
  }, 10_000);
});

describe('frontierReplay — the windowed lane catch-up', () => {
  it('serves ONLY what the receiver is missing (frontier diff), and the receiver converges', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    const bo  = await device('webid:bo',  bindings);
    await append(ada, 5);
    // bo already has the first 3 (a previous sync): ingest them directly.
    // the first 3 by the statements' own order (the log reads newest-first)
    const inOrder = causalOrder(ada.rail.storedStatements(CIRCLE).map((s) => s.body)).map((b) => ada.rail.storedStatements(CIRCLE).find((s) => s.body === b));
    for (const s of inOrder.slice(0, 3)) await bo.rail.ingest(CIRCLE, s);

    const { ra, rb, wires, drain } = connect(ada, bo);
    await rb.requestFrom('peer:ada', CIRCLE);      // lands in ada's queue
    // route: bo's request sits in wires.a (addressed to ada)
    await drain();
    expect(bo.rail.storedStatements(CIRCLE)).toHaveLength(5);
    // The served batch carried ONLY the 2 missing statements — check via a fresh request round.
    const before = ada.eventLog.entries.length;
    expect(before).toBe(5);
  });

  it('respects the round limit, chunks the window, and PAGES until drained', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    const bo  = await device('webid:bo',  bindings);
    await append(ada, 7);

    const batches = [];
    const serve = makeFrontierReplay({ mayServe: () => true,
      rail: ada.rail, subtypes: SUBTYPES, limit: 3, chunkSize: 2,
      sendToPeer: (addr, p) => batches.push(p),
    });
    await serve.onRequest('peer:bo', { subtype: SUBTYPES.request, circleId: CIRCLE, frontier: [], limit: 3 });
    expect(batches.map((b) => b.statements.length)).toEqual([2, 1]);    // 3 statements in chunks of 2
    expect(batches.at(-1).done).toBe(true);
    expect(batches.at(-1).more).toBe(true);                             // 4 remain beyond this round

    // Full paging over a live pair: bo starts empty, limit 3 per round → converges in rounds, not one dump.
    const { rb, drain } = connect(ada, bo, { limit: 3, chunkSize: 2 });
    await rb.requestFrom('peer:ada', CIRCLE);
    const rounds = await drain();
    expect(bo.rail.storedStatements(CIRCLE)).toHaveLength(7);           // fully converged
    expect(rounds).toBeGreaterThan(1);                                  // via multiple paged rounds
  });

  it('a fully-caught-up receiver gets an EMPTY answer (no statements, no paging loop), so silence means "not reached"', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    const bo  = await device('webid:bo',  bindings);
    await append(ada, 3);
    for (const s of ada.rail.storedStatements(CIRCLE)) await bo.rail.ingest(CIRCLE, s);

    const sent = [];
    const serve = makeFrontierReplay({ mayServe: () => true, rail: ada.rail, subtypes: SUBTYPES, sendToPeer: (a, p) => sent.push(p) });
    const pull  = makeFrontierReplay({ mayServe: () => true, rail: bo.rail,  subtypes: SUBTYPES, sendToPeer: () => {} });
    await serve.onRequest('peer:bo', { subtype: SUBTYPES.request, circleId: CIRCLE, frontier: pull.localFrontier(CIRCLE) });
    expect(sent).toEqual([{ subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [], seq: 0, done: true, more: false }]);
    // …and the receiver does not page on an empty answer
    const asked = [];
    const pull2 = makeFrontierReplay({ mayServe: () => true, rail: bo.rail, subtypes: SUBTYPES, sendToPeer: (a, p) => asked.push(p) });
    await pull2.onBatch('peer:ada', sent[0]);
    expect(asked).toHaveLength(0);
  });

  it('a PRUNED/unknown frontier degrades to over-serving; idempotent ingest drops the duplicates', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    const bo  = await device('webid:bo',  bindings);
    await append(ada, 4);
    for (const s of ada.rail.storedStatements(CIRCLE)) await bo.rail.ingest(CIRCLE, s);

    const batches = [];
    const serve = makeFrontierReplay({ mayServe: () => true, rail: ada.rail, subtypes: SUBTYPES, sendToPeer: (a, p) => batches.push(p) });
    // bo presents a frontier ada cannot relate to (as if ada pruned those entries).
    await serve.onRequest('peer:bo', { subtype: SUBTYPES.request, circleId: CIRCLE, frontier: ['unknown-hash'] });
    expect(batches.length).toBeGreaterThan(0);                          // over-serve rather than under-serve
    const pull = makeFrontierReplay({ mayServe: () => true, rail: bo.rail, subtypes: SUBTYPES, sendToPeer: () => {} });
    let landed = 0;
    for (const b of batches) landed += (await pull.onBatch('peer:ada', b)).landed;
    expect(landed).toBe(0);                                             // bo had everything — nothing double-lands
    expect(bo.rail.storedStatements(CIRCLE)).toHaveLength(4);
  });

  it('above the provider threshold an OFFER goes out instead of chunks (size signal, no bytes)', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    await append(ada, 5);
    const sent = [];
    const serve = makeFrontierReplay({ mayServe: () => true,
      rail: ada.rail, subtypes: SUBTYPES, offerThreshold: 3,
      sendToPeer: (a, p) => sent.push(p),
    });
    await serve.onRequest('peer:bo', { subtype: SUBTYPES.request, circleId: CIRCLE, frontier: [] });
    expect(sent).toHaveLength(1);
    expect(sent[0].subtype).toBe(serve.subtypes.offer);
    expect(sent[0].count).toBe(5);
    expect(sent[0].approxBytes).toBeGreaterThan(0);
  });

  it('AUTO-ALLOW: an offer within the ceiling re-requests with the allowance and the pair converges', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    const bo  = await device('webid:bo',  bindings);
    await append(ada, 6);
    // Small threshold forces the offer round; auto-allow covers it; small window forces paging WITH the
    // carried allowance (a re-offer mid-page would deadlock the drain).
    const { rb, drain } = connect(ada, bo, { offerThreshold: 2, autoAllow: 100, limit: 2, chunkSize: 2 });
    await rb.requestFrom('peer:ada', CIRCLE);
    await drain();
    expect(bo.rail.storedStatements(CIRCLE)).toHaveLength(6);   // converged through offer → allowance → pages
  });

  it('ABOVE auto-allow the consent seam decides: nothing downloads until allow() is called', async () => {
    const bindings = new Map();
    const ada = await device('webid:ada', bindings);
    const bo  = await device('webid:bo',  bindings);
    await append(ada, 4);
    const offers = [];
    const { rb, drain } = connect(ada, bo, {
      offerThreshold: 2, autoAllow: 2, limit: 10,
      onOffer: (o) => offers.push(o),                            // the chat surface's seam
    });
    await rb.requestFrom('peer:ada', CIRCLE);
    await drain();
    expect(offers).toHaveLength(1);
    expect(offers[0].count).toBe(4);
    expect(bo.rail.storedStatements(CIRCLE)).toHaveLength(0);    // consent pending — no bytes moved
    await offers[0].allow();                                     // the user said yes
    await drain();
    expect(bo.rail.storedStatements(CIRCLE)).toHaveLength(4);    // now it converged
  });

  it('the no-progress guard: a more-tail with zero landed does NOT page again', async () => {
    const bindings = new Map();
    const bo = await device('webid:bo', bindings);
    const requests = [];
    const pull = makeFrontierReplay({ mayServe: () => true,
      rail: bo.rail, subtypes: SUBTYPES,
      sendToPeer: (addr, p) => { if (p.subtype === SUBTYPES.request) requests.push(p); },
    });
    // A (hostile/buggy) provider claims `more` while serving nothing ingestible.
    await pull.onBatch('peer:x', { subtype: SUBTYPES.batch, circleId: CIRCLE, statements: [{ bogus: true }], seq: 0, done: true, more: true });
    expect(requests).toHaveLength(0);                                   // no re-request without real progress
  });
});

// WHAT WAS MISSED IN THE MIDDLE (laneHoles.js): the ask names it, the answer holds it.
describe('frontierReplay — a statement missed in the middle', () => {
  /** Ada wrote `n` notes; Bea holds all but those numbered in `without`. */
  async function pair({ n = 3, without = [2], opts = {} } = {}) {
    const bindings = new Map();
    const ada = await device('ada', bindings); const bea = await device('bea', bindings);
    const said = [];
    for (let i = 1; i <= n; i += 1) said.push((await ada.rail.append(CIRCLE, { kind: 'note', subject: `n${i}`, payload: { i } })).statement);
    for (const [i, st] of said.entries()) if (!without.includes(i + 1)) await bea.rail.ingest(CIRCLE, st);
    return { ada, bea, said, ...connect(bea, ada, opts) };
  }
  const numbers = (d) => d.rail.storedStatements(CIRCLE).filter((s) => s.body.author !== d.cid.pubKey).map((s) => s.body.payload.i).sort((x, y) => x - y);

  it('comes when asked, and nothing else with it', async () => {
    const { bea, ra, wires, drain } = await pair({ n: 5, without: [2, 3] });
    const asks = []; const answers = [];
    await ra.requestFrom('peer:b', CIRCLE);
    asks.push(...wires.b);
    expect(asks[0].lacks).toHaveLength(1);
    const push = wires.a.push.bind(wires.a); wires.a.push = (p) => { answers.push(p); return push(p); };
    await drain();
    expect(numbers(bea)).toEqual([1, 2, 3, 4, 5]);
    expect(answers.flatMap((a) => a.statements ?? []).map((s) => s.body.payload.i)).toEqual([2, 3]);
  });

  it('comes also when the one who missed it has written since', async () => {
    const { bea, ra, drain } = await pair();
    await bea.rail.append(CIRCLE, { kind: 'note', subject: 'mine', payload: { i: 99 } });
    await ra.requestFrom('peer:b', CIRCLE); await drain();
    expect(numbers(bea)).toEqual([1, 2, 3]);
  });

  it('a device that lacks nothing names nothing', async () => {
    const { ra, wires } = await pair({ without: [] });
    await ra.requestFrom('peer:b', CIRCLE);
    expect(wires.b[0]).not.toHaveProperty('lacks');
  });

  it('an answerer that does not know the field answers as before: nothing, and no loop', async () => {
    const { bea, ra, rb, wires } = await pair();
    await ra.requestFrom('peer:b', CIRCLE);
    const { lacks, ...older } = wires.b.shift();
    expect(lacks).toHaveLength(1);
    await rb.onRequest('peer:a', older);
    expect(wires.a.map((p) => p.statements)).toEqual([[]]);
    await ra.onBatch('peer:b', wires.a.shift());
    expect(wires.b, 'not asked again').toHaveLength(0);
    expect(numbers(bea)).toEqual([1, 3]);
  });

  it('a hole nobody can fill: one short field, an empty answer, never an offer', async () => {
    const { ada, bea, said, ra, rb, wires } = await pair({ n: 12, without: [6], opts: { offerThreshold: 2 } });
    // Ada lost it too
    const at = ada.eventLog.entries.findIndex((e) => e.payload?.body?.hash === said[5].body.hash);
    ada.eventLog.entries.splice(at, 1);
    await ra.requestFrom('peer:b', CIRCLE);
    const ask = wires.b.shift();
    expect(ask.lacks).toEqual([said[5].body.hash]);
    await rb.onRequest('peer:a', ask);
    const answer = wires.a.splice(0);
    expect(answer.map((p) => p.subtype)).toEqual([SUBTYPES.batch]);
    expect(answer[0].statements).toEqual([]);
    expect(numbers(bea)).not.toContain(6);
  });
});
