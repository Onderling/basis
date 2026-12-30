/**
 * THE BOX KEEPS A CIRCLE'S FILES, AND ANSWERS A MEMBER WHO MISSED ONE (Frits 2026-12-23: before the alpha). The real box
 * (`device-runner.mjs`) in Ann's circle over a real relay: Ann's file reaches the box alone (Bob was away), the box keeps
 * it on disk, sealed at rest; Bob asks the box, which answers him through the same doors the shells compose
 * (circleMediaDoors), and the file opens on his device.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { readRoster } from './support/pairRealAgents.js';
import { boxInAnnsCircle, botRow, soon } from './support/boxInACircle.js';
import { createFanMediaBucket, circleFileId } from '../src/v2/circleMediaFan.js';

// a test seal (the real one's sentinel, the text in base64): this walk is about the keeping and the answer
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

describe('the box keeps a circle file and answers a member who missed it', () => {
  let walk; let ann; let bob; let C; let dataDir;
  const out = () => walk.out();
  beforeAll(async () => {
    walk = await boxInAnnsCircle('files');
    ({ ann, bob, C, dataDir } = walk);
  }, 300_000);
  afterAll(async () => { await walk?.stop(); });

  it("Ann's file reaches the box alone; the box keeps it sealed on disk; Bob asks the box and it opens on his device", async () => {
    const box = botRow(await readRoster(ann, C));
    // Bob was away: Ann's fan reaches the box alone
    const bucket = createFanMediaBucket({ blobs: ann.circleMediaBlobs, circleId: C,
      fan: ({ key, sealed }) => ann.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed, to: [box.webid] }) });
    const file = new Uint8Array(20 * 1024).map((_, i) => (i * 11) % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    const kept = path.join(dataDir, 'circle-files');
    expect(await soon(() => existsSync(kept) && readdirSync(kept).length > 0), `the box kept nothing:\n${out().split('\n').filter((l) => /circle-file|media|refused/i.test(l)).slice(-20).join('\n')}`).toBe(true);
    // sealed at rest: the stored text is not the sealed text that came
    const stored = readdirSync(kept).map((f) => readFileSync(path.join(kept, f), 'utf8'));
    const came = ann.circleMediaBlobs.m.get(circleFileId(C, up.key));
    expect(typeof came).toBe('string');
    expect(stored.some((v) => v.includes(came.slice(4, 200)))).toBe(false);
    expect(bob.circleMediaBlobs.m.has(circleFileId(C, up.key))).toBe(false);

    // Bob asks only once he can ADDRESS the box: its row on his roster AND the circle address it proved there. The row
    // comes with the membership statement, the address with its announcement, and on a slow run the second lands later:
    // an ask before it never leaves Bob ("recipient-pubkey-unknown", CI 2026-12-23, three PRs and one merge group).
    expect(await soon(async () => botRow(await readRoster(bob, C))?.circleAddress, 60_000),
      `Bob never learned the box's circle address; his row for it: ${JSON.stringify(botRow(await readRoster(bob, C)))}`).toBe(true);
    const asked = await bob.agent.callSkill('pinboard', 'askCircleMedia', { groupId: C, key: up.key, digest: up.manifestLine.enc.digest, to: [box.webid] });
    expect(asked?.error, JSON.stringify(asked)).toBeUndefined();
    // A red here has happened about once in twenty runs (2026-12-23) with no box line about a request: the message names
    // which side stopped (Bob's ask as the fan answered it: sent, to which address, written or not; then the box's whole
    // log tail, not only its file lines), so the next red says where the request was lost.
    expect(await soon(() => bob.circleMediaBlobs.m.has(circleFileId(C, up.key)), 45_000),
      `the box did not answer Bob; Bob refused: ${bob.circleMediaRefused.join(',')}\nBob's ask: ${JSON.stringify(asked)}\n`
      + `the box's roster row (Ann's roster): ${JSON.stringify(box)}\nthe box log, last 40 lines:\n${out().split('\n').slice(-40).join('\n')}`).toBe(true);
    const his = createFanMediaBucket({ blobs: bob.circleMediaBlobs, circleId: C, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect(bytes[777]).toBe(file[777]);
  }, 120_000);
});
