#!/usr/bin/env node
/**
 * HOW MANY PHONES CAN ONE RELAY CARRY? (Frits 2026-12-22, before a tutorial hands out our relay.)
 *
 * Starts the real relay (`bin/relay.js`) as a child process, so what is measured is the relay alone, and drives it
 * with lean simulated phones: each holds a real key, registers by the relay's challenge (the same proof a device
 * signs, `signAddressPossession`), then idles or chats. The relay's RSS and CPU are read from /proc (Linux).
 *
 * Stages, each printed as one line and, with --json, written as one JSON report:
 *   phones   N phones connected: RSS and CPU while idle, then while chatting (one message per phone per --chat-every s)
 *   post30   one phone posts to a 30-member circle: 30 frames back to back (a circle post is one `send` per member)
 *   flush    one phone comes back after a day offline and sends its outbox at once: --flush frames (the outbox holds
 *            50 per peer for 256 peers, 12,800 at most: createSecureAgent's holdMaxPeers); how many the per-connection
 *            rate refuses, and how long the relay takes to accept them all when the phone resends what was refused, paced
 *   madeup   256 KB envelopes to addresses that never registered here: how many the relay holds (the sender's 2 MB allowance for unseen addresses, then address-unknown)
 *   queue    three senders, 256 KB envelopes to 40 phones that registered and went away, until each is refused: what
 *            each holds, why it was refused (sender-bytes-full, then relay-bytes-full), and whether a fourth, honest
 *            sender still gets in once the relay is full (the biggest holder gives way); the RSS it reaches
 *
 * The phones and the relay share the machine, so on a small one the numbers are an upper bound on what the relay
 * itself costs. Usage (from packages/relay):
 *   node scripts/load.mjs --phones 100,1000,5000 [--chat-every 60] [--hold 20] [--flush 600,3200,12800] [--queue-total 64MB]
 *     [--queue-per-sender 24MB] [--json out.json]
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import WebSocket from 'ws';
import { AgentIdentity, signAddressPossession, relayNameOf } from '@onderling/core';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return acc;
}, []));
const PHONES = String(args.phones ?? '100').split(',').map(Number).filter((n) => n > 0);
const CHAT_EVERY_S = Number(args['chat-every'] ?? 60);
const HOLD_S = Number(args.hold ?? 20);
const FLUSHES = String(args.flush ?? '600,3200,12800').split(',').map(Number).filter((n) => n > 0);
const QUEUE_TOTAL = args['queue-total'] ?? '64MB';
const QUEUE_PER_SENDER = args['queue-per-sender'] ?? '24MB';
const CLK_TCK = 100;   // Linux USER_HZ
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A free local port. */
const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** The relay's resident memory (MB) and its CPU ticks so far. */
function sample(pid) {
  const rssKb = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0);
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  return { rssMb: Math.round(rssKb / 102.4) / 10, ticks: Number(stat[11]) + Number(stat[12]), at: Date.now() };
}
/** CPU % of one core between two samples. */
const cpuPct = (a, b) => Math.round(((b.ticks - a.ticks) / CLK_TCK) / ((b.at - a.at) / 1000) * 1000) / 10;

/** A vault that keeps nothing: a phone here needs a key, not persistence. */
const throwawayVault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };

/** A simulated phone: one key, one socket, registered by the relay's challenge. */
class Phone {
  constructor(identity, url) {
    this.identity = identity; this.address = identity.pubKey; this.url = url;
    this.received = 0; this.overRate = []; this.refused = []; this.n = 0;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('register timed out')), 30_000);
      ws.on('open', () => ws.send(JSON.stringify({ type: 'register', address: this.address })));
      ws.on('message', async (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'challenge') {
          const proof = await signAddressPossession(this.identity, this.address, msg.nonce, relayNameOf(this.url));
          ws.send(JSON.stringify({ type: 'register-proof', address: this.address, nonce: msg.nonce, proof, relay: relayNameOf(this.url) }));
        } else if (msg.type === 'registered') { clearTimeout(timer); resolve(this); }
        else if (msg.type === 'message') this.received += 1;
        else if (msg.type === 'error' && msg.message === 'OVER_RATE') this.overRate.push(msg.id);
        else if (msg.type === 'undelivered') this.refused.push(msg.reason);
        else if (msg.type === 'error') { clearTimeout(timer); reject(new Error(msg.message)); }
      });
      ws.on('error', (e) => { clearTimeout(timer); reject(e); });
    });
  }
  /** One frame to `to`, carrying `bytes` of body; returns its envelope id. */
  send(to, bytes = 200) {
    this.n += 1;
    const _id = `${this.address.slice(0, 8)}-${this.n}`;
    this.ws.send(JSON.stringify({ type: 'send', to, envelope: { _id, _from: this.address, _p: 'load', body: 'x'.repeat(bytes) } }));
    return _id;
  }
  close() { try { this.ws?.close(); } catch { /* gone already */ } }
}

async function newPhones(n, url) {
  const out = [];
  for (let i = 0; i < n; i += 100) {   // in batches, as phones arrive: not one storm of handshakes
    const batch = await Promise.all(Array.from({ length: Math.min(100, n - i) }, async () => new Phone(await AgentIdentity.generate(throwawayVault()), url).connect()));
    out.push(...batch);
  }
  return out;
}

