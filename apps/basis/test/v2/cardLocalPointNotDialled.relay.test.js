/**
 * A STRANGER'S CARD CANNOT MAKE THE DEVICE OPEN A SOCKET ON THE PERSON'S OWN MACHINE OR NETWORK.
 *
 * A contact card is written by its sender, and its relays became the contact's points as given: the first message to
 * that contact dialled whatever the card named, also the own machine, the router or a neighbour's box.
 *
 * Bea boots the way a shell does (`cardPointsMayBeLocal` off, where the rest of the test harness turns it on because a
 * test's relays are all on this machine). She lives on relay 2. Anna's card names relay 1, an address on this machine.
 * Bea adds the card and writes: relay 1 is not dialled and sees nothing of her. Then she takes the point up herself (the
 * dial Settings uses): from then on it is hers, and the message travels.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from '../support/pairRealAgents.js';

const SEND = { hold: true, firstSendTimeoutMs: 3000, retryDelays: [] };

describe('a card\'s point on the own machine or network', () => {
  let relay1; let relay2; let anna; let bea;

  beforeAll(async () => {
    [relay1, relay2] = await Promise.all([startJourneyRelay(), startJourneyRelay()]);
    [anna, bea] = await Promise.all([bootRealAgentNode('anna'), bootRealAgentNode('bea', { cardPointsMayBeLocal: false })]);
    await anna.agent.connectPeerTransport({ relayUrl: relay1.url, onPeerMessage: (env) => anna._routerRef.fn?.(env), awaitRelayReady: true });
    await connectNodesOverRelay([bea], { relayUrl: relay2.url });
  }, 120_000);

  afterAll(async () => {
    await teardown(anna, bea);
    for (const r of [relay1, relay2]) { try { await r?.close?.(); } catch { /* */ } }
  });

  it('is not dialled at the first message: the contact is added, the relay sees nothing of this device', async () => {
    const frames = [];
    const stop = relay1.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push({ no, msg: JSON.parse(String(raw)) }); } catch { /* binary */ } } });
    const card = await anna.agent.callSkill('pinboard', 'getContactShareQr', {});
    expect(card.relays, 'the card names Anna\'s relay').toContain(relay1.url);
    const added = await bea.agent.callSkill('pinboard', 'addContactFromQr', { payload: card.payload });
    expect(added?.contact?.webid, 'the contact is added all the same').toBe(anna.pubKey);
    await bea.agent.sendPeerMessage(anna.pubKey, { type: 'p2p-chat', msgId: 'dm-1', ts: Date.now(), text: 'hoi' }, SEND);
    await new Promise((r) => { setTimeout(r, 2500); });
    stop();
    expect(bea.agent.relays.list().map((r) => r.url), 'Bea is on her own relay only').toEqual([relay2.url]);
    const fromBea = frames.filter((f) => f.msg?.type === 'register' && f.msg.address === bea.pubKey);
    expect(fromBea, 'the card\'s relay never saw Bea register').toEqual([]);
  }, 60_000);

  it('is used once the person took it up herself', async () => {
    const took = await bea.agent.addRelay(relay1.url);
    expect(took?.ok).toBe(true);
    const sent = await bea.agent.sendPeerMessage(anna.pubKey, { type: 'p2p-chat', msgId: 'dm-2', ts: Date.now(), text: 'nu wel' }, SEND);
    expect(sent?.held, JSON.stringify(sent)).not.toBe(true);
    const frames = [];
    const stop = relay1.tapBoth((raw, no, dir) => { if (dir === 'in') { try { frames.push(JSON.parse(String(raw))); } catch { /* binary */ } } });
    await bea.agent.sendPeerMessage(anna.pubKey, { type: 'p2p-chat', msgId: 'dm-3', ts: Date.now(), text: 'en nog een' }, SEND);
    await until(async () => (frames.some((f) => f?.type === 'send' && f.to === anna.pubKey) ? true : null), { timeout: 8000 });
    stop();
    expect(frames.filter((f) => f?.type === 'send').map((f) => f.to), 'the message for Anna travels over the point Bea took up').toContain(anna.pubKey);
  }, 60_000);
});
