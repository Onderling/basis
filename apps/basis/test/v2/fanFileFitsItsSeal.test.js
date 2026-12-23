/**
 * A PICTURE AT THE FAN CAP FITS THE FAN BUCKET, sealed the way a post seals it.
 *
 * The encoders (web and phone) shrink a picture to FAN_FILE_MAX_BYTES; the bucket weighs the SEALED text the post's
 * composition makes of it. Two layers, one limit: this test sends a picture at the cap through the real path (the
 * circle's media composition, its group seal, the post scope) and pins that it lands and is fanned, and that one a
 * tenth over the cap lands without being fanned (so the fan's allowance is not loose either); a file a tenth over the
 * asked limit (5 MB) is refused. On the phone a picture the encoder made to the old
 * cap was refused at every post ("Couldn't post"): the real seal grows a file far more than the bucket assumed.
 */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { generateGroupKey, makeGroupSealer, makeGroupOpener } from '@onderling/pod-client/sealing';
import { createCircleMediaComposition } from '../../src/v2/circleMediaGateway.js';
import { createFanMediaBucket, FAN_FILE_MAX_BYTES, ASKED_FILE_MAX_BYTES } from '../../src/v2/circleMediaFan.js';
import { scopePinboardCallSkill } from '../../src/v2/circlePinboardScope.js';

async function postPicture(bytes) {
  const key = generateGroupKey();
  const strategy = { seal: makeGroupSealer(key), open: makeGroupOpener(key) };
  const kept = new Map(); let fanned = 0;
  const bucket = createFanMediaBucket({ circleId: 'c1', blobs: { put: async (k, v) => { kept.set(k, v); }, get: async (k) => kept.get(k) ?? null }, fan: async () => { fanned += 1; return { sent: 1 }; } });
  const composition = await createCircleMediaComposition({ circleId: 'c1', getSealStrategy: async () => strategy, localActor: 'webid:me', bucket });
  const getMedia = async () => ({ mediaGateway: composition.mediaGateway, localActor: 'webid:me', t: (k, v) => `${k} ${v?.error ?? ''}` });
  const sent = [];
  const scoped = scopePinboardCallSkill(async (app, op, args) => { sent.push(args); return { ok: true }; }, 'c1', async () => strategy, getMedia);
  // the shape both encoders hand the post (a JPEG's standard base64, a data: thumbnail)
  const picture = { mime: 'image/jpeg', dataB64: randomBytes(bytes).toString('base64'), width: 1280, height: 960, thumbnail: `data:image/jpeg;base64,${randomBytes(2048).toString('base64')}` };
  try {
    await scoped('pinboard', 'postRequest', { intent: 'offer', text: 'foto', attachments: [picture] });
    return { landed: sent.length === 1 && kept.size === 1, fanned };
  } catch (err) { return { landed: false, error: err?.message }; }
}

describe('the fan cap and the bucket agree, through the real seal', () => {
  it('a picture at the cap posts', async () => {
    const r = await postPicture(FAN_FILE_MAX_BYTES);
    expect(r, r.error).toEqual({ landed: true, fanned: 1 });
  });
  it('a picture a tenth over the fan cap posts but is not fanned: it stays with the poster (the allowance is not loose)', async () => {
    const r = await postPicture(Math.ceil(FAN_FILE_MAX_BYTES * 1.1));
    expect(r).toMatchObject({ landed: true, fanned: 0 });
  });
  it('a file a tenth over the asked limit is refused', async () => {
    const r = await postPicture(Math.ceil(ASKED_FILE_MAX_BYTES * 1.1));
    expect(r.landed).toBe(false);
    // said as the plain refusal (media.too_big), never the bucket's internal words
    expect(r.error).toMatch(/too.big/);
    expect(r.error).not.toMatch(/bucket|bytes/);
  });
});
