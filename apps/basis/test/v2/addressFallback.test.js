/**
 * The address-fallback setting and the offer that makes it findable.
 *
 * The setting is easy; the offer is the whole design. Off fails as SILENCE — no error, no bounce, just
 * messages nobody answers — so a setting nobody is told about is a trap rather than a choice. These tests
 * pin the three rules that make the offer honest: not on the first failure, not repeatedly, and never the
 * fix without its cost.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createFallbackOffer, fallbackOfferStateIo, takeBackFallbackOffer, FALLBACK_OFFER_ACTION, OFFER_AFTER_PEERS, OFFER_COOLDOWN_MS,
} from '../../src/v2/addressFallback.js';
import { EventLog } from '../../src/eventLog.js';
// (Batch 4) The SETTING's tests moved with the setting: it lives in `deliverySettings.js` as
// `allowFallback` — the duplicate store half that lived here (a second key nothing read) retired.

const T0 = 1_700_000_000_000;

/** An offer about members nobody ever gets an address for; `settled()` lets the wait pass and the roster be read. */
const made = (opts) => {
  let waits = [];
  const offer = createFallbackOffer({ stillWithout: async (m) => m, later: (fn) => { waits.push(fn); }, ...opts });
  offer.settled = async () => { const now = waits; waits = []; for (const fn of now) await fn(); await new Promise((res) => { setTimeout(res, 0); }); };
  offer.waits = () => waits.length;
  return offer;
};

describe('the offer — rule 1: not on the first failure', () => {
  it('says nothing about one unreachable person', async () => {
    // One is normal: they are offline, their app is closed. Offering immediately teaches people to dismiss.
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada' });
    await offer.settled();
    expect(onOffer).not.toHaveBeenCalled();
    expect(offer.shouldOffer()).toBe(false);
  });

  it('offers once a SECOND distinct person is unreachable', async () => {
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada' });
    offer.report({ blocked: true, webid: 'bea' });
    await offer.settled();
    expect(onOffer).toHaveBeenCalledTimes(1);
    expect(onOffer.mock.calls[0][0].peers).toBe(OFFER_AFTER_PEERS);
  });

  it('counts PEOPLE, not messages — ten to one person is one person', async () => {
    // Counting messages would fire on a single retry loop, which is not evidence of anything.
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    for (let i = 0; i < 10; i += 1) offer.report({ blocked: true, webid: 'ada' });
    await offer.settled();
    expect(onOffer).not.toHaveBeenCalled();
    expect(offer.blockedPeers()).toBe(1);
  });

  it('ignores reports the setting did NOT cause', async () => {
    // An ordinary fallback means the setting is ON and working. Offering to turn on what is already on
    // would be nonsense, and would fire constantly.
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    offer.report({ via: 'pubkey', webid: 'ada' });
    offer.report({ via: 'webid', webid: 'bea' });
    await offer.settled();
    expect(offer.blockedPeers()).toBe(0);
    expect(onOffer).not.toHaveBeenCalled();
  });
});

describe('the offer — rule 2: not repeatedly', () => {
  it('offers ONCE, not on every subsequent failure', async () => {
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada' });
    offer.report({ blocked: true, webid: 'bea' });
    offer.report({ blocked: true, webid: 'cato' });
    offer.report({ blocked: true, webid: 'dee' });
    await offer.settled();
    expect(onOffer).toHaveBeenCalledTimes(1);
  });

  it('a declined offer stays declined — asking again until someone says yes is a dark pattern', async () => {
    const onOffer = vi.fn();
    let clock = T0;
    const offer = made({ onOffer, now: () => clock });
    offer.report({ blocked: true, webid: 'ada' });
    offer.report({ blocked: true, webid: 'bea' });
    await offer.settled();
    offer.decline();
    onOffer.mockClear();

    clock = T0 + OFFER_COOLDOWN_MS - 1;
    offer.report({ blocked: true, webid: 'cato' });
    await offer.settled();
    expect(onOffer).not.toHaveBeenCalled();

    clock = T0 + OFFER_COOLDOWN_MS;
    offer.report({ blocked: true, webid: 'dee' });
    await offer.settled();
    expect(onOffer).toHaveBeenCalledTimes(1);      // …but it is a cooldown, not a permanent silence
  });

  it('remembers a decline across restarts', async () => {
    const onOffer = vi.fn();
    const save = vi.fn();
    const first = made({ onOffer, now: () => T0, save });
    first.report({ blocked: true, webid: 'ada' });
    first.report({ blocked: true, webid: 'bea' });
    await first.settled();
    first.decline();

    const restored = made({ onOffer, now: () => T0 + 1_000, state: save.mock.calls.at(-1)[0] });
    restored.report({ blocked: true, webid: 'cato' });
    restored.report({ blocked: true, webid: 'dee' });
    await restored.settled();
    expect(restored.shouldOffer()).toBe(false);
  });

  it('accepting clears the evidence — a recurrence is new information', async () => {
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada' });
    offer.report({ blocked: true, webid: 'bea' });
    await offer.settled();
    offer.accept();
    expect(offer.blockedPeers()).toBe(0);

    onOffer.mockClear();
    offer.report({ blocked: true, webid: 'cato' });
    offer.report({ blocked: true, webid: 'dee' });
    await offer.settled();
    expect(onOffer).toHaveBeenCalledTimes(1);
  });
});

