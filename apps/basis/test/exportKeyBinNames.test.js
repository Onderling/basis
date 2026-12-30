// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * `export-key.mjs unlock --from <file>` takes the names the export shelf itself writes: the nightly file AND the
 * pre-update file (the one a RESET release tells the admin to import). Found on the tablet 2026-12-30 (ledger L2173):
 * the script had a pattern of its own that knew only the nightly name, so the pre-update file was refused.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createExportKeyFile } from '../src/v2/exportKeyFile.js';
import { EXPORT_KEY_FILE, UNLOCKED_KEY_FILE, preUpdateNameFor } from '../src/v2/householdExportShelf.js';
import { sealExport } from '../src/v2/householdExportSeal.js';

const BIN = fileURLToPath(new URL('../bin/export-key.mjs', import.meta.url));
const PASS = 'een lange passphrase voor de test';

/** A box's data dir whose /exports holds one file sealed to a key that is NOT on this box (a new box). */
async function boxWith(name) {
  const old = new Map();
  const k = createExportKeyFile({ files: { read: (n) => old.get(n) ?? null, write: (n, t) => { old.set(n, t); }, remove: (n) => { old.delete(n); } } });
  await k.set(PASS);
  const d = mkdtempSync(path.join(tmpdir(), 'export-key-names-'));
  mkdirSync(path.join(d, 'exports'));
  writeFileSync(path.join(d, 'exports', name), JSON.stringify(sealExport({ exportedAt: 'x', people: [] }, JSON.parse(old.get(EXPORT_KEY_FILE)))));
  return d;
}

const unlockFrom = (d, name) => spawnSync(process.execPath, [BIN, 'unlock', '--data-dir', d, '--from', name], { input: `${PASS}\n`, encoding: 'utf8', timeout: 60_000 });

describe('export-key unlock --from: the shelf\'s own names', () => {
  it('a pre-update file opens its key on the box (it was refused: "--from takes a file name from /exports")', async () => {
    const name = preUpdateNameFor(new Date('2026-12-30T14:35:00').getTime(), 'c5a559b5d602');
    expect(name).toBe('pre-update-2026-12-30-1435-c5a559b5d602.json');
    const d = await boxWith(name);
    const r = unlockFrom(d, name);
    expect(r.stderr).not.toContain('--from takes a file name');
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(path.join(d, UNLOCKED_KEY_FILE))).toBe(true);
    expect(JSON.parse(readFileSync(path.join(d, UNLOCKED_KEY_FILE), 'utf8')).secretKey).toBeTruthy();
  }, 60_000);

  it('the nightly file still opens; a name that is not the shelf\'s is refused before anything is read', async () => {
    const d = await boxWith('household-export-2026-12-30-0200.json');
    expect(unlockFrom(d, 'household-export-2026-12-30-0200.json').status).toBe(0);
    for (const bad of ['vault.json', 'household-export-x.json', 'pre-update-2026-12-30-1435-c5a559b5d602.json.bak']) {
      const r = unlockFrom(d, bad);
      expect(r.status, bad).toBe(2);
      expect(r.stderr).toContain('--from takes a file name');
    }
  }, 60_000);
});
