/**
 * THE SEAM CROSSED: a relay whose operator hands out a tester code, and the client that carries it. A real relay with a
 * code set, a real `RelayTransport`: without the code the register is refused and the transport says so once
 * (`admission-refused`, never the code); with it the socket is registered. The code is read at each register, so one
 * entered later is used at the next connect. The secure agent hands each relay its own code by address.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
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

/**
 * The agent end of it: a real agent on a relay that asks for its code, refused; the person enters the code through the
 * `set-relay-code` op (what the relay question, the invite link and the box's ONDERLING_RELAY_CODE all call); the relay
 * in use is asked again on the open socket and registers it. The code is kept in the vault for that relay only, and
 * neither the op's answer nor the agent's refusal record carries it.
 */
describe('a real agent given its relay\'s tester code', () => {
  it('refused, then the code through set-relay-code: registered, kept for that relay only, never echoed', async () => {
    const { bootRealAgentNode, teardown } = await import('./support/pairRealAgents.js');
    const { RELAY_CODES_VAULT_KEY } = await import('../src/v2/relayCodes.js');
    relay = await startRelay({ port: 0, testerCode: { code: CODE } });
    const url = `ws://127.0.0.1:${relay.port}`;
    const { EventLog } = await import('../src/eventLog.js');
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const node = await bootRealAgentNode('tester', { agentOpts: { deviceLog } });
    const printed = [];   // every console line of the run: the code is never in one
    const spies = ['log', 'info', 'warn', 'error', 'debug'].map((m) => vi.spyOn(console, m).mockImplementation((...a) => { printed.push(a.map(String).join(' ')); }));
    try {
      const agent = node.agent;
      await agent.connectPeerTransport({ relayUrl: url, onPeerMessage: () => {} });
      expect(await until(() => agent.relayAdmissionRefusal?.()?.reason === 'NEEDS_CODE'), 'the refusal never reached the agent').toBe(true);
      let registered = false;   // the transport's `connect` fires on the relay's register answer, not the socket's open
      agent.relay.onSocketOpen(() => { registered = true; });

      const r = await agent.callSkill('basis', 'set-relay-code', { code: CODE });
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      expect(JSON.stringify(r)).not.toContain(CODE);
      expect(JSON.stringify(agent.relayAdmissionRefusal())).not.toContain(CODE);

      expect(await until(() => registered), 'the relay did not register the agent after the code').toBe(true);
      expect(agent.relayCodes.codeFor(url)).toBe(CODE);
      expect(agent.relayCodes.codeFor('wss://other.relay.test')).toBe(null);
      expect(String(await agent.vault.get(RELAY_CODES_VAULT_KEY))).toContain(url);
      expect(printed.filter((l) => l.includes(CODE)), 'the code was printed').toEqual([]);
      expect(JSON.stringify(deviceLog.query())).not.toContain(CODE);
    } finally { for (const s of spies) s.mockRestore(); await teardown(node); }
  }, 30_000);
});

/**
 * No door sets a code: a person at a Telegram (or any) door, even the bot's admin, is refused `set-relay-code`, and
 * nothing is kept. The op has no surface either, so no typed line carries a code into a thread, the history or a model.
 */
describe('a relay tester code is set by the device, never through a door', () => {
  it('the bot\'s admin at its door is refused and nothing is kept; the op declares no surface', async () => {
    const { bootRealAgentNode, teardown } = await import('./support/pairRealAgents.js');
    const { botOpLevel, botRoleAllows } = await import('../src/v2/botOpMap.js');
    const { default: manifest } = await import('../manifest.js');
    const node = await bootRealAgentNode('door', { agentOpts: { doorOpLevel: botOpLevel, doorRoleAllows: botRoleAllows } });
    try {
      const { agent } = node;
      await agent.setDoorCaller('telegram:2', 'admin');
      const r = await agent.callSkill('basis', 'set-relay-code', { url: 'wss://relay.test', code: CODE }, { caller: 'telegram:2', threadId: 'telegram:2' });
      expect(r?.ok, JSON.stringify(r)).toBe(false);
      expect(agent.relayCodes.codeFor('wss://relay.test')).toBe(null);
      const op = (manifest.operations ?? []).find((o) => o.id === 'set-relay-code');
      expect(op?.visibility).toBe('private');
      expect(Object.keys(op?.surfaces ?? {})).toEqual([]);
    } finally { await teardown(node); }
  }, 60_000);
});
