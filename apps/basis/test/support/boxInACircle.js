/**
 * A REAL BOX IN ANN'S CIRCLE, with Bob in it too: the box (`bin/device-runner.mjs`) spawned over a real relay, Ann its
 * admin, who invites it into her circle C and says yes, and Bob a member. One setup for every walk about the box's place
 * in a circle (the files it keeps and answers for), so none of them leans on another's box.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { startJourneyRelay } from './testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown, createCircle, joinExistingCircle, readRoster, bindCircleAddresses } from './pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { buildCircleInviteUri } from '../../src/v2/circleInvite.js';
import { decodeContactCard as decodeCardBody } from '@onderling-app/pinboard/lib/contactCard';
import { addBoxCard } from './addBoxCard.js';

const RUNNER = fileURLToPath(new URL('../../bin/device-runner.mjs', import.meta.url));
const cardFrom = (stdout) => { const m = /onderling-contact:\/\/([A-Za-z0-9_-]+)/.exec(stdout); return m ? decodeCardBody(m[1]) : null; };
const botTurns = async (node) => (await node.contactThreadChannel.rehydrateAll()).filter((t) => t.origin === 'bot');
/** The box's row on a roster: the handle it joins with. */
export const botRow = (members) => members.find((m) => /^huisbot/.test(String(m.handle ?? ''))) ?? null;
export const soon = (fn, timeout = 30_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 300 }).catch(() => null);

/**
 * @param {string} tag  names the data folder and the two people's nodes
 * @returns {Promise<{relay: object, dataDir: string, out: () => string, ann: object, bob: object, C: string, stop: () => Promise<void>, away: (who: 'ann'|'bob') => Promise<void>}>}
 */
export async function boxInAnnsCircle(tag) {
  const relay = await startJourneyRelay();
  const dataDir = mkdtempSync(path.join(tmpdir(), `basis-box-${tag}-`));
  let out = '';
  const child = spawn(process.execPath, [RUNNER, '--data-dir', dataDir], {
    env: {
      PATH: process.env.PATH, HOME: dataDir,
      ONDERLING_RELAY_URL: relay.url, BASIS_VAULT_PASSPHRASE: 'test-only-passphrase',
      ONDERLING_PROFILE_KIND: 'function', ONDERLING_PRIMARY_DEVICE: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (b) => { out += String(b); });
  child.stderr.on('data', (b) => { out += String(b); });
  let ann = null; let bob = null;
  const stop = async () => {
    try { child.kill('SIGTERM'); } catch { /* gone */ }
    await teardown(ann, bob);
    try { await relay.close?.(); } catch { /* */ }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* */ }
  };
  expect(await until(async () => (out.includes('device-runner: up') ? true : null), { timeout: 90_000, step: 250 }), `the runner never came up:\n${out.slice(-1500)}`).toBe(true);
  ann = await bootRealAgentNode(`ann-${tag}`, { contactChannel: true, itemsLane: true });
  bob = await bootRealAgentNode(`bob-${tag}`, { itemsLane: true });
  await connectNodesOverRelay([ann, bob], { relayUrl: relay.url });
  let C;
  await createCircle(ann, { setId: (id) => { C = id; }, name: 'Huize Rood', purpose: 'samen het huis' });
  const bj = await joinExistingCircle(ann, bob, { groupId: C, handle: 'bob' });
  expect(bj.joined?.ok, `Bob did not join: ${JSON.stringify(bj.joined)}`).toBe(true);
  await bindCircleAddresses([ann, bob], C);
  await Promise.all([ann, bob].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: C })));
  // Ann is the bot's admin, then invites it into her circle and says yes
  const card = cardFrom(out);
  const send = (text) => ann.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text }).sent;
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
  // a person goes away: their node stops (and is not stopped again at the end)
  const away = async (who) => {
    if (who === 'ann') { await teardown(ann); ann = null; } else if (who === 'bob') { await teardown(bob); bob = null; }
  };
  return { relay, dataDir, out: () => out, ann, bob, C, stop, away };
}
