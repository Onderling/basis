/**
 * A DEVICE THAT TYPED ITS WORDS BACK HOLDS NO ROOT: across a real relay it cannot show the words, revoke a sibling or
 * bring in a new device without the phrase, and with the phrase it can; it still offers a new device the way in (decisions.md 2026-12-13, the first device stops
 * keeping the root once the words are typed back).
 *
 *   1  Anna's phone makes the account and a circle; Bea greets it; a laptop enrols from the phone's offer
 *   2  the phone takes the words back (confirmOwnerPhrase) and starts again: a delegation start
 *   3  on it: the reveal is refused; a revoke of the laptop without the phrase, or with another phrase, is refused and
 *      the laptop stays on the roster; a new device given its offer becomes Anna only with her phrase
 *   4  with the phrase, the same revoke goes through
 *   5  WHAT A REVOKED DEVICE STILL READS (Frits asked, 2026-12-14): the revoked laptop registers the person's profile
 *      address at the relay again, and Bea sends a direct message. The answer is pinned as it is, not as it should be.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { Bootstrap } from '@onderling/core';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, bindCircleAddresses, until, teardown, addCardOf, readRoster } from './support/pairRealAgents.js';
import { stashEnrollOffer, consumeEnrollOffer } from '../src/v2/enrollOffer.js';
import { readCustodyMode } from '../src/core/agent/ownerRootCustody.js';
import { EventLog } from '../src/eventLog.js';

let CIRCLE;
const log = () => new EventLog({ initial: [], muted: [] });
const SEND = { hold: true, firstSendTimeoutMs: 4000, retryDelays: [] };
const textsAt = (node) => node.received.map((m) => m?.payload?.text).filter(Boolean);
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };

describe('a device that typed its words back needs the phrase for every key act', () => {
  let relay; let phone; let bea; let laptop; let phrase; let laptopWire; let laptopAddr;
  const phoneVaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
  const phoneLog = log();
  const others = [];

  /** a new device's pre-boot, given the phone's offer: what an enrol is tried on */
  async function newDeviceWithOffer(label) {
    const offer = await phone.agent.callSkill('household', 'buildEnrollOffer', {});
    expect(offer.ok, JSON.stringify(offer)).toBe(true);
    const storage = memStorage();
    expect((await stashEnrollOffer(storage, offer.uri)).ok).toBe(true);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
    const pre = await bootRealAgentNode(`${label}-pre`, { agentOpts: { ...vaults, enrollOfferStorage: storage } });
    others.push(pre);
    return { pre, storage, vaults };
  }

  beforeAll(async () => {
    relay = await startJourneyRelay();
    [phone, bea] = await Promise.all([
      bootRealAgentNode('phone', { agentOpts: { ...phoneVaults, deviceLog: phoneLog } }),
      bootRealAgentNode('bea'),
    ]);
    await connectNodesOverRelay([phone, bea], { relayUrl: relay.url });
    await createCircle(phone, { setId: (id) => { CIRCLE = id; }, name: 'Thuis' });
    await bindCircleAddresses([phone], CIRCLE);
    phrase = (await phone.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect(typeof phrase).toBe('string');
    // 1 — Bea greets the phone and is kept as a contact
    await addCardOf(bea, phone);
    await bea.agent.sendPeerMessage(phone.pubKey, { type: 'p2p-chat', msgId: 'bea-1', ts: Date.now(), text: 'hoi Anna' }, SEND);
    expect(await until(async () => (textsAt(phone).includes('hoi Anna') ? true : null), { timeout: 15_000 })).toBe(true);
    await phone.agent.callSkill('pinboard', 'addContact', { webid: bea.pubKey, pubKey: bea.pubKey, displayName: 'Bea' });
    // …and a laptop enrols from the phone's offer, with the phrase
    const { pre, storage, vaults } = await newDeviceWithOffer('laptop');
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'laptop' })).ok).toBe(true);
    await teardown(pre);
    laptop = await bootRealAgentNode('laptop', { agentOpts: { ...vaults, enrollOfferStorage: storage, deviceLog: log() } });
    await laptop.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => laptop._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([laptop], CIRCLE);
    const consumed = await consumeEnrollOffer({
      agent: laptop.agent, callSkill: (a, o, x) => laptop.agent.callSkill(a, o, x),
      sendPeerMessage: (to, pl, o) => laptop.agent.sendPeerMessage(to, pl, o), storage,
    });
    expect(consumed.circles?.find((c) => c.circleId === CIRCLE)?.ok, JSON.stringify(consumed)).toBe(true);
    laptopWire = laptop.agent.persona('default').enrolledDevice.deviceId;
    laptopAddr = laptop.agent.circleAddressFor(CIRCLE);
    expect(await until(async () => ((await readRoster(phone, CIRCLE)).find((m) => m.webid === phone.pubKey)?.circleAddresses?.includes(laptopAddr) ? true : null), { timeout: 30_000, step: 200 }),
      'the phone knows the laptop\'s address').toBe(true);
    // the laptop's live record on the phone's registry (the pod's job in production), as the revoke reads it
    await (await phone.agent.ownStore()).put({ type: 'device-link', id: `device-link:${laptopWire}`, wireId: laptopWire, internalId: laptop.agent.persona('default').internalDeviceId }, { by: 'test' });

    // 2 — the phone takes the words back, and starts again
    expect(await phone.agent.callSkill('household', 'confirmOwnerPhrase', { mnemonic: phrase })).toMatchObject({ ok: true, reloadRequired: true });
    const me = phone.pubKey;
    await teardown(phone);
    expect((await readCustodyMode(phoneVaults.ownerRootVault))?.mode).toBe('delegation');
    phone = await bootRealAgentNode('phone-confirmed', { agentOpts: { ...phoneVaults, deviceLog: phoneLog } });
    expect(phone.pubKey, 'the same person after the confirm').toBe(me);
    await phone.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => phone._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([phone], CIRCLE);
  }, 300_000);

  afterAll(async () => { await teardown(phone, bea, laptop, ...others); await relay?.close?.(); });

  it('the words cannot be shown on it', async () => {
    const r = await phone.agent.callSkill('household', 'revealOwnerPhrase', {});
    expect(r).toMatchObject({ ok: false, error: 'phrase-not-stored' });
    expect(r.mnemonic).toBeUndefined();
  });

  it('a revoke of a sibling without the phrase, or with another person\'s phrase, is refused, and the laptop stays', async () => {
    for (const mnemonic of [undefined, '', Bootstrap.create().mnemonic]) {
      const r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic, deviceId: laptopWire, circleIds: [] });
      expect(r?.ok, `revoke with ${mnemonic === undefined ? 'no' : mnemonic ? 'another' : 'an empty'} phrase: ${JSON.stringify(r)}`).not.toBe(true);
    }
    const mine = (await readRoster(phone, CIRCLE)).find((m) => m.webid === phone.pubKey);
    expect(mine?.circleAddresses ?? [], 'a refused revoke retired the laptop').toContain(laptopAddr);
  }, 60_000);

  it('a new device given its offer cannot become the person without the phrase', async () => {
    const { pre } = await newDeviceWithOffer('stranger');
    for (const mnemonic of [undefined, '']) {
      const r = await pre.agent.callSkill('household', 'enrollDevice', { mnemonic, label: 'stranger' });
      expect(r?.ok, `enrol with ${mnemonic === undefined ? 'no' : 'an empty'} phrase: ${JSON.stringify(r)}`).not.toBe(true);
    }
    // another person's phrase enrols the device as THAT person: the offer names circles, it vouches for nobody
    const other = await newDeviceWithOffer('other');
    const r = await other.pre.agent.callSkill('household', 'enrollDevice', { mnemonic: Bootstrap.create().mnemonic, label: 'other' });
    if (r?.ok) {
      await teardown(other.pre);
      const booted = await bootRealAgentNode('other', { agentOpts: { ...other.vaults, enrollOfferStorage: other.storage, deviceLog: log() } });
      others.push(booted);
      expect(booted.pubKey, 'another phrase made the device Anna').not.toBe(phone.pubKey);
    }
  }, 120_000);

  it('with the phrase, the same revoke goes through: the phrase is what was missing', async () => {
    const r = await phone.agent.callSkill('household', 'revokeDevice', { mnemonic: phrase, deviceId: laptopWire, circleIds: [] });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(await until(async () => (((await readRoster(phone, CIRCLE)).find((m) => m.webid === phone.pubKey)?.circleAddresses ?? []).includes(laptopAddr) ? null : true), { timeout: 20_000, step: 200 }),
      'the revoke did not retire the laptop\'s address').toBe(true);
  }, 120_000);

  it('the revoked laptop takes the profile address at the relay again: what does it do with Bea\'s direct message', async () => {
    // the laptop registers again: the relay's latest registration for the profile address wins
    await laptop.agent.sa.relay.disconnect();
    await laptop.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => laptop._routerRef.fn?.(env), awaitRelayReady: true });
    const text = 'alleen voor Anna';
    const sent = await bea.agent.sendPeerMessage(phone.pubKey, { type: 'p2p-chat', msgId: 'bea-after-revoke', ts: Date.now(), text }, SEND);
    const readOnLaptop = await until(async () => (textsAt(laptop).includes(text) ? true : null), { timeout: 15_000 });
    const onPhone = textsAt(phone).includes(text);
    console.info(`[revoked-reads] delivered=${sent?.delivered} laptopRead=${!!readOnLaptop} phoneRead=${onPhone}`);
    expect(sent?.delivered).toBe(true);
    // PINNED AS IT IS: the direct message rides the profile identity every device of the person holds, so the
    // revoked laptop opens it. Not sealed to a person-key version it no longer gets.
    expect(!!readOnLaptop).toBe(true);
  }, 60_000);
});
