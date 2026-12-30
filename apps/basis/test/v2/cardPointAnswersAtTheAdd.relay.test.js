/**
 * THE CARD'S CONNECTION POINT IS TRIED AT THE ADD, so a dead address shows before the first message.
 *
 * The add-contact sheet names the point a card brought; adding the contact is the approval. Right after the add the
 * device comes beside that point the way the first message would (held for that contact only), and says whether it
 * answered. Nothing is dialled before the add, and a point left out as local is not dialled at all.
 *
 * Bea lives on relay 2. Anna's card names relay 1. A second card names an address where nothing listens.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from '../support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, teardown } from '../support/pairRealAgents.js';

describe('the card\'s point is tried at the add', () => {
  let relay1; let relay2; let gone; let anna; let bea; let strict;

  beforeAll(async () => {
    [relay1, relay2, gone] = await Promise.all([startJourneyRelay(), startJourneyRelay(), startJourneyRelay()]);
    await gone.close();   // its address is free again: nothing answers there
    [anna, bea, strict] = await Promise.all([
      bootRealAgentNode('anna'), bootRealAgentNode('bea'), bootRealAgentNode('strict', { cardPointsMayBeLocal: false }),
    ]);
    await anna.agent.connectPeerTransport({ relayUrl: relay1.url, onPeerMessage: (env) => anna._routerRef.fn?.(env), awaitRelayReady: true });
    await connectNodesOverRelay([bea, strict], { relayUrl: relay2.url });
  }, 120_000);

  afterAll(async () => {
    await teardown(anna, bea, strict);
    for (const r of [relay1, relay2]) { try { await r?.close?.(); } catch { /* */ } }
  });

  it('reading the point for the sheet dials nothing', async () => {
    expect(bea.agent.cardPointFor([relay1.url])?.state).toBe('new');
    await new Promise((r) => { setTimeout(r, 300); });
    expect(bea.agent.relays.list().map((r) => r.url), 'still on her own relay only').toEqual([relay2.url]);
  });

  it('a new point that answers: the device is beside it for that contact only', async () => {
    const r = await bea.agent.cardPointAnswers([relay1.url]);
    expect(r).toEqual({ point: { url: relay1.url, host: new URL(relay1.url).host, state: 'new' }, answers: true });
    const beside = bea.agent.relays.list().find((x) => x.url === relay1.url);
    expect(beside?.connected, 'the socket is open').toBe(true);
    expect(beside?.contactOnly, 'held for a contact, not one of her own points').toBe(true);
  }, 30_000);

  it('a point she already rides stays her own', async () => {
    const r = await bea.agent.cardPointAnswers([relay2.url]);
    expect(r?.point?.state).toBe('known');
    expect(r?.answers).toBe(true);
    expect(bea.agent.relays.list().find((x) => x.url === relay2.url)?.contactOnly).not.toBe(true);
  }, 30_000);

  it('an address where nothing listens: said as not answering', async () => {
    const r = await bea.agent.cardPointAnswers([gone.url]);
    expect(r?.point?.state).toBe('new');
    expect(r?.answers).toBe(false);
  }, 30_000);

  it('a point left out as local is not dialled', async () => {
    const r = await strict.agent.cardPointAnswers([relay1.url]);
    expect(r).toEqual({ point: { url: relay1.url, host: new URL(relay1.url).host, state: 'local' }, answers: null });
    expect(strict.agent.relays.list().map((x) => x.url)).toEqual([relay2.url]);
    expect(await bea.agent.cardPointAnswers([]), 'a card that names no point').toEqual({ point: null, answers: null });
  }, 30_000);
});
