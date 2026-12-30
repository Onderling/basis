/**
 * SHARING A CONTACT, A ROUTE CAN BE LEFT OFF (decision 2026-12-03, "NKN per persona"): the card names the relay and the
 * persona's NKN address; each is a tick, and at least one stays. The card the agent writes keeps only the ticked routes,
 * and refuses a choice that leaves the card none.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { decodeContactCard, loadShareMyContact } from '../src/v2/contactCardLink.js';
import { cardRoutesOf, flipCardRoute } from '../src/v2/cardRoutes.js';

describe('the routes a shared card keeps', () => {
  let relay; let anna;
  const card = async (args = {}) => {
    const r = await anna.agent.callSkill('pinboard', 'getContactShareQr', args);
    return r?.payload ? decodeContactCard(r.payload) : r;
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    anna = await bootRealAgentNode('anna');
    await anna.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => anna._routerRef.fn?.(env), awaitRelayReady: true });
  }, 60_000);
  afterAll(async () => { await teardown(anna); try { await relay?.close?.(); } catch { /* */ } });

  it('untouched, the card names both routes', async () => {
    expect(cardRoutesOf(await card())).toEqual(['relay', 'nkn']);
  });

  it('the NKN route left off: no NKN address and no proof of it on the card; the relay stays', async () => {
    const c = await card({ routes: 'relay' });
    expect(cardRoutesOf(c)).toEqual(['relay']);
    expect(c.nknAddr).toBeUndefined();
    expect(c.nknProof).toBeUndefined();
    expect(c.relays).toEqual([relay.url]);
  });

  it('the relay left off: no relay and no address on it; the NKN address stays', async () => {
    const c = await card({ routes: 'nkn' });
    expect(cardRoutesOf(c)).toEqual(['nkn']);
    expect(c.relays).toBeUndefined();
    expect(c.peerAddr).toBeUndefined();
    expect(c.nknAddr).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a choice that leaves no route is refused, not a card that names nobody', async () => {
    expect(await card({ routes: 'nothing-known' })).toEqual({ error: 'one-route-stays' });
  });

  it('the share screen\'s loader (both shells): the routes there are, and the card with only the ticked ones', async () => {
    const callSkill = (app, op, args) => anna.agent.callSkill(app, op, args);
    const full = await loadShareMyContact({ callSkill });
    expect(full.available).toEqual(['relay', 'nkn']);
    expect(full.ticked).toEqual(['relay', 'nkn']);
    const nknOnly = await loadShareMyContact({ callSkill, routes: ['nkn'] });
    expect(nknOnly.available, 'the ticks still show both routes').toEqual(['relay', 'nkn']);
    expect(nknOnly.ticked).toEqual(['nkn']);
    expect(cardRoutesOf(decodeContactCard(nknOnly.payload))).toEqual(['nkn']);
  });

  it('the ticks: the last one cannot be taken off', () => {
    expect(flipCardRoute(['relay', 'nkn'], ['relay', 'nkn'], 'nkn')).toEqual(['relay']);
    expect(flipCardRoute(['relay', 'nkn'], ['relay'], 'relay')).toEqual(['relay']);
    expect(flipCardRoute(['relay', 'nkn'], ['relay'], 'nkn')).toEqual(['relay', 'nkn']);
    expect(flipCardRoute(['nkn'], null, 'relay')).toEqual(['nkn']);
  });
});
