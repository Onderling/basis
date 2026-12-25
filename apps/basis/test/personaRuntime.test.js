/**
 * THE PERSONA RUNTIME — the bundle of keys an agent runs for one persona, named once (`createPersonaRuntime`): its
 * profile seed, the device seed it derives per-circle keys from, the device's delegation record, its per-circle
 * identities and addresses, the authority its commitments name, and its person key's starting point.
 *
 * With N = 1 this is a pure refactor: the agent builds the 'default' persona through the factory, and everything it
 * exposes agrees with what the factory derives. The two-persona promises are written now and stay `todo` until a
 * second persona runs on the wire.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveDeviceSeed, deriveCircleAddress, deriveCircleRoot, ceremonyCommitment, authorityPubKeyB64Of } from '@onderling/core';
import { createPersonaRuntime } from '../src/core/agent/personaRuntime.js';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';

const CIRCLE = 'circle-persona-runtime';

describe('createPersonaRuntime — one persona\'s keys, named once (N = 1)', () => {
  it('the default persona under root custody: a device seed from its wire id, per-circle keys and a commitment from it', async () => {
    const root = Bootstrap.create().bootstrap;
    const p = await createPersonaRuntime({ profileId: 'default', ownerRoot: root, custody: { mode: 'root' }, chatVault: new VaultMemory() });
    expect(p.profileId).toBe('default');
    expect(p.enrolledDevice?.deviceId).toMatch(/^d-[0-9a-f]{32}$/);
    const seed = deriveDeviceSeed(root.deriveAgentSeed('default'), p.enrolledDevice.deviceId);
    expect(p.deviceDerivationSeed).toEqual(seed);
    // the per-circle keys are the persona's: from its circle root, not from this device's seed
    expect(p.circleAddressFor(CIRCLE)).toBe(deriveCircleAddress(deriveCircleRoot(root.deriveAgentSeed('default'), 0), CIRCLE));
    expect(p.authorityPubKeyB64).toBe(authorityPubKeyB64Of(root.deriveProfileAuthority('default')));
    expect(p.ceremonyCommitmentFor(CIRCLE)).toBe(ceremonyCommitment(p.authorityPubKeyB64, CIRCLE));
    expect((await p.circleIdentityFor(CIRCLE)).pubKey).toBe(p.circleAddressFor(CIRCLE));
    expect(p.initialPersonKey?.version).toBe(1);
  });

  it('a re-key keeps exactly ONE previous root beside the current, through a restart; the next re-key replaces it, a step back or a restore\'s seek keeps none', async () => {
    const root = Bootstrap.create().bootstrap;
    const chatVault = new VaultMemory();
    const boot = () => createPersonaRuntime({ profileId: 'default', ownerRoot: root, custody: { mode: 'root' }, chatVault });
    const rootAt = (e) => deriveCircleRoot(root.deriveAgentSeed('default'), e);
    const at = (e) => deriveCircleAddress(rootAt(e), CIRCLE);
    const p = await boot();
    expect(p.previousCircleAddressFor(CIRCLE), 'a persona that never re-keyed holds no previous root').toBeNull();
    expect(await p.switchCircleRoot({ epoch: 1, seed: rootAt(1) })).toBe(true);
    expect(p.circleAddressFor(CIRCLE)).toBe(at(1));
    expect(p.previousCircleAddressFor(CIRCLE)).toBe(at(0));
    // the restart: the same disk, a new runtime
    const again = await boot();
    expect(again.circleAddressFor(CIRCLE)).toBe(at(1));
    expect(again.previousCircleAddressFor(CIRCLE), 'the restart lost the previous root').toBe(at(0));
    expect((await again.previousCircleIdentityFor(CIRCLE)).pubKey).toBe(at(0));
    expect(typeof again.previousCircleAddressSignerFor(CIRCLE)).toBe('function');
    // the next re-key: the one previous is now the root it moved off, the oldest gone
    await again.switchCircleRoot({ epoch: 2, seed: rootAt(2) });
    expect((await boot()).previousCircleAddressFor(CIRCLE)).toBe(at(1));
    // a step back (a restored device that found no member at a later epoch) keeps none
    await again.switchCircleRoot({ epoch: 1, seed: rootAt(1), back: true });
    expect((await boot()).previousCircleAddressFor(CIRCLE)).toBeNull();
    // a restored device's seek forward keeps none either: it said nothing from the root it left
    await again.switchCircleRoot({ epoch: 2, seed: rootAt(2), seek: true });
    expect((await boot()).previousCircleAddressFor(CIRCLE)).toBeNull();
  });

  it('the NEXT root is kept in the same slot from before the introductions: a restart holds it and speaks from none of it; the move promotes it in one write', async () => {
    const root = Bootstrap.create().bootstrap;
    const chatVault = new VaultMemory();
    const boot = () => createPersonaRuntime({ profileId: 'default', ownerRoot: root, custody: { mode: 'root' }, chatVault });
    const rootAt = (e) => deriveCircleRoot(root.deriveAgentSeed('default'), e);
    const at = (e) => deriveCircleAddress(rootAt(e), CIRCLE);
    const p = await boot();
    expect(p.nextRoot).toBeNull();
    expect(await p.keepNextRoot({ epoch: 1, seed: rootAt(1) })).toBe(true);
    const again = await boot();
    expect(again.nextRoot).toEqual({ epoch: 1, seed: rootAt(1) });
    expect(again.circleAddressFor(CIRCLE), 'kept is not moved').toBe(at(0));
    expect(await again.keepNextRoot({ epoch: 0, seed: rootAt(0) }), 'never at or below the present one').toBe(false);
    expect(again.nextRoot.epoch).toBe(1);
    // a vault that cannot be written: the device stays whole, at the old root with the next one still kept
    const set = chatVault.set.bind(chatVault);
    chatVault.set = async () => { throw new Error('disk full'); };
    await expect(again.switchCircleRoot({ epoch: 1, seed: rootAt(1) })).rejects.toThrow('disk full');
    expect(again.nextRoot.epoch).toBe(1);
    let writes = 0;
    chatVault.set = async (...a) => { writes += 1; return set(...a); };
    expect(await again.switchCircleRoot(again.nextRoot)).toBe(true);
    expect(writes).toBe(1);
    const moved = await boot();
    expect([moved.circleAddressFor(CIRCLE), moved.previousCircleAddressFor(CIRCLE), moved.nextRoot]).toEqual([at(1), at(0), null]);
    // given up: another device of the person re-keyed past it
    await moved.keepNextRoot({ epoch: 2, seed: rootAt(2) });
    await moved.dropNextRoot();
    expect((await boot()).nextRoot).toBeNull();
  });

  it('a persona other than the default needs the owner root on the device — a delegated device cannot derive one', async () => {
    await expect(createPersonaRuntime({ profileId: 'p-0123456789ab', ownerRoot: null, custody: { mode: 'delegation', deviceId: 'd' }, chatVault: new VaultMemory() }))
      .rejects.toThrow(/ceremony-required/);
  });

  it('the agent runs the default persona through it: what the agent exposes is what the factory derives', async () => {
    const v = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const agent = await createRealHouseholdAgent({ seedHousehold: false, ...v });
    const root = Bootstrap.fromMnemonic((await agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic);
    const id = (await agent.callSkill('agents', 'getProfileProperties', { id: 'default' }))?.properties;
    expect(id).toBeTruthy();
    expect(agent.ceremonyCommitmentFor(CIRCLE)).toBe(ceremonyCommitment(authorityPubKeyB64Of(root.deriveProfileAuthority('default')), CIRCLE));
    expect(agent.persona?.('default')?.circleAddressFor(CIRCLE)).toBe(agent.circleAddressFor(CIRCLE));
    // the live identities ride the persona: its chat identity is the agent's webid, its person key the agent's
    expect(agent.persona('default').chatId.pubKey).toBe(agent.identity.chat.pubKey);
    expect(agent.persona('default').personKey?.version).toBe(agent.personKey()?.version);
  }, 60_000);
});

describe('two personas on one device share nothing on the wire (waits on a second persona running)', () => {
  it.todo('no key, address, pair-circle id, relay socket, wire device id, commitment or sibling set in common');
  it.todo('a co-member of both sees two members with two commitments');
  // 'nothing root-level in either persona\'s records' — real now: personaCreateRunning.test.js
  it.todo('the phrase rebuilds both; the restore picker re-binds only the chosen one');
  it.todo('a revoked device loses every persona it held');
});
