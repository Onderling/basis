/**
 * A TAP ASKS THE CIRCLE'S BOX WHEN THE POSTER IS AWAY (decision 2026-12-23: the box keeps a circle's files and answers a
 * member's ask). The asking side asked the poster alone (`circleMediaAskArgs`: `to: [posterRef]`), so with the poster's
 * device off nobody answered, though the box held the file. The real box (`device-runner.mjs`) in Ann's circle over a
 * real relay: Ann's file reaches the box alone (Bob was away), Ann's device goes off, and Bob's tap (`openCircleCardLine`,
 * the path web's card and the phone's card open through) asks Ann, hears nothing, asks the box, and the file opens.
 *
 * The file is one the circle fans (under the fan's cap): a file over it stays on the poster's device, and nothing carries
 * it to the box (the box keeps an unasked file only under the cap, as every member does).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { readRoster } from './support/pairRealAgents.js';
import { boxInAnnsCircle, botRow, soon } from './support/boxInACircle.js';
import { createFanMediaBucket, circleFileId } from '../src/v2/circleMediaFan.js';
import { openCircleCardLine } from '../src/v2/circleFileView.js';

const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

/**
 * Does the box HEAR Bob: it answers his catch-up (a box that does not yet hold Bob's circle address refuses his key, and
 * then his tap's ask too). The box learns that address from Ann, the admin, who tells a newcomer where every member is;
 * her word waits on her device until the box answers there, so she must not go away before it has left.
 */
async function boxHears(bob, C, boxAddress, { timeout = 60_000 } = {}) {
  const lane = bob.agent.itemsRail?.entryKind;
  const was = bob.agent.restoreCatchUpAnswered;
  let done; const answered = new Promise((go) => { done = go; });
  bob.agent.restoreCatchUpAnswered = (circleId, kind, ...rest) => {
    if (circleId === C && kind === lane) done(true);
    return was?.(circleId, kind, ...rest);
  };
  try {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      await bob.itemsCatchUp.requestFrom(boxAddress, C);
      if (await Promise.race([answered, new Promise((go) => { setTimeout(() => go(false), 5_000); })])) return true;
    }
    return false;
  } finally { bob.agent.restoreCatchUpAnswered = was; }
}

describe('a tap on a file whose poster is away', () => {
  let walk;
  afterEach(async () => { await walk?.stop(); walk = null; });

  it("Ann's device is off: Bob's tap asks her, hears nothing, asks the box, and the file opens on his device", async () => {
    walk = await boxInAnnsCircle('away');
    const { ann, bob, C } = walk;
    const box = botRow(await readRoster(ann, C));
    const bucket = createFanMediaBucket({ blobs: ann.circleMediaBlobs, circleId: C,
      fan: ({ key, sealed }) => ann.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed, to: [box.webid] }) });
    const file = new Uint8Array(20 * 1024).map((_, i) => (i * 7) % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    const kept = path.join(walk.dataDir, 'circle-files');
    expect(await soon(() => existsSync(kept) && readdirSync(kept).length > 0), 'the box kept nothing').toBe(true);
    // Bob can address the box (its row and the circle address it proved there), and his roster says it is the box
    expect(await soon(async () => botRow(await readRoster(bob, C))?.circleAddress, 60_000), 'Bob never learned the box\'s circle address').toBe(true);
    // the tap asks the rows the fold PROVED a function (circleBoxRefs), never a row's own word
    expect(botRow(await readRoster(bob, C))?.provenKind, 'Bob\'s roster does not prove the box a function').toBe('function');
    const posterRef = ann.agent.circleSelf(C)?.webid;
    expect(typeof posterRef).toBe('string');
    // …and the box hears Bob (it holds his circle address, which Ann told it): only then does Ann's device go off
    expect(await boxHears(bob, C, botRow(await readRoster(bob, C)).circleAddress), `the box never answered Bob, so it does not hold his address (Ann's word to it did not arrive)\nthe box log, last 30 lines:\n${walk.out().split('\n').slice(-30).join('\n')}`).toBe(true);
    // Ann's device goes off
    await walk.away('ann');
    expect(bob.circleMediaBlobs.m.has(circleFileId(C, up.key))).toBe(false);

    const his = createFanMediaBucket({ blobs: bob.circleMediaBlobs, circleId: C, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const media = {
      mediaGateway: { bucket: his },
      openFullImage: (line) => openBlob({ ref: line, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) }),
    };
    const r = await openCircleCardLine({ media, line: up.manifestLine, circleId: C, posterRef,
      callSkill: (app, op, args, ctx) => bob.agent.callSkill(app, op, args, ctx), waitMs: 45_000, stepMs: 500, boxAfterMs: 3_000 });
    expect(r.error, `the file did not open (${r.error}: ${r.error === 'asked' ? 'asked, and no answer came in the wait' : 'not on this device'}); the copies Bob refused: ${bob.circleMediaRefused.join(',') || 'none'}\nthe box log, last 30 lines:\n${walk.out().split('\n').slice(-30).join('\n')}`).toBeUndefined();
    expect(r.res.bytes[777]).toBe(file[777]);
  }, 400_000);
});
