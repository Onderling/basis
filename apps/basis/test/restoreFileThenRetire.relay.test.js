/**
 * A RESTORE FROM THE PHRASE AND THE RECOVERY FILE, THEN "RETIRE MY OTHER DEVICES", LEAVES THE PERSON REACHABLE.
 *
 * Seen on two phones (2026-12-11): Noor restored by phrase, loaded the recovery file, retired the other devices with
 * "I was the only one in these" for the circles she was alone in. After it no line crossed either way in a circle she
 * shares with Fair: Fair refused every envelope, "the key … is not on its roster". The file load had said a revoke AND a
 * new address in each circle; the retire said only a revoke.
 *
 *   1  Noor and Fair share a circle Fair made; Noor also has a circle of her own, alone
 *   2  Noor's phone is lost; a new phone is restored from the phrase, the recovery file is loaded (as the shell does)
 *   3  the retire is held for the solo circle; "I was the only one in these" lifts it; the retire goes through
 *   4  Fair admits the address the new phone presents, and a line goes both ways in the shared circle
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, createCircle, bindCircleAddresses, sendCircleChat, until, teardown } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';
import { HISTORY_LOADING } from '../src/v2/restoreHold.js';
import { MEMBERSHIP_LANE } from '../src/v2/membershipManifest.js';
import { KEY_LANE } from '../src/v2/keyManifest.js';

const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

describe('a restore from phrase and file, then the retire with "I was the only one in these"', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes.filter(Boolean)); nodes = []; try { await relay?.close?.(); } catch { /* */ } relay = null; });

  it('Fair admits the restored phone, and a line goes both ways in the circle they share', async () => {
    let shared = null; let alone = null;   // the ids the creates mint
    relay = await startJourneyRelay();
    const fairRef = {};
    const phone = await bootRealAgentNode('noor-lost', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    const fair = await bootRealAgentNode('fair', { verifyChatBinding: productionBinding(fairRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    fairRef.node = fair;
    nodes.push(phone, fair);
    // 1
    await connectNodesOverRelay([phone, fair], { relayUrl: relay.url });
    ({ groupId: shared } = await pairCircle(fair, phone, { name: 'NknAan', handle: 'noor' }));
    ({ groupId: alone } = await createCircle(phone, { name: 'Solo' }));
    await bindCircleAddresses([phone, fair], shared);
    await bindCircleAddresses([phone], alone);
    const noor = phone.pubKey;
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    await teardown(phone);
    nodes = nodes.filter((n) => n !== phone);

    // 2 + 3, TWICE: the phone in the walk had been restored and retired once that morning (the heal), and its file was
    // made after that; the second restore, from that file, is the one that cut Noor off
    let node = null; let r = null; let afterFile = null; let madeAt = null; let other = null;
    let file = exported.file;
    for (const cycle of [1, 2]) {
      const cycleRef = {};   // each phone verifies against its own roster
      // 2 — the restore, as the shells do it: the phrase, a restart, the file, its enrol offer consumed
      const opts = {
        agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log(), restoreAnswerWaitMs: 3000 },
        verifyChatBinding: productionBinding(cycleRef),
      };
      const pre = await bootRealAgentNode(`noor-pre-${cycle}`, { agentOpts: { ownerRootVault: opts.agentOpts.ownerRootVault, chatVault: opts.agentOpts.chatVault } });
      expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
      await teardown(pre);
      node = await bootRealAgentNode(`noor-new-${cycle}`, opts);
      cycleRef.node = node;
      nodes.push(node);
      await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
      const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file });
      expect(imported.ok, imported.error).toBe(true);
      const storage = memStorage();
      expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
      await bindCircleAddresses([node], [shared, alone]);
      await consumeEnrollOffer({
        agent: node.agent, callSkill: (app, op, args) => node.agent.callSkill(app, op, args),
        sendPeerMessage: (to, payload, o) => node.agent.sendPeerMessage(to, payload, o), storage,
        contentPulls: (circleId, address) => node.chatCatchUp.requestFrom(address, circleId),
      });
      afterFile = node.agent.circleAddressFor(shared);
      // THE FILE WAS MADE AT EPOCH 1, the phone comes back at 0: a restored phone holds no root to move with (only the
      // phrase derives one), so the file's epoch (its own roster rows show it live) is found by the retire, not the load
      if (cycle === 2) expect(afterFile, 'the load moved the phone: then the retire is not what finds the epoch').not.toBe(madeAt);
      // AS ON THE SAMSUNG: at the retire only the solo circles were held ("could not check your history yet in" named
      // the three solo ones); the shared circle's hold was answered, while the phone still presented an address Fair had
      // retired. What answered it is not in the walk's log (it starts after the file load); the lanes' own seam stands in.
      if (cycle === 2) for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) node.agent.restoreCatchUpAnswered(shared, lane, null, null, node.agent.restoreAskId);

      // 3 — held for the solo circle, lifted by the person's word, then through
      // …and in cycle 2 it ANSWERS the restored phone's asks in the shared circle, from its own device address, all through
      // the retire (as the lanes report an answer: `restoreCatchUpAnswered`; this harness lists it as no sibling to ask)
      let ownAnswers = null;
      if (cycle === 2) {
        const from = other.agent.ownDeviceAddress('default');
        expect(from, 'the other device has no device address').toBeTruthy();
        ownAnswers = setInterval(() => { for (const lane of [MEMBERSHIP_LANE, KEY_LANE]) node.agent.restoreCatchUpAnswered(shared, lane, from, null, node.agent.restoreAskId); }, 100);
      }
      const retire = () => node.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase });
      r = await retire();
      if (r?.outcome === HISTORY_LOADING) {
        expect((r.aloneCircles ?? []).map((c) => c.id), JSON.stringify(r)).toContain(alone);
        expect(await node.agent.callSkill('household', 'confirmAloneInCircles', { circleId: alone }), 'the tap').toMatchObject({ ok: true });
        const done = await until(async () => { r = await retire(); return r?.ok ? true : null; }, { timeout: 60_000, step: 1000 });
        expect(done, `the retire never went through: ${JSON.stringify(r)}`).toBe(true);
      }
      if (ownAnswers) clearInterval(ownAnswers);
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      console.info(`[l1469-test] cycle ${cycle}: after the file ${afterFile}, after the retire ${node.agent.circleAddressFor(shared)}; rekey ${JSON.stringify(r.rekey)}`);
      if (cycle === 1) {
        madeAt = node.agent.circleAddressFor(shared);
        const again = await node.agent.callSkill('household', 'exportRecoveryFile', {});
        expect(again.ok, JSON.stringify(again)).toBe(true);
        file = again.file;
        // NOOR'S OTHER DEVICE STAYS ONLINE (not lost after all, or the lost one still running): it is not tombstoned
        // until the retire's own step, so the restored phone asks it first, and it answers whatever Fair's door says.
        // Its answer must not keep the phone at an epoch Fair retired.
        other = node;
      }
    }
    const now = node.agent.circleAddressFor(shared);

    // 4 — Fair admits the address the phone presents, and a line crosses both ways
    const liveAtFair = async () => ((await fair.agent.callSkill('pinboard', 'listGroupMembers', { groupId: shared }))?.members ?? [])
      .filter((m) => m.webid === noor).flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]).filter(Boolean);
    const admitted = await until(async () => ((await liveAtFair()).includes(now) ? true : null), { timeout: 30_000, step: 250 });
    expect(admitted, `Fair never admitted the address the phone presents (${now}); Fair holds ${JSON.stringify(await liveAtFair())}`).toBe(true);
    const textsIn = (n) => (n.chatRail.storedStatements(shared) ?? []).map((st) => st?.body?.payload?.text).filter(Boolean);
    await sendCircleChat(node, { groupId: shared, msgId: 'noor-1', text: 'weer terug' });
    expect(await until(async () => (textsIn(fair).includes('weer terug') ? true : null), { timeout: 30_000, step: 250 }), 'Noor\'s line never reached Fair').toBe(true);
    await sendCircleChat(fair, { groupId: shared, msgId: 'fair-1', text: 'welkom terug' });
    expect(await until(async () => (textsIn(node).includes('welkom terug') ? true : null), { timeout: 30_000, step: 250 }), 'Fair\'s line never reached Noor').toBe(true);
  }, 300_000);
});
