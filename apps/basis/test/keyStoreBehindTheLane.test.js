/**
 * THE KEY STORE NEVER FALLS BEHIND ITS LANE. A device's key store mirrors its key lane (`projectKeyEventsIntoStore`);
 * the seal and the read use the store. Two refreshes can overlap: one started by a catch-up batch reads the lane, a
 * rotation is written, its own refresh reads the lane and writes the store, and then the first one lands with what it
 * read BEFORE the rotation. The store then shows the old version while the lane holds the new one, and nothing
 * refreshes again: the device holds no key for what is sealed next.
 */
import { describe, it, expect } from 'vitest';
import { KEY_EVENT_KIND } from '@onderling/pod-client';
import { projectKeyEventsIntoStore, KEY_RAIL_KINDS } from '../src/v2/keyRail.js';
import { createKeyEventStore } from '../src/v2/keyEventStore.js';

const C = 'circle-1';
const body = (version, parentHash) => ({
  kind: KEY_RAIL_KINDS[0], author: 'point', hash: `h${version}`, parentHash,
  payload: { event: { kind: KEY_EVENT_KIND, sealed: `sealed-${version}`, version, groupId: C, recipients: ['a'] } },
});
/** A lane whose reads the test lets through one by one: each read answers with the lane AS IT WAS when it was asked. */
function slowLane() {
  let lane = [body(1, '')];
  const waiting = [];
  return {
    write(b) { lane = [...lane, b]; },
    rail: { readVerifiedBodies: () => { const snapshot = lane; return new Promise((res) => waiting.push(() => res({ bodies: snapshot }))); } },
    letThrough(i) { waiting[i]?.(); },
    asked: () => waiting.length,
  };
}
const tick = () => new Promise((res) => setTimeout(res, 0));

describe('the key store mirrors the key lane', () => {
  it('a refresh that read the lane BEFORE a rotation and lands after the rotation\'s own refresh does not put the old list back', async () => {
    const store = createKeyEventStore();
    const { rail, write, letThrough, asked } = slowLane();
    const early = projectKeyEventsIntoStore({ rail, store, circleId: C });   // a catch-up batch asked for a refresh
    await tick();
    write(body(2, 'h1'));                                                    // the rotation is written on the lane
    const late = projectKeyEventsIntoStore({ rail, store, circleId: C });    // …and refreshes the store itself
    await tick();
    // the lane answers the LATER read first, then the earlier one (a slow verify): whatever the order, the store ends
    // where the lane is
    for (let i = asked() - 1; i >= 0; i -= 1) { letThrough(i); await tick(); }
    for (let i = 0; i < 5 && asked() < 3; i += 1) await tick();
    for (let i = 0; i < asked(); i += 1) letThrough(i);
    await Promise.all([early, late]);
    expect(store.list(C).map((e) => e.version).sort(), 'the store fell behind the lane: it shows what an older read saw').toEqual([1, 2]);
  });

  it('a version the lane no longer shows leaves the store with the next refresh (a discounted fork)', async () => {
    const store = createKeyEventStore();
    let bodies = [body(1, ''), body(2, 'h1')];
    const rail = { readVerifiedBodies: async () => ({ bodies }) };
    await projectKeyEventsIntoStore({ rail, store, circleId: C });
    expect(store.list(C).map((e) => e.version).sort()).toEqual([1, 2]);
    bodies = [body(1, '')];
    await projectKeyEventsIntoStore({ rail, store, circleId: C });
    expect(store.list(C).map((e) => e.version)).toEqual([1]);
  });
});
