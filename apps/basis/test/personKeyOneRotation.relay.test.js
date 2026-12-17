/**
 * ONE ROTATION OF THE PERSON KEY, in both ceremonies. A revoke and a retire-the-others each leave the person a key no
 * lost device can derive or was handed: the next version stands above this device's own AND above every version the
 * person's rows show that the phrase itself derives, so a restored device (which starts at 1 again) cannot hand out a
 * version a lost device already held. A key that could not rotate is said.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, personKeyPubKeyB64, derivePersonKeySeed } from '@onderling/core';
import { bootPersonWithLaptop } from './support/personWithLaptop.js';
import { until, teardown } from './support/pairRealAgents.js';
import { nextPersonKey, highestDerivedVersion } from '../src/v2/personKeyRotation.js';

let C = null;   // the circle's id, minted by its create (bootPersonWithLaptop hands it over)
const rowOf = async (node, webid) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? []).find((m) => m.webid === webid) ?? null;

describe('the next person key, from the phrase and what the rows show', () => {
  const { bootstrap: root } = Bootstrap.create();
  const seed = root.deriveAgentSeed('default');
  const keyAt = (version) => ({ version, pubKey: personKeyPubKeyB64(derivePersonKeySeed(seed, version)) });

  it('a row counts only when the phrase derives that key at that version', () => {
    expect(highestDerivedVersion(seed, [keyAt(3), keyAt(2)])).toBe(3);
    expect(highestDerivedVersion(seed, [keyAt(2), { version: 93, pubKey: keyAt(1).pubKey }, null, { version: 'x' }])).toBe(2);
    expect(highestDerivedVersion(seed, [])).toBe(0);
  });

  it('a device behind its rows goes above them, with the links between and every older seed', () => {
    const held = { version: 1, seed: derivePersonKeySeed(seed, 1), previous: [] };
    const k = nextPersonKey({ root, profileId: 'default', self: 'anna', held, rowKeys: [keyAt(3)], circleIds: ['c'] });
    expect([k.version, personKeyPubKeyB64(k.seed)]).toEqual([4, keyAt(4).pubKey]);
    expect(k.links.map((l) => [l.prevVersion, l.version])).toEqual([[1, 2], [2, 3], [3, 4]]);
    expect(k.previous.map((p) => p.version)).toEqual([1, 2, 3]);
    expect(Object.keys(k.reveals)).toEqual(['c']);
  });

  it('a planted version does not push it up', () => {
    const held = { version: 2, seed: derivePersonKeySeed(seed, 2), previous: [] };
    expect(nextPersonKey({ root, profileId: 'default', self: 'anna', held, rowKeys: [{ version: 93, pubKey: 'planted' }], circleIds: [] }).version).toBe(3);
  });
});

describe('retiring every other device', () => {
  let p;
  afterAll(async () => { await teardown(p?.phone, p?.bea, p?.laptop); await p?.relay?.close?.(); });

  it('rotates the person key: Bea folds the next version, and the retired laptop is not handed it', async () => {
    p = await bootPersonWithLaptop((id) => { C = id; });
    const { phone, bea, laptop, phrase } = p;
    const before = phone.agent.personKey();
    const r = await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: [C] });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.personKeyVersion, JSON.stringify(r)).toBe(before.version + 1);
    expect(phone.agent.personKey().version).toBe(before.version + 1);
    expect(await until(async () => ((await rowOf(bea, phone.pubKey))?.personKey?.version === before.version + 1 ? true : null), { timeout: 20_000, step: 200 }), 'Bea still counts the key the retired laptop holds').toBe(true);
    expect(laptop.agent.personKey().version, 'the retired laptop was handed the new key').toBe(before.version);
  }, 180_000);
});

describe('a key that did not rotate is said', () => {
  let p;
  afterAll(async () => { await teardown(p?.phone, p?.bea, p?.laptop); await p?.relay?.close?.(); });

  it('the revoke answers partial and names it', async () => {
    p = await bootPersonWithLaptop((id) => { C = id; });
    const { phone, laptop, phrase } = p;
    // the sealed vault refuses the write of the new key
    const vault = phone.agent.persona('default').vault;
    const set = vault.set.bind(vault);
    vault.set = async (k, v) => { if (k === 'person-key') throw new Error('disk full'); return set(k, v); };
    const r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: [C] });
    vault.set = set;
    expect(r).toMatchObject({ ok: true, outcome: 'partial', undone: ['person-key:default'] });
    expect(r.personKeyVersion).toBeUndefined();
  }, 180_000);
});

describe('the lost device is the one that signs for the person', () => {
  let p;
  afterAll(async () => { await teardown(p?.phone, p?.bea, p?.laptop); await p?.relay?.close?.(); });

  it('the new key is not handed to it to announce: Bea folds it though the laptop withholds everything', async () => {
    p = await bootPersonWithLaptop((id) => { C = id; });
    const { phone, bea, laptop, phrase } = p;
    await laptop.agent.spinePoint.claim();
    const id = laptop.agent.persona('default').enrolledDevice?.deviceId;
    expect(await until(() => (phone.agent.spinePoint.of('default')?.deviceId === id ? true : null), { timeout: 15_000, step: 100 }), 'the laptop is not the signing device: this walk proves nothing').toBe(true);
    const before = phone.agent.personKey().version;
    await teardown(laptop);   // it answers nothing from here on
    const r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: id, circleIds: [C] });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await until(async () => ((await rowOf(bea, phone.pubKey))?.personKey?.version === before + 1 ? true : null), { timeout: 45_000, step: 200 }), 'the new key was handed to the lost device and never reached Bea').toBe(true);
  }, 240_000);
});

describe('a rotation with no re-key after it (a self with no circle root)', () => {
  let p;
  afterAll(async () => { await teardown(p?.phone, p?.bea, p?.laptop); await p?.relay?.close?.(); });

  it('the standing address is vouched again under the next version: Bea keeps it on the row once she folds that version', async () => {
    p = await bootPersonWithLaptop((id) => { C = id; });
    const { phone, bea, laptop, phrase } = p;
    const standing = phone.agent.circleAddressFor(C);
    const before = phone.agent.personKey().version;
    // the self's circle root cannot move here: the revoke rotates the person key and re-keys nothing
    const rt = phone.agent.persona('default');
    const switchRoot = rt.switchCircleRoot;
    rt.switchCircleRoot = undefined;
    let r;
    try {
      r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: [C] });
    } finally { rt.switchCircleRoot = switchRoot; }
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.personKeyVersion, JSON.stringify(r)).toBe(before + 1);
    expect(phone.agent.circleAddressFor(C), 'the address moved: this walk proves nothing about a rotation without a re-key').toBe(standing);
    expect(await until(async () => ((await rowOf(bea, phone.pubKey))?.personKey?.version === before + 1 ? true : null), { timeout: 30_000, step: 200 }), 'Bea never folded the next version').toBe(true);
    await new Promise((res) => setTimeout(res, 2000));
    const row = await rowOf(bea, phone.pubKey);
    expect([row?.circleAddress, ...(row?.circleAddresses ?? [])], 'Bea\'s row lost the address Anna still answers on').toContain(standing);
  }, 240_000);
});
