/**
 * The trail WIRING in the real composition (one-log step E, batch-4 trail emitters):
 *
 *   • a successful `set-param` through the waist lands a SETTINGS-CHANGE entry on the
 *     device log — the param KEY as the target pointer, never the value;
 *   • the OWNER's own ops do NOT land agent-action entries, even though every GUI op
 *     crosses the same dispatch membrane in-process (a bot-audit surface must not
 *     become self-surveillance);
 *   • a foreign caller exercising a skill DOES land one, read back via agentTrailRows.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { EventLog } from '../src/eventLog.js';
import { agentTrailRows } from '../src/v2/circleStream.js';
import { createMemoryBackend } from '@onderling/pseudo-pod';

const boot = (deviceLog) => createRealHouseholdAgent({
  seedHousehold: false,
  ownerRootVault: new VaultMemory(),
  chatVault: new VaultMemory(),
  deviceLog,
});
// a persona needs the profile registry across the boot (as every shell has one)
const bootWithRegistry = (deviceLog) => createRealHouseholdAgent({
  seedHousehold: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), deviceLog, registryBackend: createMemoryBackend(),
});

describe('trail emitters at the waist', () => {
  it('set-param lands a settings-change with the KEY, not the value', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const a = await boot(deviceLog);
    const res = await a.callSkill('params', 'set-param', { key: 'nearby.ask.defaultTtlMs', value: 123_000 });
    expect(res.ok).toBe(true);

    const rows = deviceLog.query().filter((e) => e.type === 'settings-change');
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toMatchObject({
      op: 'set-param', via: 'owner', outcome: 'ok',
      target: { kind: 'param', ref: 'nearby.ask.defaultTtlMs' },
    });
    expect(JSON.stringify(rows[0])).not.toContain('123000');   // the value never rides the trail
  });

  it('how the app looks, set through its own op: on the same trail, and the shell that paints is told', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const a = await boot(deviceLog);
    const seen = [];
    const stop = a.onAppearanceChanged(() => seen.push(a.getParamValue('display.look')));
    const res = await a.callSkill('params', 'setAppearance', { look: 'warm' });
    expect(res).toMatchObject({ ok: true, was: { look: 'neutral' } });
    expect(seen).toEqual(['warm']);
    expect(deviceLog.query().filter((e) => e.type === 'settings-change').map((e) => e.payload.target.ref)).toEqual(['display.look']);
    // refused before anything is written: no word to the shell, nothing on the trail
    expect((await a.callSkill('params', 'setAppearance', { look: 'green' })).ok).toBe(false);
    stop();
    await a.callSkill('params', 'setAppearance', { look: 'cool' });
    expect(seen).toEqual(['warm']);
    expect(a.getParamValue('display.look')).toBe('cool');
  });

  it('a REFUSED set-param (internal param) lands nothing', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const a = await boot(deviceLog);
    const res = await a.callSkill('params', 'set-param', { key: 'pinboard.inviteRedemptionSystemCap', value: 9 });
    expect(res.ok).toBe(false);
    expect(deviceLog.query().filter((e) => e.type === 'settings-change')).toHaveLength(0);
  });

  it('the owner\'s own ops cross the membrane without an agent-action entry', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const a = await boot(deviceLog);
    await a.callSkill('household', 'listOpenItems', { type: 'shopping' });   // a real in-process dispatch
    expect(deviceLog.query().filter((e) => e.type === 'agent-action')).toHaveLength(0);
  });

  it('a FOREIGN caller\'s exercise lands an agent-action, readable via agentTrailRows', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const a = await boot(deviceLog);
    // Drive the wired sink exactly as the membrane does for a non-owner caller — the
    // membrane→sink crossing itself is pinned in packages/core/test/agentTrail.test.js;
    // here the subject is the app-side rule (filter + landing + read-back).
    a.sa.agent.trailSink({ actor: 'agent-key-xyz', op: 'listOpen', via: 'grant:tok-1', outcome: 'ok' });

    const rows = agentTrailRows({ actor: 'agent-key-xyz', events: deviceLog.query(), circles: [] });
    expect(rows).toHaveLength(1);
    expect(rows[0].event.payload).toMatchObject({ op: 'listOpen', via: 'grant:tok-1', outcome: 'ok' });
    // …and the owner lens stays empty without an explicit actor (never fall open).
    expect(agentTrailRows({ events: deviceLog.query(), circles: [] })).toHaveLength(0);
  });

  it('a persona of the owner is the owner too: its in-process exercise lands no agent-action', async () => {
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const a = await bootWithRegistry(deviceLog);
    const { id } = await a.callSkill('agents', 'createProfile', { name: 'Buurt' });
    const B = a.persona(id);
    a.sa.agent.trailSink({ actor: B.chatId.pubKey, op: 'whoAmI', via: 'peer', outcome: 'ok' });
    expect(deviceLog.query().filter((e) => e.type === 'agent-action')).toHaveLength(0);
    a.sa.agent.trailSink({ actor: 'agent-key-xyz', op: 'whoAmI', via: 'peer', outcome: 'ok' });
    expect(deviceLog.query().filter((e) => e.type === 'agent-action')).toHaveLength(1);
  }, 60_000);
});
