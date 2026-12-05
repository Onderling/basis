/**
 * A JOIN HELD BY THE RESTORE'S HOLD, IN A CIRCLE THAT HAS HISTORY — over a real relay.
 *
 * A restored device starts under the restore's hold (restoreHold.js): in a circle its address already has history, it
 * signs nothing until that history answered. A newcomer who redeems an invite there while the hold is on has their join
 * held at the rail (circleEntryRail returns null). The hold promises that what it held is tried again when an answer
 * arrives: the join is signed from the redemption row when the lane is freed, once, and it travels. Twice: once in one
 * run, once with the restored device restarted between the hold and the answer (the row and the hold's mark persist).
 *
 *   1  Anna's phone founds a circle and Cas joins it; the phone is lost, Cas is away; Anna restores on a new phone from
 *      her phrase and recovery file: the circle is held there
 *   2  a newcomer redeems an invite at the new phone: the join is held (what does the newcomer see?)
 *   3  Cas comes back; Cas's catch-up answers the new phone for the circle, the hold lifts there: the newcomer is on
 *      the roster by a join, or was told no
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';

const textsIn = (node, cid) => node.chatRail.storedStatements(cid).map((st) => st?.body?.payload?.text).filter(Boolean);
import { EventLog } from '../src/eventLog.js';

const NO_FALLBACK = { allowAddressFallback: false };
const log = () => new EventLog({ initial: [], muted: [] });
const G = 'held-old-circle';

/** The signed join statements in `node`'s membership lane naming `who` (the subject), and their authors. */
function joinsFor(node, who) {
  const all = node.agent.membershipRail?.storedStatements?.(G) ?? [];
  return all.filter((x) => x?.body?.kind === 'join').map((x) => ({ subject: String(x.body.subject ?? '').slice(0, 16), author: String(x.body.payload?.authorRef ?? '').slice(0, 16), ofWho: String(x.body.subject ?? '') === who.pubKey || JSON.stringify(x.body).includes(who.pubKey) }));
}

async function onRoster(admin, node) {
  const rows = (await admin.agent.callSkill('pinboard', 'listGroupMembers', { groupId: G }))?.members ?? [];
  return rows.some((m) => m.webid === node.pubKey) ? true : null;
}

