/**
 * A RETIRE AFTER A RESTORE, WITH A MEMBER WHO MISSED THE LAST RE-KEY.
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
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveCircleRoot, ownCircleAddressAnnouncementFromSeed } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, joinExistingCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { pullCircleLanes } from '../src/v2/circleLanes.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

// how many addresses the connection has places for, where a case says so (null: what the relay leaves)
const places = vi.hoisted(() => ({ room: null }));
vi.mock('../src/core/agent/otherEpochs.js', async (original) => {
  const real = await original();
  return { ...real, createOtherEpochs: (a) => { const o = real.createOtherEpochs(a); return { ...o, room: (...c) => places.room ?? o.room(...c) }; } };
});

const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

describe('a retire after a restore, with a member who missed the last re-key', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes.filter(Boolean)); try { await relay?.close?.(); } catch { /* */ } nodes = []; relay = null; places.room = null; });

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

  for (const [what, fileEpoch, together] of [
    ['in one circle, who answers where the phone already stands', 0, true],
    ['in one circle, who answers the search first', 3, true],
    ['in a circle of their own, who answers where the phone already stands', 0, false],
    ['in a circle of their own, who answers the search first', 3, false],
  ]) {
    it(`${what}: it does not move to the epoch the lost phone holds`, async () => {
      const { bea, cas, node, withBea, withCas, older, lost, liveAt, admits, casHears, beaHears, press, stands } = await world({ fileEpoch, together });
      cas._routerRef.fn = casHears;
      bea._routerRef.fn = (env) => { setTimeout(() => beaHears(env), 1500); };   // there, and a little slower than Cas
      const r = await press();
      const now = stands();
      console.info(`[behind] file ${fileEpoch}, lost phone ${lost.epoch}, the retire said ${JSON.stringify(r).slice(0, 300)} and stands at ${now.epoch}`);
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      expect(lost.addresses, 'the retire moved to the addresses the lost phone holds').not.toContain(now.addresses[0]);
      expect(now.epoch).toBe(lost.epoch + 1);
      expect(await admits(bea, withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
      if (!together) {   // nobody else is there to tell Cas of the move they missed: the retire itself does, from the address Cas admits
        expect(await admits(cas, withCas, now.addresses[1]), 'Cas, alone in a circle with this person, never admitted the new phone').toBe(true);
        expect(await until(async () => ((await liveAt(cas, withCas)).includes(older) ? null : true), { timeout: 30_000, step: 250 }), 'the address the lost phone can still speak from stays admitted at Cas').toBe(true);
        expect(await liveAt(cas, withCas), 'Cas admits the lost phone').not.toContain(lost.addresses[1]);
        expect(await liveAt(bea, withBea), 'Bea is moved by what Cas was told').toContain(now.addresses[0]);
        return;
      }
      const callSkill = (app, op, args) => cas.agent.callSkill(app, op, args);
      const caught = await until(async () => {   // coming back, a shell asks the circle's lanes: Bea has the move Cas missed
        await pullCircleLanes({ membership: cas.membershipCatchUp, gov: cas.govCatchUp, key: cas.keyCatchUp, task: cas.itemsCatchUp, chat: cas.chatCatchUp }, withCas, { callSkill });
        return (await liveAt(cas, withCas)).includes(now.addresses[1]) ? true : null;
      }, { timeout: 60_000, step: 2000 });
      expect(caught, 'Cas, who was behind, never admitted the new phone').toBe(true);
    }, 400_000);
  }

  it('the file was made after the retire Cas missed, Cas alone in a circle with this person: the first press finds Cas below it', async () => {
    const { cas, withCas, older, lost, liveAt, admits, casHears, press, stands } = await world({ fileEpoch: 3, together: false, fileAfter: true });
    cas._routerRef.fn = casHears;
    const r = await press();
    const now = stands();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(now.epoch).toBe(lost.epoch + 1);
    expect(await admits(cas, withCas, now.addresses[1]), 'Cas, one retire behind, never admitted the new phone').toBe(true);
    expect(await until(async () => ((await liveAt(cas, withCas)).includes(older) ? null : true), { timeout: 30_000, step: 250 }), 'the address Cas was left at stays admitted').toBe(true);
  }, 400_000);

  for (const [where, room] of [['', null], [', also when the relay has fourteen places and splits the search', 14]]) it(`Cas missed THREE retires before the file was made: the search still reaches every epoch below the rows, and the first press puts the lost phone out${where}`, async () => {
    places.room = room;
    const { cas, withCas, older, lost, liveAt, admits, casHears, press, stands } = await world({ fileEpoch: 3, together: false, fileAfter: true, times: 3 });
    cas._routerRef.fn = casHears;
    const r = await press();
    const now = stands();
    expect(r?.ok, `held, nothing revoked anywhere: ${JSON.stringify(r).slice(0, 400)}`).toBe(true);
    expect(now.epoch).toBe(lost.epoch + 1);
    expect(await admits(cas, withCas, now.addresses[1]), 'Cas, three retires behind, never admitted the new phone').toBe(true);
    expect(await until(async () => ((await liveAt(cas, withCas)).includes(older) ? null : true), { timeout: 30_000, step: 250 }), 'the address Cas was left at stays admitted').toBe(true);
  }, 600_000);

  it('a member whose app answers at every address it is asked from pulls the phone up; Bea, alone in hers and answering only at her own epoch, is told from there', async () => {
    const w = await world({ fileEpoch: 0, together: false });
    const self = w.node.agent.circleSelfRef?.(w.withCas) ?? w.node.pubKey;
    const profileSeed = Bootstrap.fromMnemonic(w.phrase).deriveAgentSeed('default');
    for (let epoch = 1; epoch <= 6; epoch += 1) {   // Cas's own device takes every one of them for this person
      const ann = ownCircleAddressAnnouncementFromSeed({ derivationSeed: deriveCircleRoot(profileSeed, epoch), circleId: w.withCas, memberWebid: self });
      await w.cas.agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', { groupId: w.withCas, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof });
    }
    await bindCircleAddresses([w.cas], w.withCas);
    w.cas._routerRef.fn = w.casHears;
    const r = await w.press();
    const now = w.stands();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(now.epoch, 'Cas did not pull it up, so this says nothing').toBeGreaterThan(w.lost.epoch + 1);
    expect(await w.admits(w.bea, w.withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
    expect(await until(async () => ((await w.liveAt(w.bea, w.withBea)).includes(w.lost.addresses[0]) ? null : true), { timeout: 30_000, step: 250 }), 'Bea still admits the lost phone').toBe(true);
  }, 400_000);

  const lanesOf = (n) => ({ membership: n.membershipCatchUp, gov: n.govCatchUp, key: n.keyCatchUp, task: n.itemsCatchUp, chat: n.chatCatchUp });
  const pending = (w) => w.node.agent.restoreHoldStatus().retirePending;
  const pull = (w) => pullCircleLanes(lanesOf(w.node), w.withBea, { callSkill: (app, op, args) => w.node.agent.callSkill(app, op, args) });

  it('only Cas is there: the retire names Bea; her history shows the address was the lost phone\'s, the card is back, and one more press puts it out', async () => {
    const w = await world({ fileEpoch: 0, together: true });
    w.cas._routerRef.fn = w.casHears;
    w.bea._routerRef.fn = () => {};
    const first = await w.press();
    expect(first?.ok, JSON.stringify(first)).toBe(true);
    expect(first.silentMembers, 'who did not answer, by name').toEqual(['bea']);
    expect(w.stands().epoch, 'nobody there knew better').toBe(w.lost.epoch);
    expect(pending(w), 'no card for a member who is only away').toBe(false);
    w.bea._routerRef.fn = w.beaHears;
    expect(await until(async () => { await pull(w); return pending(w) ? true : null; }, { timeout: 90_000, step: 2000 }), 'the card never came back').toBe(true);
    const second = await w.press();
    const now = w.stands();
    expect(second?.ok, JSON.stringify(second)).toBe(true);
    expect(second.silentMembers ?? []).toEqual([]);
    expect(now.epoch).toBe(w.lost.epoch + 1);
    expect(await w.admits(w.bea, w.withBea, now.addresses[0]), 'Bea never admitted the new phone').toBe(true);
    expect(await until(async () => ((await w.liveAt(w.bea, w.withBea)).includes(w.lost.addresses[0]) ? null : true), { timeout: 30_000, step: 250 }), 'Bea still admits the lost phone').toBe(true);
    await pull(w);
    expect(pending(w), 'the card stays away after the second press').toBe(false);
  }, 400_000);

  it('Bea was only away and knows nothing newer: named once, and no card when she is back', async () => {
    const w = await world({ fileEpoch: 0, together: true, rekeyed: false });
    w.cas._routerRef.fn = w.casHears;
    w.bea._routerRef.fn = () => {};
    const r = await w.press();
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(r.silentMembers).toEqual(['bea']);
    w.bea._routerRef.fn = w.beaHears;
    const callSkill = (app, op, args) => w.bea.agent.callSkill(app, op, args);
    expect(await until(async () => {   // she catches up, from the new phone or from Cas
      await pullCircleLanes(lanesOf(w.bea), w.withBea, { callSkill });
      return (await w.liveAt(w.bea, w.withBea)).includes(w.stands().addresses[0]) ? true : null;
    }, { timeout: 60_000, step: 2000 }), 'Bea never caught up').toBe(true);
    let answered = 0;
    const tell = w.node.agent.restoreCatchUpAnswered;
    w.node.agent.restoreCatchUpAnswered = (...a) => { if (a[1] === w.node.agent.membershipRail.entryKind) answered += 1; return tell(...a); };
    await until(async () => { await pull(w); return answered > 1 ? true : null; }, { timeout: 30_000, step: 1000 });
    expect(answered, 'no history came in, so this says nothing').toBeGreaterThan(1);
    expect(pending(w), 'a card for nothing').toBe(false);
  }, 400_000);
});
