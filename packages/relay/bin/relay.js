#!/usr/bin/env node
/**
 * @onderling/relay — CLI entry point.
 *
 * Reads options from env vars (or argv for port):
 *   PORT             default 8787
 *   HOST             default 0.0.0.0
 *   TLS_CERT         path to PEM cert (enables wss://)
 *   TLS_KEY          path to PEM key
 *   STATIC_DIR       optional directory to serve over HTTP
 *   PUSH_PROVIDER    'expo' wires the ExpoPushSender so an offline enqueue can wake a
 *                    registered device (EXPO_ACCESS_TOKEN optional — Expo's push API works
 *                    without one unless the project enforces enhanced security). Unset ⇒ no
 *                    push sender: the relay ignores register-push-token and never contacts a
 *                    push provider — the zero-metadata floor. Same env name as the PaaS
 *                    entrypoint (deploy/relay) — one knob, one name.
 *   PUSH_TOKENS_DB   sqlite path for the address↔token map; makes wakes survive a relay
 *                    restart (a sleeping device never reconnects to re-register). Memory-only
 *                    when unset.
 *   QUEUE_DB         sqlite path for what the relay HOLDS for offline addresses; makes held
 *                    messages survive a relay restart. Memory-only when unset.
 *   QUEUE_BYTES_PER_ADDRESS  what one offline address may have held (default 5MB): bytes, or with k / MB / GB, or
 *                    "none". Over it a message is refused and its sender told (`address-bytes-full`).
 *   QUEUE_BYTES_TOTAL        what the whole offline queue may hold (default 256MB), same form. Over it a message is
 *                    refused and its sender told (`relay-bytes-full`). Set both to what the machine's memory allows.
 *   QUEUE_BYTES_PER_SENDER   what one sending device may have waiting over all its recipients (default 32MB), same
 *                    form (`sender-bytes-full`). With the whole queue full, the device holding most gives way to others.
 *   MSG_RATE_PER_SEC / MSG_RATE_BURST   messages a connection may send: a sustained rate and the most at once
 *                    (default 30 and 60). The burst holds one post to a whole circle (one copy per member); a bot's or
 *                    a box's relay may want more. Per IP the reverse proxy bounds connections (see README).
 *   PEER_DISCOVERY   '1' broadcasts the connected-address list to every registered client (and
 *                    answers peer-list requests). OFF by default: it is a presence and linkage
 *                    oracle (see server.js). An operator who turns it on must disclose it.
 *   RELAY_NAMES      comma-separated names (host, with a port when not the default) this relay answers to. A device's
 *                    proof of its address names the relay it dialled, and only these count: the Host header is written
 *                    by the caller, so it is never a source of a public name. Unset = only private names (localhost,
 *                    a LAN or loopback literal) as the Host they came in under: right for a relay on a home network.
 *   RELAY_TESTER_CODE  one shared code the operator hands out (at least 12 characters): set, a device registers only
 *                    with it (refused NEEDS_CODE / BAD_CODE / CODE_FULL). Unset = the relay is open, as before. Never
 *                    logged. RELAY_TESTER_ADDRESSES (default 500: how many addresses the code admits in all),
 *                    RELAY_TESTER_MSGS_PER_DAY (default 2000 a day from each), RELAY_WITHOUT_CODE (`refuse`, the
 *                    default, or `small`: let an address without the code in on RELAY_SMALL_MSGS_PER_DAY, default 50,
 *                    and RELAY_SMALL_QUEUE_BYTES, default 256k held for it, for at most RELAY_SMALL_ADDRESSES, default
 *                    1000). The count is in memory: a restart starts it again.
 *
 * Usage:
 *   npx @onderling/relay
 *   PORT=9000 STATIC_DIR=./public npx @onderling/relay
 *   TLS_CERT=cert.pem TLS_KEY=key.pem npx @onderling/relay
 *   PUSH_PROVIDER=expo PUSH_TOKENS_DB=./push-tokens.db npx @onderling/relay
 */
import { readFileSync } from 'node:fs';
import { startRelay, getLanIp } from '../src/server.js';
import { ExpoPushSender, PushTokenRegistry, SqlitePushTokenStore } from '../src/push/index.js';
import { SqliteForwardStore } from '../src/queueStores/SqliteForwardStore.js';
import { testerCodeFromEnv } from '../src/testerAdmission.js';
import { operatorBytes, operatorNumber } from '../src/operatorBytes.js';

const port     = parseInt(process.argv[2] ?? process.env.PORT ?? '8787', 10);
const host     = process.env.HOST ?? '0.0.0.0';
const staticDir = process.env.STATIC_DIR ?? null;

let tlsCert = null, tlsKey = null;
if (process.env.TLS_CERT && process.env.TLS_KEY) {
  tlsCert = readFileSync(process.env.TLS_CERT);
  tlsKey  = readFileSync(process.env.TLS_KEY);
}

