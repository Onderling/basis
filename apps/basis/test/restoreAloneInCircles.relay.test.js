/**
 * A RESTORED PERSON WHO WAS ALONE IN A CIRCLE CAN FINISH THE RETIRE.
 *
 * After a restore, a circle with no pod and no other member can never have the restore's hold answered: nobody holds
 * its history but the lost phone. The retire then stayed refused with "history-loading" for good (seen on the Samsung,
 * 2026-12-03). The person's own word lifts the hold there: the finish screen proposes the circles the recovery file
 * lists with only this person, and one tap (`confirmAloneInCircles`) lifts the hold for exactly that circle.
 *
 *   (a) alone, on the file's list, held: the tap lifts it, and the retire finishes
 *   (b) held, but the file lists someone else in it: refused, with the reason
 *   (c) on the file's list, but answered meanwhile (a member's catch-up came in full): not held, so refused, not lifted
 *
 * (c) sets the answer through the hold's own seam (`restoreCatchUpAnswered`, what the lanes call on a full catch-up):
 * a member who joined AFTER the file was made is on no roster the restored device holds, so it never asks them, and the
 * catch-up's answering is its own tested path.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { foundingGivesId } from '@onderling/core';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, teardown } from './support/pairRealAgents.js';
import { HISTORY_LOADING } from '../src/v2/restoreHold.js';
import { MEMBERSHIP_LANE } from '../src/v2/membershipManifest.js';
import { KEY_LANE } from '../src/v2/keyManifest.js';
import { creationBindsItself } from '../src/v2/creationProof.js';

const NO_FALLBACK = { allowAddressFallback: false };
const log = () => new EventLog({ initial: [], muted: [] });

/** The lost phone: its vaults, a device log, no pod. */
async function bootPhone(label) {
  return bootRealAgentNode(label, { agentOpts: {
    ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
  } });
}

/** The new phone, restored from the phrase and the file (no pod): what it answers when the retire is asked. */
async function restoreFrom({ phrase, file, relay, label }) {
  const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
  const pre = await bootRealAgentNode(`${label}-pre`, { agentOpts: vaults });
  expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
  await teardown(pre);
  const node = await bootRealAgentNode(label, { agentOpts: { ...NO_FALLBACK, ...vaults, registryBackend: createMemoryBackend(), deviceLog: log() } });
  // a restore from phrase + file brings no connection point: `relay: null` is that phone, as it comes out of the restore
  if (relay) await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
  const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file });
  expect(imported.ok, imported.error).toBe(true);
  return node;
}

const confirm = (node, circleId) => node.agent.callSkill('household', 'confirmAloneInCircles', { circleId });
const retire = (node, phrase) => node.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase });

