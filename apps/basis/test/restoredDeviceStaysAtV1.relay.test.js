/**
 * A DEVICE RESTORED FROM THE PHRASE STAYS AT PERSON KEY VERSION 1 until its first ceremony (part 3 of the authority
 * proposal, docs/decisions.md 2026-12-14). The person's key moved on while it was away: Anna's phone revoked her
 * laptop (version 2, re-key), wrote the recovery file, and was lost. The device restored from the phrase and that file
 * derives version 1 again, and nothing on it says the newer one until it retires the others.
 *
 * What must hold for that device, and for Bea, before any ceremony is started:
 *   · what it announces at start (vouched at version 1) is ignored: Bea's row for Anna keeps the address the current
 *     version vouched, and her version stays 2;
 *   · nothing marks Anna's key forked at Bea;
 *   · it still reads: it lists the circle's rows, and it reads a line Bea writes after the restore (TODAY NOT: ledger
 *     L1504, the restore comes back on the address from before the re-key);
 *   · the retire card shows (the value the Today card reads in both shells: `restoreHoldStatus().retirePending`;
 *     TODAY NOT: ledger L1481).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { bootPersonWithLaptop } from './support/personWithLaptop.js';
import { bootRealAgentNode, until, teardown, postSealed, readSealed } from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';

let C = null;
const addressesOf = (row) => [...new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].map((x) => (typeof x === 'string' ? x : x?.address)).filter(Boolean))];
const rowOf = async (node, webid) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? []).find((m) => m.webid === webid) ?? null;

/** The new phone: the phrase, then the file, over the relay (restoreAloneInCircles.relay.test.js does the same). */
async function restoreFrom({ phrase, file, relay }) {
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const pre = await bootRealAgentNode('restored-pre', { agentOpts: vaults });
  expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
  await teardown(pre);
  const node = await bootRealAgentNode('restored', { agentOpts: { allowAddressFallback: false, ...vaults, registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) } });
  await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
  const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file });
  expect(imported.ok, imported.error).toBe(true);
  return node;
}

describe('a device restored from the phrase, after the person key moved on', () => {
  let p; let restored;
  afterAll(async () => { await teardown(p?.phone, p?.bea, p?.laptop, restored); await p?.relay?.close?.(); });

  it('stays at version 1: its announce is ignored and nothing forks (reading and the retire card: L1504, L1481)', async () => {
    p = await bootPersonWithLaptop((id) => { C = id; });
    const { phone, bea, laptop, phrase, relay } = p;
    const anna = phone.pubKey;
    const r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptop.agent.persona('default').enrolledDevice?.deviceId, circleIds: [C] });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const current = r.personKeyVersion;
    expect(current, JSON.stringify(r)).toBeGreaterThan(1);
    const standing = phone.agent.circleAddressFor(C);
    expect(await until(async () => { const row = await rowOf(bea, anna); return row?.personKey?.version === current && addressesOf(row).includes(standing) ? true : null; }, { timeout: 30_000, step: 200 }), 'Bea never folded the rotation and the re-key').toBe(true);
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(laptop, phone);
    const beaBefore = addressesOf(await rowOf(bea, anna));

    restored = await restoreFrom({ phrase, file: exported.file, relay });
    expect(restored.agent.personKey()?.version, 'the restore found a newer version: this walk proves nothing').toBe(1);
    // its start announces (the boot's own announce): give it the time a live announce takes
    await new Promise((res) => setTimeout(res, 4000));

    // IGNORED: Bea's row for Anna is what the current version vouched, and still at that version
    const row = await rowOf(bea, anna);
    expect(row?.personKey?.version, 'Bea went back to a version the restored device holds').toBe(current);
    expect(addressesOf(row), 'Bea\'s row for Anna moved on the restored device\'s word').toEqual(beaBefore);
    expect(restored.agent.personKey()?.version, 'the restored device took a version it was not handed').toBe(1);

    // NOTHING FORKED: no address of Anna's is named forked or disputed at Bea
    const { forkedKeys } = await bea.agent.membershipRail.readVerifiedBodies(C);
    const restoredAddr = restored.agent.circleAddressFor(C);
    for (const a of [...beaBefore, restoredAddr].filter(Boolean)) expect([...forkedKeys.keys()], `Anna's ${a.slice(0, 8)}… is named forked`).not.toContain(a);
    expect([...(await bea.agent.membershipRail.readVerified(C)).disputed], 'Anna is disputed at Bea').not.toContain(anna);

    // THE RETIRE CARD: what the Today card reads in both shells (web circleApp.js, mobile CircleLauncherScreen.js). TODAY
    // IT IS FALSE before any ceremony: the card shows only after a retire was tried and held. That is ledger L1481 (a
    // restored phone gives no sign that it still has to retire the others); this line turns to `true` with its fix.
    expect(restored.agent.restoreHoldStatus?.()?.held, 'the restored device is not held: this walk proves nothing').toBe(true);
    expect(restored.agent.restoreHoldStatus?.()?.retirePending).toBe(false);

    // STILL READS: the circle's rows, and a line Bea writes after the restore
    const rows = (await restored.agent.callSkill('pinboard', 'listGroupMembers', { groupId: C }))?.members ?? [];
    expect(rows.map((m) => m.webid), 'the restored device lists no Bea').toContain(bea.pubKey);
    const env = await postSealed({ admin: bea, members: [restored], groupId: C, text: 'na het herstel' });
    // TODAY IT CANNOT READ IT: the file names no circle-root epoch, so the restore comes back on the address from before
    // the re-key, which Bea retired; her gate refuses it and its key lane stays empty until its retire seeks the epoch.
    // That is ledger L1504; this line turns to the text with its fix.
    await new Promise((res) => setTimeout(res, 3000));
    let read = null;
    try { read = readSealed(restored, env, C); } catch { read = null; }
    expect(read).toBeNull();

  }, 300_000);
});