async function main() {
  const port = await freePort();
  const url = `ws://127.0.0.1:${port}`;
  const relayBin = fileURLToPath(new URL('../bin/relay.js', import.meta.url));
  const relay = spawn(process.execPath, [relayBin, String(port)], {
    env: { ...process.env, HOST: '127.0.0.1', QUEUE_BYTES_TOTAL: QUEUE_TOTAL, QUEUE_BYTES_PER_SENDER: QUEUE_PER_SENDER, RELAY_NAMES: `127.0.0.1:${port}` },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const report = { machine: { cpus: (await import('node:os')).cpus().length, node: process.version }, stages: [] };
  const say = (row) => { report.stages.push(row); console.log(JSON.stringify(row)); };
  try {
    let up = null;   // wait for the relay to listen: a phone that registers, else the last refusal
    for (let i = 0; i < 50 && up !== true; i += 1) {
      try { await new Phone(await AgentIdentity.generate(throwawayVault()), url).connect().then((p) => p.close()); up = true; }
      catch (e) { up = e; await sleep(200); }
    }
    if (up !== true) throw new Error(`no phone could register: ${up?.message ?? up}`);
    say({ stage: 'empty', ...sample(relay.pid) });

    let phones = [];
    for (const n of PHONES) {
      phones.push(...await newPhones(n - phones.length, url));
      await sleep(3_000);
      const a = sample(relay.pid); await sleep(HOLD_S * 1000); const b = sample(relay.pid);
      // chat: each phone one message per CHAT_EVERY_S, to a random other phone, spread evenly
      const perTick = phones.length / CHAT_EVERY_S / 10;   // messages per 100 ms, kept fractional
      let owed = 0;
      const pick = () => phones[Math.floor(Math.random() * phones.length)];
      const chat = setInterval(() => { owed += perTick; for (; owed >= 1; owed -= 1) pick().send(pick().address); }, 100);
      const c = sample(relay.pid); await sleep(HOLD_S * 1000); const d = sample(relay.pid);
      clearInterval(chat);
      say({ stage: 'phones', phones: phones.length, rssMb: d.rssMb, cpuIdlePct: cpuPct(a, b), cpuChatPct: cpuPct(c, d), msgsPerSec: Math.round(perTick * 100) / 10 });
    }

    // post30: one poster, 30 members, back to back
    const members = phones.slice(1, 31);
    const before = members.map((m) => m.received);
    const poster = phones[0];
    poster.overRate = [];
    const t0 = Date.now();
    for (const m of members) poster.send(m.address);
    while (members.some((m, i) => m.received === before[i]) && Date.now() - t0 < 10_000) await sleep(5);
    say({ stage: 'post30', frames: 30, refusedOverRate: poster.overRate.length, allArrivedMs: Date.now() - t0 });

    // flush: FLUSH frames at once to up to 256 peers; what is refused is sent again, once a second, until all are accepted
    const flusher = phones[phones.length - 1];
    const peers = phones.slice(0, Math.min(256, phones.length - 1));
    for (const FLUSH of FLUSHES) {
    await sleep(3_000);   // the rate bucket full again
    flusher.overRate = [];
    const f0 = Date.now();
    for (let i = 0; i < FLUSH; i += 1) flusher.send(peers[i % peers.length].address);
    await sleep(300);
    const firstRefused = flusher.overRate.length;
    let pending = firstRefused;
    while (pending > 0 && Date.now() - f0 < 600_000) {
      flusher.overRate = [];
      for (let i = 0; i < pending; i += 1) flusher.send(peers[i % peers.length].address);
      await sleep(1_000);
      pending = flusher.overRate.length;
    }
    say({ stage: 'flush', frames: FLUSH, refusedAtOnce: firstRefused, allAcceptedMs: Date.now() - f0 });
    }

    const BIG = 256 * 1024 - 300;
    // madeup: envelopes for addresses that never registered here wait only within the sender's allowance
    const madeUpSender = phones[1];
    madeUpSender.refused = [];
    for (let i = 0; i < 20; i += 1) madeUpSender.send((await AgentIdentity.generate(throwawayVault())).pubKey, BIG);
    await sleep(1_000);
    say({ stage: 'madeup', sent: 20, refused: madeUpSender.refused.length, reason: madeUpSender.refused[0] ?? null });

    // queue: 40 phones that registered here and went away; three senders fill the queue for them until each is refused
    const away = await newPhones(40, url);
    for (const p of away) p.close();
    await sleep(500);
    const fill = async (sender) => {
      let sent = 0;
      while (sender.refused.length === 0 && sent < 2_000) {
        for (let i = 0; i < 4; i += 1) { sender.send(away[(sent + i) % away.length].address, BIG); }
        sent += 4;
        await sleep(250);   // under the rate limit
      }
      await sleep(1_000);
      return { sent, firstRefusal: sender.refused[0] ?? null };
    };
    const senders = [phones[2], phones[3], phones[4]];
    for (const s of senders) s.refused = [];
    const filled = [];
    for (const s of senders) filled.push(await fill(s));
    // a fourth, honest sender with one envelope, the relay full: does it get in, and who gave way?
    const honest = phones[5];
    honest.refused = [];
    honest.send(away[0].address, BIG);   // a full-size one: no slack under the cap lets it in for free
    await sleep(1_000);
    say({
      stage: 'queue', queueTotal: QUEUE_TOTAL, perSender: QUEUE_PER_SENDER, senders: filled,
      // every notice each sender heard, by reason: its own refusal, and relay-bytes-full for each envelope that gave way
      notices: senders.map((s) => s.refused.reduce((acc, why) => ({ ...acc, [why]: (acc[why] ?? 0) + 1 }), {})),
      honestRefused: honest.refused[0] ?? null, rssMb: sample(relay.pid).rssMb,
    });

    for (const p of phones) p.close();
  } finally {
    relay.kill();
  }
  if (args.json) writeFileSync(args.json, JSON.stringify(report, null, 2));
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
