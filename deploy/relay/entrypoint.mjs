#!/usr/bin/env node
/**
 * deploy/relay — PaaS entrypoint for @onderling/relay.
 *
 * This is a DEPLOY artifact, not service logic: it reads config from env and
 * composes the relay's already-exported seams (`startRelay`, `ExpoPushSender`,
 * the blob-gateway `createS3Bucket` + `createCapabilityVerifier`). It never
 * changes relay behaviour — every feature is opt-in via env and degrades to a
 * plain messaging relay when its env is absent.
 *
 * Why not `packages/relay/bin/relay.js`?  That CLI only wires PORT/HOST/TLS/
 * static. This entrypoint additionally wires the two production seams a hosted
 * relay needs: the media blob-gate (R2/S3) and push wake (Expo). Behind a PaaS
 * proxy the relay runs PLAIN HTTP (the proxy terminates TLS → wss://), so no
 * TLS_CERT/KEY is set here; the public URL is wss:// via the proxy.
 *
 * Env (all optional except PORT, which the PaaS injects):
 *   PORT                     listen port (PaaS injects this; default 8787)
 *   HOST                     bind host (default 0.0.0.0)
 *
 *   -- media blob-gate (enable by setting R2_* ) --
 *   R2_ENDPOINT              https://<account>.r2.cloudflarestorage.com
 *   R2_BUCKET                bucket name
 *   R2_ACCESS_KEY_ID         S3 access key id
 *   R2_SECRET_ACCESS_KEY     S3 secret
 *   R2_REGION                default 'auto' (R2 ignores region)
 *   BLOB_GATE_ROUTE          mount path (default '/blob-gate')
 *   BLOB_GATE_TTL            presigned-URL lifetime seconds (default 60)
 *   BLOB_GATE_SKILL          required capability skill (default 'media.read')
 *   BLOB_GATE_UPLOADERS      comma-separated actor ids allowed to /grant+/upload-url
 *                            (DEFAULT empty = NOBODY; a real deploy sets this)
 *
 *   -- push wake (enable by setting PUSH_PROVIDER=expo) --
 *   RELAY_TESTER_CODE        one shared code the operator hands out (at least 12 characters): set, a device registers only
 *                    with it (refused NEEDS_CODE / BAD_CODE / CODE_FULL). Unset = the relay is open, as before. Never
 *                    logged. RELAY_TESTER_ADDRESSES (default 500: how many addresses the code admits in all),
 *                    RELAY_TESTER_MSGS_PER_DAY (default 2000 a day from each), RELAY_WITHOUT_CODE (`refuse`, the
 *                    default, or `small`: let an address without the code in on RELAY_SMALL_MSGS_PER_DAY, default 50,
 *                    and RELAY_SMALL_QUEUE_BYTES, default 256k held for it, for at most RELAY_SMALL_ADDRESSES, default
 *                    1000). The count is in memory: a restart starts it again.
 *   RELAY_NAMES              comma-separated names (host, with a port when not the default) this relay answers
 *                            to: a device's address proof names the relay it dialled, and only these count (the
 *                            Host header is the caller's, never a source of a name). Unset = only private names
 *                            (localhost, a compose service name, a LAN or loopback literal) as the Host they came
 *                            in under. The compose files derive it from RELAY_DOMAIN.
 *   PEER_DISCOVERY           '1' broadcasts the connected-address list to every client (OFF by default; disclose when on)
 *   PUSH_PROVIDER            'expo' to enable Expo push wake (else no push)
 *   EXPO_ACCESS_TOKEN        optional Expo enhanced-security access token
 *   PUSH_TOKENS_DB           sqlite path for the address↔token map; makes wakes survive a
 *                            relay restart (a SLEEPING device never reconnects to
 *                            re-register, so a memory-only registry silently stops waking
 *                            everyone after a redeploy). Memory-only when unset.
 *   QUEUE_DB                 sqlite path for what the relay HOLDS for offline addresses;
 *                            makes held messages survive a redeploy. Memory-only when unset.
 */
// Imported by real workspace path, not the '@onderling/relay' bare specifier: the
// monorepo installs per-package (shared-workspace-lockfile=false), so there is no
// root node_modules linking @onderling/relay. The package's OWN @onderling/* deps still
// resolve from packages/relay/node_modules — only this outer hop must be relative.
import { readFileSync } from 'node:fs';
import { startRelay, getLanIp, ExpoPushSender, PushTokenRegistry, SqlitePushTokenStore, SqliteForwardStore, loadSqlite, testerCodeFromEnv, operatorBytes, operatorNumber } from '../../packages/relay/index.js';

const port = parseInt(process.env.PORT ?? '8787', 10);
const host = process.env.HOST ?? '0.0.0.0';

