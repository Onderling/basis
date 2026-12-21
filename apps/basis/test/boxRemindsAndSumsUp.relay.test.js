/**
 * A household box lets the time pass, and what it promised goes out through its own composition: the host tick runs
 * the reminder tick and the planned rows, and the person hears it on their own door. Each part is proven alone
 * (botReminderTick, botReminders, weekOverview, personWeekOverview); this boots the real runner, so the wiring between
 * them is what is tested.
 *
 * The box takes no clock: its `Date` is moved by a test-only preload (support/boxClock.mjs), set up first and moved
 * after, forward only. The box runs in UTC so the moments read plainly.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown, addCardOf } from './support/pairRealAgents.js';
import { decodeContactCard as decodeCardBody } from '@onderling-app/pinboard/lib/contactCard';
import { addBoxCard } from './support/addBoxCard.js';

const RUNNER = fileURLToPath(new URL('../bin/device-runner.mjs', import.meta.url));
const CLOCK = fileURLToPath(new URL('./support/boxClock.mjs', import.meta.url));
const cardFrom = (stdout) => { const m = /onderling-contact:\/\/([A-Za-z0-9_-]+)/.exec(stdout); return m ? decodeCardBody(m[1]) : null; };
const botSaid = async (node) => (await node.contactThreadChannel.rehydrateAll()).filter((t) => t.origin === 'bot').map((t) => t.text);

const DAY_MS = 86_400_000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
// the day after today (UTC), and the Sunday after that day with the Monday that follows it
const DAY = dayOf(Date.now() + DAY_MS);
const SUNDAY = dayOf(Date.parse(`${DAY}T12:00:00Z`) + (((7 - new Date(`${DAY}T12:00:00Z`).getUTCDay()) % 7) || 7) * DAY_MS);
const NEXT_MONDAY = dayOf(Date.parse(`${SUNDAY}T12:00:00Z`) + DAY_MS);
// a tick runs every minute: a moment is reached within two
const TICKS = 150_000;

describe('a household box lets the time pass: the morning reminder and the Sunday overview go out', () => {
  let relay; let dataDir; let clockFile; let child; let out = ''; let person; let send;
  // the box's clock and this process's (where the person's node runs) move together: an envelope stamped far from the
  // receiver's time is refused as a replay
  const setClock = (iso) => { writeFileSync(clockFile, iso); vi.setSystemTime(new Date(iso)); };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    dataDir = mkdtempSync(path.join(tmpdir(), 'basis-box-clock-'));
    clockFile = path.join(dataDir, 'clock.txt');
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    setClock(`${DAY}T06:30:00Z`);
    child = spawn(process.execPath, ['--import', CLOCK, RUNNER, '--data-dir', dataDir], {
      env: {
        PATH: process.env.PATH, HOME: dataDir, TZ: 'UTC',
        ONDERLING_RELAY_URL: relay.url, BASIS_VAULT_PASSPHRASE: 'test-only-passphrase',
        ONDERLING_PROFILE_KIND: 'function', ONDERLING_PRIMARY_DEVICE: '0',
        ONDERLING_TEST_CLOCK_FILE: clockFile,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (b) => { out += String(b); });
    child.stderr.on('data', (b) => { out += String(b); });
    const up = await until(async () => (out.includes('device-runner: up') ? true : null), { timeout: 90_000, step: 250 });
    expect(up, `the runner never came up:\n${out.slice(-1500)}`).toBe(true);
    person = await bootRealAgentNode('ann', { contactChannel: true });
    await connectNodesOverRelay([person], { relayUrl: relay.url });
    // the person scans the box's card and becomes its first admin with the bootstrap code
    const card = cardFrom(out);
    await addCardOf(person, null, { payload: /onderling-contact:\/\/[A-Za-z0-9_-]+/.exec(out)[0] });
    await addBoxCard(person, out);
    send = (text) => person.contactThreadChannel.sendTurn({ peerAddr: card.peerAddr, threadId: card.peerAddr, text }).sent;
    // a first word from a stranger is answered with "you need a code" (it opens the thread), then the code
    await send('hallo');
    const told = await until(async () => ((await botSaid(person)).length >= 1 ? true : null), { timeout: 30_000, step: 500 });
    expect(told, `no answer to a first word. Runner:\n${out.slice(-1500)}`).toBe(true);
    await send(`/start ${/\/start ([0-9a-f]{16}-[0-9a-f]{12})/.exec(out)[1]}`);
    const welcomed = await until(async () => ((await botSaid(person)).length >= 2 ? true : null), { timeout: 30_000, step: 500 });
    expect(welcomed, `no welcome after the code. Runner:\n${out.slice(-1200)}`).toBe(true);
  }, 180_000);

  afterAll(async () => {
    vi.useRealTimers();
    try { child?.kill('SIGTERM'); } catch { /* gone */ }
    await teardown(person);
    try { await relay?.close?.(); } catch { /* */ }
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* */ }
  });

  /** Say a command and wait for the box's answer to it. */
  const ask = async (text) => {
    const before = (await botSaid(person)).length;
    await send(text);
    return until(async () => { const said = await botSaid(person); return said.length > before ? said[said.length - 1] : null; }, { timeout: 30_000, step: 500 });
  };
  const mentions = async (word) => (await botSaid(person)).filter((t) => t.includes(word));

  it('an appointment of the day is said at 08:00, once', async () => {
    const answer = await ask(`/addappt "fietsenmaker" --when=${DAY}T10:00 --duration=1h`);
    expect(answer, `no answer to /addappt. Runner:\n${out.slice(-1200)}`).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 70_000); });   // a tick passes before its moment: nothing is said yet
    const before = (await mentions('fietsenmaker')).length;
    expect(before, `said before its moment: ${JSON.stringify((await botSaid(person)).slice(-3))}`).toBe(answer.includes('fietsenmaker') ? 1 : 0);
    setClock(`${DAY}T07:59:40Z`);
    const said = await until(async () => ((await mentions('fietsenmaker')).length > before ? true : null), { timeout: TICKS, step: 1000 }).catch(() => false);
    expect(said, `no morning reminder. Bot said: ${JSON.stringify((await botSaid(person)).slice(-3))}\nRunner:\n${out.slice(-1500)}`).toBe(true);
    // an hour later, and two more ticks: nothing new (the appointment's own 5-minute reminder is at 09:55)
    setClock(`${DAY}T09:00:00Z`);
    await new Promise((r) => { setTimeout(r, 130_000); });
    expect(await mentions('fietsenmaker'), 'the morning reminder is said once').toHaveLength(before + 1);
  }, 400_000);

  it('the Sunday overview, switched on, goes out at 18:00 and lists the coming week', async () => {
    expect(await ask('/overzicht aan'), `no answer to /overzicht. Runner:\n${out.slice(-1200)}`).toBeTruthy();
    expect(await ask(`/addappt "kapper" --when=${NEXT_MONDAY}T11:00 --duration=1h`)).toBeTruthy();
    const before = (await mentions('kapper')).length;
    setClock(`${SUNDAY}T17:59:40Z`);
    const listed = await until(async () => ((await mentions('kapper')).length > before ? true : null), { timeout: TICKS, step: 1000 }).catch(() => false);
    expect(listed, `no overview naming the coming week. Bot said: ${JSON.stringify((await botSaid(person)).slice(-4))}\nRunner:\n${out.slice(-1500)}`).toBe(true);
  }, 300_000);
});
