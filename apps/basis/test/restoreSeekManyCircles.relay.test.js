/**
 * A PHONE RESTORED FROM THE PHRASE FIRST, IN EIGHT CIRCLES, FROM A FILE ONE RE-KEY OLD, WITH A MEMBER ONLINE.
 *
 * With the phrase first the phone starts at epoch 0, whatever the file says later. Its own rows show the epoch of the
 * file, and the members stand one higher. Two things kept its retire from ever finding them (phone walk 2026-12-16):
 * the search went up from where the phone STARTED, never above what its rows show; and the relay lets one connection
 * hold 64 addresses, which eight circles times the epochs tried goes past.
 *
 *   1  the phone stands at epoch 6 and shares eight circles with Bea
 *   2  it exports its recovery file, and retires its other devices once: Bea now holds epoch 7
 *   3  a new phone is restored with the phrase alone, then loads that file
 *   4  with Bea away its retire asks everywhere and stays put; the relay refuses no address. What Bea had answered the
 *      old phone, and still kept for it, arrives now that the new one listens there: that is no answer to what this
 *      phone asked, so it lifts no hold and moves it nowhere
 *   5  with Bea back, working through all she was asked meanwhile before she gets to this press, its retire still finds her at
 *      epoch 7 (her answers to the first press keep the search open, and never count), the relay refuses no address, and Bea
 *      admits the phone in every circle
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { Bootstrap, deriveCircleRoot, deriveCircleAddress } from '@onderling/core';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { RelayTransport } from '@onderling/transports';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { KEY_CATCHUP_SUBTYPES } from '../src/v2/keyRail.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { rosterBindingVerifier, MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';

const CIRCLES = 8;
const FILE_EPOCH = 6;
/** How long Bea, back from being away, takes for everything she was asked meanwhile: longer than one answer window. */
const BACKLOG_MS = 35_000;
const NO_FALLBACK = { allowAddressFallback: false };
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const log = () => new EventLog({ initial: [], muted: [] });
const productionBinding = (ref) => rosterBindingVerifier((app, op, args) => ref.node.agent.callSkill(app, op, args));

