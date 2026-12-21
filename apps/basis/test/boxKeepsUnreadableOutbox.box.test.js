// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A PERSON'S ALWAYS-ON DEVICE KEEPS AN OUTBOX IT CANNOT READ, AND SAYS SO — booted for real. The box holds what waits
 * for an offline member in its outbox; a copy this build cannot read (a torn write, a newer build's file) must stay on
 * disk byte for byte, never be written over as an empty queue, and the box's log must say, in the person's words, that
 * messages changed now are not kept. The rule lives below the box (the store gate, `mapSnapshotGate`, and the secure
 * agent's outbox); this test pins that the box's own composition reaches it: the companion-node's held-messages file
 * did the same, and the companion is now this device (docs/architecture.md, the Surfaces home).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNNER = fileURLToPath(new URL('../bin/device-runner.mjs', import.meta.url));
const nl = JSON.parse(readFileSync(new URL('../src/locales/circle.nl.json', import.meta.url), 'utf8'));
const TORN = '{"v":1,"peers":[["peer-x"';

describe('the box and an outbox it cannot read', () => {
  const cleanup = [];
  afterAll(async () => { for (const f of cleanup.reverse()) { try { await f(); } catch { /* */ } } });

  it('keeps the file as it is and says, in words, that messages are not kept', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'basis-torn-outbox-'));
    cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
    const outbox = path.join(dataDir, 'outbox.json');
    writeFileSync(outbox, TORN);
    let out = '';
    const child = spawn(process.execPath, [RUNNER, '--data-dir', dataDir], {
      env: { PATH: process.env.PATH, HOME: dataDir, BASIS_VAULT_PASSPHRASE: 'test-only-passphrase', ONDERLING_PRIMARY_DEVICE: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (b) => { out += String(b); });
    child.stderr.on('data', (b) => { out += String(b); });
    cleanup.push(() => { child.kill('SIGKILL'); });
    const t0 = Date.now();
    while (Date.now() - t0 < 90_000 && !out.includes('device-runner: up')) await new Promise((r) => { setTimeout(r, 300); });
    expect(out, `the box never came up:\n${out.slice(-1500)}`).toContain('device-runner: up');
    await new Promise((r) => { setTimeout(r, 2000); });   // a save that would write over it has had its chance
    expect(out).toContain(`device-runner: ${nl.storeNotice.unreadable.text}`);
    expect(out).toContain(nl.storeNotice.kind.messages.text);
    expect(readFileSync(outbox, 'utf8')).toBe(TORN);
  }, 120_000);
});
