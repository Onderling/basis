/**
 * A SEAL WAITS FOR THE KEY REFRESH THAT IS RUNNING. A device's seal reads its key store, and the store is refreshed from
 * the key lane (`projectKeyEventsIntoStore`), every statement verified. After a removal the rotation's statement is in
 * the lane a while before the store shows it; a post in that moment was sealed under the version the removed member
 * still holds. A seal now waits for the refresh of its circle that is running (bounded), then seals under the newest; a
 * seal with no refresh running does not wait; a refresh that does not end in time refuses the seal (never the old key).
 */
import { describe, it, expect } from 'vitest';
import { KEY_EVENT_KIND } from '@onderling/pod-client';
import { projectKeyEventsIntoStore, keyRefreshInFlight, KEY_RAIL_KINDS } from '../src/v2/keyRail.js';
import { createKeyEventStore, wrapStrategyWithKeyEventFold, sealWithNewest, SEALED_KEY_NOT_READY } from '../src/v2/keyEventStore.js';
import { scopePinboardCallSkill } from '../src/v2/circlePinboardScope.js';
import { createCirclePodCustody } from '../src/v2/circlePodCustody.js';

const C = 'circle-1';
const D = 'circle-2';
const body = (circleId, version, parentHash) => ({
  kind: KEY_RAIL_KINDS[0], author: 'point', hash: `${circleId}-h${version}`, parentHash,
  payload: { event: { kind: KEY_EVENT_KIND, sealed: `sealed-${version}`, version, groupId: circleId, recipients: ['a'] } },
});

/** A lane per circle whose reads are held until the test lets them through (a slow verify). */
function heldLanes() {
  const lanes = new Map([[C, [body(C, 1, '')]], [D, [body(D, 1, '')]]]);
  let hold = false;
  const waiting = [];
  return {
    write(circleId, b) { lanes.set(circleId, [...lanes.get(circleId), b]); },
    holdReads(on) { hold = on; },
    rail: {
      readVerifiedBodies: (circleId) => {
        const snapshot = lanes.get(circleId) ?? [];
        if (!hold) return Promise.resolve({ bodies: snapshot });
        return new Promise((res) => waiting.push(() => res({ bodies: snapshot })));
      },
    },
    letAllThrough() { while (waiting.length) waiting.shift()(); },
  };
}
const tick = () => new Promise((res) => setTimeout(res, 0));

/** The strategy a shell keeps: it seals under the version its store showed when it was built (`v<n>:` marks which). */
function strategyOver(store, circleId) {
  const builtWith = Math.max(0, ...store.list(circleId).map((e) => e.version));
  return wrapStrategyWithKeyEventFold(
    { seal: (text) => `v${builtWith}:${text}`, open: (text) => String(text).replace(/^v\d+:/, '') },
    {
      listEvents: () => store.list(circleId), groupId: circleId, privateKey: 'unused: nothing is opened from the log here',
      refreshInFlight: () => keyRefreshInFlight({ store, circleId }),
    },
  );
}

async function setUp() {
  const store = createKeyEventStore();
  const lanes = heldLanes();
  await projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: C });
  await projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: D });
  return { store, lanes };
}

describe('a seal and the key refresh running for its circle', () => {
  it('a post made while the rotation is in the lane but not yet in the store is sealed under the NEW version', async () => {
    const { store, lanes } = await setUp();
    const kept = strategyOver(store, C);
    // the removal's rotation lands on the lane; its refresh of the store is slow
    lanes.holdReads(true);
    lanes.write(C, body(C, 2, `${C}-h1`));
    const refresh = projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: C });
    await tick();
    expect(Math.max(...store.list(C).map((e) => e.version)), 'the window: the store still shows version 1').toBe(1);

    const sealing = sealWithNewest(kept, 'na de wissel', async () => strategyOver(store, C));
    await tick();
    lanes.letAllThrough();
    await refresh;
    expect(await sealing, 'the post was sealed under the version the removed member holds').toBe('v2:na de wissel');
  });

  it('the scoped write (a post on the board) waits too: its text is sealed under the new version', async () => {
    const { store, lanes } = await setUp();
    let kept = strategyOver(store, C);
    store.onNewerVersion(() => { kept = null; });   // what a shell's cache does
    const getSealStrategy = async () => { if (!kept) kept = strategyOver(store, C); return kept; };
    const written = [];
    const under = async (_app, _op, args) => { written.push(args.text); return { ok: true }; };
    const scoped = scopePinboardCallSkill(under, C, getSealStrategy, null, { sealed: () => true });

    lanes.holdReads(true);
    lanes.write(C, body(C, 2, `${C}-h1`));
    const refresh = projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: C });
    await tick();
    const posting = scoped('pinboard', 'postRequest', { intent: 'ask', text: 'na de wissel' });
    await tick();
    lanes.letAllThrough();
    await refresh;
    await posting;
    expect(written, 'the board post was sealed under the old version').toEqual(['v2:na de wissel']);
  });

  it('a message written to the circle\'s pod waits too, and is sealed under the new version', async () => {
    const { store, lanes } = await setUp();
    let kept = strategyOver(store, C);
    store.onNewerVersion(() => { kept = null; });
    const rows = [];
    const podClient = { read: async () => null, write: async (_ref, body) => { rows.push(String(body)); }, list: async () => [], remove: async () => {} };
    const { circlePodWrite } = createCirclePodCustody({
      ensureCirclePod: async () => ({ podClient }),
      policyFor: async () => ({ pod: 'shared', storagePosture: 'p2' }),
      sealStrategyFor: async () => { if (!kept) kept = strategyOver(store, C); return kept; },
    });
    lanes.holdReads(true);
    lanes.write(C, body(C, 2, `${C}-h1`));
    const refresh = projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: C });
    await tick();
    const writing = circlePodWrite(C, { circleId: C, msgId: 'm1', ts: 1, text: 'na de wissel' });
    await tick();
    lanes.letAllThrough();
    await refresh;
    await writing;
    expect(rows.map((r) => r.slice(0, 3)), 'the pod row was sealed under the old version').toEqual(['v2:']);
  });

  it('a seal with no refresh running for its circle does not wait (a refresh of another circle is no reason)', async () => {
    const { store, lanes } = await setUp();
    const kept = strategyOver(store, C);
    lanes.holdReads(true);
    lanes.write(D, body(D, 2, `${D}-h1`));
    const other = projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: D });   // held until the end
    expect(keyRefreshInFlight({ store, circleId: C }), 'no refresh of this circle runs').toBeNull();
    let done = null;
    sealWithNewest(kept, 'gewoon', async () => strategyOver(store, C)).then((v) => { done = v; });
    await tick();
    expect(done, 'the seal waited on a refresh it has nothing to do with').toBe('v1:gewoon');
    lanes.letAllThrough();
    await other;
  });

  it('a refresh that does not end in time refuses the seal, never the old version', async () => {
    const { store, lanes } = await setUp();
    const kept = strategyOver(store, C);
    lanes.holdReads(true);
    lanes.write(C, body(C, 2, `${C}-h1`));
    const refresh = projectKeyEventsIntoStore({ rail: lanes.rail, store, circleId: C });
    await expect(sealWithNewest(kept, 'te vroeg', async () => strategyOver(store, C), { waitMs: 20 })).rejects.toThrow(SEALED_KEY_NOT_READY);
    lanes.letAllThrough();
    await refresh;
  });
});
