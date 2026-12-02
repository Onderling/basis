// A MEASURE BUILD ONLY (never merged, no op, no route): times a restore of a history archive made on the laptop by
// apps/basis/scripts/measure-history-restore.mjs <entries> <circles> phone <out.json>, served to the phone over the
// adb-reversed port. The same restore as the script's step 3: open the sealed archive, admit each statement through the
// membership rail's own check, hydrate the recent window, then the tail. The result goes to logcat as one line.
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { EventLog } from '../../../basis/src/eventLog.js';
import { archiveSource, hydrateHistory, restoreCheckFor } from '../../../basis/src/v2/historyMirror.js';
import { settingsSealStrategyForIdentity } from '../../../basis/src/v2/sharedCopyOpener.js';
import { makeMembershipRail } from '../../../basis/src/v2/membershipRail.js';

const OWNER_SEED = new Uint8Array(32).fill(7);   // the script's fixed owner: the phone must open the laptop's archive
const quiet = { info() {}, warn() {}, error() {} };

export async function runRestoreMeasure({ url = 'http://127.0.0.1:8099/archive.json' } = {}) {
  const t = () => performance.now();
  const out = { url };
  try {
    const owner = await AgentIdentity.fromSeed(OWNER_SEED, new VaultMemory());
    const strategy = settingsSealStrategyForIdentity(owner);
    let t0 = t();
    const res = await fetch(url);
    const text = await res.text();
    out.fetchMs = Math.round(t() - t0);
    out.archiveMB = Math.round(text.length / 1e6);
    const fresh = new EventLog({ initial: [], muted: [] });
    const rail = makeMembershipRail({ eventLog: fresh, circleIdentityFor: async () => owner, myRef: 'me', callSkill: async () => null });
    const check = restoreCheckFor([rail]);
    let admitMs = 0;
    let admitted = 0;
    const admit = (e) => { const a = t(); const ok = check(e); admitMs += t() - a; if (ok) admitted += 1; return ok; };
    t0 = t();
    const source = archiveSource(text, strategy);
    out.openMs = Math.round(t() - t0);
    t0 = t();
    const r = await hydrateHistory({ source, eventLog: fresh, admit, logger: quiet });
    out.toRecentLiveMs = Math.round(t() - t0);
    const t1 = t();
    out.tail = await r.tailDone;
    out.tailMs = Math.round(t() - t1);
    Object.assign(out, { answer: r.answer, recent: r.recent, admitted, refused: r.refused, admitMs: Math.round(admitMs) });
  } catch (err) {
    out.error = err?.message ?? String(err);
  }
  console.info(`[measure-restore] ${JSON.stringify(out)}`);
  return out;
}
