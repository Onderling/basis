/**
 * A PHOTO WAITS FOR THE KEY REFRESH THAT IS RUNNING, as a post's words do (sealWaitsForKeyRefresh.test.js). After a
 * removal the rotation's statement is in the device's key lane a while before its key store shows it; a photo sealed in
 * that moment went out under the version the removed member still holds. The media gateway now waits for the refresh
 * of its circle (the same `settleKeyRefresh`, bounded), then seals under the newest; a refresh that does not end in time
 * refuses the photo (never the old key); with no refresh running nothing waits. Both ways a photo is sealed go through
 * it: a photo posted (the embed handler) and a picture re-sealed into a circle (`resealMediaRefForCircle`). Real
 * gateway, real key store and wrapper, real group keys.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { KEY_EVENT_KIND } from '@onderling/pod-client';
import { generateGroupKey, makeGroupSealer, makeGroupOpener } from '@onderling/pod-client/sealing';
import { b64uToBytes } from '@onderling/blob-gateway';
import { createKeyEventStore, wrapStrategyWithKeyEventFold } from '../../src/v2/keyEventStore.js';
import { createCircleMediaGateway, makeDevMediaBucket } from '../../src/v2/circleMediaGateway.js';
import { createMediaEmbed } from '../../src/core/handlers/mediaEmbed.js';
import { resealMediaRefForCircle } from '../../src/v2/profileMediaReseal.js';

const PHOTO = Buffer.from('a photo of the garden').toString('base64');
const THUMB = Buffer.from('its thumbnail').toString('base64');
const t = (key, params) => (params?.error ? `${key}: ${params.error}` : key);
const tick = () => new Promise((res) => setTimeout(res, 5));

/** One circle: its key store, its group key, a bucket that keeps what was put, and a refresh the test holds open. */
function circle(id) {
  const store = createKeyEventStore();
  const bucket = makeDevMediaBucket();
  const puts = [];
  const counting = { ...bucket, put: async (key, text) => { puts.push(text); return bucket.put(key, text); } };
  let key = null; let version = 0;
  let refresh = null;   // the refresh of this circle's store running now (a promise), or null
  const rotate = () => {
    key = generateGroupKey(); version += 1;
    store.record(id, { kind: KEY_EVENT_KIND, sealed: `v${version}`, version, groupId: id, recipients: ['anna'] });
    return key;
  };
  // a rotation is in the lane; its refresh is slow: the store shows it only when the test lets the refresh end
  const startRefresh = () => {
    let end; refresh = new Promise((res) => { end = res; });
    return { end: () => { const k = rotate(); refresh = null; end(); return k; } };
  };
  const getSealStrategy = async () => wrapStrategyWithKeyEventFold(
    { seal: makeGroupSealer(key), open: makeGroupOpener(key) },
    { listEvents: () => store.list(id), groupId: id, privateKey: 'unused: no version is opened from the log here', refreshInFlight: () => refresh },
  );
  const compose = (extra = {}) => createCircleMediaGateway({ circleId: id, getSealStrategy, localActor: 'anna', bucket: counting, ...extra });
  return { rotate, startRefresh, compose, puts, fetchPresigned: (url) => bucket.fetchPresigned(url) };
}

const post = (composition) => createMediaEmbed({}, {
  file: { name: 'garden.jpg', type: 'image/jpeg', dataB64: PHOTO },
  encodeImage: async () => ({ mime: 'image/jpeg', dataB64: PHOTO, width: 4, height: 3, thumbnail: `data:image/jpeg;base64,${THUMB}` }),
  mediaGateway: composition.mediaGateway, localActor: 'anna', t,
});
const text = (sealed, key) => Buffer.from(b64uToBytes(makeGroupOpener(key)(sealed))).toString();

describe('a photo and the key refresh running for its circle', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a photo posted while the rotation is in the lane but not yet in the store goes out under the NEW key', async () => {
    const c = circle('garden');
    const oldKey = c.rotate();
    const kept = await c.compose();
    const refresh = c.startRefresh();
    const posting = post(kept);
    await tick();
    expect(c.puts, 'nothing is put while the refresh runs').toHaveLength(0);
    const newKey = refresh.end();
    const sent = await posting;
    expect(sent.kind).toBe('media-card');
    expect(text(c.puts[0], newKey)).toBe('a photo of the garden');
    expect(() => text(c.puts[0], oldKey), 'the key the removed member holds opens the photo').toThrow();
    expect(text(sent.snapshot.source.enc.thumb, newKey)).toBe('its thumbnail');
  });

  it('a picture re-sealed into the circle in that moment goes out under the new key too', async () => {
    const own = circle('own');
    own.rotate();
    const self = await own.compose();
    const ref = (await post(self)).snapshot.source;
    // the re-seal reads the source through the gate and fetches it (in a browser a presigned URL; here the dev bucket)
    vi.stubGlobal('fetch', (url) => own.fetchPresigned(url));
    const c = circle('garden');
    const oldKey = c.rotate();
    const kept = await c.compose();
    const refresh = c.startRefresh();
    const resealing = resealMediaRefForCircle({ ref, selfComposition: self, circleComposition: kept });
    await tick();
    expect(c.puts).toHaveLength(0);
    const newKey = refresh.end();
    expect(await resealing).toBeTruthy();
    expect(text(c.puts[0], newKey)).toBe('a photo of the garden');
    expect(() => text(c.puts[0], oldKey)).toThrow();
  });

  it('a refresh that does not end in time refuses the photo: nothing reaches the bucket', async () => {
    const c = circle('garden');
    c.rotate();
    const kept = await c.compose({ sealWaitMs: 30 });
    c.startRefresh();
    const refused = await post(kept);
    expect(refused).toMatchObject({ ok: false });
    expect(refused.error).toBe('circle.noticeboard.key_not_ready');   // said in words, never the bare code
    expect(c.puts).toHaveLength(0);
  });

  it('with no refresh running nothing waits', async () => {
    const c = circle('garden');
    const key = c.rotate();
    const kept = await c.compose({ sealWaitMs: 60_000 });
    const sent = await post(kept);
    expect(sent.kind).toBe('media-card');
    expect(text(c.puts[0], key)).toBe('a photo of the garden');
  });
});
