/**
 * THE SEAM CROSSED: a relay whose operator hands out a tester code, and the client that carries it. A real relay with a
 * code set, a real `RelayTransport`: without the code the register is refused and the transport says so once
 * (`admission-refused`, never the code); with it the socket is registered. The code is read at each register, so one
 * entered later is used at the next connect. The secure agent hands each relay its own code by address.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { startRelay } from '@onderling/relay';
import { RelayTransport, ADMISSION_REFUSALS } from '@onderling/transports';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';

const CODE = 'alpha-testers-2026';
let relay = null;
const open = [];
afterEach(async () => {
  for (const tx of open.splice(0)) await tx.disconnect?.().catch(() => {});
  await relay?.stop?.(); relay = null;
});
const until = async (pred, ms = 4000) => {
  const t0 = Date.now();
  while (!pred()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => setTimeout(r, 20)); }
  return true;
};

async function dial(url, admissionCode) {
  const identity = await AgentIdentity.generate(new VaultMemory());
  const tx = new RelayTransport({ relayUrl: url, identity, ...(admissionCode !== undefined ? { admissionCode } : {}) });
  open.push(tx);
  const seen = { refused: [], connected: false };
  tx.on('admission-refused', (info) => seen.refused.push(info));
  tx.on('connect', () => { seen.connected = true; });
  tx.on('error', () => {});
  tx.connect().catch(() => {});
  return { tx, seen };
}

describe('a relay that asks for its tester code', () => {
  it('without the code: refused, told once, never registered', async () => {
    relay = await startRelay({ port: 0, testerCode: { code: CODE } });
    const { seen } = await dial(`ws://127.0.0.1:${relay.port}`);
    expect(await until(() => seen.refused.length > 0), 'the refusal never reached the client').toBe(true);
    expect(seen.refused[0]).toMatchObject({ reason: 'NEEDS_CODE' });
    expect(ADMISSION_REFUSALS).toContain(seen.refused[0].reason);
    expect(JSON.stringify(seen.refused)).not.toContain(CODE);
    expect(seen.connected).toBe(false);
  }, 20_000);

  it('with the code: registered', async () => {
    relay = await startRelay({ port: 0, testerCode: { code: CODE } });
    const { seen } = await dial(`ws://127.0.0.1:${relay.port}`, () => CODE);
    expect(await until(() => seen.connected), 'the coded client was not registered').toBe(true);
    expect(seen.refused).toEqual([]);
  }, 20_000);

  it('a wrong code is BAD_CODE', async () => {
    relay = await startRelay({ port: 0, testerCode: { code: CODE } });
    const { seen } = await dial(`ws://127.0.0.1:${relay.port}`, 'not-the-right-code');
    expect(await until(() => seen.refused.length > 0)).toBe(true);
    expect(seen.refused[0].reason).toBe('BAD_CODE');
  }, 20_000);
});