describe('a phone restored with the phrase first, in eight circles', () => {
  let nodes = []; let relay = null;
  afterEach(async () => { await teardown(...nodes.filter(Boolean)); try { await relay?.close?.(); } catch { /* */ } nodes = []; relay = null; vi.restoreAllMocks(); });

  /** Steps 1 to 3: the new phone, restored and with its file loaded, at the first epoch; Bea holds one above the file's. */
  const restoredInEightCircles = async (count = CIRCLES) => {
    relay = await startJourneyRelay();
    const beaRef = {}; const newRef = {};
    const phone = await bootRealAgentNode('phone-mc', { agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() } });
    const bea = await bootRealAgentNode('bea-mc', { verifyChatBinding: productionBinding(beaRef), agentOpts: { ...NO_FALLBACK, deviceLog: log() } });
    nodes = [phone, bea];
    beaRef.node = bea;
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    const phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const rootAt = (epoch) => ({ epoch, seed: deriveCircleRoot(Bootstrap.fromMnemonic(phrase).deriveAgentSeed('default'), epoch) });
    await phone.agent.persona('default').switchCircleRoot(rootAt(FILE_EPOCH));
    const circles = [];
    for (let i = 0; i < count; i += 1) circles.push((await pairCircle(phone, bea, { name: `Kring ${i}`, handle: 'bea' })).groupId);
    await bindCircleAddresses([phone, bea], circles);

    const exported = await phone.agent.callSkill('household', 'exportRecoveryFile', {});
    expect(exported.ok, JSON.stringify(exported)).toBe(true);
    expect((await phone.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: circles }))?.ok).toBe(true);
    expect(phone.agent.persona('default').circleRoot.epoch).toBe(FILE_EPOCH + 1);
    const admits = async (c, address) => ((await bea.agent.callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? [])
      .flatMap((m) => [m.circleAddress, ...(m.circleAddresses ?? [])]).includes(address);
    for (const c of circles) expect(await until(async () => ((await admits(c, phone.agent.circleAddressFor(c))) ? true : null), { timeout: 60_000, step: 250 }), `Bea never took the re-key in ${c}`).toBe(true);
    await teardown(phone);
    nodes = [bea];

    const opts = {
      agentOpts: { ...NO_FALLBACK, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), hostVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: log() },
      verifyChatBinding: productionBinding(newRef),
    };
    const pre = await bootRealAgentNode('new-mc-pre', { agentOpts: { ownerRootVault: opts.agentOpts.ownerRootVault, chatVault: opts.agentOpts.chatVault } });
    expect(await pre.agent.callSkill('household', 'restoreOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    await teardown(pre);
    const said = [];
    for (const level of ['warn', 'info', 'error', 'log']) { const was = console[level].bind(console); vi.spyOn(console, level).mockImplementation((...a) => { said.push(a.map(String).join(' ')); was(...a); }); }
    const refused = [];   // read off the wire: the harness registers without a line when the relay refuses
    relay.tapBoth((raw, _no, dir) => { if (dir === 'out' && String(raw).includes('TOO_MANY_ADDRESSES')) refused.push(String(raw)); });
    const node = await bootRealAgentNode('new-mc', opts);
    newRef.node = node;
    nodes = [bea, node];
    await node.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => node._routerRef.fn?.(env), awaitRelayReady: true });
    const imported = await node.agent.callSkill('household', 'importRecoveryFile', { file: exported.file });
    expect(imported.ok, imported.error).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, imported.bootstrap.offer)).ok).toBe(true);
    await bindCircleAddresses([node], circles);
    await consumeEnrollOffer({
      agent: node.agent, callSkill: (app, op, args) => node.agent.callSkill(app, op, args),
      sendPeerMessage: (to, payload, o) => node.agent.sendPeerMessage(to, payload, o), storage,
      contentPulls: (circleId, address) => node.chatCatchUp.requestFrom(address, circleId),
    });
    expect(node.agent.persona('default').circleRoot.epoch, 'the phrase alone does not start at the first epoch').toBe(0);
    const press = async () => { const t0 = Date.now(); const out = await node.agent.callSkill('household', 'replaceDevice', { mnemonic: phrase, circleIds: circles }); console.info(`[seek-time] eight circles: the press took ${Date.now() - t0} ms, ok: ${out?.ok}`); return out; };
    return { bea, node, circles, rootAt, admits, said, refused, press };
  };

  it('its retire finds the member above what its rows show, within the addresses a relay gives one connection', async () => {
    const { bea, node, circles, rootAt, admits, said, refused, press } = await restoredInEightCircles();
    const before = node.agent.relays.list().flatMap((r) => r.port.addresses);
    // nobody there: every round is asked, none is refused, and the phone stays where it is
    const hears = bea._routerRef.fn; const waiting = [];
    bea._routerRef.fn = (env) => { waiting.push(env); };
    // answers to questions of the old phone's, in both lanes a retire signs in, kept for the addresses it asked from
    const kept = new Map(circles.map((c) => [deriveCircleAddress(rootAt(FILE_EPOCH + 1).seed, c), c]));
    const batches = [MEMBERSHIP_CATCHUP_SUBTYPES.batch, KEY_CATCHUP_SUBTYPES.batch];
    for (const [address, circleId] of kept) for (const subtype of batches) bea.agent.sendPeerMessage(address, { subtype, circleId, statements: [] }, { circleId }).catch(() => {});
    const keptCame = new Set();
    const listens = node._routerRef.fn;
    node._routerRef.fn = (env) => { if (kept.has(env?.to) && batches.includes(env?.payload?.subtype)) keptCame.add(`${env.payload.subtype} ${kept.get(env.to)}`); return listens(env); };
    expect(await press()).toMatchObject({ ok: false, outcome: 'history-loading' });
    expect(refused, 'the relay refused an address').toEqual([]);
    expect(keptCame.size, 'the old answers never all arrived: this press proves nothing about them').toBe(CIRCLES * batches.length);
    expect(node.agent.persona('default').circleRoot.epoch, 'moved on an answer to a question it never asked').toBe(0);

    // …connected, at the addresses it presents and no other
    const on = node.agent.relays.list().map((r) => r.port.registrations);
    expect(on.length).toBeGreaterThan(0);
    const presented = new Set([...circles.map((c) => node.agent.circleAddressFor(c)), ...before]);
    for (const r of on) { expect(r.taken.filter((a) => !presented.has(a)), 'an address it asked from is still at the relay').toEqual([]); for (const c of circles) expect(r.acked).toContain(node.agent.circleAddressFor(c)); }

    // back, and slow: one message after another, the first press's questions first, as a phone works through what it gets
    let perMessage = Math.ceil(BACKLOG_MS / Math.max(1, waiting.length)); let queue = Promise.resolve();
    bea._routerRef.fn = (env) => { queue = queue.then(() => new Promise((go) => { setTimeout(go, perMessage); })).then(() => hears(env)).catch(() => {}); };
    console.info(`[seek-time] Bea comes back to ${waiting.length} messages, ${perMessage} ms each`);
    for (const env of waiting.splice(0)) bea._routerRef.fn(env);
    const r = await press();
    perMessage = 0;   // the press is what this is about
    const about = said.filter((l) => l.includes('[restore-epoch]'));
    expect(refused, 'the relay refused an address').toEqual([]);
    expect(about.some((l) => l.includes(`a member answered at epoch ${FILE_EPOCH + 1} `)), `the search never found Bea: ${about.join(' | ')}`).toBe(true);
    expect(about.filter((l) => l.includes('where this device stands: it stays')), 'everybody had answered, and it searched again').toEqual([]);
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(node.agent.persona('default').circleRoot.epoch).toBe(FILE_EPOCH + 2);
    for (const c of circles) expect(await until(async () => ((await admits(c, node.agent.circleAddressFor(c))) ? true : null), { timeout: 60_000, step: 250 }), `Bea never admitted the phone in ${c}`).toBe(true);
  }, 900_000);

  it('a member whose phone needs 100 ms for every message it gets, also the ones it refuses: the first press finds her', async () => {
    const { bea, node, circles, admits, said, press } = await restoredInEightCircles();
    let queue = Promise.resolve(); let handled = 0; let perMessage = 100;
    const hers = new Set([bea.pubKey, ...circles.map((c) => bea.agent.circleAddressFor(c))]);
    const receive = RelayTransport.prototype._receive;
    vi.spyOn(RelayTransport.prototype, '_receive').mockImplementation(function take(env) {
      if (!hers.has(env?._to)) return receive.call(this, env);
      queue = queue.then(() => new Promise((r) => { setTimeout(r, perMessage); })).then(() => { handled += 1; return receive.call(this, env); }).catch(() => {});
      return undefined;
    });
    const r = await press();
    perMessage = 0;   // the press is what this is about
    console.info(`[seek-time] the slow member had handled ${handled} messages`);
    expect(handled, 'she was not slow: this proves nothing').toBeGreaterThan(10);
    expect(r?.ok, `${JSON.stringify(r)} ${said.filter((l) => l.includes('[restore-epoch]')).join(' | ')}`).toBe(true);
    expect(node.agent.persona('default').circleRoot.epoch).toBe(FILE_EPOCH + 2);
    for (const c of circles) expect(await until(async () => ((await admits(c, node.agent.circleAddressFor(c))) ? true : null), { timeout: 120_000, step: 500 }), `she never admitted the phone in ${c}`).toBe(true);
  }, 600_000);

  it('a member whose first greeting comes just after the first window: the first press still finds her', async () => {
    const { bea, node, circles, rootAt, said, press } = await restoredInEightCircles(3);   // about time, not the relay's room
    const hers = new Set([bea.pubKey, ...circles.map((c) => bea.agent.circleAddressFor(c))]);
    const right = new Set(circles.map((c) => deriveCircleAddress(rootAt(FILE_EPOCH + 1).seed, c)));   // where she admits the phone
    const receive = RelayTransport.prototype._receive;
    let waiting = []; let handled = 0; let opens = null;
    vi.spyOn(RelayTransport.prototype, '_receive').mockImplementation(function take(env) {
      if (!hers.has(env?._to)) return receive.call(this, env);
      handled += 1;
      if (!waiting) return receive.call(this, env);
      waiting.push(() => receive.call(this, env));
      // the first message from the right address starts her clock: half a second more than the app's window
      if (right.has(env._from)) opens ??= setTimeout(() => { const all = waiting; waiting = null; for (const go of all) go(); }, 15_500);
      return undefined;
    });
    const r = await press();
    console.info(`[seek-time] the late member had got ${handled} messages`);
    expect(opens, 'she was never asked from the right address: this proves nothing').not.toBe(null);
    expect(waiting, 'the press was over before her phone got to work').toBe(null);
    expect(r?.ok, `${JSON.stringify(r)} ${said.filter((l) => l.includes('[restore-epoch]')).join(' | ')}`).toBe(true);
    expect(node.agent.persona('default').circleRoot.epoch).toBe(FILE_EPOCH + 2);
  }, 600_000);

  it('one circle answers on its members at once and on its keys 25 s later: the press waits for both', async () => {
    const { node, circles, said, press } = await restoredInEightCircles(2);   // about time, not the relay's room
    const last = circles.at(-1);
    const listens = node._routerRef.fn; const late = [];
    node._routerRef.fn = (env) => {
      if (env?.payload?.subtype !== KEY_CATCHUP_SUBTYPES.batch || env.payload.circleId !== last) return listens(env);
      late.push(setTimeout(() => listens(env), 25_000));   // longer than the app's own window, after the search as well
      return undefined;
    };
    const r = await press();
    for (const t of late) clearTimeout(t);
    expect(late.length, 'no key answer was held back: this proves nothing').toBeGreaterThan(0);
    expect(r?.ok, `${JSON.stringify(r)} ${said.filter((l) => l.includes('[restore-epoch]')).join(' | ')}`).toBe(true);
    expect(node.agent.persona('default').circleRoot.epoch).toBe(FILE_EPOCH + 2);
  }, 600_000);
});
