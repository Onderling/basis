/**
 * WHAT EACH CEREMONY WRITES WHEN IT RETIRES A DEVICE ON A PERSON'S RECORD. Five acts write that tombstone; each record is
 * compared whole (signatures are deterministic), so a changed field, a missing signature or a mint where none belongs is red.
 *
 *   · a device with NO record: minted already revoked, or left out (the retire's own walk over a second persona)
 *   · a LIVE record: revoked, with the authority's signed revocation; everything it held stays, the name included
 *   · a record REVOKED before: not touched, not signed again
 *   · nothing to change: nothing is written
 *   · a record that cannot be written: the retire and the revoke go on (their circle statements are the enforcement); the
 *     removal of a persona from this device stops, because its tombstone is the gate
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory, RootKeyStoreVault } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import {
  Bootstrap, wireDeviceId, deriveDeviceSeed, deviceDelegationPubKey, signDeviceDelegation, signDeviceRevocation, firstDeviceIdFor,
} from '@onderling/core';
import { setDeviceDelegation } from '@onderling/agent-registry';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { EventLog } from '../src/eventLog.js';

let agents = [];
afterEach(async () => { for (const a of agents) await a.shutdown?.(); agents = []; });
const boot = async (d = {}) => {
  const a = await createRealHouseholdAgent({
    seedHousehold: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(),
    registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }), ...d,
  });
  agents.push(a);
  return a;
};

/** The records a person's root makes: a live one, and the same one revoked. */
const recordsOf = (root) => {
  const live = (pid, deviceId, extra = {}) => ({
    ...signDeviceDelegation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId, pubKey: deviceDelegationPubKey(deriveDeviceSeed(root.deriveAgentSeed(pid), deviceId)) }),
    ...extra,
  });
  const revoked = (pid, deviceId, extra = {}) => ({ ...live(pid, deviceId, extra), revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId }) });
  return { live, revoked };
};
/** Put these records on a persona's row, as a sync would have. */
const plant = async (agent, pid, records) => {
  const registry = agent.agentsRegistry();
  const entry = await registry.lookup(pid);
  let properties = entry.properties ?? {};
  for (const rec of records) properties = setDeviceDelegation(properties, rec.deviceId, rec);
  await registry.register({ ...entry, properties });
};
/** Every write of a persona's device records from here on; `refuse` names the rows whose write fails. */
const watch = (agent, { refuse = [] } = {}) => {
  const registry = agent.agentsRegistry();
  const before = registry.register;
  const writes = [];
  registry.register = async (entry) => {
    const now = JSON.stringify(entry.properties?.deviceDelegations?.value ?? null);
    const was = JSON.stringify((await registry.lookup(entry.agentId))?.properties?.deviceDelegations?.value ?? null);
    if (now !== was) { writes.push(entry.agentId); if (refuse.includes(entry.agentId)) throw new Error('disk full'); }
    return before.call(registry, entry);
  };
  return { of: (pid) => writes.filter((p) => p === pid).length };
};
/** A person on their first phone, with a second persona. */
const person = async () => {
  const agent = await boot();
  const mnemonic = (await agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
  const root = Bootstrap.fromMnemonic(mnemonic);
  const { id: werk } = await agent.callSkill('agents', 'createProfile', { name: 'Werk' });
  return { agent, mnemonic, root, werk, ...recordsOf(root) };
};
/** A record revoked before, with a signature this root would not make again: signing it anew shows. */
const asItWas = (rec) => ({ ...rec, revocation: { ...rec.revocation, sig: 'as-it-was' } });
/** The same person's second device, which runs both personas and is on both rows. */
const laptop = async () => {
  const p = await person();
  const ownerRootVault = new VaultMemory();
  const disk = { ownerRootVault, rootKeyStore: new RootKeyStoreVault({ vault: ownerRootVault }), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
  const pre = await boot(disk);
  expect((await pre.callSkill('household', 'enrollDevice', { mnemonic: p.mnemonic, personas: [p.werk] })).ok).toBe(true);
  await pre.shutdown?.();
  const agent = await boot(disk);
  const wire = agent.persona(p.werk).enrolledDevice.deviceId;
  return { ...p, agent, wire, remove: () => agent.callSkill('household', 'removePersonaHere', { mnemonic: p.mnemonic, personaId: p.werk }) };
};
const LABEL = { label: 'Oude telefoon', issuedAt: '2026-01-02T03:04:05.000Z' };
const TILL = 120_000;

describe('the retire of every other device', () => {
  it('the general persona and a second one: the live ones are revoked, the revoked one is not signed again', async () => {
    const p = await person();
    await plant(p.agent, 'default', [p.live('default', 'dev-live', LABEL), asItWas(p.revoked('default', 'dev-gone', LABEL))]);
    await plant(p.agent, p.werk, [p.live(p.werk, 'w-live', LABEL), asItWas(p.revoked(p.werk, 'w-gone'))]);
    const before = { general: await p.agent.deviceRecordsOf('default'), werk: await p.agent.deviceRecordsOf(p.werk) };
    const writes = watch(p.agent);
    const r = await p.agent.callSkill('household', 'replaceDevice', { mnemonic: p.mnemonic });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(r.known).toEqual({ 'dev-live': true });

    expect(await p.agent.deviceRecordsOf('default')).toEqual({ ...before.general, 'dev-live': p.revoked('default', 'dev-live', LABEL) });
    expect(await p.agent.deviceRecordsOf(p.werk)).toEqual({ ...before.werk, 'w-live': p.revoked(p.werk, 'w-live', LABEL) });
    expect([writes.of('default'), writes.of(p.werk)], 'one write per row').toEqual([1, 1]);

    // again: nothing is left to revoke, and nothing is written
    const again = watch(p.agent);
    expect((await p.agent.callSkill('household', 'replaceDevice', { mnemonic: p.mnemonic }))?.ok).toBe(true);
    expect([again.of('default'), again.of(p.werk)]).toEqual([0, 0]);
  }, TILL);

  it('this device stays, on both rows', async () => {
    const p = await laptop();
    const own = { default: p.agent.persona('default').enrolledDevice.deviceId, [p.werk]: p.wire };
    for (const pid of Object.keys(own)) {
      expect((await p.agent.deviceRecordsOf(pid))[own[pid]], 'it is on the row').toBeTruthy();
      await plant(p.agent, pid, [p.live(pid, 'dev-live')]);
    }
    const r = await p.agent.callSkill('household', 'replaceDevice', { mnemonic: p.mnemonic });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    for (const pid of Object.keys(own)) {
      const recs = await p.agent.deviceRecordsOf(pid);
      expect(recs[own[pid]].revoked ?? false, `this device on ${pid}`).toBe(false);
      expect(recs['dev-live']).toEqual(p.revoked(pid, 'dev-live'));
    }
  }, TILL);

  it('on a restored device the first one has no record: it is minted already revoked', async () => {
    const p = await person();
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await boot(vaults);
    expect(await pre.callSkill('household', 'restoreOwnerPhrase', { mnemonic: p.mnemonic })).toMatchObject({ ok: true });
    await pre.shutdown?.();
    const fresh = await boot(vaults);
    const first = wireDeviceId(p.root.deriveAgentSeed('default'), firstDeviceIdFor(p.root));
    expect((await fresh.deviceRecordsOf('default'))?.[first], 'no record of it here').toBeUndefined();
    const r = await fresh.callSkill('household', 'replaceDevice', { mnemonic: p.mnemonic });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(r.known).toEqual({ [first]: false });
    expect((await fresh.deviceRecordsOf('default'))[first]).toEqual(p.revoked('default', first));
  }, TILL);

  it('a row that cannot be written: the retire goes on', async () => {
    const p = await person();
    await plant(p.agent, 'default', [p.live('default', 'dev-live')]);
    await plant(p.agent, p.werk, [p.live(p.werk, 'w-live')]);
    watch(p.agent, { refuse: ['default', p.werk] });
    expect((await p.agent.callSkill('household', 'replaceDevice', { mnemonic: p.mnemonic }))?.ok).toBe(true);
    expect((await p.agent.deviceRecordsOf('default'))['dev-live']).toEqual(p.live('default', 'dev-live'));
    expect((await p.agent.deviceRecordsOf(p.werk))['w-live']).toEqual(p.live(p.werk, 'w-live'));
  }, TILL);
});

describe('the revoke of one device', () => {
  const INTERNAL = 'i-lost-0123456789';
  /** The lost device's line on the private device map, as the own-devices sync carried it here. */
  const mapped = async (p) => {
    const general = wireDeviceId(p.root.deriveAgentSeed('default'), INTERNAL);
    await (await p.agent.ownStore()).put({ type: 'device-link', id: `device-link:${general}`, wireId: general, internalId: INTERNAL }, { by: 'test' });
    const at = (gen) => wireDeviceId(p.root.deriveAgentSeed(p.werk), gen ? `${INTERNAL}/${gen}` : INTERNAL);
    return { general, at };
  };
  const revoke = (p, deviceId) => p.agent.callSkill('household', 'revokeDevice', { mnemonic: p.mnemonic, deviceId, circleIds: [] });

  it('no record on either row: minted already revoked on both, one write each; a second revoke writes nothing', async () => {
    const p = await person();
    const { general, at } = await mapped(p);
    const writes = watch(p.agent);
    const r = await revoke(p, general);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, known: false, revokedUnder: { default: general, [p.werk]: at(0) } });
    expect((await p.agent.deviceRecordsOf('default'))[general]).toEqual(p.revoked('default', general));
    expect((await p.agent.deviceRecordsOf(p.werk))[at(0)]).toEqual(p.revoked(p.werk, at(0)));
    expect(writes.of(p.werk)).toBe(1);

    const recs = [await p.agent.deviceRecordsOf('default'), await p.agent.deviceRecordsOf(p.werk)];
    const again = watch(p.agent);
    expect(await revoke(p, general)).toMatchObject({ ok: true, known: true });
    expect([await p.agent.deviceRecordsOf('default'), await p.agent.deviceRecordsOf(p.werk)]).toEqual(recs);
    expect([again.of('default'), again.of(p.werk)]).toEqual([0, 0]);
  }, TILL);

  it('live on both rows: revoked, the name kept; every generation up to the first that is absent, and none after it', async () => {
    const p = await person();
    const { general, at } = await mapped(p);
    await plant(p.agent, 'default', [p.live('default', general, LABEL), p.live('default', 'dev-other')]);
    await plant(p.agent, p.werk, [asItWas(p.revoked(p.werk, at(0))), p.live(p.werk, at(1), LABEL), p.live(p.werk, at(2)), p.live(p.werk, at(4))]);
    const r = await revoke(p, general);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, known: true, revokedUnder: { default: general, [p.werk]: at(2) } });
    expect(await p.agent.deviceRecordsOf('default')).toMatchObject({ [general]: p.revoked('default', general, LABEL), 'dev-other': p.live('default', 'dev-other') });
    const werk = await p.agent.deviceRecordsOf(p.werk);
    expect(werk).toMatchObject({ [at(0)]: asItWas(p.revoked(p.werk, at(0))), [at(1)]: p.revoked(p.werk, at(1), LABEL), [at(2)]: p.revoked(p.werk, at(2)) });
    expect(werk[at(3)], 'the absent one ends the walk and is not minted').toBeUndefined();
    expect(werk[at(4)], 'past it nothing is touched').toEqual(p.live(p.werk, at(4)));
    expect((await p.agent.deviceRecordsOf('default'))['dev-other'].revoked).toBeUndefined();
  }, TILL);

  it('a row that cannot be written: the revoke goes on', async () => {
    const p = await person();
    const { general, at } = await mapped(p);
    await plant(p.agent, 'default', [p.live('default', general)]);
    await plant(p.agent, p.werk, [p.live(p.werk, at(0))]);
    watch(p.agent, { refuse: ['default', p.werk] });
    expect(await revoke(p, general)).toMatchObject({ ok: true, known: true, revokedUnder: { default: general, [p.werk]: at(0) } });
    expect((await p.agent.deviceRecordsOf('default'))[general]).toEqual(p.live('default', general));
  }, TILL);

  it('the phrase: no phrase at all, somebody else\'s, and the words each refusal carries', async () => {
    const p = await person();
    const other = await boot();
    const theirs = (await other.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    for (const op of ['revokeDevice', 'replaceDevice']) {
      const ask = (mnemonic) => p.agent.callSkill('household', op, { mnemonic, deviceId: 'dev-x' });
      for (const bad of ['', 'geen woorden']) expect(await ask(bad), op).toEqual({ ok: false, outcome: 'invalid-phrase', error: 'invalid-phrase' });
      expect(await ask(theirs), op).toEqual({ ok: false, outcome: 'wrong-phrase', error: 'wrong-phrase' });
    }
    expect((await p.agent.deviceRecordsOf('default'))['dev-x']).toBeUndefined();
  }, TILL);
});

describe('the removal of a persona from this device', () => {
  it('its live record is revoked, what it held stays', async () => {
    const p = await laptop();
    const { [p.wire]: was, ...others } = await p.agent.deviceRecordsOf(p.werk);
    expect(was.revoked ?? false).toBe(false);
    const writes = watch(p.agent);
    expect(await p.remove()).toMatchObject({ ok: true, deviceId: p.wire });
    expect(await p.agent.deviceRecordsOf(p.werk)).toEqual({ ...others, [p.wire]: { ...was, revoked: true, revocation: p.revoked(p.werk, p.wire).revocation } });
    expect(writes.of(p.werk)).toBe(1);
  }, TILL);

  it('a row that cannot be written: nothing is removed, and it says so', async () => {
    const p = await laptop();
    watch(p.agent, { refuse: [p.werk] });
    expect(await p.remove()).toEqual({ ok: false, error: 'storage' });
    expect(p.agent.persona(p.werk), 'it still runs here').toBeTruthy();
  }, TILL);
});