// Bound mode (batch 7) — same knob as the PaaS entrypoint: `ACCEPTED_GROUPS` inline JSON or
// `ACCEPTED_GROUPS_FILE`; unset ⇒ open mode, unchanged. Unparseable ⇒ refuse boot, loudly.
let acceptedGroups;
{
  const raw = process.env.ACCEPTED_GROUPS
    ?? (process.env.ACCEPTED_GROUPS_FILE ? readFileSync(process.env.ACCEPTED_GROUPS_FILE, 'utf8') : null);
  if (raw != null) {
    acceptedGroups = JSON.parse(raw);
    if (!Array.isArray(acceptedGroups)) throw new Error('ACCEPTED_GROUPS must be a JSON array');
  }
}

// Push wake (the delivery ladder's last rung) — operator-enabled, never on by default.
let pushSender = null;
let pushTokenRegistry;
if ((process.env.PUSH_PROVIDER ?? '').toLowerCase() === 'expo') {
  pushSender = new ExpoPushSender({ accessToken: process.env.EXPO_ACCESS_TOKEN || undefined });
  if (process.env.PUSH_TOKENS_DB) {
    const { default: Database } = await import('better-sqlite3');   // throws loudly when not installed
    pushTokenRegistry = new PushTokenRegistry({
      store: new SqlitePushTokenStore({ path: process.env.PUSH_TOKENS_DB, Database }),
    });
  }
} else if (process.env.PUSH_PROVIDER) {
  throw new Error(`PUSH_PROVIDER=${process.env.PUSH_PROVIDER} is not a known push sender (only 'expo')`);
}

// Held messages survive a restart: what the relay holds for offline addresses is kept in this sqlite file.
// Memory only when unset — a restart (a redeploy, a crash, an update) then drops every waiting message.
let forwardStore = null;
if (process.env.QUEUE_DB) {
  const { default: Database } = await import('better-sqlite3');   // throws loudly when not installed
  forwardStore = new SqliteForwardStore({ path: process.env.QUEUE_DB, Database });
}

const queueBytesPerAddress = operatorBytes(process.env.QUEUE_BYTES_PER_ADDRESS, 'QUEUE_BYTES_PER_ADDRESS');
const queueBytesTotal      = operatorBytes(process.env.QUEUE_BYTES_TOTAL, 'QUEUE_BYTES_TOTAL');
const queueBytesPerSender  = operatorBytes(process.env.QUEUE_BYTES_PER_SENDER, 'QUEUE_BYTES_PER_SENDER');
const msgRatePerSec        = operatorNumber(process.env.MSG_RATE_PER_SEC, 'MSG_RATE_PER_SEC');
const msgRateBurst         = operatorNumber(process.env.MSG_RATE_BURST, 'MSG_RATE_BURST');
const relayNamesList = (process.env.RELAY_NAMES ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const testerCode = testerCodeFromEnv(process.env, { operatorBytes, operatorNumber });   // unset = open, as before
const { tls, feeds: feedInfo } = await startRelay({
  port, host,
  tlsCert, tlsKey,
  serveStaticDir: staticDir,
  acceptedGroups,
  pushSender,
  ...(pushTokenRegistry ? { pushTokenRegistry } : {}),
  forwardStore,
  ...(queueBytesPerAddress !== undefined ? { queueBytesPerAddress } : {}),
  ...(queueBytesTotal !== undefined ? { queueBytesTotal } : {}),
  ...(queueBytesPerSender !== undefined ? { queueBytesPerSender } : {}),
  ...(msgRatePerSec !== undefined || msgRateBurst !== undefined
    ? { messageRateLimit: { ...(msgRatePerSec !== undefined ? { perSec: msgRatePerSec } : {}), ...(msgRateBurst !== undefined ? { burst: msgRateBurst } : {}) } }
    : {}),
  peerDiscovery: process.env.PEER_DISCOVERY === '1',
  relayNames: relayNamesList,
  ...(testerCode ? { testerCode } : {}),
  // a person's agenda link, GET /feed/<node>/<id>.<k>.ics, forwarded to the node that holds it; nothing held here
  feeds: true,
  log: true,
});

const scheme   = tls ? 'https' : 'http';
const wsScheme = tls ? 'wss'   : 'ws';
const lanIp    = getLanIp();

console.log('');
console.log('  @onderling/relay');
console.log('  ─────────────────────────────────────');
console.log(`  Local:    ${scheme}://localhost:${port}`);
console.log(`  Peers:    ${process.env.PEER_DISCOVERY === '1' ? 'discovery ON — the connected-address list is broadcast to every client; disclose it' : 'discovery off (default) — no address list leaves this relay'}`);
console.log(`  Push:     ${pushSender ? `expo wake enabled${process.env.PUSH_TOKENS_DB ? ` (tokens: ${process.env.PUSH_TOKENS_DB})` : ' (tokens: memory — lost on restart)'}` : 'off (no wake, no provider contact)'}`);
console.log(`  Names:    ${relayNamesList.length ? relayNamesList.join(', ') : 'none set: private names only (set RELAY_NAMES for a public one)'}`);
console.log(`  Feeds:    /feed/<node>/… forwarded to the node over its session — nothing held, nothing logged; seat ${feedInfo?.seatAddress ?? '—'} (README: the seat)`);
if (lanIp) {
  console.log(`  Network:  ${scheme}://${lanIp}:${port}`);
  console.log(`  Relay WS: ${wsScheme}://${lanIp}:${port}`);
}
console.log('');