// ── media blob-gate (opt-in via R2_*) ────────────────────────────────────────
let blobGate = null;
if (process.env.R2_ENDPOINT && process.env.R2_BUCKET) {
  // Real workspace paths (same reason as the relay import above). These map to
  // blob-gateway's './adapters/s3' + './adapters/capability-verifier' exports.
  const { createS3Bucket } = await import(
    '../../packages/blob-gateway/src/adapters/s3Bucket.js'
  );
  const { createCapabilityVerifier } = await import(
    '../../packages/blob-gateway/src/adapters/capabilityVerifier.js'
  );
  const bucket = createS3Bucket({
    endpoint: process.env.R2_ENDPOINT,
    region: process.env.R2_REGION ?? 'auto',
    bucket: process.env.R2_BUCKET,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    fetch: globalThis.fetch,
  });
  const uploaders = (process.env.BLOB_GATE_UPLOADERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  blobGate = {
    // Media Phase-1 posture: sealed-only, self-issued capability tokens,
    // deny-by-default (mirrors companion-node/src/mediaEdge.js buildDevMediaEdge).
    verifyToken: createCapabilityVerifier({
      requiredSkill: process.env.BLOB_GATE_SKILL ?? 'media.read',
      requireSelfIssued: true,
    }),
    bucket,
    uploaders,
    ttl: parseInt(process.env.BLOB_GATE_TTL ?? '60', 10),
    route: process.env.BLOB_GATE_ROUTE ?? '/blob-gate',
  };
}

// ── push wake (opt-in via PUSH_PROVIDER=expo) ────────────────────────────────
let pushSender = null;
let pushTokenRegistry;
if ((process.env.PUSH_PROVIDER ?? '').toLowerCase() === 'expo') {
  pushSender = new ExpoPushSender({
    fetch: globalThis.fetch,
    accessToken: process.env.EXPO_ACCESS_TOKEN || undefined,
  });
  // Durable token map (G15): without it, every redeploy silently stops waking every SLEEPING
  // device — asleep means it never reconnects to re-register. Opt-in via PUSH_TOKENS_DB
  // (point it at the PaaS volume); a missing better-sqlite3 refuses boot loudly.
  if (process.env.PUSH_TOKENS_DB) {
    const Database = await loadSqlite();   // from the relay package, where the image installs it
    pushTokenRegistry = new PushTokenRegistry({
      store: new SqlitePushTokenStore({ path: process.env.PUSH_TOKENS_DB, Database }),
    });
  }
}

// ── bound mode (batch 7) — the relay refuses clients outside the configured circles ──────────────
// `ACCEPTED_GROUPS` = inline JSON, or `ACCEPTED_GROUPS_FILE` = path to a JSON file; either way an
// array of `{ groupId, adminPubKey, requiredRole?, quotas?, revokedMembers? }` (GroupAuthVerifier's
// shape). Unset/empty ⇒ open mode, exactly as before — existing deployments change nothing. A value
// that does not parse REFUSES BOOT: a relay silently open when its operator asked for bound is the
// worst of both.
let acceptedGroups;
{
  const inline = process.env.ACCEPTED_GROUPS ?? null;
  const file   = process.env.ACCEPTED_GROUPS_FILE ?? null;
  const raw    = inline ?? (file ? readFileSync(file, 'utf8') : null);
  if (raw != null) {
    acceptedGroups = JSON.parse(raw);   // throws → boot fails loudly, by design
    if (!Array.isArray(acceptedGroups)) throw new Error('ACCEPTED_GROUPS must be a JSON array');
  }
}

// Held messages survive a restart: what the relay holds for offline addresses is kept in this sqlite file.
// Memory only when unset — a restart (a redeploy, a crash, an update) then drops every waiting message.
let forwardStore = null;
if (process.env.QUEUE_DB) {
  const Database = await loadSqlite();   // from the relay package, where the image installs it; throws when absent
  forwardStore = new SqliteForwardStore({ path: process.env.QUEUE_DB, Database });
}

const relayNamesList = (process.env.RELAY_NAMES ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const testerCode = testerCodeFromEnv(process.env, { operatorBytes, operatorNumber });   // unset = open, as before
const { port: boundPort, tls, feeds: feedInfo } = await startRelay({
  relayNames: relayNamesList,
  peerDiscovery: process.env.PEER_DISCOVERY === '1',   // OFF by default — a presence + linkage oracle; disclose when on
  port,
  host,
  blobGate,
  pushSender,
  ...(pushTokenRegistry ? { pushTokenRegistry } : {}),
  forwardStore,
  acceptedGroups,
  ...(testerCode ? { testerCode } : {}),
  // a person's agenda link, GET /feed/<node>/<id>.<k>.ics, forwarded to the node that holds it; nothing held here
  feeds: true,
  log: true,
});

const wsScheme = tls ? 'wss' : 'ws';
console.log('');
console.log('  @onderling/relay  (PaaS entrypoint)');
console.log('  ─────────────────────────────────────');
console.log(`  Listening:  http://${host}:${boundPort}  (proxy terminates TLS → ${wsScheme}://)`);
console.log(`  Media edge: ${blobGate ? `ON  route=${blobGate.route}  uploaders=${blobGate.uploaders.length}` : 'off (set R2_* to enable)'}`);
console.log(`  Push wake:  ${pushSender ? `ON (expo)${pushTokenRegistry ? `  tokens=${process.env.PUSH_TOKENS_DB}` : '  tokens=memory (lost on redeploy)'}` : 'off (set PUSH_PROVIDER=expo to enable)'}`);
console.log(`  Names:      ${relayNamesList.length ? relayNamesList.join(', ') : 'none set: private names only (set RELAY_NAMES for a public one)'}`);
console.log(`  Feeds:      /feed/<node>/… forwarded to the node over its session — nothing held, nothing logged; seat ${feedInfo?.seatAddress ?? '—'} (README: the seat)`);
const lan = getLanIp();
if (lan) console.log(`  LAN:        ws://${lan}:${boundPort}`);
console.log('');

const shutdown = () => process.exit(0);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
