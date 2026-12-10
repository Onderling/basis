/**
 * A household bot composed as the box composes it, for what a change tells others: the real agent with the bot's door
 * gate and its people, the door, the store's write hook into the change feed, the household's announce rows, and the
 * runner that hands a fired row to the door as the host. Messages are caught, not sent.
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultNodeFs } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../../src/core/agent/realAgent.js';
import { ensureHouseholdLists } from '../../src/v2/householdTemplate.js';
import { HOUSEHOLD_BOT_STORE_OPTS } from '../../src/v2/householdBotStore.js';
import { botOpLevel, botRoleAllows } from '../../src/v2/botOpMap.js';
import { EventLog } from '../../src/eventLog.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { withAssistantOps } from '../../src/v2/assistantOps.js';
import { createAnnouncer } from '../../src/v2/announcements.js';
import { createOwnDevicesStore } from '../../src/v2/ownDevicesStore.js';
import { createIntentionBook } from '../../src/v2/intentionBook.js';
import { createIntentionRunner } from '../../src/v2/intentionRunner.js';
import { createChangeFeed } from '../../src/v2/changeFeed.js';
import { seedAnnounceRows, runRowThroughDoor } from '../../src/v2/announceRows.js';
import { createCircleRowGate } from '../../src/v2/circleRowGate.js';
import { rosterBindingVerifier } from '../../src/v2/membershipRail.js';

/**
 * @param {object} a
 * @param {Function} a.t
 * @param {string} a.tz
 * @param {Array<{id: string, name: string, role: string}>} a.people
 * @param {() => number} [a.now]  the box's clock (the door's and the runner's)
 */
export async function bootAnnouncingBox({ t, tz, people, now = Date.now }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'announcing-box-'));
  const pass = randomBytes(32).toString('base64url');
  await writeFile(path.join(dir, 'vault.passphrase'), pass, { mode: 0o600 });
  const circleWrite = { fn: null };
  const agent = await createRealHouseholdAgent({
    cardPointsMayBeLocal: true,   // a test's relays are all on this machine (pairRealAgents.js says the same)
    ownerRootVault: new VaultNodeFs(path.join(dir, 'vault.json'), pass), chatVault: new VaultNodeFs(path.join(dir, 'chat-vault.json'), pass),
    householdPersistDb: { path: path.join(dir, 'household-items.json') }, seedDemoData: false, seedHousehold: false, ...HOUSEHOLD_BOT_STORE_OPTS, t,
    doorOpLevel: botOpLevel, doorRoleAllows: botRoleAllows,
    onCircleWrite: (circleId, item, removedId) => circleWrite.fn?.(circleId, item, removedId),
  });
  // the door's context says who did it, as on the box (the write is stamped with them)
  const own = (a, o, x, ctx) => agent.callSkill(a, o, x, ctx);
  await ensureHouseholdLists({ callSkill: (a, o, x) => own(a, o, x), t });
  for (const p of people) {
    await own('pinboard', 'addContact', { webid: p.id, channel: 'telegram', role: p.role, displayName: p.name });
    await agent.setDoorCaller(p.id, p.role);
  }
  const threads = createBotThreads({ eventLog: new EventLog({ initial: [], muted: [] }), store: memoryThreadStore() });
  await threads.load();
  const sent = [];
  const fired = [];
  const log = new EventLog({ initial: [], muted: [] });
  const announcer = createAnnouncer({
    users: { list: async () => people.map((p) => ({ id: p.id, role: p.role })) }, threads, t, tz, quiet: () => null, now,
    reach: { sendToPerson: async (id, m) => { sent.push({ id, text: m.text }); return { ok: true }; } }, log,
  });
  // the box's planned work: the household's announce rows, run on a change, as the host
  const hostRef = agent.identity?.chat?.pubKey;
  const book = createIntentionBook({
    store: createOwnDevicesStore({ dataSource: memoryDataSource() }), circles: () => agent.heldCircleStores(), actor: 'host',
    signerFor: async (circleId) => ({ identity: await agent.circleIdentityFor(circleId), ref: hostRef }),
  });
  // the door writes into the same book (a reminder for everyone is a household row in the household's circle)
  const door = withAssistantOps({ callSkill: own, threads, t, announcer, now, intentions: {
    book, tz, householdScope: agent.householdCircleId,
    // `/gepland` reads what is coming from the household's items and its people
    sources: () => agent.reminderSources(), users: async () => people.map((p) => ({ id: p.id, role: p.role })),
  } });
  const seeded = await seedAnnounceRows(book, agent.householdCircleId);
  const gate = createCircleRowGate({
    hostRef, circleKeyFor: (circleId) => agent.circleIdentityFor(circleId),
    rosterBinding: rosterBindingVerifier(own), people: async () => people.map((p) => ({ id: p.id })),
  });
  const runner = createIntentionRunner({
    book, log, tz, claimAs: 'box', now,
    // what ran, was held back or refused (a test reads why a row did not run)
    onFired: (e) => fired.push(e),
    // the box's own rule: a signed row, the key bound, acting as its author or as the household signed by the box
    mayRun: (o, scope, row) => gate.mayRun(o, scope, row),
    // the box's own hand-over: a household row as the host, a person's row as that person
    run: runRowThroughDoor({ door, callerFor: (actsAs) => gate.callerFor(actsAs) }),
  });
  const feed = createChangeFeed({ storeFor: async (id) => (await agent.heldCircleStores()).find((c) => c.scope === id)?.store ?? null, consumers: [(c, o) => runner.onChange(c, o)] });
  await feed.seedAll((await agent.heldCircleStores()).map((c) => c.scope));
  const pending = [];
  circleWrite.fn = (circleId, item, removedId) => pending.push(removedId ? feed.removed(circleId, removedId) : feed.own(circleId, item));
  /** Every change made so far has been handed to the rows (and told). */
  const settled = async () => { while (pending.length) await pending.shift(); };
  return { dir, agent, own, door, sent, settled, seeded, book, runner, threads, fired };
}
