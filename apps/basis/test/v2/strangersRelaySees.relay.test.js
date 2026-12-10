/**
 * WHAT A STRANGER'S RELAY LEARNS (tamper scenario 5, Frits 2026-11-30: "a connection point that arrives by an
 * invitation, a contact card or a chat: is it dialled without asking, and what can it then see and do"). It is dialled
 * without asking (measured, printed below); what it may LEARN is pinned: the sender's chat key and nothing else, also
 * after the device has spoken as its person elsewhere.
 *
 * Bea lives on relay 2 and is in one circle there with Cato. A stranger, Anna, hands her a contact card naming relay 1
 * (Anna's own, so Anna sees everything relay 1 sees). Bea scans it and sends one message. Relay 1's frames from Bea's
 * socket are tapped: every `register` (the addresses Bea is reachable at there) is listed against what each is: her chat
 * key, her circle address in the circle Anna is NOT in, or something else.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown,
} from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';

const CIRCLE = 'strangers-relay-sees';
const SEND = { hold: true, firstSendTimeoutMs: 4000, retryDelays: [] };

describe('a relay named by a stranger\'s card: what it learns from one message', () => {
  let relay1; let relay2; let anna; let bea; let cato;

  beforeAll(async () => {
    [relay1, relay2] = await Promise.all([startJourneyRelay(), startJourneyRelay()]);
    [anna, bea, cato] = await Promise.all([bootRealAgentNode('anna'), bootRealAgentNode('bea'), bootRealAgentNode('cato')]);
    await anna.agent.connectPeerTransport({ relayUrl: relay1.url, onPeerMessage: (env) => anna._routerRef.fn?.(env), awaitRelayReady: true });
    await connectNodesOverRelay([bea, cato], { relayUrl: relay2.url });
    await createCircle(cato, { groupId: CIRCLE, name: 'Thuis' });
    expect((await joinExistingCircle(cato, bea, { groupId: CIRCLE, handle: 'bea' })).joined.ok).toBe(true);
    await bindCircleAddresses([cato, bea], CIRCLE);
    await Promise.all([cato, bea].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));
  }, 120_000);

  afterAll(async () => {
    await teardown(anna, bea, cato);
    for (const r of [relay1, relay2]) { try { await r?.close?.(); } catch { /* */ } }
  });

  it('MEASURED: the addresses Bea registers on the stranger\'s relay after one message', async () => {
    const frames = [];
    const stop = relay1.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push({ no, msg: JSON.parse(String(raw)) }); } catch { /* binary */ } } });
    const card = await anna.agent.callSkill('pinboard', 'getContactShareQr', {});
    const added = await bea.agent.callSkill('pinboard', 'addContactFromQr', { payload: card.payload });
    expect(added?.contact?.webid).toBe(anna.pubKey);
    const onBefore = bea.agent.relays.list().map((r) => r.url);
    const sent = await bea.agent.sendPeerMessage(anna.pubKey, { type: 'p2p-chat', msgId: 'dm-1', ts: Date.now(), text: 'hoi' }, SEND);
    expect(sent?.held).not.toBe(true);
    await until(async () => (bea.agent.relays.list().some((r) => r.url === relay1.url) ? true : null), { timeout: 10_000 });
    await new Promise((r) => { setTimeout(r, 3000); });
    stop();

    const annaSockets = new Set(frames.filter((f) => f.msg?.type === 'register' && f.msg.address === anna.pubKey).map((f) => f.no));
    const registered = [...new Set(frames.filter((f) => f.msg?.type === 'register' && !annaSockets.has(f.no)).map((f) => f.msg.address))];
    const circleAddress = bea.agent.circleAddressFor(CIRCLE);
    const what = (a) => {
      if (a === bea.pubKey) return 'bea chat key';
      if (a === circleAddress) return 'bea CIRCLE address (Thuis, Anna not in it)';
      if (a === bea.agent.ownDeviceAddress?.('default')) return 'bea device address';
      return 'other';
    };
    console.info(`[strangers-relay] dialled without asking: ${!onBefore.includes(relay1.url)} (before: ${JSON.stringify(onBefore)})`);
    console.info(`[strangers-relay] registered on the stranger's relay: ${JSON.stringify(registered.map((a) => `${String(a).slice(0, 10)}… = ${what(a)}`))}`);
    console.info(`[strangers-relay] frame types from bea's sockets: ${JSON.stringify([...new Set(frames.filter((f) => !annaSockets.has(f.no)).map((f) => f.msg?.type))])}`);
    expect(registered, 'a card\'s relay gets the chat key and nothing else').toEqual([bea.pubKey]);
  }, 90_000);

  it('a person-speaking send afterwards leaves the stranger\'s relay with the chat key only', async () => {
    const personAddress = bea.agent.personAddress?.() ?? null;
    expect(personAddress, 'Bea has a person address to speak as').toBeTruthy();
    expect(bea.agent.relays.list().some((r) => r.url === relay1.url), 'still beside the stranger\'s relay').toBe(true);
    const frames = [];
    const stop = relay1.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push(JSON.parse(String(raw))); } catch { /* binary */ } } });
    const sent = await bea.agent.sendPeerMessage(cato.pubKey, { type: 'p2p-chat', msgId: 'as-person-1', ts: Date.now(), text: 'ik ben het' }, { ...SEND, asPerson: true });
    expect(sent?.delivered, 'the message for Cato still goes, over Bea\'s own relay').toBe(true);
    await new Promise((r) => { setTimeout(r, 3000); });
    stop();
    const registered = [...new Set(frames.filter((f) => f?.type === 'register').map((f) => f.address))];
    // a message for someone who is not on that relay does not travel over it: the relay would learn who Bea writes to
    expect(frames.filter((f) => f?.type === 'send').map((f) => f.to), 'no send for another person reaches the stranger\'s relay').toEqual([]);
    expect(registered.includes(personAddress), 'the person address is NOT registered on a relay only a card named').toBe(false);
    expect(registered.filter((a) => a !== bea.pubKey && a !== anna.pubKey), 'nothing but a chat key registers there').toEqual([]);
  }, 60_000);

  it('a second message to the card\'s own contact still travels over that relay', async () => {
    expect(bea.agent.relays.list().find((r) => r.url === relay1.url)?.contactOnly, 'held for that contact only').toBe(true);
    const frames = [];
    const stop = relay1.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push(JSON.parse(String(raw))); } catch { /* binary */ } } });
    const sent = await bea.agent.sendPeerMessage(anna.pubKey, { type: 'p2p-chat', msgId: 'dm-2', ts: Date.now(), text: 'nog een' }, SEND);
    await new Promise((r) => { setTimeout(r, 1000); });
    stop();
    expect(sent?.held).not.toBe(true);
    expect(frames.filter((f) => f?.type === 'send').map((f) => f.to), 'the send for Anna is on her relay').toContain(anna.pubKey);
  }, 60_000);

  it('the person takes the point up herself (the dial Settings and takeUpPoint use): it is one of her own from then on', async () => {
    const took = await bea.agent.addRelay(relay1.url);
    expect(took?.ok).toBe(true);
    expect(bea.agent.relays.list().find((r) => r.url === relay1.url)?.contactOnly, 'no longer held for one contact only').toBe(false);
    const personAddress = bea.agent.personAddress();
    const frames = [];
    const stop = relay1.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push(JSON.parse(String(raw))); } catch { /* binary */ } } });
    await bea.agent.sendPeerMessage(cato.pubKey, { type: 'p2p-chat', msgId: 'as-person-2', ts: Date.now(), text: 'weer ik' }, { ...SEND, asPerson: true });
    await new Promise((r) => { setTimeout(r, 2000); });
    stop();
    expect(frames.filter((f) => f?.type === 'register').map((f) => f.address), 'her person address is registered on a point she chose').toContain(personAddress);
  }, 60_000);
});