for (const restart of [false, true]) describe(`a join held in a circle with history${restart ? ', the restored device restarted before the answer' : ''}`, () => {
  let relay; let dir; let casDisk; let freshDisk; let fresh; let cas; let dana;
  const nodes = [];

  beforeAll(async () => {
    relay = await startJourneyRelay();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-join-'));
    const phone = await bootRealAgentNode('phone', { agentOpts: {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
    } });
    casDisk = {
      ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(),
      pinboardPersistDb: { path: path.join(dir, 'cas-pinboard.json') }, householdPersistDb: { path: path.join(dir, 'cas-household.json') },
      deviceLog: log(),
    };
    cas = await bootRealAgentNode('cas', { agentOpts: casDisk });
    await connectNodesOverRelay([phone, cas], { relayUrl: relay.url });
    await createCircle(phone, { groupId: G, name: 'Oud' });
    await joinExistingCircle(phone, cas, { groupId: G, handle: 'cas' });
    await bindCircleAddresses([phone, cas], G);
    expect(await until(() => onRoster(phone, cas), { timeout: 20000, step: 200 })).toBe(true);
    await phone.agent.callSkill('pinboard', 'post', { groupId: G, text: 'history before the loss' }).catch(() => null);
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await new Promise((r) => setTimeout(r, 1500));   // the persist writes settle before Cas goes away
    await teardown(phone, cas);

    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('fresh-pre', { agentOpts: vaults });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true });
    await teardown(pre);
    freshDisk = {
      ...NO_FALLBACK, ...vaults, hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(),
      pinboardPersistDb: { path: path.join(dir, 'fresh-pinboard.json') }, householdPersistDb: { path: path.join(dir, 'fresh-household.json') },
    };
    fresh = await bootRealAgentNode('fresh', { agentOpts: freshDisk });
    nodes.push(fresh);
    await fresh.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => fresh._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await fresh.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
    expect(imported.ok, imported.error).toBe(true);
    await bindCircleAddresses([fresh], G);
  }, 240_000);

  afterAll(async () => {
    await teardown(...nodes);
    await relay?.close?.();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a temp dir */ }
  });

  it('held: a newcomer redeems and is told Joined, no join signed yet', async () => {
    console.info('[probe] fresh held:', fresh.agent.restoreHeld(), JSON.stringify(fresh.agent.restoreHoldStatus()));
    dana = await bootRealAgentNode('dana', { agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    nodes.push(dana);
    await connectNodesOverRelay([dana], { relayUrl: relay.url });
    const t0 = Date.now();
    let joined = null; let err = null;
    try { ({ joined } = await joinExistingCircle(fresh, dana, { groupId: G, handle: 'dana' })); } catch (e) { err = String(e?.message ?? e).slice(0, 300); }
    console.info('[probe] redeem after', Date.now() - t0, 'ms: joined =', JSON.stringify(joined)?.slice(0, 400), 'err =', err);
    await bindCircleAddresses([fresh, dana], G).catch(() => null);
    console.info('[probe] keys: dana', dana.pubKey.slice(0, 12), 'dana@G', String(dana.agent.circleAddressFor(G)).slice(0, 12), '| fresh', fresh.pubKey.slice(0, 12), 'fresh@G', String(fresh.agent.circleAddressFor(G)).slice(0, 12));
    const listed = await dana.agent.callSkill('pinboard', 'listMyCircles', {}).catch(() => null);
    console.info('[probe] joins on fresh before the answer:', JSON.stringify(joinsFor(fresh, dana)), '| on dana:', JSON.stringify(joinsFor(dana, dana)));
    console.info('[probe] dana lists G:', (listed?.circles ?? []).includes(G), '| fresh roster has dana:', await onRoster(fresh, dana));
    expect(err).toBe(null);
    expect(joinsFor(fresh, dana).filter((j) => j.ofWho).length, 'the hold kept the join back').toBe(0);
  }, 120_000);

  it('Cas comes back, the history answers: the held join is signed once and travels', async () => {
    if (restart) {
      await new Promise((r) => setTimeout(r, 1500));   // the persist writes settle before the restart
      await teardown(fresh);
      fresh = await bootRealAgentNode('fresh-again', { agentOpts: freshDisk });
      nodes.push(fresh);
      await fresh.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => fresh._routerRef.fn?.(env), awaitRelayReady: true });
      await bindCircleAddresses([fresh], G);
      expect(fresh.agent.restoreHeld(), 'still held after the restart').toBe(true);
      expect(joinsFor(fresh, dana).filter((j) => j.ofWho).length, 'nothing signed before the answer').toBe(0);
    }
    console.info('[probe] ---- cas comes back');
    cas = await bootRealAgentNode('cas-back', { agentOpts: casDisk });
    nodes.push(cas);
    await connectNodesOverRelay([cas], { relayUrl: relay.url });
    await bindCircleAddresses([cas], G);
    const lifted = await until(() => (fresh.agent.restoreHoldStatus()?.answered?.[G] ? true : null), { timeout: 30000, step: 500 });
    console.info('[probe] cas', cas.pubKey.slice(0, 12), 'cas@G', String(cas.agent.circleAddressFor(G)).slice(0, 12));
    console.info('[probe] answered for G:', lifted, JSON.stringify(fresh.agent.restoreHoldStatus()));
    const admitted = await until(() => onRoster(fresh, dana), { timeout: 30000, step: 500 });
    console.info('[probe] after the answer, fresh roster has dana:', admitted, '| cas roster has dana:', await onRoster(cas, dana));
    await new Promise((r) => setTimeout(r, 8000));
    console.info('[probe] joins on fresh:', JSON.stringify(joinsFor(fresh, dana)));
    console.info('[probe] joins on cas:', JSON.stringify(joinsFor(cas, dana)));
    console.info('[probe] joins on dana:', JSON.stringify(joinsFor(dana, dana)));
    // THE HELD JOIN IS SIGNED WHEN THE ANSWER FREES THE LANE, ONCE, AND IT TRAVELS: the roster is the fold over signed joins
    expect(joinsFor(fresh, dana).filter((j) => j.ofWho).length).toBe(1);
    expect(await until(() => (joinsFor(cas, dana).some((j) => j.ofWho) ? true : null), { timeout: 20000, step: 500 })).toBe(true);
    const sent = await sendCircleChat(dana, { groupId: G, msgId: 'dana-1', text: 'hallo van dana' });
    console.info('[probe] dana sent:', JSON.stringify(sent)?.slice(0, 200));
    const atCas = await until(() => (textsIn(cas, G).includes('hallo van dana') ? true : null), { timeout: 20000, step: 500 });
    const atFresh = await until(() => (textsIn(fresh, G).includes('hallo van dana') ? true : null), { timeout: 5000, step: 500 });
    console.info('[probe] dana\'s line at cas:', atCas, '| at fresh:', atFresh);
    const back = await sendCircleChat(cas, { groupId: G, msgId: 'cas-1', text: 'hallo van cas' });
    const atDana = await until(() => (textsIn(dana, G).includes('hallo van cas') ? true : null), { timeout: 20000, step: 500 });
    console.info('[probe] cas sent:', JSON.stringify(back)?.slice(0, 120), '| cas\'s line at dana:', atDana);
  }, 120_000);
});
