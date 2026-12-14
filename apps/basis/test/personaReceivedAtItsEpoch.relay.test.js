/**
 * A PERSONA RECEIVED AFTER A RESTORE COMES BACK AT THE EPOCH ITS CIRCLES HOLD (docs/decisions.md, 2026-12-14 "A
 * restore finds its circle-root epoch from the file's own address", its first named limit). The restore's phrase step
 * finds the general self's epoch from the file; a persona is received later (`receivePersonas`), with the phrase in hand
 * again, and came back at epoch 0: on an address its members had retired, until the retire's seek found the epoch.
 *
 * The walk: Buurt (a persona) founds a circle, Cor joins; the person retires their other devices on the phone, which
 * moves every self's circle root on (Buurt to epoch 1). The file written after that holds Buurt's row at its epoch-1
 * address. A new device: the phrase, the file, Buurt received. It comes back at epoch 1, proven by deriving that very
 * address from the phrase, never read off the file as a number.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory, RootKeyStoreVault } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { EventLog } from '../src/eventLog.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });

describe('a persona received after a restore comes back at the epoch its circles hold', () => {
  let relay; const nodes = [];
  afterAll(async () => { await teardown(...nodes); await relay?.close?.(); });

  it('Buurt, re-keyed to epoch 1 before the file was written, is received at epoch 1 on the new device', async () => {
    relay = await startJourneyRelay();
    const phone = await bootRealAgentNode('phone', { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    const cor = await bootRealAgentNode('cor', { agentOpts: { deviceLog: log() } });
    nodes.push(phone, cor);
    await connectNodesOverRelay([phone, cor], { relayUrl: relay.url });
    const b = (await phone.agent.callSkill('agents', 'createProfile', { name: 'Buurt' })).id;
    const { groupId: Y } = await createCircle(phone, { personaId: b, relayUrl: relay.url, name: 'Buurt' });
    await bindCircleAddresses([phone], Y);
    await joinExistingCircle(phone, cor, { groupId: Y, handle: 'cor' });
    for (const n of [phone, cor]) { await bindCircleAddresses([n], Y); await bindCircleAddressKeysFor({ agent: n.agent, circleId: Y }); }
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;

    // the retire on the phone: every self's root moves on, Buurt's to epoch 1, and its row in Y holds the new address
    const before = phone.agent.persona(b).circleRoot.epoch;
    const retired = await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [Y] });
    expect(retired?.ok, JSON.stringify(retired)).toBe(true);
    const epoch = phone.agent.persona(b).circleRoot.epoch;
    expect(epoch, 'the retire did not move Buurt\'s circle root on').toBeGreaterThan(before);
    const standing = phone.agent.circleAddressFor(Y);
    const file = (await phone.agent.callSkill('household', 'exportRecoveryFile', {}))?.file;
    expect(typeof file).toBe('string');

    // a NEW device: the phrase, the file, Buurt received, then the start that runs Buurt
    const ownerRootVault = new VaultMemory();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'persona-epoch-'));
    const vaults = { ownerRootVault, rootKeyStore: new RootKeyStoreVault({ vault: ownerRootVault }), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), pinboardPersistDb: { path: path.join(dir, 'pinboard-state.json') },
      householdPersistDb: { path: path.join(dir, 'household-state.json') } };
    const d2Log = log();
    const storage = memStorage();
    const pre = await bootRealAgentNode('d2-pre', { agentOpts: { ...vaults } });
    expect((await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).ok).toBe(true);
    await teardown(pre);
    const mid = await bootRealAgentNode('d2-mid', { agentOpts: { ...vaults, enrollOfferStorage: storage, deviceLog: d2Log } });
    expect((await mid.agent.callSkill('household', 'importRecoveryFile', { file }))?.ok).toBe(true);
    const got = await mid.agent.callSkill('household', 'receivePersonas', { mnemonic: phrase, personas: [b] });
    expect(got.ok, JSON.stringify(got)).toBe(true);
    await until(async () => (fs.existsSync(path.join(dir, 'pinboard-state.json')) && !fs.existsSync(path.join(dir, 'pinboard-state.json.tmp'))
      && fs.statSync(path.join(dir, 'pinboard-state.json')).size > 1000) || null, { timeout: 10_000, step: 100 });
    await teardown(mid);
    const d2 = await bootRealAgentNode('d2', { agentOpts: { ...vaults, enrollOfferStorage: storage, deviceLog: d2Log } });
    nodes.push(d2);

    expect(d2.agent.persona(b).circleRoot.epoch, 'Buurt came back at the first epoch, on an address its members retired').toBe(epoch);
    expect(d2.agent.circleAddressFor(Y), 'Buurt came back on another address than the one Cor holds').toBe(standing);
  }, 120_000);
});