describe('(a) alone in a circle with no pod: the tap lifts the hold and the retire finishes', () => {
  let S;
  let relay; let phone; let fresh; let joiner;
  afterAll(async () => { await teardown(phone, fresh, joiner); await relay?.close?.(); });

  it('held, proposed, lifted by the tap, then the retire goes through', async () => {
    relay = await startJourneyRelay();
    phone = await bootPhone('phone');
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { S = id; }, name: 'Alleen' });
    await bindCircleAddresses([phone], S);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(phone); phone = null;

    fresh = await restoreFrom({ phrase, file: exported.file, relay, label: 'fresh-a' });
    const held = await retire(fresh, phrase);
    expect(held.outcome, JSON.stringify(held)).toBe(HISTORY_LOADING);
    expect(held.aloneCircles?.map((c) => c.id), 'the screen proposes the circle the file lists with only this person').toEqual([S]);
    expect(held.noConnectionPoint, 'on a relay: no "no connection point" line').toBe(false);

    const tap = await confirm(fresh, S);
    expect(tap, JSON.stringify(tap)).toMatchObject({ ok: true, lifted: [S], refused: [] });
    const done = await retire(fresh, phrase);
    expect(done.outcome, JSON.stringify(done)).not.toBe(HISTORY_LOADING);
    expect(done.ok, JSON.stringify(done)).toBe(true);

    // …and the person is still the circle's founder: nobody could give the lane back, so the creation is said again from
    // the new address (the Samsung came back a plain member of its own circle, 2026-12-08: no create, no admin)
    const me = (await fresh.agent.callSkill('pinboard', 'whoAmI', {}))?.webid;
    const rows = (await fresh.agent.callSkill('pinboard', 'listGroupMembers', { groupId: S }))?.members ?? [];
    expect(rows.find((m) => m.webid === me), JSON.stringify(rows)).toMatchObject({ role: 'admin', adminVia: 'founder' });
    // …the SAME creation: its facts give the circle's id, as the first one's did (the file kept them), so the circle
    // still says who founded it
    const foundedBy = (row) => !!row && foundingGivesId(S, { founder: me, commitment: row.ceremonyCommitment, personKey: row.foundingPersonKey, nonce: row.ceremonyNonce });
    expect(foundedBy(rows.find((m) => m.webid === me)), `the creation said again does not give the id: ${JSON.stringify(rows.find((m) => m.webid === me))}`).toBe(true);

    // …and it proves itself to somebody who knows the founder from nowhere: the word is by the key its pair names
    const said = fresh.agent.membershipRail.storedStatements(S).map((s) => s.body).find((b) => b.kind === 'create');
    expect(creationBindsItself({ circleId: S, author: said.author, ref: me, subject: said.subject, payload: said.payload })).toBe(true);

    // a later joiner folds the same: the founder is the circle's admin there too
    joiner = await bootRealAgentNode('joiner-a', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    await connectNodesOverRelay([joiner], { relayUrl: relay.url });
    await joinExistingCircle(fresh, joiner, { groupId: S, handle: 'later' });
    await expect.poll(async () => ((await joiner.agent.callSkill('pinboard', 'listGroupMembers', { groupId: S }))?.members ?? [])
      .find((m) => m.webid === me)?.role, { timeout: 30_000 }).toBe('admin');
  }, 240_000);
});

describe('(b) and (c): only a circle the file lists with this person alone, and only while it is held', () => {
  let T;         // Cas was in it when the file was made, and is away for good
  let S2;     // alone when the file was made; answered meanwhile
  let relay; let phone; let cas; let fresh;
  afterAll(async () => { await teardown(phone, cas, fresh); await relay?.close?.(); });

  it('a circle with someone else in the file is refused; a circle a member answered for is not held, so refused', async () => {
    relay = await startJourneyRelay();
    phone = await bootPhone('phone-bc');
    cas = await bootRealAgentNode('cas', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    await connectNodesOverRelay([phone, cas], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { T = id; }, name: 'Met Cas' });
    await joinExistingCircle(phone, cas, { groupId: T, handle: 'cas' });
    await createCircle(phone, { setId: (id) => { S2 = id; }, name: 'Later met Bea' });
    await bindCircleAddresses([phone, cas], T);
    await bindCircleAddresses([phone], S2);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(phone, cas); phone = null; cas = null;

    fresh = await restoreFrom({ phrase, file: exported.file, relay, label: 'fresh-bc' });
    const held = await retire(fresh, phrase);
    expect(held.outcome, JSON.stringify(held)).toBe(HISTORY_LOADING);
    expect(held.heldCircles.map((c) => c.id), 'the circle with Cas is held').toContain(T);
    expect((held.aloneCircles ?? []).map((c) => c.id), 'a circle the file lists with Cas is never proposed').not.toContain(T);

    // (b) held, not on the file's list
    const b = await confirm(fresh, T);
    expect(b, JSON.stringify(b)).toMatchObject({ ok: false, lifted: [], refused: [{ circleId: T, reason: 'not-on-the-file-list' }] });

    // (c) on the file's list, but its catch-up answered in full meanwhile: no longer held, so the word is not taken
    expect((held.aloneCircles ?? []).map((x) => x.id), 'the circle the file lists alone is proposed').toContain(S2);
    for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) fresh.agent.restoreCatchUpAnswered(S2, lane, null, null, fresh.agent.restoreAskId);
    const c = await confirm(fresh, S2);
    expect(c, JSON.stringify(c)).toMatchObject({ ok: false, lifted: [], refused: [{ circleId: S2, reason: 'not-held' }] });
    expect((await retire(fresh, phrase)).outcome, 'the circle with Cas still holds the retire').toBe(HISTORY_LOADING);
  }, 300_000);
});

