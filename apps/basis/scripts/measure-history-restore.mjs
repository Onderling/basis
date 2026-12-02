// A MEASUREMENT, not a test: how long a restore of N signed entries takes through the real path
// (export → sealed archive → archiveSource → hydrateHistory with the membership rail's own checkEntry).
// Usage: node --max-old-space-size=12000 scripts/measure-history-restore.mjs <entries> <circles> [box|phone] [archive-out.json]
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog, makeSilentEntry } from '../src/eventLog.js';
import { exportHistoryArchive, archiveSource, hydrateHistory, restoreCheckFor } from '../src/v2/historyMirror.js';
import { settingsSealStrategyForIdentity } from '../src/v2/sharedCopyOpener.js';
import { makeMembershipRail } from '../src/v2/membershipRail.js';
import { MEMBERSHIP_LANE } from '../src/v2/membershipManifest.js';

const N = Number(process.argv[2] ?? 10000);
const C = Number(process.argv[3] ?? 100);
// THE SHELL'S CRYPTO, installed as a shell installs it: `box` = device-runner's node:crypto (secretbox stays tweetnacl);
// `phone` = the phone's three installers fed libsodium-wrappers (WASM here, JSI on the phone: same code path, other engine)
const MODE = process.argv[4] ?? 'box';
{
  const eqs = await import('../src/v2/signatureEquations.js');
  if (MODE === 'phone') {
    // its ESM build imports a file it does not ship: the CommonJS build
    const sodium = (await import('node:module')).createRequire(import.meta.url)('libsodium-wrappers');
    await sodium.ready;
    console.error('[crypto]', JSON.stringify([await eqs.installPhoneSignatureEquation(sodium), eqs.installPhoneSigning(sodium), eqs.installPhoneSecretbox(sodium)]));
  } else if (MODE === 'box') {
    const nodeCrypto = await import('node:crypto');
    console.error('[crypto]', JSON.stringify([await eqs.installBoxSignatureEquation(nodeCrypto), eqs.installBoxSigning(nodeCrypto)]));
  }
}
const YEARS = 5;
const quiet = { info() {}, warn() {}, error() {} };
const t = () => performance.now();
const mb = () => Math.round(process.memoryUsage().heapUsed / 1e6);
const out = { entries: N, circles: C };
const lap = (name, t0) => { out[name] = Math.round(t() - t0); out[name.replace(/Ms$/, 'RssMB')] = Math.round(process.memoryUsage().rss / 1e6); };

// a FIXED owner (seed of 7s), so the phone's measure build opens an archive made here (apps/basis-mobile/src/measure)
const owner = await AgentIdentity.fromSeed(new Uint8Array(32).fill(7), new VaultMemory());
const strategy = settingsSealStrategyForIdentity(owner);
const authors = [];
for (let c = 0; c < C; c += 1) authors.push(await AgentIdentity.generate(new VaultMemory()));

// 1 · a log of N signed membership statements, spread over C circles and YEARS, each chained from its author's head.
// Built as the log's INITIAL array (newest first, as the log holds it), not by append: every append prunes the whole
// log (keptDecisionKeys scans every entry), so building by append is quadratic and measures the append, not the restore.
let t0 = t();
const built = [];
const heads = new Array(C).fill(null);
const now = Date.now();
const span = YEARS * 365 * 24 * 3600 * 1000;
for (let i = 0; i < N; i += 1) {
  const c = i % C;
  const circleId = `circle-${c}`;
  const statement = signSpine(authors[c], {
    kind: 'member-props', circleId, subject: `me@${circleId}`,
    payload: { personaProperties: { displayName: `naam ${i}` }, authorRef: `me@${circleId}` }, parent: heads[c], deps: [],
  });
  heads[c] = statement.body.hash;
  const ts = now - span + Math.floor((span * i) / N);
  built.push({ ...makeSilentEntry({ circleId, kind: MEMBERSHIP_LANE, payload: statement, id: `${MEMBERSHIP_LANE}:${statement.body.hash}`,
    actor: `me@${circleId}`, ts }), landedAt: ts, seq: i + 1 });
}
const log = new EventLog({ initial: built.reverse(), muted: [] });
lap('signMs', t0);
out.inLog = log.query().length;

// 2 · the export: the same sink the pod mirror runs, into one sealed archive
t0 = t();
const archive = await exportHistoryArchive({ eventLog: log, strategy });
lap('exportMs', t0);
out.archiveMB = Math.round(archive.length / 1e6);
const OUT = process.argv[5];   // optional: write the archive for the phone's measure build
if (OUT) (await import('node:fs')).writeFileSync(OUT, archive);

// 3 · the restore: open, admit (the rail's own check, a cold process memo), sort, hydrate recent, then the tail
const fresh = new EventLog({ initial: [], muted: [] });
const rail = makeMembershipRail({ eventLog: fresh, circleIdentityFor: async () => owner, myRef: 'me', callSkill: async () => null });
let admitted = 0; let admitMs = 0;
const check = restoreCheckFor([rail]);
const admit = (e) => { const a = t(); const ok = check(e); admitMs += t() - a; if (ok) admitted += 1; return ok; };
t0 = t();
const source = archiveSource(archive, strategy);
const r = await hydrateHistory({ source, eventLog: fresh, admit, logger: quiet });
lap('toRecentLiveMs', t0);
const t1 = t();
const tail = await r.tailDone;
lap('tailMs', t1);
out.admitMs = Math.round(admitMs);
Object.assign(out, { answer: r.answer, recent: r.recent, tail, admitted, refused: r.refused, heapMB: mb() });
console.log(JSON.stringify(out));
