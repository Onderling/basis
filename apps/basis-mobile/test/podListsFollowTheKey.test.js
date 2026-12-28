/**
 * A CIRCLE'S LISTS ON THE PHONE FOLLOW THE CIRCLE'S KEY. Signed in to a pod, the phone kept one sealed pod data source
 * per circle for its lists, built with the strategy of the moment and never dropped. Two faults followed:
 *   (a) in the moment after a removal's rotation (the lane holds version 2, the key store still shows 1) a list item
 *       was sealed under version 1, which the removed member holds;
 *   (b) once the store showed version 2, the kept strategy refused (`sealed-circle-key-outdated`) and every list write
 *       failed until the app restarted.
 * Hermetic: the circle's content strategy is a stand-in built over the phone's REAL key store (it seals `v<n>:` with
 * the version the store showed when it was built), the pod is a fake fetch that records what is PUT.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { KEY_EVENT_KIND } from '@onderling/pod-client';

vi.mock('../../basis/src/v2/keyEventStore.js', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    // the strategy every shell builds, without a producer: it seals under the version the store shows NOW
    circleContentStrategy: async ({ circleId, listEvents, refreshInFlight }) => {
      const builtWith = Math.max(0, ...listEvents().map((e) => e.version));
      if (!builtWith) return null;
      return real.wrapStrategyWithKeyEventFold(
        { seal: (text) => `v${builtWith}:${text}`, open: (text) => String(text).replace(/^v\d+:/, '') },
        { listEvents, groupId: circleId, privateKey: 'unused: nothing is opened from the log here', refreshInFlight },
      );
    },
  };
});

const { setCirclePodSession, setCircleKeyEventWiring, getCircleLists, recordCircleKeyEvent, refreshCircleKeyEventsFromLane } = await import('../src/core/circlePods.js');
const { makeCircleLists } = await import('@onderling/kring-host/circleLists');
// the agent's circle stores, as a booted phone hands them over (its wiring's `circleStoreFor`)
const circleStores = makeCircleLists().stores;
setCircleKeyEventWiring({ circleStoreFor: (id) => circleStores.getStore(id) });

const POD = 'https://pod.example/anna/';
const keyEvent = (circleId, version) => ({ kind: KEY_EVENT_KIND, sealed: `sealed-${version}`, version, groupId: circleId, recipients: ['a'] });
const laneBody = (circleId, version, parentHash) => ({ kind: 'key-establish', author: 'point', hash: `${circleId}-h${version}`, parentHash, payload: { event: keyEvent(circleId, version) } });

/** A signed-in session whose fetch is a pod that records every body PUT to it (and answers a read with nothing). */
function signedInTo() {
  const puts = [];
  const fetch = async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    if (method === 'PUT' || method === 'POST' || method === 'PATCH') {
      const body = init.body == null ? '' : (typeof init.body === 'string' ? init.body : await new Response(init.body).text());
      puts.push(body);
      return new Response(null, { status: 201, headers: { 'content-type': 'text/plain' } });
    }
    return new Response('', { status: 404, statusText: 'Not Found' });
  };
  setCirclePodSession({ current: { canAuthenticate: () => true, webid: `${POD}profile/card#me`, getAuthenticatedFetch: () => fetch } });
  return { puts };
}
const sealedUnder = (puts, v) => puts.filter((b) => b.startsWith(`v${v}:`));
const SEALED = { storagePosture: 'p2' };

describe('the phone\'s circle lists follow the circle\'s key', () => {
  afterEach(() => { setCirclePodSession(null); });

  it('(b) after a rotation a list write still succeeds, and nothing is sealed under the old version', async () => {
    const C = `lists-b-${Math.random().toString(36).slice(2, 8)}`;
    const { puts } = signedInTo();
    recordCircleKeyEvent(C, keyEvent(C, 1));
    const svc = await getCircleLists(C, SEALED);
    await svc.createList(C, 'boodschappen', 'me');

    recordCircleKeyEvent(C, keyEvent(C, 2));   // the rotation is stored
    const after = await getCircleLists(C, SEALED);
    let made = null; let failed = null;
    try { made = await after.createList(C, 'na de wissel', 'me'); } catch (err) { failed = err?.message ?? String(err); }
    expect(failed, 'a list write after the rotation failed').toBeNull();
    expect(made).toBeTruthy();
    // THE GUARANTEE: a circle's lists have no pod path of their own, so nothing is sealed to a pod under a kept strategy
    expect(puts, 'a list write went to the pod (a lists-only pod path, with a strategy of its own)').toEqual([]);
    const ids = (await after.storeFor(C).list()).map((it) => it.id);
    expect(ids, 'the list did not land in the circle\'s lists service').toContain(made.id);
  });

  it('(a) a list item written while the rotation is in the lane but not yet in the store is not sealed under the old version', async () => {
    const C = `lists-a-${Math.random().toString(36).slice(2, 8)}`;
    const { puts } = signedInTo();
    recordCircleKeyEvent(C, keyEvent(C, 1));
    const svc = await getCircleLists(C, SEALED);
    await svc.createList(C, 'boodschappen', 'me');

    // the removal's rotation lands in the lane; the store's refresh from it is slow (held until the end)
    const waiting = [];
    const rail = { readVerifiedBodies: () => new Promise((res) => waiting.push(() => res({ bodies: [laneBody(C, 1, ''), laneBody(C, 2, `${C}-h1`)] }))) };
    const refresh = refreshCircleKeyEventsFromLane(rail, C);
    await new Promise((res) => { setTimeout(res, 0); });
    const during = await getCircleLists(C, SEALED);
    const writing = during.createList(C, 'in het venster', 'me');
    await new Promise((res) => { setTimeout(res, 0); });
    while (waiting.length) waiting.shift()();
    await refresh;
    let failed = null; let made = null;
    try { made = await writing; } catch (err) { failed = err?.message ?? String(err); }
    expect(failed, 'the list write in the window failed').toBeNull();
    expect(sealedUnder(puts, 1), 'a list item from the window reached the pod sealed under the version the removed member holds').toEqual([]);
    expect(puts, 'a list write went to the pod (a lists-only pod path, with a strategy of its own)').toEqual([]);
    expect((await during.storeFor(C).list()).map((it) => it.id), 'the list did not land in the circle\'s lists service').toContain(made?.id);
  });
});