// THE RESTORED PHONE WITH NO CONNECTION POINT (phone walk 2026-12-05): a recovery file carries no point, so the others in
// a circle cannot reach the restored phone and its history never answers. The retire's answer says so, so the screen
// can name the reason ("set a connection point") rather than offer a "try again" that fails the same way.
describe('(d) restored with no connection point: the held retire says why', () => {
  let D;
  let relay; let phone; let fresh;
  afterAll(async () => { await teardown(phone, fresh); await relay?.close?.(); });

  it('history-loading, with noConnectionPoint', async () => {
    relay = await startJourneyRelay();
    phone = await bootPhone('phone-d');
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { D = id; }, name: 'Zonder punt' });
    await bindCircleAddresses([phone], D);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(phone); phone = null;

    fresh = await restoreFrom({ phrase, file: exported.file, relay: null, label: 'fresh-d' });
    const held = await retire(fresh, phrase);
    expect(held.outcome, JSON.stringify(held)).toBe(HISTORY_LOADING);
    expect(held.noConnectionPoint, JSON.stringify(held)).toBe(true);
  }, 240_000);
});

describe('(e) a retire the hold stopped is remembered as unfinished, across a restart, until a retire goes through', () => {
  let S;
  let relay; let phone; let fresh;
  afterAll(async () => { await teardown(phone, fresh); await relay?.close?.(); });

  it('retirePending: due from the restore, kept by a held retire and a restart, cleared by the retire that finishes', async () => {
    relay = await startJourneyRelay();
    phone = await bootPhone('phone-e');
    await connectNodesOverRelay([phone], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { S = id; }, name: 'Onaf' });
    await bindCircleAddresses([phone], S);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(phone); phone = null;

    // the new phone keeps its disk across the restart: its vaults (the hold's mark lives in the host vault) and its log
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('fresh-e-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true });
    await teardown(pre);
    const disk = { ...NO_FALLBACK, ...vaults, hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() };
    const boot = async (label) => {
      const node = await bootRealAgentNode(label, { agentOpts: disk });
      await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
      return node;
    };
    fresh = await boot('fresh-e');
    const imported = await fresh.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
    expect(imported.ok, imported.error).toBe(true);
    // due from the restore's first start, before any retire was tried: Today asks for it (the card comes with the restore)
    expect(fresh.agent.restoreHoldStatus().retirePending, 'a restored device gives no sign it still has to retire').toBe(true);

    // a held retire leaves it due (nothing changes for Today); the retire that finishes is heard, below
    expect((await retire(fresh, phrase)).outcome).toBe(HISTORY_LOADING);
    expect(fresh.agent.restoreHoldStatus().retirePending, 'the held retire is unfinished').toBe(true);

    await teardown(fresh);
    fresh = await boot('fresh-e-again');
    expect(fresh.agent.restoreHoldStatus().retirePending, 'still unfinished after a restart').toBe(true);

    expect(await confirm(fresh, S)).toMatchObject({ ok: true, lifted: [S] });
    let heardDone = 0;
    fresh.agent.onRestoreHoldChanged(() => { heardDone += 1; });
    const done = await retire(fresh, phrase);
    expect(done.ok, JSON.stringify(done)).toBe(true);
    expect(fresh.agent.restoreHoldStatus().retirePending, 'the retire went through').toBe(false);
    expect(heardDone, 'the finished retire is heard').toBeGreaterThan(0);

    await teardown(fresh);
    fresh = await boot('fresh-e-third');
    expect(fresh.agent.restoreHoldStatus().retirePending, 'and stays finished after a restart').toBe(false);
  }, 240_000);
});
