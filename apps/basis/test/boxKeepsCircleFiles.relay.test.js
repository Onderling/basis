/**
 * THE BOX KEEPS A CIRCLE'S FILES, AND ANSWERS A MEMBER WHO MISSED ONE (Frits 2026-12-23: before the alpha). The real box
 * (`device-runner.mjs`) in Ann's circle over a real relay: Ann's file reaches the box alone (Bob was away), the box keeps
 * it on disk, sealed at rest; Bob asks the box, which answers him through the same doors the shells compose
 * (circleMediaDoors), and the file opens on his device.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown, createCircle, joinExistingCircle, readRoster, bindCircleAddresses } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { buildCircleInviteUri } from '../src/v2/circleInvite.js';
import { decodeContactCard as decodeCardBody } from '@onderling-app/pinboard/lib/contactCard';
import { addBoxCard } from './support/addBoxCard.js';
import { createFanMediaBucket, circleFileId } from '../src/v2/circleMediaFan.js';

const RUNNER = fileURLToPath(new URL('../bin/device-runner.mjs', import.meta.url));
const cardFrom = (stdout) => { const m = /onderling-contact:\/\/([A-Za-z0-9_-]+)/.exec(stdout); return m ? decodeCardBody(m[1]) : null; };
const botTurns = async (node) => (await node.contactThreadChannel.rehydrateAll()).filter((t) => t.origin === 'bot');
const botRow = (members) => members.find((m) => /^huisbot/.test(String(m.handle ?? ''))) ?? null;
const soon = (fn, timeout = 30_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 300 }).catch(() => null);
// a test seal (the real one's sentinel, the text in base64): this walk is about the keeping and the answer
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

describe('the box keeps a circle file and answers a member who missed it', () => {
  let relay; let dataDir; let child; let out = ''; let ann; let bob; let send; let C;

  beforeAll(async () => {
    relay = await startJourneyRelay();
    dataDir = mkdtempSync(path.join(tmpdir(), 'basis-box-files-'));
    child = spawn(process.execPath, [RUNNER, '--data-dir', dataDir], {
      env: {
        PATH: process.env.PATH, HOME: dataDir,
        ONDERLING_RELAY_URL: relay.url, BASIS_VAULT_PASSPHRASE: 'test-only-passphrase',
        ONDERLING_PROFILE_KIND: 'function', ONDERLING_PRIMARY_DEVICE: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (b) => { out += String(b); });
    child.stderr.on('data', (b) => { out += String(b); });
    expect(await until(async () => (out.includes('device-runner: up') ? true : null), { timeout: 90_000, step: 250 }), `the runner never came up:\n${out.slice(-1500)}`).toBe(true);
    ann = await bootRealAgentNode('ann', { contactChannel: true, itemsLane: true });
    bob = await bootRealAgentNode('bob', { itemsLane: true });
    await connectNodesOverRelay([ann, bob], { relayUrl: relay.url });
    await createCircle(ann, { setId: (id) => { C = id; }, name: 'Huize Rood', purpose: 'samen het huis' });
    const bj = await joinExistingCircle(ann, bob, { groupId: C, handle: 'bob' });
    expect(bj.joined?.ok, `Bob did not join: ${JSON.stringify(bj.joined)}`).toBe(true);
    await bindCircleAddresses([ann, bob], C);
    await Promise.all([ann, bob].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: C })));
    // Ann is the bot's admin, then invites it into her circle and says yes
    const card = cardFrom(out);
    send = (text) => ann.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text }).sent;
    const code = /\/start ([0-9a-f]{16}-[0-9a-f]{12})/.exec(out)?.[1];
    await addBoxCard(ann, out);
    await send(`/start ${code}`);
    expect(await soon(async () => (await botTurns(ann)).length >= 1), `Ann was not let in:\n${out.slice(-1200)}`).toBe(true);
    const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => ann.agent.callSkill(a, o, x), circleId: C, adminPeerAddr: ann.pubKey, forFunction: true });
    const before = (await botTurns(ann)).length;
    await send(`/kring ${invite.uri}`);
    const question = await until(async () => (await botTurns(ann)).slice(before).find((t) => /\/kring ja \S+/.test(t.text ?? '')) ?? null, { timeout: 30_000, step: 500 });
    await send(/\/kring ja \S+/.exec(question.text)[0].replace(/\)$/, ''));
    // Ann's roster is what her fan reads; Bob's view of the box is waited for where he needs it, before he asks
    expect(await soon(async () => botRow(await readRoster(ann, C)), 60_000), `the box is not on Ann's roster:\n${out.slice(-2000)}`).toBe(true);
  }, 300_000);

  afterAll(async () => {
    try { child?.kill('SIGTERM'); } catch { /* gone */ }
    await teardown(ann, bob);
    try { await relay?.close?.(); } catch { /* */ }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* */ }
  });

  it("Ann's file reaches the box alone; the box keeps it sealed on disk; Bob asks the box and it opens on his device", async () => {
    const box = botRow(await readRoster(ann, C));
    // Bob was away: Ann's fan reaches the box alone
    const bucket = createFanMediaBucket({ blobs: ann.circleMediaBlobs, circleId: C,
      fan: ({ key, sealed }) => ann.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed, to: [box.webid] }) });
    const file = new Uint8Array(20 * 1024).map((_, i) => (i * 11) % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    const kept = path.join(dataDir, 'circle-files');
    expect(await soon(() => existsSync(kept) && readdirSync(kept).length > 0), `the box kept nothing:\n${out.split('\n').filter((l) => /circle-file|media|refused/i.test(l)).slice(-20).join('\n')}`).toBe(true);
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
    const asked = await bob.agent.callSkill('pinboard', 'askCircleMedia', { groupId: C, key: up.key, to: [box.webid] });
    expect(asked?.error, JSON.stringify(asked)).toBeUndefined();
    // A red here has happened about once in twenty runs (2026-12-23) with no box line about a request: the message names
    // which side stopped (Bob's ask as the fan answered it: sent, to which address, written or not; then the box's whole
    // log tail, not only its file lines), so the next red says where the request was lost.
    expect(await soon(() => bob.circleMediaBlobs.m.has(circleFileId(C, up.key)), 45_000),
      `the box did not answer Bob; Bob refused: ${bob.circleMediaRefused.join(',')}\nBob's ask: ${JSON.stringify(asked)}\n`
      + `the box's roster row (Ann's roster): ${JSON.stringify(box)}\nthe box log, last 40 lines:\n${out.split('\n').slice(-40).join('\n')}`).toBe(true);
    const his = createFanMediaBucket({ blobs: bob.circleMediaBlobs, circleId: C, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect(bytes[777]).toBe(file[777]);
  }, 120_000);
});
