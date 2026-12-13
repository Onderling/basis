/**
 * A PHOTO THROUGH A MEDIA GATEWAY KEPT FROM BEFORE A ROTATION. The composition holds on to the strategy's `seal`
 * (`sealer`), so one a caller still has in hand when a newer key version is stored would seal the photo under the key
 * a removed member holds. The shells drop what they kept; what is in hand already (a photo being resized while the
 * rotation arrives) is stopped by the strategy itself. Here the upload goes the whole way: the embed handler, the real
 * gateway, the real key store and wrapper, real group keys. Nothing may reach the bucket.
 */
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { AgentIdentity } from '@onderling/core';
import { KEY_EVENT_KIND } from '@onderling/pod-client';
import { generateGroupKey, makeGroupSealer, makeGroupOpener } from '@onderling/pod-client/sealing';
import { b64uToBytes } from '@onderling/blob-gateway';
import { createKeyEventStore, wrapStrategyWithKeyEventFold, SEALED_KEY_OUTDATED } from '../../src/v2/keyEventStore.js';
import { createCircleMediaGateway, makeDevMediaBucket } from '../../src/v2/circleMediaGateway.js';
import { createMediaEmbed } from '../../src/core/handlers/mediaEmbed.js';

const CIRCLE = 'kept-media';
const PHOTO = Buffer.from('a photo of the garden').toString('base64');
const THUMB = Buffer.from('its thumbnail').toString('base64');
const t = (key, params) => (params?.error ? `${key}: ${params.error}` : key);

/** One circle: its key store, its current group key, a bucket that counts, and the shells' getter (the wrapped strategy). */
function circle() {
  const store = createKeyEventStore();
  const bucket = makeDevMediaBucket();
  const puts = [];
  const counting = { ...bucket, put: async (key, text) => { puts.push(text); return bucket.put(key, text); } };
  let key = null; let version = 0;
  const rotate = () => {
    key = generateGroupKey(); version += 1;
    store.record(CIRCLE, { kind: KEY_EVENT_KIND, sealed: `v${version}`, version, groupId: CIRCLE, recipients: ['anna'] });
    return key;
  };
  const getSealStrategy = async () => wrapStrategyWithKeyEventFold(
    { seal: makeGroupSealer(key), open: makeGroupOpener(key) },
    { listEvents: () => store.list(CIRCLE), groupId: CIRCLE, privateKey: 'unused: no version is opened from the log here' },
  );
  const compose = (extra = {}) => createCircleMediaGateway({ circleId: CIRCLE, getSealStrategy, localActor: 'anna', bucket: counting, ...extra });
  return { rotate, compose, puts };
}

/** Post a photo through a composition, as the shells do; `whileEncoding` runs while the picture is being resized. */
const post = (composition, whileEncoding = () => {}) => createMediaEmbed({}, {
  file: { name: 'garden.jpg', type: 'image/jpeg', dataB64: PHOTO },
  encodeImage: async () => { await whileEncoding(); return { mime: 'image/jpeg', dataB64: PHOTO, width: 4, height: 3, thumbnail: `data:image/jpeg;base64,${THUMB}` }; },
  mediaGateway: composition.mediaGateway, localActor: 'anna', t,
});
const text = (sealed, key) => Buffer.from(b64uToBytes(makeGroupOpener(key)(sealed))).toString();

describe('a photo through a media gateway kept from before a rotation', () => {
  it('is refused and nothing reaches the bucket; through one composed again it goes out under the new key, which the old key does not open', async () => {
    const c = circle();
    const oldKey = c.rotate();
    const kept = await c.compose();
    // the harness can upload at all: before the rotation the kept gateway seals under the first key
    expect((await post(kept)).kind).toBe('media-card');
    expect(text(c.puts[0], oldKey)).toBe('a photo of the garden');

    const newKey = c.rotate();
    const refused = await post(kept);
    expect(refused).toMatchObject({ ok: false });
    expect(refused.error).toContain(SEALED_KEY_OUTDATED);
    expect(c.puts, 'a photo reached the bucket through the kept gateway').toHaveLength(1);

    const sent = await post(await c.compose());
    expect(sent.kind).toBe('media-card');
    expect(c.puts).toHaveLength(2);
    expect(text(c.puts[1], newKey)).toBe('a photo of the garden');
    expect(() => text(c.puts[1], oldKey), 'the old key opens the photo').toThrow();
    expect(text(sent.snapshot.source.enc.thumb, newKey)).toBe('its thumbnail');
    expect(() => text(sent.snapshot.source.enc.thumb, oldKey), 'the old key opens the thumbnail').toThrow();
  });

  it('a rotation that arrives while the picture is being resized stops that upload', async () => {
    const c = circle();
    c.rotate();
    const inHand = await c.compose();
    const refused = await post(inHand, () => { c.rotate(); });
    expect(refused).toMatchObject({ ok: false });
    expect(refused.error).toContain(SEALED_KEY_OUTDATED);
    expect(c.puts).toEqual([]);
  });

  it('a kept gateway to a deployed bucket is stopped before anything goes to the edge', async () => {
    const c = circle();
    c.rotate();
    const asked = [];
    const kept = await c.compose({ remote: {
      gateUrl: 'https://relay.test/blob-gate', identity: new AgentIdentity({ seed: crypto.randomBytes(32) }), memberActors: ['bea'],
      fetch: async (url) => { asked.push(url); return { ok: false, status: 503, json: async () => ({}), text: async () => '' }; },
    } });
    // the harness reaches the edge at all: before the rotation it is asked (and answers 503)
    expect(await post(kept)).toMatchObject({ ok: false });
    expect(asked.length).toBeGreaterThan(0);
    const before = asked.length;
    c.rotate();
    expect((await post(kept)).error).toContain(SEALED_KEY_OUTDATED);
    expect(asked, 'the edge was asked for the kept gateway').toHaveLength(before);
  });
});
