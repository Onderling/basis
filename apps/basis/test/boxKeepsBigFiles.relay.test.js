/**
 * A FILE OVER THE FAN'S CAP REACHES THE BOX TOO (Frits 2026-12-29: "yes definitely, when the box works as a always on
 * companion"). A circle fans a file under its cap (about 94 KB) to every member; a bigger one stayed on the poster's
 * device alone, so with the poster away nobody could give it, though the box is on all along. Now the bucket carries a
 * file over the cap, up to the asked limit (5 MB), to the circle's box members alone, and the box keeps it.
 *
 * The real box (`device-runner.mjs`) in Ann's circle over a real relay: Ann posts a ~200 KB file through the fan bucket
 * as a shell composes it (`boxes`: the circle's proven box members), Ann's device goes off, and Bob's tap
 * (`openCircleCardLine`) asks Ann, hears nothing, asks the box, and the file opens.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { readRoster } from './support/pairRealAgents.js';
import { boxInAnnsCircle, botRow, soon } from './support/boxInACircle.js';
import { createFanMediaBucket, circleFileId, circleBoxRefs, FAN_FILE_MAX_BYTES } from '../src/v2/circleMediaFan.js';
import { openCircleCardLine } from '../src/v2/circleFileView.js';

const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

describe('a circle file over the fan cap, its poster away', () => {
  let walk;
  afterEach(async () => { await walk?.stop(); walk = null; });

  it("Ann posts a ~200 KB file and goes off: the box kept it, and Bob's tap gets it from the box", async () => {
    walk = await boxInAnnsCircle('big');
    const { ann, bob, C } = walk;
    expect(botRow(await readRoster(ann, C))?.provenKind, 'Ann\'s roster does not prove the box a function').toBe('function');
    const call = (app, op, args) => ann.agent.callSkill(app, op, args);
    const fanned = [];
    // as a shell composes it: the fan op with `to` passed through, the box members from the circle's roster
    const bucket = createFanMediaBucket({ blobs: ann.circleMediaBlobs, circleId: C,
      fan: ({ key, sealed, to }) => { fanned.push(to ?? 'all'); return call('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed, ...(to ? { to } : {}) }); },
      boxes: async () => circleBoxRefs((await call('pinboard', 'listGroupMembers', { groupId: C }))?.members) });
    const file = new Uint8Array(200 * 1024).map((_, i) => (i * 7) % 251);
    expect(file.length).toBeGreaterThan(FAN_FILE_MAX_BYTES);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    const kept = path.join(walk.dataDir, 'circle-files');
    expect(await soon(() => existsSync(kept) && readdirSync(kept).length > 0, 90_000),
      `the box kept nothing (fanned: ${JSON.stringify(fanned)})\nthe box log, last 30 lines:\n${walk.out().split('\n').slice(-30).join('\n')}`).toBe(true);
    // the big file went to the box alone, never to every member
    expect(fanned).toEqual([[botRow(await readRoster(ann, C)).webid]]);
    expect(bob.circleMediaBlobs.m.has(circleFileId(C, up.key)), 'a file over the cap reached Bob unasked').toBe(false);
    expect(await soon(async () => botRow(await readRoster(bob, C))?.circleAddress, 60_000), 'Bob never learned the box\'s circle address').toBe(true);
    const posterRef = ann.agent.circleSelf(C)?.webid;
    // the box hears Bob only once Ann told it his circle address: a catch-up from Bob that the box answers proves it
    const boxAddr = botRow(await readRoster(bob, C)).circleAddress;
    const lane = bob.agent.itemsRail?.entryKind;
    const was = bob.agent.restoreCatchUpAnswered;
    let heard = false;
    bob.agent.restoreCatchUpAnswered = (cid, kind, ...rest) => { if (cid === C && kind === lane) heard = true; return was?.(cid, kind, ...rest); };
    expect(await soon(async () => { if (!heard) await bob.itemsCatchUp.requestFrom(boxAddr, C); return heard; }, 60_000), 'the box never answered Bob').toBe(true);
    bob.agent.restoreCatchUpAnswered = was;
    await walk.away('ann');

    const his = createFanMediaBucket({ blobs: bob.circleMediaBlobs, circleId: C, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const media = {
      mediaGateway: { bucket: his },
      openFullImage: (line) => openBlob({ ref: line, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) }),
    };
    const r = await openCircleCardLine({ media, line: up.manifestLine, circleId: C, posterRef,
      callSkill: (app, op, args, ctx) => bob.agent.callSkill(app, op, args, ctx), waitMs: 60_000, stepMs: 500, boxAfterMs: 3_000 });
    expect(r.error, `the file did not open (${r.error}); the copies Bob refused: ${bob.circleMediaRefused.join(',') || 'none'}\nthe box log, last 30 lines:\n${walk.out().split('\n').slice(-30).join('\n')}`).toBeUndefined();
    expect(r.res.bytes.length).toBe(file.length);
    expect(r.res.bytes[150_000]).toBe(file[150_000]);
  }, 500_000);
});
