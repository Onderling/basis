/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY: the world its four test files share.
 *
 * The lost phone retired once after the recovery file was made. Bea took that re-key, Cas was away and still admits the
 * address from before it. Cas answers the restored phone too, and first; taken at their word, the phone retires to the
 * very epoch the lost phone holds, and says it is done.
 *
 *   1  the phone shares one circle with Bea and Cas, or one with each; it exports its file, then retires with Cas away
 *   2  a new phone is restored from that file; Cas is back, without what was sent meanwhile, and Bea answers a little later
 *   3  its retire must end above the epoch the lost phone holds, also where Cas answers at the epoch it already stands at
 *   4  …and Cas takes the new phone and refuses the address it left: from a member of the same circle, or, where nobody
 *      else is there, from the retire itself
 *   5  the same when the file was made AFTER the retire Cas missed: its rows show the epoch above the one Cas admits, and
 *      the search asks the epochs below it too, beside the likeliest, not only when nobody answered
 *   6  …and when Cas missed three: the second round asks every epoch below the rows, down to the first, also where the
 *      relay has few places left and splits that round
 *
 * The files: restoreSeekMemberBehind (steps 1 to 4), restoreSeekBehindLateFile (5, and 6 with the room the relay
 * leaves), restoreSeekBehindSplitSearch (6 with fourteen places), restoreSeekBehindSilent (who does not answer, and a
 * member who answers everywhere). One file took 39 minutes of a CI shard; split, the shards run them side by side.
 */
import { expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveCircleRoot } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../../src/eventLog.js';
import { startJourneyRelay } from './testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../../src/v2/membershipRail.js';

const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

/** One test file's world: `world(opts)` builds steps 1 and 2, `cleanup` goes in that file's afterEach. */
export function memberBehind() {
  let nodes = []; let relay = null;
  const cleanup = async () => { await teardown(...nodes.filter(Boolean)); try { await relay?.close?.(); } catch { /* */ } nodes = []; relay = null; };

  /** Steps 1 and 2: the new phone restored, Bea and Cas still as step 1 left them. `rekeyed`: the lost phone retired once.
   *  `fileAfter`: the recovery file is made after that retire, not before it. `times`: how many retires Cas missed. */
  const world = async ({ fileEpoch, together, rekeyed = true, fileAfter = false, times = 1 }) => {
    relay = await startJourneyRelay();
    const beaRef = {}; const casRef = {}; const newRef = {};
    const phone = await bootRealAgentNode('phone-mb', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    const bea = await bootRealAgentNode('bea-mb', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    const cas = await bootRealAgentNode('cas-mb', { verifyChatBinding: productionBinding(casRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    nodes = [phone, bea, cas];
    beaRef.node = bea; casRef.node = cas;
    await connectNodesOverRelay([phone, bea, cas], { relayUrl: relay.url });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    if (fileEpoch) await phone.agent.persona('default').switchCircleRoot({ epoch: fileEpoch, seed: deriveCircleRoot(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), fileEpoch) });
    const { groupId: withBea } = await pairCircle(phone, bea, { name: 'Met Bea', handle: 'bea' });
    let withCas = withBea;
    if (together) expect((await joinExistingCircle(phone, cas, { groupId: withBea, handle: 'cas' })).joined?.ok).toBe(true);
    else withCas = (await pairCircle(phone, cas, { name: 'Met Cas', handle: 'cas' })).groupId;
    await bindCircleAddresses(together ? [phone, bea, cas] : [phone, bea], withBea);
    await bindCircleAddresses(together ? [phone, bea, cas] : [phone, cas], withCas);
    const circles = [withBea, withCas];
    const named = [...new Set(circles)];
    const liveAt = async (node, c) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]);
    const admits = (node, c, address) => until(async () => ((await liveAt(node, c)).includes(address) ? true : null), { timeout: 60_000, step: 250 });

    const fileNow = async () => {
      const made = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
      expect(made.ok, JSON.stringify(made)).toBe(true);
      return made;
    };
    let exported = fileAfter ? null : await fileNow();
    const casHears = cas._routerRef.fn; const beaHears = bea._routerRef.fn;
    cas._routerRef.fn = () => {};   // away, and what is sent meanwhile is gone by the time they are back
    const older = phone.agent.circleAddressFor(withCas);
    if (rekeyed) for (let i = 0; i < times; i += 1) expect((await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: named }))?.ok).toBe(true);
    exported ??= await fileNow();
    const lost = { epoch: phone.agent.persona('default').circleRoot.epoch, addresses: circles.map((c) => phone.agent.circleAddressFor(c)) };
    expect(lost.epoch).toBe(fileEpoch + (rekeyed ? times : 0));
    expect(await admits(bea, withBea, lost.addresses[0]), 'Bea never took the re-key').toBe(true);
    await teardown(phone);
    nodes = [bea, cas];
    expect(await liveAt(cas, withCas), 'Cas is not behind').toContain(older);
    if (rekeyed) expect(await liveAt(cas, withCas), 'Cas is not behind').not.toContain(lost.addresses[1]);

    const opts = {
      agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() },
      verifyChatBinding: productionBinding(newRef),
    };
    const pre = await bootRealAgentNode('new-mb-pre', { agentOpts: { ownerRootVault: opts.agentOpts.ownerRootVault, chatVault: opts.agentOpts.chatVault } });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    const node = await bootRealAgentNode('new-mb', opts);
    newRef.node = node;
    nodes = [bea, cas, node];
    await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([node], named);
    await consumeEnrollOffer({
      agent: node.agent, callSkill: (app, op, args) => node.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, o) => node.agent.sendPeerMessage(to, payload, o), storage,
      contentPulls: (circleId, address) => node.chatCatchUp.requestFrom(address, circleId),
    });
    const press = () => node.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: named });
    const stands = () => ({ epoch: node.agent.persona('default').circleRoot.epoch, addresses: circles.map((c) => node.agent.circleAddressFor(c)) });
    return { bea, cas, node, phrase, circles, named, withBea, withCas, older, lost, liveAt, admits, casHears, beaHears, press, stands };
  };
  return { world, cleanup };
}

/** Step 6, the body both of its files run: Cas missed three retires before the file was made, and the first press
 *  still reaches the epoch Cas admits. */
export async function casMissedThree(world) {
  const { cas, withCas, older, lost, liveAt, admits, casHears, press, stands } = await world({ fileEpoch: 3, together: false, fileAfter: true, times: 3 });
  cas._routerRef.fn = casHears;
  const r = await press();
  const now = stands();
  expect(r?.ok, `held, nothing revoked anywhere: ${JSON.stringify(r).slice(0, 400)}`).toBe(true);
  expect(now.epoch).toBe(lost.epoch + 1);
  expect(await admits(cas, withCas, now.addresses[1]), 'Cas, three retires behind, never admitted the new phone').toBe(true);
  expect(await until(async () => ((await liveAt(cas, withCas)).includes(older) ? null : true), { timeout: 30_000, step: 250 }), 'the address Cas was left at stays admitted').toBe(true);
}