describe('the offer — rule 3: never the fix without its cost', () => {
  it('carries the cost key alongside the message and the action', async () => {
    // An offer that only says "this will fix it" is not a choice either.
    const onOffer = vi.fn();
    const offer = made({ onOffer, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada' });
    offer.report({ blocked: true, webid: 'bea' });
    await offer.settled();

    const payload = onOffer.mock.calls[0][0];
    expect(payload.messageKey).toBe('circle.nearbyScreen.delivery_fallback_hint');
    expect(payload.costKey).toBe('circle.nearbyScreen.delivery_fallback_cost');
    expect(payload.actionKey).toBe('circle.nearbyScreen.delivery_fallback_enable');
  });

  it('an offer handler that throws does not break the send path that produced it', async () => {
    const offer = made({ onOffer: () => { throw new Error('bad render'); }, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada' });
    await offer.settled();
    offer.report({ blocked: true, webid: 'bea' });
    await expect(offer.settled()).resolves.toBeUndefined();
  });

  it('a report with nobody to name is ignored rather than counted', async () => {
    const offer = made({ now: () => T0 });
    offer.report({ blocked: true });
    await offer.settled();
    expect(offer.blockedPeers()).toBe(0);
  });
});

describe('the offer — rule 4: only about members who STAY without an address', () => {
  const ADA = { circleId: 'c', webid: 'ada' }; const BEA = { circleId: 'c', webid: 'bea' };
  const block = (offer, ...who) => { for (const m of who) offer.report({ blocked: true, ...m, via: 'blocked-by-setting' }); };

  it('a report is no offer yet, and no offer at all when the addresses came in meanwhile', async () => {
    const onOffer = vi.fn(); let left = [ADA, BEA];
    const offer = made({ onOffer, now: () => T0, stillWithout: async () => left });
    block(offer, ADA, BEA);
    expect(offer.waits(), 'one wait for both').toBe(1);
    expect(onOffer).not.toHaveBeenCalled();
    left = [];
    await offer.settled();
    expect(onOffer).not.toHaveBeenCalled();
    expect(offer.blockedPeers()).toBe(0);
  });

  it('one who stays is remembered: with a second one later it is a pattern', async () => {
    const onOffer = vi.fn(); let left = [ADA];
    const offer = made({ onOffer, now: () => T0, stillWithout: async () => left });
    block(offer, ADA, BEA);
    await offer.settled();
    expect(onOffer).not.toHaveBeenCalled();
    left = [ADA, { circleId: 'c', webid: 'cato' }];
    block(offer, { circleId: 'c', webid: 'cato' });
    await offer.settled();
    expect(onOffer).toHaveBeenCalledTimes(1);
  });

  it('a roster that cannot be read decides nothing, and is read again', async () => {
    const onOffer = vi.fn(); const answers = [null, [ADA, BEA]];
    const offer = made({ onOffer, now: () => T0, stillWithout: async () => answers.shift() });
    block(offer, ADA, BEA);
    await offer.settled();
    expect(onOffer).not.toHaveBeenCalled();
    expect(offer.waits()).toBe(1);
    await offer.settled();
    expect(onOffer).toHaveBeenCalledTimes(1);
  });

  it('it is taken back when all its members have an address, also after a restart, and not before', async () => {
    const save = vi.fn(); let left = [ADA, BEA];
    const first = made({ onOffer: () => first.decline(), now: () => T0, save });
    block(first, ADA, BEA);
    await first.settled();
    const onReached = vi.fn(); const onOffer = vi.fn();
    const again = made({ onOffer, onReached, now: () => T0 + 1_000, state: save.mock.calls.at(-1)[0], stillWithout: async () => left });
    left = [BEA];
    await again.recheck();
    expect(onReached).not.toHaveBeenCalled();
    left = [];
    await again.recheck(); await again.recheck();
    expect(onReached).toHaveBeenCalledTimes(1);
    expect(onOffer).not.toHaveBeenCalled();
  });

  it('a circle without a route is not about members: it offers at once, and no address takes it back', async () => {
    const onReached = vi.fn(); const onOffer = vi.fn();
    const offer = made({ onOffer, onReached, now: () => T0, stillWithout: async () => [] });
    offer.report({ blocked: true, ...ADA, via: 'blocked-by-transport' });
    expect(onOffer).toHaveBeenCalledTimes(1);
    offer.decline();
    await offer.recheck();
    expect(onReached).not.toHaveBeenCalled();
  });

  it('only its own bubble leaves the conversation', () => {
    const log = new EventLog({ initial: [], muted: [] });
    const say = (id, actor, buttons) => log.append({ id, ts: Date.now(), app: 'circle', type: 'chat-message', actor, payload: { circleId: 'c', text: id, kind: 'chat-message', ...(buttons ? { buttons } : {}) } });
    say('offer', 'bot', [{ id: FALLBACK_OFFER_ACTION }]); say('other', 'bot', [{ id: 'else' }]); say('typed', 'ada', [{ id: FALLBACK_OFFER_ACTION }]);
    expect(takeBackFallbackOffer(log)).toBe(1);
    expect(log.query({}).map((e) => e.id).sort()).toEqual(['other', 'typed']);
  });
});

describe('the offer — a route the circle may NOT use is a standing fact, not a person being offline', () => {
  it('offers on the FIRST person when the block is the circle having no eligible route', () => {
    // Rule 1 counts PEOPLE because one unreachable person is usually just offline. A send that was held
    // because the circle's own connection points cannot carry per-circle addressing — and the setting
    // forbids the fallback — is not about the person at all: every message to everyone in that circle
    // will hold the same way until the user decides. Waiting for a second person there means a
    // two-person circle (the common one) is never offered anything, and holds silently forever.
    const onOffer = vi.fn();
    const offer = createFallbackOffer({ onOffer, now: () => T0 });
    offer.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
    expect(onOffer).toHaveBeenCalledTimes(1);
    expect(onOffer.mock.calls[0][0].peers).toBe(1);
  });
});

// The shells composed the offer WITHOUT its memory: a decline (which every shell records the moment the bubble
// shows) lived only in the running app, so each boot forgot it and the first blocked report offered again —
// one more bubble in the circle's conversation per app start (found 2026-10-08 on a real phone, three stacked).
// The test above proves the factory remembers when handed `state`/`save`; nothing handed them. These go
// through the ONE io every shell now composes, over both storage shapes the shells have.
describe('the offer — rule 2 across a restart, through the io the shells compose', () => {
  const syncStorage = () => {   // localStorage's shape (web)
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  };
  const asyncStorage = () => {  // AsyncStorage's shape (mobile)
    const m = new Map();
    return { getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, String(v)); }, removeItem: async (k) => { m.delete(k); } };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  for (const [shape, make] of [['sync (web)', syncStorage], ['async (mobile)', asyncStorage]]) {
    it(`a shown-and-declined offer is not made again after a restart — ${shape} storage`, async () => {
      const storage = make();
      const first = vi.fn();
      const a = createFallbackOffer({ onOffer: first, now: () => T0, io: fallbackOfferStateIo(storage) });
      a.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
      await settle();
      expect(first).toHaveBeenCalledTimes(1);
      a.decline();   // what every shell does once the bubble is shown
      await settle();

      // The app restarts an hour later; the same peer is still unreachable.
      const second = vi.fn();
      const b = createFallbackOffer({ onOffer: second, now: () => T0 + 3_600_000, io: fallbackOfferStateIo(storage) });
      b.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
      await settle();
      expect(second).not.toHaveBeenCalled();

      // …and after the cooldown it may ask again: still a problem, and a week is not nagging.
      const third = vi.fn();
      const c = createFallbackOffer({ onOffer: third, now: () => T0 + OFFER_COOLDOWN_MS + 1, io: fallbackOfferStateIo(storage) });
      c.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
      await settle();
      expect(third).toHaveBeenCalledTimes(1);
    });
  }

  it('a report that arrives before the stored decline has been read waits for it, rather than offering', async () => {
    const storage = syncStorage();
    fallbackOfferStateIo(storage).save({ declinedAt: T0 });
    let release;
    const gate = new Promise((r) => { release = r; });
    const slowIo = { load: async () => { await gate; return fallbackOfferStateIo(storage).load(); }, save: async () => {} };
    const onOffer = vi.fn();
    const offer = createFallbackOffer({ onOffer, now: () => T0 + 60_000, io: slowIo });
    offer.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
    await settle();
    expect(onOffer).not.toHaveBeenCalled();
    release();
    await settle(); await settle();
    expect(onOffer).not.toHaveBeenCalled();
  });

  it('reads its memory on the first REPORT, not at construction — a sealed storage cannot open it before boot', async () => {
    // Both shells build the offer while booting, before the content key exists; a sealed read then returns the
    // unopened value. A report only comes from a send, after boot — so that is when the memory is read.
    const load = vi.fn(async () => null);
    const offer = createFallbackOffer({ onOffer: vi.fn(), now: () => T0, io: { load, save: async () => {} } });
    await settle();
    expect(load).not.toHaveBeenCalled();
    offer.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    offer.report({ blocked: true, webid: 'bob', via: 'blocked-by-transport' });
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a storage that refuses (no content key yet) costs the memory, never the send path', async () => {
    const refusing = { getItem: async () => { throw new Error('no key'); }, setItem: async () => { throw new Error('no key'); } };
    const onOffer = vi.fn();
    const offer = createFallbackOffer({ onOffer, now: () => T0, io: fallbackOfferStateIo(refusing) });
    offer.report({ blocked: true, webid: 'ada', via: 'blocked-by-transport' });
    await settle();
    expect(onOffer).toHaveBeenCalledTimes(1);
    expect(() => offer.decline()).not.toThrow();
    await settle();
  });
});
